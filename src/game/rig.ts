import * as THREE from 'three';
import { paintDefaultSkin } from './skins';
import { DEFAULT_COSMETIC_SETTINGS, type CosmeticSettings } from './types';

// Ported directly from the provided Emotecraft Animator HTML rig (exact 64x64 skin, UVs, pivots,
// bendy-lib vertex warp(), optional 3D raised-pixel outer layers, and optional Fresh Moves eyes)
// combined with Wobbly Life active-ragdoll motion and user-uploaded 64x32 cape UV support.

type PartName = 'torso' | 'head' | 'rightArm' | 'leftArm' | 'rightLeg' | 'leftLeg';

interface PartDef {
  pivot: [number, number, number];
  size: [number, number, number];
  offset: [number, number, number];
  uv: [number, number];
  over: [number, number];
  inflate: number;
}

const PART_DEFS: Record<PartName, PartDef> = {
  torso: { pivot: [0, 24, 0], size: [8, 12, 4], offset: [0, -6, 0], uv: [16, 16], over: [16, 32], inflate: 0.25 },
  head: { pivot: [0, 24, 0], size: [8, 8, 8], offset: [0, 4, 0], uv: [0, 0], over: [32, 0], inflate: 0.5 },
  rightArm: { pivot: [-5, 22, 0], size: [4, 12, 4], offset: [-1, -4, 0], uv: [40, 16], over: [40, 32], inflate: 0.25 },
  leftArm: { pivot: [5, 22, 0], size: [4, 12, 4], offset: [1, -4, 0], uv: [32, 48], over: [48, 48], inflate: 0.25 },
  rightLeg: { pivot: [-1.9, 12, -0.1], size: [4, 12, 4], offset: [0, -6, 0], uv: [0, 16], over: [0, 32], inflate: 0.25 },
  leftLeg: { pivot: [1.9, 12, -0.1], size: [4, 12, 4], offset: [0, -6, 0], uv: [16, 48], over: [0, 48], inflate: 0.25 },
};

const PART_NAMES: readonly PartName[] = ['torso', 'head', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg'];

// Exact Fresh Moves eye styles from the provided Emotecraft HTML player.jem
type EyeStyle = [number, number, number, [number, number], [number, number], [number, number], [number, number], [number, number], [number, number]];
const EYE_STYLES: EyeStyle[] = [];
for (let v = 1; v <= 4; v++) {
  const y = 8 - 2 * v;
  EYE_STYLES.push([7 - v, 1, 2, [4, y], [6, y], [4, y + 1], [7, y + 1], [5, y + 1], [6, y + 1]]);
}
([[24, 5, 5], [24, 2, 4], [28, 5, 3], [28, 2, 2]] as [number, number, number][]).forEach(([x, y, row]) => {
  EYE_STYLES.push([row, 2, 2, [x, y], [x + 2, y], [x, y + 1], [x + 3, y + 1], [x + 1, y + 1], [x + 2, y + 1]]);
});
EYE_STYLES.push([4, 3, 2, [32, 4], [34, 4], [32, 5], [35, 5], [33, 5], [34, 5]]);
([[2, 5], [0, 4]] as [number, number][]).forEach(([y, row]) => {
  EYE_STYLES.push([row, 1, 3, [32, y], [37, y], [32, y + 1], [37, y + 1], [35, y + 1], [36, y + 1]]);
});

function hasEyeStyle(ctx: CanvasRenderingContext2D, st: EyeStyle): boolean {
  const full = (x: number) => {
    const data = ctx.getImageData(x, 0, 8, 8).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] === 0) return false;
    return true;
  };
  if (full(0) || full(24)) return false;
  const px = ([x, y]: [number, number]) => ctx.getImageData(x, y, 1, 1).data;
  const ok = (d: Uint8ClampedArray) => d[3] === 255 && d[0] + d[1] + d[2] > 0;
  const [, , , lidR, lidL, wR, wL, pR, pL] = st;
  return (
    [
      [lidR, wR, pR],
      [lidL, wL, pL],
    ] as [[number, number], [number, number], [number, number]][]
  ).every(([l, w, p]) => {
    const a = px(w);
    const b = px(p);
    return ok(px(l)) && ok(a) && ok(b) && (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2]);
  });
}

interface SpringState {
  value: number;
  vel: number;
}

function stepSpring(s: SpringState, target: number, stiffness: number, damping: number, dt: number): number {
  const force = (target - s.value) * stiffness;
  s.vel += force * dt;
  s.vel *= Math.exp(-damping * dt);
  s.value += s.vel * dt;
  return s.value;
}

const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const blinkAt = (age: number) => {
  const a = age / 8;
  return clamp(1.5 - Math.abs(Math.sin(a) * 6), 0, 1) * clamp(-32 + Math.cos(a / 1.5) * 40 + Math.cos(a / 4) * 40, 0, 1);
};

// Reusable vectors for bendy-lib vertex warp (zero allocations per frame)
const _vDir = new THREE.Vector3();
const _vAxis = new THREE.Vector3();
const _vNormal = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vP = new THREE.Vector3();
const _vTmp = new THREE.Vector3();
const _qBend = new THREE.Quaternion();
const _upperAxis = new THREE.Vector3();

