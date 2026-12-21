import * as THREE from 'three';
import { createEmotecraftRagdollRig } from './rig';
import { paintRoleSkin } from './skins';
import type { BedfightsVariant, BlockInstanceData, BlockKind, StarInstanceData } from './types';

export type TeamId = 'blue' | 'red' | 'green';

export interface BedfightsTeamConfig {
  team: TeamId;
  bedPos: { x: number; y: number; z: number };
  spawnPos: { x: number; y: number; z: number };
  botCount: number; // number of CPU bots (excludes human player on blue)
}

export interface MinigameValve {
  id: number;
  x: number;
  y: number;
  z: number;
}

export interface MinigameExitBarrier {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  blockId: number;
}

export interface MinigameWorld {
  blocks: BlockInstanceData[];
  stars: StarInstanceData[];
  spawnPos: { x: number; y: number; z: number };
  finishPos: { x: number; y: number; z: number; radius: number };
  waterY?: number;
  safeZone?: { minX: number; maxX: number; minZ: number; maxZ: number };
  barSegments?: { x: number; y: number; z: number; w: number; d: number }[];
  patrolRoutes?: { x: number; z: number }[][];
  occluderBoxes?: { x: number; y: number; z: number; w: number; h: number; d: number }[];
  valves?: MinigameValve[];
  keycardPos?: { x: number; y: number; z: number };
  exitBarrier?: MinigameExitBarrier;
  blueBedPos?: { x: number; y: number; z: number };
  redBedPos?: { x: number; y: number; z: number };
  redSpawnPos?: { x: number; y: number; z: number };
  bedfightsTeams?: BedfightsTeamConfig[];
  voidY?: number;
}

function makeBlock(
  id: number,
  kind: BlockKind,
  cx: number,
  topY: number,
  cz: number,
  w: number,
  d: number,
  h = 1,
  extra?: Partial<BlockInstanceData>
): BlockInstanceData {
  return {
    id,
    stageIndex: extra?.stageIndex ?? 0,
    kind,
    x: cx,
    y: topY - h * 0.5,
    z: cz,
    w,
    h,
    d,
    isSolid: extra?.isSolid ?? true,
    isHazard: extra?.isHazard ?? false,
    isBounce: extra?.isBounce ?? false,
    isSlippery: extra?.isSlippery ?? false,
    isCrumble: extra?.isCrumble ?? false,
    isCheckpoint: extra?.isCheckpoint ?? false,
    checkpointActivated: extra?.checkpointActivated ?? false,
    moveAxis: extra?.moveAxis,
    moveAmp: extra?.moveAmp,
    moveSpeed: extra?.moveSpeed,
    movePhase: extra?.movePhase,
    baseX: cx,
    baseY: topY - h * 0.5,
    baseZ: cz,
    vx: 0,
    vy: 0,
    vz: 0,
    crumbleState: 'idle',
    crumbleTimer: 0,
  };
}

// =========================================================================
// MINIGAME 1: DON'T SPLASH (Poolrooms Hall + Find 3 Valves + Lightspeed Shark)
// =========================================================================
export function generateDontSplash(): MinigameWorld {
  const blocks: BlockInstanceData[] = [];
  const stars: StarInstanceData[] = [];
  let id = 200000;
  const waterY = -2.2;

  // Poolrooms pale quartz-tiled indoor hall walls (x: -18..18, z: 10..-76)
  // Floor beneath shallow turquoise pool so it reads like a real tiled indoor pool
  blocks.push(makeBlock(id++, 'quartz', 0, waterY - 1.2, -33, 38, 88, 1, { isSolid: true }));

  // Perimeter tiled walls (tall bright Poolrooms chamber)
  blocks.push(makeBlock(id++, 'quartz', -18.5, 13.5, -33, 1, 88, 17));
  blocks.push(makeBlock(id++, 'quartz', 18.5, 13.5, -33, 1, 88, 17));
  blocks.push(makeBlock(id++, 'quartz', 0, 13.5, 10.5, 38, 1, 17));
  // North Exit Wall with central doorway opening (x: -3..3)
  blocks.push(makeBlock(id++, 'quartz', -11, 13.5, -76.5, 16, 1, 17));
  blocks.push(makeBlock(id++, 'quartz', 11, 13.5, -76.5, 16, 1, 17));
  blocks.push(makeBlock(id++, 'quartz', 0, 13.5, -76.5, 6, 1, 8.5)); // lintel above doorway

  // Ceiling frame beams & glowing skylight strips (authentic Poolrooms glow!)
  for (let cz = 4; cz >= -70; cz -= 14) {
    blocks.push(makeBlock(id++, 'quartz', 0, 13.8, cz, 38, 2.4, 0.9, { isSolid: false }));
    blocks.push(makeBlock(id++, 'lantern', -8, 13.4, cz - 7, 5, 1.5, 0.4, { isSolid: false }));
    blocks.push(makeBlock(id++, 'lantern', 8, 13.4, cz - 7, 5, 1.5, 0.4, { isSolid: false }));
  }

  // Tall square tiled Poolrooms support columns rising out of the water
  const pillarCoords: [number, number][] = [
    [-11, -12], [11, -12],
    [-11, -30], [11, -30],
    [-11, -48], [11, -48],
    [-11, -64], [11, -64],
  ];
  for (const [px, pz] of pillarCoords) {
    blocks.push(makeBlock(id++, 'quartz', px, 13.2, pz, 2.4, 2.4, 16.5));
  }

  // Starting tiled pool deck
  blocks.push(makeBlock(id++, 'quartz', 0, 0, 4.5, 10, 8, 3.2));
  blocks.push(makeBlock(id++, 'lantern', -4.2, 1.2, 1.5, 1, 1, 1.2));
  blocks.push(makeBlock(id++, 'lantern', 4.2, 1.2, 1.5, 1, 1, 1.2));

  // Main Poolrooms tiled stepping ledges, platforms, and moving rafts
  const mainPath: [BlockKind, number, number, number, number, number, Partial<BlockInstanceData>?][] = [
    ['quartz', 0, 0, -4, 3.2, 2.8],
    ['quartz', -3.2, 0.2, -9, 2.8, 2.4],
    ['quartz', 0, 0.3, -14, 3.2, 2.6],
    ['moving', 0, 0.2, -19.5, 3.0, 2.2, { moveAxis: 'x', moveAmp: 3.5, moveSpeed: 1.45, movePhase: 0 }],
    ['quartz', 0, 0.3, -25.5, 4.0, 3.0],
    ['quartz', 0, 0.2, -31.5, 3.2, 2.6],
    ['slime', 0, 0.0, -36.5, 2.4, 2.4, { isBounce: true }],
    ['quartz', 0, 2.2, -42.5, 4.5, 3.2],
    ['quartz', 0, 1.2, -48.5, 3.4, 2.8],
    ['moving', 0, 0.6, -54.0, 3.2, 2.2, { moveAxis: 'x', moveAmp: 3.8, moveSpeed: 1.7, movePhase: 1.4 }],
    ['quartz', 0, 0.4, -60.0, 4.0, 3.0],
    ['quartz', 0, 0.4, -66.0, 3.2, 2.6],
    ['quartz', 0, 0.4, -71.5, 5.2, 3.8],
  ];
  let stage = 1;
  for (const [kind, x, topY, z, w, d, extra] of mainPath) {
    const h = kind === 'moving' || kind === 'slime' ? 0.9 : 3.4;
    blocks.push(makeBlock(id++, kind, x, topY, z, w, d, h, { ...extra, stageIndex: stage++ }));
  }

  // Side tiled alcoves leading to the 3 VALVES needed to open the Poolrooms Exit Door!
  // Valve 1 — West Alcove
  blocks.push(makeBlock(id++, 'quartz', -6.5, 0.3, -14, 3.0, 2.2, 3.4));
  blocks.push(makeBlock(id++, 'quartz', -13.5, 0.3, -14, 5.5, 5.0, 3.4));
  // Valve 2 — East Mid Alcove
  blocks.push(makeBlock(id++, 'quartz', 6.2, 0.3, -25.5, 3.0, 2.2, 3.4));
  blocks.push(makeBlock(id++, 'quartz', 13.5, 0.3, -25.5, 5.5, 5.0, 3.4));
  // Valve 3 — West Deep Alcove
  blocks.push(makeBlock(id++, 'quartz', -6.5, 0.4, -60.0, 3.0, 2.2, 3.4));
  blocks.push(makeBlock(id++, 'quartz', -13.5, 0.4, -60.0, 5.5, 5.0, 3.4));

  const valves: MinigameValve[] = [
    { id: 1, x: -14.2, y: 0.3, z: -14 },
    { id: 2, x: 14.2, y: 0.3, z: -25.5 },
    { id: 3, x: -14.2, y: 0.4, z: -60.0 },
  ];

  // Glowing exit room just outside the north doorway
  blocks.push(makeBlock(id++, 'emerald', 0, 0.4, -81.0, 8, 8, 3.4, { stageIndex: stage }));
  blocks.push(makeBlock(id++, 'lantern', -3.2, 4.5, -76.2, 1, 1, 1));
  blocks.push(makeBlock(id++, 'lantern', 3.2, 4.5, -76.2, 1, 1, 1));

  // Solid sealed door barrier that blocks the exit until all 3 valves are turned!
  const exitBarrierId = id++;
  blocks.push(makeBlock(exitBarrierId, 'magma', 0, 5.0, -76.5, 5.8, 0.9, 4.8, { isSolid: true }));

  return {
    blocks,
    stars,
    spawnPos: { x: 0, y: 0.15, z: 5.5 },
    finishPos: { x: 0, y: 0.9, z: -80.5, radius: 4.2 },
    waterY,
    valves,
    exitBarrier: {
      x: 0,
      y: 2.6,
      z: -76.5,
      w: 5.8,
      h: 4.8,
      d: 0.9,
      blockId: exitBarrierId,
    },
  };
}

