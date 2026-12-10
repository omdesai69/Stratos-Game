import React, { useEffect, useRef, useState } from 'react';
import {
  GameState,
  GraphicsQuality,
  PlayerProfile,
  ResolvedQualityTier,
  RunStatsSnapshot,
  ShipId,
  UpgradeKey,
} from '../game/types';
import { getSectorConfig, SECTOR_CONFIGS, TOTAL_SECTORS } from '../game/sectors';
import {
  getShipSpec,
  getUpgradeCost,
  resolveLoadoutStats,
  SHIP_SPECS,
  UPGRADE_SPECS,
} from '../game/progression';
import { LaunchArrowIcon, StratosEmblem, VolumeIcon } from './HudIcons';

interface GameModalsProps {
  gameState: GameState;
  highScore: number;
  maxReachedSector: number;
  currentSector: number;
  profile: PlayerProfile;
  quality: GraphicsQuality;
  activeTier: ResolvedQualityTier;
  muted: boolean;
  lastStats: RunStatsSnapshot | null;
  onStartSector: (sector: number) => void;
  onStartEndless: () => void;
  onResume: () => void;
  onRestartRun: () => void;
  onNextSector: () => void;
  onOpenMap: () => void;
  onOpenHangar: () => void;
  onSelectShip: (shipId: ShipId) => void;
  onPurchaseShip: (shipId: ShipId) => void;
  onPurchaseUpgrade: (key: UpgradeKey) => void;
  onReturnTitle: () => void;
  onChangeQuality: (quality: GraphicsQuality) => void;
  onToggleMute: () => void;
  onHangarPreviewChange: (shieldOn: boolean, boostOn: boolean) => void;
}

const QUALITY_OPTIONS: readonly { value: GraphicsQuality; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'performance', label: 'Perf' },
  { value: 'balanced', label: 'High' },
  { value: 'ultra', label: 'Ultra' },
];

const TIER_SUMMARY: Record<ResolvedQualityTier, string> = {
  performance: 'Fast Mobile · GPU-Baked Earth · 60 FPS Target',
  balanced: '3D Sun Corona · Milky Way · Moon · GPU-Baked Earth',
  ultra: '6,400 Spectral Stars · Ultra GPU Earth · Selective Bloom',
};

const TIER_DISPLAY_NAME: Record<ResolvedQualityTier, string> = {
  performance: 'Perf',
  balanced: 'High',
  ultra: 'Ultra',
};

