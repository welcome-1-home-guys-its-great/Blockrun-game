import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { VoxelAudio } from './audio';
import { GoldenHourShaftShader, RtxShaderWorldManager } from './rtxShaders';
import {
  CULL_BOTTOM,
  CULL_NONE,
  CULL_TOP,
  CULL_TOP_BOTTOM,
  createCompactBoxGeometry,
  createCompactHalfUnitBox,
  createCompactTopQuad,
} from './compactGeo';
import {
  ObbyGenerator,
  PLAYER_PHYSICS,
  getBiomeForStage,
  type DecorSpec,
} from './generator';
import {
  buildMergedVoxelGroup,
  createFloatingIsland,
  createVoxelCactus,
  createVoxelLantern,
  createVoxelPillar,
  createVoxelTree,
  disposeVoxelGroup,
} from './models';
import { generateHubWorld, type PortalZone } from './hub';
import { ComputerTerminal3D } from './computerScreen';
import {
  createBedfightsBot,
  createIKBarMonster,
  createKeycardMesh,
  createLightspeedShark,
  createRaycastCop,
  createValveMesh,
  createVoxelBedMesh,
  generateBedFights,
  generateDontSlip,
  generateDontSplash,
  generatePrisonEscape,
  type BedfightsBot,
  type IKBarMonster,
  type KeycardMesh,
  type LightspeedShark,
  type MinigameContender,
  type MinigameValve,
  type RaycastCop,
  type TeamId,
  type ValveMesh,
  type VoxelBedMesh,
} from './minigames';
import { generateRandomSeed } from './rng';
import {
  createEmotecraftRagdollRig,
  type EmotecraftRagdollRig,
} from './rig';
import { paintRoleSkin } from './skins';
import { createVoxelMaterialLibrary, type VoxelMaterialLibrary } from './textures';
import { createWasmShaderKernel, type WasmShaderFrame, type WasmShaderKernel } from './wasmShaders';
import {
  DEFAULT_CHEAT_SETTINGS,
  DEFAULT_COSMETIC_SETTINGS,
  DEFAULT_VIDEO_SETTINGS,
  type BedfightsVariant,
  type BiomeConfig,
  type BlockInstanceData,
  type BlockKind,
  type CameraMode,
  type ChatMessage,
  type CheatSettings,
  type CosmeticSettings,
  type Difficulty,
  type GameCallbacks,
  type GameMode,
  type HubLabelAnchor,
  type HudToast,
  type MinigameOutcome,
  type MultiplayerMode,
  type PortalId,
  type StarInstanceData,
  type StepSoundType,
  type VideoSettings,
} from './types';

const STORAGE_BEST_KEY = 'blockrun_best_stage_v1';
const MAX_PARTICLES = 80;
const MAX_CLOUDS = 16;
const MAX_STARS = 64;
const SHADOW_MAP_SIZE = 1024;
const SHADOW_HALF_EXTENT = 18;
const SHADOW_TEXEL = (SHADOW_HALF_EXTENT * 2) / SHADOW_MAP_SIZE;

// Module-scoped scratch objects (zero GC allocations inside render/physics loops)
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _colorA = new THREE.Color();
const _colorB = new THREE.Color();
const _pColor = new THREE.Color();
const _matrix = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _posVec = new THREE.Vector3();
const _scaleVec = new THREE.Vector3();
const _zeroScale = new THREE.Vector3(0, 0, 0);
const _unitScale = new THREE.Vector3(1, 1, 1);
const _projVec = new THREE.Vector3();

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  life: number;
  maxLife: number;
  baseScale: number;
  active: boolean;
}

interface ActiveBlockEntry {
  data: BlockInstanceData;
  mesh: THREE.Mesh;
  beacon?: THREE.Mesh;
  radius: number;
}

interface ActiveDecorEntry {
  stageIndex: number;
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  radius: number;
}

interface CloudEntry {
  offsetX: number;
  offsetZ: number;
  speed: number;
  y: number;
  w: number;
  h: number;
  d: number;
}

function getStepSound(kind: BlockKind): StepSoundType {
  if (kind === 'grass' || kind === 'leaves') return 'grass';
  if (kind === 'planks' || kind === 'log') return 'wood';
  if (kind === 'ice') return 'ice';
  if (kind === 'slime') return 'slime';
  if (kind === 'crumble' || kind === 'sandstone') return 'sand';
  return 'stone';
}

function freezeStaticGroup(group: THREE.Object3D): void {
  group.traverse((obj) => {
    obj.matrixAutoUpdate = false;
    obj.updateMatrix();
  });
}