export interface ValveMesh {
  group: THREE.Group;
  turned: boolean;
  setTurned(next: boolean): void;
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

export function createValveMesh(): ValveMesh {
  const group = new THREE.Group();
  const pipeMat = new THREE.MeshLambertMaterial({ color: 0x64748b, side: THREE.FrontSide });
  const wheelMat = new THREE.MeshLambertMaterial({ color: 0xef4444, side: THREE.FrontSide });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xfca5a5 });
  const geos: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };

  // Vertical standpipe
  const base = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 0.25, 0.95)), pipeMat);
  base.position.y = 0.125;
  const stem = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 1.45, 0.32)), pipeMat);
  stem.position.y = 0.85;
  group.add(base, stem);

  // Spinning wheel handle pivot
  const wheelPivot = new THREE.Group();
  wheelPivot.position.y = 1.65;
  const rim1 = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 0.14, 0.14)), wheelMat);
  const rim2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.14, 1.15)), wheelMat);
  const hub = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.22, 0.36)), pipeMat);
  const orb = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.24, 0)), beaconMat);
  orb.position.y = 0.65;
  wheelPivot.add(rim1, rim2, hub);
  group.add(wheelPivot, orb);

  // Subtle corner bars forming a square valve wheel rim
  const barA = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 0.12, 0.12)), wheelMat);
  barA.position.z = 0.52;
  const barB = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 0.12, 0.12)), wheelMat);
  barB.position.z = -0.52;
  const barC = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, 0.12, 1.15)), wheelMat);
  barC.position.x = 0.52;
  const barD = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, 0.12, 1.15)), wheelMat);
  barD.position.x = -0.52;
  wheelPivot.add(barA, barB, barC, barD);

  let turned = false;
  let spinTarget = 0;

  return {
    group,
    get turned() {
      return turned;
    },
    setTurned(next: boolean) {
      turned = next;
      wheelMat.color.setHex(next ? 0x10b981 : 0xef4444);
      beaconMat.color.setHex(next ? 0x6ee7b7 : 0xfca5a5);
      spinTarget = next ? Math.PI * 3 : 0;
    },
    update(dt: number, elapsed: number) {
      wheelPivot.rotation.y += (spinTarget - wheelPivot.rotation.y) * Math.min(1, dt * 8);
      orb.position.y = 2.25 + Math.sin(elapsed * 3.5) * 0.12;
      orb.rotation.y = elapsed * (turned ? 1.0 : 2.8);
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      pipeMat.dispose();
      wheelMat.dispose();
      beaconMat.dispose();
    },
  };
}

export interface MinigameContender {
  id: string;
  pos: THREE.Vector3;
  inWater?: boolean;
  inSafe?: boolean;
}

export interface LightspeedShark {
  group: THREE.Group;
  update(
    dt: number,
    elapsed: number,
    contenders: MinigameContender[]
  ): { caughtIds: string[]; lockedTargetId: string | null };
  reset(): void;
  dispose(): void;
}

export function createLightspeedShark(waterY: number): LightspeedShark {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color: 0x64748b, side: THREE.FrontSide });
  const bellyMat = new THREE.MeshLambertMaterial({ color: 0xf1f5f9, side: THREE.FrontSide });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const finMat = new THREE.MeshLambertMaterial({ color: 0x475569, side: THREE.FrontSide });
  const geos: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };

  const torso = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 1.1, 3.6)), bodyMat);
  group.add(torso);
  const belly = new THREE.Mesh(track(new THREE.BoxGeometry(1.3, 0.35, 3.2)), bellyMat);
  belly.position.set(0, -0.45, 0);
  group.add(belly);
  const snout = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 0.75, 1.4)), bodyMat);
  snout.position.set(0, 0.08, 2.3);
  group.add(snout);
  const jaw = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 0.3, 1.1)), bellyMat);
  jaw.position.set(0, -0.35, 2.15);
  group.add(jaw);
  const dorsal = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 1.5, 1.15)), finMat);
  dorsal.position.set(0, 1.15, -0.2);
  dorsal.rotation.x = -0.28;
  group.add(dorsal);

  for (const sx of [-1, 1]) {
    const fin = new THREE.Mesh(track(new THREE.BoxGeometry(1.3, 0.22, 0.85)), finMat);
    fin.position.set(sx * 1.1, -0.2, 0.5);
    fin.rotation.z = sx * -0.22;
    group.add(fin);
    const eye = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.2, 0.2)), eyeMat);
    eye.position.set(sx * 0.56, 0.22, 2.2);
    group.add(eye);
  }

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0, -1.8);
  const tailStem = new THREE.Mesh(track(new THREE.BoxGeometry(0.7, 0.7, 1.2)), bodyMat);
  tailStem.position.z = -0.6;
  const tailFin = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 1.7, 0.95)), finMat);
  tailFin.position.set(0, 0.25, -1.35);
  tailPivot.add(tailStem, tailFin);
  group.add(tailPivot);

  const state = { x: 8, z: -20 };
  group.position.set(state.x, waterY + 0.15, state.z);

  return {
    group,
    reset() {
      state.x = 8;
      state.z = -24;
      jaw.rotation.x = 0;
      group.position.set(state.x, waterY + 0.15, state.z);
    },
    update(dt, elapsed, contenders) {
      let target: MinigameContender | null = null;
      let bestWaterDist = Infinity;
      let leadZ = -20;
      for (let i = 0; i < contenders.length; i++) {
        const c = contenders[i];
        if (i === 0) leadZ = c.pos.z;
        if (!c.inWater) continue;
        const d = Math.hypot(c.pos.x - state.x, c.pos.z - state.z);
        if (d < bestWaterDist) {
          bestWaterDist = d;
          target = c;
        }
      }

      const caughtIds: string[] = [];
      if (target) {
        const dx = target.pos.x - state.x;
        const dz = target.pos.z - state.z;
        const dist = Math.hypot(dx, dz);
        const speed = 95;
        group.rotation.y = Math.atan2(dx, dz);
        tailPivot.rotation.y = Math.sin(elapsed * 48) * 0.55;
        jaw.rotation.x = 0.55;
        const step = Math.min(dist, speed * dt);
        if (dist > 0.01) {
          state.x += (dx / dist) * step;
          state.z += (dz / dist) * step;
        }
        group.position.set(state.x, waterY + 0.38, state.z);
        for (let i = 0; i < contenders.length; i++) {
          const c = contenders[i];
          if (c.inWater && Math.hypot(c.pos.x - state.x, c.pos.z - state.z) < 1.65) {
            caughtIds.push(c.id);
          }
        }
        return { caughtIds, lockedTargetId: target.id };
      } else {
        jaw.rotation.x = 0.08 + Math.sin(elapsed * 3) * 0.05;
        tailPivot.rotation.y = Math.sin(elapsed * 8) * 0.32;
        const centerZ = Math.max(-68, Math.min(-6, leadZ - 8));
        const tx = Math.cos(elapsed * 1.1) * 12;
        const tz = centerZ + Math.sin(elapsed * 1.1) * 12;
        const dx = tx - state.x;
        const dz = tz - state.z;
        if (Math.hypot(dx, dz) > 0.1) {
          const desiredYaw = Math.atan2(dx, dz);
          let diff = desiredYaw - group.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          group.rotation.y += diff * Math.min(1, dt * 6);
        }
        state.x += dx * Math.min(1, dt * 2.2);
        state.z += dz * Math.min(1, dt * 2.2);
        group.position.set(state.x, waterY + 0.12 + Math.sin(elapsed * 3.5) * 0.08, state.z);
        return { caughtIds, lockedTargetId: null };
      }
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      bodyMat.dispose();
      bellyMat.dispose();
      eyeMat.dispose();
      finMat.dispose();
    },
  };
}

