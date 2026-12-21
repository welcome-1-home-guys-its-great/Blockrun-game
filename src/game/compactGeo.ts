import * as THREE from 'three';

// Bitmask flags for hidden-face culling (skip faces that are occluded or never seen)
export const FACE_PX = 1 << 0; // +X (right)
export const FACE_NX = 1 << 1; // -X (left)
export const FACE_PY = 1 << 2; // +Y (top)
export const FACE_NY = 1 << 3; // -Y (bottom)
export const FACE_PZ = 1 << 4; // +Z (front / camera side)
export const FACE_NZ = 1 << 5; // -Z (back / far side)

export const CULL_NONE = 0;
export const CULL_BOTTOM = FACE_NY;
export const CULL_TOP = FACE_PY;
export const CULL_TOP_BOTTOM = FACE_PY | FACE_NY;
export const CULL_ONLY_TOP = FACE_PX | FACE_NX | FACE_NY | FACE_PZ | FACE_NZ;
export const CULL_ONLY_SIDES = FACE_PY | FACE_NY;

interface FaceSpec {
  bit: number;
  materialIndex: number;
  normal: [number, number, number];
  // 4 corners in strict CCW winding when viewed from outside (for FrontSide backface culling)
  corners: [
    [number, number, number],
    [number, number, number],
    [number, number, number],
    [number, number, number],
  ];
  // UV tile multipliers (u, v) based on box dimensions (w, h, d)
  uvScale: (w: number, h: number, d: number) => [number, number];
}

// Strict CCW vertex order matches Three.js BoxGeometry material indices:
// 0: +X, 1: -X, 2: +Y, 3: -Y, 4: +Z, 5: -Z
const FACES: readonly FaceSpec[] = [
  {
    bit: FACE_PX,
    materialIndex: 0,
    normal: [127, 0, 0],
    corners: [
      [1, -1, 1],
      [1, -1, -1],
      [1, 1, -1],
      [1, 1, 1],
    ],
    uvScale: (_w, h, d) => [d, h],
  },
  {
    bit: FACE_NX,
    materialIndex: 1,
    normal: [-127, 0, 0],
    corners: [
      [-1, -1, -1],
      [-1, -1, 1],
      [-1, 1, 1],
      [-1, 1, -1],
    ],
    uvScale: (_w, h, d) => [d, h],
  },
  {
    bit: FACE_PY,
    materialIndex: 2,
    normal: [0, 127, 0],
    corners: [
      [-1, 1, 1],
      [1, 1, 1],
      [1, 1, -1],
      [-1, 1, -1],
    ],
    uvScale: (w, _h, d) => [w, d],
  },
  {
    bit: FACE_NY,
    materialIndex: 3,
    normal: [0, -127, 0],
    corners: [
      [-1, -1, -1],
      [1, -1, -1],
      [1, -1, 1],
      [-1, -1, 1],
    ],
    uvScale: (w, _h, d) => [w, d],
  },
  {
    bit: FACE_PZ,
    materialIndex: 4,
    normal: [0, 0, 127],
    corners: [
      [-1, -1, 1],
      [1, -1, 1],
      [1, 1, 1],
      [-1, 1, 1],
    ],
    uvScale: (w, h, _d) => [w, h],
  },
  {
    bit: FACE_NZ,
    materialIndex: 5,
    normal: [0, 0, -127],
    corners: [
      [1, -1, -1],
      [-1, -1, -1],
      [-1, 1, -1],
      [1, 1, -1],
    ],
    uvScale: (w, h, _d) => [w, h],
  },
];

/**
 * Builds a compact BufferGeometry with:
 * - Quantized Int16Array normalized positions (6 B/vert vs 12 B Float32, 50% smaller)
 *   covering [-1, 1] — scaled at render time via mesh.scale.set(w/2, h/2, d/2).
 * - Quantized Int8Array normalized normals (3 B/vert vs 12 B Float32, 75% smaller).
 * - Uint16Array normalized UVs (4 B/vert vs 8 B) for unit boxes, Float32 only when tiled > 1.
 * - Uint16Array indices (2 B/index vs 4 B Uint32).
 * - Strict CCW winding for hardware FrontSide backface culling.
 * - Hidden-face culling via cullMask to omit occluded/unseen quads entirely.
 */
