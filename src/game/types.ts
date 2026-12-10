export enum GameState {
  TITLE = 'TITLE',
  PLAYING = 'PLAYING',
  PAUSED = 'PAUSED',
  SECTOR_COMPLETE = 'SECTOR_COMPLETE',
  GAME_OVER = 'GAME_OVER',
  VICTORY = 'VICTORY',
  MAP = 'MAP',
  HANGAR = 'HANGAR',
}

export type GameMode = 'campaign' | 'endless';

export type CameraMode = 'chase' | 'action';

export type ShipId = 'kestrel' | 'valkyrie' | 'aegis';

export type UpgradeKey = 'hull' | 'shield' | 'weapons' | 'thrusters' | 'emp';

export type UpgradeLevels = Record<UpgradeKey, number>;

export interface ShipSpec {
  id: ShipId;
  name: string;
  designation: string;
  role: string;
  description: string;
  cost: number;
  maxHp: number;
  speedMul: number;
  agilityMul: number;
  shieldMul: number;
  fireRateMul: number;
  damageMul: number;
  salvoCount: 2 | 3;
  missileCap: number;
  hullColor: string;
  accentColor: string;
  engineColor: string;
  canopyTint: string;
}

export interface UpgradeSpec {
  key: UpgradeKey;
  name: string;
  shortDesc: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
  bonusPerLevelLabel: string;
}

export interface PlayerLoadout {
  shipId: ShipId;
  upgrades: UpgradeLevels;
}

export interface ResolvedShipStats {
  shipId: ShipId;
  maxHp: number;
  speedMul: number;
  agilityMul: number;
  shieldDuration: number;
  fireInterval: number;
  boltDamage: number;
  salvoCount: 2 | 3;
  missileCap: number;
  missileRegenSeconds: number;
  empRechargeMul: number;
  empDamage: number;
}

export interface PlayerProfile {
  credits: number;
  unlockedShips: ShipId[];
  selectedShip: ShipId;
  upgrades: UpgradeLevels;
  endlessHighScore: number;
}

export type GraphicsQuality = 'auto' | 'performance' | 'balanced' | 'ultra';

export type ResolvedQualityTier = 'performance' | 'balanced' | 'ultra';

export type BiomeId =
  | 'stratosphere_dawn'
  | 'karman_cobalt'
  | 'helios_corona'
  | 'cryo_exosphere'
  | 'obsidian_rim';

export interface BiomePalette {
  id: BiomeId;
  name: string;
  skyZenith: string;
  skyHorizon: string;
  planetColor: string;
  atmosphereGlow: string;
  fogColor: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  accentHex: string;
  rimColor: string;
  isEarthOrbit: boolean;
}

export interface SectorConfig {
  sectorNumber: number;
  name: string;
  biome: BiomePalette;
  targetDistance: number;
  baseSpeed: number;
  spawnInterval: number;
  maxConcurrentHazards: number;
  laserChance: number;
  seekerChance: number;
  droneChance: number;
  turretChance: number;
  ringChance: number;
  pickupInterval: number;
  hasBoss: boolean;
  bossName?: string;
  hazardBrief: string;
}

export type HazardKind =
  | 'asteroid'
  | 'laser_gate'
  | 'seeker_mine'
  | 'ring_gate'
  | 'fighter_drone'
  | 'defense_turret';

export type PickupKind = 'health' | 'shield' | 'energy' | 'overdrive' | 'credits';

export interface HazardEntity {
  id: number;
  kind: HazardKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  hp: number;
  maxHp: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  variant: number;
  /** Laser gate orientation: 'horizontal' spans X at fixed Y; 'vertical' spans Y at fixed X */
  orientation: 'horizontal' | 'vertical';
  /** Telegraph timer: 0..1 while charging, >= 1 when active */
  telegraph: number;
  telegraphSoundPlayed: boolean;
  fireCooldown: number;
  /** 0 when idle, 0..1 while visibly charging a targeting laser sightline before firing */
  chargeProgress: number;
  /** Locked world-space aim target X/Y during firing windup */
  aimX: number;
  aimY: number;
  strafePhase: number;
  hitFlash: number;
  nearMissAwarded: boolean;
  ringCleared: boolean;
  destroyed: boolean;
  /** Dissolve / KO knockback timer after destruction */
  koTimer: number;
}

export interface PlayerBolt {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  overdrive: boolean;
  life: number;
}

export interface HomingMissile {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  targetId: number; // -1 for boss core, -2/-3 for boss shield nodes, >0 for hazard id
  damage: number;
  life: number;
}

export interface EnemyProjectile {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  damage: number;
  life: number;
}