// =========================================================================
// MINIGAME 2: DON'T SLIP (Thin Iron Bars, NORMAL TRACTION, Water-Only IK Monster!)
// =========================================================================
export function generateDontSlip(): MinigameWorld {
  const blocks: BlockInstanceData[] = [];
  const stars: StarInstanceData[] = [];
  const barSegments: { x: number; y: number; z: number; w: number; d: number }[] = [];
  let id = 300000;
  let sid = 300000;
  const waterY = -4.2;

  // Normal non-slippery iron bars (isSlippery: false!)
  const addBar = (cx: number, cz: number, w: number, d: number, stage: number) => {
    blocks.push(
      makeBlock(id++, 'basalt', cx, 0, cz, w, d, 0.36, {
        isSlippery: false,
        stageIndex: stage,
      })
    );
    barSegments.push({ x: cx, y: 0, z: cz, w, d });
  };

  blocks.push(makeBlock(id++, 'stone', 0, 0, 3, 5, 5, 1, { isSlippery: false }));
  barSegments.push({ x: 0, y: 0, z: 3, w: 5, d: 5 });

  const bw = 0.42;
  addBar(0, -4.5, bw, 10, 1);
  addBar(3.0, -9.5, 6.4, bw, 2);
  addBar(6.0, -15.5, bw, 12.4, 3);
  addBar(2.5, -21.5, 7.4, bw, 4);
  addBar(-1.0, -27.5, bw, 12.4, 5);

  blocks.push(makeBlock(id++, 'obsidian', -1.0, 0, -34.5, 2.8, 2.8, 0.7, { stageIndex: 6, isSlippery: false }));
  barSegments.push({ x: -1.0, y: 0, z: -34.5, w: 2.8, d: 2.8 });

  addBar(-4.0, -34.5, 5.2, bw, 7);
  addBar(-6.5, -41.5, bw, 14.4, 8);
  addBar(-1.5, -48.5, 10.4, bw, 9);
  addBar(3.5, -54.5, bw, 12.4, 10);
  addBar(1.75, -60.5, 3.9, bw, 11);
  addBar(0, -65.5, bw, 10.4, 12);

  const starPts: [number, number][] = [
    [6.0, -15.5],
    [-1.0, -34.5],
    [-6.5, -41.5],
    [3.5, -54.5],
    [0, -65.5],
  ];
  starPts.forEach(([sx, sz], i) => {
    stars.push({
      id: sid++,
      stageIndex: i * 2 + 1,
      x: sx,
      y: 1.25,
      z: sz,
      collected: false,
      baseY: 1.25,
      phase: i * 1.1,
    });
  });

  blocks.push(makeBlock(id++, 'emerald', 0, 0.1, -72.5, 6, 5, 1, { stageIndex: 13, isSlippery: false }));
  blocks.push(makeBlock(id++, 'lantern', -2.5, 1.1, -74.5, 1, 1, 1));
  blocks.push(makeBlock(id++, 'lantern', 2.5, 1.1, -74.5, 1, 1, 1));

  return {
    blocks,
    stars,
    spawnPos: { x: 0, y: 0.15, z: 3.0 },
    finishPos: { x: 0, y: 0.6, z: -72.5, radius: 3.2 },
    waterY,
    barSegments,
  };
}

interface IKLeg {
  side: number;
  hipLocal: THREE.Vector3;
  upperMesh: THREE.Mesh;
  lowerMesh: THREE.Mesh;
  footWorld: THREE.Vector3;
  stepStart: THREE.Vector3;
  stepTarget: THREE.Vector3;
  stepProgress: number;
}

export interface IKBarMonster {
  group: THREE.Group;
  update(
    dt: number,
    elapsed: number,
    contenders: MinigameContender[],
    barSegments: { x: number; y: number; z: number; w: number; d: number }[]
  ): { caughtIds: string[]; berserk: boolean; revealed: boolean; targetId: string | null };
  reset(): void;
  dispose(): void;
}

const _ikHipW = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikKnee = new THREE.Vector3();
const _ikUp = new THREE.Vector3(0, 1, 0);
const _ikRight = new THREE.Vector3();
const _ikMid = new THREE.Vector3();
const _ikQ = new THREE.Quaternion();

function snapToNearestBar(
  px: number,
  pz: number,
  bars: { x: number; y: number; z: number; w: number; d: number }[],
  out: THREE.Vector3
): void {
  let bestD = Infinity;
  let bx = px;
  let bz = pz;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const cx = Math.max(b.x - b.w * 0.5, Math.min(b.x + b.w * 0.5, px));
    const cz = Math.max(b.z - b.d * 0.5, Math.min(b.z + b.d * 0.5, pz));
    const d = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
    if (d < bestD) {
      bestD = d;
      bx = cx;
      bz = cz;
    }
  }
  out.set(bx, 0, bz);
}

/**
 * 6-legged Iron-Bar Monster solved with 2-Bone Analytic IK.
 * Hidden until the player ACTUALLY falls into the water — then spawns and chases relentlessly!
 */
