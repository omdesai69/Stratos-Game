import React, { useEffect, useRef } from 'react';
import { StratosEngine } from '../game/StratosEngine';
import {
  GameState,
  GraphicsQuality,
  HudSnapshot,
  PlayerLoadout,
  RunStatsSnapshot,
} from '../game/types';

export interface GameViewportHandle {
  startSector: (sector: number, carryHp?: number, carryScore?: number) => void;
  startEndless: () => void;
  setLoadout: (loadout: PlayerLoadout) => void;
  setGameState: (state: GameState) => void;
  setGraphicsQuality: (quality: GraphicsQuality) => void;
  setHighScore: (score: number) => void;
  toggleCameraMode: () => void;
  triggerBarrelRoll: () => void;
  triggerEmp: () => void;
  triggerMissile: () => void;
  setTouchFire: (active: boolean) => void;
  setTouchFocus: (active: boolean) => void;
  setHangarPreview: (shieldOn: boolean, boostOn: boolean) => void;
}

interface GameViewportProps {
  initialQuality: GraphicsQuality;
  initialLoadout: PlayerLoadout;
  onEngineReady: (handle: GameViewportHandle) => void;
  onHudUpdate: (hud: HudSnapshot) => void;
  onSectorComplete: (stats: RunStatsSnapshot) => void;
  onDefeat: (stats: RunStatsSnapshot) => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onStartFromTitle: () => void;
}

export const GameViewport: React.FC<GameViewportProps> = React.memo(({
  initialQuality,
  initialLoadout,
  onEngineReady,
  onHudUpdate,
  onSectorComplete,
  onDefeat,
  onTogglePause,
  onToggleMute,
  onStartFromTitle,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const callbacksRef = useRef({
    onEngineReady,
    onHudUpdate,
    onSectorComplete,
    onDefeat,
    onTogglePause,
    onToggleMute,
    onStartFromTitle,
  });

  useEffect(() => {
    callbacksRef.current = {
      onEngineReady,
      onHudUpdate,
      onSectorComplete,
      onDefeat,
      onTogglePause,
      onToggleMute,
      onStartFromTitle,
    };
  }, [
    onEngineReady,
    onHudUpdate,
    onSectorComplete,
    onDefeat,
    onTogglePause,
    onToggleMute,
    onStartFromTitle,
  ]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new StratosEngine(
      container,
      {
        onHudUpdate: (hud) => callbacksRef.current.onHudUpdate(hud),
        onSectorComplete: (stats) => callbacksRef.current.onSectorComplete(stats),
        onDefeat: (stats) => callbacksRef.current.onDefeat(stats),
        onTogglePause: () => callbacksRef.current.onTogglePause(),
        onToggleMute: () => callbacksRef.current.onToggleMute(),
        onStartFromTitle: () => callbacksRef.current.onStartFromTitle(),
      },
      initialQuality,
      initialLoadout
    );

    callbacksRef.current.onEngineReady({
      startSector: (sector, carryHp, carryScore) => engine.startSector(sector, carryHp, carryScore),
      startEndless: () => engine.startEndless(),
      setLoadout: (loadout) => engine.setLoadout(loadout),
      setGameState: (state) => engine.setGameState(state),
      setGraphicsQuality: (q) => engine.setGraphicsQuality(q),
      setHighScore: (s) => engine.setHighScore(s),
      toggleCameraMode: () => engine.toggleCameraMode(),
      triggerBarrelRoll: () => engine.triggerBarrelRoll(),
      triggerEmp: () => engine.triggerEmp(),
      triggerMissile: () => engine.triggerMissile(),
      setTouchFire: (active) => engine.setTouchFire(active),
      setTouchFocus: (active) => engine.setTouchFocus(active),
      setHangarPreview: (shieldOn, boostOn) => engine.setHangarPreview(shieldOn, boostOn),
    });

    return () => {
      engine.dispose();
    };
    // Mount WebGLRenderer exactly once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 z-10 w-full h-full bg-[#02040a]"
      aria-label="STRATOS 3D flight viewport"
    />
  );
});

GameViewport.displayName = 'GameViewport';
