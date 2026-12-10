import {
  PlayerLoadout,
  PlayerProfile,
  ResolvedShipStats,
  ShipId,
  ShipSpec,
  UpgradeKey,
  UpgradeLevels,
  UpgradeSpec,
} from './types';

export const SHIP_SPECS: readonly ShipSpec[] = Object.freeze([
  {
    id: 'kestrel',
    name: 'VX-9 Kestrel',
    designation: 'Stealth Orbital Interceptor',
    role: 'Balanced',
    description: 'Twin-vector stealth airframe with crisp agility, balanced armor, and precision twin plasma autocannons.',
    cost: 0,
    maxHp: 100,
    speedMul: 1.0,
    agilityMul: 1.0,
    shieldMul: 1.0,
    fireRateMul: 1.0,
    damageMul: 1.0,
    salvoCount: 2,
    missileCap: 4,
    hullColor: '#cfd8e3',
    accentColor: '#f59e0b',
    engineColor: '#38bdf8',
    canopyTint: '#c27822',
  },
  {
    id: 'valkyrie',
    name: 'F-42 Valkyrie',
    designation: 'Forward-Swept Strike Fighter',
    role: 'High-Agility Striker',
    description: 'Razor-fast forward-swept delta wings engineered for extreme lateral snap, rapid-fire pulse cannons, and 5 homing missiles.',
    cost: 650,
    maxHp: 90,
    speedMul: 1.12,
    agilityMul: 1.24,
    shieldMul: 0.92,
    fireRateMul: 1.26,
    damageMul: 0.95,
    salvoCount: 2,
    missileCap: 5,
    hullColor: '#dce6f2',
    accentColor: '#38bdf8',
    engineColor: '#22d3ee',
    canopyTint: '#0ea5e9',
  },
  {
    id: 'aegis',
    name: 'A-17 Aegis Heavy',
    designation: 'Armored Orbital Gunship',
    role: 'Heavy Gunship',
    description: 'Reinforced twin-hull titanium warship packing triple-rail plasma salvos, heavy plating, extended Aegis shields, and 6 missiles.',
    cost: 1400,
    maxHp: 145,
    speedMul: 0.96,
    agilityMul: 0.92,
    shieldMul: 1.35,
    fireRateMul: 0.94,
    damageMul: 1.25,
    salvoCount: 3,
    missileCap: 6,
    hullColor: '#b9c4d1',
    accentColor: '#f43f5e',
    engineColor: '#fb923c',
    canopyTint: '#fbbf24',
  },
]);

export const UPGRADE_SPECS: readonly UpgradeSpec[] = Object.freeze([
  {
    key: 'hull',
    name: 'Titanium Hull Plating',
    shortDesc: 'Increases maximum hull integrity for all craft.',
    maxLevel: 5,
    baseCost: 140,
    costStep: 130,
    bonusPerLevelLabel: '+15 Max Hull',
  },
  {
    key: 'weapons',
    name: 'Plasma Rail Coils',
    shortDesc: 'Boosts autocannon bolt damage and cyclic fire rate.',
    maxLevel: 5,
    baseCost: 160,
    costStep: 150,
    bonusPerLevelLabel: '+14% DPS',
  },
  {
    key: 'shield',
    name: 'Aegis Flux Capacitor',
    shortDesc: 'Extends Aegis shield duration and impact absorption.',
    maxLevel: 5,
    baseCost: 150,
    costStep: 135,
    bonusPerLevelLabel: '+1.8s Shield',
  },
  {
    key: 'thrusters',
    name: 'Vector Thrusters',
    shortDesc: 'Improves lateral handling, responsiveness, and cruise Mach.',
    maxLevel: 5,
    baseCost: 145,
    costStep: 130,
    bonusPerLevelLabel: '+7% Agility',
  },
  {
    key: 'emp',
    name: 'EMP & Ordnance Core',
    shortDesc: 'Accelerates EMP recharge, missile reload, and blast power.',
    maxLevel: 5,
    baseCost: 170,
    costStep: 150,
    bonusPerLevelLabel: '+14% Charge & +1 Missile at Lv3/5',
  },
]);

export const DEFAULT_UPGRADES: UpgradeLevels = Object.freeze({
  hull: 0,
  shield: 0,
  weapons: 0,
  thrusters: 0,
  emp: 0,
});

export const DEFAULT_PROFILE: PlayerProfile = {
  credits: 0,
  unlockedShips: ['kestrel'],
  selectedShip: 'kestrel',
  upgrades: { ...DEFAULT_UPGRADES },
  endlessHighScore: 0,
};

export function getShipSpec(shipId: ShipId): ShipSpec {
  return SHIP_SPECS.find((s) => s.id === shipId) ?? SHIP_SPECS[0];
}

export function getUpgradeCost(key: UpgradeKey, currentLevel: number): number | null {
  const spec = UPGRADE_SPECS.find((u) => u.key === key);
  if (!spec || currentLevel >= spec.maxLevel) return null;
  return spec.baseCost + currentLevel * spec.costStep;
}

export function resolveLoadoutStats(loadout?: Partial<PlayerLoadout>): ResolvedShipStats {
  const ship = getShipSpec(loadout?.shipId ?? 'kestrel');
  const upg = { ...DEFAULT_UPGRADES, ...(loadout?.upgrades ?? {}) };

  const hullLv = clampLevel(upg.hull);
  const shieldLv = clampLevel(upg.shield);
  const weaponsLv = clampLevel(upg.weapons);
  const thrustersLv = clampLevel(upg.thrusters);
  const empLv = clampLevel(upg.emp);

  const maxHp = Math.round(ship.maxHp + hullLv * 15);
  const speedMul = ship.speedMul * (1 + thrustersLv * 0.035);
  const agilityMul = ship.agilityMul * (1 + thrustersLv * 0.07);
  const shieldDuration = (11.0 + shieldLv * 1.8) * ship.shieldMul;
  const fireInterval = Math.max(0.072, (0.142 / ship.fireRateMul) * Math.pow(0.94, weaponsLv));
  const boltDamage = Math.round(24 * ship.damageMul * (1 + weaponsLv * 0.14));
  const extraMissiles = (empLv >= 3 ? 1 : 0) + (empLv >= 5 ? 1 : 0);
  const missileCap = ship.missileCap + extraMissiles;
  const missileRegenSeconds = Math.max(3.0, 5.8 - empLv * 0.48);
  const empRechargeMul = 1 + empLv * 0.14;
  const empDamage = 180 + empLv * 38;

  return {
    shipId: ship.id,
    maxHp,
    speedMul,
    agilityMul,
    shieldDuration,
    fireInterval,
    boltDamage,
    salvoCount: ship.salvoCount,
    missileCap,
    missileRegenSeconds,
    empRechargeMul,
    empDamage,
  };
}

function clampLevel(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(5, Math.floor(value)));
}
