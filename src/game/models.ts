import * as THREE from 'three';
import {
  FACE_NX,
  FACE_NY,
  FACE_PX,
  FACE_PY,
  FACE_NZ,
  FACE_PZ,
} from './compactGeo';
import type { VoxelMaterialLibrary } from './textures';
import type { BiomeConfig, BlockKind } from './types';

// Pure 1x1x1 integer-grid Minecraft voxel models with internal hidden-face culling!
// Zero stretched blocks anywhere — every single unit cube is an exact 1x1x1 Minecraft block.

export interface VoxelCell {
  x: number;
  y: number;
  z: number;
  kind: BlockKind;
}

interface MergedFaceSpec {
  dx: number;
  dy: number;
  dz: number;
  matIdx: number;
  normal: [number, number, number];
  corners: [
    [number, number, number],
    [number, number, number],
    [number, number, number],
    [number, number, number],
  ];
  bit: number;
}

const VOXEL_FACES: readonly MergedFaceSpec[] = [
  {
    bit: FACE_PX, dx: 1, dy: 0, dz: 0, matIdx: 0, normal: [127, 0, 0],
    corners: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]],
  },
  {
    bit: FACE_NX, dx: -1, dy: 0, dz: 0, matIdx: 1, normal: [-127, 0, 0],
    corners: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]],
  },
  {
    bit: FACE_PY, dx: 0, dy: 1, dz: 0, matIdx: 2, normal: [0, 127, 0],
    corners: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]],
  },
  {
    bit: FACE_NY, dx: 0, dy: -1, dz: 0, matIdx: 3, normal: [0, -127, 0],
    corners: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]],
  },
  {
    bit: FACE_PZ, dx: 0, dy: 0, dz: 1, matIdx: 4, normal: [0, 0, 127],
    corners: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]],
  },
  {
    bit: FACE_NZ, dx: 0, dy: 0, dz: -1, matIdx: 5, normal: [0, 0, -127],
    corners: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]],
  },
];

function cellKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

/**
 * Merges a list of exact 1x1x1 voxel blocks into minimal per-material BufferGeometries,
 * culling EVERY internal face shared between two neighboring blocks.
 * Uses compact Float32 positions (only 1 mesh per material per prop) + Int8 normalized normals +
 * Uint16 normalized UVs + Uint16 indices + strict CCW FrontSide backface winding.
 */
export function buildMergedVoxelGroup(
  cells: VoxelCell[],
  mats: VoxelMaterialLibrary,
  castShadow = false
): THREE.Group {
  const occupied = new Set<string>();
  const byKind = new Map<BlockKind, VoxelCell[]>();

  for (const c of cells) {
    occupied.add(cellKey(c.x, c.y, c.z));
    let list = byKind.get(c.kind);
    if (!list) {
      list = [];
      byKind.set(c.kind, list);
    }
    list.push(c);
  }

  const group = new THREE.Group();
  const cornerUvs: [number, number][] = [
    [0, 0],
    [65535, 0],
    [65535, 65535],
    [0, 65535],
  ];

  byKind.forEach((kindCells, kind) => {
    const pos: number[] = [];
    const norm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const buckets: number[][] = [[], [], [], [], [], []];
    let vCount = 0;

    for (const c of kindCells) {
      for (let f = 0; f < VOXEL_FACES.length; f++) {
        const face = VOXEL_FACES[f];
        // Skip face if occluded by an adjacent solid 1x1x1 block!
        if (occupied.has(cellKey(c.x + face.dx, c.y + face.dy, c.z + face.dz))) {
          continue;
        }
        const base = vCount;
        for (let k = 0; k < 4; k++) {
          const co = face.corners[k];
          pos.push(c.x + co[0], c.y + co[1], c.z + co[2]);
          norm.push(face.normal[0], face.normal[1], face.normal[2]);
          uv.push(cornerUvs[k][0], cornerUvs[k][1]);
          vCount += 1;
        }
        buckets[face.matIdx].push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }

    if (vCount === 0) return;

    const geo = new THREE.BufferGeometry();
    let offset = 0;
    for (let m = 0; m < 6; m++) {
      const b = buckets[m];
      if (b.length === 0) continue;
      geo.addGroup(offset, b.length, m);
      for (let i = 0; i < b.length; i++) idx.push(b[i]);
      offset += b.length;
    }

    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(norm), 3, true));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(uv), 2, true));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, mats.getMaterial(kind));
    mesh.castShadow = castShadow;
    mesh.receiveShadow = false;
    mesh.frustumCulled = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.userData.disposeGeo = true;
    group.add(mesh);
  });

  return group;
}

export function disposeVoxelGroup(group: THREE.Object3D): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.userData?.disposeGeo) {
      mesh.geometry.dispose();
    }
  });
}

