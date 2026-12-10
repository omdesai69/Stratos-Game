import React from 'react';
import { HudSnapshot } from '../game/types';
import { EmpIcon, HullIcon, PauseIcon, RollIcon, ShieldIcon, VolumeIcon } from './HudIcons';

interface HudOverlayProps {
  hud: HudSnapshot;
  muted: boolean;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onPause: () => void;
  onTriggerRoll: () => void;
  onTriggerEmp: () => void;
  onTriggerMissile: () => void;
  onTouchFireChange: (active: boolean) => void;
  onTouchFocusChange: (active: boolean) => void;
}

const CALLOUT_COLORS: Record<HudSnapshot['calloutTone'], string> = {
  cyan: 'text-sky-300 border-sky-400/50 bg-[#071324]/92',
  amber: 'text-amber-300 border-amber-400/50 bg-[#1c1306]/92',
  emerald: 'text-emerald-300 border-emerald-400/50 bg-[#061c16]/92',
  rose: 'text-rose-300 border-rose-400/55 bg-[#220911]/92',
};

const HULL_PIP_INDICES = [1, 2, 3, 4, 5] as const;

export const HudOverlay: React.FC<HudOverlayProps> = React.memo(({
  hud,
  muted,
  onToggleMute,
  onToggleCamera,
  onPause,
  onTriggerRoll,
  onTriggerEmp,
  onTriggerMissile,
  onTouchFireChange,
  onTouchFocusChange,
}) => {
  const hpPct = hud.maxHp > 0 ? Math.round((hud.hp / hud.maxHp) * 100) : 0;
  const ghostPct = hud.maxHp > 0 ? Math.max(0, Math.min(1, hud.ghostHp / hud.maxHp)) : 0;
  const filledPips = Math.ceil((hpPct / 100) * HULL_PIP_INDICES.length);
  const lowHp = hpPct <= 34;
  const empReady = hud.empEnergy >= 100;

  return (
    <div className="fixed inset-0 pointer-events-none z-20 flex flex-col justify-between p-4 md:p-6">
      {lowHp && (
        <div
          className="fixed inset-0 pointer-events-none transition-opacity duration-300"
          style={{
            boxShadow: 'inset 0 0 90px rgba(244, 63, 94, 0.45)',
          }}
        />
      )}

      {/* TOP ROW: Score + Progress (Left) | Boss Dreadnought Bar (Center, only when active) | Controls (Right) */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-2 max-w-[54vw] sm:max-w-xs">
          <div className="flex items-baseline gap-3">
            <div>
              <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
                {hud.mode === 'endless' ? `Endless · Wave ${String(hud.waveNumber).padStart(2, '0')}` : 'Score'}
              </div>
              <div
                data-testid="hud-score"
                className="hud-num hud-stroke text-2xl sm:text-3xl font-bold text-slate-50 leading-none"
              >
                {hud.score.toLocaleString()}
              </div>
            </div>

            {hud.combo > 1 && (
              <div className="hud-num hud-stroke text-lg sm:text-xl font-bold text-amber-400 leading-none">
                {hud.combo}x
              </div>
            )}

            {hud.creditsEarned > 0 && (
              <div className="hud-num text-xs font-semibold text-amber-300/90 leading-none">
                +{hud.creditsEarned} CR
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1 w-44 sm:w-56">
            <div className="flex items-center justify-between text-[11px] text-slate-300">
              <span className="font-medium truncate">
                {hud.mode === 'endless'
                  ? hud.biomeName
                  : `Sector ${String(hud.sectorNumber).padStart(2, '0')} · ${hud.sectorName}`}
              </span>
              <span className="hud-num text-slate-400 ml-2 shrink-0">{hud.progress}%</span>
            </div>
            <div className="w-full h-1.5 bg-[#0a1220]/85 border border-slate-700/70 overflow-hidden">
              <div
                className="h-full transition-transform duration-150 origin-left will-change-transform"
                style={{
                  transform: `scaleX(${Math.max(0.01, hud.progress / 100)})`,
                  backgroundColor: hud.isWarping ? '#38bdf8' : hud.accentHex,
                }}
              />
            </div>
          </div>
        </div>

        {/* BOSS DREADNOUGHT HEALTH BAR (Only visible during active Boss encounter) */}
        {hud.bossActive && (
          <div
            data-testid="hud-boss-bar"
            className="hidden sm:flex flex-col gap-1.5 w-72 md:w-96 bg-[#070d1a]/92 border border-rose-500/60 px-4 py-2.5"
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span
                className="font-bold tracking-wider uppercase text-rose-300 truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {hud.bossName}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[10px] text-slate-400 uppercase">Shields</span>
                {[0, 1].map((idx) => (
                  <span
                    key={idx}
                    className={`w-2.5 h-2.5 border ${
                      idx < hud.bossShieldNodesAlive
                        ? 'bg-sky-400 border-sky-200'
                        : 'bg-slate-900 border-slate-700'
                    }`}
                  />
                ))}
              </div>
            </div>
            <div className="w-full h-2 bg-slate-950 border border-rose-900/80 overflow-hidden">
              <div
                className="h-full bg-rose-500 origin-left transition-transform duration-100 will-change-transform"
                style={{ transform: `scaleX(${Math.max(0.01, hud.bossHpRatio)})` }}
              />
            </div>
          </div>
        )}

        {/* Top-Right Compact Utility Controls */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Toggle camera angle"
            title="Toggle Camera [V]"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleCamera();
            }}
            className="hidden sm:flex h-11 px-3 items-center justify-center bg-[#08101e]/85 border border-slate-700/80 text-[11px] font-semibold uppercase tracking-wider text-slate-200 hover:bg-[#112038] hover:border-slate-500 transition-colors cursor-pointer"
          >
            {hud.cameraMode === 'chase' ? 'Wide' : 'Close'}
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-11 h-11 flex items-center justify-center bg-[#08101e]/85 border border-slate-700/80 text-slate-200 hover:bg-[#112038] hover:border-slate-500 transition-colors cursor-pointer"
          >
            <VolumeIcon muted={muted} />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Pause game"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-11 h-11 flex items-center justify-center bg-[#08101e]/85 border border-slate-700/80 text-slate-200 hover:bg-[#112038] hover:border-slate-500 transition-colors cursor-pointer"
          >
            <PauseIcon />
          </button>
        </div>
      </div>

      {/* Mobile Boss Bar */}
      {hud.bossActive && (
        <div className="sm:hidden fixed top-24 left-4 right-4 bg-[#070d1a]/92 border border-rose-500/60 px-3 py-2 flex flex-col gap-1">
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-bold uppercase tracking-wider text-rose-300 truncate">{hud.bossName}</span>
            <span className="hud-num text-sky-300">SHD {hud.bossShieldNodesAlive}/2</span>
          </div>
          <div className="w-full h-1.5 bg-slate-950 overflow-hidden">
            <div
              className="h-full bg-rose-500 origin-left will-change-transform"
              style={{ transform: `scaleX(${Math.max(0.01, hud.bossHpRatio)})` }}
            />
          </div>
        </div>
      )}

      {/* TRANSIENT COMBAT CALLOUT */}
      {hud.calloutText && (
        <div
          key={hud.calloutId}
          className="fixed top-24 sm:top-20 left-1/2 -translate-x-1/2 pointer-events-none"
        >
          <div
            className={`px-4 py-1 border text-xs font-bold tracking-widest uppercase whitespace-nowrap clip-chamfer-sm ${CALLOUT_COLORS[hud.calloutTone]}`}
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {hud.calloutText}
          </div>
        </div>
      )}

      {/* PERIPHERAL THREAT ORIGIN CHEVRONS (Shows exact flank of charging drones/turrets & arming laser gates) */}
      {hud.threats.length > 0 && (
        <div className="fixed inset-0 pointer-events-none" aria-hidden="true">
          {hud.threats.map((th, idx) => {
            const leftPct = Math.max(12, Math.min(88, 50 + th.x * 34));
            const topPct = Math.max(20, Math.min(72, 46 - th.y * 24));
            const isLaser = th.kind === 'laser';
            const isHigh = th.urgency > 0.65;
            const label =
              th.kind === 'laser'
                ? 'LASER GATE'
                : th.kind === 'turret'
                  ? 'TURRET LOCK'
                  : 'DRONE LOCK';
            return (
              <div
                key={idx}
                className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5"
                style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              >
                <span
                  className={`w-2 h-2 rotate-45 ${
                    isLaser
                      ? 'bg-amber-400'
                      : isHigh
                        ? 'bg-rose-500'
                        : 'bg-amber-400'
                  }`}
                />
                <span
                  className={`text-[10px] font-bold tracking-[0.14em] uppercase hud-stroke whitespace-nowrap ${
                    isLaser
                      ? 'text-amber-300'
                      : isHigh
                        ? 'text-rose-400'
                        : 'text-amber-300'
                  }`}
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {label}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* BOTTOM ROW: Hull + Ordnance (Left) | Systems + Touch Controls (Right) */}
      <div className="flex items-end justify-between gap-3">
        {/* Bottom-Left Hull, Aegis Shield & Weapons Readout */}
        <div className="flex flex-col gap-2 bg-[#070e1b]/88 border border-slate-700/75 px-3.5 py-2.5 min-w-[164px] sm:min-w-[232px]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <HullIcon className="w-4 h-4 shrink-0" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Hull
              </span>
            </div>
            <span
              data-testid="hud-hp"
              className={`hud-num text-sm font-bold ${lowHp ? 'text-rose-400' : 'text-slate-100'}`}
            >
              {hud.hp} / {hud.maxHp}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1">
            {HULL_PIP_INDICES.map((pipIndex) => {
              const isFull = pipIndex <= filledPips;
              const isDamagedEdge = pipIndex === filledPips && hpPct < pipIndex * 20;
              return (
                <div
                  key={pipIndex}
                  className={`h-2 border ${
                    isFull
                      ? lowHp
                        ? 'bg-rose-500 border-rose-300/60'
                        : isDamagedEdge
                          ? 'bg-amber-400 border-amber-200/60'
                          : 'bg-emerald-400 border-emerald-200/60'
                      : 'bg-slate-900/90 border-slate-700/80'
                  }`}
                />
              );
            })}
          </div>

          <div className="relative w-full h-1.5 bg-slate-900 overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 bg-rose-400/75 transition-transform duration-200 origin-left will-change-transform"
              style={{ transform: `scaleX(${ghostPct})` }}
            />
            <div
              className={`absolute inset-y-0 left-0 origin-left will-change-transform ${lowHp ? 'bg-rose-500' : 'bg-slate-100'}`}
              style={{ transform: `scaleX(${Math.max(0, hud.hp / Math.max(1, hud.maxHp))})` }}
            />
          </div>

          {hud.shieldSeconds > 0 && (
            <div className="flex items-center justify-between text-[11px] text-sky-300">
              <span className="flex items-center gap-1 font-medium">
                <ShieldIcon className="w-3.5 h-3.5" />
                Aegis Shield
              </span>
              <span className="hud-num font-semibold">{hud.shieldSeconds.toFixed(1)}s</span>
            </div>
          )}

          {/* Weapons: Plasma Heat + Homing Missiles */}
          <div className="border-t border-slate-800/90 pt-1.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[10px] gap-2">
              <span className={hud.overdriveSeconds > 0 ? 'text-purple-300 font-semibold' : hud.weaponOverheated ? 'text-rose-400 font-semibold' : 'text-sky-300 font-medium'}>
                {hud.overdriveSeconds > 0
                  ? `OVERDRIVE ${hud.overdriveSeconds.toFixed(1)}s`
                  : hud.weaponOverheated
                    ? 'COOLING'
                    : 'PLASMA [F/LMB]'}
              </span>
              <span className="hud-num text-slate-300">{hud.weaponHeat}%</span>
            </div>
            <div className="w-full h-1 bg-slate-900 overflow-hidden">
              <div
                className={`h-full origin-left will-change-transform ${
                  hud.overdriveSeconds > 0
                    ? 'bg-purple-400'
                    : hud.weaponOverheated || hud.weaponHeat > 80
                      ? 'bg-rose-500'
                      : 'bg-sky-400'
                }`}
                style={{ transform: `scaleX(${Math.max(0.02, hud.overdriveSeconds > 0 ? 1 : hud.weaponHeat / 100)})` }}
              />
            </div>

            <div className="flex items-center justify-between text-[10px]">
              <span className="text-amber-300/90 font-medium">
                Missiles<span className="hidden md:inline text-slate-400"> [R/RMB]</span>
              </span>
              <div className="flex items-center gap-1">
                {hud.lockTargetActive && (
                  <span className="text-[9px] font-bold uppercase tracking-wider text-amber-300 mr-1">
                    LOCK
                  </span>
                )}
                <span className="hud-num font-bold text-slate-100">
                  {hud.missiles}/{hud.maxMissiles}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom-Right Flight Systems + Mobile Combat Touch Triggers */}
        <div className="flex flex-col items-end gap-2">
          {empReady && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onTriggerEmp();
              }}
              className="pointer-events-auto flex items-center gap-2 px-4 py-2.5 clip-chamfer-sm bg-amber-400 text-slate-950 font-bold text-xs tracking-wider uppercase hover:bg-amber-300 active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              <EmpIcon className="w-4 h-4" />
              <span>Fire EMP · Space</span>
            </button>
          )}

          {/* Mobile Touch Combat & Evasion Triggers */}
          <div className="grid grid-cols-2 md:hidden gap-1.5 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              aria-label="Hold to fire plasma cannons"
              onPointerDown={() => onTouchFireChange(true)}
              onPointerUp={() => onTouchFireChange(false)}
              onPointerLeave={() => onTouchFireChange(false)}
              onPointerCancel={() => onTouchFireChange(false)}
              className="h-11 px-3.5 bg-sky-500/25 border border-sky-400/70 text-sky-100 text-xs font-bold uppercase tracking-wider active:bg-sky-500/45"
            >
              Fire
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Launch homing missile"
              disabled={hud.missiles <= 0}
              onClick={(e) => {
                e.currentTarget.blur();
                onTriggerMissile();
              }}
              className={`h-11 px-3 border text-xs font-bold uppercase tracking-wider ${
                hud.missiles > 0
                  ? 'bg-amber-500/25 border-amber-400/70 text-amber-100 active:scale-95'
                  : 'bg-[#070e1b]/70 border-slate-700/60 text-slate-500'
              }`}
            >
              Msl ({hud.missiles})
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Barrel Roll Evade"
              onClick={(e) => {
                e.currentTarget.blur();
                onTriggerRoll();
              }}
              disabled={!hud.rollReady}
              className={`h-10 px-3 flex items-center justify-center gap-1 border text-[11px] font-semibold uppercase tracking-wide ${
                hud.rollReady
                  ? 'bg-[#0b182c]/90 border-sky-400/60 text-sky-100 active:scale-95'
                  : 'bg-[#070e1b]/70 border-slate-700/60 text-slate-500'
              }`}
            >
              <RollIcon className="w-3.5 h-3.5" />
              <span>Roll</span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Hold to Slow Time Focus"
              onPointerDown={() => onTouchFocusChange(true)}
              onPointerUp={() => onTouchFocusChange(false)}
              onPointerLeave={() => onTouchFocusChange(false)}
              onPointerCancel={() => onTouchFocusChange(false)}
              className={`h-10 px-3 border text-[11px] font-semibold uppercase tracking-wide ${
                hud.isFocusing
                  ? 'bg-sky-500/30 border-sky-300 text-sky-100'
                  : 'bg-[#0b182c]/90 border-slate-600/80 text-slate-200'
              }`}
            >
              Focus
            </button>
          </div>

          {/* Systems Readout Panel */}
          <div className="bg-[#070e1b]/88 border border-slate-700/75 px-3 py-2.5 sm:px-3.5 min-w-[164px] sm:min-w-[238px] flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 whitespace-nowrap">
                Velocity
              </span>
              <span className="hud-num text-sm sm:text-lg font-bold text-slate-100 leading-none whitespace-nowrap">
                MACH {hud.machSpeed.toFixed(1)}
              </span>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px] gap-2">
                <span className="text-amber-300/95 font-medium whitespace-nowrap">
                  EMP<span className="hidden md:inline text-amber-300/70"> [Space]</span>
                </span>
                <span className="hud-num text-slate-200">{hud.empEnergy}%</span>
              </div>
              <div className="w-full h-1.5 bg-slate-900 overflow-hidden">
                <div
                  className={`h-full origin-left will-change-transform ${empReady ? 'bg-amber-400' : 'bg-amber-500/80'}`}
                  style={{ transform: `scaleX(${Math.max(0.01, hud.empEnergy / 100)})` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[10px] text-slate-300 gap-1">
                  <span className="whitespace-nowrap">
                    Focus<span className="hidden md:inline text-slate-400"> [Shift]</span>
                  </span>
                  <span className="hud-num text-slate-100">{hud.focus}%</span>
                </div>
                <div className="w-full h-1 bg-slate-900 overflow-hidden">
                  <div
                    className="h-full bg-sky-400 origin-left will-change-transform"
                    style={{ transform: `scaleX(${Math.max(0.01, hud.focus / 100)})` }}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[10px] text-slate-300 gap-1">
                  <span className="whitespace-nowrap">
                    Roll<span className="hidden md:inline text-slate-400"> [E]</span>
                  </span>
                  <span className={`hud-num ${hud.rollReady ? 'text-emerald-400' : 'text-slate-400'}`}>
                    {hud.rollReady ? 'RDY' : `${Math.round(hud.rollCooldownRatio * 100)}%`}
                  </span>
                </div>
                <div className="w-full h-1 bg-slate-900 overflow-hidden">
                  <div
                    className={`h-full origin-left will-change-transform ${hud.rollReady ? 'bg-emerald-400' : 'bg-slate-500'}`}
                    style={{ transform: `scaleX(${Math.max(0.01, hud.rollCooldownRatio)})` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

HudOverlay.displayName = 'HudOverlay';