function buildBoxGeo(
  [w, h, d]: [number, number, number],
  [u, v]: [number, number],
  offset: [number, number, number],
  inflate = 0,
  heightSegs = 1
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, w, heightSegs, d);
  const uv = g.attributes.uv;
  const idx = g.index!;
  const rects: [number, number, number, number][] = [
    [u + d + w, v + d, d, h],
    [u, v + d, d, h],
    [u + d, v, w, d],
    [u + d + w, v, w, d],
    [u + d, v + d, w, h],
    [u + 2 * d + w, v + d, w, h],
  ];
  const done = new Set<number>();
  g.groups.forEach((gr, f) => {
    const [rx, ry, rw, rh] = rects[f];
    for (let i = gr.start; i < gr.start + gr.count; i++) {
      const k = idx.getX(i);
      if (done.has(k)) continue;
      done.add(k);
      uv.setXY(k, (rx + uv.getX(k) * rw) / 64, 1 - (ry + (1 - uv.getY(k)) * rh) / 64);
    }
  });
  if (inflate > 0) {
    g.scale((w + 2 * inflate) / w, (h + 2 * inflate) / h, (d + 2 * inflate) / d);
  }
  g.userData = {
    base: (g.attributes.position.array as Float32Array).slice(),
    h: h + 2 * inflate,
    o: [...offset] as [number, number, number],
    lastBend: 0,
    lastAxis: 0,
  };
  return g;
}

/**
 * Standard 64x32 box UV mapping for user-uploaded cape PNGs.
 * Face order in Three.js BoxGeometry:
 *   0: +X (left edge when looking at player's back)  -> [0, 1, 1, 16]
 *   1: -X (right edge when looking at player's back) -> [11, 1, 1, 16]
 *   2: +Y (top edge)                                 -> [1, 0, 10, 1]
 *   3: -Y (bottom edge)                              -> [11, 0, 10, 1]
 *   4: +Z (inner face touching player's back)        -> [12, 1, 10, 16]
 *   5: -Z (outer face visible behind the player)     -> [1, 1, 10, 16]
 * Pivoted at the top-inner edge (0, 0, 0) and hanging down along -Y behind -Z.
 */
function buildCapeGeo(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(10, 16, 1);
  const uv = g.attributes.uv;
  const idx = g.index!;
  const rects: [number, number, number, number][] = [
    [0, 1, 1, 16], // +X
    [11, 1, 1, 16], // -X
    [1, 0, 10, 1], // +Y
    [11, 0, 10, 1], // -Y
    [12, 1, 10, 16], // +Z (inner)
    [1, 1, 10, 16], // -Z (outer visible back)
  ];
  const done = new Set<number>();
  g.groups.forEach((gr, f) => {
    const [rx, ry, rw, rh] = rects[f];
    for (let i = gr.start; i < gr.start + gr.count; i++) {
      const k = idx.getX(i);
      if (done.has(k)) continue;
      done.add(k);
      uv.setXY(k, (rx + uv.getX(k) * rw) / 64, 1 - (ry + (1 - uv.getY(k)) * rh) / 32);
    }
  });
  // Place top-inner edge right at pivot (0, 0, 0), hanging down (-Y) and extending outward behind (-Z)
  g.translate(0, -8, -0.5);
  return g;
}

/**
 * Exact overGeo(n, size, ctx, raised) from the provided Emotecraft HTML:
 * Flat outer layer when raised=false, or one raised 3D mini-block per painted pixel when raised=true!
 */
function buildOverGeo(
  name: PartName,
  size: [number, number, number],
  offset: [number, number, number],
  uvOrigin: [number, number],
  ctx: CanvasRenderingContext2D,
  raised: boolean,
  heightSegs: number
): THREE.BufferGeometry {
  const inflate = name === 'head' ? 0.5 : 0.25;
  if (!raised) {
    return buildBoxGeo(size, uvOrigin, offset, inflate, heightSegs);
  }

  const flat = buildBoxGeo(size, uvOrigin, offset, 0, size[1]);
  const p = flat.attributes.position;
  const uv = flat.attributes.uv;
  const nm = flat.attributes.normal;
  const ix = flat.index!.array;
  const px = ctx.getImageData(0, 0, 64, 64).data;
  const t = name === 'head' ? 0.65 : 0.5;
  const pos: number[] = [];
  const uvs: number[] = [];

  for (let i = 0; i < ix.length; i += 6) {
    const q = [ix[i], ix[i + 1], ix[i + 4], ix[i + 2]];
    let U = 0;
    let V = 0;
    for (let j = 0; j < 4; j++) {
      U += uv.getX(q[j]) * 0.25;
      V += uv.getY(q[j]) * 0.25;
    }
    const tx = Math.max(0, Math.min(63, Math.floor(U * 64)));
    const ty = Math.max(0, Math.min(63, Math.floor((1 - V) * 64)));
    if (px[(ty * 64 + tx) * 4 + 3] < 128) continue;

    const lo: [number, number, number][] = [];
    const hi: [number, number, number][] = [];
    for (let j = 0; j < 4; j++) {
      const k = q[j];
      const lx = p.getX(k);
      const ly = p.getY(k);
      const lz = p.getZ(k);
      lo.push([lx, ly, lz]);
      hi.push([lx + nm.getX(k) * t, ly + nm.getY(k) * t, lz + nm.getZ(k) * t]);
    }
    const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
      pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      uvs.push(U, V, U, V, U, V);
    };
    pushTri(hi[0], hi[1], hi[3]);
    pushTri(hi[1], hi[2], hi[3]);
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      pushTri(lo[j], lo[k], hi[k]);
      pushTri(lo[j], hi[k], hi[j]);
    }
  }
  flat.dispose();

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  g.userData = {
    base: (g.attributes.position.array as Float32Array).slice(),
    h: size[1] + 2 * t,
    o: [...offset] as [number, number, number],
    lastBend: 0,
    lastAxis: 0,
  };
  return g;
}

