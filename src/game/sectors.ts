import { BiomePalette, SectorConfig } from './types';

export const BIOMES: readonly BiomePalette[] = [
  {
    id: 'stratosphere_dawn',
    name: 'Low Earth Orbit',
    skyZenith: '#02040a',
    skyHorizon: '#0e2848',
    planetColor: '#092b5a',
    atmosphereGlow: '#38bdf8',
    fogColor: '#06111f',
    fogDensity: 0.0022,
    sunColor: '#ffe3b3',
    sunIntensity: 1.75,
    hemiSky: '#68a4dc',
    hemiGround: '#101929',
    accentHex: '#38bdf8',
    rimColor: '#f59e0b',
    isEarthOrbit: true,
  },
  {
    id: 'karman_cobalt',
    name: 'Karman Horizon',
    skyZenith: '#010308',
    skyHorizon: '#0c2a4d',
    planetColor: '#07244b',
    atmosphereGlow: '#2ca9e8',
    fogColor: '#050e1c',
    fogDensity: 0.0024,
    sunColor: '#e4f0ff',
    sunIntensity: 1.65,
    hemiSky: '#5d9ed4',
    hemiGround: '#0a1220',
    accentHex: '#22d3ee',
    rimColor: '#3b82f6',
    isEarthOrbit: true,
  },
  {
    id: 'helios_corona',
    name: 'Helios Corona',
    skyZenith: '#080306',
    skyHorizon: '#3b1a0e',
    planetColor: '#35170e',
    atmosphereGlow: '#f97316',
    fogColor: '#160b07',
    fogDensity: 0.0025,
    sunColor: '#ffd18c',
    sunIntensity: 1.8,
    hemiSky: '#d99358',
    hemiGround: '#160b08',
    accentHex: '#f59e0b',
    rimColor: '#ea580c',
    isEarthOrbit: false,
  },
  {
    id: 'cryo_exosphere',
    name: 'Cryo Exosphere',
    skyZenith: '#02070c',
    skyHorizon: '#0c303a',
    planetColor: '#082733',
    atmosphereGlow: '#2dd4bf',
    fogColor: '#061318',
    fogDensity: 0.0024,
    sunColor: '#c9f0eb',
    sunIntensity: 1.68,
    hemiSky: '#6bb8b0',
    hemiGround: '#071117',
    accentHex: '#34d399',
    rimColor: '#14b8a6',
    isEarthOrbit: false,
  },
  {
    id: 'obsidian_rim',
    name: 'Obsidian Rim',
    skyZenith: '#06020b',
    skyHorizon: '#2f1123',
    planetColor: '#220f24',
    atmosphereGlow: '#f43f5e',
    fogColor: '#120815',
    fogDensity: 0.0026,
    sunColor: '#f7c2b4',
    sunIntensity: 1.72,
    hemiSky: '#c77c8d',
    hemiGround: '#0f0813',
    accentHex: '#fb7185',
    rimColor: '#e11d48',
    isEarthOrbit: false,
  },
] as const;

const SECTOR_NAMES: readonly string[] = [
  'Karman Approach', 'Valkyrie Shelf', 'Aether Corridor', 'Solaris Drift', 'Meridian Dreadnought',
  'Cobalt Trench', 'Iron Belt', 'Nimbus Reach', 'Cinder Orbit', 'Glacier Citadel',
  'Apex Transit', 'Horizon Ridge', 'Kestrel Pass', 'Corona Spire', 'Tundra Bastion',
  'Basalt Field', 'Zephyr Shelf', 'Helios Arch', 'Cryo Basin', 'Obsidian Leviathan',
  'Vanguard Lane', 'Polaris Drift', 'Cobalt Spire', 'Ember Shoal', 'Frostline Dreadnought',
  'Sovereign Gate', 'Strato Canyon', 'Ion Meridian', 'Solstice Belt', 'Permafrost Titan',
  'Aegis Conduit', 'Aurora Vector', 'Deep Karman', 'Sunflare Pass', 'Icefall Citadel',
  'Titan Wake', 'Cloudbreak', 'Azure Abyss', 'Pyre Corridor', 'Glacial Sovereign',
  'Zenith Drift', 'Albatross Line', 'Cobalt Crown', 'Helios Forge', 'Boreal Dreadnought',
  'Redshift Shelf', 'Skyfall Vector', 'Orbital Well', 'Amber Verge', 'Cryo Colossus',
  'Mach Frontier', 'Stratopause', 'Pelagic Orbit', 'Cinder Arch', 'Zero Meridian Boss',
  'Iron Canopy', 'Exosphere Gate', 'Cobalt Vault', 'Solaris Trench', 'Tundra Core',
  'Shattered Ring', 'Dawnbreaker', 'Tempest Orbit', 'Corona Basin', 'Whiteout Bastion',
  'Vesper Strait', 'High Altitude', 'Oceanic Rim', 'Forge Transit', 'Subzero Leviathan',
  'Crucible Gate', 'Mesosphere Run', 'Deep Cobalt', 'Radiant Belt', 'Glacier Sovereign',
  'Ebon Horizon', 'Thermosphere', 'Kestrel Vault', 'Ignition Verge', 'Polar Dreadnought',
  'Vortex Corridor', 'Ascendant Line', 'Sapphire Rift', 'Inferno Shelf', 'Frost Colossus',
  'Bastion Gate', 'Upper Stratos', 'Abyssal Vector', 'Corona Crown', 'Cryo Zenith Boss',
  'Valkyrie Core', 'Final Approach', 'Karman Apex', 'Solaris Heart', 'Absolute Sovereign',
  'Obsidian Crown', 'Stratosphere IX', 'Celestial Arch', 'Terminus Gate', 'Aether Zenith',
];