const QualitySelector: React.FC<{
  quality: GraphicsQuality;
  activeTier: ResolvedQualityTier;
  onChange: (q: GraphicsQuality) => void;
}> = React.memo(({ quality, activeTier, onChange }) => (
  <div className="flex flex-col gap-2">
    <div className="flex items-center justify-between text-xs">
      <span className="font-semibold uppercase tracking-wider text-slate-300">Graphics</span>
      <span className="hud-num text-[11px] font-semibold text-sky-300">
        {quality === 'auto' ? `Auto · ${TIER_DISPLAY_NAME[activeTier]}` : TIER_DISPLAY_NAME[activeTier]}
      </span>
    </div>
    <div className="grid grid-cols-4 gap-1 bg-[#040914] p-1 border border-slate-700/75">
      {QUALITY_OPTIONS.map((opt) => {
        const selected = quality === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`py-1.5 px-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              selected
                ? 'bg-sky-400 text-slate-950'
                : 'text-slate-300 hover:bg-slate-800/90 hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
    <div className="text-[11px] text-slate-400 tracking-wide">
      {TIER_SUMMARY[activeTier]}
    </div>
  </div>
));

QualitySelector.displayName = 'QualitySelector';

export const GameModals: React.FC<GameModalsProps> = React.memo(({
  gameState,
  highScore,
  maxReachedSector,
  currentSector,
  profile,
  quality,
  activeTier,
  muted,
  lastStats,
  onStartSector,
  onStartEndless,
  onResume,
  onRestartRun,
  onNextSector,
  onOpenMap,
  onOpenHangar,
  onSelectShip,
  onPurchaseShip,
  onPurchaseUpgrade,
  onReturnTitle,
  onChangeQuality,
  onToggleMute,
  onHangarPreviewChange,
}) => {
  const activeSectorRef = useRef<HTMLButtonElement | null>(null);
  const [hangarTab, setHangarTab] = useState<'fleet' | 'upgrades'>('fleet');
  const [previewShield, setPreviewShield] = useState(false);
  const [previewBoost, setPreviewBoost] = useState(false);
  const [qualityMenuOpen, setQualityMenuOpen] = useState(false);

  useEffect(() => {
    if (gameState === GameState.MAP && activeSectorRef.current) {
      activeSectorRef.current.scrollIntoView({ behavior: 'auto', block: 'center' });
    }
    if (gameState !== GameState.HANGAR && (previewShield || previewBoost)) {
      setPreviewShield(false);
      setPreviewBoost(false);
    }
    if (gameState !== GameState.TITLE && qualityMenuOpen) {
      setQualityMenuOpen(false);
    }
  }, [gameState, previewShield, previewBoost, qualityMenuOpen]);

  const toggleShieldPreview = () => {
    const next = !previewShield;
    setPreviewShield(next);
    onHangarPreviewChange(next, previewBoost);
  };

  const toggleBoostPreview = () => {
    const next = !previewBoost;
    setPreviewBoost(next);
    onHangarPreviewChange(previewShield, next);
  };

  if (gameState === GameState.TITLE) {
    const startSectorInfo = getSectorConfig(maxReachedSector);
    const activeShip = getShipSpec(profile.selectedShip);

    return (
      <div className="fixed inset-0 z-30 pointer-events-none flex flex-col justify-between px-6 py-5 sm:px-10 md:px-14 md:py-9">
        {/* Soft borderless atmospheric left-margin gradient so Earth, Sun, Moon & Fighter shine unobstructed */}
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none hidden md:block"
          style={{
            background:
              'linear-gradient(100deg, rgba(2, 5, 13, 0.78) 0%, rgba(2, 5, 13, 0.44) 28%, rgba(2, 5, 13, 0.06) 52%, rgba(2, 5, 13, 0) 70%)',
          }}
        />
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none md:hidden"
          style={{
            background:
              'linear-gradient(180deg, rgba(2, 5, 13, 0.62) 0%, rgba(2, 5, 13, 0.25) 38%, rgba(2, 5, 13, 0.84) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="fixed inset-x-0 bottom-0 h-28 pointer-events-none"
          style={{
            background:
              'linear-gradient(0deg, rgba(2, 5, 13, 0.74) 0%, rgba(2, 5, 13, 0.18) 55%, rgba(2, 5, 13, 0) 100%)',
          }}
        />

        {/* Top Bar: Floating Pilot Status (Left) | Compact Quality Popover & Audio Toggle (Right) */}
        <header className="relative z-20 flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] sm:text-xs font-medium text-slate-300/95 hud-stroke">
            <span className="font-semibold text-slate-50 tracking-wide uppercase whitespace-nowrap">
              {activeShip.name}
            </span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className="hud-num text-amber-300 font-semibold whitespace-nowrap">
              {profile.credits.toLocaleString()} CR
            </span>
            <span aria-hidden="true" className="hidden sm:inline text-slate-500">·</span>
            <span className="hud-num text-sky-300 whitespace-nowrap">
              SEC {String(maxReachedSector).padStart(2, '0')}·{TOTAL_SECTORS}
            </span>
            {highScore > 0 && (
              <>
                <span aria-hidden="true" className="hidden md:inline text-slate-500">·</span>
                <span className="hidden md:inline hud-num text-slate-200 whitespace-nowrap">
                  BEST {highScore.toLocaleString()}
                </span>
              </>
            )}
          </div>

          <div className="relative pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              data-testid="btn-quality-toggle"
              aria-expanded={qualityMenuOpen}
              onClick={() => setQualityMenuOpen((open) => !open)}
              className={`h-10 px-3.5 clip-chamfer-sm flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] transition-colors cursor-pointer ${
                qualityMenuOpen
                  ? 'bg-sky-400 text-slate-950'
                  : 'bg-[#071122]/80 text-slate-200 hover:bg-[#10213d] hover:text-white'
              }`}
              style={{ fontFamily: 'var(--font-display)' }}
            >
              <span className="w-1.5 h-1.5 bg-current" aria-hidden="true" />
              <span>{TIER_DISPLAY_NAME[activeTier]}</span>
            </button>

            <button
              type="button"
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              onClick={onToggleMute}
              className="w-10 h-10 clip-chamfer-sm flex items-center justify-center bg-[#071122]/80 text-slate-200 hover:bg-[#10213d] hover:text-white transition-colors cursor-pointer"
            >
              <VolumeIcon muted={muted} />
            </button>

            {qualityMenuOpen && (
              <div
                data-testid="quality-popover"
                className="absolute right-0 top-12 w-72 bg-[#060d1b]/96 border border-slate-700/80 p-4 shadow-2xl clip-chamfer-sm z-30"
              >
                <QualitySelector
                  quality={quality}
                  activeTier={activeTier}
                  onChange={(q) => {
                    onChangeQuality(q);
                  }}
                />
              </div>
            )}
          </div>
        </header>

        {/* Left-Aligned Open Floating AAA Game Title & Unboxed Menu */}
        <main className="relative z-10 pointer-events-auto w-full max-w-[380px] flex flex-col gap-7 md:gap-8 my-auto pt-4 pb-2">
          {/* Floating Wordmark (Zero enclosing container box!) */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3.5">
              <StratosEmblem className="w-11 h-11 md:w-13 md:h-13 shrink-0" />
              <div className="flex flex-col">
                <h1
                  className="text-5xl sm:text-6xl md:text-[4.25rem] font-bold tracking-[0.15em] text-slate-50 leading-none title-wordmark"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  STRATOS
                </h1>
                <div className="flex items-center gap-2.5 mt-1.5">
                  <span className="h-[2px] w-7 bg-amber-400" aria-hidden="true" />
                  <span className="text-[11px] sm:text-xs font-semibold text-sky-200/90 tracking-[0.26em] uppercase hud-stroke">
                    Orbital Intercept
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Primary Chamfered Launch CTA + Unboxed Floating Secondary Game Menu */}
          <nav aria-label="Main Menu" className="flex flex-col gap-3">
            <button
              type="button"
              data-start="true"
              onClick={() => onStartSector(maxReachedSector)}
              className="group relative w-full py-4 px-6 clip-chamfer bg-slate-50 text-slate-950 hover:bg-amber-400 active:scale-[0.985] transition-all duration-150 cursor-pointer flex items-center justify-between shadow-[0_12px_36px_rgba(2,8,20,0.65)]"
            >
              <div className="flex flex-col items-start text-left">
                <span
                  className="text-base sm:text-lg font-bold tracking-[0.14em] uppercase leading-none"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Play Campaign
                </span>
                <span className="text-[11px] font-semibold tracking-wider text-slate-700 mt-1">
                  {startSectorInfo.hasBoss
                    ? `BOSS · Sector ${String(startSectorInfo.sectorNumber).padStart(2, '0')} · ${startSectorInfo.name}`
                    : `Sector ${String(startSectorInfo.sectorNumber).padStart(2, '0')} · ${startSectorInfo.name}`}
                </span>
              </div>
              <LaunchArrowIcon className="w-5 h-5 shrink-0 transition-transform duration-150 group-hover:translate-x-1.5" />
            </button>

            {/* Unboxed Floating Menu Rows — Sleek left accent bar glides on hover */}
            <div className="flex flex-col gap-1 pt-2">
              <button
                type="button"
                data-testid="btn-endless"
                onClick={onStartEndless}
                className="group flex items-center justify-between py-2.5 pl-4 pr-3 text-left transition-all duration-150 hover:translate-x-1.5 cursor-pointer relative"
              >
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-2 bottom-2 w-[3px] bg-slate-500/60 group-hover:bg-sky-400 transition-colors"
                />
                <span
                  className="text-sm sm:text-base font-bold tracking-[0.14em] uppercase text-slate-100 group-hover:text-sky-300 transition-colors hud-stroke"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Endless Sortie
                </span>
                <span className="hud-num text-xs font-semibold text-sky-300/90 hud-stroke">
                  {profile.endlessHighScore > 0 ? profile.endlessHighScore.toLocaleString() : '∞'}
                </span>
              </button>

              <button
                type="button"
                data-testid="btn-hangar"
                onClick={onOpenHangar}
                className="group flex items-center justify-between py-2.5 pl-4 pr-3 text-left transition-all duration-150 hover:translate-x-1.5 cursor-pointer relative"
              >
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-2 bottom-2 w-[3px] bg-amber-400/70 group-hover:bg-amber-300 transition-colors"
                />
                <span
                  className="text-sm sm:text-base font-bold tracking-[0.14em] uppercase text-slate-100 group-hover:text-amber-300 transition-colors hud-stroke"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Hangar & Fleet
                </span>
                <span className="hud-num text-xs font-semibold text-amber-300 hud-stroke">
                  {profile.credits.toLocaleString()} CR
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenMap}
                className="group flex items-center justify-between py-2.5 pl-4 pr-3 text-left transition-all duration-150 hover:translate-x-1.5 cursor-pointer relative"
              >
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-2 bottom-2 w-[3px] bg-slate-500/60 group-hover:bg-slate-100 transition-colors"
                />
                <span
                  className="text-sm sm:text-base font-bold tracking-[0.14em] uppercase text-slate-200 group-hover:text-white transition-colors hud-stroke"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Sector Map
                </span>
                <span className="hud-num text-xs font-medium text-slate-300/90 hud-stroke">
                  {String(maxReachedSector).padStart(2, '0')} / {TOTAL_SECTORS}
                </span>
              </button>
            </div>
          </nav>
        </main>

        {/* Bottom Safe Margin Quiet Controls Hint */}
        <footer className="relative z-10 text-[11px] font-medium text-slate-300/80 tracking-wide hud-stroke flex items-center justify-between gap-4">
          <span className="hidden md:inline">
            WASD Fly · LMB / F Fire · RMB / R Missile · Shift Focus · E Roll · Space EMP
          </span>
          <span className="md:hidden">
            Drag to Fly · Tap Controls to Engage
          </span>
          <span className="hidden sm:inline text-slate-400/80">
            {startSectorInfo.biome.name}
          </span>
        </footer>
      </div>
    );
  }

  // INTERACTIVE 3D HANGAR & UPGRADE WORKSHOP (Live 3D rotating ship showcase on the right!)
  if (gameState === GameState.HANGAR) {
    const resolved = resolveLoadoutStats({
      shipId: profile.selectedShip,
      upgrades: profile.upgrades,
    });

    return (
      <div className="fixed inset-0 z-40 pointer-events-none flex flex-col md:flex-row">
        <div className="pointer-events-auto w-full md:w-[440px] h-full bg-[#050a14]/95 border-r border-slate-700/80 flex flex-col">
          <div className="px-6 py-5 border-b border-slate-800 flex items-center justify-between">
            <div>
              <h2
                className="text-xl font-bold uppercase tracking-wider text-slate-50"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Orbital Hangar
              </h2>
              <div className="text-xs text-amber-300 hud-num font-semibold mt-0.5">
                Available Balance · {profile.credits.toLocaleString()} CR
              </div>
            </div>
            <button
              type="button"
              onClick={onReturnTitle}
              className="px-4 py-2 bg-[#0d182b] border border-slate-600 text-slate-100 text-xs font-semibold uppercase tracking-wider hover:bg-slate-800 cursor-pointer"
            >
              Back
            </button>
          </div>

          {/* Fleet vs Upgrades Tabs */}
          <div className="grid grid-cols-2 gap-1 p-3 border-b border-slate-800/80 bg-[#040811]">
            <button
              type="button"
              onClick={() => setHangarTab('fleet')}
              className={`py-2 text-xs font-bold uppercase tracking-wider cursor-pointer ${
                hangarTab === 'fleet'
                  ? 'bg-slate-100 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Aircraft Fleet (3)
            </button>
            <button
              type="button"
              onClick={() => setHangarTab('upgrades')}
              className={`py-2 text-xs font-bold uppercase tracking-wider cursor-pointer ${
                hangarTab === 'upgrades'
                  ? 'bg-slate-100 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Systems Upgrades
            </button>
          </div>

          {/* Tab Content */}
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
            {hangarTab === 'fleet' ? (
              SHIP_SPECS.map((ship) => {
                const owned = profile.unlockedShips.includes(ship.id);
                const equipped = profile.selectedShip === ship.id;
                const canAfford = profile.credits >= ship.cost;
                return (
                  <div
                    key={ship.id}
                    className={`p-4 border flex flex-col gap-3 transition-colors ${
                      equipped
                        ? 'bg-[#0c1b33] border-sky-400'
                        : 'bg-[#08101f] border-slate-700/80 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                          {ship.role}
                        </div>
                        <div
                          className="text-base font-bold text-slate-50 mt-0.5"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          {ship.name}
                        </div>
                      </div>
                      <span
                        className="w-3 h-3 mt-1 shrink-0"
                        style={{ backgroundColor: ship.accentColor }}
                      />
                    </div>

                    <p className="text-xs text-slate-400 leading-relaxed">
                      {ship.description}
                    </p>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] text-slate-300">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Base Hull</span>
                        <span className="hud-num font-semibold">{ship.maxHp}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Cannons</span>
                        <span className="hud-num font-semibold">{ship.salvoCount}× Rail</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Agility</span>
                        <span className="hud-num font-semibold">{Math.round(ship.agilityMul * 100)}%</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Missiles</span>
                        <span className="hud-num font-semibold">{ship.missileCap} Cap</span>
                      </div>
                    </div>

                    {owned ? (
                      <button
                        type="button"
                        onClick={() => onSelectShip(ship.id)}
                        className={`w-full py-2.5 text-xs font-bold uppercase tracking-wider cursor-pointer ${
                          equipped
                            ? 'bg-sky-400 text-slate-950'
                            : 'bg-slate-800 text-slate-100 hover:bg-slate-700'
                        }`}
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {equipped ? 'Equipped · Active Craft' : 'Equip Craft'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => onPurchaseShip(ship.id)}
                        className={`w-full py-2.5 text-xs font-bold uppercase tracking-wider ${
                          canAfford
                            ? 'bg-amber-400 text-slate-950 hover:bg-amber-300 cursor-pointer'
                            : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                        }`}
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {canAfford ? `Unlock · ${ship.cost} CR` : `Need ${ship.cost} CR`}
                      </button>
                    )}
                  </div>
                );
              })
            ) : (
              UPGRADE_SPECS.map((upg) => {
                const lv = profile.upgrades[upg.key] ?? 0;
                const cost = getUpgradeCost(upg.key, lv);
                const canAfford = cost !== null && profile.credits >= cost;
                return (
                  <div
                    key={upg.key}
                    className="p-4 bg-[#08101f] border border-slate-700/80 flex flex-col gap-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div
                        className="text-sm font-bold text-slate-100"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {upg.name}
                      </div>
                      <span className="hud-num text-xs font-semibold text-sky-300">
                        LV {lv} / {upg.maxLevel}
                      </span>
                    </div>

                    <p className="text-xs text-slate-400">{upg.shortDesc}</p>

                    <div className="grid grid-cols-5 gap-1">
                      {[1, 2, 3, 4, 5].map((pip) => (
                        <div
                          key={pip}
                          className={`h-1.5 ${pip <= lv ? 'bg-sky-400' : 'bg-slate-800'}`}
                        />
                      ))}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-emerald-400 font-medium">
                        {upg.bonusPerLevelLabel}
                      </span>
                      {cost === null ? (
                        <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                          MAXED
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => onPurchaseUpgrade(upg.key)}
                          className={`px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider ${
                            canAfford
                              ? 'bg-amber-400 text-slate-950 hover:bg-amber-300 cursor-pointer'
                              : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                          }`}
                        >
                          Upgrade · {cost} CR
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Active Combat Spec Footer */}
          <div className="px-5 py-3.5 border-t border-slate-800 bg-[#040812] grid grid-cols-4 gap-2 text-center">
            <div>
              <div className="text-[10px] uppercase text-slate-500">Hull</div>
              <div className="hud-num text-sm font-bold text-slate-100">{resolved.maxHp}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Bolt DMG</div>
              <div className="hud-num text-sm font-bold text-sky-300">{resolved.boltDamage}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Shield</div>
              <div className="hud-num text-sm font-bold text-emerald-400">{resolved.shieldDuration.toFixed(1)}s</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Missiles</div>
              <div className="hud-num text-sm font-bold text-amber-300">{resolved.missileCap}</div>
            </div>
          </div>
        </div>

        {/* Open Hangar Bay Interactive Inspection Controls (Right 70% Showcase) */}
        <div className="hidden md:flex flex-1 flex-col justify-end items-end p-7 pointer-events-none">
          <div className="pointer-events-auto flex flex-col items-end gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="btn-preview-shield"
                onClick={toggleShieldPreview}
                className={`px-3.5 py-2 text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                  previewShield
                    ? 'bg-sky-400 text-slate-950 border-sky-300'
                    : 'bg-[#060d1c]/90 text-slate-200 border-slate-700 hover:border-sky-400'
                }`}
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {previewShield ? 'Aegis Shield · ON' : 'Test Aegis Shield'}
              </button>
              <button
                type="button"
                data-testid="btn-preview-boost"
                onClick={toggleBoostPreview}
                className={`px-3.5 py-2 text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                  previewBoost
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : 'bg-[#060d1c]/90 text-slate-200 border-slate-700 hover:border-amber-400'
                }`}
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {previewBoost ? 'Afterburner · MAX' : 'Test Afterburner'}
              </button>
            </div>
            <div className="text-[11px] font-medium text-slate-300/80 tracking-wide hud-stroke">
              Drag aircraft to inspect 360°
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (gameState === GameState.MAP) {
    return (
      <div className="fixed inset-0 z-40 pointer-events-auto bg-[#050912]/96 flex flex-col">
        <div className="flex items-center justify-between px-5 md:px-10 py-5 border-b border-slate-800">
          <div>
            <h2
              className="text-xl md:text-2xl font-bold tracking-wider uppercase text-slate-50"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Sector Campaign
            </h2>
            <div className="text-xs text-slate-400 mt-0.5">
              {maxReachedSector} of {TOTAL_SECTORS} sectors unlocked · Dreadnought Boss every 5th sector
            </div>
          </div>
          <button
            type="button"
            onClick={onReturnTitle}
            className="px-5 py-2.5 bg-[#0d182b] border border-slate-600 text-slate-100 text-xs font-semibold uppercase tracking-wider hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            Back
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 md:px-10 py-6">
          <div className="max-w-4xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {SECTOR_CONFIGS.map((info) => {
              const sectorNum = info.sectorNumber;
              const locked = sectorNum > maxReachedSector;
              const isCurrent = sectorNum === currentSector;
              const isCleared = sectorNum < maxReachedSector;

              return (
                <button
                  key={sectorNum}
                  ref={isCurrent ? activeSectorRef : null}
                  type="button"
                  disabled={locked}
                  onClick={() => onStartSector(sectorNum)}
                  className={`text-left p-4 border transition-colors flex flex-col gap-2 ${
                    locked
                      ? 'bg-[#070d18] border-slate-800/70 opacity-45 cursor-not-allowed'
                      : isCurrent
                        ? 'bg-[#10203a] border-sky-400 cursor-pointer hover:bg-[#152b4d]'
                        : info.hasBoss
                          ? 'bg-[#170c16] border-rose-500/60 cursor-pointer hover:bg-[#221020]'
                          : 'bg-[#0a1324] border-slate-700/75 cursor-pointer hover:border-slate-500 hover:bg-[#101e36]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="hud-num text-xs font-bold text-slate-400">
                      SECTOR {String(sectorNum).padStart(3, '0')}
                    </span>
                    <span
                      className={`text-[11px] font-semibold uppercase tracking-wide ${
                        info.hasBoss
                          ? 'text-rose-400'
                          : locked
                            ? 'text-slate-500'
                            : isCleared
                              ? 'text-emerald-400'
                              : 'text-sky-300'
                      }`}
                    >
                      {info.hasBoss ? 'BOSS' : locked ? 'Locked' : isCleared ? 'Cleared' : 'Ready'}
                    </span>
                  </div>
                  <div className="text-base font-semibold text-slate-100 truncate">
                    {info.name}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span
                      className="w-2.5 h-2.5 shrink-0"
                      style={{ backgroundColor: info.biome.accentHex }}
                    />
                    <span className="truncate">{info.biome.name}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (gameState === GameState.PAUSED) {
    return (
      <div className="fixed inset-0 z-40 pointer-events-auto bg-[#040811]/82 flex items-center justify-center p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-heading"
          className="w-full max-w-sm bg-[#091222] border border-slate-700 p-7 flex flex-col gap-6 shadow-2xl"
        >
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Sector {String(currentSector).padStart(2, '0')}
            </div>
            <h2
              id="pause-heading"
              className="text-2xl font-bold uppercase tracking-wider text-slate-50 mt-1"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Flight Paused
            </h2>
          </div>

          <QualitySelector
            quality={quality}
            activeTier={activeTier}
            onChange={onChangeQuality}
          />

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onResume}
              className="w-full py-3 px-5 bg-slate-50 text-slate-950 font-bold text-sm uppercase tracking-wider hover:bg-amber-400 cursor-pointer"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Resume
            </button>
            <button
              type="button"
              onClick={onRestartRun}
              className="w-full py-3 px-5 bg-[#101e36] text-slate-100 font-semibold text-sm uppercase tracking-wider border border-slate-600 hover:bg-[#182c4e] cursor-pointer"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Restart Flight
            </button>
            <button
              type="button"
              onClick={onReturnTitle}
              className="w-full py-3 px-5 bg-transparent text-slate-300 font-semibold text-sm uppercase tracking-wider border border-slate-700 hover:border-slate-500 hover:text-white cursor-pointer"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Main Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (gameState === GameState.SECTOR_COMPLETE && lastStats) {
    return (
      <div className="fixed inset-0 z-40 pointer-events-auto bg-[#040811]/84 flex items-center justify-center p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sector-complete-heading"
          className="w-full max-w-md bg-[#091222] border border-emerald-500/50 p-7 flex flex-col gap-6 shadow-2xl"
        >
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Sector {String(lastStats.sectorNumber).padStart(2, '0')} Cleared
            </div>
            <h2
              id="sector-complete-heading"
              className="text-3xl font-bold uppercase tracking-wide text-slate-50 mt-1"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {lastStats.sectorName}
            </h2>
            <div className="text-xs text-slate-400 mt-1">{lastStats.biomeName}</div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-[#060c17] border border-slate-800 p-4">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
              <div className="hud-num text-lg font-bold text-slate-50 mt-0.5">
                {lastStats.score.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Credits</div>
              <div className="hud-num text-lg font-bold text-amber-300 mt-0.5">
                +{lastStats.creditsEarned}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Kills</div>
              <div className="hud-num text-lg font-bold text-sky-300 mt-0.5">
                {lastStats.enemiesDestroyed}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Hull</div>
              <div className="hud-num text-lg font-bold text-emerald-400 mt-0.5">
                {lastStats.hpRemaining}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              data-start="true"
              onClick={onNextSector}
              className="w-full py-3.5 px-6 bg-slate-50 text-slate-950 font-bold text-sm uppercase tracking-wider hover:bg-amber-400 cursor-pointer"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Next Sector
            </button>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onOpenHangar}
                className="py-3 px-4 bg-[#101e36] text-amber-300 font-semibold text-xs uppercase tracking-wider border border-amber-500/40 hover:bg-[#182c4e] cursor-pointer"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Hangar & Upgrades
              </button>
              <button
                type="button"
                onClick={onReturnTitle}
                className="py-3 px-4 bg-[#101e36] text-slate-200 font-semibold text-xs uppercase tracking-wider border border-slate-700 hover:bg-[#182c4e] cursor-pointer"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (gameState === GameState.VICTORY && lastStats) {
    return (
      <div className="fixed inset-0 z-40 pointer-events-auto bg-[#040811]/88 flex items-center justify-center p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="victory-heading"
          className="w-full max-w-md bg-[#091222] border border-amber-400/60 p-8 flex flex-col gap-6 shadow-2xl"
        >
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
              All {TOTAL_SECTORS} Sectors Complete
            </div>
            <h2
              id="victory-heading"
              className="text-4xl font-bold uppercase tracking-wider text-slate-50 mt-1"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Victory
            </h2>
          </div>

          <div className="grid grid-cols-3 gap-3 bg-[#060c17] border border-slate-800 p-4">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Final Score</div>
              <div className="hud-num text-xl font-bold text-slate-50 mt-0.5">
                {lastStats.score.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Credits</div>
              <div className="hud-num text-xl font-bold text-amber-400 mt-0.5">
                +{lastStats.creditsEarned}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Hostiles</div>
              <div className="hud-num text-xl font-bold text-emerald-400 mt-0.5">
                {lastStats.enemiesDestroyed}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              data-start="true"
              onClick={() => onStartSector(1)}
              className="w-full py-3.5 px-6 bg-slate-50 text-slate-950 font-bold text-sm uppercase tracking-wider hover:bg-amber-400 cursor-pointer"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Play Again
            </button>
            <button
              type="button"
              onClick={onReturnTitle}
              className="w-full py-3 px-6 bg-[#101e36] text-slate-200 font-semibold text-sm uppercase tracking-wider border border-slate-700 hover:bg-[#182c4e] cursor-pointer"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Main Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (gameState === GameState.GAME_OVER && lastStats) {
    return (
      <div className="fixed inset-0 z-40 pointer-events-auto bg-[#040811]/86 flex items-center justify-center p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gameover-heading"
          className="w-full max-w-md bg-[#091222] border border-rose-500/50 p-7 flex flex-col gap-6 shadow-2xl"
        >
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-rose-400">
              {lastStats.mode === 'endless'
                ? `Hull Breached · Endless Wave ${lastStats.waveNumber}`
                : `Hull Breached · Sector ${String(lastStats.sectorNumber).padStart(2, '0')}`}
            </div>
            <h2
              id="gameover-heading"
              className="text-3xl font-bold uppercase tracking-wider text-slate-50 mt-1"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Flight Lost
            </h2>
            <div className="text-xs text-slate-400 mt-1">
              {lastStats.sectorName} · {lastStats.enemiesDestroyed} targets destroyed
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 bg-[#060c17] border border-slate-800 p-4">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Score</div>
              <div className="hud-num text-xl font-bold text-slate-50 mt-0.5">
                {lastStats.score.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Credits</div>
              <div className="hud-num text-xl font-bold text-amber-300 mt-0.5">
                +{lastStats.creditsEarned}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Best</div>
              <div className="hud-num text-xl font-bold text-sky-300 mt-0.5">
                {lastStats.highScore.toLocaleString()}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              data-start="true"
              onClick={onRestartRun}
              className="w-full py-3.5 px-6 bg-slate-50 text-slate-950 font-bold text-sm uppercase tracking-wider hover:bg-amber-400 cursor-pointer"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Try Again
            </button>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onOpenHangar}
                className="py-3 px-4 bg-[#101e36] text-amber-300 font-semibold text-xs uppercase tracking-wider border border-amber-500/40 hover:bg-[#182c4e] cursor-pointer"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Hangar
              </button>
              <button
                type="button"
                onClick={onReturnTitle}
                className="py-3 px-4 bg-[#101e36] text-slate-200 font-semibold text-xs uppercase tracking-wider border border-slate-700 hover:bg-[#182c4e] cursor-pointer"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
});

GameModals.displayName = 'GameModals';