// Exact bendy-lib applyBend() vertex warp from the provided Emotecraft HTML
function warpPartGeometry(
  name: PartName,
  geo: THREE.BufferGeometry,
  degBend: number,
  axisDeg: number
): void {
  const ud = geo.userData as {
    base: Float32Array;
    h: number;
    o: [number, number, number];
    lastBend: number;
    lastAxis: number;
  };
  if (!ud || !ud.base || ud.base.length === 0) return;
  if (Math.abs(degBend - ud.lastBend) < 0.45 && Math.abs(axisDeg - ud.lastAxis) < 0.6) {
    return;
  }
  ud.lastBend = degBend;
  ud.lastAxis = axisDeg;

  const base = ud.base;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const o = ud.o;
  const tall = ud.h;
  const up = name !== 'torso';

  _vDir.set(0, up ? 1 : -1, 0);
  const a = rad(axisDeg);
  const bend = rad(clamp(degBend, -160, 160));
  _vAxis.set(Math.cos(a), 0, up ? Math.sin(a) : -Math.sin(a));
  _vNormal.crossVectors(_vDir, _vAxis).normalize();
  _vC.set(o[0], -o[1], -o[2]);
  const minY = _vC.y - tall * 0.5;
  const maxY = _vC.y + tall * 0.5;
  _qBend.setFromAxisAngle(_vAxis, bend);
  const half = (up ? 1 : -1) * (tall * 0.5);
  const tanHalf = Math.tan(bend * 0.5);

  for (let i = 0; i < pos.count; i++) {
    const bi = i * 3;
    _vP.set(base[bi] + o[0], -(base[bi + 1] + o[1]), -(base[bi + 2] + o[2]));
    const d = _vTmp.copy(_vP).sub(_vC).dot(_vNormal) * (up ? -1 : 1);
    const s = tanHalf * d;
    const toBase = _vDir.y * (_vP.y - (up ? maxY : minY));
    const toOther = _vDir.y * (_vP.y - (up ? minY : maxY));
    if (Math.abs(toBase) < Math.abs(toOther)) {
      _vP.addScaledVector(_vDir, (-toBase / half) * s);
      _vP.sub(_vC).applyQuaternion(_qBend).add(_vC);
    } else {
      _vP.addScaledVector(_vDir, (-toOther / half) * s);
    }
    pos.setXYZ(i, _vP.x - o[0], -_vP.y - o[1], -_vP.z - o[2]);
  }
  pos.needsUpdate = true;
}

interface EyePiece {
  mesh: THREE.Mesh;
  part: 'lid' | 'white' | 'pupil' | 'blink';
  side: number;
  w: number;
  h: number;
  ph: number;
  top: number;
  z: number;
}

export interface RagdollMotionInput {
  dt: number;
  elapsed: number;
  horizSpeed: number;
  velX: number;
  velY: number;
  velZ: number;
  accelForward: number;
  accelRight: number;
  turnRate: number;
  grounded: boolean;
  sprinting: boolean;
  onIce: boolean;
}

export interface EmotecraftRagdollRig {
  root: THREE.Group;
  rightArmJoint: THREE.Group;
  update(input: RagdollMotionInput): void;
  updateIdle(elapsed: number): void;
  addImpulse(kind: 'jump' | 'land' | 'bounce' | 'hazard', strength?: number): void;
  triggerSwing(): void;
  setHitFlash(active: boolean): void;
  applyCosmetics(settings: CosmeticSettings): void;
  dispose(): void;
}