function appendOakTreeCells(
  cells: VoxelCell[],
  ox: number,
  oy: number,
  oz: number,
  biome: BiomeConfig
): void {
  const leafKind: BlockKind = biome.id === 'glacier' ? 'snow' : 'leaves';
  // Authentic Minecraft 4-block vertical 1x1x1 log trunk
  for (let y = 0; y < 4; y++) {
    cells.push({ x: ox, y: oy + y, z: oz, kind: 'log' });
  }
  // Authentic Minecraft oak leaf canopy (all 1x1x1 blocks, hidden faces culled!)
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      // Trim outer corners for classic Minecraft oak silhouette
      if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
      if (dx === 0 && dz === 0) continue; // log occupies center
      cells.push({ x: ox + dx, y: oy + 2, z: oz + dz, kind: 'leaves' });
      cells.push({ x: ox + dx, y: oy + 3, z: oz + dz, kind: 'leaves' });
    }
  }
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      cells.push({ x: ox + dx, y: oy + 4, z: oz + dz, kind: leafKind });
    }
  }
  // Top plus-shaped crown
  cells.push({ x: ox, y: oy + 5, z: oz, kind: leafKind });
  cells.push({ x: ox + 1, y: oy + 5, z: oz, kind: leafKind });
  cells.push({ x: ox - 1, y: oy + 5, z: oz, kind: leafKind });
  cells.push({ x: ox, y: oy + 5, z: oz + 1, kind: leafKind });
  cells.push({ x: ox, y: oy + 5, z: oz - 1, kind: leafKind });
}

/** True Minecraft Oak / Snowy Tree — pure 1x1x1 blocks seated on y = 0 block surface */
export function createVoxelTree(
  mats: VoxelMaterialLibrary,
  biome: BiomeConfig
): THREE.Group {
  const cells: VoxelCell[] = [];
  appendOakTreeCells(cells, 0, 0, 0, biome);
  const g = buildMergedVoxelGroup(cells, mats, true);
  // Shift up 0.5 so bottom face of log y=0 sits flush on top of island block surface y=0
  g.position.y = 0.5;
  return g;
}

/** True Minecraft 3-block vertical cactus — pure 1x1x1 blocks */
export function createVoxelCactus(mats: VoxelMaterialLibrary): THREE.Group {
  const cells: VoxelCell[] = [
    { x: 0, y: 0, z: 0, kind: 'cactus' },
    { x: 0, y: 1, z: 0, kind: 'cactus' },
    { x: 0, y: 2, z: 0, kind: 'cactus' },
  ];
  return buildMergedVoxelGroup(cells, mats, false);
}

/** True Minecraft biome pillar topped with 1x1x1 glowstone/lantern block */
export function createVoxelPillar(
  mats: VoxelMaterialLibrary,
  biome: BiomeConfig
): THREE.Group {
  const cells: VoxelCell[] = [
    { x: 0, y: 0, z: 0, kind: biome.accentBlock },
    { x: 0, y: 1, z: 0, kind: biome.accentBlock },
    { x: 0, y: 2, z: 0, kind: 'lantern' },
  ];
  return buildMergedVoxelGroup(cells, mats, false);
}

/** True Minecraft lantern lamp — 1x1x1 obsidian pedestal + 1x1x1 lantern block */
export function createVoxelLantern(mats: VoxelMaterialLibrary): THREE.Group {
  const cells: VoxelCell[] = [
    { x: 0, y: 0, z: 0, kind: 'obsidian' },
    { x: 0, y: 1, z: 0, kind: 'lantern' },
  ];
  return buildMergedVoxelGroup(cells, mats, false);
}

/** True Minecraft floating sky island — tiered 1x1x1 blocks with a real 1x1x1 voxel tree */
export function createFloatingIsland(
  mats: VoxelMaterialLibrary,
  biome: BiomeConfig
): THREE.Group {
  const cells: VoxelCell[] = [];
  // Top 5x5 grass/primary layer (corners cut)
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
      cells.push({ x: dx, y: 0, z: dz, kind: biome.primaryBlock });
    }
  }
  // Middle 3x3 dirt/under layer
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      cells.push({ x: dx, y: -1, z: dz, kind: biome.underBlock });
    }
  }
  // Underside tapering stone blocks
  cells.push({ x: 0, y: -2, z: 0, kind: biome.accentBlock });
  cells.push({ x: 0, y: -3, z: 0, kind: biome.accentBlock });

  // Mini real 1x1x1 tree on top of the island
  appendOakTreeCells(cells, -1, 1, 0, biome);

  return buildMergedVoxelGroup(cells, mats, false);
}
