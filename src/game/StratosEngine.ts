import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  BiomePalette,
  CameraMode,
  FlightInput,
  GameState,
  GraphicsQuality,
  HudSnapshot,
  PickupKind,
  PlayerLoadout,
  ResolvedQualityTier,
  RunStatsSnapshot,
  ShipId,
  SimEvent,
} from './types';
import { BARREL_ROLL_COOLDOWN, BARREL_ROLL_DURATION, FlightSimulation, PLAYFIELD_BOUNDS } from './simulation';
import { getSectorConfig } from './sectors';
import { createProceduralTexturePack, ProceduralTexturePack } from './textures';
import { OrbitalUniverse } from './universe';
import {
  BossDreadnoughtVisual,
  buildInterceptorModel,
  createAsteroidGeometries,
  createBossDreadnoughtVisual,
  createDefenseTurretVisual,
  createFighterDroneVisual,
  createLaserGateVisual,
  createPickupVisual,
  createRingGateVisual,
  createSeekerMineVisual,
  createSharedDroneAssets,
  createSharedPickupAssets,
  createSharedTurretAssets,
  DefenseTurretVisual,
  FighterDroneVisual,
  InterceptorRig,
  LaserGateVisual,
  RingGateVisual,
  SeekerMineVisual,
  SharedDroneAssets,
  SharedPickupAssets,
  SharedTurretAssets,
} from './models';
import { stratosAudio } from './audio';

export interface EngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onSectorComplete: (stats: RunStatsSnapshot) => void;
  onDefeat: (stats: RunStatsSnapshot) => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onStartFromTitle: () => void;
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  r: number;
  g: number;
  b: number;
}

interface StreakSlot {
  x: number;
  y: number;
  z: number;
  speedMul: number;
  baseLen: number;
}

interface ShockwaveSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  duration: number;
  maxRadius: number;
}

const MAX_SHOCKWAVES = 6;

const MAX_ASTEROIDS_PER_VARIANT = 48;
const MAX_PARTICLES = 240;
const MAX_STREAKS = 280;
const MAX_PLAYER_BOLTS = 140;
const MAX_MISSILES = 24;
const MAX_ENEMY_PROJS = 120;