export function createEmotecraftRagdollRig(initialSkin?: HTMLCanvasElement): EmotecraftRagdollRig {
  const root = new THREE.Group();
  const modelWrap = new THREE.Group();
  const MODEL_SCALE = 0.05625; // exact 1.8m height (32 * 0.05625)
  modelWrap.scale.setScalar(MODEL_SCALE);
  modelWrap.rotation.y = Math.PI;
  root.add(modelWrap);

  const body = new THREE.Group();
  body.rotation.order = 'ZYX';
  body.position.set(0, 11.2, 0);
  modelWrap.add(body);

  const upper = new THREE.Group();
  upper.position.set(0, 6.8, 0);
  body.add(upper);

  const defaultBaseSkin = initialSkin ?? paintDefaultSkin();
  let currentCanvas = defaultBaseSkin;
  let skinCtx = currentCanvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(currentCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  const skinMat = new THREE.MeshLambertMaterial({
    map: tex,
    alphaTest: 0.5,
    side: THREE.FrontSide,
  });
  const overMat = new THREE.MeshLambertMaterial({
    map: tex,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });

  const joints: Record<PartName, THREE.Group> = {} as Record<PartName, THREE.Group>;
  const meshes: Record<PartName, THREE.Mesh> = {} as Record<PartName, THREE.Mesh>;
  const overMeshes: Record<PartName, THREE.Mesh> = {} as Record<PartName, THREE.Mesh>;

  const homePos = (n: PartName): [number, number, number] => {
    const p = PART_DEFS[n].pivot;
    if (n === 'torso' || n === 'rightLeg' || n === 'leftLeg') {
      return [p[0], p[1] - 11.2, p[2]];
    }
    return [p[0], p[1] - 18, p[2]];
  };

  for (const name of PART_NAMES) {
    const def = PART_DEFS[name];
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), skinMat);
    mesh.position.set(...def.offset);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;

    const overMesh = new THREE.Mesh(new THREE.BufferGeometry(), overMat);
    overMesh.castShadow = false;
    overMesh.frustumCulled = false;
    mesh.add(overMesh);

    const joint = new THREE.Group();
    joint.rotation.order = 'ZYX';
    joint.position.set(...homePos(name));
    joint.add(mesh);

    if (name === 'torso' || name === 'rightLeg' || name === 'leftLeg') {
      body.add(joint);
    } else {
      upper.add(joint);
    }
    joints[name] = joint;
    meshes[name] = mesh;
    overMeshes[name] = overMesh;
  }

  // Fresh Moves blinking eyes group (OFF by default, auto-detects styles from skin canvas)
  const face = new THREE.Group();
  meshes.head.add(face);
  let eyePieces: EyePiece[] = [];

  const rebuildEyes = () => {
    for (let i = 0; i < eyePieces.length; i++) {
      eyePieces[i].mesh.geometry.dispose();
    }
    face.clear();
    eyePieces = [];
    for (const st of EYE_STYLES) {
      if (!hasEyeStyle(skinCtx, st)) continue;
      const [row, h, w, lidR, lidL, wR, wL, pR, pL] = st;
      const ww = w === 3 ? 3 : 1;
      const ph = h === 3 && w === 2 ? 2 : h;
      const top = 4 - row;

      const makeQuad = (u: number, v: number, qw: number, qh: number, z: number) => {
        const g = new THREE.PlaneGeometry(1, 1);
        const uv = g.attributes.uv;
        for (let i = 0; i < 4; i++) {
          uv.setXY(i, (u + uv.getX(i) * qw) / 64, 1 - (v + (1 - uv.getY(i)) * qh) / 64);
        }
        const m = new THREE.Mesh(g, skinMat);
        m.position.z = z;
        face.add(m);
        return m;
      };

      for (const [side, l, wh, p] of [
        [-1, lidR, wR, pR],
        [1, lidL, wL, pL],
      ] as [number, [number, number], [number, number], [number, number]][]) {
        eyePieces.push(
          { mesh: makeQuad(l[0], l[1], w, 1, 4.02), part: 'lid', side, w, h, ph, top, z: 4.02 },
          { mesh: makeQuad(wh[0], wh[1], ww, h, 4.03), part: 'white', side, w, h, ph, top, z: 4.03 },
          { mesh: makeQuad(p[0], p[1], 1, ph, 4.04), part: 'pupil', side, w, h, ph, top, z: 4.04 },
          { mesh: makeQuad(l[0], l[1], w, 1, 4.05), part: 'blink', side, w, h, ph, top, z: 4.05 }
        );
      }
    }
  };

  // User-uploaded Cape (standard 64x32 box UVs, strictly behind torso -Z, FrontSide culled)
  // Positive rotation.x around +X swings the hanging bottom (-Y) outward toward -Z (never into body!)
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 6.0, -2.02);
  upper.add(capePivot);
  const capeGeo = buildCapeGeo();
  const capeMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    alphaTest: 0.5,
    side: THREE.FrontSide,
  });
  const capeMesh = new THREE.Mesh(capeGeo, capeMat);
  capeMesh.castShadow = true;
  capeMesh.visible = false;
  capePivot.add(capeMesh);
  let activeCapeTex: THREE.CanvasTexture | null = null;
  let appliedCapeKey = '';

  let activeCosmetics: CosmeticSettings = { ...DEFAULT_COSMETIC_SETTINGS };
  let appliedSkinKey = '';

  const rebuildPartGeometries = () => {
    const slim = activeCosmetics.slimArms;
    for (const name of PART_NAMES) {
      const def = PART_DEFS[name];
      const isArm = name === 'rightArm' || name === 'leftArm';
      const size: [number, number, number] = isArm && slim ? [3, 12, 4] : [...def.size];
      const offset: [number, number, number] =
        isArm && slim ? [name === 'rightArm' ? -0.5 : 0.5, -4, 0] : [...def.offset];
      const segs = name === 'head' ? 1 : 4;

      const mesh = meshes[name];
      const overMesh = overMeshes[name];
      mesh.position.set(...offset);
      mesh.geometry.dispose();
      mesh.geometry = buildBoxGeo(size, def.uv, offset, 0, segs);

      overMesh.geometry.dispose();
      overMesh.geometry = buildOverGeo(
        name,
        size,
        offset,
        def.over,
        skinCtx,
        activeCosmetics.layer3d,
        segs
      );
      overMesh.visible = activeCosmetics.outerLayer;
    }
  };

  const applySkinCanvas = (canvas: HTMLCanvasElement) => {
    currentCanvas = canvas;
    skinCtx = canvas.getContext('2d')!;
    tex.image = canvas;
    tex.needsUpdate = true;
    rebuildPartGeometries();
    rebuildEyes();
    face.visible = activeCosmetics.freshMovesEyes;
  };

  const applyCosmetics = (settings: CosmeticSettings) => {
    const prev = activeCosmetics;
    activeCosmetics = { ...settings };

    const skinKey = settings.customSkinDataUrl ?? 'default';
    if (skinKey !== appliedSkinKey) {
      appliedSkinKey = skinKey;
      if (settings.customSkinDataUrl) {
        const img = new Image();
        img.onload = () => {
          if (img.width === 64 && img.height === 64) {
            const c = document.createElement('canvas');
            c.width = 64;
            c.height = 64;
            const ctx = c.getContext('2d')!;
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(img, 0, 0);
            applySkinCanvas(c);
          }
        };
        img.src = settings.customSkinDataUrl;
      } else {
        applySkinCanvas(initialSkin ?? paintDefaultSkin());
      }
    } else if (prev.layer3d !== settings.layer3d || prev.slimArms !== settings.slimArms) {
      rebuildPartGeometries();
    }

    for (const name of PART_NAMES) {
      overMeshes[name].visible = settings.outerLayer;
    }
    face.visible = settings.freshMovesEyes;

    // User-uploaded custom cape (64x32 layout)
    const capeKey = settings.customCapeDataUrl ?? '';
    if (capeKey !== appliedCapeKey) {
      appliedCapeKey = capeKey;
      if (activeCapeTex) {
        activeCapeTex.dispose();
        activeCapeTex = null;
      }
      if (!capeKey) {
        capeMat.map = null;
        capeMat.needsUpdate = true;
        capeMesh.visible = false;
      } else {
        const img = new Image();
        img.onload = () => {
          if (capeKey !== appliedCapeKey) return;
          // Normalize onto 64x32 canvas cleanly (handles 64x32 or scaled 2:1 HD cape textures)
          const c = document.createElement('canvas');
          c.width = 64;
          c.height = 32;
          const ctx = c.getContext('2d')!;
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, 0, 0, 64, 32);
          const nextTex = new THREE.CanvasTexture(c);
          nextTex.colorSpace = THREE.SRGBColorSpace;
          nextTex.magFilter = THREE.NearestFilter;
          nextTex.minFilter = THREE.NearestFilter;
          nextTex.generateMipmaps = false;
          nextTex.needsUpdate = true;
          activeCapeTex = nextTex;
          capeMat.map = nextTex;
          capeMat.needsUpdate = true;
          capeMesh.visible = true;
        };
        img.src = capeKey;
      }
    }
  };

  // Start clean with the exact plain default skin, no cape, no 3D layers, no Fresh Moves eyes
  applyCosmetics(DEFAULT_COSMETIC_SETTINGS);

  // Wobbly Life active-ragdoll spring states
  const bodyPitch: SpringState = { value: 0, vel: 0 };
  const bodyRoll: SpringState = { value: 0, vel: 0 };
  const bodyY: SpringState = { value: 0, vel: 0 };
  const torsoBend: SpringState = { value: 0, vel: 0 };
  const torsoAxis: SpringState = { value: 0, vel: 0 };
  const headPitch: SpringState = { value: 0, vel: 0 };
  const headYaw: SpringState = { value: 0, vel: 0 };
  const headRoll: SpringState = { value: 0, vel: 0 };
  const lArmPitch: SpringState = { value: 0, vel: 0 };
  const rArmPitch: SpringState = { value: 0, vel: 0 };
  const lArmRoll: SpringState = { value: 0, vel: 0 };
  const rArmRoll: SpringState = { value: 0, vel: 0 };
  const lArmBend: SpringState = { value: 0, vel: 0 };
  const rArmBend: SpringState = { value: 0, vel: 0 };
  const lLegPitch: SpringState = { value: 0, vel: 0 };
  const rLegPitch: SpringState = { value: 0, vel: 0 };
  const lLegRoll: SpringState = { value: 0, vel: 0 };
  const rLegRoll: SpringState = { value: 0, vel: 0 };
  const lLegBend: SpringState = { value: 0, vel: 0 };
  const rLegBend: SpringState = { value: 0, vel: 0 };
  const capeAngle: SpringState = { value: 8, vel: 0 };

  let gaitPhase = 0;

  const updateEyes = (elapsed: number) => {
    if (!face.visible || eyePieces.length === 0) return;
    const blink = blinkAt(elapsed * 20);
    const pitchDeg = (joints.head.rotation.x * 180) / Math.PI;
    const yawDeg = (-joints.head.rotation.y * 180) / Math.PI;
    for (let i = 0; i < eyePieces.length; i++) {
      const e = eyePieces[i];
      const lid = clamp(pitchDeg / 60, -0.8, 0.5);
      const open = e.h * clamp(1 - lid, e.h === 1 ? 0.5 : 0.75, e.h === 1 ? 3 : e.h === 3 ? 1.1 : 1.5);
      const bottom = e.top - e.h;
      const cx = e.side * (1 + e.w / 2);
      let x = cx;
      let wide = e.w;
      let from = bottom;
      let to = e.top;

      if (e.part === 'blink') {
        wide = e.w + 0.02;
        from = bottom + open * (1 - blink);
        to = bottom + open;
      } else if (e.part === 'white') {
        to = bottom + open;
      } else if (e.part === 'pupil') {
        const tx = clamp(-e.side * 0.5 - yawDeg / 80, -0.5, 0.5);
        const down = clamp(pitchDeg / 80, -0.5, 0.5) * e.h;
        x = e.side * 2 + tx;
        wide = 1;
        from = Math.max(bottom, bottom + open / 2 - down - e.ph / 2);
        to = Math.min(bottom + open, bottom + open / 2 - down + e.ph / 2);
      }

      e.mesh.visible = to > from;
      e.mesh.scale.set(wide, Math.max(0.001, to - from), 1);
      e.mesh.position.set(x, (from + to) / 2, e.z);
    }
  };

  const applyBend = (n: PartName, deg: number, axisDeg: number) => {
    const m = meshes[n];
    warpPartGeometry(n, m.geometry, deg, axisDeg);
    const over = overMeshes[n];
    if (over && over.visible) warpPartGeometry(n, over.geometry, deg, axisDeg);
  };

  const flushPose = (elapsed: number) => {
    body.position.set(0, 11.2 + bodyY.value, 0);
    body.rotation.set(rad(-bodyPitch.value), 0, rad(-bodyRoll.value));

    upper.quaternion.setFromAxisAngle(
      _upperAxis.set(Math.cos(rad(torsoAxis.value)), 0, Math.sin(rad(torsoAxis.value))),
      rad(torsoBend.value)
    );

    joints.head.rotation.set(rad(headPitch.value), rad(-headYaw.value), rad(-headRoll.value));
    joints.rightArm.rotation.set(rad(rArmPitch.value), 0, rad(-rArmRoll.value));
    joints.leftArm.rotation.set(rad(lArmPitch.value), 0, rad(-lArmRoll.value));
    joints.rightLeg.rotation.set(rad(rLegPitch.value), 0, rad(-rLegRoll.value));
    joints.leftLeg.rotation.set(rad(lLegPitch.value), 0, rad(-lLegRoll.value));

    // Clamp strictly >= 4 deg AND use POSITIVE rotation.x so cape swings OUTWARD behind the back (-Z)!
    capeAngle.value = clamp(capeAngle.value, 4, 86);
    if (capeAngle.value <= 4 && capeAngle.vel < 0) capeAngle.vel = 0;
    capePivot.rotation.x = rad(capeAngle.value);

    applyBend('torso', torsoBend.value * 0.75, torsoAxis.value);
    applyBend('rightArm', rArmBend.value, 0);
    applyBend('leftArm', lArmBend.value, 0);
    applyBend('rightLeg', rLegBend.value, 0);
    applyBend('leftLeg', lLegBend.value, 0);

    updateEyes(elapsed);
  };

  return {
    root,
    rightArmJoint: joints.rightArm,
    applyCosmetics,
    triggerSwing() {
      rArmPitch.vel -= 780;
      rArmBend.vel -= 280;
      torsoBend.vel += 140;
    },
    setHitFlash(active: boolean) {
      skinMat.emissive.setHex(active ? 0xffffff : 0x000000);
      skinMat.emissiveIntensity = active ? 0.65 : 0;
    },
    addImpulse(kind, strength = 1) {
      if (kind === 'jump') {
        bodyPitch.vel -= 120 * strength;
        bodyY.vel += 18 * strength;
        torsoBend.vel += 140 * strength;
        capeAngle.vel += 140 * strength;
        lArmPitch.vel -= 340 * strength;
        rArmPitch.vel -= 340 * strength;
        lArmRoll.vel += 160 * strength;
        rArmRoll.vel -= 160 * strength;
        lLegBend.vel += 260 * strength;
        rLegBend.vel += 260 * strength;
      } else if (kind === 'land') {
        const s = clamp(strength, 0.4, 2.2);
        bodyPitch.vel += 165 * s;
        bodyY.vel -= 24 * s;
        bodyRoll.vel += (Math.random() - 0.5) * 200 * s;
        torsoBend.vel += 220 * s;
        headPitch.vel += 200 * s;
        capeAngle.vel += 180 * s;
        lArmRoll.vel += 240 * s;
        rArmRoll.vel -= 240 * s;
        lLegBend.vel += 280 * s;
        rLegBend.vel += 280 * s;
      } else if (kind === 'bounce') {
        bodyPitch.vel -= 260;
        bodyRoll.vel += (Math.random() - 0.5) * 320;
        bodyY.vel += 28;
        torsoBend.vel -= 260;
        headPitch.vel -= 240;
        capeAngle.vel += 300;
        lArmPitch.vel -= 520;
        rArmPitch.vel -= 520;
        lArmRoll.vel += 320;
        rArmRoll.vel -= 320;
        lLegPitch.vel += 300;
        rLegPitch.vel -= 260;
      } else {
        bodyPitch.vel += 320;
        bodyRoll.vel += 280;
        torsoBend.vel += 300;
      }
    },
    updateIdle(elapsed) {
      const dt = 0.016;
      const sway = Math.sin(elapsed * 2.1);
      stepSpring(bodyPitch, sway * 2.2, 35, 5.5, dt);
      stepSpring(bodyRoll, Math.cos(elapsed * 1.4) * 2.5, 32, 5.5, dt);
      stepSpring(bodyY, Math.sin(elapsed * 2.8) * 0.35, 45, 7, dt);
      stepSpring(torsoBend, sway * 4, 30, 5.5, dt);
      stepSpring(torsoAxis, 0, 28, 6, dt);
      stepSpring(headPitch, Math.sin(elapsed * 1.6) * 4, 36, 5.5, dt);
      stepSpring(headYaw, Math.sin(elapsed * 0.85) * 10, 26, 5, dt);
      stepSpring(headRoll, Math.cos(elapsed * 1.3) * 4, 28, 5, dt);
      stepSpring(lArmPitch, sway * 8, 28, 4.5, dt);
      stepSpring(rArmPitch, -sway * 8, 28, 4.5, dt);
      stepSpring(lArmRoll, 8 + Math.sin(elapsed * 1.9) * 3, 28, 4.8, dt);
      stepSpring(rArmRoll, -8 - Math.sin(elapsed * 1.9) * 3, 28, 4.8, dt);
      stepSpring(lArmBend, -12, 35, 6, dt);
      stepSpring(rArmBend, -12, 35, 6, dt);
      stepSpring(lLegPitch, 0, 45, 6, dt);
      stepSpring(rLegPitch, 0, 45, 6, dt);
      stepSpring(lLegRoll, -2, 40, 6, dt);
      stepSpring(rLegRoll, 2, 40, 6, dt);
      stepSpring(lLegBend, 4, 40, 6, dt);
      stepSpring(rLegBend, 4, 40, 6, dt);
      stepSpring(capeAngle, 8 + Math.sin(elapsed * 2.4) * 3, 34, 5.2, dt);
      flushPose(elapsed);
    },
    update(input) {
      const { dt, elapsed, horizSpeed, velY, accelForward, accelRight, turnRate, grounded, sprinting, onIce } = input;
      const moveAmt = clamp(horizSpeed / 9.5, 0, 1.35);

      if (grounded && moveAmt > 0.08) {
        gaitPhase += dt * (6.2 + horizSpeed * 1.05);
      } else if (!grounded) {
        gaitPhase += dt * 11.5;
      }

      const sinG = Math.sin(gaitPhase);
      const cosG = Math.cos(gaitPhase);

      const leanFwd = clamp(accelForward * 0.65 + moveAmt * (sprinting ? 14 : 7), -18, 26);
      const leanSide = clamp(-accelRight * 0.55 - turnRate * 4.5, -20, 20);
      const airPitch = !grounded ? clamp(-velY * 2.2, -28, 30) : 0;

      const targetBodyPitch = grounded
        ? leanFwd + sinG * 4.5 * moveAmt
        : airPitch + Math.sin(elapsed * 9) * 8;
      const targetBodyRoll = grounded
        ? leanSide + sinG * (onIce ? 13 : 9.5) * moveAmt
        : leanSide + Math.cos(elapsed * 7.5) * 10;
      const targetBodyY = grounded
        ? Math.abs(sinG) * 1.25 * moveAmt - (sprinting ? 0.6 : 0)
        : clamp(velY * 0.14, -1.8, 1.8);

      const targetTorsoBend = grounded
        ? clamp(moveAmt * 14 + accelForward * 0.9 + cosG * 9 * moveAmt, -22, 34)
        : clamp(-velY * 1.8 + 12, -25, 34);
      const targetTorsoAxis = clamp(leanSide * 2.5, -45, 45);

      const targetHeadPitch = grounded
        ? -leanFwd * 0.45 + Math.cos(gaitPhase) * 7 * moveAmt
        : clamp(-velY * 1.5, -24, 24);
      const targetHeadYaw = clamp(-turnRate * 10, -28, 28) + sinG * 6 * moveAmt;
      const targetHeadRoll = -targetBodyRoll * 0.55 + Math.sin(elapsed * 4.2) * (onIce ? 10 : 4);

      let tLArmP: number;
      let tRArmP: number;
      let tLArmR: number;
      let tRArmR: number;
      let tLArmB: number;
      let tRArmB: number;

      if (!grounded) {
        const flail = Math.sin(elapsed * 18);
        const flail2 = Math.cos(elapsed * 15.5);
        tLArmP = -125 + flail * 42 + clamp(-velY * 2.8, -35, 45);
        tRArmP = -125 + flail2 * 42 + clamp(-velY * 2.8, -35, 45);
        tLArmR = 38 + Math.abs(flail) * 28;
        tRArmR = -38 - Math.abs(flail2) * 28;
        tLArmB = -32 - flail * 24;
        tRArmB = -32 + flail2 * 24;
      } else {
        const armSwing = (sprinting ? 64 : 46) * moveAmt;
        tLArmP = -sinG * armSwing + accelForward * 1.1;
        tRArmP = sinG * armSwing + accelForward * 1.1;
        tLArmR = (onIce ? 36 : 16) + Math.abs(cosG) * 18 * moveAmt + Math.max(0, -leanSide);
        tRArmR = -(onIce ? 36 : 16) - Math.abs(cosG) * 18 * moveAmt - Math.max(0, leanSide);
        tLArmB = -18 - Math.max(0, -sinG) * 38 * moveAmt;
        tRArmB = -18 - Math.max(0, sinG) * 38 * moveAmt;
      }

      let tLLegP: number;
      let tRLegP: number;
      let tLLegR: number;
      let tRLegR: number;
      let tLLegB: number;
      let tRLegB: number;

      if (!grounded) {
        const kick = Math.sin(elapsed * 15);
        tLLegP = kick * 44;
        tRLegP = -kick * 44;
        tLLegR = 10 + Math.abs(kick) * 10;
        tRLegR = -10 - Math.abs(kick) * 10;
        tLLegB = 28 + Math.max(0, kick) * 34;
        tRLegB = 28 + Math.max(0, -kick) * 34;
      } else {
        const legSwing = (sprinting ? 58 : 42) * moveAmt;
        tLLegP = sinG * legSwing;
        tRLegP = -sinG * legSwing;
        tLLegR = -2 + Math.sin(gaitPhase * 0.5) * 6 * moveAmt;
        tRLegR = 2 - Math.sin(gaitPhase * 0.5) * 6 * moveAmt;
        tLLegB = Math.max(0, -sinG) * 48 * moveAmt + (onIce ? 14 : 4);
        tRLegB = Math.max(0, sinG) * 48 * moveAmt + (onIce ? 14 : 4);
      }

      // Strictly positive cape swing (always outward behind the back -Z, never inside torso!)
      const targetCape = clamp(
        10 + horizSpeed * 5.0 + (!grounded ? clamp(-velY * 2.2 + 20, 0, 44) : 0) + Math.sin(elapsed * 7) * (2 + moveAmt * 4),
        8,
        82
      );

      stepSpring(bodyPitch, targetBodyPitch, 55, 5.2, dt);
      stepSpring(bodyRoll, targetBodyRoll, 48, 4.8, dt);
      stepSpring(bodyY, targetBodyY, 95, 7.5, dt);
      stepSpring(torsoBend, targetTorsoBend, 46, 4.6, dt);
      stepSpring(torsoAxis, targetTorsoAxis, 42, 5.5, dt);

      stepSpring(headPitch, targetHeadPitch, 52, 4.6, dt);
      stepSpring(headYaw, targetHeadYaw, 44, 4.8, dt);
      stepSpring(headRoll, targetHeadRoll, 42, 4.4, dt);

      stepSpring(lArmPitch, tLArmP, 48, 4.2, dt);
      stepSpring(rArmPitch, tRArmP, 48, 4.2, dt);
      stepSpring(lArmRoll, tLArmR, 44, 4.4, dt);
      stepSpring(rArmRoll, tRArmR, 44, 4.4, dt);
      stepSpring(lArmBend, tLArmB, 56, 5.2, dt);
      stepSpring(rArmBend, tRArmB, 56, 5.2, dt);

      stepSpring(lLegPitch, tLLegP, 62, 5.2, dt);
      stepSpring(rLegPitch, tRLegP, 62, 5.2, dt);
      stepSpring(lLegRoll, tLLegR, 52, 5.4, dt);
      stepSpring(rLegRoll, tRLegR, 52, 5.4, dt);
      stepSpring(lLegBend, tLLegB, 68, 5.8, dt);
      stepSpring(rLegBend, tRLegB, 68, 5.8, dt);

      stepSpring(capeAngle, targetCape, 44, 5.8, dt);

      flushPose(elapsed);
    },
    dispose() {
      for (const name of PART_NAMES) {
        meshes[name].geometry.dispose();
        overMeshes[name].geometry.dispose();
      }
      for (let i = 0; i < eyePieces.length; i++) {
        eyePieces[i].mesh.geometry.dispose();
      }
      if (activeCapeTex) activeCapeTex.dispose();
      capeGeo.dispose();
      capeMat.dispose();
      skinMat.dispose();
      overMat.dispose();
      tex.dispose();
    },
  };
}
