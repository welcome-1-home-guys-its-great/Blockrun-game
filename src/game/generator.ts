import { SeededRng } from './rng';
import {
  BIOMES,
  type BiomeConfig,
  type BlockInstanceData,
  type BlockKind,
  type Difficulty,
  type StarInstanceData,
} from './types';

export const STAGES_PER_CHECKPOINT = 10;
export const STAGES_PER_BIOME = 25;

// Shared player kinematic reference for guaranteed-reachable integer-grid jump generation
export const PLAYER_PHYSICS = {
  walkSpeed: 7.4,
  sprintSpeed: 10.6,
  jumpVelocity: 11.4,
  slimeVelocity: 19.8,
  gravity: 29.0,
  playerWidth: 0.6,
  playerHeight: 1.8,
  eyeHeight: 1.56,
  coyoteTime: 0.13,
  jumpBuffer: 0.14,
} as const;

export interface DecorSpec {
  kind: 'tree' | 'cactus' | 'pillar' | 'lantern' | 'floatingIsland';
  // Center of bottom-most 1x1x1 block in world space (placed on integer voxel grid)
  x: number;
  y: number;
  z: number;
  biome: BiomeConfig;
  stageIndex: number;
}

export interface GeneratedChunk {
  blocks: BlockInstanceData[];
  stars: StarInstanceData[];
  decors: DecorSpec[];
}

export function getBiomeForStage(stageIndex: number): BiomeConfig {
  const idx = Math.floor(Math.max(0, stageIndex) / STAGES_PER_BIOME) % BIOMES.length;
  return BIOMES[idx];
}

/**
 * Pure integer-grid Minecraft voxel obby generator.
 * Every platform width (w), height (h), depth (d), and block face sits cleanly on integer
 * 1x1x1 Minecraft block coordinates — zero stretched textures or non-voxel slabs!
 */
export class ObbyGenerator {
  private rng: SeededRng;
  private difficulty: Difficulty;
  private nextBlockId = 1;
  private nextStarId = 1;

  // Grid cursor tracks integer coordinates of the most recently placed platform
  private cursorX = 0; // center X
  private cursorTopY = 0; // top surface Y of platform (integer)
  private cursorFrontZ = -3; // front (-Z) edge integer coordinate
  private currentStage = 0;
  private lastCheckpointStage = 0;
  private chainRemaining = 0;
  private activePattern:
    | 'classic'
    | 'stairs'
    | 'crumble'
    | 'ice'
    | 'moving'
    | 'magma'
    | 'split' = 'classic';
  private stairDir = 1;

  constructor(seed: string, difficulty: Difficulty) {
    this.rng = new SeededRng(seed);
    this.difficulty = difficulty;
  }

  getGeneratedStage(): number {
    return this.currentStage;
  }

  private pushPlatform(
    blocks: BlockInstanceData[],
    stageIndex: number,
    kind: BlockKind,
    cx: number,
    topY: number,
    backZ: number,
    w: number,
    d: number,
    extra?: Partial<BlockInstanceData>
  ): void {
    const cz = backZ - d / 2;
    blocks.push(
      this.makeBlock({
        stageIndex,
        kind,
        x: cx,
        y: topY - 0.5,
        z: cz,
        w,
        h: 1,
        d,
        ...extra,
      })
    );
  }

