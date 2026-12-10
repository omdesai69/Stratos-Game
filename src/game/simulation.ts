import { getEndlessWaveConfig, getSectorConfig } from './sectors';
import { resolveLoadoutStats } from './progression';
import {
  BossState,
  EnemyProjectile,
  FlightInput,
  GameMode,
  HazardEntity,
  HazardKind,
  HomingMissile,
  PickupEntity,
  PickupKind,
  PlayerBolt,
  PlayerLoadout,
  PlayerState,
  ResolvedShipStats,
  RunStatsSnapshot,
  SectorConfig,
  SimEvent,
  ThreatIndicator,
} from './types';

/** Vast, expansive wide-screen orbital flight corridor (~1.8× wider than original) */
export const PLAYFIELD_BOUNDS = {
  minX: -18.5,
  maxX: 18.5,
  minY: -8.2,
  maxY: 8.8,
  spawnZ: -225,
  despawnZ: 28,
} as const;

export const PLAYER_COLLISION_RADIUS = 0.96;
export const BARREL_ROLL_DURATION = 0.36;
export const BARREL_ROLL_COOLDOWN = 1.25;
export const BARREL_ROLL_IFRAMES = 0.32;
export const WARP_SEQUENCE_DURATION = 2.0;
export const COMBO_DECAY_SECONDS = 5.8;
export const MAX_COMBO = 12;
const MAX_SIM_PLAYER_BOLTS = 136;
const MAX_SIM_ENEMY_PROJECTILES = 96;
export const LASER_TELEGRAPH_SECONDS = 1.25;
export const ENEMY_CHARGE_SECONDS = 0.55;

function createInactiveBoss(): BossState {
  return {
    active: false,
    name: '',
    x: 0,
    y: 1.5,
    z: -195,
    targetZ: -58,
    hp: 0,
    maxHp: 1,
    leftNodeHp: 0,
    leftNodeMaxHp: 1,
    rightNodeHp: 0,
    rightNodeMaxHp: 1,
    phase: 1,
    attackTimer: 2.0,
    beamState: 'idle',
    beamTimer: 0,
    beamX: 0,
    beamY: 0,
    hitFlash: 0,
    defeated: false,
    defeatTimer: 0,
    strafeTime: 0,
  };
}

export class FlightSimulation {
  public mode: GameMode = 'campaign';
  public waveNumber = 1;
  public sector: SectorConfig;
  public stats: ResolvedShipStats;
  public player: PlayerState;
  public hazards: HazardEntity[] = [];
  public pickups: PickupEntity[] = [];
  public playerBolts: PlayerBolt[] = [];
  public missiles: HomingMissile[] = [];
  public enemyProjectiles: EnemyProjectile[] = [];
  public boss: BossState = createInactiveBoss();

  public score = 0;
  public creditsEarned = 0;
  public enemiesDestroyed = 0;
  public bossesDefeated = 0;
  public combo = 1;
  public maxCombo = 1;
  public comboTimer = 0;
  public distance = 0;
  public elapsedSeconds = 0;
  public nearMisses = 0;
  public ringsCleared = 0;
  public damageTaken = 0;
  public hitstopTimer = 0;
  public cameraTrauma = 0;
  public lockTargetId = 0;
  public lockTargetX = 0;
  public lockTargetY = 0;
  public lockTargetZ = -100;
  public lastImpactLocalX = 0;
  public lastImpactLocalY = 0;
  public lastImpactLocalZ = -1;
  public finished: 'none' | 'sector_complete' | 'defeat' = 'none';

  private nextEntityId = 1;
  private spawnAccum = 0;
  private pickupAccum = 0;
  private activeLaserCount = 0;
  private rngState: number;
  private stepEvents: SimEvent[] = [];
  private bossTriggeredThisWave = false;
  /** O(1) hazard lookup map for homing missiles & threat tracking (kept in sync on add/remove) */
  private hazardById = new Map<number, HazardEntity>();
  /** Reusable per-step list of alive destructible hazards (zero GC, skips rings/lasers/KO) */
  private destructibleHazards: HazardEntity[] = [];
  /** Reusable threat indicator output buffer (max 2 concurrent peripheral cues) */
  private threatSlots: ThreatIndicator[] = [
    { x: 0, y: 0, kind: 'drone', urgency: 0 },
    { x: 0, y: 0, kind: 'drone', urgency: 0 },
  ];
  private threatOut: ThreatIndicator[] = [];

  constructor(sectorNumber: number, seed?: number, loadout?: Partial<PlayerLoadout>) {
    this.sector = getSectorConfig(sectorNumber);
    this.stats = resolveLoadoutStats(loadout);
    this.rngState = (seed ?? (sectorNumber * 2654435761)) >>> 0;
    if (this.rngState === 0) this.rngState = 1337;
    this.player = this.createInitialPlayer(this.stats.maxHp);
  }

  private createInitialPlayer(hp: number): PlayerState {
    return {
      x: 0,
      y: 0.2,
      vx: 0,
      vy: 0,
      bank: 0,
      pitch: 0,
      barrelRollTimer: 0,
      barrelRollDir: 1,
      barrelRollCooldown: 0,
      hp,
      maxHp: this.stats.maxHp,
      ghostHp: hp,
      shieldTimer: 0,
      shieldMaxDuration: this.stats.shieldDuration,
      focus: 100,
      isFocusing: false,
      empEnergy: 30,
      weaponHeat: 0,
      weaponOverheated: false,
      fireCooldown: 0,
      overdriveTimer: 0,
      missiles: this.stats.missileCap,
      maxMissiles: this.stats.missileCap,
      missileRegenTimer: 0,
      graceTimer: 3.0,
      hitFlashTimer: 0,
      speedBoostTimer: 0,
      warpTimer: 0,
      isWarping: false,
    };
  }

  public resetForSector(
    sectorNumber: number,
    carryHp?: number,
    carryScore?: number,
    seed?: number,
    loadout?: Partial<PlayerLoadout>
  ): void {
    this.mode = 'campaign';
    this.waveNumber = 1;
    this.sector = getSectorConfig(sectorNumber);
    this.stats = resolveLoadoutStats(loadout);
    this.rngState = (seed ?? (sectorNumber * 2654435761 + Date.now())) >>> 0;
    if (this.rngState === 0) this.rngState = 1337;

    const startHp = carryHp !== undefined
      ? Math.min(this.stats.maxHp, Math.max(Math.round(this.stats.maxHp * 0.45), carryHp))
      : this.stats.maxHp;
    this.resetCommonState(startHp, carryScore ?? 0);
    this.seedOpeningVista();
  }

  public resetForEndless(seed?: number, loadout?: Partial<PlayerLoadout>): void {
    this.mode = 'endless';
    this.waveNumber = 1;
    this.sector = getEndlessWaveConfig(1);
    this.stats = resolveLoadoutStats(loadout);
    this.rngState = (seed ?? (99173 + Date.now())) >>> 0;
    if (this.rngState === 0) this.rngState = 1337;

    this.resetCommonState(this.stats.maxHp, 0);
    this.seedOpeningVista();
  }

  private resetCommonState(startHp: number, carryScore: number): void {
    this.player = this.createInitialPlayer(startHp);
    this.hazards.length = 0;
    this.hazardById.clear();
    this.destructibleHazards.length = 0;
    this.pickups.length = 0;
    this.playerBolts.length = 0;
    this.missiles.length = 0;
    this.enemyProjectiles.length = 0;
    this.boss = createInactiveBoss();
    this.bossTriggeredThisWave = false;

    this.score = carryScore;
    this.creditsEarned = 0;
    this.enemiesDestroyed = 0;
    this.bossesDefeated = 0;
    this.combo = 1;
    this.maxCombo = 1;
    this.comboTimer = 0;
    this.distance = 0;
    this.elapsedSeconds = 0;
    this.nearMisses = 0;
    this.ringsCleared = 0;
    this.damageTaken = 0;
    this.hitstopTimer = 0;
    this.cameraTrauma = 0;
    this.lockTargetId = 0;
    this.finished = 'none';
    this.spawnAccum = -0.25;
    this.pickupAccum = 2.0;
    this.activeLaserCount = 0;
  }

  private seedOpeningVista(): void {
    // Wide panoramic asteroid flank corridor + inviting transit ring + opening scout drone + Aegis shield
    const openingFlanks = [
      { x: -11.5, y: 2.8, z: -74, r: 2.1, v: 0 },
      { x: 12.2, y: -2.4, z: -90, r: 2.4, v: 1 },
      { x: -14.0, y: -3.2, z: -120, r: 2.6, v: 2 },
      { x: 10.6, y: 4.1, z: -136, r: 2.0, v: 0 },
      { x: -7.8, y: 4.6, z: -158, r: 2.1, v: 1 },
      { x: 14.2, y: 0.6, z: -175, r: 2.5, v: 2 },
      { x: -15.4, y: 1.4, z: -195, r: 2.3, v: 0 },
      { x: 8.8, y: -4.2, z: -210, r: 1.9, v: 1 },
    ];
    for (const f of openingFlanks) {
      this.addHazard(this.makeAsteroid(f.x, f.y, f.z, f.r, f.v, 0, 0, 0));
    }

    // Inviting first orbital transit ring straight ahead on the safe centerline
    this.addHazard({
      id: this.nextEntityId++,
      kind: 'ring_gate',
      x: 0,
      y: 0.2,
      z: -108,
      vx: 0,
      vy: 0,
      vz: 0,
      radius: 3.7,
      hp: 9999,
      maxHp: 9999,
      rotX: 0,
      rotY: 0,
      rotZ: 0.25,
      spinX: 0,
      spinY: 0,
      spinZ: 0.55,
      variant: 0,
      orientation: 'horizontal',
      telegraph: 1,
      telegraphSoundPlayed: true,
      fireCooldown: 99,
      chargeProgress: 0,
      aimX: 0,
      aimY: 0,
      strafePhase: 0,
      hitFlash: 0,
      nearMissAwarded: false,
      ringCleared: false,
      destroyed: false,
      koTimer: 0,
    });

    // Opening Aegis Shield prism right ahead on the opening corridor
    this.pickups.push({
      id: this.nextEntityId++,
      kind: 'shield',
      x: 0,
      y: 0.2,
      z: -56,
      radius: 1.1,
      bobPhase: 0,
      collected: false,
    });
  }