export function createIKBarMonster(): IKBarMonster {
  const group = new THREE.Group();
  group.visible = false; // Hidden until player touches water!
  const bodyMat = new THREE.MeshLambertMaterial({ color: 0x1e1b24, side: THREE.FrontSide });
  const legMat = new THREE.MeshLambertMaterial({ color: 0x3b3545, side: THREE.FrontSide });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff0022 });
  const geos: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };

  const bodyGroup = new THREE.Group();
  const core = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 0.85, 1.35)), bodyMat);
  bodyGroup.add(core);
  const head = new THREE.Mesh(track(new THREE.BoxGeometry(0.85, 0.65, 0.7)), bodyMat);
  head.position.set(0, 0.15, 0.78);
  bodyGroup.add(head);
  for (const sx of [-0.24, 0.24]) {
    const eye = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.18, 0.12)), eyeMat);
    eye.position.set(sx, 0.22, 1.15);
    bodyGroup.add(eye);
  }
  group.add(bodyGroup);

  const L1 = 1.05;
  const L2 = 1.25;
  const upperGeo = track(new THREE.BoxGeometry(0.18, L1, 0.18));
  const lowerGeo = track(new THREE.BoxGeometry(0.14, L2, 0.14));

  const legs: IKLeg[] = [];
  const zOffsets = [0.48, 0.0, -0.48];
  for (const side of [-1, 1]) {
    for (const zOff of zOffsets) {
      const upperMesh = new THREE.Mesh(upperGeo, legMat);
      const lowerMesh = new THREE.Mesh(lowerGeo, legMat);
      group.add(upperMesh, lowerMesh);
      legs.push({
        side,
        hipLocal: new THREE.Vector3(side * 0.56, 0.05, zOff),
        upperMesh,
        lowerMesh,
        footWorld: new THREE.Vector3(side * 0.7, 0, -2.5 + zOff),
        stepStart: new THREE.Vector3(side * 0.7, 0, -2.5 + zOff),
        stepTarget: new THREE.Vector3(side * 0.7, 0, -2.5 + zOff),
        stepProgress: 1,
      });
    }
  }

  const pos = new THREE.Vector3(0, 1.25, 4.0);
  let yaw = Math.PI;
  let revealed = false;
  let initialized = false;
  const _snap = new THREE.Vector3();

  const alignBone = (mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
    _ikMid.addVectors(a, b).multiplyScalar(0.5);
    mesh.position.copy(_ikMid);
    _ikDir.subVectors(b, a);
    const len = _ikDir.length();
    if (len > 0.001) {
      _ikDir.multiplyScalar(1 / len);
      _ikQ.setFromUnitVectors(_ikUp, _ikDir);
      mesh.quaternion.copy(_ikQ);
    }
  };

  return {
    group,
    reset() {
      pos.set(0, 1.25, 4.5);
      yaw = Math.PI;
      revealed = false;
      initialized = false;
      group.visible = false;
    },
    update(dt, elapsed, contenders, barSegments) {
      if (barSegments.length === 0 || contenders.length === 0) {
        return { caughtIds: [], berserk: false, revealed: false, targetId: null };
      }

      if (!revealed) {
        const trigger = contenders.find((c) => c.inWater);
        if (!trigger) {
          return { caughtIds: [], berserk: false, revealed: false, targetId: null };
        }
        // SPAWN ON THE NEAREST IRON BAR WHEN ANY PLAYER/BOT FALLS INTO WATER!
        revealed = true;
        group.visible = true;
        snapToNearestBar(trigger.pos.x, trigger.pos.z + 7.0, barSegments, _snap);
        pos.set(_snap.x, 1.15, _snap.z);
        initialized = false;
      }

      // Target closest contender (strongly prioritizing those currently in water!)
      let target = contenders[0];
      let bestScore = Infinity;
      for (let i = 0; i < contenders.length; i++) {
        const c = contenders[i];
        const d = Math.hypot(c.pos.x - pos.x, c.pos.z - pos.z) - (c.inWater ? 8.0 : 0);
        if (d < bestScore) {
          bestScore = d;
          target = c;
        }
      }

      const dx = target.pos.x - pos.x;
      const dz = target.pos.z - pos.z;
      const dist = Math.hypot(dx, dz);
      const speed = 13.5;

      if (dist > 0.35) {
        const moveStep = Math.min(dist, speed * dt);
        const nx = pos.x + (dx / dist) * moveStep;
        const nz = pos.z + (dz / dist) * moveStep;
        snapToNearestBar(nx, nz, barSegments, _snap);
        pos.x = THREE.MathUtils.lerp(nx, _snap.x, 0.35);
        pos.z = THREE.MathUtils.lerp(nz, _snap.z, 0.35);
        const targetYaw = Math.atan2(dx, dz);
        let diff = targetYaw - yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        yaw += diff * Math.min(1, dt * 14);
      }

      pos.y = Math.min(1.18, Math.max(target.pos.y + 0.9, -1.8)) + Math.sin(elapsed * 16) * 0.1;
      bodyGroup.position.copy(pos);
      bodyGroup.rotation.set(0.22, yaw, Math.sin(elapsed * 18) * 0.09);

      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const stepSpeed = 11.0;

      for (let i = 0; i < legs.length; i++) {
        const leg = legs[i];
        _ikHipW.set(
          pos.x + leg.hipLocal.x * cosY + leg.hipLocal.z * sinY,
          pos.y + leg.hipLocal.y,
          pos.z - leg.hipLocal.x * sinY + leg.hipLocal.z * cosY
        );

        const idealX = _ikHipW.x + leg.side * 0.85 * cosY + 0.45 * sinY;
        const idealZ = _ikHipW.z - leg.side * 0.85 * sinY + 0.45 * cosY;
        snapToNearestBar(idealX, idealZ, barSegments, _snap);

        if (!initialized) {
          leg.footWorld.copy(_snap);
          leg.stepStart.copy(_snap);
          leg.stepTarget.copy(_snap);
        } else if (leg.stepProgress >= 1) {
          if (leg.footWorld.distanceTo(_snap) > 0.72) {
            leg.stepStart.copy(leg.footWorld);
            leg.stepTarget.copy(_snap);
            leg.stepProgress = 0;
          }
        }

        if (leg.stepProgress < 1) {
          leg.stepProgress = Math.min(1, leg.stepProgress + dt * stepSpeed);
          const t = leg.stepProgress;
          leg.footWorld.lerpVectors(leg.stepStart, leg.stepTarget, t);
          leg.footWorld.y = Math.sin(t * Math.PI) * 0.55;
        }

        _ikDir.subVectors(leg.footWorld, _ikHipW);
        let d = _ikDir.length();
        d = Math.max(Math.abs(L1 - L2) + 0.04, Math.min(L1 + L2 - 0.04, d));
        _ikDir.normalize();

        const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
        const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

        _ikRight.set(leg.side * cosY, 0.9, -leg.side * sinY).normalize();
        _ikRight.addScaledVector(_ikDir, -_ikRight.dot(_ikDir)).normalize();

        _ikKnee
          .copy(_ikHipW)
          .addScaledVector(_ikDir, L1 * cosA)
          .addScaledVector(_ikRight, L1 * sinA);

        alignBone(leg.upperMesh, _ikHipW, _ikKnee);
        alignBone(leg.lowerMesh, _ikKnee, leg.footWorld);
      }
      initialized = true;

      const caughtIds: string[] = [];
      for (let i = 0; i < contenders.length; i++) {
        const c = contenders[i];
        if (Math.hypot(c.pos.x - pos.x, c.pos.z - pos.z) < 1.45) {
          caughtIds.push(c.id);
        }
      }
      return { caughtIds, berserk: true, revealed: true, targetId: target.id };
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      bodyMat.dispose();
      legMat.dispose();
      eyeMat.dispose();
    },
  };
}