  /** Builds the starting spawn sanctuary island (stage 0) and initial parkour runway */
  generateStart(): GeneratedChunk {
    const blocks: BlockInstanceData[] = [];
    const stars: StarInstanceData[] = [];
    const decors: DecorSpec[] = [];
    const biome = getBiomeForStage(0);

    // True integer 7x1x7 spawn island (top surface at y = 0, centered at x=0, z=0)
    const startW = 7;
    const startD = 7;
    const backZ = 3.5;
    this.pushPlatform(blocks, 0, biome.primaryBlock, 0, 0, backZ, startW, startD);
    // Tiered integer underside layers (5x1x5 dirt, 3x1x3 cobblestone)
    this.pushPlatform(blocks, 0, biome.underBlock, 0, -1, 2.5, 5, 5, { isSolid: false });
    this.pushPlatform(blocks, 0, biome.accentBlock, 0, -2, 1.5, 3, 3, { isSolid: false });

    // Embedded 1x1x1 checkpoint emerald beacon block flush in the center-rear (zero stretched slab!)
    blocks.push(
      this.makeBlock({
        stageIndex: 0,
        kind: 'checkpoint',
        x: 0,
        y: -0.5,
        z: 1,
        w: 1,
        h: 1,
        d: 1,
        isSolid: false,
        isCheckpoint: true,
        checkpointActivated: true,
      })
    );

    // Authentic 1x1x1 block oak tree & lantern lamp posts seated cleanly on island block centers (y = 0.5)
    decors.push(
      { kind: 'tree', x: -2, y: 0.5, z: 2, biome, stageIndex: 0 },
      { kind: 'lantern', x: -3, y: 0.5, z: -3, biome, stageIndex: 0 },
      { kind: 'lantern', x: 3, y: 0.5, z: -3, biome, stageIndex: 0 }
    );

    // Flanking distant integer-block floating sky islands
    decors.push(
      { kind: 'floatingIsland', x: -16, y: -1, z: -12, biome, stageIndex: 0 },
      { kind: 'floatingIsland', x: 17, y: 3, z: -18, biome, stageIndex: 0 },
      { kind: 'floatingIsland', x: -21, y: 5, z: -34, biome, stageIndex: 0 }
    );

    this.cursorX = 0;
    this.cursorTopY = 0;
    this.cursorFrontZ = backZ - startD; // -3.5
    this.currentStage = 0;
    this.lastCheckpointStage = 0;

    const next = this.generateUntil(26);
    blocks.push(...next.blocks);
    stars.push(...next.stars);
    decors.push(...next.decors);

    return { blocks, stars, decors };
  }

  /** Extends the infinite course up to targetStage (inclusive) */
  generateUntil(targetStage: number): GeneratedChunk {
    const blocks: BlockInstanceData[] = [];
    const stars: StarInstanceData[] = [];
    const decors: DecorSpec[] = [];

    while (this.currentStage < targetStage) {
      this.currentStage += 1;
      const stage = this.currentStage;
      const biome = getBiomeForStage(stage);
      const isHard = this.difficulty === 'hard';
      const progress = Math.min(1, stage / 60);

      // Ambient distant floating voxel island every ~8 stages
      if (stage % 8 === 0) {
        const side = this.rng.chance(0.5) ? -1 : 1;
        decors.push({
          kind: 'floatingIsland',
          x: Math.round(this.cursorX + side * this.rng.range(15, 26)),
          y: Math.round(this.cursorTopY + this.rng.range(-3, 5)),
          z: Math.round(this.cursorFrontZ - this.rng.range(8, 20)),
          biome,
          stageIndex: stage,
        });
      }

      // Guaranteed checkpoint sanctuary island every 10 stages
      if (stage - this.lastCheckpointStage >= STAGES_PER_CHECKPOINT) {
        this.spawnCheckpointIsland(stage, biome, blocks, decors);
        this.lastCheckpointStage = stage;
        this.chainRemaining = 0;
        continue;
      }

      if (this.chainRemaining <= 0) {
        this.pickNextPattern(stage, biome);
      }

      // Slime bounce vault
      if (stage >= 4 && this.activePattern === 'classic' && this.rng.chance(isHard ? 0.14 : 0.12)) {
        this.spawnSlimeVault(stage, biome, blocks, stars);
        this.chainRemaining = 0;
        continue;
      }

      switch (this.activePattern) {
        case 'stairs':
          this.spawnStairStep(stage, biome, progress, blocks, stars);
          break;
        case 'crumble':
          this.spawnCrumbleStep(stage, progress, blocks, stars);
          break;
        case 'ice':
          this.spawnIceStep(stage, progress, blocks, stars);
          break;
        case 'moving':
          this.spawnMovingStep(stage, progress, blocks, stars);
          break;
        case 'magma':
          this.spawnMagmaBridgeStep(stage, biome, progress, blocks, stars);
          break;
        case 'split':
          this.spawnSplitStep(stage, biome, progress, blocks, stars);
          break;
        case 'classic':
        default:
          this.spawnClassicStep(stage, biome, progress, blocks, stars);
          break;
      }

      this.chainRemaining -= 1;
    }

    return { blocks, stars, decors };
  }

