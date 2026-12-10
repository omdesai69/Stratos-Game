import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GameViewport, GameViewportHandle } from './src/components/GameViewport';
import { HudOverlay } from './src/components/HudOverlay';
import { GameModals } from './src/components/GameModals';
import { getSectorConfig, TOTAL_SECTORS } from './src/game/sectors';
import {
  DEFAULT_PROFILE,
  DEFAULT_UPGRADES,
  getShipSpec,
  getUpgradeCost,
  resolveLoadoutStats,
} from './src/game/progression';
import { stratosAudio } from './src/game/audio';
import {
  GameMode,
  GameState,
  GraphicsQuality,
  HudSnapshot,
  PlayerProfile,
  ResolvedQualityTier,
  RunStatsSnapshot,
  ShipId,
  UpgradeKey,
} from './src/game/types';

const STORAGE_KEYS = {
  highScore: 'stratos_highscore',
  maxSector: 'stratos_maxlevel',
  quality: 'stratos_graphics_quality',
  muted: 'stratos_muted',
  profile: 'stratos_pilot_profile_v1',
} as const;

function safeGetStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore restricted WebView storage errors
  }
}

function readInitialHighScore(): number {
  const val = Number.parseInt(safeGetStorage(STORAGE_KEYS.highScore) ?? '0', 10);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

function readInitialMaxSector(): number {
  const val = Number.parseInt(safeGetStorage(STORAGE_KEYS.maxSector) ?? '1', 10);
  return Number.isFinite(val) && val >= 1 ? Math.min(TOTAL_SECTORS, val) : 1;
}

function readInitialQuality(): GraphicsQuality {
  const raw = safeGetStorage(STORAGE_KEYS.quality);
  if (raw === 'auto' || raw === 'performance' || raw === 'balanced' || raw === 'ultra') {
    return raw;
  }
  return 'auto';
}

function readInitialMuted(): boolean {
  return safeGetStorage(STORAGE_KEYS.muted) === '1';
}

function readInitialProfile(): PlayerProfile {
  const raw = safeGetStorage(STORAGE_KEYS.profile);
  if (!raw) return { ...DEFAULT_PROFILE, upgrades: { ...DEFAULT_UPGRADES } };
  try {
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const unlockedShips: ShipId[] = Array.isArray(parsed.unlockedShips) && parsed.unlockedShips.length > 0
      ? (parsed.unlockedShips.filter((s): s is ShipId => s === 'kestrel' || s === 'valkyrie' || s === 'aegis'))
      : ['kestrel'];
    if (!unlockedShips.includes('kestrel')) unlockedShips.unshift('kestrel');
    const selectedShip: ShipId =
      parsed.selectedShip && unlockedShips.includes(parsed.selectedShip) ? parsed.selectedShip : 'kestrel';
    return {
      credits: Number.isFinite(parsed.credits) && (parsed.credits ?? 0) >= 0 ? Math.floor(parsed.credits!) : 0,
      unlockedShips,
      selectedShip,
      upgrades: {
        ...DEFAULT_UPGRADES,
        ...(parsed.upgrades ?? {}),
      },
      endlessHighScore:
        Number.isFinite(parsed.endlessHighScore) && (parsed.endlessHighScore ?? 0) > 0
          ? Math.floor(parsed.endlessHighScore!)
          : 0,
    };
  } catch {
    return { ...DEFAULT_PROFILE, upgrades: { ...DEFAULT_UPGRADES } };
  }
}

function createInitialHud(sectorNumber: number, profile: PlayerProfile): HudSnapshot {
  const sec = getSectorConfig(sectorNumber);
  const stats = resolveLoadoutStats({ shipId: profile.selectedShip, upgrades: profile.upgrades });
  return {
    mode: 'campaign',
    waveNumber: 1,
    score: 0,
    creditsEarned: 0,
    combo: 1,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    ghostHp: stats.maxHp,
    shieldSeconds: 0,
    focus: 100,
    empEnergy: 30,
    weaponHeat: 0,
    weaponOverheated: false,
    overdriveSeconds: 0,
    missiles: stats.missileCap,
    maxMissiles: stats.missileCap,
    missileRegenRatio: 1,
    lockTargetActive: false,
    rollReady: true,
    rollCooldownRatio: 1,
    progress: 0,
    machSpeed: 3.1,
    sectorNumber: sec.sectorNumber,
    sectorName: sec.name,
    biomeName: sec.biome.name,
    accentHex: sec.biome.accentHex,
    cameraMode: 'chase',
    isWarping: false,
    isFocusing: false,
    bossActive: false,
    bossName: '',
    bossHpRatio: 0,
    bossShieldNodesAlive: 0,
    calloutText: '',
    calloutTone: 'cyan',
    calloutId: 0,
    threats: [],
    fps: 60,
    activeTier: 'balanced',
  };
}

function toBodyDatasetState(state: GameState): string {
  switch (state) {
    case GameState.PLAYING:
      return 'playing';
    case GameState.PAUSED:
      return 'paused';
    case GameState.SECTOR_COMPLETE:
    case GameState.GAME_OVER:
    case GameState.VICTORY:
      return 'gameover';
    case GameState.HANGAR:
      return 'hangar';
    default:
      return 'title';
  }
}

export default function App() {
  const [gameState, setGameState] = useState<GameState>(GameState.TITLE);
  const [activeMode, setActiveMode] = useState<GameMode>('campaign');
  const [highScore, setHighScore] = useState<number>(readInitialHighScore);
  const [maxReachedSector, setMaxReachedSector] = useState<number>(readInitialMaxSector);
  const [currentSector, setCurrentSector] = useState<number>(() => readInitialMaxSector());
  const [profile, setProfile] = useState<PlayerProfile>(readInitialProfile);
  const [quality, setQuality] = useState<GraphicsQuality>(readInitialQuality);
  const [activeTier, setActiveTier] = useState<ResolvedQualityTier>('balanced');
  const [muted, setMuted] = useState<boolean>(readInitialMuted);
  const [hud, setHud] = useState<HudSnapshot>(() => createInitialHud(readInitialMaxSector(), readInitialProfile()));
  const [lastStats, setLastStats] = useState<RunStatsSnapshot | null>(null);

  const engineRef = useRef<GameViewportHandle | null>(null);
  const gameStateRef = useRef<GameState>(gameState);
  const activeModeRef = useRef<GameMode>(activeMode);
  const maxSectorRef = useRef<number>(maxReachedSector);
  const currentSectorRef = useRef<number>(currentSector);
  const highScoreRef = useRef<number>(highScore);
  const persistedHighScoreRef = useRef<number>(highScore);
  const lastHighScoreWriteMsRef = useRef<number>(0);
  const activeTierRef = useRef<ResolvedQualityTier>(activeTier);
  const mutedRef = useRef<boolean>(muted);
  const lastStatsRef = useRef<RunStatsSnapshot | null>(lastStats);
  const profileRef = useRef<PlayerProfile>(profile);

  const initialLoadout = useMemo(
    () => ({ shipId: profile.selectedShip, upgrades: profile.upgrades }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    gameStateRef.current = gameState;
    document.body.dataset.state = toBodyDatasetState(gameState);
  }, [gameState]);

  useEffect(() => {
    activeModeRef.current = activeMode;
  }, [activeMode]);

  useEffect(() => {
    maxSectorRef.current = maxReachedSector;
  }, [maxReachedSector]);

  useEffect(() => {
    currentSectorRef.current = currentSector;
  }, [currentSector]);

  useEffect(() => {
    highScoreRef.current = highScore;
    engineRef.current?.setHighScore(highScore);
  }, [highScore]);

  useEffect(() => {
    mutedRef.current = muted;
    stratosAudio.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    lastStatsRef.current = lastStats;
  }, [lastStats]);

  useEffect(() => {
    profileRef.current = profile;
    safeSetStorage(STORAGE_KEYS.profile, JSON.stringify(profile));
    engineRef.current?.setLoadout({
      shipId: profile.selectedShip,
      upgrades: profile.upgrades,
    });
  }, [profile]);

  useEffect(() => {
    const flushHighScore = () => {
      if (highScoreRef.current > persistedHighScoreRef.current) {
        persistedHighScoreRef.current = highScoreRef.current;
        safeSetStorage(STORAGE_KEYS.highScore, String(highScoreRef.current));
      }
    };
    const onVisibility = () => {
      if (document.hidden) flushHighScore();
    };
    window.addEventListener('pagehide', flushHighScore);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushHighScore);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const persistRunRewards = useCallback((stats: RunStatsSnapshot, unlockedSector?: number) => {
    if (stats.mode === 'campaign') {
      if (stats.score > highScoreRef.current || highScoreRef.current > persistedHighScoreRef.current) {
        const best = Math.max(stats.score, highScoreRef.current);
        highScoreRef.current = best;
        persistedHighScoreRef.current = best;
        setHighScore(best);
        safeSetStorage(STORAGE_KEYS.highScore, String(best));
        engineRef.current?.setHighScore(best);
      }
      if (unlockedSector !== undefined) {
        const clampedSector = Math.min(TOTAL_SECTORS, Math.max(1, unlockedSector));
        if (clampedSector > maxSectorRef.current) {
          maxSectorRef.current = clampedSector;
          setMaxReachedSector(clampedSector);
          safeSetStorage(STORAGE_KEYS.maxSector, String(clampedSector));
        }
      }
    }

    setProfile((prev) => ({
      ...prev,
      credits: prev.credits + Math.max(0, stats.creditsEarned),
      endlessHighScore:
        stats.mode === 'endless' ? Math.max(prev.endlessHighScore, stats.score) : prev.endlessHighScore,
    }));
  }, []);

  const launchSector = useCallback((sectorNumber: number, carryHp?: number, carryScore?: number) => {
    stratosAudio.init();
    stratosAudio.playClick();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const clamped = Math.max(1, Math.min(TOTAL_SECTORS, sectorNumber));
    setActiveMode('campaign');
    setCurrentSector(clamped);
    setGameState(GameState.PLAYING);
    document.body.dataset.state = 'playing';
    engineRef.current?.startSector(clamped, carryHp, carryScore);
  }, []);

  const launchEndless = useCallback(() => {
    stratosAudio.init();
    stratosAudio.playClick();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setActiveMode('endless');
    setGameState(GameState.PLAYING);
    document.body.dataset.state = 'playing';
    engineRef.current?.startEndless();
  }, []);

  const handleEngineReady = useCallback((handle: GameViewportHandle) => {
    engineRef.current = handle;
    handle.setHighScore(highScoreRef.current);
    handle.setLoadout({
      shipId: profileRef.current.selectedShip,
      upgrades: profileRef.current.upgrades,
    });
    stratosAudio.setMuted(mutedRef.current);

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      if (params.get('mode') === 'endless') {
        setActiveMode('endless');
        setGameState(GameState.PLAYING);
        document.body.dataset.state = 'playing';
        handle.startEndless();
      } else {
        const requestedSector = Number.parseInt(params.get('sector') ?? '', 10);
        const startSec =
          Number.isFinite(requestedSector) && requestedSector >= 1 && requestedSector <= TOTAL_SECTORS
            ? requestedSector
            : maxSectorRef.current;
        setActiveMode('campaign');
        setCurrentSector(startSec);
        setGameState(GameState.PLAYING);
        document.body.dataset.state = 'playing';
        handle.startSector(startSec);
      }
    }
  }, []);

  const handleHudUpdate = useCallback((nextHud: HudSnapshot) => {
    setHud(nextHud);
    if (nextHud.activeTier !== activeTierRef.current) {
      activeTierRef.current = nextHud.activeTier;
      setActiveTier(nextHud.activeTier);
    }
    if (nextHud.mode === 'campaign' && nextHud.score > highScoreRef.current) {
      highScoreRef.current = nextHud.score;
      const now = performance.now();
      if (now - lastHighScoreWriteMsRef.current >= 2000) {
        lastHighScoreWriteMsRef.current = now;
        persistedHighScoreRef.current = nextHud.score;
        setHighScore(nextHud.score);
        safeSetStorage(STORAGE_KEYS.highScore, String(nextHud.score));
      }
    }
  }, []);

  const handleSectorComplete = useCallback((stats: RunStatsSnapshot) => {
    setLastStats(stats);
    const nextUnlocked = Math.min(TOTAL_SECTORS, stats.sectorNumber + 1);
    persistRunRewards(stats, nextUnlocked);

    if (stats.sectorNumber >= TOTAL_SECTORS) {
      setGameState(GameState.VICTORY);
      engineRef.current?.setGameState(GameState.VICTORY);
    } else {
      setGameState(GameState.SECTOR_COMPLETE);
      engineRef.current?.setGameState(GameState.SECTOR_COMPLETE);
    }
  }, [persistRunRewards]);

  const handleDefeat = useCallback((stats: RunStatsSnapshot) => {
    setLastStats(stats);
    persistRunRewards(stats);
    setGameState(GameState.GAME_OVER);
    engineRef.current?.setGameState(GameState.GAME_OVER);
  }, [persistRunRewards]);

  const handleTogglePause = useCallback(() => {
    if (gameStateRef.current === GameState.PLAYING) {
      setGameState(GameState.PAUSED);
      engineRef.current?.setGameState(GameState.PAUSED);
    } else if (gameStateRef.current === GameState.PAUSED) {
      setGameState(GameState.PLAYING);
      engineRef.current?.setGameState(GameState.PLAYING);
    }
  }, []);

  const handleResume = useCallback(() => {
    stratosAudio.playClick();
    setGameState(GameState.PLAYING);
    engineRef.current?.setGameState(GameState.PLAYING);
  }, []);

  const handleRestartRun = useCallback(() => {
    if (activeModeRef.current === 'endless') {
      launchEndless();
    } else {
      launchSector(currentSectorRef.current);
    }
  }, [launchEndless, launchSector]);

  const handleNextSector = useCallback(() => {
    const prev = lastStatsRef.current;
    const nextSec = Math.min(TOTAL_SECTORS, (prev?.sectorNumber ?? currentSectorRef.current) + 1);
    const stats = resolveLoadoutStats({
      shipId: profileRef.current.selectedShip,
      upgrades: profileRef.current.upgrades,
    });
    const repairedHp = prev ? Math.min(stats.maxHp, prev.hpRemaining + Math.round(stats.maxHp * 0.45)) : stats.maxHp;
    launchSector(nextSec, repairedHp, prev?.score ?? 0);
  }, [launchSector]);

  const handleOpenMap = useCallback(() => {
    stratosAudio.playClick();
    setGameState(GameState.MAP);
    engineRef.current?.setGameState(GameState.MAP);
  }, []);

  const handleOpenHangar = useCallback(() => {
    stratosAudio.playClick();
    setGameState(GameState.HANGAR);
    engineRef.current?.setGameState(GameState.HANGAR);
  }, []);

  const handleSelectShip = useCallback((shipId: ShipId) => {
    stratosAudio.playClick();
    setProfile((prev) => {
      if (!prev.unlockedShips.includes(shipId)) return prev;
      return { ...prev, selectedShip: shipId };
    });
  }, []);

  const handlePurchaseShip = useCallback((shipId: ShipId) => {
    const spec = getShipSpec(shipId);
    setProfile((prev) => {
      if (prev.unlockedShips.includes(shipId) || prev.credits < spec.cost) return prev;
      stratosAudio.playRingBoost();
      return {
        ...prev,
        credits: prev.credits - spec.cost,
        unlockedShips: [...prev.unlockedShips, shipId],
        selectedShip: shipId,
      };
    });
  }, []);

  const handlePurchaseUpgrade = useCallback((key: UpgradeKey) => {
    setProfile((prev) => {
      const lv = prev.upgrades[key] ?? 0;
      const cost = getUpgradeCost(key, lv);
      if (cost === null || prev.credits < cost) return prev;
      stratosAudio.playPickup();
      return {
        ...prev,
        credits: prev.credits - cost,
        upgrades: {
          ...prev.upgrades,
          [key]: lv + 1,
        },
      };
    });
  }, []);

  const handleReturnTitle = useCallback(() => {
    stratosAudio.playClick();
    setGameState(GameState.TITLE);
    engineRef.current?.setGameState(GameState.TITLE);
  }, []);

  const handleChangeQuality = useCallback((nextQuality: GraphicsQuality) => {
    stratosAudio.playClick();
    setQuality(nextQuality);
    safeSetStorage(STORAGE_KEYS.quality, nextQuality);
    engineRef.current?.setGraphicsQuality(nextQuality);
  }, []);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !mutedRef.current;
    mutedRef.current = nextMuted;
    setMuted(nextMuted);
    safeSetStorage(STORAGE_KEYS.muted, nextMuted ? '1' : '0');
    stratosAudio.setMuted(nextMuted);
  }, []);

  const handleStartFromTitle = useCallback(() => {
    launchSector(maxSectorRef.current);
  }, [launchSector]);

  const handleToggleCamera = useCallback(() => {
    engineRef.current?.toggleCameraMode();
  }, []);

  const handleTriggerRoll = useCallback(() => {
    engineRef.current?.triggerBarrelRoll();
  }, []);

  const handleTriggerEmp = useCallback(() => {
    engineRef.current?.triggerEmp();
  }, []);

  const handleTriggerMissile = useCallback(() => {
    engineRef.current?.triggerMissile();
  }, []);

  const handleTouchFireChange = useCallback((active: boolean) => {
    engineRef.current?.setTouchFire(active);
  }, []);

  const handleTouchFocusChange = useCallback((active: boolean) => {
    engineRef.current?.setTouchFocus(active);
  }, []);

  const handleHangarPreviewChange = useCallback((shieldOn: boolean, boostOn: boolean) => {
    engineRef.current?.setHangarPreview(shieldOn, boostOn);
  }, []);

  return (
    <div className="relative w-full h-screen overflow-hidden bg-[#02040a] text-slate-100 select-none">
      <GameViewport
        initialQuality={quality}
        initialLoadout={initialLoadout}
        onEngineReady={handleEngineReady}
        onHudUpdate={handleHudUpdate}
        onSectorComplete={handleSectorComplete}
        onDefeat={handleDefeat}
        onTogglePause={handleTogglePause}
        onToggleMute={handleToggleMute}
        onStartFromTitle={handleStartFromTitle}
      />

      {gameState === GameState.PLAYING && (
        <HudOverlay
          hud={hud}
          muted={muted}
          onToggleMute={handleToggleMute}
          onToggleCamera={handleToggleCamera}
          onPause={handleTogglePause}
          onTriggerRoll={handleTriggerRoll}
          onTriggerEmp={handleTriggerEmp}
          onTriggerMissile={handleTriggerMissile}
          onTouchFireChange={handleTouchFireChange}
          onTouchFocusChange={handleTouchFocusChange}
        />
      )}

      {gameState !== GameState.PLAYING && (
        <GameModals
          gameState={gameState}
          highScore={highScore}
          maxReachedSector={maxReachedSector}
          currentSector={currentSector}
          profile={profile}
          quality={quality}
          activeTier={activeTier}
          muted={muted}
          lastStats={lastStats}
          onStartSector={launchSector}
          onStartEndless={launchEndless}
          onResume={handleResume}
          onRestartRun={handleRestartRun}
          onNextSector={handleNextSector}
          onOpenMap={handleOpenMap}
          onOpenHangar={handleOpenHangar}
          onSelectShip={handleSelectShip}
          onPurchaseShip={handlePurchaseShip}
          onPurchaseUpgrade={handlePurchaseUpgrade}
          onReturnTitle={handleReturnTitle}
          onChangeQuality={handleChangeQuality}
          onToggleMute={handleToggleMute}
          onHangarPreviewChange={handleHangarPreviewChange}
        />
      )}
    </div>
  );
}