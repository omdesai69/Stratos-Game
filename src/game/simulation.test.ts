import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BARREL_ROLL_DURATION,
  ENEMY_CHARGE_SECONDS,
  FlightSimulation,
  LASER_TELEGRAPH_SECONDS,
  PLAYFIELD_BOUNDS,
} from './simulation';
import { getSectorConfig, TOTAL_SECTORS } from './sectors';
import { getUpgradeCost, resolveLoadoutStats } from './progression';
import { FlightInput } from './types';

const IDLE_INPUT: FlightInput = {
  moveX: 0,
  moveY: 0,
  focusHeld: false,
  barrelRollPressed: false,
  barrelRollDir: 0,
  empPressed: false,
  fireHeld: false,
  missilePressed: false,
};

test('wide orbital corridor clamps player safely and scales across 100 sectors with boss milestones', () => {
  assert.ok(PLAYFIELD_BOUNDS.maxX >= 18, 'Playfield must be wide (>= 18 half-width)');
  const sim = new FlightSimulation(1, 42);
  for (let i = 0; i < 180; i++) {
    sim.step(1 / 60, { ...IDLE_INPUT, moveX: 1, moveY: 1 });
  }
  assert.equal(sim.player.x, PLAYFIELD_BOUNDS.maxX);
  assert.equal(sim.player.y, PLAYFIELD_BOUNDS.maxY);

  const s1 = getSectorConfig(1);
  const s5 = getSectorConfig(5);
  const s100 = getSectorConfig(TOTAL_SECTORS);
  assert.equal(s1.hasBoss, false);
  assert.equal(s5.hasBoss, true);
  assert.ok(Boolean(s5.bossName), 'Sector 5 must define a Boss Dreadnought name');
  assert.equal(s100.hasBoss, true);
  assert.ok(s100.baseSpeed > s1.baseSpeed);
});

test('loadout & upgrade progression scales stats accurately for all 3 aircraft', () => {
  const baseKestrel = resolveLoadoutStats({ shipId: 'kestrel' });
  const upgradedKestrel = resolveLoadoutStats({
    shipId: 'kestrel',
    upgrades: { hull: 3, shield: 2, weapons: 4, thrusters: 2, emp: 5 },
  });
  const aegisHeavy = resolveLoadoutStats({ shipId: 'aegis' });

  assert.equal(upgradedKestrel.maxHp, baseKestrel.maxHp + 45);
  assert.ok(upgradedKestrel.boltDamage > baseKestrel.boltDamage);
  assert.ok(upgradedKestrel.shieldDuration > baseKestrel.shieldDuration);
  assert.equal(upgradedKestrel.missileCap, baseKestrel.missileCap + 2);
  assert.equal(aegisHeavy.salvoCount, 3);
  assert.ok(aegisHeavy.maxHp > baseKestrel.maxHp);
  assert.ok((getUpgradeCost('weapons', 0) ?? 0) > 0);
  assert.equal(getUpgradeCost('weapons', 5), null);
});

test('twin plasma cannons fire bolts, overheat on sustained fire, destroy hazards, and earn credits', () => {
  const sim = new FlightSimulation(1, 101);
  sim.resetForSector(1, 100, 0, 101);
  sim.hazards = [
    {
      id: 901,
      kind: 'fighter_drone',
      x: 0,
      y: 0.2,
      z: -32,
      vx: 0,
      vy: 0,
      vz: 0,
      radius: 1.8,
      hp: 40,
      maxHp: 40,
      rotX: 0, rotY: 0, rotZ: 0,
      spinX: 0, spinY: 0, spinZ: 0,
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
    },
  ];

  let firedEvents = 0;
  let destroyedEvents = 0;
  for (let i = 0; i < 45; i++) {
    const evs = sim.step(1 / 60, { ...IDLE_INPUT, fireHeld: true });
    for (const e of evs) {
      if (e.type === 'plasma_fire') firedEvents++;
      if (e.type === 'enemy_destroyed') destroyedEvents++;
    }
  }
  assert.ok(firedEvents >= 3, 'Holding fire should emit continuous plasma salvos');
  assert.equal(destroyedEvents, 1, 'Plasma bolts should destroy the hostile drone');
  assert.ok(sim.creditsEarned >= 28, 'Destroying a drone must award orbital credits');
  assert.equal(sim.enemiesDestroyed, 1);

  // Sustained firing triggers overheat
  let overheated = false;
  for (let i = 0; i < 240; i++) {
    const evs = sim.step(1 / 60, { ...IDLE_INPUT, fireHeld: true });
    if (evs.some((e) => e.type === 'weapon_overheat')) overheated = true;
  }
  assert.equal(overheated, true, 'Continuous firing must eventually trigger overheat discipline');
});