  private pickNextPattern(stage: number, biome: BiomeConfig): void {
    if (stage <= 3) {
      this.activePattern = 'classic';
      this.chainRemaining = 3;
      return;
    }

    const r = this.rng.next();
    if (biome.id === 'glacier' && r < 0.34) {
      this.activePattern = 'ice';
      this.chainRemaining = this.rng.int(2, 4);
    } else if (biome.id === 'nether' && r < 0.34) {
      this.activePattern = 'magma';
      this.chainRemaining = this.rng.int(1, 2);
    } else if (r < 0.32) {
      this.activePattern = 'classic';
      this.chainRemaining = this.rng.int(2, 4);
    } else if (r < 0.48) {
      this.activePattern = 'stairs';
      this.stairDir = this.rng.chance(0.68) ? 1 : -1;
      this.chainRemaining = this.rng.int(3, 4);
    } else if (r < 0.62) {
      this.activePattern = 'moving';
      this.chainRemaining = this.rng.int(1, 2);
    } else if (r < 0.76) {
      this.activePattern = 'crumble';
      this.chainRemaining = this.rng.int(2, 3);
    } else if (r < 0.88) {
      this.activePattern = 'ice';
      this.chainRemaining = this.rng.int(2, 3);
    } else if (r < 0.95) {
      this.activePattern = 'magma';
      this.chainRemaining = 1;
    } else {
      this.activePattern = 'split';
      this.chainRemaining = 2;
    }
  }

  private computeGap(progress: number, isHard: boolean, dy: number): number {
    // True integer block gaps (2, 3, 4 blocks — guaranteed reachable with MC sprint jump!)
    const maxGap = isHard ? (progress > 0.4 ? 4 : 3) : progress > 0.55 ? 4 : 3;
    let gap = this.rng.int(2, maxGap);
    if (dy > 0) gap = Math.min(gap, isHard ? 3 : 2);
    if (dy < 0) gap = Math.min(isHard ? 4 : 4, gap + 1);
    return gap;
  }

  private clampLateral(nextX: number): number {
    return Math.round(Math.max(-14, Math.min(14, nextX)));
  }

  private spawnClassicStep(
    stage: number,
    biome: BiomeConfig,
    progress: number,
    blocks: BlockInstanceData[],
    stars: StarInstanceData[]
  ): void {
    const isHard = this.difficulty === 'hard';
    // Pure integer block sizes (1x1, 2x2, 3x2, 3x3)
    const w = stage <= 2 ? 3 : this.rng.int(isHard ? 1 : 2, isHard ? 2 : 3);
    const d = stage <= 2 ? 3 : this.rng.int(isHard ? 1 : 2, isHard ? 2 : 3);

    const dy = stage <= 3 ? (this.rng.chance(0.4) ? 1 : 0) : this.rng.int(-1, 1);
    const gap = this.computeGap(progress, isHard, dy);
    const dx = this.rng.int(stage <= 3 ? -1 : isHard ? -3 : -2, stage <= 3 ? 1 : isHard ? 3 : 2);

    const x = this.clampLateral(this.cursorX + dx);
    const topY = Math.max(-4, Math.min(18, this.cursorTopY + dy));
    const backZ = this.cursorFrontZ - gap;
    const cz = backZ - d / 2;

    const kind: BlockKind = this.rng.pick([
      biome.primaryBlock,
      biome.secondaryBlock,
      biome.accentBlock,
    ]);

    this.pushPlatform(blocks, stage, kind, x, topY, backZ, w, d);

    // Optional integer underside block on 3x3 platforms
    if (w >= 3 && d >= 3 && this.rng.chance(0.5)) {
      this.pushPlatform(blocks, stage, biome.underBlock, x, topY - 1, backZ - 1, 1, 1, {
        isSolid: false,
      });
    }

    if (this.rng.chance(0.28)) {
      stars.push(this.makeStar(stage, x, topY + 1.25, cz));
    }

    this.cursorX = x;
    this.cursorTopY = topY;
    this.cursorFrontZ = backZ - d;
  }