export interface BossState {
  active: boolean;
  name: string;
  x: number;
  y: number;
  z: number;
  targetZ: number;
  hp: number;
  maxHp: number;
  leftNodeHp: number;
  leftNodeMaxHp: number;
  rightNodeHp: number;
  rightNodeMaxHp: number;
  phase: 1 | 2;
  attackTimer: number;
  beamState: 'idle' | 'telegraph' | 'firing';
  beamTimer: number;
  beamX: number;
  beamY: number;
  hitFlash: number;
  defeated: boolean;
  defeatTimer: number;
  strafeTime: number;
}

export interface PickupEntity {
  id: number;
  kind: PickupKind;
  x: number;
  y: number;
  z: number;
  radius: number;
  bobPhase: number;
  collected: boolean;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  bank: number;
  pitch: number;
  barrelRollTimer: number;
  barrelRollDir: number;
  barrelRollCooldown: number;
  hp: number;
  maxHp: number;
  ghostHp: number;
  shieldTimer: number;
  shieldMaxDuration: number;
  focus: number;
  isFocusing: boolean;
  empEnergy: number;
  weaponHeat: number;
  weaponOverheated: boolean;
  fireCooldown: number;
  overdriveTimer: number;
  missiles: number;
  maxMissiles: number;
  missileRegenTimer: number;
  graceTimer: number;
  hitFlashTimer: number;
  speedBoostTimer: number;
  warpTimer: number;
  isWarping: boolean;
}

export interface FlightInput {
  moveX: number; // -1..1
  moveY: number; // -1..1
  focusHeld: boolean;
  barrelRollPressed: boolean;
  barrelRollDir: number; // -1 or 1
  empPressed: boolean;
  fireHeld: boolean;
  missilePressed: boolean;
}

export type SimEventType =
  | 'near_miss'
  | 'ring_boost'
  | 'hull_hit'
  | 'shield_deflect'
  | 'pickup_health'
  | 'pickup_shield'
  | 'pickup_energy'
  | 'pickup_overdrive'
  | 'pickup_credits'
  | 'barrel_roll'
  | 'emp_blast'
  | 'laser_telegraph'
  | 'enemy_charge'
  | 'enemy_fire'
  | 'plasma_fire'
  | 'weapon_overheat'
  | 'missile_launch'
  | 'enemy_destroyed'
  | 'boss_spawn'
  | 'boss_node_destroyed'
  | 'boss_beam_telegraph'
  | 'boss_defeated'
  | 'warp_engaged'
  | 'sector_complete'
  | 'defeat';

export interface SimEvent {
  type: SimEventType;
  x: number;
  y: number;
  z: number;
  value?: number;
  label?: string;
}

export interface ThreatIndicator {
  x: number; // normalized -1..1 relative to player
  y: number; // normalized -1..1 relative to player
  kind: 'drone' | 'turret' | 'laser' | 'boss';
  urgency: number; // 0..1
}

export interface RunStatsSnapshot {
  mode: GameMode;
  sectorNumber: number;
  sectorName: string;
  biomeName: string;
  waveNumber: number;
  score: number;
  highScore: number;
  creditsEarned: number;
  enemiesDestroyed: number;
  bossesDefeated: number;
  progress: number;
  hpRemaining: number;
  maxHp: number;
  damageTaken: number;
  nearMisses: number;
  ringsCleared: number;
  maxCombo: number;
  elapsedSeconds: number;
}

export interface HudSnapshot {
  mode: GameMode;
  waveNumber: number;
  score: number;
  creditsEarned: number;
  combo: number;
  hp: number;
  maxHp: number;
  ghostHp: number;
  shieldSeconds: number;
  focus: number;
  empEnergy: number;
  weaponHeat: number;
  weaponOverheated: boolean;
  overdriveSeconds: number;
  missiles: number;
  maxMissiles: number;
  missileRegenRatio: number;
  lockTargetActive: boolean;
  rollReady: boolean;
  rollCooldownRatio: number;
  progress: number;
  machSpeed: number;
  sectorNumber: number;
  sectorName: string;
  biomeName: string;
  accentHex: string;
  cameraMode: CameraMode;
  isWarping: boolean;
  isFocusing: boolean;
  bossActive: boolean;
  bossName: string;
  bossHpRatio: number;
  bossShieldNodesAlive: number;
  calloutText: string;
  calloutTone: 'cyan' | 'amber' | 'emerald' | 'rose';
  calloutId: number;
  threats: readonly ThreatIndicator[];
  fps: number;
  activeTier: ResolvedQualityTier;
}