export function createCompactBoxGeometry(
  w: number,
  h: number,
  d: number,
  cullMask = CULL_NONE,
  tileUvs = true
): THREE.BufferGeometry {
  const activeFaces: FaceSpec[] = [];
  for (let i = 0; i < FACES.length; i++) {
    if ((cullMask & FACES[i].bit) === 0) {
      activeFaces.push(FACES[i]);
    }
  }

  const faceCount = activeFaces.length;
  const vertCount = faceCount * 4;
  const indexCount = faceCount * 6;

  // Compact quantized positions: Int16Array normalized [-32767, 32767] -> [-1.0, 1.0]
  const positions = new Int16Array(vertCount * 3);
  // Compact quantized normals: Int8Array normalized [-127, 127] -> [-1.0, 1.0]
  const normals = new Int8Array(vertCount * 3);
  // Compact 16-bit indices
  const indices = new Uint16Array(indexCount);

  const needsFloatUv = tileUvs && (w > 1.01 || h > 1.01 || d > 1.01);
  const uvFloat = needsFloatUv ? new Float32Array(vertCount * 2) : null;
  const uvCompact = needsFloatUv ? null : new Uint16Array(vertCount * 2);

  const geo = new THREE.BufferGeometry();

  let vOffset = 0;
  let iOffset = 0;

  for (let f = 0; f < faceCount; f++) {
    const face = activeFaces[f];
    const [su, sv] = tileUvs ? face.uvScale(w, h, d) : [1, 1];
    const baseVert = vOffset;

    const uvs: [number, number][] = [
      [0, 0],
      [su, 0],
      [su, sv],
      [0, sv],
    ];

    for (let c = 0; c < 4; c++) {
      const corner = face.corners[c];
      const pIdx = vOffset * 3;
      positions[pIdx] = corner[0] * 32767;
      positions[pIdx + 1] = corner[1] * 32767;
      positions[pIdx + 2] = corner[2] * 32767;

      normals[pIdx] = face.normal[0];
      normals[pIdx + 1] = face.normal[1];
      normals[pIdx + 2] = face.normal[2];

      const uvIdx = vOffset * 2;
      if (uvFloat) {
        uvFloat[uvIdx] = uvs[c][0];
        uvFloat[uvIdx + 1] = uvs[c][1];
      } else if (uvCompact) {
        uvCompact[uvIdx] = uvs[c][0] > 0.5 ? 65535 : 0;
        uvCompact[uvIdx + 1] = uvs[c][1] > 0.5 ? 65535 : 0;
      }

      vOffset += 1;
    }

    // Two CCW triangles per quad
    indices[iOffset] = baseVert;
    indices[iOffset + 1] = baseVert + 1;
    indices[iOffset + 2] = baseVert + 2;
    indices[iOffset + 3] = baseVert;
    indices[iOffset + 4] = baseVert + 2;
    indices[iOffset + 5] = baseVert + 3;

    // Group matches Three.js BoxGeometry material index order for multi-material blocks
    geo.addGroup(iOffset, 6, face.materialIndex);
    iOffset += 6;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3, true));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
  if (uvFloat) {
    geo.setAttribute('uv', new THREE.BufferAttribute(uvFloat, 2, false));
  } else if (uvCompact) {
    geo.setAttribute('uv', new THREE.BufferAttribute(uvCompact, 2, true));
  }
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  // Precompute tight bounds in local [-1, 1] space for accurate frustum culling
  geo.boundingBox = new THREE.Box3(
    new THREE.Vector3(-1, -1, -1),
    new THREE.Vector3(1, 1, 1)
  );
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1.7320508);

  return geo;
}

/**
 * Compact unit cube with quantized Int16 position, Int8 normal, Uint16 UV, Uint16 index
 * covering [-0.5, 0.5] so existing scale values match BoxGeometry(1, 1, 1) 1:1.
 */
export function createCompactHalfUnitBox(cullMask = CULL_NONE): THREE.BufferGeometry {
  const activeFaces: FaceSpec[] = [];
  for (let i = 0; i < FACES.length; i++) {
    if ((cullMask & FACES[i].bit) === 0) {
      activeFaces.push(FACES[i]);
    }
  }

  const faceCount = activeFaces.length;
  const vertCount = faceCount * 4;
  const positions = new Int16Array(vertCount * 3);
  const normals = new Int8Array(vertCount * 3);
  const uv = new Uint16Array(vertCount * 2);
  const indices = new Uint16Array(faceCount * 6);

  const geo = new THREE.BufferGeometry();
  let v = 0;
  let idx = 0;

  // Map [-0.5, 0.5] into normalized Int16Array using exact half range [-16384, 16384] -> ~[-0.5, 0.5]
  const HALF = 16384;
  for (let f = 0; f < faceCount; f++) {
    const face = activeFaces[f];
    const base = v;
    const cornerUvs: [number, number][] = [
      [0, 0],
      [65535, 0],
      [65535, 65535],
      [0, 65535],
    ];
    for (let c = 0; c < 4; c++) {
      const p = v * 3;
      positions[p] = face.corners[c][0] * HALF;
      positions[p + 1] = face.corners[c][1] * HALF;
      positions[p + 2] = face.corners[c][2] * HALF;

      normals[p] = face.normal[0];
      normals[p + 1] = face.normal[1];
      normals[p + 2] = face.normal[2];

      const u = v * 2;
      uv[u] = cornerUvs[c][0];
      uv[u + 1] = cornerUvs[c][1];
      v += 1;
    }

    indices[idx] = base;
    indices[idx + 1] = base + 1;
    indices[idx + 2] = base + 2;
    indices[idx + 3] = base;
    indices[idx + 4] = base + 2;
    indices[idx + 5] = base + 3;
    geo.addGroup(idx, 6, face.materialIndex);
    idx += 6;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3, true));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  geo.boundingBox = new THREE.Box3(
    new THREE.Vector3(-0.5, -0.5, -0.5),
    new THREE.Vector3(0.5, 0.5, 0.5)
  );
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 0.8661);
  return geo;
}

/**
 * Ultra-compact single-vertex-array geometry for flat upward decals/checkpoint pads (4 verts, 2 tris).
 */
export function createCompactTopQuad(): THREE.BufferGeometry {
  const positions = new Int16Array([
    -16384, 0, 16384,
     16384, 0, 16384,
     16384, 0, -16384,
    -16384, 0, -16384,
  ]);
  const normals = new Int8Array([
    0, 127, 0,
    0, 127, 0,
    0, 127, 0,
    0, 127, 0,
  ]);
  const uv = new Uint16Array([
    0, 0,
    65535, 0,
    65535, 65535,
    0, 65535,
  ]);
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3, true));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.boundingBox = new THREE.Box3(
    new THREE.Vector3(-0.5, -0.02, -0.5),
    new THREE.Vector3(0.5, 0.02, 0.5)
  );
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 0.71);
  return geo;
}