  private spawnStairStep(
    stage: number,
    biome: BiomeConfig,
    progress: number,
    blocks: BlockInstanceData[],
    stars: StarInstanceData[]
  ): void {
    const isHard = this.difficulty === 'hard';
    const w = isHard ? 2 : 2;
    const d = isHard ? 2 : 2;
    const dy = this.stairDir;
    const gap = Math.min(3, this.computeGap(progress, isHard, dy));
    const dx = this.rng.int(-1, 1);

    const x = this.clampLateral(this.cursorX + dx);
    const topY = Math.max(-4, Math.min(20, this.cursorTopY + dy));
    const backZ = this.cursorFrontZ - gap;
    const cz = backZ - d / 2;

    const kind = this.stairDir > 0 ? biome.accentBlock : biome.secondaryBlock;
    this.pushPlatform(blocks, stage, kind, x, topY, backZ, w, d);

    if (this.chainRemaining === 1) {
      stars.push(this.makeStar(stage, x, topY + 1.3, cz));
    }

    this.cursorX = x;
    this.cursorTopY = topY;
    this.cursorFrontZ = backZ - d;
  }

  private spawnCrumbleStep(
    stage: number,
    progress: number,
    blocks: BlockInstanceData[],
    stars: StarInstanceData[]
  ): void {
    const isHard = this.difficulty === 'hard';
    const w = isHard ? 2 : 3;
    const d = isHard ? 2 : 3;
    const dy = this.rng.chance(0.35) ? 0 : this.rng.int(-1, 0);
    const gap = this.computeGap(progress, isHard, dy);
    const dx = this.rng.int(-1, 1);

    const x = this.clampLateral(this.cursorX + dx);
    const topY = Math.max(-4, Math.min(18, this.cursorTopY + dy));
    const backZ = this.cursorFrontZ - gap;
    const cz = backZ - d / 2;

    this.pushPlatform(blocks, stage, 'crumble', x, topY, backZ, w, d, { isCrumble: true });

    if (this.rng.chance(0.4)) {
      stars.push(this.makeStar(stage, x, topY + 1.25, cz));
    }

    this.cursorX = x;
    this.cursorTopY = topY;
    this.cursorFrontZ = backZ - d;
  }

  private spawnIceStep(
    stage: number,
    progress: number,
    blocks: BlockInstanceData[],
    stars: StarInstanceData[]
  ): void {
    const isHard = this.difficulty === 'hard';
    const w = isHard ? 2 : 3;
    const d = this.rng.int(4, 5);
    const dy = this.rng.chance(0.5) ? 0 : -1;
    const gap = this.computeGap(progress, isHard, dy);
    const dx = this.rng.int(-1, 1);

    const x = this.clampLateral(this.cursorX + dx);
    const topY = Math.max(-4, Math.min(18, this.cursorTopY + dy));
    const backZ = this.cursorFrontZ - gap;
    const cz = backZ - d / 2;

    this.pushPlatform(blocks, stage, 'ice', x, topY, backZ, w, d, { isSlippery: true });

    if (this.rng.chance(0.45)) {
      stars.push(this.makeStar(stage, x, topY + 1.2, cz));
    }

    this.cursorX = x;
    this.cursorTopY = topY;
    this.cursorFrontZ = backZ - d;
  }

  private spawnMovingStep(
    stage: number,
    progress: number,
    blocks: BlockInstanceData[],
    stars: StarInstanceData[]
  ): void {
    const isHard = this.difficulty === 'hard';
    const w = isHard ? 2 : 3;
    const d = isHard ? 2 : 3;
    const dy = this.rng.chance(0.5) ? 0 : 1;
    const gap = Math.min(3, this.computeGap(progress, isHard, dy));
    const moveAxis: 'x' | 'y' = this.rng.chance(0.75) ? 'x' : 'y';

    const x = this.clampLateral(this.cursorX + this.rng.int(-1, 1));
    const topY = Math.max(-4, Math.min(18, this.cursorTopY + dy));
    const backZ = this.cursorFrontZ - gap;
    const cz = backZ - d / 2;

    this.pushPlatform(blocks, stage, 'moving', x, topY, backZ, w, d, {
      moveAxis,
      moveAmp: moveAxis === 'x' ? this.rng.int(2, 3) : 1,
      moveSpeed: this.rng.range(isHard ? 1.4 : 1.0, isHard ? 2.0 : 1.5),
      movePhase: this.rng.range(0, Math.PI * 2),
    });

    if (this.rng.chance(0.5)) {
      stars.push(this.makeStar(stage, x, topY + 1.4, cz));
    }

    this.cursorX = x;
    this.cursorTopY = topY;
    this.cursorFrontZ = backZ - d;
  }