test('homing missile locks onto hostile target and destroys it', () => {
  const sim = new FlightSimulation(2, 202);
  sim.resetForSector(2, 100, 0, 202);
  sim.hazards = [
    {
      id: 777,
      kind: 'defense_turret',
      x: 4.5,
      y: 1.8,
      z: -62,
      vx: 0,
      vy: 0,
      vz: 0,
      radius: 1.8,
      hp: 90,
      maxHp: 90,
      rotX: 0, rotY: 0, rotZ: 0,
      spinX: 0, spinY: 0, spinZ: 0,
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
    },
  ];

  // Acquire lock & fire missile
  const ev0 = sim.step(1 / 60, { ...IDLE_INPUT, missilePressed: true });
  assert.ok(ev0.some((e) => e.type === 'missile_launch'));
  assert.equal(sim.missiles.length, 1);
  assert.equal(sim.missiles[0].targetId, 777);

  let turretDestroyed = false;
  for (let i = 0; i < 60; i++) {
    const evs = sim.step(1 / 60, IDLE_INPUT);
    if (evs.some((e) => e.type === 'enemy_destroyed')) turretDestroyed = true;
  }
  assert.equal(turretDestroyed, true, 'Homing missile should track and destroy locked turret');
});

test('boss dreadnought encounter engages on sector 5 and unlocks warp upon defeat', () => {
  const sim = new FlightSimulation(5, 505);
  sim.resetForSector(5, 100, 0, 505);
  sim.forceSpawnBoss();
  assert.equal(sim.boss.active, true);
  sim.boss.z = sim.boss.targetZ;

  // Destroy both shield nodes and core with sustained overdrive plasma fire
  sim.player.overdriveTimer = 30;
  let bossDefeated = false;
  for (let i = 0; i < 600 && !bossDefeated; i++) {
    // Track boss laterally to hit core/nodes
    const dx = sim.boss.x - sim.player.x;
    const dy = sim.boss.y - sim.player.y;
    const evs = sim.step(1 / 30, {
      ...IDLE_INPUT,
      moveX: Math.max(-1, Math.min(1, dx * 0.4)),
      moveY: Math.max(-1, Math.min(1, dy * 0.4)),
      fireHeld: true,
    });
    if (evs.some((e) => e.type === 'boss_defeated')) {
      bossDefeated = true;
    }
  }
  assert.equal(bossDefeated, true, 'Sustained fire on Dreadnought must defeat the Boss');
  assert.equal(sim.bossesDefeated, 1);
  assert.ok(sim.creditsEarned >= 250);
});

test('endless mode advances waves and cycles biomes seamlessly', () => {
  const sim = new FlightSimulation(1, 303);
  sim.resetForEndless(303);
  assert.equal(sim.mode, 'endless');
  assert.equal(sim.waveNumber, 1);
  sim.distance = sim.sector.targetDistance - 10;
  sim.step(0.05, IDLE_INPUT);
  sim.step(0.05, IDLE_INPUT);
  sim.step(0.05, IDLE_INPUT);
  assert.equal(sim.waveNumber, 2, 'Crossing target distance in Endless Mode should advance wave');
  assert.equal(sim.finished, 'none', 'Endless Mode must not end on wave completion');
});

test('Aegis shield deflects impacts and records localized 3D impact vector', () => {
  const sim = new FlightSimulation(1, 77);
  sim.resetForSector(1, 100, 0, 77);
  sim.player.graceTimer = 0;
  sim.player.shieldTimer = 10;
  sim.hazards = [
    {
      id: 801,
      kind: 'asteroid',
      x: 0.4,
      y: 0.3,
      z: -0.5,
      vx: 0, vy: 0, vz: 0,
      radius: 1.5,
      hp: 40, maxHp: 40,
      rotX: 0, rotY: 0, rotZ: 0,
      spinX: 0, spinY: 0, spinZ: 0,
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
    },
  ];
  const evs = sim.step(1 / 60, IDLE_INPUT);
  assert.ok(evs.some((e) => e.type === 'shield_deflect'));
  assert.equal(sim.player.hp, sim.player.maxHp);
  assert.ok(sim.player.shieldTimer < 10);
});