// =========================================================================
// MINIGAME 3: PRISON ESCAPE (MAX SECURITY PRISON — Keycard + 2 Raycasting Cops!)
// =========================================================================
export function generatePrisonEscape(): MinigameWorld {
  const blocks: BlockInstanceData[] = [];
  const occluderBoxes: { x: number; y: number; z: number; w: number; h: number; d: number }[] = [];
  let id = 400000;

  const wall = (cx: number, cz: number, w: number, d: number, h = 4.5, kind: BlockKind = 'stone') => {
    blocks.push(makeBlock(id++, kind, cx, h, cz, w, d, h));
    occluderBoxes.push({ x: cx, y: h * 0.5, z: cz, w, h, d });
  };

  // Reinforced concrete MAX Security Prison courtyard floor (36 x 52)
  blocks.push(makeBlock(id++, 'stone', 0, 0, -18, 36, 52, 1));

  // Heavy perimeter MAX Security walls (height 6)
  wall(-17.5, -18, 1, 52, 6, 'basalt');
  wall(17.5, -18, 1, 52, 6, 'basalt');
  wall(0, 7.5, 36, 1, 6, 'basalt');
  // North wall with fortified Exit Gate opening at x = [-3..3]
  wall(-10.5, -43.5, 15, 1, 6, 'basalt');
  wall(10.5, -43.5, 15, 1, 6, 'basalt');
  blocks.push(makeBlock(id++, 'obsidian', 0, 6.2, -43.5, 6, 1.4, 1.5)); // gate lintel

  // 4 Corner MAX-Security Watchtower Floodlight Pillars
  const towers: [number, number][] = [
    [-17, 7], [17, 7], [-17, -43], [17, -43],
  ];
  for (const [tx, tz] of towers) {
    blocks.push(makeBlock(id++, 'obsidian', tx, 8.2, tz, 3, 3, 8.2));
    blocks.push(makeBlock(id++, 'lantern', tx, 9.2, tz, 1.2, 1.2, 1));
  }

  // Starting Locked Cellblock (south-west safe zone with vent gap)
  wall(-11.5, -1.5, 1, 11, 4.5, 'obsidian');
  wall(-15.0, -7.0, 4, 1, 4.5, 'obsidian'); // sneaky north vent gap next to east wall

  // Guard Hallway & Security Cover Blocks (block both cops' live Raycaster sightlines!)
  wall(-4, -5, 6, 1, 3.5, 'obsidian');
  wall(4, -10, 2, 6, 4.0, 'stone');
  wall(-7, -15, 4, 2, 3.2, 'planks'); // crate cover 1
  wall(1, -20, 2, 5, 4.0, 'stone');
  wall(-10, -24, 2, 6, 4.0, 'obsidian');
  wall(0, -31, 8, 1, 3.5, 'obsidian'); // north checkpoint shield wall
  wall(-7, -36, 3, 2, 3.2, 'planks');
  wall(6, -35, 3, 2, 3.2, 'planks');

  // East Wing Security Control Room housing the KEYCARD / EXIT OVERRIDE
  wall(10.5, -19, 1, 11, 4.2, 'obsidian'); // west control divider (open south/north doors)
  wall(14.5, -24.5, 5, 1, 4.2, 'obsidian');
  blocks.push(makeBlock(id++, 'gold', 13.8, 0.08, -19.5, 4, 4, 0.16)); // keycard pad floor
  blocks.push(makeBlock(id++, 'lantern', 15.5, 4.2, -19.5, 1, 1, 1));

  // Sealed MAX-Security Exit Gate Barrier (drops once player grabs the Security Keycard!)
  const exitBarrierId = id++;
  blocks.push(makeBlock(exitBarrierId, 'magma', 0, 5.0, -43.5, 5.8, 1.0, 5.0, { isSolid: true }));

  // Freedom Extraction Zone outside north gate
  blocks.push(makeBlock(id++, 'emerald', 0, 0.05, -46.8, 8, 5.5, 1));
  blocks.push(makeBlock(id++, 'gold', -3.2, 5.0, -43.5, 1, 1, 5));
  blocks.push(makeBlock(id++, 'gold', 3.2, 5.0, -43.5, 1, 1, 5));
  blocks.push(makeBlock(id++, 'lantern', -3.2, 6.0, -43.5, 1, 1, 1));
  blocks.push(makeBlock(id++, 'lantern', 3.2, 6.0, -43.5, 1, 1, 1));

  // 2 Patrolling Raycasting Cops!
  const patrolRoutes = [
    // Cop 1: Central Yard & Cellblock Hallway
    [
      { x: -1, z: -1 },
      { x: 9, z: -4 },
      { x: 7, z: -26 },
      { x: -4, z: -26 },
      { x: -13, z: -16 },
      { x: -4, z: -12 },
    ],
    // Cop 2: Control Room Approach & North Exit Gate
    [
      { x: 13.5, z: -28 },
      { x: 13.5, z: -39 },
      { x: -13, z: -39 },
      { x: -13, z: -29 },
      { x: 1, z: -36 },
      { x: 13.5, z: -28 },
    ],
  ];

  return {
    blocks,
    stars: [], // NO 10 stars — pure MAX Security Prison Escape!
    spawnPos: { x: -14.2, y: 0.15, z: 3.5 },
    finishPos: { x: 0, y: 0.5, z: -46.8, radius: 4.2 },
    safeZone: { minX: -17.5, maxX: -11.8, minZ: -7.0, maxZ: 7.5 },
    patrolRoutes,
    occluderBoxes,
    keycardPos: { x: 13.8, y: 1.35, z: -19.5 },
    exitBarrier: {
      x: 0,
      y: 2.5,
      z: -43.5,
      w: 5.8,
      h: 5.0,
      d: 1.0,
      blockId: exitBarrierId,
    },
  };
}

export interface KeycardMesh {
  group: THREE.Group;
  update(elapsed: number): void;
  dispose(): void;
}

export function createKeycardMesh(): KeycardMesh {
  const group = new THREE.Group();
  const cardMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const cardGeo = new THREE.BoxGeometry(0.95, 0.58, 0.12);
  const stripeGeo = new THREE.BoxGeometry(0.97, 0.14, 0.14);
  const ringGeo = new THREE.OctahedronGeometry(0.22, 0);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const card = new THREE.Mesh(cardGeo, cardMat);
  const stripe = new THREE.Mesh(stripeGeo, stripeMat);
  stripe.position.y = 0.1;
  const gem = new THREE.Mesh(ringGeo, ringMat);
  gem.position.y = 0.65;
  group.add(card, stripe, gem);

  const baseY = 1.35;
  return {
    group,
    update(elapsed: number) {
      group.rotation.y = elapsed * 2.2;
      group.position.y = baseY + Math.sin(elapsed * 3.0) * 0.16;
    },
    dispose() {
      cardGeo.dispose();
      stripeGeo.dispose();
      ringGeo.dispose();
      cardMat.dispose();
      stripeMat.dispose();
      ringMat.dispose();
    },
  };
}

export interface RaycastCop {
  group: THREE.Group;
  coneMesh: THREE.Mesh;
  update(
    dt: number,
    elapsed: number,
    contenders: MinigameContender[],
    occluders: THREE.Object3D[]
  ): string[];
  reset(): void;
  dispose(): void;
}

const _raycaster = new THREE.Raycaster();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();

export function createRaycastCop(
  patrolPoints: { x: number; z: number }[]
): RaycastCop {
  // Exact player model rig wearing a police uniform palette!
  const copSkin = paintRoleSkin({
    skinTone: '#d9b59c',
    hairColor: '#0f172a',
    shirtColor: '#1e3a8a',
    pantsColor: '#172554',
    eyeColor: '#1e293b',
    badgeColor: '#facc15',
  });
  const rig = createEmotecraftRagdollRig(copSkin);
  const group = rig.root;

  const RAYS = 14;
  const conePositions = new Float32Array((RAYS + 2) * 3);
  const coneIndices: number[] = [];
  for (let i = 0; i < RAYS; i++) {
    coneIndices.push(0, i + 1, i + 2);
  }
  const coneGeo = new THREE.BufferGeometry();
  coneGeo.setAttribute('position', new THREE.BufferAttribute(conePositions, 3));
  coneGeo.setIndex(coneIndices);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.26,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const coneMesh = new THREE.Mesh(coneGeo, coneMat);
  coneMesh.frustumCulled = false;

  const VIEW_RANGE = 14.5;
  const HALF_FOV = 0.46;
  const copPos = new THREE.Vector3(patrolPoints[0]?.x ?? 0, 0, patrolPoints[0]?.z ?? 0);
  let wpIdx = 1 % Math.max(1, patrolPoints.length);
  let lookYaw = Math.PI;
  let alertTimer = 0;

  return {
    group,
    coneMesh,
    reset() {
      copPos.set(patrolPoints[0]?.x ?? 0, 0, patrolPoints[0]?.z ?? 0);
      wpIdx = 1 % Math.max(1, patrolPoints.length);
      lookYaw = Math.PI;
      alertTimer = 0;
      coneMat.color.setHex(0xfacc15);
      group.position.copy(copPos);
      group.rotation.y = lookYaw + Math.PI;
    },
    update(dt, elapsed, contenders, occluders) {
      if (patrolPoints.length === 0) return [];

      const wp = patrolPoints[wpIdx];
      const dx = wp.x - copPos.x;
      const dz = wp.z - copPos.z;
      const dist = Math.hypot(dx, dz);
      const speed = 4.4;
      let moveVx = 0;
      let moveVz = 0;

      if (dist < 0.6) {
        wpIdx = (wpIdx + 1) % patrolPoints.length;
      } else {
        moveVx = (dx / dist) * speed;
        moveVz = (dz / dist) * speed;
        copPos.x += moveVx * dt;
        copPos.z += moveVz * dt;
        const moveYaw = Math.atan2(dx, dz);
        const sweep = Math.sin(elapsed * 1.4) * 0.4;
        let diff = moveYaw + sweep - lookYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        lookYaw += diff * Math.min(1, dt * 3.6);
      }

      group.position.set(copPos.x, 0, copPos.z);
      // Emotecraft rig faces -Z locally, so rotate by +PI to look directly down the raycast vision cone
      group.rotation.y = lookYaw + Math.PI;
      rig.update({
        dt,
        elapsed,
        horizSpeed: Math.hypot(moveVx, moveVz),
        velX: moveVx,
        velY: 0,
        velZ: moveVz,
        accelForward: 0,
        accelRight: 0,
        turnRate: 0,
        grounded: true,
        sprinting: false,
        onIce: false,
      });

      _rayOrigin.set(copPos.x, 1.35, copPos.z);
      const posAttr = coneGeo.attributes.position as THREE.BufferAttribute;
      posAttr.setXYZ(0, copPos.x, 0.08, copPos.z);

      for (let i = 0; i <= RAYS; i++) {
        const a = lookYaw - HALF_FOV + (i / RAYS) * HALF_FOV * 2;
        _rayDir.set(Math.sin(a), 0, Math.cos(a));
        _raycaster.set(_rayOrigin, _rayDir);
        _raycaster.far = VIEW_RANGE;
        const hits = _raycaster.intersectObjects(occluders, false);
        const hitDist = hits.length > 0 ? Math.min(VIEW_RANGE, hits[0].distance) : VIEW_RANGE;
        posAttr.setXYZ(i + 1, copPos.x + _rayDir.x * hitDist, 0.08, copPos.z + _rayDir.z * hitDist);
      }
      posAttr.needsUpdate = true;

      const spottedIds: string[] = [];
      for (let i = 0; i < contenders.length; i++) {
        const c = contenders[i];
        if (c.inSafe) continue;
        const pdx = c.pos.x - copPos.x;
        const pdz = c.pos.z - copPos.z;
        const pDist = Math.hypot(pdx, pdz);
        if (pDist < VIEW_RANGE) {
          const angToTarget = Math.atan2(pdx, pdz);
          let diff = angToTarget - lookYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          if (Math.abs(diff) <= HALF_FOV) {
            _rayDir.set(pdx / Math.max(0.001, pDist), 0, pdz / Math.max(0.001, pDist));
            _raycaster.set(_rayOrigin, _rayDir);
            _raycaster.far = pDist;
            const hits = _raycaster.intersectObjects(occluders, false);
            if (hits.length === 0) spottedIds.push(c.id);
          }
        }
      }

      if (spottedIds.length > 0) {
        alertTimer = 0.65;
        coneMat.color.setHex(0xef4444);
        coneMat.opacity = 0.42;
      } else {
        alertTimer = Math.max(0, alertTimer - dt);
        if (alertTimer <= 0) {
          coneMat.color.setHex(0xfacc15);
          coneMat.opacity = 0.25;
        }
      }

      return spottedIds;
    },
    dispose() {
      rig.dispose();
      coneGeo.dispose();
      coneMat.dispose();
    },
  };
}