  private makeAsteroid(
    x: number,
    y: number,
    z: number,
    radius: number,
    variant: number,
    vx: number,
    vy: number,
    vz: number
  ): HazardEntity {
    const hp = Math.round(22 + radius * 18);
    return {
      id: this.nextEntityId++,
      kind: 'asteroid',
      x,
      y,
      z,
      vx,
      vy,
      vz,
      radius,
      hp,
      maxHp: hp,
      rotX: this.randomRange(0, Math.PI * 2),
      rotY: this.randomRange(0, Math.PI * 2),
      rotZ: this.randomRange(0, Math.PI * 2),
      spinX: this.randomRange(-1.4, 1.4),
      spinY: this.randomRange(-1.7, 1.7),
      spinZ: this.randomRange(-1.1, 1.1),
      variant,
      orientation: 'horizontal',
      telegraph: 1,
      telegraphSoundPlayed: true,
      fireCooldown: 99,
      chargeProgress: 0,
      aimX: 0,
      aimY: 0,
      strafePhase: 0,
      hitFlash: 0,
      nearMissAwarded: false,
      ringCleared: false,
      destroyed: false,
      koTimer: 0,
    };
  }

  private addHazard(h: HazardEntity): void {
    this.hazards.push(h);
    this.hazardById.set(h.id, h);
  }

  private removeHazardAt(index: number): void {
    const removed = this.hazards[index];
    this.hazardById.delete(removed.id);
    const last = this.hazards.pop()!;
    if (index < this.hazards.length) {
      this.hazards[index] = last;
    }
  }

  /** Rebuilds the compact zero-alloc destructible list & O(1) ID lookup map once per step */
  private rebuildDestructibleIndex(): void {
    const list = this.destructibleHazards;
    list.length = 0;
    this.hazardById.clear();
    for (let i = 0; i < this.hazards.length; i++) {
      const h = this.hazards[i];
      if (!h.destroyed) {
        this.hazardById.set(h.id, h);
        if (h.kind !== 'ring_gate' && h.kind !== 'laser_gate') {
          list.push(h);
        }
      }
    }
  }

  /** Prevents overlapping cluttered spawns at the far corridor horizon */
  private hasNearbyFarHazard(x: number, y: number, minXY: number): boolean {
    const minSq = minXY * minXY;
    const farThresholdZ = PLAYFIELD_BOUNDS.spawnZ + 44;
    for (let i = 0; i < this.hazards.length; i++) {
      const h = this.hazards[i];
      if (h.destroyed || h.kind === 'laser_gate' || h.z > farThresholdZ) continue;
      const dx = h.x - x;
      const dy = h.y - y;
      if (dx * dx + dy * dy < minSq) return true;
    }
    return false;
  }

  /** Returns up to 2 currently charging enemy/laser threats for clean HUD origin chevrons */
  public getActiveThreats(): readonly ThreatIndicator[] {
    const out = this.threatOut;
    out.length = 0;
    const p = this.player;

    for (let i = 0; i < this.hazards.length && out.length < 2; i++) {
      const h = this.hazards[i];
      if (h.destroyed) continue;
      if ((h.kind === 'fighter_drone' || h.kind === 'defense_turret') && h.chargeProgress > 0 && h.z < -6) {
        const slot = this.threatSlots[out.length];
        slot.x = Math.max(-1, Math.min(1, (h.x - p.x) / 16));
        slot.y = Math.max(-1, Math.min(1, (h.y - p.y) / 8));
        slot.kind = h.kind === 'fighter_drone' ? 'drone' : 'turret';
        slot.urgency = h.chargeProgress;
        out.push(slot);
      } else if (h.kind === 'laser_gate' && h.telegraph > 0.05 && h.telegraph < 0.99 && h.z < -8) {
        const slot = this.threatSlots[out.length];
        slot.x = h.orientation === 'vertical' ? Math.max(-1, Math.min(1, (h.x - p.x) / 14)) : 0;
        slot.y = h.orientation === 'horizontal' ? Math.max(-1, Math.min(1, (h.y - p.y) / 7)) : 0;
        slot.kind = 'laser';
        slot.urgency = h.telegraph;
        out.push(slot);
      }
    }
    return out;
  }

  /** Fast deterministic PRNG (xorshift32) */
  public random(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 0xffffffff;
  }

  public randomRange(min: number, max: number): number {
    return min + (max - min) * this.random();
  }

  public getProgress(): number {
    if (this.boss.active && !this.boss.defeated) {
      return Math.min(95, (this.distance / this.sector.targetDistance) * 100);
    }
    return Math.min(100, (this.distance / this.sector.targetDistance) * 100);
  }

  public getForwardSpeed(): number {
    const p = this.player;
    let speed = this.sector.baseSpeed * this.stats.speedMul;
    speed *= 1 + (this.getProgress() / 100) * 0.16;
    if (p.speedBoostTimer > 0) speed *= 1.38;
    if (this.boss.active && !this.boss.defeated) speed *= 0.72;
    if (p.isWarping) speed *= 3.25;
    return speed;
  }

  public getMachSpeed(): number {
    return (this.getForwardSpeed() / 22.0) * (this.player.isFocusing ? 0.55 : 1.0);
  }

  public getStatsSnapshot(highScore: number): RunStatsSnapshot {
    return {
      mode: this.mode,
      sectorNumber: this.sector.sectorNumber,
      sectorName: this.sector.name,
      biomeName: this.sector.biome.name,
      waveNumber: this.waveNumber,
      score: Math.round(this.score),
      highScore: Math.max(highScore, Math.round(this.score)),
      creditsEarned: Math.round(this.creditsEarned),
      enemiesDestroyed: this.enemiesDestroyed,
      bossesDefeated: this.bossesDefeated,
      progress: Math.round(this.getProgress()),
      hpRemaining: Math.max(0, Math.round(this.player.hp)),
      maxHp: this.player.maxHp,
      damageTaken: Math.round(this.damageTaken),
      nearMisses: this.nearMisses,
      ringsCleared: this.ringsCleared,
      maxCombo: this.maxCombo,
      elapsedSeconds: this.elapsedSeconds,
    };
  }

  public isPlayerInvulnerable(): boolean {
    const p = this.player;
    return (
      p.isWarping ||
      p.graceTimer > 0 ||
      p.barrelRollTimer > BARREL_ROLL_DURATION - BARREL_ROLL_IFRAMES
    );
  }

  public forceSpawnBoss(events?: SimEvent[]): void {
    if (this.boss.active) return;
    this.bossTriggeredThisWave = true;
    const scale = 1 + (this.sector.sectorNumber - 1) * 0.08 + (this.waveNumber - 1) * 0.15;
    const maxHp = Math.round(680 * scale);
    const nodeHp = Math.round(210 * scale);
    this.boss = {
      active: true,
      name: this.sector.bossName ?? 'ORBITAL DREADNOUGHT',
      x: 0,
      y: 1.4,
      z: -195,
      targetZ: -58,
      hp: maxHp,
      maxHp,
      leftNodeHp: nodeHp,
      leftNodeMaxHp: nodeHp,
      rightNodeHp: nodeHp,
      rightNodeMaxHp: nodeHp,
      phase: 1,
      attackTimer: 1.8,
      beamState: 'idle',
      beamTimer: 0,
      beamX: 0,
      beamY: 0,
      hitFlash: 0,
      defeated: false,
      defeatTimer: 0,
      strafeTime: 0,
    };
    if (events) {
      events.push({
        type: 'boss_spawn',
        x: 0,
        y: 1.4,
        z: -90,
        label: `WARNING · ${this.boss.name}`,
      });
    }
  }

  public step(rawDt: number, input: FlightInput): SimEvent[] {
    const events = this.stepEvents;
    events.length = 0;
    if (this.finished !== 'none') return events;

    const dt = Math.min(Math.max(rawDt, 0), 0.05);
    if (dt === 0) return events;

    // Trauma & hit flash always tick in real dt
    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 1.65);
    if (this.player.hitFlashTimer > 0) {
      this.player.hitFlashTimer = Math.max(0, this.player.hitFlashTimer - dt);
    }
    if (this.player.ghostHp > this.player.hp) {
      this.player.ghostHp = Math.max(this.player.hp, this.player.ghostHp - dt * 32);
    } else {
      this.player.ghostHp = this.player.hp;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return events;
    }

    const p = this.player;
    this.elapsedSeconds += dt;