const BOSS_NAMES: readonly string[] = [
  'VANGUARD-IX DREADNOUGHT',
  'CRYO-BASTION FRIGATE',
  'HELIOS IRONCLAD',
  'OBSIDIAN LEVIATHAN',
  'AETHER SOVEREIGN',
  'SOLARIS COLOSSUS',
];

export const TOTAL_SECTORS = 100;

function buildSectorConfig(sectorNumber: number): SectorConfig {
  const biomeIndex = Math.floor((sectorNumber - 1) / 2) % BIOMES.length;
  const biome = BIOMES[biomeIndex];

  const t = (sectorNumber - 1) / (TOTAL_SECTORS - 1);
  const curve = Math.pow(t, 0.78);

  const hasBoss = sectorNumber % 5 === 0;
  const bossName = hasBoss
    ? BOSS_NAMES[(Math.floor(sectorNumber / 5) - 1) % BOSS_NAMES.length]
    : undefined;

  const baseSpeed = 60 + curve * 50;
  const targetDistance = Math.round((hasBoss ? 2500 : 2700) + curve * 1650);
  const spawnInterval = Math.max(0.36, 0.86 - curve * 0.48);
  const maxConcurrentHazards = Math.round(14 + curve * 14);
  const laserChance = Math.min(0.16, 0.08 + curve * 0.08);
  const seekerChance = Math.min(0.16, 0.06 + curve * 0.10);
  const droneChance = Math.min(0.22, 0.12 + curve * 0.10);
  const turretChance = sectorNumber >= 2 ? Math.min(0.14, 0.06 + curve * 0.08) : 0;
  const ringChance = Math.max(0.11, 0.16 - curve * 0.04);
  const pickupInterval = Math.max(5.8, 8.0 - curve * 1.6);

  let hazardBrief = 'Orbital debris, hostile scout drones & transit rings';
  if (hasBoss) {
    hazardBrief = `BOSS INTERCEPT · ${bossName} stationed at orbital perimeter`;
  } else if (sectorNumber >= 70) {
    hazardBrief = 'Extreme hostile density · Heavy turrets, drones & laser grids';
  } else if (sectorNumber >= 35) {
    hazardBrief = 'Contested space · Interceptor wings, turret pylons & seekers';
  } else if (sectorNumber >= 10) {
    hazardBrief = 'Active defense corridor · Patrol drones & telegraphed lasers';
  }

  return Object.freeze({
    sectorNumber,
    name: SECTOR_NAMES[sectorNumber - 1] ?? `Sector ${sectorNumber}`,
    biome,
    targetDistance,
    baseSpeed,
    spawnInterval,
    maxConcurrentHazards,
    laserChance,
    seekerChance,
    droneChance,
    turretChance,
    ringChance,
    pickupInterval,
    hasBoss,
    bossName,
    hazardBrief,
  });
}

export const SECTOR_CONFIGS: readonly SectorConfig[] = Object.freeze(
  Array.from({ length: TOTAL_SECTORS }, (_, idx) => buildSectorConfig(idx + 1))
);

export function getSectorConfig(sectorNumber: number): SectorConfig {
  const clamped = Math.max(1, Math.min(TOTAL_SECTORS, Math.floor(sectorNumber)));
  return SECTOR_CONFIGS[clamped - 1];
}

export function getEndlessWaveConfig(waveNumber: number): SectorConfig {
  const w = Math.max(1, Math.floor(waveNumber));
  const biome = BIOMES[(w - 1) % BIOMES.length];
  const curve = Math.min(1, (w - 1) / 14);
  const hasBoss = w % 2 === 0;
  const bossName = hasBoss ? BOSS_NAMES[(Math.floor(w / 2) - 1) % BOSS_NAMES.length] : undefined;

  return {
    sectorNumber: w,
    name: `Deep Space Wave ${String(w).padStart(2, '0')}`,
    biome,
    targetDistance: 2300 + w * 220,
    baseSpeed: 66 + curve * 46,
    spawnInterval: Math.max(0.32, 0.72 - curve * 0.38),
    maxConcurrentHazards: Math.round(16 + curve * 14),
    laserChance: Math.min(0.16, 0.08 + curve * 0.08),
    seekerChance: Math.min(0.16, 0.07 + curve * 0.09),
    droneChance: Math.min(0.24, 0.14 + curve * 0.10),
    turretChance: Math.min(0.14, 0.07 + curve * 0.07),
    ringChance: 0.13,
    pickupInterval: Math.max(5.5, 7.6 - curve * 1.4),
    hasBoss,
    bossName,
    hazardBrief: hasBoss ? `Dreadnought Boss Wave · ${bossName}` : 'Endless orbital combat wave',
  };
}
