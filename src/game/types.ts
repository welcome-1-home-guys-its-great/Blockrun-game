export type Difficulty = 'normal' | 'hard';

export type CameraMode = 'third' | 'first' | 'front';

export type CameraStyle = 'default' | 'minecraft' | 'roblox';

export type GameMode = 'hub' | 'playing' | 'paused' | 'splash' | 'slip' | 'prison' | 'bedfights';

export type BedfightsVariant = 'solo' | 'duo' | 'triplet' | '4v4v4';

export type PortalId =
  | 'normal'
  | 'hard'
  | 'seed'
  | 'splash'
  | 'slip'
  | 'prison'
  | 'bedfights_solo'
  | 'bedfights_duo'
  | 'bedfights_triplet'
  | 'bedfights_4v4v4';

export type BiomeId = 'meadow' | 'desert' | 'glacier' | 'nether' | 'citadel';

export type BlockKind =
  | 'grass'
  | 'dirt'
  | 'stone'
  | 'planks'
  | 'sandstone'
  | 'terracotta'
  | 'snow'
  | 'ice'
  | 'basalt'
  | 'netherrack'
  | 'magma'
  | 'slime'
  | 'crumble'
  | 'moving'
  | 'quartz'
  | 'obsidian'
  | 'emerald'
  | 'checkpoint'
  | 'log'
  | 'leaves'
  | 'cactus'
  | 'gold'
  | 'lantern';

export type StepSoundType = 'grass' | 'wood' | 'stone' | 'ice' | 'slime' | 'crumble' | 'sand';

export interface BiomeConfig {
  id: BiomeId;
  name: string;
  skyTop: number;
  skyHorizon: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  primaryBlock: BlockKind;
  secondaryBlock: BlockKind;
  accentBlock: BlockKind;
  underBlock: BlockKind;
  islandColor: number;
  cloudTint: number;
}

export const BIOMES: readonly BiomeConfig[] = [
  {
    id: 'meadow',
    name: 'Emerald Meadow',
    skyTop: 0x3b82d6,
    skyHorizon: 0xbde0ff,
    fogColor: 0xb8dcfa,
    fogNear: 36,
    fogFar: 118,
    sunColor: 0xfff5da,
    sunIntensity: 2.35,
    hemiSky: 0x9ed0ff,
    hemiGround: 0x4f7842,
    hemiIntensity: 1.1,
    primaryBlock: 'grass',
    secondaryBlock: 'planks',
    accentBlock: 'stone',
    underBlock: 'dirt',
    islandColor: 0x5c8f4a,
    cloudTint: 0xffffff,
  },
  {
    id: 'desert',
    name: 'Golden Mesa',
    skyTop: 0xd98a3b,
    skyHorizon: 0xffe4b8,
    fogColor: 0xfadca8,
    fogNear: 34,
    fogFar: 112,
    sunColor: 0xffe2ab,
    sunIntensity: 2.55,
    hemiSky: 0xffd7a1,
    hemiGround: 0xa16236,
    hemiIntensity: 1.05,
    primaryBlock: 'sandstone',
    secondaryBlock: 'terracotta',
    accentBlock: 'planks',
    underBlock: 'sandstone',
    islandColor: 0xc9965b,
    cloudTint: 0xfff3de,
  },
  {
    id: 'glacier',
    name: 'Frost Peaks',
    skyTop: 0x4f84b8,
    skyHorizon: 0xdcf1ff,
    fogColor: 0xd5ecfc,
    fogNear: 35,
    fogFar: 116,
    sunColor: 0xf2f8ff,
    sunIntensity: 2.3,
    hemiSky: 0xcde9ff,
    hemiGround: 0x5a7f9e,
    hemiIntensity: 1.2,
    primaryBlock: 'snow',
    secondaryBlock: 'ice',
    accentBlock: 'stone',
    underBlock: 'stone',
    islandColor: 0x9bc4e2,
    cloudTint: 0xf2f9ff,
  },
  {
    id: 'nether',
    name: 'Crimson Ridge',
    skyTop: 0x3b1214,
    skyHorizon: 0xb84724,
    fogColor: 0x8f331c,
    fogNear: 28,
    fogFar: 100,
    sunColor: 0xffa86b,
    sunIntensity: 2.15,
    hemiSky: 0xd95f36,
    hemiGround: 0x2b1212,
    hemiIntensity: 1.05,
    primaryBlock: 'basalt',
    secondaryBlock: 'netherrack',
    accentBlock: 'gold',
    underBlock: 'basalt',
    islandColor: 0x5e221a,
    cloudTint: 0xc97455,
  },
  {
    id: 'citadel',
    name: 'Sky Citadel',
    skyTop: 0x24305e,
    skyHorizon: 0xf4b287,
    fogColor: 0xd69f89,
    fogNear: 36,
    fogFar: 122,
    sunColor: 0xffd19c,
    sunIntensity: 2.3,
    hemiSky: 0x8ea4e6,
    hemiGround: 0x5e4959,
    hemiIntensity: 1.15,
    primaryBlock: 'quartz',
    secondaryBlock: 'obsidian',
    accentBlock: 'emerald',
    underBlock: 'obsidian',
    islandColor: 0x676b8c,
    cloudTint: 0xffebd6,
  },
];