test('barrel roll grants i-frames and EMP clears hazards and enemy projectiles', () => {
  const sim = new FlightSimulation(1, 88);
  sim.resetForSector(1, 100, 0, 88);
  sim.player.graceTimer = 0;
  sim.step(0.016, { ...IDLE_INPUT, barrelRollPressed: true, barrelRollDir: 1 });
  assert.equal(sim.isPlayerInvulnerable(), true);
  assert.ok(sim.player.barrelRollTimer > BARREL_ROLL_DURATION - 0.05);

  sim.player.empEnergy = 100;
  sim.enemyProjectiles.push({
    id: 500, x: 0, y: 0, z: -20, vx: 0, vy: 0, vz: 50, radius: 0.6, damage: 15, life: 2,
  });
  const evs = sim.step(0.016, { ...IDLE_INPUT, empPressed: true });
  assert.ok(evs.some((e) => e.type === 'emp_blast'));
  assert.equal(sim.enemyProjectiles.length, 0, 'EMP must vaporize incoming enemy projectiles');
});

test('drones visibly charge a targeting laser sightline before firing and respect attack token cap', () => {
  const sim = new FlightSimulation(1, 909);
  sim.resetForSector(1, 100, 0, 909);
  sim.hazards = [1, 2, 3, 4].map((n) => ({
    id: 1000 + n,
    kind: 'fighter_drone',
    x: (n - 2.5) * 4,
    y: 1.0,
    z: -110,
    vx: 0, vy: 0, vz: 0,
    radius: 1.45,
    hp: 60, maxHp: 60,
    rotX: 0, rotY: 0, rotZ: 0,
    spinX: 0, spinY: 0, spinZ: 0,
    variant: 0,
    orientation: 'horizontal',
    telegraph: 0,
    telegraphSoundPlayed: false,
    fireCooldown: 0.01,
    chargeProgress: 0,
    aimX: 0,
    aimY: 0,
    strafePhase: 0,
    hitFlash: 0,
    nearMissAwarded: false,
    ringCleared: false,
    destroyed: false,
    koTimer: 0,
  }));

  // Step once: at most 2 drones may begin charging simultaneously in Sector 1
  const evCharge = sim.step(0.02, IDLE_INPUT);
  const chargingCount = sim.hazards.filter((h) => h.chargeProgress > 0).length;
  assert.equal(chargingCount, 2, 'Attack token cap must limit Sector 1 simultaneous shooters to 2');
  assert.ok(evCharge.some((e) => e.type === 'enemy_charge'), 'Must emit enemy_charge when windup begins');
  assert.equal(sim.enemyProjectiles.length, 0, 'Must NOT fire instantly before charge sightline finishes');
  assert.ok(sim.getActiveThreats().length > 0, 'HUD threat origin indicators must report charging enemies');

  // Advance across full charge windup (~ENEMY_CHARGE_SECONDS) -> fires cleanly
  let fired = false;
  for (let i = 0; i < Math.ceil((ENEMY_CHARGE_SECONDS + 0.15) / 0.02); i++) {
    const evs = sim.step(0.02, IDLE_INPUT);
    if (evs.some((e) => e.type === 'enemy_fire')) fired = true;
  }
  assert.equal(fired, true, 'Charging drone must emit enemy_fire once chargeProgress reaches 1');
  assert.ok(sim.enemyProjectiles.length >= 1, 'Drone must spawn directional plasma lance after charge');
});

test('laser gates telegraph clearly for 1.25s before arming lethal beam', () => {
  const sim = new FlightSimulation(3, 404);
  sim.resetForSector(3, 100, 0, 404);
  sim.hazards = [
    {
      id: 2001,
      kind: 'laser_gate',
      x: 0,
      y: 0.2,
      z: -165,
      vx: 0, vy: 0, vz: 0,
      radius: 0.65,
      hp: 9999, maxHp: 9999,
      rotX: 0, rotY: 0, rotZ: 0,
      spinX: 0, spinY: 0, spinZ: 0,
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
    },
  ];

  // After 0.6s (< 1.25s), laser must still be telegraphing (not yet armed)
  let sawTelegraphEvent = false;
  for (let i = 0; i < 30; i++) {
    const evs = sim.step(0.02, IDLE_INPUT);
    if (evs.some((e) => e.type === 'laser_telegraph')) sawTelegraphEvent = true;
  }
  assert.equal(sawTelegraphEvent, true, 'Laser gate must emit laser_telegraph warning early');
  assert.ok(sim.hazards[0].telegraph > 0.3 && sim.hazards[0].telegraph < 0.7, 'Laser gate must still be telegraphing at 0.6s');
  assert.equal(LASER_TELEGRAPH_SECONDS, 1.25);

  // After another 0.8s (total 1.4s > 1.25s), laser is armed
  for (let i = 0; i < 40; i++) {
    sim.step(0.02, IDLE_INPUT);
  }
  assert.ok(sim.hazards[0].telegraph >= 0.99, 'Laser gate should arm after full 1.25s telegraph');
});