// =========================================================================
// MINIGAME 4: BEDFIGHTS (Solo 1v1, Duo 2v2, Triplet 3v3, 4v4v4 3-Team!)
// =========================================================================
function buildBridgeBlocks(
  idRef: { v: number },
  blocks: BlockInstanceData[],
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  width = 2.6
): void {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const steps = Math.max(2, Math.ceil(len / 1.8));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    blocks.push(
      makeBlock(idRef.v++, 'planks', x1 + dx * t, 0, z1 + dz * t, width, width, 1.0)
    );
  }
}

export function generateBedFights(variant: BedfightsVariant = 'solo'): MinigameWorld {
  const blocks: BlockInstanceData[] = [];
  const idRef = { v: 500000 };

  if (variant === '4v4v4') {
    // Central Emerald & Quartz Combat Hub at (0,0,0)
    blocks.push(makeBlock(idRef.v++, 'quartz', 0, 0, 0, 9, 9, 2));
    blocks.push(makeBlock(idRef.v++, 'emerald', 0, 0.08, 0, 3.2, 3.2, 1.0));
    blocks.push(makeBlock(idRef.v++, 'lantern', -4, 2.2, -4, 1, 1, 2.2));
    blocks.push(makeBlock(idRef.v++, 'lantern', 4, 2.2, -4, 1, 1, 2.2));
    blocks.push(makeBlock(idRef.v++, 'lantern', -4, 2.2, 4, 1, 1, 2.2));
    blocks.push(makeBlock(idRef.v++, 'lantern', 4, 2.2, 4, 1, 1, 2.2));

    // BLUE ISLAND (South)
    const blueCenter = { x: 0, z: 24 };
    blocks.push(makeBlock(idRef.v++, 'quartz', blueCenter.x, 0, blueCenter.z, 12, 12, 2));
    blocks.push(makeBlock(idRef.v++, 'ice', blueCenter.x, 0.05, blueCenter.z + 2.5, 4, 3, 1.0, { isSlippery: false }));
    blocks.push(makeBlock(idRef.v++, 'lantern', blueCenter.x - 5, 2.2, blueCenter.z - 5, 1, 1, 2.2));
    blocks.push(makeBlock(idRef.v++, 'lantern', blueCenter.x + 5, 2.2, blueCenter.z - 5, 1, 1, 2.2));
    buildBridgeBlocks(idRef, blocks, blueCenter.x, blueCenter.z - 6, 0, 4.5, 2.8);

    // RED ISLAND (North-West)
    const redCenter = { x: -21, z: -14 };
    blocks.push(makeBlock(idRef.v++, 'quartz', redCenter.x, 0, redCenter.z, 12, 12, 2));
    blocks.push(makeBlock(idRef.v++, 'netherrack', redCenter.x - 2, 0.05, redCenter.z - 2, 4, 3, 1.0));
    blocks.push(makeBlock(idRef.v++, 'lantern', redCenter.x + 5, 2.2, redCenter.z + 4, 1, 1, 2.2));
    buildBridgeBlocks(idRef, blocks, redCenter.x + 4.5, redCenter.z + 4.5, -3.5, -3.5, 2.8);

    // GREEN ISLAND (North-East)
    const greenCenter = { x: 21, z: -14 };
    blocks.push(makeBlock(idRef.v++, 'quartz', greenCenter.x, 0, greenCenter.z, 12, 12, 2));
    blocks.push(makeBlock(idRef.v++, 'emerald', greenCenter.x + 2, 0.05, greenCenter.z - 2, 4, 3, 1.0));
    blocks.push(makeBlock(idRef.v++, 'lantern', greenCenter.x - 5, 2.2, greenCenter.z + 4, 1, 1, 2.2));
    buildBridgeBlocks(idRef, blocks, greenCenter.x - 4.5, greenCenter.z + 4.5, 3.5, -3.5, 2.8);

    const bedfightsTeams: BedfightsTeamConfig[] = [
      {
        team: 'blue',
        bedPos: { x: blueCenter.x, y: 0.05, z: blueCenter.z + 2.6 },
        spawnPos: { x: blueCenter.x, y: 0.15, z: blueCenter.z - 2.0 },
        botCount: 3, // Player + 3 Blue CPUs = 4!
      },
      {
        team: 'red',
        bedPos: { x: redCenter.x - 2.0, y: 0.05, z: redCenter.z - 2.0 },
        spawnPos: { x: redCenter.x + 1.5, y: 0.15, z: redCenter.z + 1.5 },
        botCount: 4,
      },
      {
        team: 'green',
        bedPos: { x: greenCenter.x + 2.0, y: 0.05, z: greenCenter.z - 2.0 },
        spawnPos: { x: greenCenter.x - 1.5, y: 0.15, z: greenCenter.z + 1.5 },
        botCount: 4,
      },
    ];

    return {
      blocks,
      stars: [],
      spawnPos: bedfightsTeams[0].spawnPos,
      finishPos: { ...bedfightsTeams[1].bedPos, radius: 3.0 },
      blueBedPos: bedfightsTeams[0].bedPos,
      redBedPos: bedfightsTeams[1].bedPos,
      redSpawnPos: bedfightsTeams[1].spawnPos,
      bedfightsTeams,
      voidY: -13.5,
    };
  }

  // Classic 2-Team Sky-Bridge Arena (Solo 1v1, Duo 2v2, Triplet 3v3)
  const islandW = variant === 'triplet' ? 14 : variant === 'duo' ? 12 : 10;
  const bridgeW = variant === 'triplet' ? 3.2 : variant === 'duo' ? 2.8 : 2.3;
  const teamSize = variant === 'triplet' ? 3 : variant === 'duo' ? 2 : 1;

  // BLUE TEAM ISLAND
  blocks.push(makeBlock(idRef.v++, 'quartz', 0, 0, 17, islandW, 10, 2));
  blocks.push(makeBlock(idRef.v++, 'ice', 0, 0.05, 18.5, 4, 3, 1.0, { isSlippery: false }));
  blocks.push(makeBlock(idRef.v++, 'lantern', -islandW * 0.42, 2.2, 13.0, 1, 1, 2.2));
  blocks.push(makeBlock(idRef.v++, 'lantern', islandW * 0.42, 2.2, 13.0, 1, 1, 2.2));
  blocks.push(makeBlock(idRef.v++, 'stone', -2.0, 1.0, 19.2, 1, 1, 1));
  blocks.push(makeBlock(idRef.v++, 'stone', 2.0, 1.0, 19.2, 1, 1, 1));
  blocks.push(makeBlock(idRef.v++, 'stone', 0, 1.0, 20.5, 3, 1, 1));

  // SKY-BRIDGE + MID COMBAT PAD
  blocks.push(makeBlock(idRef.v++, 'planks', 0, 0, 7.0, bridgeW, 10, 1));
  blocks.push(makeBlock(idRef.v++, 'sandstone', 0, 0, 0, 5.2, 5.2, 1));
  blocks.push(makeBlock(idRef.v++, 'planks', 0, 0, -7.0, bridgeW, 10, 1));

  // RED TEAM ISLAND
  blocks.push(makeBlock(idRef.v++, 'quartz', 0, 0, -17, islandW, 10, 2));
  blocks.push(makeBlock(idRef.v++, 'netherrack', 0, 0.05, -18.5, 4, 3, 1.0));
  blocks.push(makeBlock(idRef.v++, 'lantern', -islandW * 0.42, 2.2, -13.0, 1, 1, 2.2));
  blocks.push(makeBlock(idRef.v++, 'lantern', islandW * 0.42, 2.2, -13.0, 1, 1, 2.2));
  blocks.push(makeBlock(idRef.v++, 'stone', -2.0, 1.0, -19.2, 1, 1, 1));
  blocks.push(makeBlock(idRef.v++, 'stone', 2.0, 1.0, -19.2, 1, 1, 1));
  blocks.push(makeBlock(idRef.v++, 'stone', 0, 1.0, -20.5, 3, 1, 1));

  const bedfightsTeams: BedfightsTeamConfig[] = [
    {
      team: 'blue',
      bedPos: { x: 0, y: 0.05, z: 18.8 },
      spawnPos: { x: 0, y: 0.15, z: 14.0 },
      botCount: teamSize - 1, // human player fills 1 slot
    },
    {
      team: 'red',
      bedPos: { x: 0, y: 0.05, z: -18.8 },
      spawnPos: { x: 0, y: 0.15, z: -14.0 },
      botCount: teamSize,
    },
  ];

  return {
    blocks,
    stars: [],
    spawnPos: bedfightsTeams[0].spawnPos,
    finishPos: { ...bedfightsTeams[1].bedPos, radius: 3.0 },
    blueBedPos: bedfightsTeams[0].bedPos,
    redBedPos: bedfightsTeams[1].bedPos,
    redSpawnPos: bedfightsTeams[1].spawnPos,
    bedfightsTeams,
    voidY: -13.5,
  };
}