function isSoftwareWebGlContext(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class ObbyEngine {
  private container: HTMLElement;
  private callbacks: GameCallbacks;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight | null = null;
  private skyMat!: THREE.ShaderMaterial;
  private skyDome!: THREE.Mesh;
  private materials!: VoxelMaterialLibrary;
  private audio = new VoxelAudio();
  private playerRig!: EmotecraftRagdollRig;

  // WASM Shader Renderer state (determined on page load — requires refresh to toggle!)
  private wasmShadersBoot = false;
  private wasmKernel: WasmShaderKernel | null = null;
  private wasmFrame: WasmShaderFrame = {
    sunBoost: 1.15,
    shaftStrength: 0.24,
    exposure: 0.96,
    waterWave: 0,
    lightPulse: 1.0,
  };
  private composer: EffectComposer | null = null;
  private shaftPass: ShaderPass | null = null;
  private rtxManager: RtxShaderWorldManager | null = null;
  private waterShaderMat: THREE.ShaderMaterial | null = null;

  private isSoftwareGl = false;
  private disposed = false;
  private rafId = 0;
  private timerId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private runTime = 0;
  private hudSyncAccum = 0;
  private cullAccum = 0;
  private lastShadowSnapX = Number.NaN;
  private lastShadowSnapZ = Number.NaN;

  // Compact quantized vertex geometries (Int16 positions, Int8 normals, Uint16 UVs/indices)
  private unitBox = createCompactHalfUnitBox(CULL_NONE);
  private noTopBox = createCompactHalfUnitBox(CULL_TOP);
  private sideOnlyBox = createCompactHalfUnitBox(CULL_TOP_BOTTOM);
  private checkpointQuad = createCompactTopQuad();
  private compactBoxCache = new Map<string, THREE.BufferGeometry>();

  private starGeo = new THREE.OctahedronGeometry(0.32, 0);
  private starMat = new THREE.MeshStandardMaterial({
    color: 0xffd24a,
    emissive: new THREE.Color(0xff9f1a),
    emissiveIntensity: 0.55,
    roughness: 0.22,
    metalness: 0.78,
    side: THREE.FrontSide,
  });
  // Strict FrontSide backface-culled beacon cylinder
  private beaconGeo = new THREE.CylinderGeometry(0.32, 0.42, 16, 6, 1, true);
  private beaconIdleMat = new THREE.MeshBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  private beaconActiveMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  private particleGeo = createCompactHalfUnitBox(CULL_NONE);
  private particleMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.FrontSide,
  });
  private cloudMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.86,
    side: THREE.FrontSide,
  });
  private shadowBlobMat = new THREE.MeshBasicMaterial({
    color: 0x0f172a,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  private shadowBlobGeo = new THREE.CircleGeometry(0.42, 10);
  private shadowBlob!: THREE.Mesh;

  // Batched InstancedMeshes (1 draw call each)
  private cloudMesh!: THREE.InstancedMesh;
  private particleMesh!: THREE.InstancedMesh;
  private starMesh!: THREE.InstancedMesh;
  private particlesDirty = false;
  private particleCursor = 0;

  // World containers & pre-filtered lists
  private worldGroup = new THREE.Group();
  private blocks: ActiveBlockEntry[] = [];
  private movingBlocks: ActiveBlockEntry[] = [];
  private crumbleBlocks: ActiveBlockEntry[] = [];
  private nearbyBlocks: ActiveBlockEntry[] = [];
  private stars: StarInstanceData[] = [];
  private decors: ActiveDecorEntry[] = [];
  private clouds: CloudEntry[] = [];
  private particles: Particle[] = [];
  private generator!: ObbyGenerator;

  // Biome visual smoothing
  private activeBiome: BiomeConfig = getBiomeForStage(0);
  private lastNotifiedBiomeId = 'meadow';
  private curSkyTop = new THREE.Color(getBiomeForStage(0).skyTop);
  private curSkyHorizon = new THREE.Color(getBiomeForStage(0).skyHorizon);
  private curFog = new THREE.Color(getBiomeForStage(0).fogColor);

  // Hub portals & animated shader curtains
  private hubPortals: PortalZone[] = [];
  private hubArchGroups: THREE.Group[] = [];
  private portalCurtains: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial }[] = [];
  private portalCurtainGeo = new THREE.PlaneGeometry(3.0, 5.0);
  private hubSpawnPos = new THREE.Vector3(0, 0.1, 17.5);
  private levelSpawnPos = new THREE.Vector3(0, 0.1, 17.5);
  private leaderboardLabelPos = new THREE.Vector3(-10, 4.5, 11);
  private computerPos = new THREE.Vector3(10, 0, 10.8);
  private computerLabelPos = new THREE.Vector3(10, 4.2, 10.8);
  private nearComputer = false;
  private computerTerminal: ComputerTerminal3D | null = null;
  private computerFocused = false;
  private savedCamMode: CameraMode = 'third';
  private savedCamDist = 6.6;
  private savedYaw = 0;
  private savedPitch = -0.14;
  private screenRaycaster = new THREE.Raycaster();
  private screenNdc = new THREE.Vector2();
  private portalCooldown = 0;
  private labelSyncAccum = 0;

  // Real-time WebSocket multiplayer & Bot Lobby state
  private ws: WebSocket | null = null;
  private mpMode: MultiplayerMode = 'offline';
  private mpRoom = '';
  private mpSelfId = '';
  private mpSelfName = 'Runner';
  private mpError: string | null = null;
  private mpSendAccum = 0;
  private chatMessages: ChatMessage[] = [];
  private chatOpen = false;
  private mpGroup = new THREE.Group();
  private remoteAvatars = new Map<
    string,
    {
      id: string;
      name: string;
      color: string;
      rig: EmotecraftRagdollRig;
      targetPos: THREE.Vector3;
      curPos: THREE.Vector3;
      targetYaw: number;
      curYaw: number;
      vx: number;
      vy: number;
      vz: number;
      grounded: boolean;
      sprinting: boolean;
      mode: string;
      isBot?: boolean;
      // Independent per-bot progression & physics state
      wpX?: number;
      wpZ?: number;
      wpTimer?: number;
      jumpTimer?: number;
      checkpointPos?: THREE.Vector3;
      checkpointStage?: number;
      inWater?: boolean;
      inSafe?: boolean;
      finishAnnounced?: boolean;
    }
  >();
  private minigameOutcome: MinigameOutcome | null = null;

  // Game state
  private mode: GameMode = 'hub';
  private difficulty: Difficulty = 'normal';
  private seed = 'emerald-sky-412';
  private cameraMode: CameraMode = 'third';
  private stage = 0;
  private bestStage = 0;
  private checkpointStage = 0;
  private checkpointPos = new THREE.Vector3(0, 0.6, 0.6);
  private collectedStars = 0;
  private totalHubStars = 0;
  private starCombo = 0;
  private falls = 0;
  private toast: HudToast | null = null;
  private toastTimer = 0;
  private toastId = 1;

  // Player physics & ragdoll telemetry state
  private pos = new THREE.Vector3(0, 0.1, 8.0);
  private vel = new THREE.Vector3(0, 0, 0);
  private prevVelX = 0;
  private prevVelZ = 0;
  private yaw = 0;
  private prevRigYaw = 0;
  private pitch = -0.14;
  private grounded = false;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private standingBlock: BlockInstanceData | null = null;
  private stepAccum = 0;
  private curShoulderOffset = 0;
  private cameraDist = 6.6;
  private lastUserOrbitTime = 0;

  // Active minigame runtime state
  private minigameWaterMesh: THREE.Mesh | null = null;
  private activeWaterY = -999;
  private activeFinishPos: { x: number; y: number; z: number; radius: number } | null = null;
  private activeSafeZone: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null;
  private activeBarSegments: { x: number; y: number; z: number; w: number; d: number }[] = [];
  private activeShark: LightspeedShark | null = null;
  private activeIKMonster: IKBarMonster | null = null;
  private activeCops: RaycastCop[] = [];
  private prisonOccluders: THREE.Mesh[] = [];
  private valveEntries: { spec: MinigameValve; visual: ValveMesh }[] = [];
  private valvesTurned = 0;
  private exitBarrierBlockId: number | null = null;
  private exitBarrierOpen = false;
  private keycardMesh: KeycardMesh | null = null;
  private keycardPos: { x: number; y: number; z: number } | null = null;
  private hasKeycard = false;
  private bedfightsVariant: BedfightsVariant = 'solo';
  private bedfightsBots: BedfightsBot[] = [];
  private bedfightsTeams: {
    team: TeamId;
    bedPos: { x: number; y: number; z: number };
    spawnPos: { x: number; y: number; z: number };
    bedHp: number;
    bedMesh: VoxelBedMesh;
  }[] = [];
  private bedfightsVoidY = -13.5;
  private bedfightsResult: 'none' | 'win' | 'lose' = 'none';
  private playerHp = 100;
  private playerMaxHp = 100;
  private playerHitFlash = 0;
  private playerRespawnInvuln = 0;
  private attackCooldown = 0;
  private minigameAlert: string | null = null;
  private minigameWinCooldown = 0;

  // Live settings & telemetry
  private videoSettings: VideoSettings = { ...DEFAULT_VIDEO_SETTINGS };
  private cosmeticSettings: CosmeticSettings = { ...DEFAULT_COSMETIC_SETTINGS };
  private cheatSettings: CheatSettings = { ...DEFAULT_CHEAT_SETTINGS };
  private runTainted = false;
  private prevJumpHeld = false;
  private scaffoldEntries: ActiveBlockEntry[] = [];
  private scaffoldGeo = createCompactBoxGeometry(1, 1, 1, CULL_NONE);
  private scaffoldMat = new THREE.MeshLambertMaterial({ color: 0x6750a4, side: THREE.FrontSide });
  private scaffoldCooldown = 0;
  private menuOpen = false;
  private fpsAccumTime = 0;
  private fpsFrameCount = 0;
  private currentFps = 60;
  private activeFog = new THREE.Fog(getBiomeForStage(0).fogColor, 36, 118);

  // Input state (including Roblox-style right-click mouselock / shiftlock)
  private keys = new Set<string>();
  private touchMove = { x: 0, z: 0 };
  private touchSprint = false;
  private touchJumpHeld = false;
  private isDraggingLook = false;
  private rightMouseDown = false;
  private rightDownTime = 0;
  private rightDownMoved = 0;
  private shiftLockToggled = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerLocked = false;
  private activeLookTouchId: number | null = null;
  private lastTouchTime = 0;

  constructor(
    container: HTMLElement,
    initialSeed: string,
    initialDifficulty: Difficulty,
    callbacks: GameCallbacks
  ) {
    this.container = container;
    this.seed = initialSeed;
    this.difficulty = initialDifficulty;
    this.callbacks = callbacks;

    try {
      const saved = Number(localStorage.getItem(STORAGE_BEST_KEY) || '0');
      if (Number.isFinite(saved) && saved > 0) this.bestStage = saved;
      const vidRaw = localStorage.getItem('blockrun_video_v1');
      if (vidRaw) {
        const parsedVid = JSON.parse(vidRaw) as Partial<VideoSettings>;
        this.wasmShadersBoot = Boolean(parsedVid.shaders);
      }
    } catch {
      // ignore storage errors
    }

    if (this.wasmShadersBoot) {
      this.wasmKernel = createWasmShaderKernel();
    }

    if (!this.initScene()) return;
    this.bindEvents();
    this.enterHub();
    this.emitHud();

    this.lastTime = performance.now();
    this.tick();
  }

  private initScene(): boolean {
    // Single WebGLRenderer creation (avoids throwaway probe context crashes)
    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        stencil: false,
      });
    } catch {
      try {
        // Safe fallback without antialiasing for restricted/low-memory GPUs
        this.renderer = new THREE.WebGLRenderer({
          antialias: false,
          stencil: false,
        });
      } catch {
        this.callbacks.onWebglError('WebGL is unavailable in this browser environment.');
        return false;
      }
    }

    const gl = this.renderer.getContext();
    this.isSoftwareGl = isSoftwareWebGlContext(gl);
    const maxTexSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 1024);

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.wasmShadersBoot ? 0.97 : 1.08;
    // Cap pixel ratio at 1.5 (1.0 on software WebGL) to prevent GPU fillrate crashes on HiDPI screens
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && maxTexSize >= 1024;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(
      this.activeBiome.fogColor,
      this.activeBiome.fogNear,
      this.activeBiome.fogFar
    );

    // Safe environment reflection map (falls back cleanly if float cubemaps unsupported)
    if (!this.isSoftwareGl) {
      try {
        const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
        const roomEnv = new RoomEnvironment();
        this.scene.environment = pmremGenerator.fromScene(roomEnv, 0.04).texture;
        if (this.wasmShadersBoot && 'environmentIntensity' in this.scene) {
          (this.scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = 1.12;
        }
        roomEnv.dispose();
        pmremGenerator.dispose();
      } catch {
        // Proceed with Hemisphere + Directional lighting
      }
    }

    this.camera = new THREE.PerspectiveCamera(64, w / h, 0.15, 190);

    // Gradient sky dome (upgraded with Golden Hour Sun Disc & horizon scattering ONLY when Shaders are active!)
    const initialSunVec = this.wasmShadersBoot
      ? new THREE.Vector3(34, 15, -24).normalize()
      : new THREE.Vector3(16, 30, 18).normalize();
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      uniforms: {
        topColor: { value: this.curSkyTop.clone() },
        horizonColor: { value: this.curSkyHorizon.clone() },
        uSunDir: { value: initialSunVec },
        uSunGlow: { value: this.wasmShadersBoot ? 1.2 : 0.0 },
        uShaderMode: { value: this.wasmShadersBoot ? 1.0 : 0.0 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 uSunDir;
        uniform float uSunGlow;
        uniform float uShaderMode;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos - cameraPosition);
          float h = clamp(dir.y * 1.15 + 0.12, 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(h, 0.65));
          if (uShaderMode > 0.5) {
            vec3 goldenTop = mix(topColor, vec3(0.14, 0.25, 0.54), 0.45);
            vec3 goldenHor = mix(horizonColor, vec3(0.98, 0.62, 0.30), 0.52);
            col = mix(goldenHor, goldenTop, pow(h, 0.62));
            float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
            float mie = pow(sunDot, 5.0) * 0.22 * uSunGlow;
            float halo = pow(sunDot, 16.0) * 0.26 * uSunGlow;
            float corona = pow(sunDot, 72.0) * 0.45 * uSunGlow;
            float disc = smoothstep(0.9962, 0.9990, sunDot) * 1.35;
            float horizonWarmth = pow(1.0 - clamp(abs(dir.y), 0.0, 1.0), 3.2) * 0.28;
            col += vec3(1.0, 0.80, 0.45) * (mie + halo) + vec3(1.0, 0.93, 0.78) * (corona + disc);
            col = mix(col, vec3(1.0, 0.68, 0.34), horizonWarmth * (0.35 + 0.65 * sunDot));
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(165, 16, 12), this.skyMat);
    this.skyDome.renderOrder = 100;
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);

    // Balanced warm sun key + cool hemisphere sky fill (Golden Hour warm shadows & rim when Shaders ON)
    this.hemiLight = new THREE.HemisphereLight(
      this.wasmShadersBoot ? 0x7aa2f7 : this.activeBiome.hemiSky,
      this.wasmShadersBoot ? 0x4e3629 : this.activeBiome.hemiGround,
      this.wasmShadersBoot ? this.activeBiome.hemiIntensity * 0.95 : this.activeBiome.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    const shadowSize =
      this.wasmShadersBoot && !this.isSoftwareGl && maxTexSize >= 2048 ? 2048 : SHADOW_MAP_SIZE;
    this.sunLight = new THREE.DirectionalLight(
      this.wasmShadersBoot ? 0xffbc68 : this.activeBiome.sunColor,
      this.wasmShadersBoot ? 1.78 : this.activeBiome.sunIntensity
    );
    if (this.wasmShadersBoot) {
      this.sunLight.position.set(34, 15, -24);
    } else {
      this.sunLight.position.set(16, 30, 18);
    }
    this.sunLight.castShadow = this.renderer.shadowMap.enabled;
    this.sunLight.shadow.mapSize.width = shadowSize;
    this.sunLight.shadow.mapSize.height = shadowSize;
    this.sunLight.shadow.camera.left = -SHADOW_HALF_EXTENT;
    this.sunLight.shadow.camera.right = SHADOW_HALF_EXTENT;
    this.sunLight.shadow.camera.top = SHADOW_HALF_EXTENT;
    this.sunLight.shadow.camera.bottom = -SHADOW_HALF_EXTENT;
    this.sunLight.shadow.camera.near = this.wasmShadersBoot ? 4 : 6;
    this.sunLight.shadow.camera.far = this.wasmShadersBoot ? 96 : 72;
    this.sunLight.shadow.bias = this.wasmShadersBoot ? -0.00035 : -0.0006;
    this.sunLight.shadow.normalBias = this.wasmShadersBoot ? 0.02 : 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    if (this.wasmShadersBoot) {
      this.rimLight = new THREE.DirectionalLight(0x93c5fd, 0.36);
      this.rimLight.position.set(-28, 14, 22);
      this.scene.add(this.rimLight);
      this.rtxManager = new RtxShaderWorldManager(this.scene);
    }

    // Procedural voxel texture library (adds tangent normal maps + Physical clearcoat ONLY in Shaders mode)
    this.materials = createVoxelMaterialLibrary(this.wasmShadersBoot ? 4 : 1, this.wasmShadersBoot);

    this.scene.add(this.worldGroup);
    this.scene.add(this.mpGroup);

    // Batched InstancedMesh for clouds (TOP face culled since player is always below clouds!)
    this.cloudMesh = new THREE.InstancedMesh(this.noTopBox, this.cloudMat, MAX_CLOUDS);
    this.cloudMesh.frustumCulled = false;
    this.cloudMesh.castShadow = false;
    this.cloudMesh.receiveShadow = false;
    this.scene.add(this.cloudMesh);
    this.initClouds();

    // Batched InstancedMesh for collectible stars (1 draw call)
    this.starMesh = new THREE.InstancedMesh(this.starGeo, this.starMat, MAX_STARS);
    this.starMesh.frustumCulled = false;
    this.starMesh.castShadow = false;
    this.starMesh.receiveShadow = false;
    this.starMesh.count = 0;
    this.scene.add(this.starMesh);

    // Batched InstancedMesh for voxel particle bursts (1 draw call, compact geometry)
    this.particleMesh = new THREE.InstancedMesh(this.particleGeo, this.particleMat, MAX_PARTICLES);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.castShadow = false;
    this.particleMesh.receiveShadow = false;
    this.scene.add(this.particleMesh);
    this.initParticlePool();

    // Ported Emotecraft / bendy-lib Minecraft rig with Wobbly Life ragdoll physics
    this.playerRig = createEmotecraftRagdollRig();
    this.scene.add(this.playerRig.root);

    // Ground contact shadow blob under player
    this.shadowBlob = new THREE.Mesh(this.shadowBlobGeo, this.shadowBlobMat);
    this.shadowBlob.rotation.x = -Math.PI / 2;
    this.shadowBlob.visible = false;
    this.shadowBlob.castShadow = false;
    this.shadowBlob.receiveShadow = false;
    this.scene.add(this.shadowBlob);

    if (this.wasmShadersBoot && !this.isSoftwareGl) {
      try {
        this.composer = new EffectComposer(this.renderer);
        this.composer.addPass(new RenderPass(this.scene, this.camera));
        this.shaftPass = new ShaderPass(GoldenHourShaftShader);
        this.composer.addPass(this.shaftPass);
        this.composer.addPass(new OutputPass());
      } catch {
        this.composer = null;
        this.shaftPass = null;
      }
    }

    if (!this.isSoftwareGl) {
      try {
        this.renderer.compile(this.scene, this.camera);
      } catch {
        // Non-fatal
      }
    }

    return true;
  }

  private initClouds(): void {
    this.clouds = [];
    _quat.identity();
    for (let i = 0; i < MAX_CLOUDS; i++) {
      const c: CloudEntry = {
        offsetX: Math.round((Math.random() - 0.5) * 140),
        offsetZ: Math.round((Math.random() - 0.5) * 140),
        speed: 0.7 + Math.random() * 1.1,
        y: 26 + Math.round(Math.random() * 9),
        // Authentic Minecraft flat integer-proportion blocky clouds
        w: 8 + Math.round(Math.random() * 2) * 4,
        h: 1,
        d: 4 + Math.round(Math.random() * 2) * 4,
      };
      this.clouds.push(c);
      _posVec.set(c.offsetX, c.y, c.offsetZ);
      _scaleVec.set(c.w, c.h, c.d);
      _matrix.compose(_posVec, _quat, _scaleVec);
      this.cloudMesh.setMatrixAt(i, _matrix);
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
  }

  private initParticlePool(): void {
    this.particles = [];
    _quat.identity();
    _posVec.set(0, -999, 0);
    _matrix.compose(_posVec, _quat, _zeroScale);
    _pColor.setHex(0xffffff);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        life: 0,
        maxLife: 0.5,
        baseScale: 0.14,
        active: false,
      });
      this.particleMesh.setMatrixAt(i, _matrix);
      this.particleMesh.setColorAt(i, _pColor);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private spawnParticles(x: number, y: number, z: number, color: number, count: number, power = 4.2): void {
    if (!this.videoSettings.particles) return;
    _pColor.setHex(color);
    for (let s = 0; s < count; s++) {
      const idx = this.particleCursor;
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      const p = this.particles[idx];
      p.active = true;
      p.life = 0;
      p.maxLife = 0.28 + Math.random() * 0.32;
      p.x = x + (Math.random() - 0.5) * 0.4;
      p.y = y;
      p.z = z + (Math.random() - 0.5) * 0.4;
      p.vx = (Math.random() - 0.5) * power * 1.2;
      p.vy = 1.6 + Math.random() * power;
      p.vz = (Math.random() - 0.5) * power * 1.2;
      p.rx = Math.random() * Math.PI;
      p.ry = Math.random() * Math.PI;
      p.baseScale = 0.11 + Math.random() * 0.11;
      this.particleMesh.setColorAt(idx, _pColor);
    }
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
    this.particlesDirty = true;
  }

  private getCompactBox(w: number, h: number, d: number, cullMask: number): THREE.BufferGeometry {
    const rw = Math.max(0.5, Math.round(w * 2) / 2);
    const rh = Math.max(0.25, Math.round(h * 4) / 4);
    const rd = Math.max(0.5, Math.round(d * 2) / 2);
    const key = `${rw}_${rh}_${rd}_${cullMask}`;
    let geo = this.compactBoxCache.get(key);
    if (!geo) {
      geo = createCompactBoxGeometry(rw, rh, rd, cullMask, true);
      this.compactBoxCache.set(key, geo);
    }
    return geo;
  }

  private clearWorld(): void {
    for (let i = 0; i < this.decors.length; i++) {
      disposeVoxelGroup(this.decors[i].group);
    }
    for (let i = 0; i < this.hubArchGroups.length; i++) {
      disposeVoxelGroup(this.hubArchGroups[i]);
    }
    for (let i = 0; i < this.portalCurtains.length; i++) {
      this.portalCurtains[i].mat.dispose();
    }
    this.hubArchGroups = [];
    this.portalCurtains = [];
    this.hubPortals = [];
    this.rtxManager?.clearWorld();
    while (this.worldGroup.children.length > 0) {
      this.worldGroup.remove(this.worldGroup.children[0]);
    }
    this.clearScaffold();
    if (this.minigameWaterMesh) {
      this.worldGroup.remove(this.minigameWaterMesh);
      this.minigameWaterMesh.geometry.dispose();
      (this.minigameWaterMesh.material as THREE.Material).dispose();
      this.minigameWaterMesh = null;
    }
    this.waterShaderMat = null;
    if (this.activeShark) {
      this.worldGroup.remove(this.activeShark.group);
      this.activeShark.dispose();
      this.activeShark = null;
    }
    if (this.activeIKMonster) {
      this.worldGroup.remove(this.activeIKMonster.group);
      this.activeIKMonster.dispose();
      this.activeIKMonster = null;
    }
    for (let i = 0; i < this.activeCops.length; i++) {
      this.worldGroup.remove(this.activeCops[i].group);
      this.worldGroup.remove(this.activeCops[i].coneMesh);
      this.activeCops[i].dispose();
    }
    this.activeCops = [];
    const disposedOccMats = new Set<THREE.Material>();
    for (let i = 0; i < this.prisonOccluders.length; i++) {
      this.prisonOccluders[i].geometry.dispose();
      const mat = this.prisonOccluders[i].material as THREE.Material;
      if (!disposedOccMats.has(mat)) {
        disposedOccMats.add(mat);
        mat.dispose();
      }
    }
    this.prisonOccluders = [];
    for (let i = 0; i < this.valveEntries.length; i++) {
      this.worldGroup.remove(this.valveEntries[i].visual.group);
      this.valveEntries[i].visual.dispose();
    }
    this.valveEntries = [];
    this.valvesTurned = 0;
    this.exitBarrierBlockId = null;
    this.exitBarrierOpen = false;
    if (this.keycardMesh) {
      this.worldGroup.remove(this.keycardMesh.group);
      this.keycardMesh.dispose();
      this.keycardMesh = null;
    }
    this.keycardPos = null;
    this.hasKeycard = false;
    for (let i = 0; i < this.bedfightsBots.length; i++) {
      this.worldGroup.remove(this.bedfightsBots[i].group);
      this.bedfightsBots[i].dispose();
    }
    this.bedfightsBots = [];
    for (let i = 0; i < this.bedfightsTeams.length; i++) {
      this.worldGroup.remove(this.bedfightsTeams[i].bedMesh.group);
      this.bedfightsTeams[i].bedMesh.dispose();
    }
    this.bedfightsTeams = [];
    if (this.computerTerminal) {
      this.worldGroup.remove(this.computerTerminal.bezelGroup);
      this.computerTerminal.dispose();
      this.computerTerminal = null;
    }
    this.computerFocused = false;
    this.bedfightsResult = 'none';
    this.playerHp = this.playerMaxHp;
    this.playerHitFlash = 0;
    this.playerRespawnInvuln = 0;
    this.attackCooldown = 0;
    if (this.cloudMesh) {
      this.cloudMesh.visible = this.videoSettings.clouds;
    }
    this.activeWaterY = -999;
    this.activeFinishPos = null;
    this.activeSafeZone = null;
    this.activeBarSegments = [];
    this.minigameAlert = null;
    this.minigameOutcome = null;
    this.minigameWinCooldown = 0;
    this.nearComputer = false;
    this.blocks = [];
    this.movingBlocks = [];
    this.crumbleBlocks = [];
    this.nearbyBlocks = [];
    this.stars = [];
    this.starMesh.count = 0;
    this.decors = [];
    // Dispose cached geometries only after removing all meshes referencing them
    this.compactBoxCache.forEach((g) => g.dispose());
    this.compactBoxCache.clear();
  }

  private addChunk(blocks: BlockInstanceData[], stars: StarInstanceData[], decors: DecorSpec[]): void {
    for (const data of blocks) {
      let mesh: THREE.Mesh;
      if (data.isCheckpoint) {
        // Ultra-compact single upward quad seated slightly above island surface (zero Z-fighting)
        mesh = new THREE.Mesh(this.checkpointQuad, this.materials.getMaterial(data.kind));
        mesh.scale.set(data.w, 1, data.d);
        mesh.position.set(data.x, data.y + data.h * 0.5 + 0.015, data.z);
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      } else {
        // Cull permanently hidden faces:
        // - Under-blocks lie flush beneath platforms -> cull top & bottom
        const cullMask = !data.isSolid ? CULL_TOP_BOTTOM : CULL_NONE;
        const geo = this.getCompactBox(data.w, data.h, data.d, cullMask);
        mesh = new THREE.Mesh(geo, this.materials.getMaterial(data.kind));
        mesh.scale.set(data.w * 0.5, data.h * 0.5, data.d * 0.5);
        mesh.position.set(data.x, data.y, data.z);
        mesh.castShadow = data.isSolid && !data.isHazard;
        mesh.receiveShadow = data.isSolid && !data.isHazard;
      }

      mesh.frustumCulled = true;
      const isDynamic = Boolean(data.moveAxis) || data.isCrumble;
      if (!isDynamic) {
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
      }
      this.worldGroup.add(mesh);

      let beacon: THREE.Mesh | undefined;
      if (data.isCheckpoint) {
        beacon = new THREE.Mesh(
          this.beaconGeo,
          data.checkpointActivated ? this.beaconActiveMat : this.beaconIdleMat
        );
        beacon.position.set(data.x, data.y + 8.5, data.z);
        beacon.frustumCulled = true;
        beacon.matrixAutoUpdate = false;
        beacon.updateMatrix();
        this.worldGroup.add(beacon);
      }

      const radius = Math.hypot(data.w, data.h, data.d) * 0.5;
      const entry: ActiveBlockEntry = { data, mesh, beacon, radius };
      this.blocks.push(entry);
      if (data.moveAxis) this.movingBlocks.push(entry);
      if (data.isCrumble) this.crumbleBlocks.push(entry);
    }

    for (const sData of stars) {
      if (this.stars.length < MAX_STARS) {
        this.stars.push(sData);
      }
    }
    this.starMesh.count = this.stars.length;

    for (const dSpec of decors) {
      let group: THREE.Group;
      let radius = 3.5;
      if (dSpec.kind === 'tree') {
        group = createVoxelTree(this.materials, dSpec.biome);
        radius = 4.5;
      } else if (dSpec.kind === 'cactus') {
        group = createVoxelCactus(this.materials);
        radius = 2.5;
      } else if (dSpec.kind === 'pillar') {
        group = createVoxelPillar(this.materials, dSpec.biome);
        radius = 2.5;
      } else if (dSpec.kind === 'lantern') {
        group = createVoxelLantern(this.materials);
        radius = 1.8;
      } else {
        group = createFloatingIsland(this.materials, dSpec.biome);
        radius = 6.8;
      }
      group.position.set(dSpec.x, dSpec.y, dSpec.z);
      freezeStaticGroup(group);
      this.worldGroup.add(group);
      this.decors.push({
        stageIndex: dSpec.stageIndex,
        group,
        x: dSpec.x,
        y: dSpec.y,
        z: dSpec.z,
        radius,
      });
    }

    if (this.rtxManager) {
      this.registerChunkRtxFeatures(blocks, decors);
    }
  }

  private registerChunkRtxFeatures(blocks: BlockInstanceData[], decors: DecorSpec[]): void {
    const rtx = this.rtxManager;
    if (!rtx) return;

    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.kind === 'lantern') {
        const isWideStrip = b.w > 2.2;
        rtx.addAnchor({
          stageIndex: b.stageIndex,
          x: b.x,
          y: b.y,
          z: b.z,
          color: 0xffb84a,
          intensity: isWideStrip ? 2.6 : 2.1,
          distance: isWideStrip ? 18 : 14,
          kind: 'lantern',
          haloScale: isWideStrip ? 2.7 : 1.75,
          haloOpacity: isWideStrip ? 0.32 : 0.38,
        });
      } else if (b.kind === 'magma') {
        rtx.addAnchor({
          stageIndex: b.stageIndex,
          x: b.x,
          y: b.y + b.h * 0.42,
          z: b.z,
          color: 0xff5a12,
          intensity: 2.35,
          distance: 12,
          kind: 'magma',
          haloScale: 2.1,
          haloOpacity: 0.34,
        });
      }
    }

    for (let i = 0; i < decors.length; i++) {
      const d = decors[i];
      if (d.kind === 'lantern') {
        rtx.addAnchor({
          stageIndex: d.stageIndex,
          x: d.x,
          y: d.y + 2.4,
          z: d.z,
          color: 0xffb84a,
          intensity: 2.4,
          distance: 14,
          kind: 'lantern',
          haloScale: 1.9,
          haloOpacity: 0.38,
        });
      }
    }
  }

  private pruneArray<T extends { data: { stageIndex: number } }>(arr: T[], minStage: number): void {
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i].data.stageIndex < minStage) {
        arr.splice(i, 1);
      }
    }
  }

  private pruneBehind(minStage: number): void {
    this.rtxManager?.pruneStageBefore(minStage);
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const entry = this.blocks[i];
      if (entry.data.stageIndex < minStage) {
        this.worldGroup.remove(entry.mesh);
        if (entry.beacon) this.worldGroup.remove(entry.beacon);
        this.blocks.splice(i, 1);
      }
    }
    this.pruneArray(this.movingBlocks, minStage);
    this.pruneArray(this.crumbleBlocks, minStage);

    for (let i = this.stars.length - 1; i >= 0; i--) {
      if (this.stars[i].stageIndex < minStage) {
        this.stars.splice(i, 1);
      }
    }
    this.starMesh.count = this.stars.length;

    for (let i = this.decors.length - 1; i >= 0; i--) {
      const entry = this.decors[i];
      if (entry.stageIndex < minStage) {
        disposeVoxelGroup(entry.group);
        this.worldGroup.remove(entry.group);
        this.decors.splice(i, 1);
      }
    }
  }

  /**
   * Hides blocks, beacons, and scenery that are behind the camera plane or buried beyond fogFar.
   * Complements hardware frustum culling and FrontSide backface culling.
   */
  private updateVisibilityCulling(): void {
    const camX = this.camera.position.x;
    const camY = this.camera.position.y;
    const camZ = this.camera.position.z;
    this.camera.getWorldDirection(_camDir);
    const dxF = _camDir.x;
    const dyF = _camDir.y;
    const dzF = _camDir.z;
    const maxDist = this.videoSettings.renderDistance + 12;

    for (let i = 0; i < this.blocks.length; i++) {
      const entry = this.blocks[i];
      const b = entry.data;
      if (entry.mesh.userData?.isColliderOnly) {
        entry.mesh.visible = false;
        continue;
      }
      if (b.crumbleState === 'fallen' || (this.exitBarrierOpen && b.id === this.exitBarrierBlockId)) {
        entry.mesh.visible = false;
        continue;
      }
      const rx = b.x - camX;
      const ry = b.y - camY;
      const rz = b.z - camZ;
      const forwardDot = rx * dxF + ry * dyF + rz * dzF;
      const pad = entry.radius + 4;
      const farLimit = maxDist + entry.radius;
      const visible =
        forwardDot > -pad &&
        rx * rx + ry * ry + rz * rz < farLimit * farLimit;
      entry.mesh.visible = visible;
      if (entry.beacon) entry.beacon.visible = visible;
    }

    for (let i = 0; i < this.decors.length; i++) {
      const d = this.decors[i];
      const rx = d.x - camX;
      const ry = d.y - camY;
      const rz = d.z - camZ;
      const forwardDot = rx * dxF + ry * dyF + rz * dzF;
      const farLimit = maxDist + d.radius + 8;
      d.group.visible =
        forwardDot > -(d.radius + 6) &&
        rx * rx + ry * ry + rz * rz < farLimit * farLimit;
    }
    for (let i = 0; i < this.hubArchGroups.length; i++) {
      this.hubArchGroups[i].visible = true;
    }
  }

  private createPortalCurtainMaterial(hexColor: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(hexColor) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv;
          float wave1 = sin(p.y * 16.0 - uTime * 3.8 + sin(p.x * 8.0 + uTime * 1.9) * 1.5);
          float wave2 = cos(p.x * 14.0 + uTime * 2.5 + p.y * 6.0);
          float swirl = 0.5 + 0.5 * (wave1 * 0.55 + wave2 * 0.45);
          float edgeX = min(p.x, 1.0 - p.x);
          float edgeY = min(p.y, 1.0 - p.y);
          float edgeGlow = smoothstep(0.28, 0.0, min(edgeX, edgeY));
          vec3 col = mix(uColor * 0.72, mix(uColor, vec3(1.0), 0.55), swirl * 0.6 + edgeGlow * 0.5);
          float alpha = clamp(0.46 + swirl * 0.28 + edgeGlow * 0.26, 0.0, 0.88);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
  }

  public enterHub(): void {
    this.mode = 'hub';
    this.clearWorld();

    const hub = generateHubWorld();
    this.addChunk(hub.blocks, hub.stars, hub.decors);
    this.hubPortals = hub.portals;
    this.hubSpawnPos.set(hub.spawnPos.x, hub.spawnPos.y, hub.spawnPos.z);
    this.leaderboardLabelPos.set(
      hub.leaderboardLabelPos.x,
      hub.leaderboardLabelPos.y,
      hub.leaderboardLabelPos.z
    );
    this.computerPos.set(hub.computerPos.x, hub.computerPos.y, hub.computerPos.z);
    this.computerLabelPos.set(
      hub.computerLabelPos.x,
      hub.computerLabelPos.y,
      hub.computerLabelPos.z
    );
    this.nearComputer = false;
    this.computerFocused = false;

    // Interactive 3D CRT Computer Terminal placed right on the South-East plaza!
    this.computerTerminal = new ComputerTerminal3D({
      onJoinCode: (code, name) => this.joinRoomCode(code, name),
      onJoinPublic: (name) => this.joinPublicMatch(name),
      onStartBotLobby: (name) => this.startBotLobby(name),
      onDisconnect: () => this.disconnectMultiplayer(),
      onExit: () => this.exitComputer(),
    });
    this.computerTerminal.bezelGroup.position.set(
      hub.computerPos.x,
      hub.computerPos.y,
      hub.computerPos.z
    );
    this.computerTerminal.setSnapshot(this.getMultiplayerSnapshot());
    this.worldGroup.add(this.computerTerminal.bezelGroup);

    // Build merged 1x1x1 voxel portal arches (hidden internal faces culled!)
    for (const arch of hub.archCells) {
      const group = buildMergedVoxelGroup(arch.cells, this.materials, true);
      group.position.set(arch.x, arch.y, arch.z);
      if (arch.rotY) group.rotation.y = arch.rotY;
      freezeStaticGroup(group);
      this.worldGroup.add(group);
      this.hubArchGroups.push(group);

      const rotY = arch.rotY ?? 0;
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      // Invisible solid collision blocks for the two side columns (rotated cleanly for side portals!)
      for (const sideX of [-2, 2]) {
        const cx = arch.x + sideX * cosR;
        const cz = arch.z - sideX * sinR;
        const colData: BlockInstanceData = {
          id: Math.round(900000 + arch.x * 10 + arch.z * 3 + sideX),
          stageIndex: 0,
          kind: 'stone',
          x: cx,
          y: arch.y + 2,
          z: cz,
          w: 1,
          h: 5,
          d: 1,
          isSolid: true,
          isHazard: false,
          isBounce: false,
          isSlippery: false,
          isCrumble: false,
          isCheckpoint: false,
          baseX: cx,
          baseY: arch.y + 2,
          baseZ: cz,
          vx: 0,
          vy: 0,
          vz: 0,
          crumbleState: 'idle',
          crumbleTimer: 0,
        };
        const dummy = new THREE.Mesh();
        dummy.visible = false;
        dummy.userData.isColliderOnly = true;
        this.blocks.push({ data: colData, mesh: dummy, radius: 3 });
      }
    }

    // Glowing animated portal curtains framed inside each archway
    for (const portal of hub.portals) {
      const mat = this.createPortalCurtainMaterial(portal.color);
      const curtain = new THREE.Mesh(this.portalCurtainGeo, mat);
      curtain.position.set(portal.x, portal.y, portal.z);
      if (portal.rotY) curtain.rotation.y = portal.rotY;
      curtain.renderOrder = 2;
      this.worldGroup.add(curtain);
      this.portalCurtains.push({ mesh: curtain, mat });

      if (this.rtxManager) {
        this.rtxManager.addAnchor({
          stageIndex: 0,
          x: portal.x,
          y: portal.y,
          z: portal.z,
          color: portal.color,
          intensity: 3.1,
          distance: 14,
          kind: 'portal',
          haloScale: 3.2,
          haloOpacity: 0.28,
        });
      }
    }

    // Shader-only Hub revamp: Mirror-like central Quartz Plaza & CRT terminal aura
    if (this.rtxManager) {
      this.rtxManager.addMirrorFloorOverlay({
        x: 0,
        y: 0.088,
        z: 0,
        width: 10.2,
        depth: 10.2,
        tintColor: 0xe2e8f0,
        mirrorStrength: 0.26,
        isSoftwareGl: this.isSoftwareGl,
      });
      this.rtxManager.addAnchor({
        stageIndex: 0,
        x: hub.computerPos.x,
        y: hub.computerPos.y + 1.9,
        z: hub.computerPos.z + 0.4,
        color: 0x38bdf8,
        intensity: 1.9,
        distance: 10,
        kind: 'portal',
        haloScale: 1.7,
        haloOpacity: 0.24,
      });
    }

    this.stage = 0;
    this.checkpointStage = 0;
    this.checkpointPos.copy(this.hubSpawnPos);
    this.levelSpawnPos.copy(this.hubSpawnPos);
    this.starCombo = 0;
    this.falls = 0;
    this.runTime = 0;
    this.portalCooldown = 0.6;
    this.lastShadowSnapX = Number.NaN;
    this.lastShadowSnapZ = Number.NaN;

    this.activeBiome = getBiomeForStage(0);
    this.lastNotifiedBiomeId = this.activeBiome.id;
    this.curSkyTop.setHex(this.activeBiome.skyTop);
    this.curSkyHorizon.setHex(this.activeBiome.skyHorizon);
    this.curFog.setHex(this.activeBiome.fogColor);

    this.respawnAtCheckpoint(false);
    this.resetBotsToLevelStart(this.levelSpawnPos);
    this.yaw = 0;
    this.pitch = -0.14;
    this.updateCamera(1);
    this.updateVisibilityCulling();
    this.emitPortalLabels();
    this.emitHud();
  }

  public focusComputer(): void {
    if (this.mode !== 'hub' || !this.computerTerminal || this.computerFocused) return;
    this.savedCamMode = this.cameraMode;
    this.savedCamDist = this.cameraDist;
    this.savedYaw = this.yaw;
    this.savedPitch = this.pitch;
    this.computerFocused = true;
    this.cameraMode = 'first';
    this.playerRig.root.visible = false;
    this.keys.clear();
    this.touchJumpHeld = false;
    this.touchSprint = false;
    this.releasePointerLockAndShiftLock();
    this.computerTerminal.setSnapshot(this.getMultiplayerSnapshot());
    this.emitHud();
  }

  public exitComputer(): void {
    if (!this.computerFocused) return;
    this.computerFocused = false;
    this.cameraMode = this.savedCamMode;
    this.cameraDist = this.savedCamDist;
    this.yaw = this.savedYaw;
    this.pitch = this.savedPitch;
    this.playerRig.root.visible = this.cameraMode !== 'first';
    this.emitHud();
  }

  public triggerPortalById(id: PortalId | 'computer' | 'bedfights'): void {
    this.audio.unlock();
    if (id === 'computer') {
      this.focusComputer();
      return;
    }
    if (id === 'seed') {
      this.keys.clear();
      this.touchJumpHeld = false;
      this.touchSprint = false;
      this.releasePointerLockAndShiftLock();
      this.portalCooldown = 1.2;
      this.callbacks.onOpenSeedModal();
      return;
    }
    if (id === 'splash' || id === 'slip' || id === 'prison') {
      this.audio.playCheckpoint();
      this.startMinigame(id);
      return;
    }
    if (
      id === 'bedfights' ||
      id === 'bedfights_solo' ||
      id === 'bedfights_duo' ||
      id === 'bedfights_triplet' ||
      id === 'bedfights_4v4v4'
    ) {
      const variant: BedfightsVariant =
        id === 'bedfights_duo'
          ? 'duo'
          : id === 'bedfights_triplet'
            ? 'triplet'
            : id === 'bedfights_4v4v4'
              ? '4v4v4'
              : 'solo';
      this.audio.playCheckpoint();
      this.startMinigame('bedfights', variant);
      return;
    }
    const nextDiff: Difficulty = id === 'hard' ? 'hard' : 'normal';
    const nextSeed = generateRandomSeed();
    this.audio.playCheckpoint();
    this.rebuildWorld(nextSeed, nextDiff, 'playing');
  }

  public startMinigame(
    game: 'splash' | 'slip' | 'prison' | 'bedfights',
    variant: BedfightsVariant = this.bedfightsVariant
  ): void {
    this.mode = game;
    if (game === 'bedfights') {
      this.bedfightsVariant = variant;
    }
    this.clearWorld();
    this.callbacks.onPortalLabelsUpdate([]);

    const world =
      game === 'splash'
        ? generateDontSplash()
        : game === 'slip'
          ? generateDontSlip()
          : game === 'prison'
            ? generatePrisonEscape()
            : generateBedFights(variant);

    this.addChunk(world.blocks, world.stars, []);
    this.activeFinishPos = world.finishPos;
    this.activeSafeZone = world.safeZone ?? null;
    this.activeBarSegments = world.barSegments ?? [];
    this.exitBarrierBlockId = world.exitBarrier?.blockId ?? null;
    this.exitBarrierOpen = false;

    if (world.waterY !== undefined) {
      this.activeWaterY = world.waterY;
      const waterW = game === 'splash' ? 40 : 240;
      const waterD = game === 'splash' ? 92 : 240;
      const mirrorWater =
        this.rtxManager?.addWaterReflector({
          x: 0,
          y: world.waterY,
          z: -33,
          width: waterW,
          depth: waterD,
          deepColor: game === 'splash' ? 0x0e7490 : 0x081a30,
          shallowColor: game === 'splash' ? 0x22d3ee : 0x1d4ed8,
          opacity: game === 'splash' ? 0.72 : 0.9,
          fresnelBoost: game === 'splash' ? 0.62 : 0.74,
          isSoftwareGl: this.isSoftwareGl,
        }) ?? null;

      if (!mirrorWater) {
        const wGeo = new THREE.PlaneGeometry(waterW, waterD);
        wGeo.rotateX(-Math.PI / 2);
        let wMat: THREE.Material;
        if (this.wasmShadersBoot) {
          const shaderWater = new THREE.ShaderMaterial({
            transparent: true,
            side: THREE.FrontSide,
            uniforms: {
              uTime: { value: 0 },
              uWave: { value: 0 },
              uDeepColor: { value: new THREE.Color(game === 'splash' ? 0x0e7490 : 0x0a1e38) },
              uShallowColor: { value: new THREE.Color(game === 'splash' ? 0x38bdf8 : 0x1d4ed8) },
            },
            vertexShader: `
              varying vec3 vWorldPos;
              void main() {
                vec4 wp = modelMatrix * vec4(position, 1.0);
                vWorldPos = wp.xyz;
                gl_Position = projectionMatrix * viewMatrix * wp;
              }
            `,
            fragmentShader: `
              uniform float uTime;
              uniform float uWave;
              uniform vec3 uDeepColor;
              uniform vec3 uShallowColor;
              varying vec3 vWorldPos;
              void main() {
                float w1 = sin(vWorldPos.x * 1.4 + uTime * 2.4 + uWave);
                float w2 = cos(vWorldPos.z * 1.2 - uTime * 1.9);
                float caustic = smoothstep(0.35, 0.95, 0.5 + 0.25 * (w1 + w2));
                vec3 viewDir = normalize(cameraPosition - vWorldPos);
                float fresnel = pow(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 3.0);
                vec3 baseCol = mix(uDeepColor, uShallowColor, 0.42 + caustic * 0.42);
                vec3 col = mix(baseCol, vec3(0.82, 0.95, 1.0), fresnel * 0.65 + caustic * 0.14);
                gl_FragColor = vec4(col, ${game === 'splash' ? '0.68' : '0.88'});
              }
            `,
          });
          this.waterShaderMat = shaderWater;
          wMat = shaderWater;
        } else {
          wMat = new THREE.MeshLambertMaterial({
            color: game === 'splash' ? 0x22d3ee : 0x0f2b48,
            transparent: true,
            opacity: game === 'splash' ? 0.62 : 0.86,
            side: THREE.FrontSide,
          });
        }
        this.minigameWaterMesh = new THREE.Mesh(wGeo, wMat);
        this.minigameWaterMesh.position.set(0, world.waterY, -33);
        this.worldGroup.add(this.minigameWaterMesh);
      }
    }

    if (game === 'splash' && world.waterY !== undefined) {
      if (this.cloudMesh) this.cloudMesh.visible = false;
      this.activeShark = createLightspeedShark(world.waterY);
      this.worldGroup.add(this.activeShark.group);
      for (const spec of world.valves ?? []) {
        const visual = createValveMesh();
        visual.group.position.set(spec.x, spec.y, spec.z);
        this.worldGroup.add(visual.group);
        this.valveEntries.push({ spec, visual });
        this.rtxManager?.addAnchor({
          stageIndex: 0,
          x: spec.x,
          y: spec.y + 2.2,
          z: spec.z,
          color: 0xf87171,
          intensity: 2.2,
          distance: 11,
          kind: 'portal',
          haloScale: 1.85,
          haloOpacity: 0.34,
        });
      }
      this.rtxManager?.addAnchor({
        stageIndex: 0,
        x: 0,
        y: 1.8,
        z: -81.0,
        color: 0x34d399,
        intensity: 2.8,
        distance: 14,
        kind: 'portal',
        haloScale: 2.8,
        haloOpacity: 0.28,
      });
      this.valvesTurned = 0;
      this.activeBiome = getBiomeForStage(0);
      this.showToast("Poolrooms — Don't Splash", 'Turn all 3 red valves to unlock the Exit Door');
    } else if (game === 'slip') {
      this.activeIKMonster = createIKBarMonster();
      this.worldGroup.add(this.activeIKMonster.group);
      this.activeBiome = getBiomeForStage(2);
      this.showToast("Don't Slip!", 'Walk on thin iron bars — monster spawns if you touch water');
    } else if (game === 'prison') {
      const occMat = new THREE.MeshBasicMaterial({ visible: false });
      for (const box of world.occluderBoxes ?? []) {
        const g = new THREE.BoxGeometry(box.w, box.h, box.d);
        const m = new THREE.Mesh(g, occMat);
        m.position.set(box.x, box.y, box.z);
        m.updateMatrixWorld(true);
        this.worldGroup.add(m);
        this.prisonOccluders.push(m);
      }
      for (const route of world.patrolRoutes ?? []) {
        const cop = createRaycastCop(route);
        this.worldGroup.add(cop.group);
        this.worldGroup.add(cop.coneMesh);
        this.activeCops.push(cop);
      }
      if (world.keycardPos) {
        this.keycardPos = world.keycardPos;
        this.keycardMesh = createKeycardMesh();
        this.keycardMesh.group.position.set(world.keycardPos.x, world.keycardPos.y, world.keycardPos.z);
        this.worldGroup.add(this.keycardMesh.group);
        this.rtxManager?.addAnchor({
          stageIndex: 0,
          x: world.keycardPos.x,
          y: world.keycardPos.y + 0.5,
          z: world.keycardPos.z,
          color: 0x38bdf8,
          intensity: 2.6,
          distance: 12,
          kind: 'portal',
          haloScale: 2.0,
          haloOpacity: 0.36,
        });
      }
      this.rtxManager?.addAnchor({
        stageIndex: 0,
        x: 0,
        y: 1.5,
        z: -46.8,
        color: 0x22c55e,
        intensity: 2.8,
        distance: 14,
        kind: 'portal',
        haloScale: 2.6,
        haloOpacity: 0.28,
      });
      this.hasKeycard = false;
      this.activeBiome = getBiomeForStage(4);
      this.showToast('Max Security Prison', 'Grab the East Wing Keycard & escape past 2 cops');
    } else if (game === 'bedfights') {
      this.bedfightsVoidY = world.voidY ?? -13.5;
      this.bedfightsResult = 'none';
      this.playerHp = this.playerMaxHp;
      this.playerHitFlash = 0;
      this.playerRespawnInvuln = 0.8;

      const friendlyNames = ['SkyBot', 'VoxelAce', 'BlockPro'];
      const teams = world.bedfightsTeams ?? [];
      for (const tc of teams) {
        const bedMesh = createVoxelBedMesh(tc.team);
        bedMesh.group.position.set(tc.bedPos.x, tc.bedPos.y, tc.bedPos.z);
        this.worldGroup.add(bedMesh.group);
        this.bedfightsTeams.push({
          team: tc.team,
          bedPos: tc.bedPos,
          spawnPos: tc.spawnPos,
          bedHp: 3,
          bedMesh,
        });

        this.rtxManager?.addAnchor({
          stageIndex: 0,
          x: tc.bedPos.x,
          y: tc.bedPos.y + 1.25,
          z: tc.bedPos.z,
          color: tc.team === 'blue' ? 0x3b82f6 : tc.team === 'red' ? 0xef4444 : 0x22c55e,
          intensity: 2.9,
          distance: 13,
          kind: 'bed',
          haloScale: 2.4,
          haloOpacity: 0.34,
        });

        for (let b = 0; b < tc.botCount; b++) {
          const bName =
            tc.team === 'blue'
              ? friendlyNames[b] ?? `BlueBot${b + 1}`
              : tc.team === 'green'
                ? `Green${b + 1}`
                : `Red${b + 1}`;
          const bot = createBedfightsBot(
            `bf-${tc.team}-${b}`,
            bName,
            tc.team,
            tc.spawnPos,
            b
          );
          this.worldGroup.add(bot.group);
          this.bedfightsBots.push(bot);
        }
      }

      const modeTitle =
        variant === '4v4v4'
          ? 'BedFights 4v4v4'
          : variant === 'triplet'
            ? 'BedFights Triplet (3v3)'
            : variant === 'duo'
              ? 'BedFights Duo (2v2)'
              : 'BedFights Solo (1v1)';
      this.activeBiome = getBiomeForStage(1);
      this.showToast(modeTitle, 'Left-Click / F to fight & break enemy beds!');
    }

    this.stage = 0;
    this.checkpointStage = 0;
    this.checkpointPos.set(world.spawnPos.x, world.spawnPos.y, world.spawnPos.z);
    this.levelSpawnPos.set(world.spawnPos.x, world.spawnPos.y, world.spawnPos.z);
    this.collectedStars = 0;
    this.starCombo = 0;
    this.falls = 0;
    this.runTime = 0;
    this.runTainted = this.cheatSettings.enabled;
    this.minigameAlert = null;
    this.minigameWinCooldown = 0;
    this.curSkyTop.setHex(this.activeBiome.skyTop);
    this.curSkyHorizon.setHex(this.activeBiome.skyHorizon);
    this.curFog.setHex(this.activeBiome.fogColor);

    this.respawnAtCheckpoint(false);
    this.resetBotsToLevelStart(this.levelSpawnPos);
    this.yaw = 0;
    this.pitch = -0.18;
    this.updateCamera(1);
    this.updateVisibilityCulling();
    this.emitHud();
  }

  public rebuildWorld(seed: string, difficulty: Difficulty, nextMode: GameMode): void {
    if (nextMode === 'hub') {
      this.seed = seed.trim() || this.seed;
      this.difficulty = difficulty;
      this.enterHub();
      return;
    }

    this.seed = seed.trim() || 'emerald-sky-412';
    this.difficulty = difficulty;
    this.mode = nextMode;

    this.clearWorld();
    this.callbacks.onPortalLabelsUpdate([]);
    this.generator = new ObbyGenerator(this.seed, this.difficulty);
    const startChunk = this.generator.generateStart();
    this.addChunk(startChunk.blocks, startChunk.stars, startChunk.decors);

    this.stage = 0;
    this.checkpointStage = 0;
    this.checkpointPos.set(0, 0.25, 0.6);
    this.levelSpawnPos.set(0, 0.25, 0.6);
    this.collectedStars = 0;
    this.starCombo = 0;
    this.falls = 0;
    this.runTime = 0;
    this.runTainted = this.cheatSettings.enabled;
    this.toast = null;
    this.toastTimer = 0;
    this.lastShadowSnapX = Number.NaN;
    this.lastShadowSnapZ = Number.NaN;

    this.activeBiome = getBiomeForStage(0);
    this.lastNotifiedBiomeId = this.activeBiome.id;
    this.curSkyTop.setHex(this.activeBiome.skyTop);
    this.curSkyHorizon.setHex(this.activeBiome.skyHorizon);
    this.curFog.setHex(this.activeBiome.fogColor);

    this.respawnAtCheckpoint(false);
    this.resetBotsToLevelStart(this.levelSpawnPos);
    this.yaw = 0;
    this.pitch = -0.22;
    this.updateCamera(1);
    this.updateVisibilityCulling();
    this.emitHud();
  }

  public startGame(seed: string, difficulty: Difficulty): void {
    this.audio.unlock();
    this.rebuildWorld(seed, difficulty, 'playing');
    if (this.cameraMode === 'first' || this.shiftLockToggled) {
      this.tryRequestPointerLock();
    }
  }

  public applyVideoSettings(settings: VideoSettings): void {
    this.videoSettings = { ...settings };
    if (!this.renderer) return;

    const dpr = this.isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio || 1, 1.5) * settings.resolutionScale;
    const clampedDpr = Math.max(0.5, Math.min(2.0, dpr));
    this.renderer.setPixelRatio(clampedDpr);
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.composer?.setPixelRatio(clampedDpr);
    this.composer?.setSize(w, h);

    const maxTexSize = Number(this.renderer.getContext().getParameter(this.renderer.getContext().MAX_TEXTURE_SIZE) || 1024);
    const allowShadows = !this.isSoftwareGl && maxTexSize >= 1024 && settings.shadows;
    this.renderer.shadowMap.enabled = allowShadows;
    this.sunLight.castShadow = allowShadows;
    this.renderer.shadowMap.needsUpdate = true;

    this.cloudMesh.visible = settings.clouds;
    this.particleMesh.visible = settings.particles;

    if (settings.fogEnabled) {
      this.activeFog.color.copy(this.curFog);
      this.activeFog.far = settings.renderDistance;
      this.activeFog.near = Math.max(12, settings.renderDistance * 0.32);
      this.scene.fog = this.activeFog;
    } else {
      this.scene.fog = null;
    }

    this.camera.far = Math.max(140, settings.renderDistance + 75);
    this.camera.fov = settings.fov;
    this.camera.updateProjectionMatrix();
    this.updateVisibilityCulling();
    this.emitHud();
  }

  public applyCosmeticSettings(settings: CosmeticSettings): void {
    this.cosmeticSettings = { ...settings };
    this.playerRig?.applyCosmetics(settings);
  }

  public applyCheatSettings(settings: CheatSettings): void {
    const wasEnabled = this.cheatSettings.enabled;
    this.cheatSettings = { ...settings };
    if (settings.enabled && !wasEnabled && this.mode !== 'hub') {
      this.runTainted = true;
      this.showToast('Cheats Enabled', 'Best score paused for this run');
    }
    if (!settings.enabled || !settings.scaffold) {
      this.clearScaffold();
    }
    this.emitHud();
  }

  public clearScaffold(): void {
    for (let i = 0; i < this.scaffoldEntries.length; i++) {
      this.worldGroup.remove(this.scaffoldEntries[i].mesh);
    }
    this.scaffoldEntries.length = 0;
  }

  public skipToNextBlock(): void {
    if (!this.cheatSettings.enabled || this.mode === 'hub') return;
    let best: BlockInstanceData | null = null;
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i].data;
      if (!b.isSolid || b.isHazard || b.crumbleState === 'fallen') continue;
      if (b.stageIndex > this.stage && (!best || b.stageIndex < best.stageIndex)) {
        best = b;
      }
    }
    if (!best) return;
    this.runTainted = true;
    this.pos.set(best.x, best.y + best.h * 0.5 + 0.35, best.z);
    this.vel.set(0, 0, 0);
    this.stage = best.stageIndex;
    this.spawnParticles(this.pos.x, this.pos.y + 0.4, this.pos.z, 0xd0bcff, 12, 4.5);
    this.showToast('Skipped Forward', `Block ${best.stageIndex}`);
    this.emitHud();
  }

  public teleportToNextCheckpoint(): void {
    if (!this.cheatSettings.enabled || this.mode === 'hub') return;
    let best: ActiveBlockEntry | null = null;
    for (let i = 0; i < this.blocks.length; i++) {
      const entry = this.blocks[i];
      const b = entry.data;
      if (b.isCheckpoint && b.stageIndex > this.checkpointStage) {
        if (!best || b.stageIndex < best.data.stageIndex) best = entry;
      }
    }
    if (!best) {
      const more = this.generator.generateUntil(this.stage + 30);
      this.addChunk(more.blocks, more.stars, more.decors);
      for (let i = 0; i < this.blocks.length; i++) {
        const entry = this.blocks[i];
        const b = entry.data;
        if (b.isCheckpoint && b.stageIndex > this.checkpointStage) {
          if (!best || b.stageIndex < best.data.stageIndex) best = entry;
        }
      }
    }
    if (!best) return;
    const b = best.data;
    this.runTainted = true;
    b.checkpointActivated = true;
    this.checkpointStage = b.stageIndex;
    this.checkpointPos.set(b.x, b.y + b.h * 0.5 + 0.25, b.z);
    if (best.beacon) best.beacon.material = this.beaconActiveMat;
    this.pos.copy(this.checkpointPos);
    this.vel.set(0, 0, 0);
    this.stage = Math.max(this.stage, b.stageIndex);
    this.spawnParticles(this.pos.x, this.pos.y + 0.5, this.pos.z, 0xd0bcff, 16, 5.2);
    this.showToast('Warped to Checkpoint', `Block ${b.stageIndex}`);
    this.emitHud();
  }

  public setMenuOpen(open: boolean): void {
    this.menuOpen = open;
    if (open) {
      this.keys.clear();
      this.touchJumpHeld = false;
      this.touchSprint = false;
      this.releasePointerLockAndShiftLock();
    } else if (this.mode === 'paused') {
      this.mode = 'playing';
    }
    this.emitHud();
  }

  public setChatOpen(open: boolean): void {
    this.chatOpen = open;
    if (open) {
      this.keys.clear();
      this.touchMove.x = 0;
      this.touchMove.z = 0;
      this.touchJumpHeld = false;
      this.touchSprint = false;
      this.activeLookTouchId = null;
      this.isDraggingLook = false;
      this.releasePointerLockAndShiftLock();
      this.emitHud();
    }
  }

  public sendChatMessage(rawText: string): boolean {
    const text = rawText.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 180);
    if (!text) return false;
    if (
      this.ws &&
      this.ws.readyState === WebSocket.OPEN &&
      (this.mpMode === 'code' || this.mpMode === 'public')
    ) {
      this.ws.send(JSON.stringify({ type: 'chat:send', text }));
      return true;
    }
    return false;
  }

  public setPaused(paused: boolean): void {
    if (this.mode === 'hub') {
      if (paused) this.releasePointerLockAndShiftLock();
      return;
    }
    this.mode = paused ? 'paused' : 'playing';
    if (paused) {
      this.releasePointerLockAndShiftLock();
    }
    this.keys.clear();
    this.activeLookTouchId = null;
    this.emitHud();
  }

  public toggleCameraMode(): void {
    // Cycle: Back 3rd-person -> Front face selfie view -> 1st-person!
    if (this.cameraMode === 'third') {
      this.cameraMode = 'front';
      if (this.cameraDist < 1.2) this.cameraDist = 5.2;
    } else if (this.cameraMode === 'front') {
      this.cameraMode = 'first';
    } else {
      this.cameraMode = 'third';
      if (this.cameraDist < 1.2) this.cameraDist = 6.2;
    }
    this.playerRig.root.visible = this.cameraMode !== 'first';
    if (this.cameraMode === 'first') {
      this.tryRequestPointerLock();
    } else if (!this.isShiftLockActive() && document.pointerLockElement === this.renderer?.domElement) {
      document.exitPointerLock?.();
    }
    this.emitHud();
  }

  public toggleShiftLock(): void {
    this.shiftLockToggled = !this.shiftLockToggled;
    if (this.shiftLockToggled) {
      this.tryRequestPointerLock(true);
    } else if (!this.rightMouseDown && this.cameraMode !== 'first') {
      if (document.pointerLockElement === this.renderer?.domElement) {
        document.exitPointerLock?.();
      }
    }
    this.emitHud();
  }

  private isShiftLockActive(): boolean {
    return (
      this.mode !== 'paused' &&
      this.cameraMode === 'third' &&
      (this.rightMouseDown || this.shiftLockToggled)
    );
  }

  private releasePointerLockAndShiftLock(): void {
    this.rightMouseDown = false;
    this.shiftLockToggled = false;
    this.isDraggingLook = false;
    if (document.pointerLockElement === this.renderer?.domElement) {
      document.exitPointerLock?.();
    }
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
  }

  public setTouchMove(x: number, z: number): void {
    this.touchMove.x = x;
    this.touchMove.z = z;
  }

  public setTouchSprint(sprint: boolean): void {
    this.touchSprint = sprint;
  }

  public setTouchJump(held: boolean): void {
    if (held) {
      this.audio.unlock();
      this.jumpBufferTimer = PLAYER_PHYSICS.jumpBuffer;
    }
    this.touchJumpHeld = held;
  }

  public resetToCheckpoint(): void {
    this.respawnAtCheckpoint(true);
    if (this.mode === 'paused') {
      this.mode = 'playing';
    }
    this.emitHud();
  }

  private tryRequestPointerLock(force = false): void {
    if (this.isSoftwareGl || this.mode === 'paused') return;
    if (!force && this.cameraMode !== 'first' && !this.isShiftLockActive()) return;
    try {
      const p = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Fallback mouse delta tracking remains active automatically
    }
  }

  private showToast(title: string, subtitle?: string): void {
    this.toast = { id: this.toastId++, title, subtitle };
    this.toastTimer = 2.6;
    this.emitHud();
  }

  private respawnAtCheckpoint(playFx: boolean): void {
    this.pos.copy(this.checkpointPos);
    this.vel.set(0, 0, 0);
    this.grounded = false;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.standingBlock = null;
    this.starCombo = 0;
    this.playerRig.root.position.copy(this.pos);
    this.playerRig.root.visible = this.cameraMode !== 'first';

    for (const entry of this.crumbleBlocks) {
      if (entry.data.crumbleState !== 'idle') {
        entry.data.crumbleState = 'idle';
        entry.data.crumbleTimer = 0;
        entry.data.x = entry.data.baseX;
        entry.data.y = entry.data.baseY;
        entry.data.z = entry.data.baseZ;
        entry.mesh.position.set(entry.data.x, entry.data.y, entry.data.z);
        entry.mesh.visible = true;
      }
    }

    if (playFx) {
      this.spawnParticles(this.pos.x, this.pos.y + 0.8, this.pos.z, 0x34d399, 12, 4.5);
    }
  }

  private getMultiplayerSnapshot() {
    return {
      mode: this.mpMode,
      room: this.mpRoom,
      count: 1 + this.remoteAvatars.size,
      selfName: this.mpSelfName,
      peers: Array.from(this.remoteAvatars.values()).map((a) => ({
        id: a.id,
        name: a.name,
        color: a.color,
        isBot: a.isBot,
      })),
      error: this.mpError,
    };
  }

  private emitHud(): void {
    const mpSnap = this.getMultiplayerSnapshot();
    this.computerTerminal?.setSnapshot(mpSnap);
    this.callbacks.onHudUpdate({
      mode: this.mode,
      bedfightsVariant: this.bedfightsVariant,
      stage: this.stage,
      bestStage: this.bestStage,
      checkpointStage: this.checkpointStage,
      stars: this.collectedStars + this.totalHubStars,
      falls: this.falls,
      elapsedSeconds: this.runTime,
      biomeName:
        this.mode === 'hub'
          ? 'Sky Lobby'
          : this.mode === 'splash'
            ? 'Poolrooms'
            : this.mode === 'slip'
              ? "Don't Slip"
              : this.mode === 'prison'
                ? 'Max Security Prison'
                : this.mode === 'bedfights'
                  ? `BedFights ${this.bedfightsVariant.toUpperCase()}`
                  : this.activeBiome.name,
      biomeId: this.activeBiome.id,
      seed: this.seed,
      difficulty: this.difficulty,
      cameraMode: this.cameraMode,
      cameraStyle: this.videoSettings.cameraStyle,
      muted: this.audio.isMuted(),
      pointerLocked: this.pointerLocked,
      shiftLockActive: this.isShiftLockActive(),
      isSprinting:
        this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint,
      fps: this.currentFps,
      cheatsEnabled: this.cheatSettings.enabled,
      runTainted: this.runTainted,
      playerHp: Math.round(this.playerHp),
      playerMaxHp: this.playerMaxHp,
      minigameAlert: this.minigameAlert,
      minigameOutcome: this.minigameOutcome,
      nearComputer: this.nearComputer,
      computerFocused: this.computerFocused,
      wasmShadersActive: this.wasmShadersBoot,
      multiplayer: mpSnap,
      chatMessages: this.chatMessages,
      toast: this.toast,
    });
  }

  private emitPortalLabels(): void {
    if (!this.camera || !this.renderer) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = rect.width || window.innerWidth;
    const h = rect.height || window.innerHeight;
    const out: HubLabelAnchor[] = [];

    if (this.mode === 'hub') {
      for (const p of this.hubPortals) {
        _projVec.set(p.labelX, p.labelY, p.labelZ);
        _projVec.project(this.camera);
        const dist = this.camera.position.distanceTo(
          _posVec.set(p.labelX, p.labelY, p.labelZ)
        );
        const visible =
          _projVec.z >= -1 &&
          _projVec.z <= 1 &&
          Math.abs(_projVec.x) <= 1.08 &&
          Math.abs(_projVec.y) <= 1.08 &&
          dist < 56;
        out.push({
          id: p.id,
          title: p.title,
          subtitle: p.subtitle,
          color: `#${p.color.toString(16).padStart(6, '0')}`,
          x: (_projVec.x * 0.5 + 0.5) * w,
          y: (-_projVec.y * 0.5 + 0.5) * h,
          visible,
        });
      }

      // Floating Leaderboard hologram above the west quartz/gold pedestal
      _projVec.copy(this.leaderboardLabelPos);
      _projVec.project(this.camera);
      const lbDist = this.camera.position.distanceTo(this.leaderboardLabelPos);
      out.push({
        id: 'leaderboard',
        title: 'TOP STATS',
        subtitle: `Best Block ${this.bestStage}`,
        color: '#fbbf24',
        x: (_projVec.x * 0.5 + 0.5) * w,
        y: (-_projVec.y * 0.5 + 0.5) * h,
        visible:
          _projVec.z >= -1 &&
          _projVec.z <= 1 &&
          Math.abs(_projVec.x) <= 1.08 &&
          Math.abs(_projVec.y) <= 1.08 &&
          lbDist < 42,
      });

      // Floating Gorilla Tag Computer Terminal label above east desk
      _projVec.copy(this.computerLabelPos);
      _projVec.project(this.camera);
      const pcDist = this.camera.position.distanceTo(this.computerLabelPos);
      out.push({
        id: 'computer',
        title: 'COMPUTER',
        subtitle:
          this.mpMode === 'offline'
            ? 'Press E · Rooms & Bots'
            : this.mpMode === 'bots'
              ? `Bot Lobby (${1 + this.remoteAvatars.size})`
              : `${this.mpRoom} (${1 + this.remoteAvatars.size})`,
        color: '#4ade80',
        x: (_projVec.x * 0.5 + 0.5) * w,
        y: (-_projVec.y * 0.5 + 0.5) * h,
        visible:
          _projVec.z >= -1 &&
          _projVec.z <= 1 &&
          Math.abs(_projVec.x) <= 1.08 &&
          Math.abs(_projVec.y) <= 1.08 &&
          pcDist < 46,
      });
    }

    // Floating nametags for BedFights team bots
    if (this.mode === 'bedfights') {
      for (const bot of this.bedfightsBots) {
        if (!bot.alive) continue;
        _projVec.set(bot.pos.x, bot.pos.y + 2.25, bot.pos.z);
        _projVec.project(this.camera);
        const dist = this.camera.position.distanceTo(bot.pos);
        if (
          _projVec.z >= -1 &&
          _projVec.z <= 1 &&
          Math.abs(_projVec.x) <= 1.05 &&
          Math.abs(_projVec.y) <= 1.05 &&
          dist < 56
        ) {
          out.push({
            id: `bf-${bot.id}`,
            title: `${bot.name} · ${Math.round(bot.hp)} HP`,
            subtitle: '',
            color: bot.color,
            x: (_projVec.x * 0.5 + 0.5) * w,
            y: (-_projVec.y * 0.5 + 0.5) * h,
            visible: true,
            isNametag: true,
          });
        }
      }
    }

    // Floating nametags for remote multiplayer players & Bot Lobby CPU rigs
    this.remoteAvatars.forEach((avatar) => {
      if (!avatar.rig.root.visible) return;
      _projVec.set(avatar.curPos.x, avatar.curPos.y + 2.25, avatar.curPos.z);
      _projVec.project(this.camera);
      const dist = this.camera.position.distanceTo(avatar.curPos);
      if (
        _projVec.z >= -1 &&
        _projVec.z <= 1 &&
        Math.abs(_projVec.x) <= 1.05 &&
        Math.abs(_projVec.y) <= 1.05 &&
        dist < 52
      ) {
        out.push({
          id: `peer-${avatar.id}`,
          title: avatar.isBot ? `${avatar.name} [CPU]` : avatar.name,
          subtitle: '',
          color: avatar.color,
          x: (_projVec.x * 0.5 + 0.5) * w,
          y: (-_projVec.y * 0.5 + 0.5) * h,
          visible: true,
          isNametag: true,
        });
      }
    });

    this.callbacks.onPortalLabelsUpdate(this.computerFocused ? [] : out);
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('mousedown', this.onMouseDown);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    dom.addEventListener('touchstart', this.onTouchStart, { passive: false });
    dom.addEventListener('touchmove', this.onTouchMove, { passive: false });
    dom.addEventListener('touchend', this.onTouchEnd, { passive: false });
    dom.addEventListener('touchcancel', this.onTouchEnd, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);
    dom.addEventListener('webglcontextlost', this.onContextLost, false);
  }

  private onWheel = (e: WheelEvent): void => {
    if (this.mode === 'paused' || this.menuOpen || this.chatOpen) return;
    e.preventDefault();
    const nextDist = THREE.MathUtils.clamp(this.cameraDist + e.deltaY * 0.0085, 0.5, 18.0);
    this.cameraDist = nextDist;
    if (nextDist <= 0.85 && this.cameraMode !== 'first') {
      this.cameraMode = 'first';
      this.playerRig.root.visible = false;
      this.emitHud();
    } else if (nextDist > 0.85 && this.cameraMode === 'first') {
      this.cameraMode = 'third';
      this.playerRig.root.visible = true;
      this.emitHud();
    }
  };

  private onWindowBlur = (): void => {
    this.keys.clear();
    this.touchMove.x = 0;
    this.touchMove.z = 0;
    this.touchJumpHeld = false;
    this.touchSprint = false;
    this.activeLookTouchId = null;
    this.isDraggingLook = false;
    this.rightMouseDown = false;
  };

  private onResize = (): void => {
    if (this.disposed || !this.renderer) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    const dpr = this.isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio || 1, 1.5) * this.videoSettings.resolutionScale;
    const clampedDpr = Math.max(0.5, Math.min(2.0, dpr));
    this.renderer.setPixelRatio(clampedDpr);
    this.composer?.setPixelRatio(clampedDpr);
    this.composer?.setSize(w, h);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    this.audio.unlock();
    const code = e.code;

    if (this.menuOpen || this.chatOpen) {
      return;
    }

    // Forward typing straight into the 3D in-world CRT Computer screen!
    if (this.computerFocused && this.computerTerminal) {
      this.computerTerminal.handleKeyDown(e);
      return;
    }

    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    this.keys.add(code);

    if (code === 'Space' && this.mode !== 'paused') {
      this.jumpBufferTimer = PLAYER_PHYSICS.jumpBuffer;
    } else if (code === 'KeyV' || code === 'F5') {
      e.preventDefault();
      this.toggleCameraMode();
    } else if (code === 'KeyE' && this.mode === 'hub' && this.nearComputer) {
      e.preventDefault();
      this.focusComputer();
    } else if (code === 'KeyF' && this.mode === 'bedfights') {
      this.performBedfightsAttack();
    } else if (code === 'KeyR' && this.mode !== 'paused') {
      if (this.mode === 'bedfights') {
        this.startMinigame('bedfights', this.bedfightsVariant);
      } else {
        this.resetToCheckpoint();
      }
    } else if (code === 'KeyM') {
      this.toggleMute();
    } else if (code === 'Escape' && this.shiftLockToggled) {
      this.releasePointerLockAndShiftLock();
      this.emitHud();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onPointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.renderer?.domElement;
    // If browser unlocked pointer via Escape while persistent ShiftLock was toggled on, turn it off cleanly
    if (!locked && this.pointerLocked && !this.rightMouseDown && this.shiftLockToggled) {
      this.shiftLockToggled = false;
    }
    this.pointerLocked = locked;
    this.emitHud();
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (performance.now() - this.lastTouchTime < 650) return;
    if (this.mode === 'paused' || this.menuOpen || this.chatOpen) return;
    this.audio.unlock();
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    // Raycast directly onto the 3D CRT Computer Monitor when left-clicking in the Hub!
    if (e.button === 0 && this.mode === 'hub' && this.computerTerminal) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.screenNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      this.screenRaycaster.setFromCamera(this.screenNdc, this.camera);
      const hits = this.screenRaycaster.intersectObject(this.computerTerminal.screenMesh, false);
      if (hits.length > 0 && hits[0].uv) {
        if (!this.computerFocused) {
          this.focusComputer();
        } else {
          this.computerTerminal.handleClickUV(hits[0].uv);
          this.audio.playStep('stone');
        }
        return;
      }
      if (this.computerFocused) return;
    }

    if (e.button === 2) {
      if (this.computerFocused) {
        this.exitComputer();
        return;
      }
      this.rightMouseDown = true;
      this.rightDownTime = performance.now();
      this.rightDownMoved = 0;
      this.tryRequestPointerLock(true);
      this.emitHud();
      return;
    }

    if (e.button === 0) {
      this.isDraggingLook = true;
      if (this.mode === 'bedfights') {
        this.performBedfightsAttack();
      }
      if ((this.cameraMode === 'first' || this.shiftLockToggled) && !this.pointerLocked) {
        this.tryRequestPointerLock(true);
      }
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (performance.now() - this.lastTouchTime < 650) return;
    if (this.mode === 'paused' || this.menuOpen || this.chatOpen || this.computerFocused) return;
    const sensitivity = this.cameraMode === 'first' ? 0.0026 : 0.0036;
    let dx = 0;
    let dy = 0;
    let active = false;

    if (this.pointerLocked) {
      dx = e.movementX;
      dy = e.movementY;
      active = true;
    } else if (this.rightMouseDown || this.isDraggingLook || this.shiftLockToggled) {
      dx = e.clientX - this.lastPointerX;
      dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      active = true;
    }

    if (!active) return;

    if (this.rightMouseDown) {
      this.rightDownMoved += Math.abs(dx) + Math.abs(dy);
    }

    this.lastUserOrbitTime = this.elapsed;
    this.yaw -= dx * sensitivity;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - dy * sensitivity,
      this.cameraMode === 'first' ? -1.32 : -1.15,
      this.cameraMode === 'first' ? 1.25 : 0.72
    );
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (performance.now() - this.lastTouchTime < 650) return;
    if (e.button === 2 && this.rightMouseDown) {
      const heldMs = performance.now() - this.rightDownTime;
      const wasTap = heldMs < 240 && this.rightDownMoved < 8;
      this.rightMouseDown = false;

      if (wasTap) {
        // Quick right-click toggles persistent ShiftLock ON/OFF
        this.shiftLockToggled = !this.shiftLockToggled;
        if (this.shiftLockToggled) {
          this.tryRequestPointerLock(true);
        } else if (this.cameraMode !== 'first' && document.pointerLockElement === this.renderer?.domElement) {
          document.exitPointerLock?.();
        }
      } else if (!this.shiftLockToggled && this.cameraMode !== 'first') {
        // Released hold-to-lock right-click -> unlock cursor like Roblox!
        if (document.pointerLockElement === this.renderer?.domElement) {
          document.exitPointerLock?.();
        }
      }
      this.emitHud();
      return;
    }

    if (e.button === 0) {
      this.isDraggingLook = false;
    }
  };

  private onTouchStart = (e: TouchEvent): void => {
    this.lastTouchTime = performance.now();
    if (e.cancelable) e.preventDefault();
    if (this.mode === 'paused' || this.menuOpen || this.chatOpen) return;
    this.audio.unlock();

    if (e.changedTouches.length === 0) return;
    const t = e.changedTouches[0];

    if (this.mode === 'hub' && this.computerTerminal) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.screenNdc.set(
        ((t.clientX - rect.left) / rect.width) * 2 - 1,
        -((t.clientY - rect.top) / rect.height) * 2 + 1
      );
      this.screenRaycaster.setFromCamera(this.screenNdc, this.camera);
      const hits = this.screenRaycaster.intersectObject(this.computerTerminal.screenMesh, false);
      if (hits.length > 0 && hits[0].uv) {
        if (!this.computerFocused) {
          this.focusComputer();
        } else {
          this.computerTerminal.handleClickUV(hits[0].uv);
          this.audio.playStep('stone');
        }
        return;
      }
      if (this.computerFocused) return;
    }

    if (this.computerFocused) return;

    if (this.activeLookTouchId === null) {
      this.activeLookTouchId = t.identifier;
      this.lastPointerX = t.clientX;
      this.lastPointerY = t.clientY;
    }
  };

  private onTouchMove = (e: TouchEvent): void => {
    this.lastTouchTime = performance.now();
    if (e.cancelable) e.preventDefault();
    if (
      this.mode === 'paused' ||
      this.menuOpen ||
      this.chatOpen ||
      this.computerFocused ||
      this.activeLookTouchId === null
    ) {
      return;
    }
    const sensitivity = this.cameraMode === 'first' ? 0.0046 : 0.0052;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.activeLookTouchId) {
        const dx = t.clientX - this.lastPointerX;
        const dy = t.clientY - this.lastPointerY;
        this.lastPointerX = t.clientX;
        this.lastPointerY = t.clientY;
        if (Math.abs(dx) < 160 && Math.abs(dy) < 160) {
          this.lastUserOrbitTime = this.elapsed;
          this.yaw -= dx * sensitivity;
          this.pitch = THREE.MathUtils.clamp(
            this.pitch - dy * (sensitivity * 0.85),
            this.cameraMode === 'first' ? -1.32 : -1.15,
            this.cameraMode === 'first' ? 1.25 : 0.72
          );
        }
      }
    }
  };

  private onTouchEnd = (e: TouchEvent): void => {
    this.lastTouchTime = performance.now();
    if (e.cancelable) e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.activeLookTouchId) {
        this.activeLookTouchId = null;
      }
    }
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.timerId);
    this.callbacks.onWebglError('Graphics context was lost. Please refresh the page.');
  };

  private afterDraw(cb: () => void): void {
    try {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        this.timerId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        try {
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            this.timerId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            this.timerId = window.setTimeout(cb, 80);
          }
        } catch {
          this.timerId = window.setTimeout(cb, 80);
        }
      };
      this.timerId = window.setTimeout(poll, 5);
    } catch {
      this.timerId = window.setTimeout(cb, 80);
    }
  }

  private tick = (): void => {
    if (this.disposed || !this.renderer) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;

    this.fpsAccumTime += rawDt;
    this.fpsFrameCount += 1;
    if (this.fpsAccumTime >= 0.5) {
      this.currentFps = Math.max(1, Math.round(this.fpsFrameCount / this.fpsAccumTime));
      this.fpsAccumTime = 0;
      this.fpsFrameCount = 0;
    }

    if (this.mode !== 'paused' && !this.menuOpen) {
      this.updateWorldAnimations(dt);
    }

    const isActiveMode =
      this.mode === 'playing' ||
      this.mode === 'hub' ||
      this.mode === 'splash' ||
      this.mode === 'slip' ||
      this.mode === 'prison' ||
      this.mode === 'bedfights';

    if (isActiveMode && !this.menuOpen) {
      if (this.mode !== 'hub') this.runTime += dt;
      this.updatePhysics(dt);
      this.updateCamera(dt);
    } else if (this.menuOpen) {
      // Keep idle blinking & cape breeze alive while browsing Lunar Client cosmetics/skins!
      this.playerRig.updateIdle(this.elapsed);
      for (let i = 0; i < this.portalCurtains.length; i++) {
        this.portalCurtains[i].mat.uniforms.uTime.value = this.elapsed;
      }
    }

    if (this.mode !== 'paused' && !this.menuOpen) {
      for (let i = 0; i < this.portalCurtains.length; i++) {
        this.portalCurtains[i].mat.uniforms.uTime.value = this.elapsed;
      }
      this.updateBiomeAtmosphere(dt);
      this.updateParticles(dt);
      this.cullAccum += dt;
      if (this.cullAccum >= 0.08) {
        this.cullAccum = 0;
        this.updateVisibilityCulling();
      }
      if (this.computerTerminal) {
        this.computerTerminal.update(dt, this.computerFocused);
      }
      if (this.mode === 'hub' || this.remoteAvatars.size > 0 || this.bedfightsBots.length > 0) {
        this.labelSyncAccum += dt;
        if (this.labelSyncAccum >= 0.032) {
          this.labelSyncAccum = 0;
          this.emitPortalLabels();
        }
      }
      this.updateMultiplayerAndBots(dt);
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toast = null;
        this.emitHud();
      }
    }

    // Texel-snapped directional shadow target
    if (this.sunLight.castShadow) {
      const snapX = Math.round(this.pos.x / SHADOW_TEXEL) * SHADOW_TEXEL;
      const snapZ = Math.round((this.pos.z - 5) / SHADOW_TEXEL) * SHADOW_TEXEL;
      if (snapX !== this.lastShadowSnapX || snapZ !== this.lastShadowSnapZ) {
        this.lastShadowSnapX = snapX;
        this.lastShadowSnapZ = snapZ;
        if (this.wasmShadersBoot) {
          this.sunLight.position.set(snapX + 34, this.pos.y + 15, snapZ - 24);
        } else {
          this.sunLight.position.set(snapX + 16, this.pos.y + 30, snapZ + 18);
        }
        this.sunLight.target.position.set(snapX, this.pos.y, snapZ);
      }
    }
    this.skyDome.position.copy(this.camera.position);

    if (this.wasmShadersBoot && this.wasmKernel) {
      const warmth =
        this.activeBiome.id === 'desert' || this.activeBiome.id === 'nether' ? 0.92 : 0.58;
      this.wasmKernel.computeFrame(this.elapsed, warmth, this.wasmFrame);
      this.renderer.toneMappingExposure = this.wasmFrame.exposure;
      this.skyMat.uniforms.uSunGlow.value = this.wasmFrame.sunBoost;

      this.rtxManager?.update(
        this.pos,
        this.elapsed,
        this.wasmFrame.waterWave,
        this.wasmFrame.lightPulse
      );

      if (this.shaftPass) {
        const sunLen = Math.hypot(34, 15, -24);
        const nx = 34 / sunLen;
        const ny = 15 / sunLen;
        const nz = -24 / sunLen;
        this.camera.getWorldDirection(_camDir);
        const dot = _camDir.x * nx + _camDir.y * ny + _camDir.z * nz;
        const vis = THREE.MathUtils.smoothstep(dot, -0.1, 0.55);
        _projVec
          .set(
            this.camera.position.x + nx * 100,
            this.camera.position.y + ny * 100,
            this.camera.position.z + nz * 100
          )
          .project(this.camera);
        const u = this.shaftPass.uniforms;
        u.uSunScreenPos.value.set(_projVec.x * 0.5 + 0.5, _projVec.y * 0.5 + 0.5);
        u.uSunVisibility.value = vis;
        u.uShaftStrength.value = this.wasmFrame.shaftStrength;
        u.uWarmth.value = warmth;
      }

      if (this.waterShaderMat) {
        this.waterShaderMat.uniforms.uTime.value = this.elapsed;
        this.waterShaderMat.uniforms.uWave.value = this.wasmFrame.waterWave;
      }
    }

    this.hudSyncAccum += dt;
    if (this.hudSyncAccum >= (this.mode === 'playing' ? 0.1 : 0.45)) {
      this.hudSyncAccum = 0;
      this.emitHud();
    }

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  private updateWorldAnimations(dt: number): void {
    for (let i = 0; i < this.movingBlocks.length; i++) {
      const entry = this.movingBlocks[i];
      if (!entry.mesh.visible) continue;
      const b = entry.data;
      const prevX = b.x;
      const prevY = b.y;
      const prevZ = b.z;
      const phase = this.elapsed * b.moveSpeed! + (b.movePhase ?? 0);
      const offset = Math.sin(phase) * b.moveAmp!;
      b.x = b.baseX + (b.moveAxis === 'x' ? offset : 0);
      b.y = b.baseY + (b.moveAxis === 'y' ? offset : 0);
      b.z = b.baseZ + (b.moveAxis === 'z' ? offset : 0);
      b.vx = (b.x - prevX) / dt;
      b.vy = (b.y - prevY) / dt;
      b.vz = (b.z - prevZ) / dt;
      entry.mesh.position.set(b.x, b.y, b.z);
    }

    for (let i = 0; i < this.crumbleBlocks.length; i++) {
      const entry = this.crumbleBlocks[i];
      const b = entry.data;
      if (b.crumbleState === 'shaking') {
        b.crumbleTimer += dt;
        const jitter = 0.08;
        entry.mesh.position.set(
          b.baseX + Math.sin(this.elapsed * 56) * jitter,
          b.baseY - b.crumbleTimer * 0.25,
          b.baseZ + Math.cos(this.elapsed * 49) * jitter
        );
        if (b.crumbleTimer >= 0.65) {
          b.crumbleState = 'fallen';
          b.crumbleTimer = 0;
          entry.mesh.visible = false;
          this.audio.playCrumble();
          this.spawnParticles(b.baseX, b.baseY + 0.4, b.baseZ, 0xa89782, 10, 4.0);
        }
      } else if (b.crumbleState === 'fallen') {
        b.crumbleTimer += dt;
        if (b.crumbleTimer >= 4.2) {
          b.crumbleState = 'idle';
          b.crumbleTimer = 0;
          entry.mesh.position.set(b.baseX, b.baseY, b.baseZ);
          entry.mesh.visible = true;
        }
      }
    }

    const starCount = this.stars.length;
    if (starCount > 0) {
      for (let i = 0; i < starCount; i++) {
        const s = this.stars[i];
        const hideBehind = this.mode === 'playing' && this.cameraMode !== 'front' && s.z > this.camera.position.z + 6;
        if (s.collected || hideBehind) {
          _posVec.set(0, -999, 0);
          _quat.identity();
          _matrix.compose(_posVec, _quat, _zeroScale);
        } else {
          const sy = s.baseY + Math.sin(this.elapsed * 2.8 + s.phase) * 0.16;
          s.y = sy;
          _posVec.set(s.x, sy, s.z);
          _euler.set(0, this.elapsed * 2.4 + s.phase, 0);
          _quat.setFromEuler(_euler);
          _matrix.compose(_posVec, _quat, _unitScale);
        }
        this.starMesh.setMatrixAt(i, _matrix);
      }
      this.starMesh.instanceMatrix.needsUpdate = true;
    }

    _quat.identity();
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.offsetX += c.speed * dt;
      if (c.offsetX > 75) c.offsetX = -75;
      const cz = this.pos.z + ((((c.offsetZ - this.pos.z) % 140) + 210) % 140) - 70;
      _posVec.set(this.pos.x + c.offsetX, c.y + this.pos.y * 0.15, cz);
      _scaleVec.set(c.w, c.h, c.d);
      _matrix.compose(_posVec, _quat, _scaleVec);
      this.cloudMesh.setMatrixAt(i, _matrix);
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
  }

  private updatePhysics(dt: number): void {
    if (this.grounded && this.standingBlock) {
      this.pos.x += this.standingBlock.vx * dt;
      this.pos.z += this.standingBlock.vz * dt;
      if (this.standingBlock.vy > 0) {
        this.pos.y = this.standingBlock.y + this.standingBlock.h / 2;
      }
    }

    let inputForward = this.touchMove.z;
    let inputRight = this.touchMove.x;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inputForward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inputForward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inputRight += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inputRight -= 1;

    _forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const moveX = _forward.x * inputForward + _right.x * inputRight;
    const moveZ = _forward.z * inputForward + _right.z * inputRight;
    const mag = Math.hypot(moveX, moveZ);
    const nx = mag > 0.001 ? moveX / Math.max(1, mag) : 0;
    const nz = mag > 0.001 ? moveZ / Math.max(1, mag) : 0;

    const cheatsOn = this.cheatSettings.enabled;
    const flyOn = cheatsOn && this.cheatSettings.fly;
    const sprinting =
      (cheatsOn && this.cheatSettings.autoSprint) ||
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.touchSprint;
    const speedMult = cheatsOn && this.cheatSettings.speedEnabled ? this.cheatSettings.speedMultiplier : 1.0;
    const targetSpeed = (sprinting ? PLAYER_PHYSICS.sprintSpeed : PLAYER_PHYSICS.walkSpeed) * speedMult;
    const onIce = this.grounded && Boolean(this.standingBlock?.isSlippery);

    const accel = flyOn ? 16.0 : onIce ? 3.2 : this.grounded ? 19.0 : 8.5;
    const drag = flyOn ? 10.0 : onIce ? 1.05 : this.grounded ? 15.0 : 1.6;

    if (mag > 0.01) {
      this.vel.x = THREE.MathUtils.lerp(this.vel.x, nx * targetSpeed, Math.min(1, accel * dt));
      this.vel.z = THREE.MathUtils.lerp(this.vel.z, nz * targetSpeed, Math.min(1, accel * dt));
    } else {
      const damping = Math.exp(-drag * dt);
      this.vel.x *= damping;
      this.vel.z *= damping;
    }

    if (this.grounded) {
      this.coyoteTimer = PLAYER_PHYSICS.coyoteTime;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }
    this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

    const jumpHeld = this.keys.has('Space') || this.touchJumpHeld;
    const jumpJustPressed = jumpHeld && !this.prevJumpHeld;
    this.prevJumpHeld = jumpHeld;
    const jumpMult = cheatsOn && this.cheatSettings.jumpEnabled ? this.cheatSettings.jumpMultiplier : 1.0;

    if (flyOn) {
      const descend = this.keys.has('ControlLeft') || this.keys.has('KeyC') || this.keys.has('ShiftLeft');
      const vSpeed = 11.5 * speedMult;
      const targetVy = jumpHeld ? vSpeed : descend ? -vSpeed : 0;
      this.vel.y = THREE.MathUtils.lerp(this.vel.y, targetVy, Math.min(1, 14 * dt));
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
    } else {
      const canMultiJump = cheatsOn && this.cheatSettings.multiJump && jumpJustPressed;
      if (((jumpHeld || this.jumpBufferTimer > 0) && this.coyoteTimer > 0) || canMultiJump) {
        this.vel.y = PLAYER_PHYSICS.jumpVelocity * jumpMult;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.standingBlock = null;
        this.playerRig.addImpulse('jump', sprinting ? 1.15 : 0.9);
        this.audio.playJump();
        this.spawnParticles(
          this.pos.x,
          this.pos.y + 0.05,
          this.pos.z,
          canMultiJump ? 0xd0bcff : 0xe8edf5,
          6,
          2.2
        );
      }

      const grav = PLAYER_PHYSICS.gravity * (cheatsOn && this.cheatSettings.lowGravity ? 0.38 : 1.0);
      this.vel.y -= grav * dt;
      this.vel.y = Math.max(-36, this.vel.y);
    }

    // Googlium Scaffold auto-bridge: places solid temporary blocks under feet over air
    if (cheatsOn && this.cheatSettings.scaffold && !flyOn) {
      this.scaffoldCooldown = Math.max(0, this.scaffoldCooldown - dt);
      if (!this.grounded && this.vel.y <= 1.2 && this.scaffoldCooldown <= 0) {
        const bx = Math.round(this.pos.x);
        const by = Math.floor(this.pos.y - 0.55);
        const bz = Math.round(this.pos.z);
        let exists = false;
        for (let i = 0; i < this.scaffoldEntries.length; i++) {
          const sd = this.scaffoldEntries[i].data;
          if (sd.x === bx && sd.y === by && sd.z === bz) {
            exists = true;
            break;
          }
        }
        if (!exists) {
          this.scaffoldCooldown = 0.08;
          const mesh = new THREE.Mesh(this.scaffoldGeo, this.scaffoldMat);
          mesh.position.set(bx, by, bz);
          mesh.matrixAutoUpdate = false;
          mesh.updateMatrix();
          this.worldGroup.add(mesh);
          const data: BlockInstanceData = {
            id: -1000 - this.scaffoldEntries.length,
            stageIndex: this.stage,
            kind: 'obsidian',
            x: bx,
            y: by,
            z: bz,
            w: 1,
            h: 1,
            d: 1,
            isSolid: true,
            isHazard: false,
            isBounce: false,
            isSlippery: false,
            isCrumble: false,
            isCheckpoint: false,
            baseX: bx,
            baseY: by,
            baseZ: bz,
            vx: 0,
            vy: 0,
            vz: 0,
            crumbleState: 'idle',
            crumbleTimer: 0,
          };
          this.scaffoldEntries.push({ data, mesh, radius: 0.87 });
          if (this.scaffoldEntries.length > 42) {
            const old = this.scaffoldEntries.shift()!;
            this.worldGroup.remove(old.mesh);
          }
        }
      }
    }

    // Pre-filter nearby blocks ONCE per tick (reused array, zero allocations)
    this.nearbyBlocks.length = 0;
    const px = this.pos.x;
    const py = this.pos.y;
    const pz = this.pos.z;
    for (let i = 0; i < this.blocks.length; i++) {
      const entry = this.blocks[i];
      const b = entry.data;
      if (b.crumbleState === 'fallen') continue;
      if (
        Math.abs(px - b.x) < b.w * 0.5 + 2.4 &&
        Math.abs(pz - b.z) < b.d * 0.5 + 2.4 &&
        py > b.y - b.h * 0.5 - 3.5 &&
        py < b.y + b.h * 0.5 + 11.0
      ) {
        this.nearbyBlocks.push(entry);
      }
    }
    for (let i = 0; i < this.scaffoldEntries.length; i++) {
      const entry = this.scaffoldEntries[i];
      const b = entry.data;
      if (
        Math.abs(px - b.x) < 2.8 &&
        Math.abs(pz - b.z) < 2.8 &&
        py > b.y - 3.5 &&
        py < b.y + 8.0
      ) {
        this.nearbyBlocks.push(entry);
      }
    }

    const halfW = PLAYER_PHYSICS.playerWidth / 2;
    const pH = PLAYER_PHYSICS.playerHeight;
    const near = this.nearbyBlocks;

    // Axis-separated AABB resolution: X
    this.pos.x += this.vel.x * dt;
    for (let i = 0; i < near.length; i++) {
      const b = near[i].data;
      if (!b.isSolid) continue;
      if (this.overlapsY(b, pH, 0.14) && this.overlapsZ(b, halfW) && this.overlapsX(b, halfW)) {
        if (this.vel.x > 0) this.pos.x = b.x - b.w / 2 - halfW;
        else if (this.vel.x < 0) this.pos.x = b.x + b.w / 2 + halfW;
        this.vel.x = 0;
      }
    }

    // Axis-separated AABB resolution: Z
    this.pos.z += this.vel.z * dt;
    for (let i = 0; i < near.length; i++) {
      const b = near[i].data;
      if (!b.isSolid) continue;
      if (this.overlapsY(b, pH, 0.14) && this.overlapsX(b, halfW) && this.overlapsZ(b, halfW)) {
        if (this.vel.z > 0) this.pos.z = b.z - b.d / 2 - halfW;
        else if (this.vel.z < 0) this.pos.z = b.z + b.d / 2 + halfW;
        this.vel.z = 0;
      }
    }

    // Axis-separated AABB resolution: Y
    const wasGrounded = this.grounded;
    const prevVy = this.vel.y;
    const prevY = this.pos.y;
    this.pos.y += this.vel.y * dt;
    this.grounded = false;
    this.standingBlock = null;

    let shadowY = -999;

    for (let i = 0; i < near.length; i++) {
      const b = near[i].data;
      if (!b.isSolid) continue;
      if (this.overlapsX(b, halfW * 0.96) && this.overlapsZ(b, halfW * 0.96)) {
        const top = b.y + b.h / 2;
        const bottom = b.y - b.h / 2;

        if (top <= this.pos.y + 0.08 && top > shadowY) {
          shadowY = top;
        }

        if (this.vel.y <= 0 && prevY >= top - 0.35 && this.pos.y <= top) {
          if (b.isHazard && !(cheatsOn && this.cheatSettings.noFall)) {
            this.falls += 1;
            this.playerRig.addImpulse('hazard', 1.4);
            this.audio.playHazard();
            this.spawnParticles(this.pos.x, top + 0.25, this.pos.z, 0xff6b22, 14, 5.2);
            this.respawnAtCheckpoint(false);
            this.emitHud();
            return;
          }

          if (b.isBounce) {
            this.pos.y = top;
            this.vel.y = PLAYER_PHYSICS.slimeVelocity;
            this.grounded = false;
            this.standingBlock = null;
            this.playerRig.addImpulse('bounce', 1.2);
            this.audio.playBounce();
            this.spawnParticles(this.pos.x, top + 0.05, this.pos.z, 0x86ef4c, 14, 5.5);
          } else {
            this.pos.y = top;
            this.vel.y = 0;
            this.grounded = true;
            this.standingBlock = b;

            if (b.isCrumble && b.crumbleState === 'idle') {
              b.crumbleState = 'shaking';
              b.crumbleTimer = 0;
            }

            if (!wasGrounded && prevVy < -3.5) {
              this.playerRig.addImpulse('land', Math.abs(prevVy) * 0.09);
              this.audio.playLand(Math.abs(prevVy));
              this.spawnParticles(this.pos.x, top + 0.04, this.pos.z, 0xdbe3ee, 5, 2.0);
            }
          }

          if (b.stageIndex > this.stage) {
            this.stage = b.stageIndex;
            if (this.stage > this.bestStage && !this.runTainted) {
              this.bestStage = this.stage;
              try {
                localStorage.setItem(STORAGE_BEST_KEY, String(this.bestStage));
              } catch {
                // ignore
              }
            }
            const nextBiome = getBiomeForStage(this.stage);
            if (nextBiome.id !== this.lastNotifiedBiomeId) {
              this.lastNotifiedBiomeId = nextBiome.id;
              this.activeBiome = nextBiome;
              this.showToast(nextBiome.name, `Block ${this.stage}`);
            }
          }
        } else if (this.vel.y > 0 && prevY + pH <= bottom + 0.25 && this.pos.y + pH >= bottom) {
          this.pos.y = bottom - pH;
          this.vel.y = 0;
        }
      }
    }

    if (shadowY > -500 && this.pos.y - shadowY < 10) {
      this.shadowBlob.visible = true;
      this.shadowBlob.position.set(this.pos.x, shadowY + 0.02, this.pos.z);
      const dist = Math.max(0, this.pos.y - shadowY);
      const s = THREE.MathUtils.clamp(1.05 - dist * 0.08, 0.35, 1.05);
      this.shadowBlob.scale.setScalar(s);
      this.shadowBlobMat.opacity = THREE.MathUtils.clamp(0.32 - dist * 0.03, 0.05, 0.32);
    } else {
      this.shadowBlob.visible = false;
    }

    for (let i = 0; i < near.length; i++) {
      const entry = near[i];
      const b = entry.data;
      if (b.isHazard && !(cheatsOn && this.cheatSettings.noFall)) {
        if (this.overlapsX(b, halfW * 0.85) && this.overlapsZ(b, halfW * 0.85) && this.overlapsY(b, pH, 0.0)) {
          this.falls += 1;
          this.playerRig.addImpulse('hazard', 1.4);
          this.audio.playHazard();
          this.spawnParticles(this.pos.x, this.pos.y + 0.5, this.pos.z, 0xff6b22, 14, 5.2);
          this.respawnAtCheckpoint(false);
          this.emitHud();
          return;
        }
      } else if (b.isCheckpoint && !b.checkpointActivated) {
        if (this.overlapsX(b, halfW + 0.2) && this.overlapsZ(b, halfW + 0.2) && Math.abs(this.pos.y - b.y) < 1.6) {
          b.checkpointActivated = true;
          this.checkpointStage = b.stageIndex;
          this.checkpointPos.set(b.x, b.y + b.h * 0.5 + 0.25, b.z);
          if (entry.beacon) entry.beacon.material = this.beaconActiveMat;
          this.audio.playCheckpoint();
          this.spawnParticles(b.x, b.y + b.h * 0.5 + 0.5, b.z, 0x34d399, 20, 6.2);
          this.showToast('Checkpoint saved', `Block ${b.stageIndex}`);
        }
      }
    }

    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      if (s.collected) continue;
      const dx = this.pos.x - s.x;
      if (Math.abs(dx) > 1.2) continue;
      const dz = this.pos.z - s.z;
      if (Math.abs(dz) > 1.2) continue;
      const dy = this.pos.y + 0.9 - s.y;
      if (dx * dx + dy * dy + dz * dz < 1.28) {
        s.collected = true;
        if (this.mode === 'hub') {
          this.totalHubStars += 1;
        } else {
          this.collectedStars += 1;
        }
        this.audio.playStar(this.starCombo++);
        this.spawnParticles(s.x, s.y, s.z, 0xffd24a, 12, 4.8);
      }
    }

    if (this.mode === 'hub') {
      const pcDist = Math.hypot(this.pos.x - this.computerPos.x, this.pos.z - (this.computerPos.z + 1.2));
      const nextNear = pcDist < 4.6 && Math.abs(this.pos.y - this.computerPos.y) < 2.4;
      if (nextNear !== this.nearComputer) {
        this.nearComputer = nextNear;
        this.emitHud();
      }
      this.portalCooldown = Math.max(0, this.portalCooldown - dt);
      if (this.portalCooldown <= 0) {
        for (let i = 0; i < this.hubPortals.length; i++) {
          const p = this.hubPortals[i];
          if (
            Math.abs(this.pos.x - p.x) < p.halfW + 0.25 &&
            Math.abs(this.pos.z - p.z) < p.halfD + 0.2 &&
            this.pos.y + pH > p.y - p.halfH &&
            this.pos.y < p.y + p.halfH
          ) {
            if (p.id === 'seed') {
              // Step back smoothly so closing the seed modal won't re-enter the doorway
              this.pos.z = p.z + 2.4;
              this.vel.set(0, 0, 0);
            }
            this.triggerPortalById(p.id);
            return;
          }
        }
      }

      if (this.pos.y < -12) {
        if (cheatsOn && this.cheatSettings.noFall) {
          this.pos.y = 0.4;
          this.vel.y = 11.5;
          this.spawnParticles(this.pos.x, this.pos.y, this.pos.z, 0xd0bcff, 10, 4.0);
        } else {
          this.audio.playFall();
          this.respawnAtCheckpoint(true);
        }
      }
    } else if (this.mode === 'splash') {
      const inWater = this.pos.y <= this.activeWaterY + 0.55;
      if (inWater) {
        this.pos.y = Math.max(this.activeWaterY + 0.1, this.pos.y);
        this.vel.y = Math.max(0, this.vel.y * 0.5);
        this.vel.x *= 0.88;
        this.vel.z *= 0.88;
      }
      if (this.minigameWaterMesh) {
        this.minigameWaterMesh.position.y = this.activeWaterY + Math.sin(this.elapsed * 2.2) * 0.08;
      }
      // Update & auto-turn Poolrooms valves when local player OR a bot reaches them
      for (let i = 0; i < this.valveEntries.length; i++) {
        const ve = this.valveEntries[i];
        ve.visual.update(dt, this.elapsed);
        if (!ve.visual.turned) {
          const vd = Math.hypot(this.pos.x - ve.spec.x, this.pos.z - ve.spec.z);
          if (vd < 2.25 && Math.abs(this.pos.y - ve.spec.y) < 2.5) {
            this.turnSplashValve(i, this.mpSelfName, true);
          }
        }
      }

      // Build unified contender list (Local Player + Active Bots + Same-Mode Remote Peers)
      const contenders: MinigameContender[] = [{ id: 'local', pos: this.pos, inWater }];
      this.remoteAvatars.forEach((a) => {
        if (a.isBot) {
          contenders.push({ id: a.id, pos: a.curPos, inWater: Boolean(a.inWater) });
        } else if (a.mode === 'splash' && a.rig.root.visible) {
          contenders.push({
            id: a.id,
            pos: a.curPos,
            inWater: a.curPos.y <= this.activeWaterY + 0.55,
          });
        }
      });

      const sharkRes = this.activeShark?.update(dt, this.elapsed, contenders);
      if (inWater) {
        this.minigameAlert = 'SHARK LOCKED ON! LIGHTSPEED!';
      } else if (sharkRes?.lockedTargetId && sharkRes.lockedTargetId !== 'local') {
        const targetAvatar = this.remoteAvatars.get(sharkRes.lockedTargetId);
        this.minigameAlert = `SHARK CHASING ${targetAvatar?.name?.toUpperCase() ?? 'RIVAL'}!`;
      } else {
        this.minigameAlert = this.exitBarrierOpen
          ? 'EXIT UNLOCKED! GO TO DOOR!'
          : `VALVES: ${this.valvesTurned} / ${this.valveEntries.length}`;
      }

      if (sharkRes && sharkRes.caughtIds.length > 0) {
        let localCaught = false;
        for (const cid of sharkRes.caughtIds) {
          if (cid === 'local') {
            localCaught = true;
            this.falls += 1;
            this.playerRig.addImpulse('hazard', 1.8);
            this.audio.playHazard();
            this.spawnParticles(this.pos.x, this.activeWaterY + 0.6, this.pos.z, 0xef4444, 22, 6.8);
            this.showToast('CHOMP!', 'Eaten by the Lightspeed Shark');
            this.respawnAtCheckpoint(false);
          } else {
            const bot = this.remoteAvatars.get(cid);
            if (bot && bot.isBot) {
              this.spawnParticles(bot.curPos.x, this.activeWaterY + 0.6, bot.curPos.z, 0xef4444, 18, 5.8);
              this.respawnBotAtOwnCheckpoint(bot, true);
              this.showToast(`${bot.name} Eaten!`, 'Shark caught a bot — your run continues');
            }
          }
        }
        if (contenders.length <= 1 && this.activeShark) {
          this.activeShark.reset();
        }
        if (localCaught) {
          this.minigameAlert = null;
          this.emitHud();
          return;
        }
      }

      if (this.exitBarrierOpen && this.activeFinishPos && !this.minigameOutcome) {
        const fd = Math.hypot(this.pos.x - this.activeFinishPos.x, this.pos.z - this.activeFinishPos.z);
        if (fd < this.activeFinishPos.radius && this.pos.y > this.activeWaterY + 0.5) {
          this.audio.playCheckpoint();
          this.spawnParticles(this.pos.x, this.pos.y + 1, this.pos.z, 0xfacc15, 28, 7.0);
          this.setMinigameOutcome({
            mode: 'splash',
            title: 'Poolrooms Escaped!',
            subtitle: `All 3 valves turned · ${this.runTime.toFixed(1)}s`,
            won: true,
          });
        }
      }
      this.minigameWinCooldown = Math.max(0, this.minigameWinCooldown - dt);
    } else if (this.mode === 'slip') {
      const inWater = this.pos.y <= this.activeWaterY + 0.72;
      if (inWater) {
        // Strong buoyant water launch so player easily jumps back up onto the iron bars!
        if (this.pos.y < this.activeWaterY + 0.02) {
          this.pos.y = this.activeWaterY + 0.02;
          if (this.vel.y < 0) this.vel.y = 0;
        }
        const swimJump = this.keys.has('Space') || this.touchJumpHeld;
        if (swimJump) {
          this.vel.y = 20.8; // high launch power easily clears y=0 iron bars!
          this.audio.playJump();
          this.spawnParticles(this.pos.x, this.activeWaterY + 0.2, this.pos.z, 0x7dd3fc, 8, 3.6);
        } else {
          this.vel.y = THREE.MathUtils.lerp(this.vel.y, 1.8, Math.min(1, dt * 8));
        }
        this.vel.x *= 0.97;
        this.vel.z *= 0.97;
      }
      if (this.minigameWaterMesh) {
        this.minigameWaterMesh.position.y = this.activeWaterY + Math.sin(this.elapsed * 1.8) * 0.06;
      }
      if (this.activeIKMonster) {
        const contenders: MinigameContender[] = [{ id: 'local', pos: this.pos, inWater }];
        this.remoteAvatars.forEach((a) => {
          if (a.isBot) {
            contenders.push({ id: a.id, pos: a.curPos, inWater: Boolean(a.inWater) });
          } else if (a.mode === 'slip' && a.rig.root.visible) {
            contenders.push({
              id: a.id,
              pos: a.curPos,
              inWater: a.curPos.y <= this.activeWaterY + 0.72,
            });
          }
        });

        const res = this.activeIKMonster.update(
          dt,
          this.elapsed,
          contenders,
          this.activeBarSegments
        );
        this.minigameAlert = inWater
          ? 'HOLD SPACE TO CLIMB OUT! MONSTER COMING!'
          : res.revealed
            ? 'MONSTER SPAWNED! RUN!'
            : null;

        if (res.caughtIds.length > 0) {
          let localCaught = false;
          for (const cid of res.caughtIds) {
            if (cid === 'local') {
              localCaught = true;
              this.falls += 1;
              this.playerRig.addImpulse('hazard', 1.8);
              this.audio.playHazard();
              this.spawnParticles(this.pos.x, this.pos.y + 0.6, this.pos.z, 0xf43f5e, 18, 6.0);
              this.showToast(
                'Caught by IK Monster!',
                'Jump out of water fast & stay on the iron bars'
              );
              this.respawnAtCheckpoint(false);
            } else {
              const bot = this.remoteAvatars.get(cid);
              if (bot && bot.isBot) {
                this.spawnParticles(bot.curPos.x, bot.curPos.y + 0.6, bot.curPos.z, 0xf43f5e, 14, 5.2);
                this.respawnBotAtOwnCheckpoint(bot, true);
                this.showToast(`${bot.name} Caught!`, 'IK Monster got a bot');
              }
            }
          }
          if (contenders.length <= 1) {
            this.activeIKMonster.reset();
          }
          if (localCaught) {
            this.minigameAlert = null;
            this.emitHud();
            return;
          }
        }
      }
      if (this.activeFinishPos && !this.minigameOutcome) {
        const fd = Math.hypot(this.pos.x - this.activeFinishPos.x, this.pos.z - this.activeFinishPos.z);
        if (fd < this.activeFinishPos.radius && this.pos.y > -1.0) {
          this.audio.playCheckpoint();
          this.spawnParticles(this.pos.x, this.pos.y + 1, this.pos.z, 0x34d399, 24, 6.5);
          this.setMinigameOutcome({
            mode: 'slip',
            title: "Don't Slip Cleared!",
            subtitle: `Crossed the iron bars in ${this.runTime.toFixed(1)}s`,
            won: true,
          });
        }
      }
      this.minigameWinCooldown = Math.max(0, this.minigameWinCooldown - dt);
    } else if (this.mode === 'prison') {
      const sz = this.activeSafeZone;
      const inSafe = Boolean(
        sz &&
          this.pos.x >= sz.minX &&
          this.pos.x <= sz.maxX &&
          this.pos.z >= sz.minZ &&
          this.pos.z <= sz.maxZ
      );
      if (this.keycardMesh && !this.hasKeycard && this.keycardPos) {
        this.keycardMesh.update(this.elapsed);
        const kd = Math.hypot(this.pos.x - this.keycardPos.x, this.pos.z - this.keycardPos.z);
        if (kd < 2.3 && Math.abs(this.pos.y - 0.1) < 2.2) {
          this.grabPrisonKeycard(this.mpSelfName, true);
        }
      }
      this.minigameAlert = inSafe
        ? 'SAFE IN CELL'
        : this.hasKeycard
          ? 'EXIT UNLOCKED! ESCAPE NORTH!'
          : 'FIND EAST WING KEYCARD';

      const contenders: MinigameContender[] = [{ id: 'local', pos: this.pos, inSafe }];
      this.remoteAvatars.forEach((a) => {
        const botSafe = Boolean(
          sz &&
            a.curPos.x >= sz.minX &&
            a.curPos.x <= sz.maxX &&
            a.curPos.z >= sz.minZ &&
            a.curPos.z <= sz.maxZ
        );
        a.inSafe = botSafe;
        if (a.isBot) {
          contenders.push({ id: a.id, pos: a.curPos, inSafe: botSafe });
        } else if (a.mode === 'prison' && a.rig.root.visible) {
          contenders.push({ id: a.id, pos: a.curPos, inSafe: botSafe });
        }
      });

      let localSpotted = false;
      for (let i = 0; i < this.activeCops.length; i++) {
        const spottedIds = this.activeCops[i].update(
          dt,
          this.elapsed,
          contenders,
          this.prisonOccluders
        );
        for (const cid of spottedIds) {
          if (cid === 'local' && !(cheatsOn && this.cheatSettings.noFall)) {
            localSpotted = true;
          } else if (cid !== 'local') {
            const bot = this.remoteAvatars.get(cid);
            if (bot && bot.isBot) {
              this.spawnParticles(bot.curPos.x, bot.curPos.y + 0.9, bot.curPos.z, 0xef4444, 14, 5.0);
              this.respawnBotAtOwnCheckpoint(bot, true);
              this.showToast(`${bot.name} Busted!`, 'Patrol spotted a bot — you are still free');
            }
          }
        }
      }
      if (localSpotted) {
        this.falls += 1;
        this.playerRig.addImpulse('hazard', 1.5);
        this.audio.playHazard();
        this.spawnParticles(this.pos.x, this.pos.y + 0.9, this.pos.z, 0xef4444, 18, 5.5);
        this.showToast('BUSTED!', 'Max Security patrol spotted you!');
        if (contenders.length <= 1) {
          for (let j = 0; j < this.activeCops.length; j++) this.activeCops[j].reset();
        }
        this.respawnAtCheckpoint(false);
        this.minigameAlert = 'CAUGHT!';
        this.emitHud();
        return;
      }
      if (this.hasKeycard && this.activeFinishPos && !this.minigameOutcome) {
        const fd = Math.hypot(this.pos.x - this.activeFinishPos.x, this.pos.z - this.activeFinishPos.z);
        if (fd < this.activeFinishPos.radius) {
          this.audio.playCheckpoint();
          this.spawnParticles(this.pos.x, this.pos.y + 1, this.pos.z, 0xfacc15, 28, 7.0);
          this.setMinigameOutcome({
            mode: 'prison',
            title: 'Prison Escaped!',
            subtitle: `Escaped Max Security in ${this.runTime.toFixed(1)}s`,
            won: true,
          });
        }
      }
      this.minigameWinCooldown = Math.max(0, this.minigameWinCooldown - dt);
    } else if (this.mode === 'bedfights') {
      this.attackCooldown = Math.max(0, this.attackCooldown - dt);
      this.playerRespawnInvuln = Math.max(0, this.playerRespawnInvuln - dt);
      if (this.playerHitFlash > 0) {
        this.playerHitFlash = Math.max(0, this.playerHitFlash - dt);
        if (this.playerHitFlash <= 0) this.playerRig.setHitFlash(false);
      }

      for (const t of this.bedfightsTeams) t.bedMesh.update(dt);

      const blueTeam = this.bedfightsTeams.find((t) => t.team === 'blue');
      const blueBedAlive = (blueTeam?.bedHp ?? 0) > 0;
      const bedSummary = this.bedfightsTeams
        .map((t) => `${t.team.toUpperCase()} ${t.bedHp}`)
        .join(' · ');

      if (this.bedfightsResult !== 'none') {
        this.minigameAlert =
          this.bedfightsResult === 'win'
            ? 'VICTORY! ENEMY BEDS DESTROYED!'
            : 'DEFEAT! ELIMINATED!';
      } else {
        this.minigameAlert = `HP ${Math.round(this.playerHp)}  ·  BEDS ${bedSummary}`;

        const solidBlocks = this.blocks.map((b) => b.data);
        const ctxTeams = this.bedfightsTeams.map((t) => ({
          team: t.team,
          bedPos: t.bedPos,
          bedAlive: t.bedHp > 0,
          spawnPos: t.spawnPos,
        }));

        for (let i = 0; i < this.bedfightsBots.length; i++) {
          const bot = this.bedfightsBots[i];
          const res = bot.update({
            dt,
            elapsed: this.elapsed,
            playerPos: this.pos,
            playerAlive: this.bedfightsResult === 'none',
            teams: ctxTeams,
            allBots: this.bedfightsBots,
            solidBlocks,
            voidY: this.bedfightsVoidY,
          });

          if (res.hitBot && res.hitBot.alive) {
            res.hitBot.takeDamage(26, bot.pos.x, bot.pos.z, 11.2);
            this.spawnParticles(res.hitBot.pos.x, res.hitBot.pos.y + 1, res.hitBot.pos.z, 0xfef08a, 6, 3.8);
          }

          if (res.hitPlayer && this.playerRespawnInvuln <= 0) {
            const dx = this.pos.x - bot.pos.x;
            const dz = this.pos.z - bot.pos.z;
            const len = Math.max(0.01, Math.hypot(dx, dz));
            this.vel.x += (dx / len) * 12.2;
            this.vel.z += (dz / len) * 12.2;
            this.vel.y = Math.max(this.vel.y, 5.8);
            this.grounded = false;
            this.playerHp = Math.max(0, this.playerHp - 22);
            this.playerHitFlash = 0.22;
            this.playerRig.setHitFlash(true);
            this.playerRig.addImpulse('hazard', 1.1);
            this.audio.playLand(13);
            this.spawnParticles(this.pos.x, this.pos.y + 1.0, this.pos.z, 0xf87171, 10, 4.4);
            if (this.playerHp <= 0) {
              this.handleBedfightsPlayerDeath(blueBedAlive, 'Slain in combat');
              return;
            }
          }

          if (res.hitBedTeam) {
            const targetTeam = this.bedfightsTeams.find((t) => t.team === res.hitBedTeam);
            if (targetTeam && targetTeam.bedHp > 0) {
              targetTeam.bedHp -= 1;
              targetTeam.bedMesh.hitFlash();
              this.audio.playCrumble();
              const col = targetTeam.team === 'blue' ? 0x3b82f6 : targetTeam.team === 'green' ? 0x22c55e : 0xef4444;
              this.spawnParticles(targetTeam.bedPos.x, 0.85, targetTeam.bedPos.z, col, 14, 5.2);
              if (targetTeam.bedHp <= 0) {
                targetTeam.bedMesh.setAlive(false);
                if (targetTeam.team === 'blue') {
                  this.showToast('BLUE BED DESTROYED!', 'Final life — do not die!');
                } else {
                  this.showToast(`${targetTeam.team.toUpperCase()} BED DESTROYED!`, 'Team can no longer respawn!');
                  this.checkBedfightsVictory();
                }
              }
            }
          }
        }

        // Void death!
        if (this.pos.y < this.bedfightsVoidY) {
          this.handleBedfightsPlayerDeath(blueBedAlive, 'Knocked into the void');
        }
      }
    } else {
      if (this.pos.y < this.checkpointPos.y - 18) {
        if (cheatsOn && this.cheatSettings.noFall) {
          this.pos.y = this.checkpointPos.y + 1.5;
          this.vel.y = 12.5;
          this.spawnParticles(this.pos.x, this.pos.y, this.pos.z, 0xd0bcff, 10, 4.0);
        } else {
          this.falls += 1;
          this.audio.playFall();
          this.respawnAtCheckpoint(true);
          this.emitHud();
        }
      }

      if (this.mode === 'playing' && this.generator.getGeneratedStage() < this.stage + 20) {
        const more = this.generator.generateUntil(this.stage + 26);
        this.addChunk(more.blocks, more.stars, more.decors);
        const keepFrom = Math.max(0, this.checkpointStage - 6);
        if (keepFrom > 0) this.pruneBehind(keepFrom);
      }
    }

    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && horizSpeed > 1.2) {
      this.stepAccum += horizSpeed * dt;
      if (this.stepAccum >= 2.65) {
        this.stepAccum = 0;
        this.audio.playStep(this.standingBlock ? getStepSound(this.standingBlock.kind) : 'stone');
      }
    } else {
      this.stepAccum = 1.8;
    }

    this.updatePlayerRig(dt, horizSpeed);
  }

  private updatePlayerRig(dt: number, horizSpeed: number): void {
    this.playerRig.root.position.copy(this.pos);
    this.playerRig.root.visible = this.cameraMode !== 'first';

    const shiftLocked = this.isShiftLockActive();
    if (shiftLocked) {
      // Roblox ShiftLock: character snaps facing to camera forward direction for crisp strafing!
      let diff = this.yaw - this.playerRig.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerRig.root.rotation.y += diff * Math.min(1, dt * 22);
    } else if (horizSpeed > 0.6) {
      const targetAngle = Math.atan2(-this.vel.x, -this.vel.z);
      let diff = targetAngle - this.playerRig.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerRig.root.rotation.y += diff * Math.min(1, dt * 11);
    }
    // When idle without ShiftLock, DO NOT rotate body to match camera so players can freely orbit & look at their face!

    // Compute local acceleration & turn rate to drive Wobbly Life spring ragdoll inertia
    const ax = (this.vel.x - this.prevVelX) / Math.max(dt, 0.008);
    const az = (this.vel.z - this.prevVelZ) / Math.max(dt, 0.008);
    this.prevVelX = this.vel.x;
    this.prevVelZ = this.vel.z;

    const rigYaw = this.playerRig.root.rotation.y;
    let dYaw = rigYaw - this.prevRigYaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    this.prevRigYaw = rigYaw;
    const turnRate = dYaw / Math.max(dt, 0.008);

    const sinY = Math.sin(rigYaw);
    const cosY = Math.cos(rigYaw);
    const accelForward = -ax * sinY - az * cosY;
    const accelRight = ax * cosY - az * sinY;

    const sprinting =
      (this.cheatSettings.enabled && this.cheatSettings.autoSprint) ||
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.touchSprint;

    this.playerRig.update({
      dt,
      elapsed: this.elapsed,
      horizSpeed,
      velX: this.vel.x,
      velY: this.vel.y,
      velZ: this.vel.z,
      accelForward,
      accelRight,
      turnRate,
      grounded: this.grounded,
      sprinting,
      onIce: this.grounded && Boolean(this.standingBlock?.isSlippery),
    });
  }

  private updateCamera(dt: number): void {
    // First-person terminal view straight in front of the 3D CRT monitor screen!
    if (this.computerFocused && this.computerTerminal) {
      this.computerTerminal.getWorldScreenCenter(_camTarget);
      _camDesired.set(_camTarget.x, _camTarget.y - 0.02, _camTarget.z + 2.42);
      if (dt >= 0.99) {
        this.camera.position.copy(_camDesired);
      } else {
        this.camera.position.lerp(_camDesired, 1 - Math.exp(-12 * dt));
      }
      this.camera.lookAt(_camTarget);
      return;
    }

    const style = this.videoSettings.cameraStyle;
    const isMoving = Math.hypot(this.vel.x, this.vel.z) > 1.0;
    const sprinting =
      this.mode !== 'paused' &&
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint) &&
      Math.hypot(this.vel.x, this.vel.z) > 6.5;

    const targetFov = sprinting ? Math.min(105, this.videoSettings.fov + 8) : this.videoSettings.fov;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 9, dt);
      this.camera.updateProjectionMatrix();
    }

    // Roblox Follow Camera gently drifts behind movement direction when moving & not manually orbiting
    if (
      style === 'roblox' &&
      this.cameraMode === 'third' &&
      isMoving &&
      !this.isDraggingLook &&
      !this.rightMouseDown &&
      !this.shiftLockToggled &&
      this.activeLookTouchId === null &&
      this.elapsed - this.lastUserOrbitTime > 1.2
    ) {
      const moveAngle = Math.atan2(-this.vel.x, -this.vel.z);
      let diff = moveAngle - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 2.2);
    }

    if (this.cameraMode === 'first') {
      this.curShoulderOffset = 0;
      this.camera.position.set(this.pos.x, this.pos.y + PLAYER_PHYSICS.eyeHeight, this.pos.z);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y = this.yaw;
      this.camera.rotation.x = this.pitch;
      this.camera.rotation.z = 0;
    } else if (this.cameraMode === 'front') {
      // Front Face / Selfie view: camera positioned cleanly in front of player's face looking directly back!
      const rigYaw = this.playerRig.root.rotation.y;
      const dist = Math.max(2.0, this.cameraDist * 0.72);
      const faceY = this.pos.y + 1.55;
      const cx = this.pos.x - Math.sin(rigYaw) * dist;
      const cz = this.pos.z - Math.cos(rigYaw) * dist;
      const cy = faceY - Math.sin(this.pitch) * dist * 0.45;
      _camDesired.set(cx, Math.max(this.pos.y + 0.4, cy), cz);
      if (dt >= 0.99 || style === 'minecraft') {
        this.camera.position.copy(_camDesired);
      } else {
        this.camera.position.lerp(_camDesired, 1 - Math.exp(-16 * dt));
      }
      _camTarget.set(this.pos.x, this.pos.y + 1.48, this.pos.z);
      this.camera.lookAt(_camTarget);
    } else {
      const targetShoulder = this.isShiftLockActive() && style !== 'minecraft' ? 0.92 : 0;
      this.curShoulderOffset =
        dt >= 0.99 || style === 'minecraft'
          ? targetShoulder
          : THREE.MathUtils.damp(this.curShoulderOffset, targetShoulder, 12, dt);

      const dist = this.cameraDist;
      const cosP = Math.cos(this.pitch);
      const rightX = Math.cos(this.yaw) * this.curShoulderOffset;
      const rightZ = -Math.sin(this.yaw) * this.curShoulderOffset;

      const eyeOffset = style === 'minecraft' ? PLAYER_PHYSICS.eyeHeight : this.isShiftLockActive() ? 2.15 : 2.25;
      const cx = this.pos.x + Math.sin(this.yaw) * cosP * dist + rightX;
      const cy = this.pos.y + eyeOffset - Math.sin(this.pitch) * dist;
      const cz = this.pos.z + Math.cos(this.yaw) * cosP * dist + rightZ;
      _camDesired.set(cx, Math.max(this.pos.y - 0.5, cy), cz);
      if (dt >= 0.99 || style === 'minecraft') {
        // Minecraft camera snaps instantly with zero rubber-band lag!
        this.camera.position.copy(_camDesired);
      } else {
        const lag = style === 'roblox' ? 14 : 18;
        this.camera.position.lerp(_camDesired, 1 - Math.exp(-lag * dt));
      }
      _camTarget.set(
        this.pos.x + rightX,
        this.pos.y + (style === 'minecraft' ? PLAYER_PHYSICS.eyeHeight : this.isShiftLockActive() ? 1.55 : 1.38),
        this.pos.z + rightZ
      );
      this.camera.lookAt(_camTarget);
    }
  }

  private updateBiomeAtmosphere(dt: number): void {
    const k = Math.min(1, dt * 1.4);
    _colorA.setHex(this.activeBiome.skyTop);
    _colorB.setHex(this.activeBiome.skyHorizon);
    this.curSkyTop.lerp(_colorA, k);
    this.curSkyHorizon.lerp(_colorB, k);
    this.skyMat.uniforms.topColor.value.copy(this.curSkyTop);
    this.skyMat.uniforms.horizonColor.value.copy(this.curSkyHorizon);

    _colorA.setHex(this.activeBiome.fogColor);
    this.curFog.lerp(_colorA, k);
    if (this.videoSettings.fogEnabled && this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(this.curFog);
      const targetFar = this.videoSettings.renderDistance;
      this.scene.fog.near = THREE.MathUtils.damp(this.scene.fog.near, Math.max(12, targetFar * 0.32), 1.5, dt);
      this.scene.fog.far = THREE.MathUtils.damp(this.scene.fog.far, targetFar, 1.5, dt);
    }

    _colorA.setHex(this.activeBiome.sunColor);
    if (this.wasmShadersBoot) {
      _colorB.setHex(0xffb860);
      _colorA.lerp(_colorB, 0.55);
      this.sunLight.color.lerp(_colorA, k);
      const targetSun = Math.max(1.55, this.activeBiome.sunIntensity * 1.18);
      this.sunLight.intensity = THREE.MathUtils.damp(this.sunLight.intensity, targetSun, 1.5, dt);

      _colorA.setHex(this.activeBiome.hemiSky);
      _colorB.setHex(0x6e95eb);
      _colorA.lerp(_colorB, 0.42);
      this.hemiLight.color.lerp(_colorA, k);

      _colorB.setHex(this.activeBiome.hemiGround);
      _colorA.setHex(0x4e3629);
      _colorB.lerp(_colorA, 0.48);
      this.hemiLight.groundColor.lerp(_colorB, k);
    } else {
      this.sunLight.color.lerp(_colorA, k);
      this.sunLight.intensity = THREE.MathUtils.damp(this.sunLight.intensity, this.activeBiome.sunIntensity, 1.5, dt);

      _colorA.setHex(this.activeBiome.hemiSky);
      this.hemiLight.color.lerp(_colorA, k);
      _colorB.setHex(this.activeBiome.hemiGround);
      this.hemiLight.groundColor.lerp(_colorB, k);
    }
  }

  private updateParticles(dt: number): void {
    let anyActive = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyActive = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _posVec.set(0, -999, 0);
        _quat.identity();
        _matrix.compose(_posVec, _quat, _zeroScale);
        this.particleMesh.setMatrixAt(i, _matrix);
        this.particlesDirty = true;
        continue;
      }
      p.vy -= 14 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rx += dt * 7;
      p.ry += dt * 5;
      const s = (1 - p.life / p.maxLife) * p.baseScale;
      _posVec.set(p.x, p.y, p.z);
      _euler.set(p.rx, p.ry, 0);
      _quat.setFromEuler(_euler);
      _scaleVec.setScalar(s);
      _matrix.compose(_posVec, _quat, _scaleVec);
      this.particleMesh.setMatrixAt(i, _matrix);
      this.particlesDirty = true;
    }
    if (this.particlesDirty || anyActive) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      this.particlesDirty = false;
    }
  }

  private unlockExitBarrier(): void {
    this.exitBarrierOpen = true;
    if (this.exitBarrierBlockId === null) return;
    for (let i = 0; i < this.blocks.length; i++) {
      const entry = this.blocks[i];
      if (entry.data.id === this.exitBarrierBlockId) {
        entry.data.isSolid = false;
        entry.mesh.visible = false;
        this.spawnParticles(entry.data.x, entry.data.y, entry.data.z, 0x34d399, 24, 6.5);
        break;
      }
    }
  }

  private handleBedfightsPlayerDeath(blueBedAlive: boolean, reason: string): void {
    this.falls += 1;
    this.audio.playHazard();
    this.spawnParticles(this.pos.x, this.pos.y + 1.0, this.pos.z, 0xef4444, 18, 6.2);
    if (blueBedAlive) {
      this.playerHp = this.playerMaxHp;
      this.playerHitFlash = 0;
      this.playerRig.setHitFlash(false);
      this.playerRespawnInvuln = 1.6;
      this.respawnAtCheckpoint(true);
      this.showToast('YOU DIED!', `${reason} · Respawned at Blue Base`);
      this.emitHud();
    } else {
      this.playerHp = 0;
      this.bedfightsResult = 'lose';
      this.setMinigameOutcome({
        mode: 'bedfights',
        variant: this.bedfightsVariant,
        title: 'Defeat!',
        subtitle: `${reason} without a bed · ${this.runTime.toFixed(1)}s`,
        won: false,
      });
    }
  }

  private checkBedfightsVictory(): void {
    const enemyBedsAlive = this.bedfightsTeams.some(
      (t) => t.team !== 'blue' && t.bedHp > 0
    );
    if (!enemyBedsAlive && this.bedfightsResult === 'none') {
      this.bedfightsResult = 'win';
      this.audio.playCheckpoint();
      this.spawnParticles(this.pos.x, this.pos.y + 1.5, this.pos.z, 0xfacc15, 32, 7.5);
      this.setMinigameOutcome({
        mode: 'bedfights',
        variant: this.bedfightsVariant,
        title: 'Victory!',
        subtitle: `All enemy beds destroyed (${this.bedfightsVariant.toUpperCase()}) · ${this.runTime.toFixed(1)}s`,
        won: true,
      });
    }
  }

  private performBedfightsAttack(): void {
    if (this.mode !== 'bedfights' || this.bedfightsResult !== 'none' || this.attackCooldown > 0) {
      return;
    }
    this.attackCooldown = 0.28;
    this.playerRig.triggerSwing();
    this.audio.playStep('wood');

    // Hit all enemy bots within melee swing reach!
    for (let i = 0; i < this.bedfightsBots.length; i++) {
      const bot = this.bedfightsBots[i];
      if (!bot.alive || bot.team === 'blue') continue;
      const bd = Math.hypot(bot.pos.x - this.pos.x, bot.pos.z - this.pos.z);
      if (bd < 3.8 && Math.abs(bot.pos.y - this.pos.y) < 2.8) {
        const killed = bot.takeDamage(34, this.pos.x, this.pos.z, 13.8);
        this.audio.playLand(16);
        this.spawnParticles(bot.pos.x, bot.pos.y + 1.1, bot.pos.z, killed ? 0xef4444 : 0xfef08a, killed ? 18 : 10, 5.4);
      }
    }

    // Break any enemy bed within reach!
    for (const t of this.bedfightsTeams) {
      if (t.team === 'blue' || t.bedHp <= 0) continue;
      const rd = Math.hypot(t.bedPos.x - this.pos.x, t.bedPos.z - this.pos.z);
      if (rd < 3.7 && Math.abs(this.pos.y - t.bedPos.y) < 2.6) {
        t.bedHp -= 1;
        t.bedMesh.hitFlash();
        this.audio.playCrumble();
        const col = t.team === 'green' ? 0x22c55e : 0xef4444;
        this.spawnParticles(t.bedPos.x, 0.85, t.bedPos.z, col, 16, 5.6);
        if (t.bedHp <= 0) {
          t.bedMesh.setAlive(false);
          this.showToast(`${t.team.toUpperCase()} BED DESTROYED!`, 'Keep fighting!');
          this.checkBedfightsVictory();
        }
        this.sendWorldEvent('bed_hit', { team: t.team, bedHp: t.bedHp });
      }
    }
  }

  private turnSplashValve(index: number, actorName: string, broadcast: boolean): void {
    const ve = this.valveEntries[index];
    if (!ve || ve.visual.turned) return;
    ve.visual.setTurned(true);
    this.valvesTurned += 1;
    this.audio.playCheckpoint();
    this.spawnParticles(ve.spec.x, ve.spec.y + 1.8, ve.spec.z, 0x34d399, 16, 5.2);
    if (this.valvesTurned >= this.valveEntries.length) {
      this.unlockExitBarrier();
      this.showToast('EXIT UNLOCKED!', `${actorName} turned the final valve!`);
    } else {
      this.showToast(
        `Valve Turned (${this.valvesTurned}/${this.valveEntries.length})`,
        `${actorName} · ${this.valveEntries.length - this.valvesTurned} remaining`
      );
    }
    if (broadcast) {
      this.sendWorldEvent('valve_turned', { index });
    }
  }

  private grabPrisonKeycard(actorName: string, broadcast: boolean): void {
    if (this.hasKeycard || !this.keycardMesh || !this.keycardPos) return;
    this.hasKeycard = true;
    this.keycardMesh.group.visible = false;
    this.unlockExitBarrier();
    this.audio.playCheckpoint();
    this.spawnParticles(this.keycardPos.x, 1.5, this.keycardPos.z, 0x38bdf8, 20, 5.8);
    this.showToast('KEYCARD ACQUIRED!', `${actorName} unlocked the North Exit Gate`);
    if (broadcast) {
      this.sendWorldEvent('keycard_grabbed', {});
    }
  }

  private sendWorldEvent(event: string, payload: Record<string, unknown>): void {
    if (
      this.ws &&
      this.ws.readyState === WebSocket.OPEN &&
      (this.mpMode === 'code' || this.mpMode === 'public')
    ) {
      this.ws.send(JSON.stringify({ type: 'world:event', event, payload }));
    }
  }

  private resetBotsToLevelStart(spawnPos: THREE.Vector3): void {
    let idx = 0;
    this.remoteAvatars.forEach((a) => {
      if (!a.isBot) return;
      const spreadX = ((idx % 3) - 1) * 1.45;
      const spreadZ = Math.floor(idx / 3) * 1.2;
      idx += 1;
      const sx = spawnPos.x + spreadX;
      const sy = spawnPos.y + 0.15;
      const sz = spawnPos.z + spreadZ;
      a.curPos.set(sx, sy, sz);
      a.targetPos.set(sx, sy, sz);
      if (!a.checkpointPos) a.checkpointPos = new THREE.Vector3();
      a.checkpointPos.set(sx, sy, sz);
      a.checkpointStage = 0;
      a.vx = 0;
      a.vy = 0;
      a.vz = 0;
      a.grounded = true;
      a.inWater = false;
      a.inSafe = false;
      a.finishAnnounced = false;
      a.wpX = sx;
      a.wpZ = sz;
      a.wpTimer = 0.25 + idx * 0.2;
      a.jumpTimer = 0.4 + idx * 0.25;
      a.rig.root.position.copy(a.curPos);
    });
  }

  private respawnBotAtOwnCheckpoint(
    bot: {
      curPos: THREE.Vector3;
      checkpointPos?: THREE.Vector3;
      vx: number;
      vy: number;
      vz: number;
      grounded: boolean;
      inWater?: boolean;
      wpTimer?: number;
      wpX?: number;
      wpZ?: number;
    },
    forceLevelStart: boolean
  ): void {
    const target = forceLevelStart
      ? this.levelSpawnPos
      : bot.checkpointPos ?? this.levelSpawnPos;
    const jitter = (Math.random() - 0.5) * 1.2;
    bot.curPos.set(target.x + jitter, target.y + 0.25, target.z);
    bot.vx = 0;
    bot.vy = 0;
    bot.vz = 0;
    bot.grounded = true;
    bot.inWater = false;
    bot.wpX = bot.curPos.x;
    bot.wpZ = bot.curPos.z;
    bot.wpTimer = 0.2;
  }

  private setMinigameOutcome(outcome: MinigameOutcome): void {
    this.minigameOutcome = outcome;
    this.keys.clear();
    this.touchJumpHeld = false;
    this.touchSprint = false;
    this.releasePointerLockAndShiftLock();
    this.emitHud();
  }

  public joinRoomCode(code: string, name: string): void {
    this.connectMultiplayer('code', code, name);
  }

  public joinPublicMatch(name: string): void {
    this.connectMultiplayer('public', '', name);
  }

  public startBotLobby(name: string): void {
    this.disconnectMultiplayer();
    this.mpSelfName = name.trim().slice(0, 14) || 'Runner';
    this.mpMode = 'bots';
    this.mpRoom = 'BOT-LOBBY';
    this.mpError = null;

    const botConfigs = [
      { id: 'bot-1', name: 'SkyBot', color: '#38bdf8', shirt: '#0284c7', pants: '#1e3a8a', hair: '#451a03', x: -1.6, z: 1.0 },
      { id: 'bot-2', name: 'VoxelAce', color: '#34d399', shirt: '#059669', pants: '#064e3b', hair: '#1e293b', x: 1.6, z: 1.0 },
      { id: 'bot-3', name: 'BlockPro', color: '#fbbf24', shirt: '#d97706', pants: '#451a03', hair: '#78350f', x: 0, z: 2.2 },
    ];
    for (const bc of botConfigs) {
      const rig = createEmotecraftRagdollRig(
        paintRoleSkin({
          hairColor: bc.hair,
          shirtColor: bc.shirt,
          pantsColor: bc.pants,
          eyeColor: bc.color,
        })
      );
      const sx = this.levelSpawnPos.x + bc.x;
      const sy = this.levelSpawnPos.y + 0.15;
      const sz = this.levelSpawnPos.z + bc.z;
      rig.root.position.set(sx, sy, sz);
      this.mpGroup.add(rig.root);
      this.remoteAvatars.set(bc.id, {
        id: bc.id,
        name: bc.name,
        color: bc.color,
        rig,
        targetPos: new THREE.Vector3(sx, sy, sz),
        curPos: new THREE.Vector3(sx, sy, sz),
        targetYaw: 0,
        curYaw: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        grounded: true,
        sprinting: false,
        mode: this.mode,
        isBot: true,
        wpX: sx,
        wpZ: sz,
        wpTimer: Math.random() * 1.2,
        jumpTimer: 1.0 + Math.random() * 1.5,
        checkpointPos: new THREE.Vector3(sx, sy, sz),
        checkpointStage: 0,
        inWater: false,
        inSafe: false,
        finishAnnounced: false,
      });
    }
    this.showToast('Bot Lobby Active', '3 CPU players joined at the level start');
    this.emitHud();
  }

  public disconnectMultiplayer(): void {
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'leave' }));
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.clearRemoteAvatars();
    this.chatMessages = [];
    this.mpMode = 'offline';
    this.mpRoom = '';
    this.mpError = null;
    this.emitHud();
  }

  private clearRemoteAvatars(): void {
    this.remoteAvatars.forEach((a) => {
      this.mpGroup.remove(a.rig.root);
      a.rig.dispose();
    });
    this.remoteAvatars.clear();
  }

  private connectMultiplayer(matchType: 'code' | 'public', code: string, name: string): void {
    this.disconnectMultiplayer();
    this.mpSelfName = name.trim().slice(0, 14) || 'Runner';
    this.mpMode = 'connecting';
    this.mpError = null;
    this.emitHud();

    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const wsUrl = `${proto}://${window.location.host}/ws`;

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'join',
            matchType,
            code,
            name: this.mpSelfName,
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.type === 'room:joined') {
            this.mpSelfId = String(msg.selfId || '');
            this.mpRoom = String(msg.room || code || 'PUBLIC');
            this.mpMode = msg.matchType === 'public' ? 'public' : 'code';
            this.mpError = null;
            this.clearRemoteAvatars();
            this.chatMessages = Array.isArray(msg.chatHistory)
              ? (msg.chatHistory as ChatMessage[]).slice(-40)
              : [];
            if (Array.isArray(msg.peers)) {
              for (const peer of msg.peers) {
                this.upsertRemotePeer(peer);
              }
            }
            this.showToast(`Joined ${this.mpRoom}`, `${1 + this.remoteAvatars.size} player(s) online`);
            this.emitHud();
          } else if (msg.type === 'chat:message' && msg.message) {
            const incoming = msg.message as ChatMessage;
            if (
              typeof incoming.id === 'string' &&
              typeof incoming.text === 'string' &&
              !this.chatMessages.some((m) => m.id === incoming.id)
            ) {
              this.chatMessages = [...this.chatMessages.slice(-49), incoming];
              this.emitHud();
            }
          } else if (msg.type === 'player:joined' && msg.player) {
            this.upsertRemotePeer(msg.player);
            this.showToast(`${msg.player.name} joined`, `Room ${this.mpRoom}`);
            this.emitHud();
          } else if (msg.type === 'player:left') {
            const existing = this.remoteAvatars.get(String(msg.id));
            if (existing) {
              this.mpGroup.remove(existing.rig.root);
              existing.rig.dispose();
              this.remoteAvatars.delete(String(msg.id));
              this.emitHud();
            }
          } else if (msg.type === 'player:state' && msg.state) {
            this.upsertRemotePeer(msg.state);
          } else if (msg.type === 'world:event') {
            const actorName = String(msg.senderName || 'Teammate');
            const payload = (msg.payload ?? {}) as Record<string, unknown>;
            if (msg.event === 'valve_turned' && this.mode === 'splash') {
              const idx = Number(payload.index);
              if (Number.isInteger(idx)) {
                this.turnSplashValve(idx, actorName, false);
              }
            } else if (msg.event === 'keycard_grabbed' && this.mode === 'prison') {
              this.grabPrisonKeycard(actorName, false);
            } else if (msg.event === 'bed_hit' && this.mode === 'bedfights') {
              const teamId = String(payload.team || '');
              const t = this.bedfightsTeams.find((tm) => tm.team === teamId);
              if (t && t.bedHp > 0) {
                t.bedHp = Math.max(0, Number(payload.bedHp ?? t.bedHp - 1));
                t.bedMesh.hitFlash();
                if (t.bedHp <= 0) {
                  t.bedMesh.setAlive(false);
                  this.checkBedfightsVictory();
                }
              }
            }
          } else if (msg.type === 'error') {
            this.mpError = String(msg.message || 'Could not join room.');
            this.mpMode = 'offline';
            this.emitHud();
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        this.mpError = 'Multiplayer server unreachable. Try Bot Lobby!';
        this.mpMode = 'offline';
        this.emitHud();
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          if (this.mpMode === 'connecting') {
            this.mpMode = 'offline';
            this.mpError = 'Connection closed.';
            this.emitHud();
          }
        }
      };
    } catch {
      this.mpError = 'WebSocket unavailable. Try Bot Lobby!';
      this.mpMode = 'offline';
      this.emitHud();
    }
  }

  private upsertRemotePeer(p: {
    id: string;
    name?: string;
    color?: string;
    mode?: string;
    x?: number;
    y?: number;
    z?: number;
    yaw?: number;
    vx?: number;
    vy?: number;
    vz?: number;
    grounded?: boolean;
    sprinting?: boolean;
  }): void {
    const id = String(p.id);
    if (!id || id === this.mpSelfId) return;
    let avatar = this.remoteAvatars.get(id);
    if (!avatar) {
      const color = p.color || '#38bdf8';
      const rig = createEmotecraftRagdollRig(
        paintRoleSkin({
          hairColor: '#27272a',
          shirtColor: color,
          pantsColor: '#1e293b',
          eyeColor: color,
        })
      );
      const px = typeof p.x === 'number' ? p.x : 0;
      const py = typeof p.y === 'number' ? p.y : 0.1;
      const pz = typeof p.z === 'number' ? p.z : 8;
      rig.root.position.set(px, py, pz);
      this.mpGroup.add(rig.root);
      avatar = {
        id,
        name: p.name || `Player${id}`,
        color,
        rig,
        targetPos: new THREE.Vector3(px, py, pz),
        curPos: new THREE.Vector3(px, py, pz),
        targetYaw: p.yaw ?? 0,
        curYaw: p.yaw ?? 0,
        vx: p.vx ?? 0,
        vy: p.vy ?? 0,
        vz: p.vz ?? 0,
        grounded: p.grounded ?? true,
        sprinting: p.sprinting ?? false,
        mode: p.mode || 'hub',
      };
      this.remoteAvatars.set(id, avatar);
    } else {
      if (typeof p.x === 'number' && typeof p.y === 'number' && typeof p.z === 'number') {
        avatar.targetPos.set(p.x, p.y, p.z);
      }
      if (typeof p.yaw === 'number') avatar.targetYaw = p.yaw;
      avatar.vx = p.vx ?? avatar.vx;
      avatar.vy = p.vy ?? avatar.vy;
      avatar.vz = p.vz ?? avatar.vz;
      avatar.grounded = p.grounded ?? avatar.grounded;
      avatar.sprinting = p.sprinting ?? avatar.sprinting;
      avatar.mode = p.mode || avatar.mode;
    }
  }

  private updateMultiplayerAndBots(dt: number): void {
    // Send local state over WebSocket (~15Hz)
    if (this.ws && this.ws.readyState === WebSocket.OPEN && (this.mpMode === 'code' || this.mpMode === 'public')) {
      this.mpSendAccum += dt;
      if (this.mpSendAccum >= 0.065) {
        this.mpSendAccum = 0;
        this.ws.send(
          JSON.stringify({
            type: 'state',
            mode: this.mode,
            x: this.pos.x,
            y: this.pos.y,
            z: this.pos.z,
            yaw: this.playerRig.root.rotation.y,
            vx: this.vel.x,
            vy: this.vel.y,
            vz: this.vel.z,
            grounded: this.grounded,
            sprinting:
              this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint,
          })
        );
      }
    }

    // Animate & move remote peers or Bot Lobby CPUs (CPU bots play EVERY mode independently!)
    this.remoteAvatars.forEach((a) => {
      if (a.isBot) {
        // Hide duplicate lobby rigs inside BedFights (they become your active Blue teammates there!)
        a.rig.root.visible = this.mode !== 'bedfights';
        if (!a.rig.root.visible) return;

        a.wpTimer = (a.wpTimer ?? 0) - dt;
        a.jumpTimer = (a.jumpTimer ?? 1.5) - dt;
        a.inWater = false;

        if (this.mode === 'hub') {
          if (a.wpTimer <= 0) {
            a.wpTimer = 2.4 + Math.random() * 2.6;
            const hubStops = [
              [0, 0],
              [0, -20],
              [-18, -6],
              [-18, 6],
              [18, -8],
              [18, 8],
              [10, 13.5],
              [-10, 13.5],
              [0, 14],
            ];
            const pick = hubStops[Math.floor(Math.random() * hubStops.length)];
            a.wpX = pick[0] + (Math.random() - 0.5) * 4;
            a.wpZ = pick[1] + (Math.random() - 0.5) * 4;
          }
          const dx = (a.wpX ?? 0) - a.curPos.x;
          const dz = (a.wpZ ?? 0) - a.curPos.z;
          const dist = Math.hypot(dx, dz);
          const speed = 5.4;
          if (dist > 0.7) {
            a.vx = (dx / dist) * speed;
            a.vz = (dz / dist) * speed;
            a.curPos.x += a.vx * dt;
            a.curPos.z += a.vz * dt;
            a.targetYaw = Math.atan2(-dx, -dz);
            a.sprinting = dist > 5;
          } else {
            a.vx *= 0.84;
            a.vz *= 0.84;
            a.sprinting = false;
          }
          if (a.jumpTimer <= 0 && a.grounded) {
            a.vy = 8.8;
            a.grounded = false;
            a.jumpTimer = 1.6 + Math.random() * 2.8;
          }
          a.vy -= 22 * dt;
          a.curPos.y += a.vy * dt;
          if (a.curPos.y <= 0) {
            a.curPos.y = 0;
            a.vy = 0;
            a.grounded = true;
          }
        } else {
          // Determine independent mode objective point (ZERO coupling to human player pos!)
          let goalX = this.activeFinishPos?.x ?? 0;
          let goalZ = this.activeFinishPos?.z ?? a.curPos.z - 20;

          if (this.mode === 'splash') {
            let bestValveDist = Infinity;
            let foundValve = false;
            for (let i = 0; i < this.valveEntries.length; i++) {
              const ve = this.valveEntries[i];
              if (ve.visual.turned) continue;
              const vd = Math.hypot(ve.spec.x - a.curPos.x, ve.spec.z - a.curPos.z);
              if (vd < bestValveDist) {
                bestValveDist = vd;
                goalX = ve.spec.x;
                goalZ = ve.spec.z;
                foundValve = true;
              }
            }
            if (!foundValve && this.activeFinishPos) {
              goalX = this.activeFinishPos.x;
              goalZ = this.activeFinishPos.z;
            }
          } else if (this.mode === 'prison') {
            if (!this.hasKeycard && this.keycardPos) {
              goalX = this.keycardPos.x;
              goalZ = this.keycardPos.z;
            } else if (this.activeFinishPos) {
              goalX = this.activeFinishPos.x;
              goalZ = this.activeFinishPos.z;
            }
          } else if (this.mode === 'slip' && this.activeFinishPos) {
            goalX = this.activeFinishPos.x;
            goalZ = this.activeFinishPos.z;
          }

          if (a.wpTimer <= 0) {
            a.wpTimer = this.mode === 'slip' ? 0.25 : 0.48 + Math.random() * 0.25;
            if (this.mode === 'slip' && this.activeBarSegments.length > 0) {
              // Follow thin iron bar segments toward finish
              let bestBar = this.activeBarSegments[0];
              let bestScore = Infinity;
              for (let i = 0; i < this.activeBarSegments.length; i++) {
                const seg = this.activeBarSegments[i];
                const dToFinish = Math.hypot(seg.x - goalX, seg.z - goalZ);
                const dFromBot = Math.hypot(seg.x - a.curPos.x, seg.z - a.curPos.z);
                if (dFromBot < 0.8 || dFromBot > 14) continue;
                const score = dToFinish + dFromBot * 0.4;
                if (score < bestScore) {
                  bestScore = score;
                  bestBar = seg;
                }
              }
              a.wpX = bestBar.x + (Math.random() - 0.5) * Math.min(0.45, bestBar.w * 0.4);
              a.wpZ = bestBar.z + (Math.random() - 0.5) * Math.min(0.45, bestBar.d * 0.4);
            } else if (this.mode === 'prison') {
              // Steer through courtyard toward Keycard / North Gate
              const dxG = goalX - a.curPos.x;
              const dzG = goalZ - a.curPos.z;
              const dG = Math.max(0.01, Math.hypot(dxG, dzG));
              const step = Math.min(5.5, dG);
              a.wpX = a.curPos.x + (dxG / dG) * step + (Math.random() - 0.5) * 1.6;
              a.wpZ = a.curPos.z + (dzG / dG) * step + (Math.random() - 0.5) * 1.2;
            } else {
              // Obby & Splash: pick safest solid forward/goal-aligned platform
              let bestBlock: BlockInstanceData | null = null;
              let bestScore = Infinity;
              const botStage = a.checkpointStage ?? 0;
              for (let i = 0; i < this.blocks.length; i++) {
                const b = this.blocks[i].data;
                if (!b.isSolid || b.isHazard || b.crumbleState === 'fallen') continue;
                const topY = b.y + b.h * 0.5;
                if (topY < -5) continue;
                const dist = Math.hypot(b.x - a.curPos.x, b.z - a.curPos.z);
                if (dist < 1.1 || dist > 11.5) continue;
                if (this.mode === 'playing') {
                  if (b.stageIndex <= botStage && b.z >= a.curPos.z - 0.4) continue;
                  const stageAdvance = Math.max(0, b.stageIndex - botStage);
                  const score = dist - stageAdvance * 1.1;
                  if (score < bestScore) {
                    bestScore = score;
                    bestBlock = b;
                  }
                } else {
                  const dAfter = Math.hypot(b.x - goalX, b.z - goalZ);
                  const dNow = Math.hypot(a.curPos.x - goalX, a.curPos.z - goalZ);
                  const score = dAfter - dNow + dist * 0.45;
                  if (score < bestScore) {
                    bestScore = score;
                    bestBlock = b;
                  }
                }
              }
              if (bestBlock) {
                a.wpX = bestBlock.x + (Math.random() - 0.5) * Math.min(0.55, bestBlock.w * 0.25);
                a.wpZ = bestBlock.z;
              } else {
                const dxG = goalX - a.curPos.x;
                const dzG = goalZ - a.curPos.z;
                const dG = Math.max(0.01, Math.hypot(dxG, dzG));
                a.wpX = a.curPos.x + (dxG / dG) * 4.0;
                a.wpZ = a.curPos.z + (dzG / dG) * 4.0;
              }
            }
          }

          const tx = a.wpX ?? goalX;
          const tz = a.wpZ ?? goalZ;
          const dx = tx - a.curPos.x;
          const dz = tz - a.curPos.z;
          const dist = Math.hypot(dx, dz);
          const speed = this.mode === 'slip' ? 5.1 : 6.1;
          if (dist > 0.3) {
            const stepX = (dx / dist) * speed;
            const stepZ = (dz / dist) * speed;
            const nextX = a.curPos.x + stepX * dt;
            const nextZ = a.curPos.z + stepZ * dt;

            // Simple horizontal wall push-back in Prison Escape so bots walk around cover walls!
            let blocked = false;
            if (this.mode === 'prison') {
              for (let i = 0; i < this.blocks.length; i++) {
                const b = this.blocks[i].data;
                if (!b.isSolid || b.y + b.h * 0.5 <= a.curPos.y + 0.4) continue;
                if (Math.abs(nextX - b.x) < b.w * 0.5 + 0.45 && Math.abs(nextZ - b.z) < b.d * 0.5 + 0.45) {
                  blocked = true;
                  break;
                }
              }
            }
            if (blocked) {
              a.wpX = a.curPos.x + (Math.random() > 0.5 ? 2.8 : -2.8);
              a.wpTimer = 0.25;
              a.vx *= 0.5;
              a.vz *= 0.5;
            } else {
              a.vx = stepX;
              a.vz = stepZ;
              a.curPos.x = nextX;
              a.curPos.z = nextZ;
              a.targetYaw = Math.atan2(-dx, -dz);
              a.sprinting = true;
            }
          } else {
            a.vx *= 0.8;
            a.vz *= 0.8;
            a.sprinting = false;
          }

          // Find exact top surface Y beneath bot right now + save independent Obby checkpoints!
          let supportY = -999;
          let standingB: BlockInstanceData | null = null;
          for (let i = 0; i < this.blocks.length; i++) {
            const b = this.blocks[i].data;
            if (!b.isSolid || b.crumbleState === 'fallen') continue;
            if (Math.abs(a.curPos.x - b.x) <= b.w * 0.5 + 0.35 && Math.abs(a.curPos.z - b.z) <= b.d * 0.5 + 0.35) {
              const topY = b.y + b.h * 0.5;
              if (topY <= a.curPos.y + 1.1 && topY > supportY) {
                supportY = topY;
                standingB = b;
              }
            }
          }

          // Water physics for bots in Don't Splash & Don't Slip!
          if ((this.mode === 'splash' || this.mode === 'slip') && a.curPos.y <= this.activeWaterY + 0.65) {
            a.inWater = true;
            if (this.mode === 'splash') {
              a.curPos.y = Math.max(this.activeWaterY + 0.12, a.curPos.y);
              a.vx *= 0.86;
              a.vz *= 0.86;
              a.vy = Math.max(0, a.vy * 0.5);
            } else {
              // Don't Slip: bot leaps straight back up onto iron bars using strong water jump!
              if (a.curPos.y < this.activeWaterY + 0.05) a.curPos.y = this.activeWaterY + 0.05;
              if (a.jumpTimer <= 0) {
                a.vy = 20.8;
                a.jumpTimer = 0.55;
                a.grounded = false;
                this.spawnParticles(a.curPos.x, this.activeWaterY + 0.2, a.curPos.z, 0x7dd3fc, 5, 3.0);
              }
            }
          } else {
            const needJump =
              (supportY < -100 && a.grounded && this.mode !== 'slip') ||
              (dist > 2.2 && a.grounded && a.jumpTimer <= 0 && this.mode !== 'prison');
            if (needJump) {
              a.vy = 9.8;
              a.grounded = false;
              a.jumpTimer = 0.7 + Math.random() * 0.4;
            }
          }

          a.vy -= 24 * dt;
          a.curPos.y += a.vy * dt;
          if (supportY > -100 && a.curPos.y <= supportY && a.vy <= 0) {
            if (standingB?.isHazard) {
              this.spawnParticles(a.curPos.x, supportY + 0.2, a.curPos.z, 0xff6b22, 10, 4.2);
              this.respawnBotAtOwnCheckpoint(a, false);
            } else {
              a.curPos.y = supportY;
              a.vy = 0;
              a.grounded = true;
              if (standingB && standingB.stageIndex > (a.checkpointStage ?? 0)) {
                if (standingB.isCheckpoint || standingB.stageIndex - (a.checkpointStage ?? 0) >= 8) {
                  a.checkpointStage = standingB.stageIndex;
                  if (!a.checkpointPos) a.checkpointPos = new THREE.Vector3();
                  a.checkpointPos.set(standingB.x, supportY + 0.25, standingB.z);
                }
              }
            }
          } else if (a.curPos.y < (a.checkpointPos?.y ?? this.levelSpawnPos.y) - 18) {
            // Bot fell off — respawn at ITS OWN checkpoint (never player's position!)
            this.respawnBotAtOwnCheckpoint(a, false);
          }

          // Bots can complete minigame triggers (turn Poolrooms valves, grab Prison keycard, reach Finish!)
          if (this.mode === 'splash') {
            for (let i = 0; i < this.valveEntries.length; i++) {
              const ve = this.valveEntries[i];
              if (!ve.visual.turned && Math.hypot(a.curPos.x - ve.spec.x, a.curPos.z - ve.spec.z) < 2.25) {
                this.turnSplashValve(i, a.name, true);
              }
            }
          } else if (this.mode === 'prison' && !this.hasKeycard && this.keycardPos) {
            if (Math.hypot(a.curPos.x - this.keycardPos.x, a.curPos.z - this.keycardPos.z) < 2.3) {
              this.grabPrisonKeycard(a.name, true);
            }
          }
          if (
            !a.finishAnnounced &&
            this.activeFinishPos &&
            Math.hypot(a.curPos.x - this.activeFinishPos.x, a.curPos.z - this.activeFinishPos.z) <
              this.activeFinishPos.radius
          ) {
            if (this.mode !== 'splash' || this.exitBarrierOpen) {
              if (this.mode !== 'prison' || this.hasKeycard) {
                a.finishAnnounced = true;
                this.showToast(`${a.name} Reached Finish!`, 'Hurry to the exit!');
              }
            }
          }
        }
      } else {
        // Real remote player synced via WebSocket
        a.rig.root.visible = a.mode === this.mode;
        if (!a.rig.root.visible) return;
        const lerp = 1 - Math.exp(-14 * dt);
        a.curPos.lerp(a.targetPos, lerp);
      }

      let yawDiff = a.targetYaw - a.curYaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      a.curYaw += yawDiff * Math.min(1, dt * 10);

      a.rig.root.position.copy(a.curPos);
      a.rig.root.rotation.y = a.curYaw;
      a.rig.update({
        dt,
        elapsed: this.elapsed,
        horizSpeed: Math.hypot(a.vx, a.vz),
        velX: a.vx,
        velY: a.vy,
        velZ: a.vz,
        accelForward: 0,
        accelRight: 0,
        turnRate: 0,
        grounded: a.grounded,
        sprinting: a.sprinting,
        onIce: false,
      });
    });
  }

  private overlapsX(b: BlockInstanceData, halfW: number): boolean {
    return this.pos.x + halfW > b.x - b.w / 2 && this.pos.x - halfW < b.x + b.w / 2;
  }

  private overlapsZ(b: BlockInstanceData, halfW: number): boolean {
    return this.pos.z + halfW > b.z - b.d / 2 && this.pos.z - halfW < b.z + b.d / 2;
  }

  private overlapsY(b: BlockInstanceData, pH: number, margin: number): boolean {
    return this.pos.y + pH > b.y - b.h / 2 + margin && this.pos.y < b.y + b.h / 2 - margin;
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.timerId);

    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);

    for (let i = 0; i < this.decors.length; i++) {
      disposeVoxelGroup(this.decors[i].group);
    }
    for (let i = 0; i < this.hubArchGroups.length; i++) {
      disposeVoxelGroup(this.hubArchGroups[i]);
    }
    for (let i = 0; i < this.portalCurtains.length; i++) {
      this.portalCurtains[i].mat.dispose();
    }
    this.activeShark?.dispose();
    this.activeIKMonster?.dispose();
    for (let i = 0; i < this.activeCops.length; i++) {
      this.activeCops[i].dispose();
    }
    for (let i = 0; i < this.valveEntries.length; i++) {
      this.valveEntries[i].visual.dispose();
    }
    this.keycardMesh?.dispose();
    for (let i = 0; i < this.bedfightsBots.length; i++) {
      this.bedfightsBots[i].dispose();
    }
    for (let i = 0; i < this.bedfightsTeams.length; i++) {
      this.bedfightsTeams[i].bedMesh.dispose();
    }
    this.computerTerminal?.dispose();
    this.disconnectMultiplayer();
    this.rtxManager?.dispose();
    this.shaftPass?.dispose();
    this.composer?.dispose();
    this.wasmKernel?.dispose();

    if (this.renderer) {
      const dom = this.renderer.domElement;
      dom.removeEventListener('mousedown', this.onMouseDown);
      dom.removeEventListener('wheel', this.onWheel);
      dom.removeEventListener('touchstart', this.onTouchStart);
      dom.removeEventListener('touchmove', this.onTouchMove);
      dom.removeEventListener('touchend', this.onTouchEnd);
      dom.removeEventListener('touchcancel', this.onTouchEnd);
      dom.removeEventListener('contextmenu', this.onContextMenu);
      dom.removeEventListener('webglcontextlost', this.onContextLost);
      this.renderer.dispose();
      dom.parentElement?.removeChild(dom);
    }

    this.compactBoxCache.forEach((g) => g.dispose());
    this.unitBox.dispose();
    this.noTopBox.dispose();
    this.sideOnlyBox.dispose();
    this.checkpointQuad.dispose();
    this.portalCurtainGeo.dispose();
    this.starGeo.dispose();
    this.starMat.dispose();
    this.beaconGeo.dispose();
    this.beaconIdleMat.dispose();
    this.beaconActiveMat.dispose();
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.cloudMat.dispose();
    this.scaffoldGeo.dispose();
    this.scaffoldMat.dispose();
    this.shadowBlobGeo.dispose();
    this.shadowBlobMat.dispose();
    this.skyDome?.geometry.dispose();
    this.skyMat?.dispose();
    this.playerRig?.dispose();
    this.materials?.dispose();
    this.audio.dispose();
  }
}