// Module-scope reusable math scratch objects (Zero GC inside render loop)
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _lookTarget = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _whiteColor = new THREE.Color('#ffffff');
const _cyanBoltColor = new THREE.Color('#38bdf8');
const _overdriveBoltColor = new THREE.Color('#d8b4fe');
const _amberColor = new THREE.Color('#fbbf24');
const _crimsonColor = new THREE.Color('#ff1e56');
const _aimIdleColor = new THREE.Color('#7dd3fc');
const _aimDotLockColor = new THREE.Color('#fef08a');
const _aimDotIdleColor = new THREE.Color('#e0f2fe');
const _ringClearedColor = new THREE.Color('#34d399');
const _hitFlashEmissive = new THREE.Color('#7f1d1d');
const _zeroColor = new THREE.Color('#000000');

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class StratosEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private allowBloom: boolean;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private resizeObserver: ResizeObserver;

  private textures: ProceduralTexturePack;
  private envRT: THREE.WebGLRenderTarget;
  private universe: OrbitalUniverse;
  private interceptor: InterceptorRig;
  private currentShipId: ShipId = 'kestrel';
  private currentLoadout: PlayerLoadout = {
    shipId: 'kestrel',
    upgrades: { hull: 0, shield: 0, weapons: 0, thrusters: 0, emp: 0 },
  };

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private fog: THREE.FogExp2;

  // Instanced pools
  private asteroidMeshes: THREE.InstancedMesh[] = [];
  private asteroidGeos: THREE.BufferGeometry[] = [];
  private asteroidMat: THREE.MeshStandardMaterial;
  private streakMesh: THREE.InstancedMesh;
  private streakMat: THREE.MeshBasicMaterial;
  private streaks: StreakSlot[] = [];
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;

  // Instanced Combat Projectile Pools
  private playerBoltMesh: THREE.InstancedMesh;
  private missileMesh: THREE.InstancedMesh;
  private enemyProjMesh: THREE.InstancedMesh;
  private lockReticleMesh: THREE.Mesh;
  private aimPipperGroup: THREE.Group;
  private aimPipperRingMat: THREE.MeshBasicMaterial;
  private aimPipperDotMat: THREE.MeshBasicMaterial;

  // Boss Dreadnought Visual
  private bossVisual: BossDreadnoughtVisual;

  // EMP shockwave, explosion shockwave pool, muzzle flash & reactive shield impact state
  private empRingMesh: THREE.Mesh;
  private empRingMat: THREE.MeshBasicMaterial;
  private empWaveProgress = 2;
  private shockwaveGeo: THREE.TorusGeometry;
  private shockwaves: ShockwaveSlot[] = [];
  private shockwaveCursor = 0;
  private shieldImpactPulse = 0;
  private shieldImpactAge = 10.0;
  private muzzleFlashTimer = 0;

  // Interactive Hangar Inspection State
  private hangarPreviewShield = false;
  private hangarPreviewBoost = false;
  private hangarDragActive = false;
  private hangarDragPointerId: number | null = null;
  private hangarDragLastX = 0;
  private hangarDragLastY = 0;
  private hangarYawOffset = 0;
  private hangarPitchOffset = 0;

  // Dynamic composite pools (Zero runtime GPU allocs)
  private seekerPool = new Map<number, SeekerMineVisual>();
  private freeSeekers: SeekerMineVisual[] = [];
  private dronePool = new Map<number, FighterDroneVisual>();
  private freeDrones: FighterDroneVisual[] = [];
  private turretPool = new Map<number, DefenseTurretVisual>();
  private freeTurrets: DefenseTurretVisual[] = [];
  private laserPool = new Map<number, LaserGateVisual>();
  private freeLasers: LaserGateVisual[] = [];
  private ringPool = new Map<number, RingGateVisual>();
  private freeRings: RingGateVisual[] = [];
  private pickupPool = new Map<number, { kind: PickupKind; mesh: THREE.Group }>();
  private freePickups: Record<PickupKind, THREE.Group[]> = {
    health: [],
    shield: [],
    energy: [],
    overdrive: [],
    credits: [],
  };

  // Scratch buffers (Zero GC)
  private astCounts = [0, 0, 0];
  private prevAstCounts = [0, 0, 0];
  private prevAliveParticles = 0;
  private prevHitFlash = false;
  private activeSeekerIds = new Set<number>();
  private activeDroneIds = new Set<number>();
  private activeTurretIds = new Set<number>();
  private activeLaserIds = new Set<number>();
  private activeRingIds = new Set<number>();
  private activePickupIds = new Set<number>();
  private staleIds: number[] = [];
  private inputScratch: FlightInput = {
    moveX: 0,
    moveY: 0,
    focusHeld: false,
    barrelRollPressed: false,
    barrelRollDir: 0,
    empPressed: false,
    fireHeld: false,
    missilePressed: false,
  };

  // Ambient title-screen orbital transit rings
  private titleRings: RingGateVisual[] = [];

  // Shared assets for pooled visuals
  private sharedSeekerAssets: {
    coreGeo: THREE.BufferGeometry;
    ringGeo: THREE.BufferGeometry;
    eyeGeo: THREE.BufferGeometry;
    armorMat: THREE.MeshStandardMaterial;
    ringMat: THREE.MeshStandardMaterial;
  };
  private sharedDroneAssets: SharedDroneAssets;
  private sharedTurretAssets: SharedTurretAssets;
  private sharedLaserAssets: {
    pylonGeo: THREE.BufferGeometry;
    collarGeo: THREE.BufferGeometry;
    emitterOrbGeo: THREE.BufferGeometry;
    warningRingGeo: THREE.BufferGeometry;
    beamGeo: THREE.BufferGeometry;
    coreGeo: THREE.BufferGeometry;
    telegraphGeo: THREE.BufferGeometry;
    pylonMat: THREE.MeshStandardMaterial;
    emitterCollarMat: THREE.MeshBasicMaterial;
    coreMat: THREE.MeshBasicMaterial;
  };
  private sharedRingAssets: {
    torusGeo: THREE.BufferGeometry;
    innerTorusGeo: THREE.BufferGeometry;
    clampGeo: THREE.BufferGeometry;
    apertureGeo: THREE.BufferGeometry;
    frameMat: THREE.MeshStandardMaterial;
    clampMat: THREE.MeshStandardMaterial;
  };
  private sharedPickupAssets: SharedPickupAssets;

  // Simulation & state
  private sim: FlightSimulation;
  private gameState: GameState = GameState.TITLE;
  private cameraMode: CameraMode = 'chase';
  private highScore = 0;
  private qualitySetting: GraphicsQuality = 'auto';
  private activeTier: ResolvedQualityTier = 'ultra';
  private titleTime = 0;
  private pointerNormX = 0;
  private pointerNormY = 0;
  private defeatDelayTimer = -1;
  private pendingDefeatStats: RunStatsSnapshot | null = null;
  private lastBiomeId = '';

  // Callout HUD state
  private calloutText = '';
  private calloutTone: HudSnapshot['calloutTone'] = 'cyan';
  private calloutId = 0;
  private calloutTimer = 0;

  // Input hub
  private keysHeld = new Set<string>();
  private mouseFireHeld = false;
  private touchFireHeld = false;
  private missileQueued = false;
  private barrelRollQueued = false;
  private barrelRollDirQueued = 0;
  private empQueued = false;
  private touchFocusHeld = false;
  private touchActive = false;
  private touchPointerId: number | null = null;
  private touchOriginX = 0;
  private touchOriginY = 0;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private lastTapMs = 0;

  // Loop & adaptive FPS tracking
  private frameId = 0;
  private disposed = false;
  private pausedByHidden = false;
  private lastFrameMs = 0;
  private hudEmitAccum = 0;
  private fpsFrameCount = 0;
  private fpsSampleStart = 0;
  private currentFps = 60;
  private lowFpsWindows = 0;
  private highFpsWindows = 0;
  private viewportLeft = 0;
  private viewportTop = 0;
  private viewportWidth = 1;
  private viewportHeight = 1;

  constructor(
    container: HTMLElement,
    callbacks: EngineCallbacks,
    initialQuality: GraphicsQuality = 'auto',
    initialLoadout?: PlayerLoadout
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.qualitySetting = initialQuality;
    if (initialLoadout) {
      this.currentLoadout = {
        shipId: initialLoadout.shipId,
        upgrades: { ...initialLoadout.upgrades },
      };
      this.currentShipId = initialLoadout.shipId;
    }

    this.isSoftwareGl = detectSoftwareWebGL();
    const forceBloom =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('forceBloom') === '1';
    this.allowBloom = !this.isSoftwareGl || forceBloom;
    this.sim = new FlightSimulation(1, undefined, this.currentLoadout);

    this.activeTier = this.resolveInitialTier(initialQuality);

    // 1. Renderer setup with ACES Filmic & sRGB
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.activeTier !== 'performance',
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.activeTier === 'ultra';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.dataset.testid = 'stratos-webgl-canvas';
    this.container.appendChild(this.renderer.domElement);

    // 2. Scene, Wide-FOV Camera & PMREM Studio Reflection Environment
    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(0x06111f, 0.0022);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(66, 16 / 9, 0.25, 1100);
    this.camera.position.set(-3.4, 1.9, 7.6);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    // 3. Procedural PBR & Photorealistic Earth Texture Suite
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const isLowEnd = this.isSoftwareGl || this.activeTier === 'performance';
    this.textures = createProceduralTexturePack(this.isSoftwareGl ? 1 : maxAniso, isLowEnd);

    // 4. Calibrated 3-point orbital lighting rig (Crisp warm Sun + Sapphire Earthshine bounce + Rim)
    this.hemiLight = new THREE.HemisphereLight(0x78b6ef, 0x162c4a, 0.62);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffe6bc, 1.85);
    this.sunLight.position.set(36, 36, -24);
    this.sunLight.castShadow = !this.isSoftwareGl && this.activeTier === 'ultra';
    this.sunLight.shadow.mapSize.set(512, 512);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 115;
    this.sunLight.shadow.camera.left = -26;
    this.sunLight.shadow.camera.right = 26;
    this.sunLight.shadow.camera.top = 26;
    this.sunLight.shadow.camera.bottom = -26;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0x52a8ff, 0.92);
    this.rimLight.position.set(-24, -14, -42);
    this.scene.add(this.rimLight);

    // 5. Astronomically Accurate GPU-Baked Orbital Universe (O(1) runtime fragments!)
    this.universe = new OrbitalUniverse(this.renderer, this.textures, isLowEnd);
    this.scene.add(this.universe.root);

    // Selective HDR Bloom (High threshold 0.98 keeps Earth, clouds, hull razor-crisp while glowing plasma & sun corona pop!)
    if (this.allowBloom) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, window.innerWidth / 2), Math.max(1, window.innerHeight / 2)),
        0.26,
        0.32,
        0.98
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    }

    // 6. Articulated Hero Fighter Model
    this.interceptor = buildInterceptorModel(this.textures, this.currentShipId);
    this.scene.add(this.interceptor.root);

    // 7. Instanced Asteroid Pools (3 rugged dark basalt variants)
    this.asteroidGeos = createAsteroidGeometries();
    this.asteroidMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.asteroidAlbedo,
      bumpMap: this.textures.asteroidBump,
      bumpScale: 0.16,
      roughnessMap: this.textures.asteroidRoughness,
      roughness: 0.92,
      metalness: 0.12,
      envMapIntensity: 0.4,
    });

    for (let v = 0; v < this.asteroidGeos.length; v++) {
      const im = new THREE.InstancedMesh(this.asteroidGeos[v], this.asteroidMat, MAX_ASTEROIDS_PER_VARIANT);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      im.count = 0;
      im.castShadow = !this.isSoftwareGl && this.activeTier === 'ultra';
      im.receiveShadow = true;
      for (let i = 0; i < MAX_ASTEROIDS_PER_VARIANT; i++) {
        const tint = 0.76 + ((i * 37 + v * 13) % 25) * 0.012;
        const warm = 0.94 + ((i * 17) % 10) * 0.008;
        _color.setRGB(tint * warm, tint, tint * 0.96);
        im.setColorAt(i, _color);
      }
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.asteroidMeshes.push(im);
      this.scene.add(im);
    }

    // 8. Instanced Combat Pools (Tapered Plasma Lances, Homing Missiles, Enemy Plasma Orbs)
    const boltGeo = new THREE.CylinderGeometry(0.08, 0.21, 4.8, 6);
    boltGeo.rotateX(Math.PI / 2);
    const boltMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.playerBoltMesh = new THREE.InstancedMesh(boltGeo, boltMat, MAX_PLAYER_BOLTS);
    this.playerBoltMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.playerBoltMesh.frustumCulled = false;
    this.playerBoltMesh.count = 0;
    this.scene.add(this.playerBoltMesh);

    const missileGeo = new THREE.ConeGeometry(0.18, 1.55, 8);
    missileGeo.rotateX(-Math.PI / 2);
    const missileMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    this.missileMesh = new THREE.InstancedMesh(missileGeo, missileMat, MAX_MISSILES);
    this.missileMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.missileMesh.frustumCulled = false;
    this.missileMesh.count = 0;
    this.scene.add(this.missileMesh);

    // Directional tapered crimson plasma lances (oriented along velocity so origin is unmistakable!)
    const enemyProjGeo = new THREE.CylinderGeometry(0.085, 0.20, 4.0, 8);
    enemyProjGeo.rotateX(Math.PI / 2);
    const enemyProjMat = new THREE.MeshBasicMaterial({
      color: 0xff2244,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.enemyProjMesh = new THREE.InstancedMesh(enemyProjGeo, enemyProjMat, MAX_ENEMY_PROJS);
    this.enemyProjMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.enemyProjMesh.frustumCulled = false;
    this.enemyProjMesh.count = 0;
    this.scene.add(this.enemyProjMesh);

    // 3D Target Lock-On Diamond Reticle
    const reticleGeo = new THREE.RingGeometry(1.55, 1.82, 4);
    const reticleMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    this.lockReticleMesh = new THREE.Mesh(reticleGeo, reticleMat);
    this.lockReticleMesh.visible = false;
    this.lockReticleMesh.renderOrder = 12;
    this.scene.add(this.lockReticleMesh);

    // 3D World-Space Forward Aiming Crosshair Pipper
    this.aimPipperGroup = new THREE.Group();
    this.aimPipperRingMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.aimPipperDotMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pipRing = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.72, 24), this.aimPipperRingMat);
    pipRing.renderOrder = 11;
    const pipDot = new THREE.Mesh(new THREE.CircleGeometry(0.09, 12), this.aimPipperDotMat);
    pipDot.renderOrder = 11;
    this.aimPipperGroup.add(pipRing, pipDot);
    this.aimPipperGroup.visible = false;
    this.scene.add(this.aimPipperGroup);

    // 9. Atmospheric Speed Streaks (wide corridor span)
    const streakGeo = new THREE.BoxGeometry(0.028, 0.028, 1.0);
    this.streakMat = new THREE.MeshBasicMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.streakMesh = new THREE.InstancedMesh(streakGeo, this.streakMat, MAX_STREAKS);
    this.streakMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.streakMesh.frustumCulled = false;
    this.scene.add(this.streakMesh);

    for (let i = 0; i < MAX_STREAKS; i++) {
      this.streaks.push({
        x: (Math.random() - 0.5) * 96,
        y: (Math.random() - 0.5) * 52,
        z: -Math.random() * 240 + 20,
        speedMul: 0.75 + Math.random() * 0.8,
        baseLen: 1.5 + Math.random() * 2.6,
      });
    }

    // 10. Pooled Soft Incandescent Billboard Glow Particles (Fireballs, Plasma Sparks, Embers)
    const particleGeo = new THREE.PlaneGeometry(1.38, 1.38);
    const particleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: this.textures.particleGlow,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.particleMesh = new THREE.InstancedMesh(particleGeo, particleMat, MAX_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.count = 0;
    this.scene.add(this.particleMesh);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1, scale: 1,
        r: 1, g: 1, b: 1,
      });
    }

    // 11. Expanding EMP Shockwave Torus & 3D Combat Explosion Shockwave Ring Pool
    this.empRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.empRingMesh = new THREE.Mesh(new THREE.TorusGeometry(1, 0.16, 10, 48), this.empRingMat);
    this.empRingMesh.visible = false;
    this.scene.add(this.empRingMesh);

    this.shockwaveGeo = new THREE.TorusGeometry(1, 0.022, 8, 48);
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfb923c,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.shockwaveGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.shockwaves.push({
        mesh,
        mat,
        active: false,
        age: 0,
        duration: 0.45,
        maxRadius: 7,
      });
    }

    // 12. Boss Dreadnought Visual
    this.bossVisual = createBossDreadnoughtVisual(this.textures);
    this.scene.add(this.bossVisual.group);

    // 13. Shared Assets for Seekers, Drones, Turrets, Wide Laser Gates, Ring Gates & Pickups
    this.sharedSeekerAssets = {
      coreGeo: new THREE.OctahedronGeometry(0.75, 0),
      ringGeo: new THREE.TorusGeometry(0.92, 0.08, 6, 20),
      eyeGeo: new THREE.SphereGeometry(0.28, 10, 10),
      armorMat: new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.35,
        metalness: 0.86,
        envMapIntensity: 1.0,
      }),
      ringMat: new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xbe123c,
        emissiveIntensity: 0.55,
        roughness: 0.28,
        metalness: 0.72,
      }),
    };

    this.sharedDroneAssets = createSharedDroneAssets();
    this.sharedTurretAssets = createSharedTurretAssets();

    // Unit-length beam geometries (length 1 along X) scaled per gate orientation so emitter towers stay in camera view
    this.sharedLaserAssets = {
      pylonGeo: new THREE.CylinderGeometry(0.68, 0.92, 3.4, 8),
      collarGeo: new THREE.CylinderGeometry(0.96, 0.96, 0.48, 10),
      emitterOrbGeo: new THREE.SphereGeometry(0.62, 10, 8),
      warningRingGeo: new THREE.TorusGeometry(1.18, 0.08, 6, 20),
      beamGeo: new THREE.CylinderGeometry(0.42, 0.42, 1.0, 8),
      coreGeo: new THREE.CylinderGeometry(0.16, 0.16, 1.0, 6),
      telegraphGeo: new THREE.CylinderGeometry(0.14, 0.14, 1.0, 6),
      pylonMat: new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.42,
        metalness: 0.80,
        envMapIntensity: 0.72,
      }),
      emitterCollarMat: new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
      coreMat: new THREE.MeshBasicMaterial({
        color: 0xfff1f2,
        transparent: true,
        opacity: 0.98,
      }),
    };
    this.sharedLaserAssets.beamGeo.rotateZ(Math.PI / 2);
    this.sharedLaserAssets.coreGeo.rotateZ(Math.PI / 2);
    this.sharedLaserAssets.telegraphGeo.rotateZ(Math.PI / 2);

    this.sharedRingAssets = {
      torusGeo: new THREE.TorusGeometry(3.7, 0.36, 10, 28),
      innerTorusGeo: new THREE.TorusGeometry(3.32, 0.08, 8, 28),
      clampGeo: new THREE.BoxGeometry(0.9, 0.44, 0.94),
      apertureGeo: new THREE.CircleGeometry(3.28, 24),
      frameMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.ringAlbedo,
        roughness: 0.42,
        metalness: 0.78,
        envMapIntensity: 1.0,
      }),
      clampMat: new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.65,
        metalness: 0.55,
      }),
    };

    this.sharedPickupAssets = createSharedPickupAssets();

    // Ambient monumental transit rings in the right orbital corridor for Title Screen
    for (let i = 0; i < 3; i++) {
      const ring = createRingGateVisual(this.sharedRingAssets);
      ring.group.position.set(7.2 + i * 4.4, 0.8 + (i % 2 === 0 ? 1.2 : -1.0), -46 - i * 52);
      ring.group.scale.setScalar(1.25);
      this.scene.add(ring.group);
      this.titleRings.push(ring);
    }

    this.applyBiomePalette(this.sim.sector.biome);
    this.applyQualityTier(this.activeTier);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    this.handleResize();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();

    this.emitHud();
    this.updateTitleTour(0.016);
    this.updateAtmosphereAndEffects(0.016, 48);
    this.renderCurrentFrame();

    this.lastFrameMs = performance.now();
    this.fpsSampleStart = this.lastFrameMs;
    this.installTestHooks();
    this.scheduleNextFrame();
  }

  private installTestHooks(): void {
    if (typeof window === 'undefined') return;
    (window as unknown as Record<string, unknown>).__stratosTest = {
      setHangarPreview: (shieldOn: boolean, boostOn: boolean) => this.setHangarPreview(shieldOn, boostOn),
      setHangarAngle: (yaw: number, pitch: number) => {
        this.hangarYawOffset = yaw;
        this.hangarPitchOffset = pitch;
      },
      triggerShowcaseCombat: () => {
        if (this.gameState !== GameState.PLAYING) return;
        this.sim.player.shieldTimer = 10;
        this.sim.player.overdriveTimer = 6;
        this.shieldImpactPulse = 0.85;
        this.shieldImpactAge = 0.25;
        this.muzzleFlashTimer = 0.12;
        this.spawnBurst(this.sim.player.x + 5.5, this.sim.player.y + 1.2, -28, '#fb923c', 26, 18);
        this.spawnBurst(this.sim.player.x + 5.5, this.sim.player.y + 1.2, -28, '#fef08a', 14, 11);
        this.spawnShockwave(this.sim.player.x + 5.5, this.sim.player.y + 1.2, -28, '#fb923c', 7.5, 0.55);
      },
      spawnBossEncounter: () => {
        this.startSector(5);
        this.sim.distance = this.sim.sector.targetDistance * 0.99;
        this.sim.step(0.05, this.inputScratch);
        this.sim.boss.z = -56;
        this.sim.player.shieldTimer = 12;
        this.syncGameplayVisuals(0.016);
        this.emitHud();
      },
      triggerLaserAndDroneShowcase: () => {
        if (this.gameState !== GameState.PLAYING) return;
        this.sim.hazards.push(
          {
            id: 999901,
            kind: 'laser_gate',
            x: 0,
            y: 1.6,
            z: -50,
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
            orientation: 'horizontal',
            telegraph: 0.58,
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
          {
            id: 999902,
            kind: 'fighter_drone',
            x: -8.2,
            y: 3.4,
            z: -58,
            vx: 0,
            vy: 0,
            vz: 0,
            radius: 1.45,
            hp: 60,
            maxHp: 60,
            rotX: 0,
            rotY: 0,
            rotZ: 0.14,
            spinX: 0,
            spinY: 0,
            spinZ: 0,
            variant: 0,
            orientation: 'horizontal',
            telegraph: 0,
            telegraphSoundPlayed: false,
            fireCooldown: 1,
            chargeProgress: 0.55,
            aimX: this.sim.player.x,
            aimY: this.sim.player.y,
            strafePhase: 0,
            hitFlash: 0,
            nearMissAwarded: false,
            ringCleared: false,
            destroyed: false,
            koTimer: 0,
          },
          {
            id: 999904,
            kind: 'fighter_drone',
            x: 9.2,
            y: 3.2,
            z: -48,
            vx: 0,
            vy: 0,
            vz: 0,
            radius: 1.45,
            hp: 60,
            maxHp: 60,
            rotX: 0,
            rotY: 0,
            rotZ: -0.14,
            spinX: 0,
            spinY: 0,
            spinZ: 0,
            variant: 0,
            orientation: 'horizontal',
            telegraph: 0,
            telegraphSoundPlayed: false,
            fireCooldown: 2.2,
            chargeProgress: 0,
            aimX: 0,
            aimY: 0,
            strafePhase: 0,
            hitFlash: 0,
            nearMissAwarded: false,
            ringCleared: false,
            destroyed: false,
            koTimer: 0,
          }
        );
        this.sim.enemyProjectiles.push({
          id: 999903,
          x: 6.4,
          y: 2.0,
          z: -34,
          vx: -14,
          vy: -4,
          vz: 54,
          radius: 0.6,
          damage: 15,
          life: 2,
        });
        this.syncGameplayVisuals(0.016);
        this.emitHud();
      },
    };
  }

  private resolveInitialTier(setting: GraphicsQuality): ResolvedQualityTier {
    if (setting !== 'auto') return setting;
    if (this.isSoftwareGl) return 'ultra';
    const isNarrowMobile = window.innerWidth < 768;
    const cores = navigator.hardwareConcurrency ?? 4;
    if (isNarrowMobile && cores <= 4) return 'performance';
    if (isNarrowMobile) return 'balanced';
    return 'ultra';
  }

  private applyQualityTier(tier: ResolvedQualityTier): void {
    this.activeTier = tier;
    const nativeDpr = window.devicePixelRatio || 1;
    let targetDpr = 1;
    if (this.isSoftwareGl) {
      targetDpr = tier === 'performance' ? 0.72 : 1;
    } else if (tier === 'performance') {
      targetDpr = Math.min(nativeDpr, 0.85);
    } else if (tier === 'balanced') {
      targetDpr = Math.min(nativeDpr, 1.25);
    } else {
      targetDpr = Math.min(nativeDpr, 1.65);
    }
    this.renderer.setPixelRatio(targetDpr);
    if (this.composer) {
      this.composer.setPixelRatio(targetDpr);
    }

    this.universe.applyQuality(tier, targetDpr);

    const showHighLayers = tier !== 'performance';
    const showUltraLayers = tier === 'ultra';
    const showContrails = showHighLayers && this.gameState === GameState.PLAYING;
    this.interceptor.contrailLeft.visible = showContrails;
    this.interceptor.contrailRight.visible = showContrails;
    this.interceptor.contrailMat.opacity = showUltraLayers ? 0.14 : 0.09;
    this.interceptor.hullMainMaterial.envMapIntensity =
      tier === 'performance' ? 0.28 : tier === 'balanced' ? 0.36 : 0.42;

    this.renderer.toneMappingExposure = tier === 'performance' ? 0.96 : tier === 'balanced' ? 1.0 : 1.04;
    this.rimLight.intensity = tier === 'performance' ? 0.56 : tier === 'balanced' ? 0.78 : 0.92;

    const enableShadows = !this.isSoftwareGl && tier === 'ultra' && this.gameState === GameState.PLAYING;
    this.renderer.shadowMap.enabled = enableShadows;
    this.sunLight.castShadow = enableShadows;
    this.asteroidMeshes.forEach((m) => {
      m.castShadow = enableShadows;
    });

    if (this.bloomPass) {
      this.bloomPass.enabled = this.allowBloom && tier !== 'performance';
      this.bloomPass.strength = tier === 'ultra' ? 0.24 : 0.14;
      this.bloomPass.radius = tier === 'ultra' ? 0.30 : 0.20;
      this.bloomPass.threshold = tier === 'ultra' ? 0.98 : 1.06;
    }

    const streakBudget = tier === 'performance' ? 65 : tier === 'balanced' ? 150 : 220;
    this.streakMesh.count = streakBudget;
  }

  public setLoadout(loadout: PlayerLoadout): void {
    this.currentLoadout = {
      shipId: loadout.shipId,
      upgrades: { ...loadout.upgrades },
    };
    if (loadout.shipId !== this.currentShipId) {
      this.swapInterceptorModel(loadout.shipId);
    }
  }

  private swapInterceptorModel(shipId: ShipId): void {
    const prevPos = this.interceptor.root.position.clone();
    const prevRot = this.interceptor.root.rotation.clone();
    this.scene.remove(this.interceptor.root);
    this.interceptor.dispose();

    this.currentShipId = shipId;
    this.interceptor = buildInterceptorModel(this.textures, shipId);
    this.interceptor.root.position.copy(prevPos);
    this.interceptor.root.rotation.copy(prevRot);
    this.scene.add(this.interceptor.root);
    this.applyQualityTier(this.activeTier);
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.qualitySetting = quality;
    this.lowFpsWindows = 0;
    this.highFpsWindows = 0;
    this.applyQualityTier(this.resolveInitialTier(quality));
    this.emitHud();
  }

  public getActiveTier(): ResolvedQualityTier {
    return this.activeTier;
  }

  public setHighScore(score: number): void {
    this.highScore = Math.max(this.highScore, score);
  }

  public toggleCameraMode(): void {
    this.cameraMode = this.cameraMode === 'chase' ? 'action' : 'chase';
    this.pushCallout(this.cameraMode === 'chase' ? 'WIDE CHASE CAM' : 'ACTION CLOSE CAM', 'cyan');
    this.emitHud();
  }

  public setHangarPreview(shieldOn: boolean, boostOn: boolean): void {
    this.hangarPreviewShield = shieldOn;
    this.hangarPreviewBoost = boostOn;
    if (shieldOn) {
      this.shieldImpactPulse = 0.95;
      this.shieldImpactAge = 0.0;
      this.interceptor.shieldMaterial.uniforms.uImpactPos.value.set(0.3, 0.2, -1.6);
    }
  }

  public setGameState(state: GameState): void {
    const prev = this.gameState;
    this.gameState = state;

    if (state === GameState.PLAYING) {
      this.keysHeld.clear();
      this.mouseFireHeld = false;
      this.touchFireHeld = false;
      this.touchActive = false;
      this.touchMoveX = 0;
      this.touchMoveY = 0;
      this.touchFocusHeld = false;
      this.titleRings.forEach((r) => { r.group.visible = false; });
      const showContrails = this.activeTier !== 'performance';
      this.interceptor.contrailLeft.visible = showContrails;
      this.interceptor.contrailRight.visible = showContrails;
      const enableShadows = !this.isSoftwareGl && this.activeTier === 'ultra';
      this.renderer.shadowMap.enabled = enableShadows;
      this.sunLight.castShadow = enableShadows;
      if (prev === GameState.TITLE || prev === GameState.MAP || prev === GameState.HANGAR) {
        this.camera.position.set(this.sim.player.x * 0.45, this.sim.player.y * 0.42 + 3.1, 13.8);
      }
      this.emitHud();
    } else if (state === GameState.TITLE || state === GameState.HANGAR) {
      this.keysHeld.clear();
      this.mouseFireHeld = false;
      this.touchFireHeld = false;
      this.touchActive = false;
      this.touchFocusHeld = false;
      this.hangarDragActive = false;
      this.hangarDragPointerId = null;
      this.interceptor.contrailLeft.visible = false;
      this.interceptor.contrailRight.visible = false;
      if (state === GameState.TITLE) {
        this.hangarPreviewShield = false;
        this.hangarPreviewBoost = false;
        this.hangarYawOffset = 0;
        this.hangarPitchOffset = 0;
      }
      this.clearAllHazardVisuals();
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.titleRings.forEach((r) => { r.group.visible = state === GameState.TITLE; });
      this.applyBiomePalette(getSectorConfig(1).biome);
      stratosAudio.updateEngineHum(false, 0, false, 0);
    } else {
      this.keysHeld.clear();
      this.mouseFireHeld = false;
      this.touchFireHeld = false;
      this.touchFocusHeld = false;
      this.hangarDragActive = false;
      this.hangarDragPointerId = null;
      stratosAudio.updateEngineHum(false, 0, false, 0);
    }
  }

  public startSector(sectorNumber: number, carryHp?: number, carryScore?: number): void {
    this.clearAllHazardVisuals();
    this.resetRunVisuals();
    this.sim.resetForSector(sectorNumber, carryHp, carryScore, undefined, this.currentLoadout);
    this.applyBiomePalette(this.sim.sector.biome);
    this.setGameState(GameState.PLAYING);
    this.emitHud();
  }

  public startEndless(): void {
    this.clearAllHazardVisuals();
    this.resetRunVisuals();
    this.sim.resetForEndless(undefined, this.currentLoadout);
    this.applyBiomePalette(this.sim.sector.biome);
    this.setGameState(GameState.PLAYING);
    this.emitHud();
  }

  private resetRunVisuals(): void {
    this.defeatDelayTimer = -1;
    this.pendingDefeatStats = null;
    this.calloutText = '';
    this.calloutTimer = 0;
    this.empWaveProgress = 2;
    this.empRingMesh.visible = false;
    this.shieldImpactPulse = 0;
    this.shieldImpactAge = 10.0;
    this.muzzleFlashTimer = 0;
  }

  public triggerBarrelRoll(dir = 0): void {
    if (this.gameState !== GameState.PLAYING) return;
    this.barrelRollQueued = true;
    this.barrelRollDirQueued = dir;
  }

  public triggerEmp(): void {
    if (this.gameState !== GameState.PLAYING) return;
    this.empQueued = true;
  }

  public triggerMissile(): void {
    if (this.gameState !== GameState.PLAYING) return;
    this.missileQueued = true;
  }

  public setTouchFire(active: boolean): void {
    this.touchFireHeld = active;
  }

  public setTouchFocus(active: boolean): void {
    this.touchFocusHeld = active;
  }

  private applyBiomePalette(biome: BiomePalette): void {
    this.lastBiomeId = biome.id;
    this.fog.color.set(biome.fogColor);
    this.fog.density = biome.fogDensity;
    this.sunLight.color.set(biome.sunColor);
    this.sunLight.intensity = biome.sunIntensity;
    this.hemiLight.color.set(biome.hemiSky);
    this.hemiLight.groundColor.set(biome.hemiGround);
    this.rimLight.color.set(biome.rimColor);
    this.empRingMat.color.set(biome.accentHex);

    this.universe.applyBiome(biome);
  }

  private clearAllHazardVisuals(): void {
    for (const im of this.asteroidMeshes) im.count = 0;
    this.prevAstCounts[0] = 0;
    this.prevAstCounts[1] = 0;
    this.prevAstCounts[2] = 0;
    this.playerBoltMesh.count = 0;
    this.missileMesh.count = 0;
    this.enemyProjMesh.count = 0;
    this.lockReticleMesh.visible = false;
    this.aimPipperGroup.visible = false;
    this.bossVisual.group.visible = false;
    for (const sw of this.shockwaves) {
      sw.active = false;
      sw.mesh.visible = false;
    }

    for (const v of this.seekerPool.values()) {
      v.group.visible = false;
      this.freeSeekers.push(v);
    }
    this.seekerPool.clear();

    for (const v of this.dronePool.values()) {
      v.group.visible = false;
      this.freeDrones.push(v);
    }
    this.dronePool.clear();

    for (const v of this.turretPool.values()) {
      v.group.visible = false;
      this.freeTurrets.push(v);
    }
    this.turretPool.clear();

    for (const v of this.laserPool.values()) {
      v.group.visible = false;
      this.freeLasers.push(v);
    }
    this.laserPool.clear();

    for (const v of this.ringPool.values()) {
      v.group.visible = false;
      this.freeRings.push(v);
    }
    this.ringPool.clear();

    for (const entry of this.pickupPool.values()) {
      entry.mesh.visible = false;
      this.freePickups[entry.kind].push(entry.mesh);
    }
    this.pickupPool.clear();

    for (const pt of this.particles) pt.active = false;
    this.particleMesh.count = 0;
    this.prevAliveParticles = 0;
  }

  private spawnBurst(x: number, y: number, z: number, hexColor: string, count: number, speed = 15): void {
    _color.set(hexColor);
    for (let i = 0; i < count; i++) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      slot.active = true;
      slot.x = x;
      slot.y = y;
      slot.z = z;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const spd = speed * (0.45 + Math.random() * 0.9);
      slot.vx = Math.sin(phi) * Math.cos(theta) * spd;
      slot.vy = Math.cos(phi) * spd;
      slot.vz = Math.sin(phi) * Math.sin(theta) * spd;
      slot.maxLife = 0.28 + Math.random() * 0.34;
      slot.life = slot.maxLife;
      slot.scale = 0.65 + Math.random() * 1.15;
      slot.r = _color.r;
      slot.g = _color.g;
      slot.b = _color.b;
    }
  }

  private spawnShockwave(
    x: number,
    y: number,
    z: number,
    hexColor: string,
    maxRadius = 7.0,
    duration = 0.42
  ): void {
    const sw = this.shockwaves[this.shockwaveCursor];
    this.shockwaveCursor = (this.shockwaveCursor + 1) % MAX_SHOCKWAVES;
    sw.active = true;
    sw.age = 0;
    sw.duration = duration;
    sw.maxRadius = maxRadius;
    sw.mat.color.set(hexColor);
    sw.mat.opacity = 0.56;
    sw.mesh.position.set(x, y, z);
    sw.mesh.scale.setScalar(0.5);
    sw.mesh.visible = true;
  }

  private pushCallout(text: string, tone: HudSnapshot['calloutTone']): void {
    this.calloutText = text;
    this.calloutTone = tone;
    this.calloutId++;
    this.calloutTimer = 1.65;
  }

  private handleSimEvents(events: SimEvent[]): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'plasma_fire':
          stratosAudio.playPlasmaFire();
          this.muzzleFlashTimer = 0.055;
          break;
        case 'weapon_overheat':
          stratosAudio.playOverheat();
          if (ev.label) this.pushCallout(ev.label, 'rose');
          break;
        case 'missile_launch':
          stratosAudio.playMissileLaunch();
          this.spawnBurst(ev.x, ev.y, ev.z, '#fbbf24', 10, 12);
          break;
        case 'enemy_destroyed':
          stratosAudio.playEnemyDestroyed();
          this.spawnBurst(ev.x, ev.y, ev.z, '#fb923c', 22, 20);
          this.spawnBurst(ev.x, ev.y, ev.z, '#fef08a', 10, 12);
          this.spawnShockwave(ev.x, ev.y, ev.z, '#fb923c', 6.8, 0.42);
          if (ev.label) this.pushCallout(ev.label, 'amber');
          break;
        case 'near_miss':
          stratosAudio.playNearMiss(this.sim.combo);
          this.spawnBurst(ev.x, ev.y, 0, '#38bdf8', 12, 14);
          if (ev.label) this.pushCallout(ev.label, 'cyan');
          break;
        case 'ring_boost':
          stratosAudio.playRingBoost();
          this.spawnBurst(ev.x, ev.y, 0, '#22d3ee', 22, 20);
          if (ev.label) this.pushCallout(ev.label, 'emerald');
          break;
        case 'barrel_roll':
          stratosAudio.playBarrelRoll();
          this.spawnBurst(ev.x, ev.y, 0.5, '#7dd3fc', 12, 10);
          break;
        case 'laser_telegraph':
          stratosAudio.playLaserTelegraph();
          if (ev.label) this.pushCallout(ev.label, 'amber');
          break;
        case 'enemy_charge':
          this.spawnBurst(ev.x, ev.y, ev.z + 1.5, '#ff4d6d', 6, 8);
          break;
        case 'enemy_fire':
          this.spawnBurst(ev.x, ev.y, ev.z, '#ff1e56', 12, 14);
          this.spawnBurst(ev.x, ev.y, ev.z, '#fde047', 5, 9);
          break;
        case 'emp_blast':
          stratosAudio.playEmpBlast();
          this.empWaveProgress = 0;
          this.empRingMesh.position.set(this.sim.player.x, this.sim.player.y, -1);
          this.empRingMesh.visible = true;
          this.spawnBurst(ev.x, ev.y, -4, '#38bdf8', 36, 30);
          if (ev.label) this.pushCallout(ev.label, 'amber');
          break;
        case 'shield_deflect':
          stratosAudio.playShieldDeflect();
          this.shieldImpactPulse = 1.0;
          this.shieldImpactAge = 0.0;
          this.interceptor.shieldMaterial.uniforms.uImpactPos.value.set(
            this.sim.lastImpactLocalX,
            this.sim.lastImpactLocalY,
            this.sim.lastImpactLocalZ
          );
          this.spawnBurst(ev.x, ev.y, 0, '#38bdf8', 24, 19);
          if (ev.label) this.pushCallout(ev.label, 'cyan');
          break;
        case 'hull_hit':
          stratosAudio.playHit();
          this.spawnBurst(ev.x, ev.y, 0, '#fb7185', 28, 22);
          this.spawnShockwave(ev.x, ev.y, 0, '#fb7185', 5.5, 0.36);
          if (ev.label) this.pushCallout(ev.label, 'rose');
          break;
        case 'pickup_health':
          stratosAudio.playPickup();
          this.spawnBurst(ev.x, ev.y, 0, '#34d399', 16, 13);
          if (ev.label) this.pushCallout(ev.label, 'emerald');
          break;
        case 'pickup_shield':
          stratosAudio.playPickup();
          this.spawnBurst(ev.x, ev.y, 0, '#38bdf8', 18, 15);
          if (ev.label) this.pushCallout(ev.label, 'cyan');
          break;
        case 'pickup_energy':
          stratosAudio.playPickup();
          this.spawnBurst(ev.x, ev.y, 0, '#f59e0b', 16, 14);
          if (ev.label) this.pushCallout(ev.label, 'amber');
          break;
        case 'pickup_overdrive':
          stratosAudio.playRingBoost();
          this.spawnBurst(ev.x, ev.y, 0, '#c084fc', 22, 16);
          if (ev.label) this.pushCallout(ev.label, 'cyan');
          break;
        case 'pickup_credits':
          stratosAudio.playPickup();
          this.spawnBurst(ev.x, ev.y, 0, '#facc15', 18, 14);
          if (ev.label) this.pushCallout(ev.label, 'amber');
          break;
        case 'boss_spawn':
          stratosAudio.playLaserTelegraph();
          if (ev.label) this.pushCallout(ev.label, 'rose');
          break;
        case 'boss_node_destroyed':
          stratosAudio.playEmpBlast();
          this.spawnBurst(ev.x, ev.y, ev.z, '#38bdf8', 36, 28);
          this.spawnShockwave(ev.x, ev.y, ev.z, '#38bdf8', 12.0, 0.62);
          if (ev.label) this.pushCallout(ev.label, 'amber');
          break;
        case 'boss_beam_telegraph':
          stratosAudio.playLaserTelegraph();
          if (ev.label) this.pushCallout(ev.label, 'rose');
          break;
        case 'boss_defeated':
          stratosAudio.playBossDefeated();
          this.spawnBurst(ev.x, ev.y, ev.z, '#fb923c', 64, 38);
          this.spawnBurst(ev.x - 5, ev.y + 1, ev.z, '#38bdf8', 32, 28);
          this.spawnShockwave(ev.x, ev.y, ev.z, '#f59e0b', 22.0, 0.88);
          if (ev.label) this.pushCallout(ev.label, 'emerald');
          break;
        case 'warp_engaged':
          stratosAudio.playWarp();
          if (ev.label) this.pushCallout(ev.label, 'cyan');
          break;
        case 'sector_complete':
          stratosAudio.playSectorComplete();
          this.callbacks.onSectorComplete(this.sim.getStatsSnapshot(this.highScore));
          break;
        case 'defeat':
          stratosAudio.playDefeat();
          this.spawnBurst(ev.x, ev.y, 0, '#f43f5e', 48, 28);
          this.pendingDefeatStats = this.sim.getStatsSnapshot(this.highScore);
          this.defeatDelayTimer = 0.65;
          break;
      }
    }
  }

  private sampleInput(): FlightInput {
    let moveX = 0;
    let moveY = 0;

    if (this.keysHeld.has('ArrowLeft') || this.keysHeld.has('KeyA')) moveX -= 1;
    if (this.keysHeld.has('ArrowRight') || this.keysHeld.has('KeyD')) moveX += 1;
    if (this.keysHeld.has('ArrowUp') || this.keysHeld.has('KeyW')) moveY += 1;
    if (this.keysHeld.has('ArrowDown') || this.keysHeld.has('KeyS')) moveY -= 1;

    if (this.touchActive && moveX === 0 && moveY === 0) {
      moveX = this.touchMoveX;
      moveY = this.touchMoveY;
    }

    const focusHeld =
      this.keysHeld.has('ShiftLeft') ||
      this.keysHeld.has('ShiftRight') ||
      this.touchFocusHeld;

    const fireHeld =
      this.keysHeld.has('KeyF') ||
      this.keysHeld.has('KeyJ') ||
      this.mouseFireHeld ||
      this.touchFireHeld;

    const input = this.inputScratch;
    input.moveX = moveX;
    input.moveY = moveY;
    input.focusHeld = focusHeld;
    input.barrelRollPressed = this.barrelRollQueued;
    input.barrelRollDir = this.barrelRollDirQueued;
    input.empPressed = this.empQueued;
    input.fireHeld = fireHeld;
    input.missilePressed = this.missileQueued;

    this.barrelRollQueued = false;
    this.barrelRollDirQueued = 0;
    this.empQueued = false;
    this.missileQueued = false;
    return input;
  }

  private updateTitleTour(dt: number): void {
    this.titleTime += dt;
    const t = this.titleTime;

    const isNarrow = this.viewportWidth < 768;
    const shipBaseX = isNarrow ? 0 : 2.3;
    const shipBaseY = isNarrow ? 0.55 : -0.1;

    this.interceptor.root.position.set(
      shipBaseX + Math.sin(t * 0.72) * 0.6,
      shipBaseY + Math.cos(t * 1.05) * 0.32,
      -0.8
    );
    this.interceptor.root.rotation.set(
      0.06 + Math.sin(t * 0.9) * 0.05,
      -0.38 + Math.sin(t * 0.48) * 0.12,
      -0.16 + Math.cos(t * 0.72) * 0.09
    );

    // Gentle idle control-surface trim & afterburner hum
    this.interceptor.elevonLeft.rotation.x = Math.sin(t * 0.9) * 0.08;
    this.interceptor.elevonRight.rotation.x = -Math.sin(t * 0.9) * 0.08;
    this.interceptor.rudderLeft.rotation.y = 0;
    this.interceptor.rudderRight.rotation.y = 0;
    for (let i = 0; i < this.interceptor.muzzleFlashes.length; i++) {
      this.interceptor.muzzleFlashes[i].visible = false;
    }
    this.interceptor.muzzleLight.intensity = 0;

    this.interceptor.shieldGroup.visible = false;
    this.lockReticleMesh.visible = false;
    this.aimPipperGroup.visible = false;
    const flamePulse = 0.88 + Math.sin(t * 22) * 0.14;
    for (const ab of this.interceptor.afterburners) {
      ab.scale.set(1, 1, flamePulse);
    }
    this.interceptor.afterburnerMaterial.uniforms.uTime.value = t;
    this.interceptor.afterburnerMaterial.uniforms.uBoost.value = 0.25 + Math.sin(t * 1.4) * 0.12;
    this.interceptor.engineLight.intensity = 1.1;

    // Drift scenic monumental orbital rings in the right orbital corridor
    for (let i = 0; i < this.titleRings.length; i++) {
      const ring = this.titleRings[i];
      ring.group.position.z += dt * 16;
      ring.group.rotation.z += dt * (i % 2 === 0 ? 0.35 : -0.28);
      if (ring.group.position.z > 14) {
        ring.group.position.z = -155;
      }
    }

    const camBaseX = isNarrow ? -1.4 : -2.6;
    const camBaseY = isNarrow ? 2.1 : 1.7;
    const camBaseZ = isNarrow ? 9.4 : 7.8;
    const targetCamX = camBaseX + this.pointerNormX * 1.1 + Math.sin(t * 0.35) * 0.45;
    const targetCamY = camBaseY + this.pointerNormY * 0.6 + Math.cos(t * 0.45) * 0.22;
    const damp = 1 - Math.exp(-3.5 * dt);
    this.camera.position.x += (targetCamX - this.camera.position.x) * damp;
    this.camera.position.y += (targetCamY - this.camera.position.y) * damp;
    this.camera.position.z += (camBaseZ - this.camera.position.z) * damp;

    _lookTarget.set(isNarrow ? 0.2 : 1.9, isNarrow ? 0.4 : 0.1, -18);
    this.camera.lookAt(_lookTarget);
    if (Math.abs(this.camera.fov - 62) > 0.1) {
      this.camera.fov += (62 - this.camera.fov) * damp;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateHangarShowcase(dt: number): void {
    if (!this.hangarDragActive) {
      this.titleTime += dt;
    }
    const t = this.titleTime;
    const isNarrow = this.viewportWidth < 768;

    const shipX = isNarrow ? 0 : 2.6;
    const shipY = isNarrow ? 1.15 : 0.12;
    this.interceptor.root.position.set(shipX, shipY + Math.sin(t * 1.4) * 0.12, 0);
    // Smooth showcase turntable + interactive drag-to-orbit inspection!
    this.interceptor.root.rotation.set(
      0.16 + this.hangarPitchOffset,
      t * 0.42 + 0.62 + this.hangarYawOffset,
      Math.sin(t * 0.7) * 0.04
    );

    for (let i = 0; i < this.interceptor.muzzleFlashes.length; i++) {
      this.interceptor.muzzleFlashes[i].visible = false;
    }
    this.interceptor.muzzleLight.intensity = 0;
    this.lockReticleMesh.visible = false;
    this.aimPipperGroup.visible = false;

    // Interactive Conformal Aegis Shield Preview
    if (this.hangarPreviewShield) {
      this.interceptor.shieldGroup.visible = true;
      this.shieldImpactPulse = Math.max(0, this.shieldImpactPulse - dt * 1.8);
      this.shieldImpactAge = Math.min(10.0, this.shieldImpactAge + dt * 1.25);
      // Periodic gentle ripple every 3.4s so the player sees the conformal hex shield react
      if (this.shieldImpactAge > 3.4) {
        this.shieldImpactAge = 0.0;
        this.shieldImpactPulse = 0.72;
      }
      const uniforms = this.interceptor.shieldMaterial.uniforms;
      uniforms.uTime.value = t;
      uniforms.uExpiring.value = 0.0;
      uniforms.uImpact.value = this.shieldImpactPulse;
      uniforms.uImpactAge.value = this.shieldImpactAge;
      uniforms.uOpacity.value = 1.0;

      this.interceptor.shieldRingMesh.rotation.z = t * 1.1;
      this.interceptor.shieldRingMat.opacity = 0.42 + this.shieldImpactPulse * 0.34;
      this.interceptor.shieldRingMat.color.copy(_cyanBoltColor);
    } else {
      this.interceptor.shieldGroup.visible = false;
    }

    // Interactive Mach-Diamond Afterburner Preview
    const boostOn = this.hangarPreviewBoost;
    const flamePulse = boostOn
      ? 1.52 + Math.sin(t * 36) * 0.18
      : 0.72 + Math.sin(t * 18) * 0.09;
    const xyScale = boostOn ? 1.12 : 0.88;
    for (const ab of this.interceptor.afterburners) {
      ab.scale.set(xyScale, xyScale, flamePulse);
    }
    this.interceptor.afterburnerMaterial.uniforms.uTime.value = t;
    this.interceptor.afterburnerMaterial.uniforms.uBoost.value = boostOn ? 1.0 : 0.28;
    this.interceptor.engineLight.intensity = boostOn ? 2.2 : 0.9;

    // Offset look target left of ship on desktop so fighter sits centered in the open right 70% Hangar bay!
    const camX = isNarrow ? 0 : 0.75;
    const camY = isNarrow ? 2.3 : 1.65;
    const camZ = isNarrow ? 9.4 : 8.2;
    const damp = 1 - Math.exp(-4.5 * dt);
    this.camera.position.x += (camX - this.camera.position.x) * damp;
    this.camera.position.y += (camY - this.camera.position.y) * damp;
    this.camera.position.z += (camZ - this.camera.position.z) * damp;

    _lookTarget.set(isNarrow ? 0 : shipX - 1.45, shipY, 0);
    this.camera.lookAt(_lookTarget);
    if (Math.abs(this.camera.fov - 48) > 0.1) {
      this.camera.fov += (48 - this.camera.fov) * damp;
      this.camera.updateProjectionMatrix();
    }
  }

  private syncGameplayVisuals(dt: number): void {
    const p = this.sim.player;
    const t = this.sim.elapsedSeconds;

    // Hot-update biome palette during Endless Mode wave transitions
    if (this.sim.sector.biome.id !== this.lastBiomeId) {
      this.applyBiomePalette(this.sim.sector.biome);
    }

    // 1. Player Fighter Transform, Animated Control Surfaces & Muzzle Flashes
    this.interceptor.root.position.set(p.x, p.y, 0);
    let rollSpin = 0;
    if (p.barrelRollTimer > 0) {
      const progress = 1 - p.barrelRollTimer / BARREL_ROLL_DURATION;
      rollSpin = -p.barrelRollDir * progress * Math.PI * 2;
    }
    this.interceptor.root.rotation.set(p.pitch, -p.vx * 0.0085, p.bank + rollSpin);

    // Deflect ailerons/elevons & rudders realistically with bank & pitch!
    const bankDeflect = THREE.MathUtils.clamp(p.bank * 0.55, -0.45, 0.45);
    const pitchDeflect = THREE.MathUtils.clamp(p.pitch * 0.75, -0.35, 0.35);
    this.interceptor.elevonLeft.rotation.x = pitchDeflect - bankDeflect;
    this.interceptor.elevonRight.rotation.x = pitchDeflect + bankDeflect;
    const yawDeflect = THREE.MathUtils.clamp(p.vx * 0.015, -0.32, 0.32);
    this.interceptor.rudderLeft.rotation.y = yawDeflect;
    this.interceptor.rudderRight.rotation.y = yawDeflect;

    // Muzzle flash pulse + dynamic railgun illumination
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
      const s = 0.75 + Math.random() * 0.55;
      for (const m of this.interceptor.muzzleFlashes) {
        m.visible = true;
        m.scale.set(s, s, 0.85 + Math.random() * 0.75);
      }
      this.interceptor.muzzleLight.color.copy(p.overdriveTimer > 0 ? _overdriveBoltColor : _cyanBoltColor);
      this.interceptor.muzzleLight.intensity = 4.2;
    } else {
      for (let i = 0; i < this.interceptor.muzzleFlashes.length; i++) {
        this.interceptor.muzzleFlashes[i].visible = false;
      }
      this.interceptor.muzzleLight.intensity = 0;
    }

    // Hull hit flash emissive feedback
    const isHitFlashing = p.hitFlashTimer > 0;
    if (isHitFlashing !== this.prevHitFlash) {
      this.prevHitFlash = isHitFlashing;
      for (const mat of this.interceptor.hullMaterials) {
        mat.emissive.copy(isHitFlashing ? _hitFlashEmissive : _zeroColor);
        mat.emissiveIntensity = isHitFlashing ? 1.0 : 0.0;
      }
    }

    // Dynamic Volumetric Mach-Diamond Afterburner Shader & Contrail Scaling
    const speedFactor = p.isWarping ? 2.25 : p.speedBoostTimer > 0 ? 1.58 : p.isFocusing ? 0.65 : 1.0;
    const flicker = 0.88 + Math.sin(t * 44) * 0.16;
    const flameZ = speedFactor * flicker;
    for (const ab of this.interceptor.afterburners) {
      ab.scale.set(1, 1, flameZ);
    }
    this.interceptor.afterburnerMaterial.uniforms.uTime.value = t;
    this.interceptor.afterburnerMaterial.uniforms.uBoost.value = p.isWarping
      ? 1.0
      : p.speedBoostTimer > 0
        ? 0.88
        : p.isFocusing
          ? 0.12
          : 0.42;
    this.interceptor.engineLight.intensity = 1.05 * speedFactor;

    const trailLen = p.isWarping ? 2.1 : p.speedBoostTimer > 0 ? 1.55 : 0.85 + Math.abs(p.bank) * 0.65;
    this.interceptor.contrailLeft.scale.set(1, 1, trailLen);
    this.interceptor.contrailRight.scale.set(1, 1, trailLen);

    // Next-Gen Multi-Layer Reactive Aegis Shield
    if (p.shieldTimer > 0) {
      this.interceptor.shieldGroup.visible = true;
      this.shieldImpactPulse = Math.max(0, this.shieldImpactPulse - dt * 3.4);
      this.shieldImpactAge = Math.min(10.0, this.shieldImpactAge + dt * 1.45);
      const expiring = p.shieldTimer < 2.6 ? 1.0 - p.shieldTimer / 2.6 : 0.0;
      const uniforms = this.interceptor.shieldMaterial.uniforms;
      uniforms.uTime.value = t;
      uniforms.uExpiring.value = expiring;
      uniforms.uImpact.value = this.shieldImpactPulse;
      uniforms.uImpactAge.value = this.shieldImpactAge;
      uniforms.uOpacity.value = Math.min(1, p.shieldTimer * 1.6);

      this.interceptor.shieldRingMesh.rotation.z = t * 1.25;
      this.interceptor.shieldRingMat.opacity = (0.34 + this.shieldImpactPulse * 0.38) * Math.min(1, p.shieldTimer);
      this.interceptor.shieldRingMat.color.copy(expiring > 0.35 ? _amberColor : _cyanBoltColor);
    } else {
      this.interceptor.shieldGroup.visible = false;
      this.shieldImpactPulse = 0;
    }

    // 2. Wide-Corridor Dynamic Chase / Action Camera (with responsive portrait mobile tracking!)
    const isAction = this.cameraMode === 'action';
    const aspect = this.viewportWidth / Math.max(1, this.viewportHeight);
    const isPortrait = aspect < 0.92;
    const baseCamZ = (isAction ? 9.6 : 14.2) + (isPortrait ? 3.2 : 0);
    const camTrackX = isPortrait ? 0.88 : isAction ? 0.64 : 0.56;
    const camTrackY = isAction ? 0.52 : 0.44;
    const camElev = isAction ? 2.25 : 3.2;

    const traumaSq = this.sim.cameraTrauma * this.sim.cameraTrauma;
    const shakeX = (Math.sin(t * 73.1) + Math.cos(t * 119.7)) * 0.42 * traumaSq;
    const shakeY = (Math.cos(t * 89.3) + Math.sin(t * 137.1)) * 0.32 * traumaSq;

    _camTarget.set(
      p.x * camTrackX + shakeX,
      p.y * camTrackY + camElev + shakeY,
      baseCamZ + (p.speedBoostTimer > 0 ? 1.2 : 0) + (p.isWarping ? 2.4 : 0)
    );
    const camDamp = 1 - Math.exp(-9.0 * dt);
    this.camera.position.lerp(_camTarget, camDamp);

    _lookTarget.set(p.x * (isPortrait ? 0.92 : 0.72), p.y * 0.6 + 0.3, -44);
    this.camera.lookAt(_lookTarget);
    this.camera.rotation.z += p.bank * 0.075;

    const baseFov = (isAction ? 64 : 68) + (isPortrait ? 6 : 0);
    const targetFov = p.isWarping ? 86 : p.speedBoostTimer > 0 ? baseFov + 8 : p.isFocusing ? baseFov - 6 : baseFov;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-7 * dt));
      this.camera.updateProjectionMatrix();
    }

    // 3. Instanced Player Plasma Bolts
    const bolts = this.sim.playerBolts;
    const boltCount = Math.min(bolts.length, MAX_PLAYER_BOLTS);
    for (let i = 0; i < boltCount; i++) {
      const b = bolts[i];
      _pos.set(b.x, b.y, b.z);
      _quat.identity();
      _scale.set(b.overdrive ? 1.35 : 1.0, b.overdrive ? 1.35 : 1.0, b.overdrive ? 1.25 : 1.0);
      _mat4.compose(_pos, _quat, _scale);
      this.playerBoltMesh.setMatrixAt(i, _mat4);
      this.playerBoltMesh.setColorAt(i, b.overdrive ? _overdriveBoltColor : _cyanBoltColor);
    }
    this.playerBoltMesh.count = boltCount;
    if (boltCount > 0) {
      this.playerBoltMesh.instanceMatrix.needsUpdate = true;
      if (this.playerBoltMesh.instanceColor) this.playerBoltMesh.instanceColor.needsUpdate = true;
    }

    // 4. Instanced Homing Missiles (oriented along velocity!)
    const missiles = this.sim.missiles;
    const mCount = Math.min(missiles.length, MAX_MISSILES);
    for (let i = 0; i < mCount; i++) {
      const m = missiles[i];
      _pos.set(m.x, m.y, m.z);
      const yaw = Math.atan2(m.vx, -m.vz);
      const pitch = Math.atan2(m.vy, Math.hypot(m.vx, m.vz));
      _euler.set(pitch, -yaw, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      this.missileMesh.setMatrixAt(i, _mat4);
      // Trail spark
      if (Math.random() < 0.45) {
        this.spawnBurst(m.x, m.y, m.z + 0.8, '#fbbf24', 1, 3);
      }
    }
    this.missileMesh.count = mCount;
    if (mCount > 0) this.missileMesh.instanceMatrix.needsUpdate = true;

    // 5. Instanced Directional Enemy Plasma Lances (strictly aligned to flight vector!)
    const eProjs = this.sim.enemyProjectiles;
    const epCount = Math.min(eProjs.length, MAX_ENEMY_PROJS);
    for (let i = 0; i < epCount; i++) {
      const ep = eProjs[i];
      _pos.set(ep.x, ep.y, ep.z);
      _dir.set(ep.vx, ep.vy, ep.vz);
      const lenSq = _dir.lengthSq();
      if (lenSq > 1e-6) {
        _dir.multiplyScalar(1 / Math.sqrt(lenSq));
        _quat.setFromUnitVectors(_zAxis, _dir);
      } else {
        _quat.identity();
      }
      const s = ep.radius * 1.12;
      _scale.set(s, s, 0.92 + ep.radius * 0.35);
      _mat4.compose(_pos, _quat, _scale);
      this.enemyProjMesh.setMatrixAt(i, _mat4);
    }
    this.enemyProjMesh.count = epCount;
    if (epCount > 0) this.enemyProjMesh.instanceMatrix.needsUpdate = true;

    // 6. 3D Lock-On Diamond Reticle & Forward Aiming Crosshair Pipper
    const hasLock = this.sim.lockTargetId !== 0 && !p.isWarping;
    if (hasLock) {
      this.lockReticleMesh.visible = true;
      this.lockReticleMesh.position.set(this.sim.lockTargetX, this.sim.lockTargetY, this.sim.lockTargetZ + 1.5);
      this.lockReticleMesh.quaternion.copy(this.camera.quaternion);
      const pulse = 1.0 + Math.sin(t * 14) * 0.14;
      this.lockReticleMesh.scale.setScalar(pulse);
    } else {
      this.lockReticleMesh.visible = false;
    }

    if (!p.isWarping) {
      this.aimPipperGroup.visible = true;
      this.aimPipperGroup.position.set(p.x, p.y, -26);
      this.aimPipperGroup.quaternion.copy(this.camera.quaternion);
      this.aimPipperRingMat.color.copy(hasLock ? _amberColor : _aimIdleColor);
      this.aimPipperRingMat.opacity = hasLock ? 0.64 : 0.36;
      this.aimPipperDotMat.color.copy(hasLock ? _aimDotLockColor : _aimDotIdleColor);
    } else {
      this.aimPipperGroup.visible = false;
    }

    // 7. Boss Dreadnought Visual Sync
    const boss = this.sim.boss;
    if (boss.active) {
      this.bossVisual.group.visible = true;
      this.bossVisual.group.position.set(boss.x, boss.y + 1.8, boss.z);
      // Pitch Dreadnought bow slightly downward so its terraced imperial deck, bridge & glowing trenches tower menacingly
      this.bossVisual.group.rotation.set(
        0.24,
        Math.sin(boss.strafeTime * 0.7) * 0.14,
        Math.sin(boss.strafeTime) * 0.08
      );
      this.bossVisual.leftNodeMesh.visible = boss.leftNodeHp > 0;
      this.bossVisual.rightNodeMesh.visible = boss.rightNodeHp > 0;
      this.bossVisual.leftNodeMesh.rotation.y += dt * 2.2;
      this.bossVisual.rightNodeMesh.rotation.y -= dt * 2.2;
      this.bossVisual.hullMat.emissive.copy(boss.hitFlash > 0 ? _hitFlashEmissive : _zeroColor);
      this.bossVisual.hullMat.emissiveIntensity = boss.hitFlash > 0 ? 1.0 : 0.0;

      // Orient spinal telegraph/active beam toward target lock coordinates
      const showTelegraph = boss.beamState === 'telegraph';
      const showActive = boss.beamState === 'firing';
      this.bossVisual.telegraphBeam.visible = showTelegraph;
      this.bossVisual.activeBeam.visible = showActive;
      if (showTelegraph || showActive) {
        const aimDx = boss.beamX - boss.x;
        const aimDy = boss.beamY - (boss.y - 0.2);
        const aimDz = -(boss.z + 8.6);
        const yaw = Math.atan2(aimDx, Math.max(8, aimDz));
        const pitch = -Math.atan2(aimDy, Math.max(8, aimDz));
        this.bossVisual.telegraphBeam.rotation.set(pitch, yaw, 0);
        this.bossVisual.activeBeam.rotation.set(pitch, yaw, 0);
      }
      if (boss.defeated && Math.random() < 0.6) {
        this.spawnBurst(
          boss.x + (Math.random() - 0.5) * 14,
          boss.y + (Math.random() - 0.5) * 4,
          boss.z + (Math.random() - 0.5) * 6,
          '#fb923c',
          6,
          18
        );
      }
    } else {
      this.bossVisual.group.visible = false;
    }

    // 8. Hazards (Instanced Asteroids + Pooled Seekers, Drones, Turrets, Laser Gates, Rings)
    this.astCounts[0] = 0;
    this.astCounts[1] = 0;
    this.astCounts[2] = 0;
    this.activeSeekerIds.clear();
    this.activeDroneIds.clear();
    this.activeTurretIds.clear();
    this.activeLaserIds.clear();
    this.activeRingIds.clear();

    const hazards = this.sim.hazards;
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      if (h.kind === 'asteroid') {
        const v = h.variant % this.asteroidMeshes.length;
        const idx = this.astCounts[v];
        if (idx < MAX_ASTEROIDS_PER_VARIANT) {
          const shrink = h.destroyed ? Math.max(0.05, h.koTimer / 0.35) : 1;
          _pos.set(h.x, h.y, h.z);
          _euler.set(h.rotX, h.rotY, h.rotZ);
          _quat.setFromEuler(_euler);
          const s = h.radius * shrink;
          _scale.set(s, s, s);
          _mat4.compose(_pos, _quat, _scale);
          this.asteroidMeshes[v].setMatrixAt(idx, _mat4);
          this.astCounts[v]++;
        }
      } else if (h.kind === 'fighter_drone') {
        this.activeDroneIds.add(h.id);
        let vis = this.dronePool.get(h.id);
        if (!vis) {
          vis = this.freeDrones.pop() ?? createFighterDroneVisual(this.sharedDroneAssets);
          if (!vis.group.parent) this.scene.add(vis.group);
          this.dronePool.set(h.id, vis);
        }
        vis.group.visible = true;
        vis.group.position.set(h.x, h.y, h.z);
        vis.group.rotation.set(0, 0, h.rotZ);
        const s = h.destroyed ? Math.max(0.05, h.koTimer / 0.32) : 1.0;
        vis.group.scale.setScalar(s);
        vis.hullMat.emissive.copy(h.hitFlash > 0 ? _hitFlashEmissive : _zeroColor);
        vis.hullMat.emissiveIntensity = h.hitFlash > 0 ? 1.1 : 0;

        // Visible crimson targeting sightline + glowing charge orb while locking on!
        const charging = !h.destroyed && h.chargeProgress > 0.01;
        vis.chargeOrbMesh.visible = charging;
        vis.aimBeamMesh.visible = charging;
        if (charging) {
          const cp = h.chargeProgress;
          const orbScale = 0.55 + cp * 1.35 + Math.sin(t * 40) * 0.14;
          vis.chargeOrbMesh.scale.setScalar(orbScale);
          vis.chargeOrbMat.opacity = 0.45 + cp * 0.52;

          // Orient sightline directly from drone nose (h.x, h.y, h.z+1.55) to locked target (aimX, aimY, 0)
          const dx = h.aimX - h.x;
          const dy = h.aimY - h.y;
          const dz = Math.max(6, -(h.z + 1.55));
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          _dir.set(dx / dist, dy / dist, dz / dist);
          // Compensate for parent drone roll h.rotZ so world sightline stays dead-accurate
          const cosR = Math.cos(-h.rotZ);
          const sinR = Math.sin(-h.rotZ);
          const lx = _dir.x * cosR - _dir.y * sinR;
          const ly = _dir.x * sinR + _dir.y * cosR;
          _dir.set(lx, ly, _dir.z);
          vis.aimBeamMesh.quaternion.setFromUnitVectors(_zAxis, _dir);
          const beamThickness = 1.6 - cp * 0.9;
          vis.aimBeamMesh.scale.set(beamThickness, beamThickness, dist);
          vis.aimBeamMat.color.copy(cp > 0.65 ? _crimsonColor : _amberColor);
          vis.aimBeamMat.opacity = 0.28 + cp * 0.56;
        }
      } else if (h.kind === 'defense_turret') {
        this.activeTurretIds.add(h.id);
        let vis = this.turretPool.get(h.id);
        if (!vis) {
          vis = this.freeTurrets.pop() ?? createDefenseTurretVisual(this.sharedTurretAssets);
          if (!vis.group.parent) this.scene.add(vis.group);
          this.turretPool.set(h.id, vis);
        }
        vis.group.visible = true;
        vis.group.position.set(h.x, h.y, h.z);
        vis.group.rotation.set(0, 0, 0);
        const aimX = Math.atan2((h.chargeProgress > 0 ? h.aimX : p.x) - h.x, Math.max(12, -h.z));
        vis.head.rotation.y = aimX;
        const s = h.destroyed ? Math.max(0.05, h.koTimer / 0.32) : 1.0;
        vis.group.scale.setScalar(s);
        vis.hullMat.emissive.copy(h.hitFlash > 0 ? _hitFlashEmissive : _zeroColor);
        vis.hullMat.emissiveIntensity = h.hitFlash > 0 ? 1.1 : 0;

        const charging = !h.destroyed && h.chargeProgress > 0.01;
        vis.chargeOrbMesh.visible = charging;
        vis.aimBeamMesh.visible = charging;
        if (charging) {
          const cp = h.chargeProgress;
          vis.chargeOrbMesh.scale.setScalar(0.65 + cp * 1.45 + Math.sin(t * 36) * 0.14);
          vis.chargeOrbMat.opacity = 0.5 + cp * 0.48;
          const dx = h.aimX - h.x;
          const dy = h.aimY - h.y;
          const dz = Math.max(6, -(h.z + 2.0));
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          _dir.set(dx / dist, dy / dist, dz / dist);
          vis.aimBeamMesh.quaternion.setFromUnitVectors(_zAxis, _dir);
          const beamThickness = 1.7 - cp * 0.9;
          vis.aimBeamMesh.scale.set(beamThickness, beamThickness, dist);
          vis.aimBeamMat.color.copy(cp > 0.65 ? _crimsonColor : _amberColor);
          vis.aimBeamMat.opacity = 0.30 + cp * 0.58;
        }
      } else if (h.kind === 'seeker_mine') {
        this.activeSeekerIds.add(h.id);
        let vis = this.seekerPool.get(h.id);
        if (!vis) {
          vis = this.freeSeekers.pop() ?? createSeekerMineVisual(this.sharedSeekerAssets);
          if (!vis.group.parent) this.scene.add(vis.group);
          this.seekerPool.set(h.id, vis);
        }
        vis.group.visible = true;
        vis.group.position.set(h.x, h.y, h.z);
        const s = h.destroyed ? Math.max(0.05, h.koTimer / 0.42) : 1.0;
        vis.group.scale.setScalar(s);
        vis.outerRing.rotation.set(h.rotX, h.rotY, 0);
        vis.innerRing.rotation.set(0, h.rotY * 1.4, h.rotZ);
        const pulse = 0.55 + 0.45 * Math.sin(t * (10 + h.telegraph * 14));
        vis.eyeMat.color.setRGB(1.0, 0.14 + pulse * 0.25, 0.28);
      } else if (h.kind === 'laser_gate') {
        this.activeLaserIds.add(h.id);
        let vis = this.laserPool.get(h.id);
        if (!vis) {
          vis = this.freeLasers.pop() ?? createLaserGateVisual(this.sharedLaserAssets);
          if (!vis.group.parent) this.scene.add(vis.group);
          this.laserPool.set(h.id, vis);
        }
        vis.group.visible = !h.destroyed;
        vis.group.position.set(h.x, h.y, h.z);
        const isVert = h.orientation === 'vertical';
        vis.group.rotation.z = isVert ? Math.PI / 2 : 0;

        // Keep BOTH armored laser emitter towers visibly inside camera bounds!
        const halfSpan = isVert ? 7.6 : 13.8;
        const fullSpan = halfSpan * 2;
        vis.pylonA.position.x = -halfSpan;
        vis.pylonB.position.x = halfSpan;
        vis.telegraphBeam.scale.set(fullSpan, 1 + h.telegraph * 0.85, 1 + h.telegraph * 0.85);
        vis.activeBeam.scale.set(fullSpan, 1, 1);
        vis.activeCore.scale.set(fullSpan, 1, 1);

        const armed = h.telegraph >= 0.98;
        vis.telegraphBeam.visible = !armed;
        vis.activeBeam.visible = armed;
        vis.activeCore.visible = armed;
        vis.warningRingA.rotation.x += dt * (armed ? 8.5 : 3.2 + h.telegraph * 4.5);
        vis.warningRingB.rotation.x -= dt * (armed ? 8.5 : 3.2 + h.telegraph * 4.5);

        const orbScale = armed ? 1.45 + Math.sin(t * 32) * 0.18 : 0.72 + h.telegraph * 0.78;
        vis.emitterOrbA.scale.setScalar(orbScale);
        vis.emitterOrbB.scale.setScalar(orbScale);
        vis.emitterOrbMat.color.copy(armed ? _crimsonColor : _amberColor);

        if (!armed) {
          vis.telegraphMat.opacity = 0.42 + Math.sin(t * 24) * 0.24 + h.telegraph * 0.32;
        } else {
          vis.activeMat.opacity = 0.84 + Math.sin(t * 36) * 0.14;
        }
      } else if (h.kind === 'ring_gate') {
        this.activeRingIds.add(h.id);
        let vis = this.ringPool.get(h.id);
        if (!vis) {
          vis = this.freeRings.pop() ?? createRingGateVisual(this.sharedRingAssets);
          if (!vis.group.parent) this.scene.add(vis.group);
          this.ringPool.set(h.id, vis);
        }
        vis.group.visible = true;
        vis.group.position.set(h.x, h.y, h.z);
        vis.group.rotation.z = h.rotZ;
        if (h.ringCleared) {
          vis.innerRingMat.color.copy(_ringClearedColor);
          vis.apertureMat.color.copy(_ringClearedColor);
          vis.apertureMat.opacity = 0.04;
        } else {
          vis.innerRingMat.color.copy(_cyanBoltColor);
          vis.apertureMat.color.copy(_cyanBoltColor);
          vis.apertureMat.opacity = 0.14 + Math.sin(t * 6) * 0.04;
        }
      }
    }

    for (let v = 0; v < this.asteroidMeshes.length; v++) {
      const count = this.astCounts[v];
      this.asteroidMeshes[v].count = count;
      if (count > 0 || this.prevAstCounts[v] > 0) {
        this.asteroidMeshes[v].instanceMatrix.needsUpdate = true;
      }
      this.prevAstCounts[v] = count;
    }

    // Recycle unused pooled visuals
    this.recyclePool(this.seekerPool, this.activeSeekerIds, this.freeSeekers);
    this.recyclePool(this.dronePool, this.activeDroneIds, this.freeDrones);
    this.recyclePool(this.turretPool, this.activeTurretIds, this.freeTurrets);
    this.recyclePool(this.laserPool, this.activeLaserIds, this.freeLasers);
    this.recyclePool(this.ringPool, this.activeRingIds, this.freeRings);

    // 9. Pickups
    this.activePickupIds.clear();
    for (let i = 0; i < this.sim.pickups.length; i++) {
      const item = this.sim.pickups[i];
      this.activePickupIds.add(item.id);
      let entry = this.pickupPool.get(item.id);
      if (!entry) {
        const mesh = this.freePickups[item.kind].pop() ?? createPickupVisual(item.kind, this.sharedPickupAssets);
        if (!mesh.parent) this.scene.add(mesh);
        entry = { kind: item.kind, mesh };
        this.pickupPool.set(item.id, entry);
      }
      entry.mesh.visible = true;
      entry.mesh.position.set(item.x, item.y + Math.sin(item.bobPhase) * 0.35, item.z);
      entry.mesh.rotation.set(item.bobPhase * 0.55, item.bobPhase * 1.15, 0);
    }

    this.staleIds.length = 0;
    this.pickupPool.forEach((entry, id) => {
      if (!this.activePickupIds.has(id)) {
        entry.mesh.visible = false;
        this.freePickups[entry.kind].push(entry.mesh);
        this.staleIds.push(id);
      }
    });
    for (let i = 0; i < this.staleIds.length; i++) {
      this.pickupPool.delete(this.staleIds[i]);
    }
  }

  private recyclePool<T extends { group: THREE.Group }>(
    pool: Map<number, T>,
    activeIds: Set<number>,
    freeList: T[]
  ): void {
    this.staleIds.length = 0;
    pool.forEach((vis, id) => {
      if (!activeIds.has(id)) {
        vis.group.visible = false;
        freeList.push(vis);
        this.staleIds.push(id);
      }
    });
    for (let i = 0; i < this.staleIds.length; i++) {
      pool.delete(this.staleIds[i]);
    }
  }

  private updateAtmosphereAndEffects(dt: number, forwardSpeed: number): void {
    this.universe.update(dt, forwardSpeed, this.camera);

    // Speed streaks across the wide corridor with Mach-responsive alpha
    const streakCount = this.streakMesh.count;
    if (streakCount > 0 && dt > 0) {
      const isWarping = this.gameState === GameState.PLAYING && this.sim.player.isWarping;
      const lenMul = isWarping ? 5.2 : Math.max(0.7, forwardSpeed / 58);
      this.streakMat.opacity = isWarping
        ? 0.38
        : Math.min(0.30, 0.15 + (forwardSpeed / 140) * 0.13);
      for (let i = 0; i < streakCount; i++) {
        const s = this.streaks[i];
        s.z += forwardSpeed * s.speedMul * dt;
        if (s.z > 28) {
          s.z = -230 - Math.random() * 25;
          s.x = (Math.random() - 0.5) * 96;
          s.y = (Math.random() - 0.5) * 52;
        }
        _pos.set(s.x, s.y, s.z);
        _quat.identity();
        _scale.set(1, 1, s.baseLen * lenMul);
        _mat4.compose(_pos, _quat, _scale);
        this.streakMesh.setMatrixAt(i, _mat4);
      }
      this.streakMesh.instanceMatrix.needsUpdate = true;
    }

    // EMP expanding shockwave ring
    if (this.empWaveProgress < 1) {
      this.empWaveProgress += dt * 2.1;
      const scale = 1.5 + this.empWaveProgress * 54;
      this.empRingMesh.scale.set(scale, scale, 1);
      this.empRingMesh.position.z -= dt * 95;
      this.empRingMat.opacity = Math.max(0, (1 - this.empWaveProgress) * 0.85);
      if (this.empWaveProgress >= 1) {
        this.empRingMesh.visible = false;
      }
    }

    // Expanding 3D Combat Shockwave Rings
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = this.shockwaves[i];
      if (!sw.active) continue;
      sw.age += dt;
      if (sw.age >= sw.duration) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const u = sw.age / sw.duration;
      const eased = 1 - Math.pow(1 - u, 3);
      const r = 0.6 + eased * sw.maxRadius;
      sw.mesh.scale.set(r, r, 1);
      sw.mesh.quaternion.copy(this.camera.quaternion);
      sw.mat.opacity = Math.max(0, (1 - u) * (1 - u) * 0.56);
    }

    // Pooled Camera-Facing Soft Glow Billboard Particles
    let alive = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const pt = this.particles[i];
      if (!pt.active) continue;
      pt.life -= dt;
      if (pt.life <= 0) {
        pt.active = false;
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += (pt.vz + forwardSpeed * 0.25) * dt;
      const ratio = pt.life / pt.maxLife;
      _pos.set(pt.x, pt.y, pt.z);
      _quat.copy(this.camera.quaternion);
      const s = pt.scale * (0.35 + ratio * 0.85);
      _scale.set(s, s, s);
      _mat4.compose(_pos, _quat, _scale);
      this.particleMesh.setMatrixAt(alive, _mat4);
      _color.setRGB(pt.r * ratio, pt.g * ratio, pt.b * ratio);
      this.particleMesh.setColorAt(alive, _color);
      alive++;
    }
    this.particleMesh.count = alive;
    if (alive > 0 || this.prevAliveParticles > 0) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
    this.prevAliveParticles = alive;
  }

  private emitHud(): void {
    const p = this.sim.player;
    const sec = this.sim.sector;
    const boss = this.sim.boss;
    const rollCooldownRatio =
      p.barrelRollCooldown <= 0 ? 1 : Math.max(0, 1 - p.barrelRollCooldown / BARREL_ROLL_COOLDOWN);
    const missileRegenRatio =
      p.missiles >= p.maxMissiles
        ? 1
        : Math.max(0, Math.min(1, p.missileRegenTimer / this.sim.stats.missileRegenSeconds));

    this.callbacks.onHudUpdate({
      mode: this.sim.mode,
      waveNumber: this.sim.waveNumber,
      score: Math.round(this.sim.score),
      creditsEarned: Math.round(this.sim.creditsEarned),
      combo: this.sim.combo,
      hp: Math.max(0, Math.round(p.hp)),
      maxHp: p.maxHp,
      ghostHp: Math.max(0, Math.round(p.ghostHp)),
      shieldSeconds: Math.max(0, Number(p.shieldTimer.toFixed(1))),
      focus: Math.round(p.focus),
      empEnergy: Math.round(p.empEnergy),
      weaponHeat: Math.round(p.weaponHeat),
      weaponOverheated: p.weaponOverheated,
      overdriveSeconds: Math.max(0, Number(p.overdriveTimer.toFixed(1))),
      missiles: p.missiles,
      maxMissiles: p.maxMissiles,
      missileRegenRatio,
      lockTargetActive: this.sim.lockTargetId !== 0,
      rollReady: p.barrelRollCooldown <= 0,
      rollCooldownRatio,
      progress: Math.round(this.sim.getProgress()),
      machSpeed: Number(this.sim.getMachSpeed().toFixed(1)),
      sectorNumber: sec.sectorNumber,
      sectorName: sec.name,
      biomeName: sec.biome.name,
      accentHex: sec.biome.accentHex,
      cameraMode: this.cameraMode,
      isWarping: p.isWarping,
      isFocusing: p.isFocusing,
      bossActive: boss.active && !boss.defeated,
      bossName: boss.name,
      bossHpRatio: boss.maxHp > 0 ? Math.max(0, boss.hp / boss.maxHp) : 0,
      bossShieldNodesAlive: (boss.leftNodeHp > 0 ? 1 : 0) + (boss.rightNodeHp > 0 ? 1 : 0),
      calloutText: this.calloutTimer > 0 ? this.calloutText : '',
      calloutTone: this.calloutTone,
      calloutId: this.calloutId,
      threats: this.sim.getActiveThreats().map((th) => ({ ...th })),
      fps: this.currentFps,
      activeTier: this.activeTier,
    });
  }

  private trackAdaptiveQuality(nowMs: number): void {
    this.fpsFrameCount++;
    const elapsed = nowMs - this.fpsSampleStart;
    if (elapsed < 1000) return;

    this.currentFps = Math.round((this.fpsFrameCount * 1000) / elapsed);
    this.fpsFrameCount = 0;
    this.fpsSampleStart = nowMs;

    if (this.qualitySetting !== 'auto' || this.isSoftwareGl) return;

    if (this.currentFps < 40) {
      this.lowFpsWindows++;
      this.highFpsWindows = 0;
      if (this.lowFpsWindows >= 2) {
        this.lowFpsWindows = 0;
        if (this.activeTier === 'ultra') {
          this.applyQualityTier('balanced');
        } else if (this.activeTier === 'balanced') {
          this.applyQualityTier('performance');
        }
      }
    } else if (this.currentFps >= 57) {
      this.highFpsWindows++;
      this.lowFpsWindows = 0;
      if (this.highFpsWindows >= 4) {
        this.highFpsWindows = 0;
        if (this.activeTier === 'performance') {
          this.applyQualityTier('balanced');
        } else if (this.activeTier === 'balanced' && window.innerWidth >= 768) {
          this.applyQualityTier('ultra');
        }
      }
    } else {
      this.lowFpsWindows = 0;
      this.highFpsWindows = 0;
    }
  }

  private renderCurrentFrame(): void {
    if (this.composer && this.allowBloom && this.activeTier !== 'performance') {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private scheduleNextFrame(): void {
    if (this.disposed || this.pausedByHidden) return;
    if (this.isSoftwareGl) {
      // gl.fenceSync afterDraw pacing so SwiftShader never queues overlapping frames
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const pauseMs = this.allowBloom ? 72 : 48;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl.flush();
          const poll = () => {
            if (this.disposed || this.pausedByHidden) {
              gl.deleteSync(sync);
              return;
            }
            const status = gl.clientWaitSync(sync, 0, 0);
            if (status === gl.TIMEOUT_EXPIRED) {
              this.frameId = window.setTimeout(poll, 16);
              return;
            }
            gl.deleteSync(sync);
            this.frameId = window.setTimeout(() => {
              if (!this.disposed && !this.pausedByHidden) {
                requestAnimationFrame((ts) => {
                  if (!this.disposed && !this.pausedByHidden) this.tick(ts);
                });
              }
            }, pauseMs);
          };
          this.frameId = window.setTimeout(poll, 16);
          return;
        }
      }
      this.frameId = window.setTimeout(() => {
        if (!this.disposed && !this.pausedByHidden) {
          requestAnimationFrame((ts) => {
            if (!this.disposed && !this.pausedByHidden) this.tick(ts);
          });
        }
      }, pauseMs);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (nowMs: number): void => {
    if (this.disposed || this.pausedByHidden) return;

    const dt = Math.min(Math.max((nowMs - this.lastFrameMs) / 1000, 0.001), 0.05);
    this.lastFrameMs = nowMs;
    this.trackAdaptiveQuality(nowMs);

    if (this.calloutTimer > 0) {
      this.calloutTimer = Math.max(0, this.calloutTimer - dt);
    }

    if (this.gameState === GameState.TITLE || this.gameState === GameState.MAP) {
      this.updateTitleTour(dt);
      this.updateAtmosphereAndEffects(dt, 48);
    } else if (this.gameState === GameState.HANGAR) {
      this.updateHangarShowcase(dt);
      this.updateAtmosphereAndEffects(dt, 24);
    } else if (this.gameState === GameState.PLAYING) {
      if (this.defeatDelayTimer > 0) {
        this.defeatDelayTimer -= dt;
        this.updateAtmosphereAndEffects(dt, 14);
        if (this.defeatDelayTimer <= 0 && this.pendingDefeatStats) {
          const stats = this.pendingDefeatStats;
          this.pendingDefeatStats = null;
          this.callbacks.onDefeat(stats);
        }
      } else {
        const input = this.sampleInput();
        const events = this.sim.step(dt, input);
        this.handleSimEvents(events);
        this.syncGameplayVisuals(dt);
        this.updateAtmosphereAndEffects(
          dt * (this.sim.player.isFocusing ? 0.42 : 1.0),
          this.sim.getForwardSpeed()
        );
        stratosAudio.updateEngineHum(
          true,
          this.sim.getMachSpeed(),
          this.sim.player.isFocusing,
          Math.min(1, Math.hypot(this.sim.player.vx, this.sim.player.vy) / 26)
        );
      }

      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.075) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
    } else {
      this.updateAtmosphereAndEffects(dt * 0.25, 16);
    }

    this.renderCurrentFrame();
    this.scheduleNextFrame();
  };

  private handleResize(): void {
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || this.container.clientWidth));
    const height = Math.max(1, Math.round(rect.height || this.container.clientHeight));
    this.viewportLeft = rect.left;
    this.viewportTop = rect.top;
    this.viewportWidth = width;
    this.viewportHeight = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2)));
    }
    if (this.universe && this.interceptor) {
      this.renderCurrentFrame();
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space'
    ) {
      if (this.gameState === GameState.PLAYING) {
        e.preventDefault();
      }
    }

    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (this.gameState === GameState.PLAYING || this.gameState === GameState.PAUSED) {
        e.preventDefault();
        this.callbacks.onTogglePause();
      }
      return;
    }

    if (e.code === 'KeyM' && !e.repeat) {
      this.callbacks.onToggleMute();
      return;
    }

    if (this.gameState === GameState.TITLE && (e.code === 'Enter' || e.code === 'Space') && !e.repeat) {
      e.preventDefault();
      this.callbacks.onStartFromTitle();
      return;
    }

    if (this.gameState !== GameState.PLAYING) return;

    this.keysHeld.add(e.code);

    if (!e.repeat) {
      if (e.code === 'KeyE') {
        this.barrelRollQueued = true;
        this.barrelRollDirQueued = 0;
      } else if (e.code === 'Space') {
        this.empQueued = true;
      } else if (e.code === 'KeyR') {
        this.missileQueued = true;
      } else if (e.code === 'KeyV') {
        this.toggleCameraMode();
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
  };

  private onWindowBlur = (): void => {
    this.keysHeld.clear();
    this.mouseFireHeld = false;
    this.touchFireHeld = false;
    this.touchActive = false;
    this.touchFocusHeld = false;
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.pausedByHidden = true;
      this.keysHeld.clear();
      this.mouseFireHeld = false;
      this.touchFireHeld = false;
      this.touchActive = false;
      this.touchFocusHeld = false;
      if (this.isSoftwareGl) {
        clearTimeout(this.frameId);
      } else {
        cancelAnimationFrame(this.frameId);
      }
      stratosAudio.setSuspended(true);
    } else if (!this.disposed) {
      this.pausedByHidden = false;
      this.lastFrameMs = performance.now();
      this.fpsSampleStart = this.lastFrameMs;
      this.fpsFrameCount = 0;
      stratosAudio.setSuspended(false);
      this.scheduleNextFrame();
    }
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (this.gameState === GameState.HANGAR) {
      this.hangarDragActive = true;
      this.hangarDragPointerId = e.pointerId;
      this.hangarDragLastX = e.clientX;
      this.hangarDragLastY = e.clientY;
      this.renderer.domElement.setPointerCapture?.(e.pointerId);
      return;
    }
    if (this.gameState !== GameState.PLAYING) return;

    if (e.pointerType === 'mouse') {
      if (e.button === 0) {
        this.mouseFireHeld = true;
      } else if (e.button === 2) {
        this.missileQueued = true;
      }
      return;
    }

    const now = performance.now();
    if (now - this.lastTapMs < 275) {
      if (this.sim.player.empEnergy >= 100) {
        this.empQueued = true;
      } else {
        this.barrelRollQueued = true;
        this.barrelRollDirQueued = e.clientX < window.innerWidth * 0.5 ? -1 : 1;
      }
      this.lastTapMs = 0;
    } else {
      this.lastTapMs = now;
    }

    this.touchActive = true;
    this.touchPointerId = e.pointerId;
    this.touchOriginX = e.clientX;
    this.touchOriginY = e.clientY;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.renderer.domElement.setPointerCapture?.(e.pointerId);
  };

  private onPointerMove = (e: PointerEvent): void => {
    // Use cached viewport bounds from ResizeObserver — ZERO forced layout reflow on mousemove!
    if (this.viewportWidth > 0 && this.viewportHeight > 0) {
      this.pointerNormX = ((e.clientX - this.viewportLeft) / this.viewportWidth) * 2 - 1;
      this.pointerNormY = -(((e.clientY - this.viewportTop) / this.viewportHeight) * 2 - 1);
    }

    if (this.gameState === GameState.HANGAR && this.hangarDragActive && e.pointerId === this.hangarDragPointerId) {
      const dx = e.clientX - this.hangarDragLastX;
      const dy = e.clientY - this.hangarDragLastY;
      this.hangarDragLastX = e.clientX;
      this.hangarDragLastY = e.clientY;
      this.hangarYawOffset += dx * 0.011;
      this.hangarPitchOffset = THREE.MathUtils.clamp(this.hangarPitchOffset + dy * 0.0085, -0.58, 0.65);
      return;
    }

    if (!this.touchActive || e.pointerId !== this.touchPointerId) return;
    const dx = e.clientX - this.touchOriginX;
    const dy = this.touchOriginY - e.clientY;
    const sensitivity = Math.max(48, Math.min(window.innerWidth, window.innerHeight) * 0.14);
    this.touchMoveX = Math.max(-1, Math.min(1, dx / sensitivity));
    this.touchMoveY = Math.max(-1, Math.min(1, dy / sensitivity));

    if (Math.hypot(dx, dy) > sensitivity * 1.15) {
      this.touchOriginX = e.clientX - this.touchMoveX * sensitivity;
      this.touchOriginY = e.clientY + this.touchMoveY * sensitivity;
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.hangarDragActive && e.pointerId === this.hangarDragPointerId) {
      this.hangarDragActive = false;
      this.hangarDragPointerId = null;
    }
    if (e.pointerType === 'mouse' && e.button === 0) {
      this.mouseFireHeld = false;
    }
    if (e.pointerId !== this.touchPointerId) return;
    this.touchActive = false;
    this.touchPointerId = null;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.gameState === GameState.PLAYING) {
      e.preventDefault();
    }
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    if (this.isSoftwareGl) {
      clearTimeout(this.frameId);
    } else {
      cancelAnimationFrame(this.frameId);
    }
  };

  private onContextRestored = (): void => {
    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('contextmenu', this.onContextMenu);
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.isSoftwareGl) {
      clearTimeout(this.frameId);
    } else {
      cancelAnimationFrame(this.frameId);
    }
    stratosAudio.updateEngineHum(false, 0, false, 0);

    const dom = this.renderer.domElement;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.resizeObserver.disconnect();

    this.universe.dispose();
    this.interceptor.dispose();
    this.bossVisual.dispose();
    this.textures.dispose();
    this.envRT.dispose();

    this.asteroidGeos.forEach((g) => g.dispose());
    this.asteroidMat.dispose();
    this.playerBoltMesh.geometry.dispose();
    (this.playerBoltMesh.material as THREE.Material).dispose();
    this.missileMesh.geometry.dispose();
    (this.missileMesh.material as THREE.Material).dispose();
    this.enemyProjMesh.geometry.dispose();
    (this.enemyProjMesh.material as THREE.Material).dispose();
    if (typeof window !== 'undefined') {
      delete (window as unknown as Record<string, unknown>).__stratosTest;
    }
    this.lockReticleMesh.geometry.dispose();
    (this.lockReticleMesh.material as THREE.Material).dispose();
    this.aimPipperGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
    this.aimPipperRingMat.dispose();
    this.aimPipperDotMat.dispose();
    this.streakMesh.geometry.dispose();
    (this.streakMesh.material as THREE.Material).dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.empRingMesh.geometry.dispose();
    this.empRingMat.dispose();
    this.shockwaveGeo.dispose();
    this.shockwaves.forEach((sw) => sw.mat.dispose());

    // Dispose every pooled per-instance material & title ring (zero GPU memory leaks!)
    this.seekerPool.forEach((v) => v.dispose());
    this.freeSeekers.forEach((v) => v.dispose());
    this.dronePool.forEach((v) => v.dispose());
    this.freeDrones.forEach((v) => v.dispose());
    this.turretPool.forEach((v) => v.dispose());
    this.freeTurrets.forEach((v) => v.dispose());
    this.laserPool.forEach((v) => v.dispose());
    this.freeLasers.forEach((v) => v.dispose());
    this.ringPool.forEach((v) => v.dispose());
    this.freeRings.forEach((v) => v.dispose());
    this.titleRings.forEach((v) => v.dispose());

    this.sharedSeekerAssets.coreGeo.dispose();
    this.sharedSeekerAssets.ringGeo.dispose();
    this.sharedSeekerAssets.eyeGeo.dispose();
    this.sharedSeekerAssets.armorMat.dispose();
    this.sharedSeekerAssets.ringMat.dispose();
    this.sharedDroneAssets.dispose();
    this.sharedTurretAssets.dispose();

    this.sharedLaserAssets.pylonGeo.dispose();
    this.sharedLaserAssets.collarGeo.dispose();
    this.sharedLaserAssets.emitterOrbGeo.dispose();
    this.sharedLaserAssets.warningRingGeo.dispose();
    this.sharedLaserAssets.beamGeo.dispose();
    this.sharedLaserAssets.coreGeo.dispose();
    this.sharedLaserAssets.telegraphGeo.dispose();
    this.sharedLaserAssets.pylonMat.dispose();
    this.sharedLaserAssets.emitterCollarMat.dispose();
    this.sharedLaserAssets.coreMat.dispose();

    this.sharedRingAssets.torusGeo.dispose();
    this.sharedRingAssets.innerTorusGeo.dispose();
    this.sharedRingAssets.clampGeo.dispose();
    this.sharedRingAssets.apertureGeo.dispose();
    this.sharedRingAssets.frameMat.dispose();
    this.sharedRingAssets.clampMat.dispose();
    this.sharedPickupAssets.dispose();

    this.composer?.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