    // 1. Focus (tactical time dilation)
    const wantsFocus = input.focusHeld && p.focus > 2 && !p.isWarping;
    p.isFocusing = wantsFocus;
    if (p.isFocusing) {
      p.focus = Math.max(0, p.focus - 30 * dt);
    } else {
      p.focus = Math.min(100, p.focus + 14 * dt);
    }

    const timeScale = p.isFocusing ? 0.42 : 1.0;
    const simDt = dt * timeScale;

    // 2. Passive energy, cooldowns, weapon cooling & missile regen
    if (!p.isWarping) {
      p.empEnergy = Math.min(100, p.empEnergy + 3.4 * this.stats.empRechargeMul * simDt);
    }
    if (p.graceTimer > 0) p.graceTimer = Math.max(0, p.graceTimer - dt);
    if (p.shieldTimer > 0) p.shieldTimer = Math.max(0, p.shieldTimer - simDt);
    if (p.speedBoostTimer > 0) p.speedBoostTimer = Math.max(0, p.speedBoostTimer - simDt);
    if (p.overdriveTimer > 0) p.overdriveTimer = Math.max(0, p.overdriveTimer - simDt);
    if (p.barrelRollCooldown > 0) p.barrelRollCooldown = Math.max(0, p.barrelRollCooldown - dt);
    if (p.barrelRollTimer > 0) p.barrelRollTimer = Math.max(0, p.barrelRollTimer - dt);
    if (p.fireCooldown > 0) p.fireCooldown = Math.max(0, p.fireCooldown - dt);

    // Weapon cooling
    const coolRate = p.weaponOverheated ? 28 : 34;
    if (!input.fireHeld || p.weaponOverheated || p.overdriveTimer > 0) {
      p.weaponHeat = Math.max(0, p.weaponHeat - coolRate * dt);
      if (p.weaponOverheated && p.weaponHeat <= 40) {
        p.weaponOverheated = false;
      }
    }

    // Homing missile regeneration
    if (p.missiles < p.maxMissiles && !p.isWarping) {
      p.missileRegenTimer += simDt;
      if (p.missileRegenTimer >= this.stats.missileRegenSeconds) {
        p.missileRegenTimer = 0;
        p.missiles++;
      }
    } else {
      p.missileRegenTimer = 0;
    }

    // Combo decay
    if (this.combo > 1) {
      this.comboTimer -= simDt;
      if (this.comboTimer <= 0) {
        this.combo = 1;
        this.comboTimer = 0;
      }
    }