  private spawnMagmaBridgeStep(
    stage: number,
    biome: BiomeConfig,
    progress: number,
    blocks: BlockInstanceData[],
    stars: StarInstanceData[]
  ): void {
    const isHard = this.difficulty === 'hard';
    const w = 3;
    const gap = Math.min(3, this.computeGap(progress, isHard, 0));
    const x = this.clampLateral(this.cursorX + this.rng.int(-1, 1));
    const topY = Math.max(-4, Math.min(18, this.cursorTopY));
    let z = this.cursorFrontZ - gap;
    const safeKind: BlockKind = biome.id === 'nether' ? 'basalt' : 'stone';

    // True integer-block bridge with flush embedded 1x1x1 magma rows (no stretched thin slabs!)
    const segments: ('safe' | 'magma')[] = isHard
      ? ['safe', 'magma', 'safe', 'magma', 'safe']
      : ['safe', 'magma', 'safe'];

    for (const seg of segments) {
      const segD = seg === 'safe' ? 2 : 1;
      if (seg === 'safe') {
        this.pushPlatform(blocks, stage, safeKind, x, topY, z, w, segD);
      } else {
        this.pushPlatform(blocks, stage, 'magma', x, topY, z, w, segD, {
          isSolid: true,
          isHazard: true,
        });
        stars.push(this.makeStar(stage, x, topY + 1.65, z - 0.5));
      }
      z -= segD;
    }

    this.cursorX = x;
    this.cursorTopY = topY;
    this.cursorFrontZ = z;
  }

  private spawnSplitStep(
    stage: number,
    biome: BiomeConfig,
    progress: number,
    blocks: BlockInstanceData[],
    stars: StarInstanceData[]
  ): void {
    const isHard = this.difficulty === 'hard';
    const gap = Math.min(3, this.computeGap(progress, isHard, 0));
    const d = 3;
    const backZ = this.cursorFrontZ - gap;
    const cz = backZ - d / 2;
    const topY = this.cursorTopY;

    // Left safe wider route (2x1x3)
    this.pushPlatform(
      blocks,
      stage,
      biome.primaryBlock,
      this.clampLateral(this.cursorX - 2),
      topY,
      backZ,
      2,
      d
    );

    // Right risky single-block-wide emerald route (1x1x3) loaded with star gem
    const riskX = this.clampLateral(this.cursorX + 2);
    this.pushPlatform(blocks, stage, 'emerald', riskX, topY, backZ, 1, d);
    stars.push(this.makeStar(stage, riskX, topY + 1.25, cz));

    this.cursorTopY = topY;
    this.cursorFrontZ = backZ - d;
  }

  private spawnSlimeVault(
    stage: number,
    biome: BiomeConfig,
    blocks: BlockInstanceData[],
    stars: StarInstanceData[]
  ): void {
    const gap = 2;
    const slimeX = this.clampLateral(this.cursorX + this.rng.int(-1, 1));
    const slimeY = this.cursorTopY;
    const slimeBackZ = this.cursorFrontZ - gap;
    const slimeD = 2;

    this.pushPlatform(blocks, stage, 'slime', slimeX, slimeY, slimeBackZ, 2, slimeD, {
      isBounce: true,
    });

    // High elevated 4x1x4 landing pad (+3 blocks up across a 4-block gap)
    const landGap = 4;
    const landBackZ = slimeBackZ - slimeD - landGap;
    const landD = 4;
    const landY = Math.min(20, slimeY + 3);

    this.pushPlatform(blocks, stage, biome.primaryBlock, slimeX, landY, landBackZ, 4, landD);
    this.pushPlatform(blocks, stage, biome.underBlock, slimeX, landY - 1, landBackZ - 1, 2, 2, {
      isSolid: false,
    });

    stars.push(
      this.makeStar(stage, slimeX, slimeY + 4.2, slimeBackZ - slimeD - 2),
      this.makeStar(stage, slimeX, landY + 1.3, landBackZ - 2)
    );

    this.cursorX = slimeX;
    this.cursorTopY = landY;
    this.cursorFrontZ = landBackZ - landD;
  }