export interface BlockInstanceData {
  id: number;
  stageIndex: number;
  kind: BlockKind;
  // Center coordinates of the block in world space
  x: number;
  y: number;
  z: number;
  // Dimensions (width X, height Y, depth Z)
  w: number;
  h: number;
  d: number;
  // Gameplay flags
  isSolid: boolean;
  isHazard: boolean;
  isBounce: boolean;
  isSlippery: boolean;
  isCrumble: boolean;
  isCheckpoint: boolean;
  checkpointActivated?: boolean;
  // Moving block metadata
  moveAxis?: 'x' | 'y' | 'z';
  moveAmp?: number;
  moveSpeed?: number;
  movePhase?: number;
  baseX: number;
  baseY: number;
  baseZ: number;
  vx: number;
  vy: number;
  vz: number;
  // Crumble runtime state
  crumbleState: 'idle' | 'shaking' | 'fallen';
  crumbleTimer: number;
}

export interface StarInstanceData {
  id: number;
  stageIndex: number;
  x: number;
  y: number;
  z: number;
  collected: boolean;
  baseY: number;
  phase: number;
}

export interface HudToast {
  id: number;
  title: string;
  subtitle?: string;
}

export interface MinigameOutcome {
  mode: GameMode;
  variant?: BedfightsVariant;
  title: string;
  subtitle: string;
  won: boolean;
}

export type MultiplayerMode = 'offline' | 'connecting' | 'code' | 'public' | 'bots';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  color: string;
  text: string;
  timestamp: number;
  system?: boolean;
}

export interface MultiplayerSnapshot {
  mode: MultiplayerMode;
  room: string;
  count: number;
  selfName: string;
  peers: { id: string; name: string; color: string; isBot?: boolean }[];
  error: string | null;
}

export interface HudSnapshot {
  mode: GameMode;
  bedfightsVariant: BedfightsVariant;
  stage: number;
  bestStage: number;
  checkpointStage: number;
  stars: number;
  falls: number;
  elapsedSeconds: number;
  biomeName: string;
  biomeId: BiomeId;
  seed: string;
  difficulty: Difficulty;
  cameraMode: CameraMode;
  cameraStyle: CameraStyle;
  muted: boolean;
  pointerLocked: boolean;
  shiftLockActive: boolean;
  isSprinting: boolean;
  fps: number;
  cheatsEnabled: boolean;
  runTainted: boolean;
  playerHp: number;
  playerMaxHp: number;
  minigameAlert: string | null;
  minigameOutcome: MinigameOutcome | null;
  nearComputer: boolean;
  computerFocused: boolean;
  wasmShadersActive: boolean;
  multiplayer: MultiplayerSnapshot;
  chatMessages: ChatMessage[];
  toast: HudToast | null;
}

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';

export interface VideoSettings {
  preset: GraphicsPreset;
  renderDistance: number; // 40..150
  fov: number; // 55..95
  resolutionScale: number; // 0.5..1.5
  shadows: boolean;
  clouds: boolean;
  particles: boolean;
  fogEnabled: boolean;
  showFps: boolean;
  cameraStyle: CameraStyle;
  shaders: boolean;
}

export const DEFAULT_VIDEO_SETTINGS: VideoSettings = {
  preset: 'high',
  renderDistance: 118,
  fov: 64,
  resolutionScale: 1.0,
  shadows: true,
  clouds: true,
  particles: true,
  fogEnabled: true,
  showFps: true,
  cameraStyle: 'default',
  shaders: false,
};

export interface CosmeticSettings {
  customSkinDataUrl: string | null;
  customCapeDataUrl: string | null;
  freshMovesEyes: boolean;
  layer3d: boolean;
  outerLayer: boolean;
  slimArms: boolean;
}

export const DEFAULT_COSMETIC_SETTINGS: CosmeticSettings = {
  customSkinDataUrl: null,
  customCapeDataUrl: null,
  freshMovesEyes: false,
  layer3d: false,
  outerLayer: true,
  slimArms: false,
};

export interface CheatSettings {
  enabled: boolean;
  fly: boolean;
  noFall: boolean;
  multiJump: boolean;
  speedEnabled: boolean;
  speedMultiplier: number; // 1.0 .. 3.0
  jumpEnabled: boolean;
  jumpMultiplier: number; // 1.0 .. 2.5
  autoSprint: boolean;
  lowGravity: boolean;
  scaffold: boolean;
}

export const DEFAULT_CHEAT_SETTINGS: CheatSettings = {
  enabled: false,
  fly: false,
  noFall: true,
  multiJump: false,
  speedEnabled: false,
  speedMultiplier: 1.6,
  jumpEnabled: false,
  jumpMultiplier: 1.45,
  autoSprint: false,
  lowGravity: false,
  scaffold: false,
};

export interface HubLabelAnchor {
  id: PortalId | 'leaderboard' | 'computer' | string;
  title: string;
  subtitle: string;
  color: string;
  x: number;
  y: number;
  visible: boolean;
  isNametag?: boolean;
}

export interface GameCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onWebglError: (message: string) => void;
  onOpenSeedModal: () => void;
  onOpenComputer: () => void;
  onPortalLabelsUpdate: (labels: HubLabelAnchor[]) => void;
}