    // 3. Barrel Roll Evade
    if (input.barrelRollPressed && p.barrelRollCooldown <= 0 && !p.isWarping) {
      p.barrelRollTimer = BARREL_ROLL_DURATION;
      p.barrelRollCooldown = BARREL_ROLL_COOLDOWN;
      const dir = input.barrelRollDir !== 0
        ? Math.sign(input.barrelRollDir)
        : (Math.abs(input.moveX) > 0.15 ? Math.sign(input.moveX) : (p.x >= 0 ? -1 : 1));
      p.barrelRollDir = dir;
      p.vx = dir * 32.0 * this.stats.agilityMul;
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.16);
      events.push({ type: 'barrel_roll', x: p.x, y: p.y, z: 0 });
    }

    // 4. EMP Shockwave Blast
    if (input.empPressed && p.empEnergy >= 100 && !p.isWarping) {
      this.triggerEmpShockwave(events);
    }

    // 5. Player Flight Kinematics (scaled cleanly for the much wider corridor!)
    let moveX = input.moveX;
    let moveY = input.moveY;
    const magSq = moveX * moveX + moveY * moveY;
    if (magSq > 1) {
      const mag = Math.sqrt(magSq);
      moveX /= mag;
      moveY /= mag;
    }

    const maxLateralSpeed = (p.isFocusing ? 22.0 : 28.5) * this.stats.agilityMul;
    const maxVerticalSpeed = (p.isFocusing ? 15.5 : 20.5) * this.stats.agilityMul;

    if (p.isWarping) {
      const dampCenter = 1 - Math.exp(-5 * dt);
      p.x += (0 - p.x) * dampCenter;
      p.y += (0.2 - p.y) * dampCenter;
      p.vx *= 1 - dampCenter;
      p.vy *= 1 - dampCenter;
    } else if (p.barrelRollTimer > 0) {
      const rollDamp = 1 - Math.exp(-4.2 * dt);
      p.vx += (moveX * maxLateralSpeed * 0.72 - p.vx) * rollDamp;
      p.vy += (moveY * maxVerticalSpeed - p.vy) * (1 - Math.exp(-10 * dt));
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    } else {
      const accelDamp = 1 - Math.exp(-13.0 * dt);
      p.vx += (moveX * maxLateralSpeed - p.vx) * accelDamp;
      p.vy += (moveY * maxVerticalSpeed - p.vy) * accelDamp;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    // Clamp inside wide navigable orbital corridor
    if (p.x < PLAYFIELD_BOUNDS.minX) {
      p.x = PLAYFIELD_BOUNDS.minX;
      p.vx = Math.max(0, p.vx);
    } else if (p.x > PLAYFIELD_BOUNDS.maxX) {
      p.x = PLAYFIELD_BOUNDS.maxX;
      p.vx = Math.min(0, p.vx);
    }
    if (p.y < PLAYFIELD_BOUNDS.minY) {
      p.y = PLAYFIELD_BOUNDS.minY;
      p.vy = Math.max(0, p.vy);
    } else if (p.y > PLAYFIELD_BOUNDS.maxY) {
      p.y = PLAYFIELD_BOUNDS.maxY;
      p.vy = Math.min(0, p.vy);
    }

    // Aerodynamic bank & pitch
    const targetBank = -(p.vx / maxLateralSpeed) * 0.72;
    const targetPitch = (p.vy / maxVerticalSpeed) * 0.36;
    const attDamp = 1 - Math.exp(-11.5 * dt);
    p.bank += (targetBank - p.bank) * attDamp;
    p.pitch += (targetPitch - p.pitch) * attDamp;

    // 6. Rebuild O(H) destructible index + Target Lock-On Acquisition & Weapon Firing
    this.rebuildDestructibleIndex();
    this.updateLockOnTarget();

    if (!p.isWarping) {
      if (input.fireHeld && !p.weaponOverheated && p.fireCooldown <= 0) {
        this.firePrimaryCannons(events);
      }
      if (input.missilePressed && p.missiles > 0) {
        this.fireHomingMissile(events);
      }
    }

    // 7. Forward Progression, Boss Encounters & Warp Extraction
    const forwardSpeed = this.getForwardSpeed();
    if (!p.isWarping) {
      const distanceDelta = forwardSpeed * simDt;
      if (!this.boss.active || this.boss.defeated) {
        this.distance += distanceDelta;
      }
      this.score += distanceDelta * 0.45 * this.combo;

      // Trigger Boss Dreadnought at 78% of boss sector / boss wave
      if (this.sector.hasBoss && !this.bossTriggeredThisWave && this.distance >= this.sector.targetDistance * 0.76) {
        this.forceSpawnBoss(events);
      }

      if (this.distance >= this.sector.targetDistance && (!this.boss.active || this.boss.defeated)) {
        if (this.mode === 'campaign') {
          this.engageWarp(events);
        } else {
          // Endless Mode: seamlessly advance wave & biome!
          this.waveNumber++;
          this.sector = getEndlessWaveConfig(this.waveNumber);
          this.distance = 0;
          this.bossTriggeredThisWave = false;
          this.boss = createInactiveBoss();
          p.hp = Math.min(p.maxHp, p.hp + 20);
          this.creditsEarned += 45;
          events.push({
            type: 'ring_boost',
            x: p.x,
            y: p.y,
            z: 0,
            label: `WAVE ${String(this.waveNumber).padStart(2, '0')} · ${this.sector.biome.name.toUpperCase()}`,
          });
        }
      }
    } else {
      p.warpTimer -= dt;
      if (p.warpTimer <= 0) {
        this.creditsEarned += 85 + this.sector.sectorNumber * 4;
        this.finished = 'sector_complete';
        events.push({ type: 'sector_complete', x: p.x, y: p.y, z: 0 });
        return events;
      }
    }

    // 8. Encounter Director Spawning
    if (!p.isWarping) {
      this.spawnAccum += simDt;
      const bossSlowdown = this.boss.active && !this.boss.defeated ? 1.85 : 1.0;
      const effectiveInterval = (this.elapsedSeconds < 4.0 ? this.sector.spawnInterval * 1.4 : this.sector.spawnInterval) * bossSlowdown;

      if (this.spawnAccum >= effectiveInterval) {
        this.spawnAccum = 0;
        let activeCount = 0;
        for (let i = 0; i < this.hazards.length; i++) {
          if (!this.hazards[i].destroyed) activeCount++;
        }
        if (activeCount < this.sector.maxConcurrentHazards) {
          this.spawnNextHazard();
        }
      }

      this.pickupAccum += simDt;
      if (this.pickupAccum >= this.sector.pickupInterval) {
        this.pickupAccum = 0;
        this.spawnPickup();
      }
    }

    // 9. Update Weapons, Boss, Hazards, Enemy Projectiles & Pickups
    this.updatePlayerBolts(simDt, events);
    this.updateHomingMissiles(simDt, events);
    if (this.boss.active) {
      this.updateBoss(simDt, events);
    }
    this.updateHazards(simDt, forwardSpeed, events);
    this.updateEnemyProjectiles(simDt, events);
    this.updatePickups(simDt, forwardSpeed, events);

    return events;
  }

  private engageWarp(events: SimEvent[]): void {
    const p = this.player;
    p.isWarping = true;
    p.warpTimer = WARP_SEQUENCE_DURATION;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.35);
    for (const h of this.hazards) {
      h.destroyed = true;
      h.koTimer = 0.35;
    }
    this.enemyProjectiles.length = 0;
    events.push({ type: 'warp_engaged', x: p.x, y: p.y, z: 0, label: 'WARP ENGAGED' });
  }

  private firePrimaryCannons(events: SimEvent[]): void {
    const p = this.player;
    const isOverdrive = p.overdriveTimer > 0;
    p.fireCooldown = isOverdrive ? this.stats.fireInterval * 0.65 : this.stats.fireInterval;

    if (!isOverdrive) {
      p.weaponHeat = Math.min(100, p.weaponHeat + 6.8);
      if (p.weaponHeat >= 100) {
        p.weaponOverheated = true;
        events.push({ type: 'weapon_overheat', x: p.x, y: p.y, z: 0, label: 'CANNONS OVERHEATED' });
      }
    }

    const boltDmg = Math.round(this.stats.boltDamage * (isOverdrive ? 1.35 : 1.0));
    const speedZ = -270;

    if (this.playerBolts.length < MAX_SIM_PLAYER_BOLTS) {
      if (this.stats.salvoCount === 3) {
        // Heavy Gunship triple-rail plasma salvo
        const offsets = [-1.45, 0, 1.45];
        for (let i = 0; i < offsets.length; i++) {
          this.playerBolts.push({
            id: this.nextEntityId++,
            x: p.x + offsets[i],
            y: p.y - 0.14 + (i === 1 ? -0.1 : 0),
            z: -2.2,
            vx: offsets[i] * 0.5,
            vy: 0,
            vz: speedZ,
            damage: Math.round(boltDmg * 0.78),
            overdrive: isOverdrive,
            life: 1.05,
          });
        }
      } else {
        // Twin under-wing plasma autocannons with slight convergence at z = -85
        this.playerBolts.push(
          {
            id: this.nextEntityId++,
            x: p.x - 1.25,
            y: p.y - 0.16,
            z: -2.0,
            vx: 1.25 * 1.4,
            vy: 0,
            vz: speedZ,
            damage: boltDmg,
            overdrive: isOverdrive,
            life: 1.05,
          },
          {
            id: this.nextEntityId++,
            x: p.x + 1.25,
            y: p.y - 0.16,
            z: -2.0,
            vx: -1.25 * 1.4,
            vy: 0,
            vz: speedZ,
            damage: boltDmg,
            overdrive: isOverdrive,
            life: 1.05,
          }
        );
      }
    }

    events.push({ type: 'plasma_fire', x: p.x, y: p.y, z: -2.2 });
  }

  private updateLockOnTarget(): void {
    const p = this.player;
    let bestId = 0;
    let bestScore = Infinity;
    let bestX = 0;
    let bestY = 0;
    let bestZ = -100;

    // Boss targets take priority when Dreadnought is active
    if (this.boss.active && !this.boss.defeated && this.boss.z > -150) {
      if (this.boss.leftNodeHp > 0) {
        bestId = -2;
        bestX = this.boss.x - 6.8;
        bestY = this.boss.y + 0.2;
        bestZ = this.boss.z + 1.5;
        bestScore = 10;
      } else if (this.boss.rightNodeHp > 0) {
        bestId = -3;
        bestX = this.boss.x + 6.8;
        bestY = this.boss.y + 0.2;
        bestZ = this.boss.z + 1.5;
        bestScore = 10;
      } else {
        bestId = -1;
        bestX = this.boss.x;
        bestY = this.boss.y;
        bestZ = this.boss.z;
        bestScore = 10;
      }
    }

    const destructibles = this.destructibleHazards;
    for (let i = 0; i < destructibles.length; i++) {
      const h = destructibles[i];
      if (h.z > -8 || h.z < -185) continue;
      const dx = h.x - p.x;
      const dy = h.y - p.y;
      const lateralSq = dx * dx + dy * dy;
      if (lateralSq > 324) continue;
      const lateral = Math.sqrt(lateralSq);
      const priorityBias =
        h.kind === 'fighter_drone' ? 0.45 :
        h.kind === 'defense_turret' ? 0.50 :
        h.kind === 'seeker_mine' ? 0.60 : 1.15;
      const score = (lateral * 2.2 + Math.abs(h.z) * 0.22) * priorityBias;
      if (score < bestScore) {
        bestScore = score;
        bestId = h.id;
        bestX = h.x;
        bestY = h.y;
        bestZ = h.z;
      }
    }

    this.lockTargetId = bestId;
    this.lockTargetX = bestX;
    this.lockTargetY = bestY;
    this.lockTargetZ = bestZ;
  }

  private fireHomingMissile(events: SimEvent[]): void {
    const p = this.player;
    p.missiles--;
    const side = p.missiles % 2 === 0 ? -1.55 : 1.55;
    this.missiles.push({
      id: this.nextEntityId++,
      x: p.x + side,
      y: p.y - 0.35,
      z: -1.6,
      vx: side * 3.5,
      vy: 1.5,
      vz: -118,
      targetId: this.lockTargetId,
      damage: Math.round(135 * (this.stats.boltDamage / 24)),
      life: 2.6,
    });
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.14);
    events.push({ type: 'missile_launch', x: p.x + side, y: p.y - 0.35, z: -1.6 });
  }

  private updatePlayerBolts(simDt: number, events: SimEvent[]): void {
    for (let i = this.playerBolts.length - 1; i >= 0; i--) {
      const b = this.playerBolts[i];
      b.x += b.vx * simDt;
      b.y += b.vy * simDt;
      b.z += b.vz * simDt;
      b.life -= simDt;

      let hit = false;

      // 1. Check Boss Dreadnought hitboxes
      if (this.boss.active && !this.boss.defeated && Math.abs(b.z - this.boss.z) < 9.5) {
        hit = this.tryDamageBossAt(b.x, b.y, b.damage, events);
      }

      // 2. Check compact destructible hazards list (skips rings/lasers/KO)
      if (!hit) {
        const destructibles = this.destructibleHazards;
        for (let j = 0; j < destructibles.length; j++) {
          const h = destructibles[j];
          if (h.destroyed) continue;
          const dz = Math.abs(b.z - h.z);
          if (dz > h.radius + 5.8) continue;
          const dx = b.x - h.x;
          const dy = b.y - h.y;
          const hitR = h.radius + 0.72;
          if (dx * dx + dy * dy <= hitR * hitR) {
            this.damageHazard(h, b.damage, events);
            hit = true;
            break;
          }
        }
      }

      if (hit || b.life <= 0 || b.z < PLAYFIELD_BOUNDS.spawnZ - 25) {
        const last = this.playerBolts.pop()!;
        if (i < this.playerBolts.length) this.playerBolts[i] = last;
      }
    }
  }

  private updateHomingMissiles(simDt: number, events: SimEvent[]): void {
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= simDt;

      // Resolve target position
      let tx = m.x;
      let ty = m.y;
      let tz = m.z - 80;
      let hasTarget = false;

      if (m.targetId < 0 && this.boss.active && !this.boss.defeated) {
        hasTarget = true;
        if (m.targetId === -2 && this.boss.leftNodeHp > 0) {
          tx = this.boss.x - 6.8;
          ty = this.boss.y + 0.2;
          tz = this.boss.z + 1.5;
        } else if (m.targetId === -3 && this.boss.rightNodeHp > 0) {
          tx = this.boss.x + 6.8;
          ty = this.boss.y + 0.2;
          tz = this.boss.z + 1.5;
        } else {
          tx = this.boss.x;
          ty = this.boss.y;
          tz = this.boss.z;
        }
      } else if (m.targetId > 0) {
        // O(1) target resolution via hazardById Map
        const target = this.hazardById.get(m.targetId);
        if (target && !target.destroyed) {
          tx = target.x;
          ty = target.y;
          tz = target.z;
          hasTarget = true;
        }
      }

      if (hasTarget) {
        const dx = tx - m.x;
        const dy = ty - m.y;
        const dz = tz - m.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        const invDist = distSq > 1e-6 ? 1 / Math.sqrt(distSq) : 1;
        const desiredSpeed = 165;
        const steer = 1 - Math.exp(-9.5 * simDt);
        m.vx += (dx * invDist * desiredSpeed - m.vx) * steer;
        m.vy += (dy * invDist * desiredSpeed - m.vy) * steer;
        m.vz += (dz * invDist * desiredSpeed - m.vz) * steer;
      }

      m.x += m.vx * simDt;
      m.y += m.vy * simDt;
      m.z += m.vz * simDt;

      let detonated = false;

      // Boss impact
      if (this.boss.active && !this.boss.defeated && Math.abs(m.z - this.boss.z) < 9.5) {
        if (this.tryDamageBossAt(m.x, m.y, m.damage, events)) {
          detonated = true;
        }
      }

      // Hazard impact + splash damage over compact destructibles list
      const destructibles = this.destructibleHazards;
      if (!detonated) {
        for (let j = 0; j < destructibles.length; j++) {
          const h = destructibles[j];
          if (h.destroyed) continue;
          const dz = m.z - h.z;
          const hitR = h.radius + 2.6;
          if (Math.abs(dz) > hitR) continue;
          const dx = m.x - h.x;
          const dy = m.y - h.y;
          if (dx * dx + dy * dy + dz * dz <= hitR * hitR) {
            this.damageHazard(h, m.damage, events);
            detonated = true;
            break;
          }
        }
      }

      if (detonated) {
        // Area splash damage around explosion (6.5^2 = 42.25)
        for (let j = 0; j < destructibles.length; j++) {
          const h = destructibles[j];
          if (h.destroyed) continue;
          const dz = m.z - h.z;
          if (Math.abs(dz) > 6.5) continue;
          const dx = m.x - h.x;
          const dy = m.y - h.y;
          if (dx * dx + dy * dy + dz * dz <= 42.25) {
            this.damageHazard(h, Math.round(m.damage * 0.45), events);
          }
        }
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.22);
      }

      if (detonated || m.life <= 0 || m.z < PLAYFIELD_BOUNDS.spawnZ - 35) {
        const last = this.missiles.pop()!;
        if (i < this.missiles.length) this.missiles[i] = last;
      }
    }
  }

  private damageHazard(h: HazardEntity, amount: number, events: SimEvent[]): void {
    h.hp -= amount;
    h.hitFlash = 0.12;
    if (h.hp <= 0 && !h.destroyed) {
      h.destroyed = true;
      h.koTimer = 0.32;
      h.vx += this.randomRange(-10, 10);
      h.vy += this.randomRange(-8, 8);
      h.vz = -16;
      this.enemiesDestroyed++;
      this.incrementCombo();

      const creditReward =
        h.kind === 'defense_turret' ? 35 :
        h.kind === 'fighter_drone' ? 28 :
        h.kind === 'seeker_mine' ? 18 : 10;
      const scoreReward =
        (h.kind === 'defense_turret' ? 260 :
         h.kind === 'fighter_drone' ? 220 :
         h.kind === 'seeker_mine' ? 160 : 95) * this.combo;

      this.creditsEarned += creditReward;
      this.score += scoreReward;
      this.player.empEnergy = Math.min(100, this.player.empEnergy + 6 * this.stats.empRechargeMul);

      events.push({
        type: 'enemy_destroyed',
        x: h.x,
        y: h.y,
        z: h.z,
        value: creditReward,
        label: h.kind === 'fighter_drone'
          ? `DRONE DOWN +${creditReward} CR`
          : h.kind === 'defense_turret'
            ? `TURRET SHATTERED +${creditReward} CR`
            : undefined,
      });
    }
  }

  private tryDamageBossAt(x: number, y: number, damage: number, events: SimEvent[]): boolean {
    const b = this.boss;
    // Left flank shield node (3.4^2 = 11.56)
    if (b.leftNodeHp > 0) {
      const ldx = x - (b.x - 6.8);
      const ldy = y - (b.y + 0.2);
      if (ldx * ldx + ldy * ldy < 11.56) {
        b.leftNodeHp = Math.max(0, b.leftNodeHp - damage);
        b.hitFlash = 0.14;
        if (b.leftNodeHp <= 0) {
          this.creditsEarned += 110;
          this.score += 1200 * this.combo;
          this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.55);
          events.push({
            type: 'boss_node_destroyed',
            x: b.x - 6.8,
            y: b.y + 0.2,
            z: b.z + 1.5,
            label: 'PORT SHIELD GENERATOR DESTROYED',
          });
        }
        return true;
      }
    }

    // Right flank shield node
    if (b.rightNodeHp > 0) {
      const rdx = x - (b.x + 6.8);
      const rdy = y - (b.y + 0.2);
      if (rdx * rdx + rdy * rdy < 11.56) {
        b.rightNodeHp = Math.max(0, b.rightNodeHp - damage);
        b.hitFlash = 0.14;
        if (b.rightNodeHp <= 0) {
          this.creditsEarned += 110;
          this.score += 1200 * this.combo;
          this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.55);
          events.push({
            type: 'boss_node_destroyed',
            x: b.x + 6.8,
            y: b.y + 0.2,
            z: b.z + 1.5,
            label: 'STARBOARD SHIELD GENERATOR DESTROYED',
          });
        }
        return true;
      }
    }

    // Main hull core (takes full damage once shield nodes are down, 40% while nodes active)
    if (Math.abs(x - b.x) < 6.2 && Math.abs(y - b.y) < 3.5) {
      const nodesAlive = (b.leftNodeHp > 0 ? 1 : 0) + (b.rightNodeHp > 0 ? 1 : 0);
      const effectiveDmg = nodesAlive === 0 ? damage : Math.max(4, Math.round(damage * (nodesAlive === 1 ? 0.62 : 0.38)));
      b.hp = Math.max(0, b.hp - effectiveDmg);
      b.hitFlash = 0.12;
      if (b.hp <= b.maxHp * 0.5) {
        b.phase = 2;
      }
      if (b.hp <= 0 && !b.defeated) {
        b.defeated = true;
        b.defeatTimer = 1.65;
        b.beamState = 'idle';
        this.bossesDefeated++;
        this.creditsEarned += 260 + this.sector.sectorNumber * 8;
        this.score += 3500 * this.combo;
        this.hitstopTimer = 0.08;
        this.cameraTrauma = 1.0;
        events.push({
          type: 'boss_defeated',
          x: b.x,
          y: b.y,
          z: b.z,
          label: `${b.name} DESTROYED`,
        });
      }
      return true;
    }

    return false;
  }

  private updateBoss(simDt: number, events: SimEvent[]): void {
    const b = this.boss;
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - simDt);

    if (b.defeated) {
      b.defeatTimer -= simDt;
      b.y -= 4.5 * simDt;
      b.z -= 12 * simDt;
      if (b.defeatTimer <= 0) {
        b.active = false;
        this.distance = this.sector.targetDistance;
      }
      return;
    }

    // Approach target hover distance
    if (b.z < b.targetZ) {
      b.z = Math.min(b.targetZ, b.z + 55 * simDt);
    }

    // Smooth tactical sweeping across the wide orbital corridor
    b.strafeTime += simDt * (b.phase === 2 ? 0.95 : 0.65);
    b.x = Math.sin(b.strafeTime) * 10.5;
    b.y = 1.4 + Math.cos(b.strafeTime * 1.35) * 2.4;

    // Spinal railgun beam state machine
    if (b.beamState === 'telegraph') {
      b.beamTimer -= simDt;
      // Gently track toward player early in telegraph, lock position in final 0.35s
      if (b.beamTimer > 0.35) {
        b.beamX += (this.player.x - b.beamX) * (1 - Math.exp(-3.5 * simDt));
        b.beamY += (this.player.y - b.beamY) * (1 - Math.exp(-3.5 * simDt));
      }
      if (b.beamTimer <= 0) {
        b.beamState = 'firing';
        b.beamTimer = 0.95;
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.25);
      }
    } else if (b.beamState === 'firing') {
      b.beamTimer -= simDt;
      const bdx = this.player.x - b.beamX;
      const bdy = this.player.y - b.beamY;
      if (bdx * bdx + bdy * bdy < 5.5225 && !this.isPlayerInvulnerable()) {
        this.applyDirectDamage(b.beamX, b.beamY, -8, 28, events);
      }
      if (b.beamTimer <= 0) {
        b.beamState = 'idle';
        b.attackTimer = b.phase === 2 ? 1.55 : 2.1;
      }
    } else {
      b.attackTimer -= simDt;
      if (b.attackTimer <= 0 && b.z >= b.targetZ - 4) {
        const pattern = this.random();
        if (pattern < 0.38) {
          // Telegraphed Spinal Beam
          b.beamState = 'telegraph';
          b.beamTimer = 1.15;
          b.beamX = this.player.x;
          b.beamY = this.player.y;
          events.push({
            type: 'boss_beam_telegraph',
            x: b.x,
            y: b.y,
            z: b.z,
            label: 'SPINAL BEAM LOCK',
          });
        } else {
          // Twin / Quad Wing Plasma Barrage
          const count = b.phase === 2 ? 5 : 3;
          for (let k = 0; k < count; k++) {
            if (this.enemyProjectiles.length >= MAX_SIM_ENEMY_PROJECTILES) break;
            const spread = (k - (count - 1) * 0.5) * 3.8;
            const originX = b.x + (k % 2 === 0 ? -5.8 : 5.8);
            const dx = (this.player.x + spread) - originX;
            const dy = (this.player.y + (k - 1) * 0.8) - b.y;
            const dz = -b.z;
            const invLen = 1 / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1);
            const spd = 76;
            this.enemyProjectiles.push({
              id: this.nextEntityId++,
              x: originX,
              y: b.y - 0.3,
              z: b.z + 3,
              vx: dx * invLen * spd,
              vy: dy * invLen * spd,
              vz: dz * invLen * spd,
              radius: 0.78,
              damage: 20,
              life: 3.2,
            });
          }
          b.attackTimer = b.phase === 2 ? 1.45 : 2.0;
        }
      }
    }
  }

  private triggerEmpShockwave(events: SimEvent[]): void {
    const p = this.player;
    p.empEnergy = 0;
    this.hitstopTimer = 0.055;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.72);

    let cleared = 0;
    for (const h of this.hazards) {
      if (h.destroyed || h.kind === 'ring_gate') continue;
      if (h.z > -135 && h.z < 16) {
        h.destroyed = true;
        h.koTimer = 0.42;
        const dx = h.x - p.x;
        const dy = h.y - p.y;
        const len = Math.hypot(dx, dy) || 1;
        h.vx = (dx / len) * 32;
        h.vy = (dy / len) * 32;
        h.vz = -24;
        cleared++;
        this.enemiesDestroyed++;
      }
    }

    // Vaporize incoming enemy plasma bolts
    cleared += this.enemyProjectiles.length;
    this.enemyProjectiles.length = 0;

    // Heavy EMP shock damage to Boss Dreadnought if active
    if (this.boss.active && !this.boss.defeated) {
      this.tryDamageBossAt(this.boss.x, this.boss.y, this.stats.empDamage, events);
      if (this.boss.beamState === 'telegraph') {
        this.boss.beamState = 'idle';
        this.boss.attackTimer = 2.0;
      }
    }

    const bonus = cleared * 125 * this.combo;
    this.score += bonus;
    this.creditsEarned += cleared * 8;
    events.push({
      type: 'emp_blast',
      x: p.x,
      y: p.y,
      z: 0,
      value: bonus,
      label: cleared > 0 ? `EMP SHATTER ×${cleared}` : 'EMP SHOCKWAVE',
    });
  }

  private spawnNextHazard(): void {
    const roll = this.random();
    let kind: HazardKind = 'asteroid';
    const allowSpecials = this.elapsedSeconds > 2.8;
    const maxLasers = this.sector.sectorNumber >= 25 ? 2 : 1;

    let acc = this.sector.ringChance;
    if (roll < acc) {
      kind = 'ring_gate';
    } else if (allowSpecials && roll < (acc += this.sector.droneChance)) {
      kind = 'fighter_drone';
    } else if (allowSpecials && roll < (acc += this.sector.turretChance)) {
      kind = 'defense_turret';
    } else if (allowSpecials && roll < (acc += this.sector.laserChance) && this.activeLaserCount < maxLasers) {
      kind = 'laser_gate';
    } else if (allowSpecials && roll < (acc += this.sector.seekerChance)) {
      kind = 'seeker_mine';
    } else {
      kind = 'asteroid';
    }

    const spawnZ = PLAYFIELD_BOUNDS.spawnZ;

    // Sample cleanly spaced XY coordinates (prevents cluttered overlapping obstacle walls)
    const sampleCleanXY = (minX: number, maxX: number, minY: number, maxY: number, sep: number): [number, number] => {
      let bx = this.randomRange(minX, maxX);
      let by = this.randomRange(minY, maxY);
      for (let attempt = 0; attempt < 5; attempt++) {
        if (!this.hasNearbyFarHazard(bx, by, sep)) return [bx, by];
        bx = this.randomRange(minX, maxX);
        by = this.randomRange(minY, maxY);
      }
      return [bx, by];
    };

    if (kind === 'asteroid') {
      const radius = this.randomRange(1.2, 2.75);
      let [x, y] = sampleCleanXY(
        PLAYFIELD_BOUNDS.minX + 1.5,
        PLAYFIELD_BOUNDS.maxX - 1.5,
        PLAYFIELD_BOUNDS.minY + 1.0,
        PLAYFIELD_BOUNDS.maxY - 1.0,
        5.5
      );
      if (this.elapsedSeconds < 4.5 && Math.hypot(x - this.player.x, y - this.player.y) < 4.8) {
        x = x >= 0 ? Math.min(PLAYFIELD_BOUNDS.maxX - 1.5, x + 5.8) : Math.max(PLAYFIELD_BOUNDS.minX + 1.5, x - 5.8);
      }
      this.addHazard(
        this.makeAsteroid(
          x,
          y,
          spawnZ,
          radius,
          Math.floor(this.random() * 3),
          this.randomRange(-1.6, 1.6),
          this.randomRange(-0.8, 0.8),
          this.randomRange(-5, 7)
        )
      );
    } else if (kind === 'fighter_drone') {
      const [x, y] = sampleCleanXY(
        PLAYFIELD_BOUNDS.minX + 4.5,
        PLAYFIELD_BOUNDS.maxX - 4.5,
        PLAYFIELD_BOUNDS.minY + 2.4,
        PLAYFIELD_BOUNDS.maxY - 2.4,
        6.0
      );
      const hp = Math.round(52 + this.sector.sectorNumber * 0.9);
      this.addHazard({
        id: this.nextEntityId++,
        kind: 'fighter_drone',
        x,
        y,
        z: spawnZ,
        vx: this.randomRange(-3, 3),
        vy: 0,
        vz: -14,
        radius: 1.45,
        hp,
        maxHp: hp,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        spinX: 0,
        spinY: 0,
        spinZ: 0,
        variant: 0,
        orientation: 'horizontal',
        telegraph: 0,
        telegraphSoundPlayed: false,
        fireCooldown: this.randomRange(0.75, 1.5),
        chargeProgress: 0,
        aimX: 0,
        aimY: 0,
        strafePhase: this.randomRange(0, Math.PI * 2),
        hitFlash: 0,
        nearMissAwarded: false,
        ringCleared: false,
        destroyed: false,
        koTimer: 0,
      });
    } else if (kind === 'defense_turret') {
      const [x, y] = sampleCleanXY(
        PLAYFIELD_BOUNDS.minX + 4.5,
        PLAYFIELD_BOUNDS.maxX - 4.5,
        PLAYFIELD_BOUNDS.minY + 2.2,
        PLAYFIELD_BOUNDS.maxY - 2.2,
        6.2
      );
      const hp = Math.round(85 + this.sector.sectorNumber * 1.3);
      this.addHazard({
        id: this.nextEntityId++,
        kind: 'defense_turret',
        x,
        y,
        z: spawnZ,
        vx: 0,
        vy: 0,
        vz: -8,
        radius: 1.75,
        hp,
        maxHp: hp,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        spinX: 0,
        spinY: 0.7,
        spinZ: 0,
        variant: 0,
        orientation: 'horizontal',
        telegraph: 0,
        telegraphSoundPlayed: false,
        fireCooldown: this.randomRange(0.85, 1.65),
        chargeProgress: 0,
        aimX: 0,
        aimY: 0,
        strafePhase: 0,
        hitFlash: 0,
        nearMissAwarded: false,
        ringCleared: false,
        destroyed: false,
        koTimer: 0,
      });
    } else if (kind === 'laser_gate') {
      const orientation = this.random() > 0.45 ? 'horizontal' : 'vertical';
      // Keep laser emitter pylons well within the visible camera frame so players always see the physical emitter towers!
      const x = orientation === 'vertical'
        ? this.randomRange(-11.5, 11.5)
        : 0;
      const y = orientation === 'horizontal'
        ? this.randomRange(-5.2, 5.8)
        : 0.2;
      this.activeLaserCount++;
      this.addHazard({
        id: this.nextEntityId++,
        kind: 'laser_gate',
        x,
        y,
        z: spawnZ - 12,
        vx: 0,
        vy: 0,
        vz: 0,
        radius: 0.65,
        hp: 9999,
        maxHp: 9999,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        spinX: 0,
        spinY: 0,
        spinZ: 0,
        variant: 0,
        orientation,
        telegraph: 0,
        telegraphSoundPlayed: false,
        fireCooldown: 99,
        chargeProgress: 0,
        aimX: 0,
        aimY: 0,
        strafePhase: 0,
        hitFlash: 0,
        nearMissAwarded: false,
        ringCleared: false,
        destroyed: false,
        koTimer: 0,
      });
    } else if (kind === 'seeker_mine') {
      const [x, y] = sampleCleanXY(
        PLAYFIELD_BOUNDS.minX + 3.0,
        PLAYFIELD_BOUNDS.maxX - 3.0,
        PLAYFIELD_BOUNDS.minY + 1.8,
        PLAYFIELD_BOUNDS.maxY - 1.8,
        5.5
      );
      const hp = 42;
      this.addHazard({
        id: this.nextEntityId++,
        kind: 'seeker_mine',
        x,
        y,
        z: spawnZ,
        vx: 0,
        vy: 0,
        vz: 10,
        radius: 1.2,
        hp,
        maxHp: hp,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        spinX: 2.2,
        spinY: 3.1,
        spinZ: 1.5,
        variant: 0,
        orientation: 'horizontal',
        telegraph: 0,
        telegraphSoundPlayed: false,
        fireCooldown: 99,
        chargeProgress: 0,
        aimX: 0,
        aimY: 0,
        strafePhase: 0,
        hitFlash: 0,
        nearMissAwarded: false,
        ringCleared: false,
        destroyed: false,
        koTimer: 0,
      });
    } else if (kind === 'ring_gate') {
      const earlyCenter = this.elapsedSeconds < 5.0;
      const [x, y] = earlyCenter
        ? [0, 0.2]
        : sampleCleanXY(
            PLAYFIELD_BOUNDS.minX + 6.0,
            PLAYFIELD_BOUNDS.maxX - 6.0,
            PLAYFIELD_BOUNDS.minY + 3.0,
            PLAYFIELD_BOUNDS.maxY - 3.0,
            6.5
          );
      this.addHazard({
        id: this.nextEntityId++,
        kind: 'ring_gate',
        x,
        y,
        z: spawnZ,
        vx: 0,
        vy: 0,
        vz: 0,
        radius: 3.7,
        hp: 9999,
        maxHp: 9999,
        rotX: 0,
        rotY: 0,
        rotZ: this.randomRange(0, Math.PI * 2),
        spinX: 0,
        spinY: 0,
        spinZ: this.random() > 0.5 ? 0.65 : -0.65,
        variant: 0,
        orientation: 'horizontal',
        telegraph: 1,
        telegraphSoundPlayed: true,
        fireCooldown: 99,
        chargeProgress: 0,
        aimX: 0,
        aimY: 0,
        strafePhase: 0,
        hitFlash: 0,
        nearMissAwarded: false,
        ringCleared: false,
        destroyed: false,
        koTimer: 0,
      });
    }
  }

  private spawnPickup(): void {
    const roll = this.random();
    let kind: PickupKind = 'energy';
    if (this.player.hp < this.player.maxHp * 0.68 && roll < 0.36) {
      kind = 'health';
    } else if (roll < 0.24) {
      kind = 'shield';
    } else if (roll < 0.44) {
      kind = 'overdrive';
    } else if (roll < 0.64) {
      kind = 'credits';
    } else if (roll < 0.84) {
      kind = 'energy';
    } else {
      kind = 'health';
    }

    this.pickups.push({
      id: this.nextEntityId++,
      kind,
      x: this.randomRange(PLAYFIELD_BOUNDS.minX + 3.5, PLAYFIELD_BOUNDS.maxX - 3.5),
      y: this.randomRange(PLAYFIELD_BOUNDS.minY + 2.2, PLAYFIELD_BOUNDS.maxY - 2.2),
      z: PLAYFIELD_BOUNDS.spawnZ + 12,
      radius: 1.1,
      bobPhase: this.randomRange(0, Math.PI * 2),
      collected: false,
    });
  }

  private updateHazards(simDt: number, forwardSpeed: number, events: SimEvent[]): void {
    const p = this.player;
    this.activeLaserCount = 0;

    // Attack token pool: cap simultaneous charging/firing enemies so combat never becomes chaotic spam!
    const maxConcurrentShooters = this.sector.sectorNumber >= 20 ? 3 : 2;
    let activeChargers = 0;
    for (let i = 0; i < this.hazards.length; i++) {
      const h = this.hazards[i];
      if (!h.destroyed && h.chargeProgress > 0) activeChargers++;
    }

    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      if (h.hitFlash > 0) h.hitFlash = Math.max(0, h.hitFlash - simDt);

      if (h.destroyed) {
        h.chargeProgress = 0;
        h.koTimer -= simDt;
        h.x += h.vx * simDt;
        h.y += h.vy * simDt;
        h.z += (forwardSpeed * 0.4 + h.vz) * simDt;
        h.rotX += 7 * simDt;
        h.rotY += 9 * simDt;
        if (h.koTimer <= 0 || h.z > PLAYFIELD_BOUNDS.despawnZ) {
          this.removeHazardAt(i);
        }
        continue;
      }

      if (h.kind === 'laser_gate') {
        this.activeLaserCount++;
        if (h.z > -188 && h.telegraph < 1) {
          if (!h.telegraphSoundPlayed && h.z > -168) {
            h.telegraphSoundPlayed = true;
            events.push({
              type: 'laser_telegraph',
              x: h.x,
              y: h.y,
              z: h.z,
              label: h.orientation === 'horizontal' ? 'LASER GATE · HORIZONTAL' : 'LASER GATE · VERTICAL',
            });
          }
          h.telegraph = Math.min(1, h.telegraph + simDt / LASER_TELEGRAPH_SECONDS);
        }
      } else if (h.kind === 'seeker_mine') {
        if (h.z < -26 && h.z > -165) {
          const dx = p.x - h.x;
          const dy = p.y - h.y;
          const distSq = dx * dx + dy * dy;
          const invDist = distSq > 1e-6 ? 1 / Math.sqrt(distSq) : 1;
          const steer = 10.5;
          h.vx += dx * invDist * steer * simDt;
          h.vy += dy * invDist * steer * simDt;
          const vSq = h.vx * h.vx + h.vy * h.vy;
          const maxSeekerV = 7.8;
          if (vSq > maxSeekerV * maxSeekerV) {
            const invV = maxSeekerV / Math.sqrt(vSq);
            h.vx *= invV;
            h.vy *= invV;
          }
          h.telegraph = Math.min(1, Math.max(0, (h.z + 135) / 109));
        } else if (h.z >= -26) {
          h.telegraph = 1;
        }
      } else if (h.kind === 'fighter_drone') {
        h.strafePhase += simDt * 2.1;
        h.vx = Math.cos(h.strafePhase) * 8.2;
        h.vy = Math.sin(h.strafePhase * 0.7) * 2.6;
        h.rotZ = -h.vx * 0.055;

        // Visible forward cone check: off-screen drones NEVER blind-fire!
        const canStartCharge = h.z > -145 && h.z < -34 && Math.abs(h.x) <= 15.5;
        const canFinishCharge = h.z > -150 && h.z < -20 && Math.abs(h.x) <= 17.0;
        if (h.chargeProgress > 0) {
          if (!canFinishCharge) {
            h.chargeProgress = 0;
          } else {
            // Soft-track early, lock aim coordinates during final 0.22s so player can clearly dodge
            if (h.chargeProgress < 0.6) {
              const track = 1 - Math.exp(-5.0 * simDt);
              h.aimX += (p.x - h.aimX) * track;
              h.aimY += (p.y - h.aimY) * track;
            }
            h.chargeProgress += simDt / ENEMY_CHARGE_SECONDS;
            if (h.chargeProgress >= 1) {
              h.chargeProgress = 0;
              h.fireCooldown = 2.05;
              if (this.enemyProjectiles.length < MAX_SIM_ENEMY_PROJECTILES) {
                const dx = h.aimX - h.x;
                const dy = h.aimY - h.y;
                const dz = -h.z;
                const invLen = 1 / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1);
                const spd = 70;
                this.enemyProjectiles.push({
                  id: this.nextEntityId++,
                  x: h.x,
                  y: h.y,
                  z: h.z + 1.8,
                  vx: dx * invLen * spd,
                  vy: dy * invLen * spd,
                  vz: dz * invLen * spd,
                  radius: 0.56,
                  damage: 15,
                  life: 3.0,
                });
                events.push({ type: 'enemy_fire', x: h.x, y: h.y, z: h.z + 1.8 });
              }
            }
          }
        } else if (canStartCharge) {
          h.fireCooldown -= simDt;
          if (h.fireCooldown <= 0 && activeChargers < maxConcurrentShooters) {
            activeChargers++;
            h.chargeProgress = 0.01;
            h.aimX = p.x;
            h.aimY = p.y;
            events.push({ type: 'enemy_charge', x: h.x, y: h.y, z: h.z });
          }
        }
      } else if (h.kind === 'defense_turret') {
        const canStartCharge = h.z > -152 && h.z < -36 && Math.abs(h.x) <= 15.5;
        const canFinishCharge = h.z > -156 && h.z < -20 && Math.abs(h.x) <= 17.0;
        if (h.chargeProgress > 0) {
          if (!canFinishCharge) {
            h.chargeProgress = 0;
          } else {
            if (h.chargeProgress < 0.6) {
              const track = 1 - Math.exp(-4.5 * simDt);
              h.aimX += (p.x - h.aimX) * track;
              h.aimY += (p.y - h.aimY) * track;
            }
            h.chargeProgress += simDt / ENEMY_CHARGE_SECONDS;
            if (h.chargeProgress >= 1) {
              h.chargeProgress = 0;
              h.fireCooldown = 2.35;
              // Disciplined twin-barrel bracket shot instead of chaotic 3-ball wall
              for (const k of [-1, 1]) {
                if (this.enemyProjectiles.length >= MAX_SIM_ENEMY_PROJECTILES) break;
                const dx = (h.aimX + k * 2.1) - h.x;
                const dy = h.aimY - h.y;
                const dz = -h.z;
                const invLen = 1 / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1);
                const spd = 66;
                this.enemyProjectiles.push({
                  id: this.nextEntityId++,
                  x: h.x + k * 0.52,
                  y: h.y,
                  z: h.z + 2.0,
                  vx: dx * invLen * spd,
                  vy: dy * invLen * spd,
                  vz: dz * invLen * spd,
                  radius: 0.62,
                  damage: 17,
                  life: 3.1,
                });
              }
              events.push({ type: 'enemy_fire', x: h.x, y: h.y, z: h.z + 2.0 });
            }
          }
        } else if (canStartCharge) {
          h.fireCooldown -= simDt;
          if (h.fireCooldown <= 0 && activeChargers < maxConcurrentShooters) {
            activeChargers++;
            h.chargeProgress = 0.01;
            h.aimX = p.x;
            h.aimY = p.y;
            events.push({ type: 'enemy_charge', x: h.x, y: h.y, z: h.z });
          }
        }
      }

      const prevZ = h.z;
      h.x += h.vx * simDt;
      h.y += h.vy * simDt;
      // Keep drones within visible playfield width
      if (h.kind === 'fighter_drone') {
        if (h.x < PLAYFIELD_BOUNDS.minX + 2.5) h.x = PLAYFIELD_BOUNDS.minX + 2.5;
        if (h.x > PLAYFIELD_BOUNDS.maxX - 2.5) h.x = PLAYFIELD_BOUNDS.maxX - 2.5;
      }
      h.z += (forwardSpeed + h.vz) * simDt;
      h.rotX += h.spinX * simDt;
      h.rotY += h.spinY * simDt;
      h.rotZ += h.spinZ * simDt;

      // Swept Z-plane crossing check around player plane (z = 0)
      const hitZRange = h.kind === 'asteroid' ? h.radius * 0.95 + 1.15 : 1.55;
      const crossedPlayerPlane =
        (prevZ <= hitZRange && h.z >= -hitZRange) ||
        Math.abs(h.z) <= hitZRange;

      if (crossedPlayerPlane) {
        if (h.kind === 'ring_gate') {
          if (!h.ringCleared) {
            const dx = h.x - p.x;
            const dy = h.y - p.y;
            const radialDistSq = dx * dx + dy * dy;
            const innerR = h.radius - 0.82;
            const outerR = h.radius + 0.55;
            if (radialDistSq < innerR * innerR) {
              h.ringCleared = true;
              this.ringsCleared++;
              this.incrementCombo();
              const bonus = 260 * this.combo;
              this.score += bonus;
              this.creditsEarned += 20;
              p.empEnergy = Math.min(100, p.empEnergy + 22 * this.stats.empRechargeMul);
              p.speedBoostTimer = Math.max(p.speedBoostTimer, 1.9);
              this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.14);
              events.push({
                type: 'ring_boost',
                x: h.x,
                y: h.y,
                z: 0,
                value: bonus,
                label: `SLINGSHOT +${bonus}`,
              });
            } else if (radialDistSq <= outerR * outerR && !this.isPlayerInvulnerable()) {
              h.ringCleared = true;
              this.applyDirectDamage(h.x, h.y, 0, 22, events);
            }
          }
        } else if (h.kind === 'laser_gate') {
          if (h.telegraph >= 0.98) {
            const laneDist = h.orientation === 'horizontal'
              ? Math.abs(h.y - p.y)
              : Math.abs(h.x - p.x);
            const hitThreshold = h.radius + PLAYER_COLLISION_RADIUS * 0.72;
            const grazeThreshold = hitThreshold + 2.2;

            if (laneDist < hitThreshold && !this.isPlayerInvulnerable()) {
              this.applyDirectDamage(h.x, h.y, 0, 26, events);
              h.destroyed = true;
              h.koTimer = 0.2;
            } else if (!h.nearMissAwarded && laneDist < grazeThreshold) {
              this.awardNearMiss(h, events);
            }
          }
        } else {
          const dx = h.x - p.x;
          const dy = h.y - p.y;
          const distSq = dx * dx + dy * dy;
          const hitThreshold = h.radius * 0.82 + PLAYER_COLLISION_RADIUS;
          const grazeThreshold = hitThreshold + 2.3;

          if (distSq < hitThreshold * hitThreshold && !this.isPlayerInvulnerable()) {
            const dmg = h.kind === 'seeker_mine' ? 30 : h.kind === 'defense_turret' ? 28 : 24;
            this.applyDirectDamage(h.x, h.y, 0, dmg, events);
            h.destroyed = true;
            h.koTimer = 0.35;
          } else if (!h.nearMissAwarded && distSq < grazeThreshold * grazeThreshold && h.z > -1.2) {
            this.awardNearMiss(h, events);
          }
        }
      }

      if (h.z > PLAYFIELD_BOUNDS.despawnZ) {
        this.removeHazardAt(i);
        if (h.kind !== 'ring_gate') {
          this.score += 15;
        }
      }
    }
  }

  private updateEnemyProjectiles(simDt: number, events: SimEvent[]): void {
    const p = this.player;
    for (let i = this.enemyProjectiles.length - 1; i >= 0; i--) {
      const ep = this.enemyProjectiles[i];
      const prevZ = ep.z;
      ep.x += ep.vx * simDt;
      ep.y += ep.vy * simDt;
      ep.z += ep.vz * simDt;
      ep.life -= simDt;

      const crossed = (prevZ <= 1.4 && ep.z >= -1.4) || Math.abs(ep.z) <= 1.4;
      if (crossed) {
        const dx = ep.x - p.x;
        const dy = ep.y - p.y;
        const hitR = ep.radius + PLAYER_COLLISION_RADIUS * 0.85;
        if (dx * dx + dy * dy < hitR * hitR && !this.isPlayerInvulnerable()) {
          this.applyDirectDamage(ep.x, ep.y, ep.z, ep.damage, events);
          const last = this.enemyProjectiles.pop()!;
          if (i < this.enemyProjectiles.length) this.enemyProjectiles[i] = last;
          continue;
        }
      }

      if (ep.life <= 0 || ep.z > PLAYFIELD_BOUNDS.despawnZ) {
        const last = this.enemyProjectiles.pop()!;
        if (i < this.enemyProjectiles.length) this.enemyProjectiles[i] = last;
      }
    }
  }

  private incrementCombo(): void {
    this.combo = Math.min(MAX_COMBO, this.combo + 1);
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.comboTimer = COMBO_DECAY_SECONDS;
  }

  private awardNearMiss(h: HazardEntity, events: SimEvent[]): void {
    h.nearMissAwarded = true;
    this.nearMisses++;
    this.incrementCombo();
    const bonus = 90 * this.combo;
    this.score += bonus;
    this.creditsEarned += 8;
    this.player.empEnergy = Math.min(100, this.player.empEnergy + 14 * this.stats.empRechargeMul);
    this.player.focus = Math.min(100, this.player.focus + 8);
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.022);
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.14);
    events.push({
      type: 'near_miss',
      x: h.x,
      y: h.y,
      z: 0,
      value: bonus,
      label: `NEAR MISS ×${this.combo}`,
    });
  }

  private applyDirectDamage(hitX: number, hitY: number, hitZ: number, damage: number, events: SimEvent[]): void {
    const p = this.player;
    this.combo = 1;
    this.comboTimer = 0;

    // Record localized 3D impact direction for reactive Aegis shield ripple!
    const ix = hitX - p.x;
    const iy = hitY - p.y;
    const iz = Math.min(-0.4, hitZ);
    const ilen = Math.hypot(ix, iy, iz) || 1;
    this.lastImpactLocalX = ix / ilen;
    this.lastImpactLocalY = iy / ilen;
    this.lastImpactLocalZ = iz / ilen;

    if (p.shieldTimer > 0) {
      p.shieldTimer = Math.max(0, p.shieldTimer - 3.2);
      this.hitstopTimer = 0.032;
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.34);
      events.push({
        type: 'shield_deflect',
        x: hitX,
        y: hitY,
        z: 0,
        label: 'AEGIS DEFLECT',
      });
      return;
    }

    p.hp = Math.max(0, p.hp - damage);
    this.damageTaken += damage;
    p.hitFlashTimer = 0.18;
    p.graceTimer = 0.55;
    this.hitstopTimer = 0.052;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.78);

    events.push({
      type: 'hull_hit',
      x: p.x,
      y: p.y,
      z: 0,
      value: damage,
      label: `HULL -${damage}`,
    });

    if (p.hp <= 0) {
      this.finished = 'defeat';
      events.push({ type: 'defeat', x: p.x, y: p.y, z: 0 });
    }
  }

  private updatePickups(simDt: number, forwardSpeed: number, events: SimEvent[]): void {
    const p = this.player;

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const item = this.pickups[i];
      item.bobPhase += simDt * 3.2;
      item.z += forwardSpeed * 0.88 * simDt;

      const dx = p.x - item.x;
      const dy = p.y - item.y;
      const distSq = dx * dx + dy * dy;
      if (item.z > -26 && item.z < 5 && distSq < 25.0 && distSq > 0.0001) {
        const invDist = 1 / Math.sqrt(distSq);
        const pull = 14.5 * simDt;
        item.x += dx * invDist * pull;
        item.y += dy * invDist * pull;
      }

      const collectR = item.radius + PLAYER_COLLISION_RADIUS + 0.75;
      if (Math.abs(item.z) < 2.4 && distSq < collectR * collectR) {
        item.collected = true;
        if (item.kind === 'health') {
          const heal = Math.round(p.maxHp * 0.32);
          p.hp = Math.min(p.maxHp, p.hp + heal);
          events.push({ type: 'pickup_health', x: item.x, y: item.y, z: 0, label: `HULL +${heal}` });
        } else if (item.kind === 'shield') {
          p.shieldTimer = p.shieldMaxDuration;
          events.push({ type: 'pickup_shield', x: item.x, y: item.y, z: 0, label: 'AEGIS SHIELD' });
        } else if (item.kind === 'overdrive') {
          p.overdriveTimer = 8.0;
          p.weaponHeat = 0;
          p.weaponOverheated = false;
          events.push({ type: 'pickup_overdrive', x: item.x, y: item.y, z: 0, label: 'PLASMA OVERDRIVE' });
        } else if (item.kind === 'credits') {
          this.creditsEarned += 75;
          this.score += 350 * this.combo;
          events.push({ type: 'pickup_credits', x: item.x, y: item.y, z: 0, value: 75, label: 'ORBITAL CACHE +75 CR' });
        } else {
          p.empEnergy = Math.min(100, p.empEnergy + 45);
          events.push({ type: 'pickup_energy', x: item.x, y: item.y, z: 0, label: 'FLUX +45%' });
        }
        const last = this.pickups.pop()!;
        if (i < this.pickups.length) this.pickups[i] = last;
        continue;
      }

      if (item.z > PLAYFIELD_BOUNDS.despawnZ) {
        const last = this.pickups.pop()!;
        if (i < this.pickups.length) this.pickups[i] = last;
      }
    }
  }
}