  private spawnCheckpointIsland(
    stage: number,
    biome: BiomeConfig,
    blocks: BlockInstanceData[],
    decors: DecorSpec[]
  ): void {
    const w = 5;
    const d = 5;
    const gap = 3;
    const x = Math.round(this.cursorX * 0.6);
    const topY = Math.round(Math.max(-2, Math.min(12, this.cursorTopY * 0.7)));
    const backZ = this.cursorFrontZ - gap;
    const cz = backZ - d / 2;

    this.pushPlatform(blocks, stage, biome.primaryBlock, x, topY, backZ, w, d);
    this.pushPlatform(blocks, stage, biome.underBlock, x, topY - 1, backZ - 1, 3, 3, {
      isSolid: false,
    });
    this.pushPlatform(blocks, stage, biome.accentBlock, x, topY - 2, backZ - 2, 1, 1, {
      isSolid: false,
    });

    // Embedded 1x1x1 checkpoint emerald beacon block right in the center
    blocks.push(
      this.makeBlock({
        stageIndex: stage,
        kind: 'checkpoint',
        x,
        y: topY - 0.5,
        z: cz,
        w: 1,
        h: 1,
        d: 1,
        isSolid: false,
        isCheckpoint: true,
        checkpointActivated: false,
      })
    );

    // Real 1x1x1 voxel sanctuary props on corners
    if (biome.id === 'meadow' || biome.id === 'glacier') {
      decors.push({ kind: 'tree', x: x - 2, y: topY + 0.5, z: cz + 2, biome, stageIndex: stage });
    } else if (biome.id === 'desert') {
      decors.push({ kind: 'cactus', x: x - 2, y: topY + 0.5, z: cz + 2, biome, stageIndex: stage });
    } else {
      decors.push({ kind: 'pillar', x: x - 2, y: topY + 0.5, z: cz + 2, biome, stageIndex: stage });
    }

    decors.push(
      { kind: 'lantern', x: x + 2, y: topY + 0.5, z: cz - 2, biome, stageIndex: stage },
      { kind: 'lantern', x: x - 2, y: topY + 0.5, z: cz - 2, biome, stageIndex: stage }
    );

    this.cursorX = x;
    this.cursorTopY = topY;
    this.cursorFrontZ = backZ - d;
  }

  private makeBlock(
    partial: Partial<BlockInstanceData> & {
      stageIndex: number;
      kind: BlockKind;
      x: number;
      y: number;
      z: number;
      w: number;
      h: number;
      d: number;
    }
  ): BlockInstanceData {
    return {
      id: this.nextBlockId++,
      isSolid: partial.isSolid ?? true,
      isHazard: partial.isHazard ?? false,
      isBounce: partial.isBounce ?? false,
      isSlippery: partial.isSlippery ?? false,
      isCrumble: partial.isCrumble ?? false,
      isCheckpoint: partial.isCheckpoint ?? false,
      checkpointActivated: partial.checkpointActivated ?? false,
      baseX: partial.x,
      baseY: partial.y,
      baseZ: partial.z,
      vx: 0,
      vy: 0,
      vz: 0,
      crumbleState: 'idle',
      crumbleTimer: 0,
      ...partial,
    };
  }

  private makeStar(stageIndex: number, x: number, y: number, z: number): StarInstanceData {
    return {
      id: this.nextStarId++,
      stageIndex,
      x,
      y,
      z,
      collected: false,
      baseY: y,
      phase: this.rng.range(0, Math.PI * 2),
    };
  }
}