export interface VoxelBedMesh {
  group: THREE.Group;
  hitFlash(): void;
  setAlive(alive: boolean): void;
  update(dt: number): void;
  dispose(): void;
}

export function createVoxelBedMesh(team: TeamId): VoxelBedMesh {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshLambertMaterial({ color: 0x8b5a2b, side: THREE.FrontSide });
  const sheetColor = team === 'blue' ? 0x3b82f6 : team === 'red' ? 0xef4444 : 0x22c55e;
  const sheetMat = new THREE.MeshLambertMaterial({
    color: sheetColor,
    side: THREE.FrontSide,
  });
  const pillowMat = new THREE.MeshLambertMaterial({ color: 0xf8fafc, side: THREE.FrontSide });
  const geos: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };

  const frame = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 0.25, 2.05)), woodMat);
  frame.position.y = 0.28;
  group.add(frame);
  for (const sx of [-0.45, 0.45]) {
    for (const sz of [-0.88, 0.88]) {
      const leg = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.2, 0.18)), woodMat);
      leg.position.set(sx, 0.1, sz);
      group.add(leg);
    }
  }
  const blanket = new THREE.Mesh(track(new THREE.BoxGeometry(1.06, 0.34, 1.48)), sheetMat);
  blanket.position.set(0, 0.56, -0.26);
  const pillow = new THREE.Mesh(track(new THREE.BoxGeometry(1.06, 0.38, 0.52)), pillowMat);
  pillow.position.set(0, 0.58, 0.74);
  group.add(blanket, pillow);

  let shakeTimer = 0;

  return {
    group,
    hitFlash() {
      shakeTimer = 0.22;
      sheetMat.emissive.setHex(0xffffff);
      sheetMat.emissiveIntensity = 0.65;
    },
    setAlive(alive: boolean) {
      group.visible = alive;
    },
    update(dt: number) {
      if (shakeTimer > 0) {
        shakeTimer = Math.max(0, shakeTimer - dt);
        group.rotation.z = Math.sin(shakeTimer * 65) * 0.16;
        if (shakeTimer <= 0) {
          group.rotation.z = 0;
          sheetMat.emissiveIntensity = 0;
        }
      }
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      woodMat.dispose();
      sheetMat.dispose();
      pillowMat.dispose();
    },
  };
}

export interface BedfightsBotContext {
  dt: number;
  elapsed: number;
  playerPos: THREE.Vector3;
  playerAlive: boolean;
  teams: { team: TeamId; bedPos: { x: number; y: number; z: number }; bedAlive: boolean; spawnPos: { x: number; y: number; z: number } }[];
  allBots: BedfightsBot[];
  solidBlocks: BlockInstanceData[];
  voidY: number;
}

export interface BedfightsBotResult {
  hitPlayer: boolean;
  hitBedTeam: TeamId | null;
  hitBot: BedfightsBot | null;
}

export interface BedfightsBot {
  id: string;
  name: string;
  team: TeamId;
  color: string;
  group: THREE.Group;
  pos: THREE.Vector3;
  alive: boolean;
  hp: number;
  maxHp: number;
  takeDamage(amount: number, fromX: number, fromZ: number, power: number): boolean;
  reset(spawn: { x: number; y: number; z: number }): void;
  update(ctx: BedfightsBotContext): BedfightsBotResult;
  dispose(): void;
}

function isSupportedByBlocks(x: number, z: number, blocks: BlockInstanceData[]): boolean {
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b.isSolid || b.y + b.h * 0.5 > 0.35 || b.y + b.h * 0.5 < -0.5) continue;
    if (Math.abs(x - b.x) <= b.w * 0.5 + 0.35 && Math.abs(z - b.z) <= b.d * 0.5 + 0.35) {
      return true;
    }
  }
  return false;
}

export function createBedfightsBot(
  id: string,
  name: string,
  team: TeamId,
  spawn: { x: number; y: number; z: number },
  offsetIndex = 0
): BedfightsBot {
  const palette =
    team === 'blue'
      ? { shirt: '#2563eb', pants: '#1e3a8a', eye: '#38bdf8', hair: '#1e293b', hex: '#60a5fa' }
      : team === 'green'
        ? { shirt: '#16a34a', pants: '#14532d', eye: '#4ade80', hair: '#1c1917', hex: '#4ade80' }
        : { shirt: '#dc2626', pants: '#7f1d1d', eye: '#f87171', hair: '#3b1515', hex: '#f87171' };

  const skin = paintRoleSkin({
    skinTone: '#d4a37f',
    hairColor: palette.hair,
    shirtColor: palette.shirt,
    pantsColor: palette.pants,
    eyeColor: palette.eye,
  });
  const rig = createEmotecraftRagdollRig(skin);
  const group = rig.root;

  // Voxel sword attached inside the rig's right arm joint
  const swordGeo = new THREE.BoxGeometry(1.4, 15, 2.2);
  const swordMat = new THREE.MeshLambertMaterial({ color: 0xe2e8f0, side: THREE.FrontSide });
  const sword = new THREE.Mesh(swordGeo, swordMat);
  sword.position.set(-1.0, -9.5, 5.2);
  sword.rotation.x = Math.PI * 0.36;
  rig.rightArmJoint.add(sword);

  const sx = spawn.x + ((offsetIndex % 3) - 1) * 1.4;
  const sz = spawn.z + Math.floor(offsetIndex / 3) * 1.2;
  const pos = new THREE.Vector3(sx, spawn.y, sz);
  const vel = new THREE.Vector3();
  const maxHp = 100;
  let hp = maxHp;
  let alive = true;
  let respawnTimer = 0;
  let attackCooldown = 0.4 + Math.random() * 0.4;
  let hitFlashTimer = 0;
  let grounded = true;
  let jumpCooldown = 0.6 + Math.random() * 1.2;

  group.position.copy(pos);

  return {
    id,
    name,
    team,
    color: palette.hex,
    group,
    pos,
    get alive() {
      return alive;
    },
    get hp() {
      return hp;
    },
    maxHp,
    takeDamage(amount, fromX, fromZ, power) {
      if (!alive) return false;
      hp = Math.max(0, hp - amount);
      const dx = pos.x - fromX;
      const dz = pos.z - fromZ;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      vel.x = (dx / len) * power;
      vel.z = (dz / len) * power;
      vel.y = 6.0;
      grounded = false;
      hitFlashTimer = 0.22;
      rig.addImpulse('hazard', 1.15);
      rig.setHitFlash(true);
      if (hp <= 0) {
        alive = false;
        group.visible = false;
        respawnTimer = 2.0;
        return true;
      }
      return false;
    },
    reset(s) {
      pos.set(s.x + ((offsetIndex % 3) - 1) * 1.2, s.y, s.z);
      vel.set(0, 0, 0);
      hp = maxHp;
      alive = true;
      grounded = true;
      respawnTimer = 0;
      attackCooldown = 0.5;
      hitFlashTimer = 0;
      rig.setHitFlash(false);
      group.visible = true;
      group.position.copy(pos);
    },
    update(ctx) {
      const { dt, elapsed, playerPos, playerAlive, teams, allBots, solidBlocks, voidY } = ctx;
      const out: BedfightsBotResult = { hitPlayer: false, hitBedTeam: null, hitBot: null };

      if (hitFlashTimer > 0) {
        hitFlashTimer -= dt;
        if (hitFlashTimer <= 0) rig.setHitFlash(false);
      }

      const myTeamCfg = teams.find((t) => t.team === team);
      if (!alive) {
        if (myTeamCfg?.bedAlive) {
          respawnTimer -= dt;
          if (respawnTimer <= 0) {
            this.reset(myTeamCfg.spawnPos);
          }
        }
        return out;
      }

      attackCooldown = Math.max(0, attackCooldown - dt);
      jumpCooldown = Math.max(0, jumpCooldown - dt);

      // Find nearest enemy (human player if enemy team, OR enemy CPU bot)
      let nearestEnemyDist = Infinity;
      let nearestEnemyPos: THREE.Vector3 | null = null;
      let nearestEnemyIsPlayer = false;
      let nearestEnemyBot: BedfightsBot | null = null;

      if (team !== 'blue' && playerAlive && playerPos.y > -4) {
        const pd = Math.hypot(playerPos.x - pos.x, playerPos.z - pos.z);
        if (pd < nearestEnemyDist) {
          nearestEnemyDist = pd;
          nearestEnemyPos = playerPos;
          nearestEnemyIsPlayer = true;
        }
      }
      for (let i = 0; i < allBots.length; i++) {
        const other = allBots[i];
        if (!other.alive || other.team === team || other.pos.y < -4) continue;
        const d = Math.hypot(other.pos.x - pos.x, other.pos.z - pos.z);
        if (d < nearestEnemyDist) {
          nearestEnemyDist = d;
          nearestEnemyPos = other.pos;
          nearestEnemyIsPlayer = false;
          nearestEnemyBot = other;
        }
      }

      // Find nearest alive enemy bed
      let targetBed: { team: TeamId; bedPos: { x: number; y: number; z: number } } | null = null;
      let bestBedDist = Infinity;
      for (const t of teams) {
        if (t.team === team || !t.bedAlive) continue;
        const bd = Math.hypot(t.bedPos.x - pos.x, t.bedPos.z - pos.z);
        if (bd < bestBedDist) {
          bestBedDist = bd;
          targetBed = { team: t.team, bedPos: t.bedPos };
        }
      }

      // Steer toward nearby enemy, else rush through center hub (for 4v4v4) or straight to enemy bed
      let tx = targetBed ? targetBed.bedPos.x : 0;
      let tz = targetBed ? targetBed.bedPos.z : 0;
      if (nearestEnemyPos && nearestEnemyDist < 6.8) {
        tx = nearestEnemyPos.x;
        tz = nearestEnemyPos.z;
      } else if (teams.length === 3 && Math.hypot(pos.x, pos.z) > 8 && targetBed) {
        // Check if we're still on our own island side; route via center pad (0,0) first!
        const myDistToCenter = Math.hypot(pos.x, pos.z);
        const bedDistToMine = myTeamCfg
          ? Math.hypot(targetBed.bedPos.x - myTeamCfg.bedPos.x, targetBed.bedPos.z - myTeamCfg.bedPos.z)
          : 99;
        if (myDistToCenter > 10 && bedDistToMine > 24 && Math.hypot(pos.x - (myTeamCfg?.bedPos.x ?? 0), pos.z - (myTeamCfg?.bedPos.z ?? 0)) < 16) {
          tx = 0;
          tz = 0;
        }
      }

      // Gentle lane centering on the straight 2-team bridge
      if (teams.length === 2 && Math.abs(pos.z) > 2.6 && Math.abs(pos.z) < 12.2) {
        tx = THREE.MathUtils.clamp(tx, -0.75, 0.75);
      }

      const dx = tx - pos.x;
      const dz = tz - pos.z;
      const dist = Math.hypot(dx, dz);
      const speed = 5.4 + (offsetIndex % 2) * 0.45;

      if (dist > 0.35) {
        vel.x = THREE.MathUtils.lerp(vel.x, (dx / dist) * speed, Math.min(1, dt * 6.8));
        vel.z = THREE.MathUtils.lerp(vel.z, (dz / dist) * speed, Math.min(1, dt * 6.8));
        group.rotation.y = Math.atan2(-dx, -dz);
      } else {
        vel.x *= Math.exp(-8 * dt);
        vel.z *= Math.exp(-8 * dt);
      }

      // Hop playfully during combat or crossing bridges
      if (grounded && jumpCooldown <= 0 && nearestEnemyDist < 5.5) {
        vel.y = 7.4;
        grounded = false;
        jumpCooldown = 1.6 + Math.random() * 1.4;
      }

      const overSurface = isSupportedByBlocks(pos.x, pos.z, solidBlocks);
      vel.y -= 26.0 * dt;
      pos.x += vel.x * dt;
      pos.y += vel.y * dt;
      pos.z += vel.z * dt;

      if (overSurface && pos.y <= 0 && pos.y > -1.1 && vel.y <= 0) {
        pos.y = 0;
        vel.y = 0;
        grounded = true;
      } else if (!overSurface || pos.y > 0.05) {
        grounded = false;
      }

      if (pos.y < voidY) {
        alive = false;
        hp = 0;
        group.visible = false;
        respawnTimer = 2.0;
        return out;
      }

      group.position.copy(pos);
      rig.update({
        dt,
        elapsed,
        horizSpeed: Math.hypot(vel.x, vel.z),
        velX: vel.x,
        velY: vel.y,
        velZ: vel.z,
        accelForward: 0,
        accelRight: 0,
        turnRate: 0,
        grounded,
        sprinting: Math.hypot(vel.x, vel.z) > 4.6,
        onIce: false,
      });

      if (attackCooldown <= 0) {
        if (targetBed && bestBedDist < 3.0 && Math.abs(pos.y) < 2.2) {
          out.hitBedTeam = targetBed.team;
          attackCooldown = 1.0;
          rig.triggerSwing();
        } else if (nearestEnemyPos && nearestEnemyDist < 2.7 && Math.abs(nearestEnemyPos.y - pos.y) < 2.4) {
          if (nearestEnemyIsPlayer) {
            out.hitPlayer = true;
          } else if (nearestEnemyBot) {
            out.hitBot = nearestEnemyBot;
          }
          attackCooldown = 0.85;
          rig.triggerSwing();
        }
      }

      return out;
    },
    dispose() {
      swordGeo.dispose();
      swordMat.dispose();
      rig.dispose();
    },
  };
}
