import * as THREE from 'three';
import type { BlockKind } from './types';

// Procedural 16x16 crisp pixel-art voxel textures (zero external assets)

function hash2D(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function makeCanvas(size = 16): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function rgb(r: number, g: number, b: number, a = 1): string {
  return a >= 1
    ? `rgb(${clampByte(r)},${clampByte(g)},${clampByte(b)})`
    : `rgba(${clampByte(r)},${clampByte(g)},${clampByte(b)},${a})`;
}

function finalizeTexture(canvas: HTMLCanvasElement, _maxAniso: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 1;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function paintNoise(
  ctx: CanvasRenderingContext2D,
  baseR: number,
  baseG: number,
  baseB: number,
  variance: number,
  seed: number
): void {
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const d = (hash2D(x, y, seed) - 0.5) * 2 * variance;
      ctx.fillStyle = rgb(baseR + d, baseG + d, baseB + d);
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

function drawGrassTop(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const n = hash2D(x, y, 11);
      const blade = hash2D(x, y + 3, 29);
      const r = 82 + n * 34 + (blade > 0.78 ? 16 : 0);
      const g = 158 + n * 44 + (blade > 0.78 ? 18 : 0);
      const b = 52 + n * 24;
      ctx.fillStyle = rgb(r, g, b);
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finalizeTexture(c, maxAniso);
}

function drawDirt(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const n = hash2D(x, y, 42);
      const pebble = hash2D(x, y, 99) > 0.9;
      if (pebble) {
        ctx.fillStyle = rgb(146, 128, 108);
      } else {
        ctx.fillStyle = rgb(124 + (n - 0.5) * 34, 86 + (n - 0.5) * 26, 56 + (n - 0.5) * 20);
      }
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finalizeTexture(c, maxAniso);
}

function drawGrassSide(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const n = hash2D(x, y, 42);
      ctx.fillStyle = rgb(124 + (n - 0.5) * 32, 86 + (n - 0.5) * 24, 56 + (n - 0.5) * 18);
      ctx.fillRect(x, y, 1, 1);
    }
  }
  // Overhanging pixel grass lip
  for (let x = 0; x < 16; x++) {
    const lipDepth = 3 + Math.floor(hash2D(x, 0, 77) * 3);
    for (let y = 0; y < lipDepth; y++) {
      const n = hash2D(x, y, 13);
      const shadow = y === lipDepth - 1 ? -22 : 0;
      ctx.fillStyle = rgb(86 + n * 28 + shadow, 162 + n * 38 + shadow, 54 + n * 18 + shadow);
      ctx.fillRect(x, y, 1, 1);
    }
    ctx.fillStyle = rgb(72, 48, 30, 0.55);
    ctx.fillRect(x, lipDepth, 1, 1);
  }
  return finalizeTexture(c, maxAniso);
}

function drawPlanks(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    const row = Math.floor(y / 4);
    const isSeam = y % 4 === 3;
    const isHighlight = y % 4 === 0;
    const seamX = (row * 5 + 3) % 16;
    for (let x = 0; x < 16; x++) {
      const grain = (hash2D(x >> 1, y, 31 + row) - 0.5) * 18;
      let r = 178 + grain + (row % 2 === 0 ? 6 : -6);
      let g = 134 + grain * 0.8 + (row % 2 === 0 ? 5 : -5);
      let b = 78 + grain * 0.6;
      if (isSeam || x === seamX) {
        r -= 46;
        g -= 38;
        b -= 26;
      } else if (isHighlight) {
        r += 14;
        g += 12;
        b += 8;
      }
      ctx.fillStyle = rgb(r, g, b);
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finalizeTexture(c, maxAniso);
}

function drawStone(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  paintNoise(ctx, 134, 138, 144, 20, 55);
  // Subtle cobblestone blocks
  const rects = [
    [1, 1, 6, 4], [8, 1, 7, 4],
    [0, 6, 4, 4], [5, 6, 7, 4], [13, 6, 3, 4],
    [1, 11, 8, 4], [10, 11, 5, 4],
  ];
  for (const [rx, ry, rw, rh] of rects) {
    const shade = (hash2D(rx, ry, 88) - 0.5) * 26;
    ctx.fillStyle = rgb(138 + shade, 142 + shade, 148 + shade);
    ctx.fillRect(rx, ry, rw, rh);
    ctx.fillStyle = rgb(166 + shade, 170 + shade, 176 + shade);
    ctx.fillRect(rx, ry, rw, 1);
    ctx.fillStyle = rgb(88 + shade, 92 + shade, 98 + shade);
    ctx.fillRect(rx, ry + rh - 1, rw, 1);
  }
  return finalizeTexture(c, maxAniso);
}

function drawSandstone(maxAniso: number, isTop: boolean): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  if (isTop) {
    paintNoise(ctx, 219, 198, 144, 16, 101);
    ctx.strokeStyle = rgb(194, 168, 112);
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, 15, 15);
  } else {
    for (let y = 0; y < 16; y++) {
      const band = y < 4 ? 12 : y === 4 || y === 11 ? -22 : y === 8 ? 8 : -4;
      for (let x = 0; x < 16; x++) {
        const n = (hash2D(x, y, 107) - 0.5) * 18;
        ctx.fillStyle = rgb(212 + band + n, 184 + band + n * 0.9, 126 + band + n * 0.7);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return finalizeTexture(c, maxAniso);
}

function drawTerracotta(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  paintNoise(ctx, 184, 98, 66, 16, 203);
  ctx.fillStyle = rgb(156, 78, 50);
  ctx.fillRect(0, 4, 16, 1);
  ctx.fillRect(0, 11, 16, 1);
  ctx.fillStyle = rgb(206, 126, 86);
  ctx.fillRect(2, 6, 4, 3);
  ctx.fillRect(10, 6, 4, 3);
  return finalizeTexture(c, maxAniso);
}

function drawSnow(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const n = hash2D(x, y, 307);
      ctx.fillStyle = rgb(228 + n * 24, 240 + n * 14, 250 + n * 5);
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finalizeTexture(c, maxAniso);
}

function drawIce(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const n = hash2D(x, y, 409);
      const streak = (x + y) % 9 === 0 || (x + y) % 9 === 1;
      if (streak && hash2D(x, y, 419) > 0.35) {
        ctx.fillStyle = rgb(216, 244, 255);
      } else {
        ctx.fillStyle = rgb(134 + n * 26, 202 + n * 26, 246 + n * 9);
      }
      ctx.fillRect(x, y, 1, 1);
    }
  }
  ctx.strokeStyle = rgb(188, 232, 255);
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, 15, 15);
  return finalizeTexture(c, maxAniso);
}

function drawBasalt(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const col = x % 4 === 0 ? -14 : 0;
      const n = (hash2D(x, y, 503) - 0.5) * 20;
      ctx.fillStyle = rgb(72 + col + n, 72 + col + n, 82 + col + n);
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finalizeTexture(c, maxAniso);
}

function drawNetherrack(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const n = hash2D(x, y, 541);
      ctx.fillStyle = rgb(104 + n * 48, 36 + n * 22, 34 + n * 20);
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finalizeTexture(c, maxAniso);
}

function drawMagma(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const crack =
        Math.abs(Math.sin(x * 0.72 + y * 0.45)) < 0.25 ||
        Math.abs(Math.cos(x * 0.4 - y * 0.8)) < 0.2;
      const n = hash2D(x, y, 613);
      if (crack) {
        ctx.fillStyle = n > 0.45 ? rgb(255, 198, 52) : rgb(246, 108, 22);
      } else {
        ctx.fillStyle = rgb(62 + n * 28, 30 + n * 16, 26 + n * 12);
      }
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finalizeTexture(c, maxAniso);
}

function drawSlime(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const border = x === 0 || y === 0 || x === 15 || y === 15;
      const core = x >= 4 && x <= 11 && y >= 4 && y <= 11;
      const n = hash2D(x, y, 709);
      if (border) {
        ctx.fillStyle = rgb(118, 212, 82);
      } else if (core) {
        ctx.fillStyle = rgb(86 + n * 28, 186 + n * 32, 62 + n * 22);
      } else {
        ctx.fillStyle = rgb(138 + n * 24, 232 + n * 20, 98 + n * 20);
      }
      ctx.fillRect(x, y, 1, 1);
    }
  }
  // Cute pixel shine
  ctx.fillStyle = rgb(210, 255, 190);
  ctx.fillRect(2, 2, 2, 2);
  ctx.fillRect(5, 5, 2, 1);
  return finalizeTexture(c, maxAniso);
}

function drawCrumble(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  paintNoise(ctx, 168, 152, 134, 24, 811);
  // Dark fracture cracks across block so players read it immediately
  ctx.fillStyle = rgb(72, 58, 48);
  const cracks = [
    [2, 3], [3, 4], [4, 4], [5, 5], [6, 6], [6, 7], [7, 8], [8, 8], [9, 9],
    [10, 7], [11, 6], [12, 5], [13, 5],
    [5, 8], [4, 9], [3, 10], [2, 11],
    [8, 9], [8, 10], [9, 11], [10, 12], [11, 13],
  ];
  for (const [cx, cy] of cracks) {
    ctx.fillRect(cx, cy, 1, 1);
  }
  ctx.strokeStyle = rgb(110, 94, 78);
  ctx.strokeRect(0.5, 0.5, 15, 15);
  return finalizeTexture(c, maxAniso);
}

function drawMoving(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  paintNoise(ctx, 104, 116, 136, 14, 911);
  // Thick gold rim + diagonal chevron stripes signaling mechanical platform
  ctx.fillStyle = rgb(232, 184, 58);
  ctx.fillRect(0, 0, 16, 2);
  ctx.fillRect(0, 14, 16, 2);
  ctx.fillRect(0, 0, 2, 16);
  ctx.fillRect(14, 0, 2, 16);
  ctx.fillStyle = rgb(246, 214, 106);
  for (let i = 3; i < 13; i++) {
    if (i === 6 || i === 9) {
      ctx.fillRect(i, 4, 1, 8);
    }
  }
  ctx.fillStyle = rgb(238, 148, 42);
  ctx.fillRect(4, 6, 2, 4);
  ctx.fillRect(10, 6, 2, 4);
  return finalizeTexture(c, maxAniso);
}

function drawQuartz(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  paintNoise(ctx, 234, 228, 222, 10, 1009);
  ctx.strokeStyle = rgb(202, 194, 188);
  ctx.strokeRect(0.5, 0.5, 15, 15);
  ctx.strokeRect(3.5, 3.5, 9, 9);
  return finalizeTexture(c, maxAniso);
}

function drawObsidian(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const n = hash2D(x, y, 1051);
      if (n > 0.86) {
        ctx.fillStyle = rgb(78, 56, 128);
      } else {
        ctx.fillStyle = rgb(26 + n * 24, 20 + n * 20, 42 + n * 32);
      }
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finalizeTexture(c, maxAniso);
}

function drawEmerald(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  paintNoise(ctx, 32, 186, 98, 14, 1103);
  ctx.strokeStyle = rgb(14, 122, 62);
  ctx.strokeRect(0.5, 0.5, 15, 15);
  ctx.strokeStyle = rgb(118, 242, 162);
  ctx.strokeRect(2.5, 2.5, 11, 11);
  ctx.fillStyle = rgb(172, 255, 198);
  ctx.fillRect(4, 4, 2, 2);
  ctx.fillRect(6, 6, 1, 1);
  return finalizeTexture(c, maxAniso);
}

function drawCheckpoint(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  paintNoise(ctx, 64, 72, 86, 12, 1201);
  // Crisp geometric diamond pad
  ctx.fillStyle = rgb(242, 198, 72);
  ctx.fillRect(0, 0, 16, 2);
  ctx.fillRect(0, 14, 16, 2);
  ctx.fillRect(0, 0, 2, 16);
  ctx.fillRect(14, 0, 2, 16);
  ctx.fillStyle = rgb(44, 204, 134);
  ctx.fillRect(5, 5, 6, 6);
  ctx.fillStyle = rgb(148, 248, 198);
  ctx.fillRect(6, 6, 4, 4);
  return finalizeTexture(c, maxAniso);
}

function drawLog(maxAniso: number, isTop: boolean): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  if (isTop) {
    paintNoise(ctx, 166, 132, 88, 14, 1301);
    ctx.strokeStyle = rgb(94, 68, 42);
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 14, 14);
    ctx.strokeStyle = rgb(138, 102, 62);
    ctx.lineWidth = 1;
    ctx.strokeRect(4.5, 4.5, 7, 7);
  } else {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const bark = x % 3 === 0 ? -18 : 0;
        const n = (hash2D(x, y, 1307) - 0.5) * 20;
        ctx.fillStyle = rgb(104 + bark + n, 76 + bark + n * 0.8, 46 + bark + n * 0.6);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return finalizeTexture(c, maxAniso);
}

function drawLeaves(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const n = hash2D(x, y, 1409);
      const dark = hash2D(x, y, 1423) < 0.25;
      ctx.fillStyle = dark
        ? rgb(36, 98, 34)
        : rgb(56 + n * 38, 136 + n * 48, 44 + n * 24);
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finalizeTexture(c, maxAniso);
}

function drawCactus(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const rib = x % 4 === 0 ? -24 : 0;
      const n = (hash2D(x, y, 1511) - 0.5) * 16;
      ctx.fillStyle = rgb(52 + rib + n, 128 + rib + n, 48 + rib + n);
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finalizeTexture(c, maxAniso);
}

function drawGold(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  paintNoise(ctx, 236, 188, 46, 14, 1601);
  ctx.strokeStyle = rgb(186, 132, 22);
  ctx.strokeRect(0.5, 0.5, 15, 15);
  ctx.fillStyle = rgb(255, 240, 154);
  ctx.fillRect(2, 2, 5, 2);
  ctx.fillRect(2, 4, 2, 3);
  return finalizeTexture(c, maxAniso);
}

function drawLantern(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas();
  ctx.fillStyle = rgb(255, 224, 136);
  ctx.fillRect(0, 0, 16, 16);
  ctx.fillStyle = rgb(255, 178, 64);
  ctx.fillRect(0, 0, 16, 2);
  ctx.fillRect(0, 14, 16, 2);
  ctx.strokeStyle = rgb(58, 46, 42);
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 14, 14);
  return finalizeTexture(c, maxAniso);
}

function buildNormalMapFromCanvas(
  albedoCanvas: HTMLCanvasElement,
  strength = 2.1
): THREE.CanvasTexture {
  const srcW = albedoCanvas.width;
  const srcH = albedoCanvas.height;
  const srcCtx = albedoCanvas.getContext('2d')!;
  const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;

  // Upscale heightfield 2x (32x32) with subtle chamfer between neighboring pixel cells for crisp voxel bevels
  const dstW = srcW * 2;
  const dstH = srcH * 2;
  const height = new Float32Array(dstW * dstH);

  const sampleLum = (sx: number, sy: number): number => {
    const wx = ((sx % srcW) + srcW) % srcW;
    const wy = ((sy % srcH) + srcH) % srcH;
    const idx = (wy * srcW + wx) * 4;
    return (0.299 * srcData[idx] + 0.587 * srcData[idx + 1] + 0.114 * srcData[idx + 2]) / 255;
  };

  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const sx = x >> 1;
      const sy = y >> 1;
      const ox = x & 1 ? 1 : -1;
      const oy = y & 1 ? 1 : -1;
      const center = sampleLum(sx, sy);
      const nx = sampleLum(sx + ox, sy);
      const ny = sampleLum(sx, sy + oy);
      height[y * dstW + x] = center * 0.72 + nx * 0.14 + ny * 0.14;
    }
  }

  const [nCanvas, nCtx] = makeCanvas(dstW);
  const img = nCtx.createImageData(dstW, dstH);
  const out = img.data;

  const hAt = (x: number, y: number): number => {
    const wx = ((x % dstW) + dstW) % dstW;
    const wy = ((y % dstH) + dstH) % dstH;
    return height[wy * dstW + wx];
  };

  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const tl = hAt(x - 1, y - 1);
      const t = hAt(x, y - 1);
      const tr = hAt(x + 1, y - 1);
      const l = hAt(x - 1, y);
      const r = hAt(x + 1, y);
      const bl = hAt(x - 1, y + 1);
      const b = hAt(x, y + 1);
      const br = hAt(x + 1, y + 1);

      const dx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dy = bl + 2 * b + br - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny = -dy * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;

      const p = (y * dstW + x) * 4;
      out[p] = clampByte((nx * 0.5 + 0.5) * 255);
      out[p + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      out[p + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      out[p + 3] = 255;
    }
  }

  nCtx.putImageData(img, 0, 0);
  const normalTex = new THREE.CanvasTexture(nCanvas);
  normalTex.colorSpace = THREE.NoColorSpace;
  normalTex.magFilter = THREE.LinearFilter;
  normalTex.minFilter = THREE.LinearMipmapLinearFilter;
  normalTex.generateMipmaps = true;
  normalTex.wrapS = THREE.RepeatWrapping;
  normalTex.wrapT = THREE.RepeatWrapping;
  normalTex.needsUpdate = true;
  return normalTex;
}

export interface VoxelMaterialLibrary {
  getMaterial(kind: BlockKind): THREE.Material | THREE.Material[];
  textures: THREE.Texture[];
  dispose(): void;
}

export function createVoxelMaterialLibrary(
  maxAniso: number,
  shadersEnabled = false
): VoxelMaterialLibrary {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];
  const normalMapCache = new Map<THREE.CanvasTexture, { tex: THREE.CanvasTexture; strength: number }>();

  const trackTex = (t: THREE.CanvasTexture): THREE.CanvasTexture => {
    textures.push(t);
    return t;
  };

  const getNormalFor = (albedo: THREE.CanvasTexture, strength = 2.2): THREE.CanvasTexture | undefined => {
    if (!shadersEnabled) return undefined;
    const cached = normalMapCache.get(albedo);
    if (cached) return cached.tex;
    const canvas = albedo.image as HTMLCanvasElement;
    const nTex = buildNormalMapFromCanvas(canvas, strength);
    textures.push(nTex);
    normalMapCache.set(albedo, { tex: nTex, strength });
    return nTex;
  };

  const trackMat = <T extends THREE.Material>(m: T): T => {
    m.side = THREE.FrontSide;
    if (shadersEnabled && m instanceof THREE.MeshStandardMaterial) {
      m.envMapIntensity = Math.max(m.envMapIntensity, 1.25);
      if (m.map instanceof THREE.CanvasTexture && !m.normalMap) {
        const nTex = getNormalFor(m.map, 2.2);
        if (nTex) {
          m.normalMap = nTex;
          m.normalScale = new THREE.Vector2(0.75, 0.75);
        }
      }
    }
    materials.push(m);
    return m;
  };

  const grassTop = trackTex(drawGrassTop(maxAniso));
  const grassSide = trackTex(drawGrassSide(maxAniso));
  const dirt = trackTex(drawDirt(maxAniso));
  const planks = trackTex(drawPlanks(maxAniso));
  const stone = trackTex(drawStone(maxAniso));
  const sandstoneTop = trackTex(drawSandstone(maxAniso, true));
  const sandstoneSide = trackTex(drawSandstone(maxAniso, false));
  const terracotta = trackTex(drawTerracotta(maxAniso));
  const snow = trackTex(drawSnow(maxAniso));
  const ice = trackTex(drawIce(maxAniso));
  const basalt = trackTex(drawBasalt(maxAniso));
  const netherrack = trackTex(drawNetherrack(maxAniso));
  const magma = trackTex(drawMagma(maxAniso));
  const slime = trackTex(drawSlime(maxAniso));
  const crumble = trackTex(drawCrumble(maxAniso));
  const moving = trackTex(drawMoving(maxAniso));
  const quartz = trackTex(drawQuartz(maxAniso));
  const obsidian = trackTex(drawObsidian(maxAniso));
  const emerald = trackTex(drawEmerald(maxAniso));
  const checkpoint = trackTex(drawCheckpoint(maxAniso));
  const logTop = trackTex(drawLog(maxAniso, true));
  const logSide = trackTex(drawLog(maxAniso, false));
  const leaves = trackTex(drawLeaves(maxAniso));
  const cactus = trackTex(drawCactus(maxAniso));
  const gold = trackTex(drawGold(maxAniso));
  const lantern = trackTex(drawLantern(maxAniso));

  const grassSideMat = trackMat(new THREE.MeshStandardMaterial({ map: grassSide, roughness: 0.9, metalness: 0.0 }));
  const grassTopMat = trackMat(new THREE.MeshStandardMaterial({ map: grassTop, roughness: 0.88, metalness: 0.0 }));
  const dirtMat = trackMat(new THREE.MeshStandardMaterial({ map: dirt, roughness: 0.95, metalness: 0.0 }));
  const sandstoneTopMat = trackMat(new THREE.MeshStandardMaterial({ map: sandstoneTop, roughness: 0.88, metalness: 0.0 }));
  const sandstoneSideMat = trackMat(new THREE.MeshStandardMaterial({ map: sandstoneSide, roughness: 0.9, metalness: 0.0 }));
  const logTopMat = trackMat(new THREE.MeshStandardMaterial({ map: logTop, roughness: 0.86, metalness: 0.0 }));
  const logSideMat = trackMat(new THREE.MeshStandardMaterial({ map: logSide, roughness: 0.92, metalness: 0.0 }));

  const map: Record<BlockKind, THREE.Material | THREE.Material[]> = {
    grass: [grassSideMat, grassSideMat, grassTopMat, dirtMat, grassSideMat, grassSideMat],
    dirt: dirtMat,
    planks: trackMat(
      new THREE.MeshStandardMaterial({
        map: planks,
        roughness: shadersEnabled ? 0.68 : 0.8,
        metalness: 0.0,
        normalScale: shadersEnabled ? new THREE.Vector2(0.95, 0.95) : undefined,
      })
    ),
    stone: trackMat(
      new THREE.MeshStandardMaterial({
        map: stone,
        roughness: shadersEnabled ? 0.72 : 0.85,
        metalness: shadersEnabled ? 0.08 : 0.05,
        normalScale: shadersEnabled ? new THREE.Vector2(1.05, 1.05) : undefined,
      })
    ),
    sandstone: [
      sandstoneSideMat,
      sandstoneSideMat,
      sandstoneTopMat,
      sandstoneTopMat,
      sandstoneSideMat,
      sandstoneSideMat,
    ],
    terracotta: trackMat(new THREE.MeshStandardMaterial({ map: terracotta, roughness: 0.84, metalness: 0.0 })),
    snow: trackMat(new THREE.MeshStandardMaterial({ map: snow, roughness: shadersEnabled ? 0.56 : 0.72, metalness: 0.02 })),
    ice: trackMat(
      shadersEnabled
        ? new THREE.MeshPhysicalMaterial({
            map: ice,
            normalMap: getNormalFor(ice, 1.6),
            normalScale: new THREE.Vector2(0.55, 0.55),
            roughness: 0.05,
            metalness: 0.14,
            clearcoat: 1.0,
            clearcoatRoughness: 0.05,
            ior: 1.33,
            envMapIntensity: 2.1,
            transparent: true,
            opacity: 0.9,
          })
        : new THREE.MeshStandardMaterial({
            map: ice,
            roughness: 0.14,
            metalness: 0.12,
            envMapIntensity: 1.25,
            transparent: true,
            opacity: 0.9,
          })
    ),
    basalt: trackMat(
      new THREE.MeshStandardMaterial({
        map: basalt,
        roughness: shadersEnabled ? 0.7 : 0.88,
        metalness: shadersEnabled ? 0.14 : 0.08,
        normalScale: shadersEnabled ? new THREE.Vector2(1.1, 1.1) : undefined,
      })
    ),
    netherrack: trackMat(new THREE.MeshStandardMaterial({ map: netherrack, roughness: 0.92, metalness: 0.0 })),
    magma: trackMat(
      new THREE.MeshStandardMaterial({
        map: magma,
        emissive: new THREE.Color(0xff5a12),
        emissiveMap: magma,
        emissiveIntensity: shadersEnabled ? 0.98 : 0.95,
        roughness: shadersEnabled ? 0.62 : 0.78,
        metalness: 0.05,
        normalScale: shadersEnabled ? new THREE.Vector2(1.2, 1.2) : undefined,
      })
    ),
    slime: trackMat(
      shadersEnabled
        ? new THREE.MeshPhysicalMaterial({
            map: slime,
            normalMap: getNormalFor(slime, 1.8),
            normalScale: new THREE.Vector2(0.6, 0.6),
            roughness: 0.12,
            metalness: 0.02,
            clearcoat: 1.0,
            clearcoatRoughness: 0.06,
            envMapIntensity: 1.65,
            transparent: true,
            opacity: 0.92,
          })
        : new THREE.MeshStandardMaterial({
            map: slime,
            roughness: 0.24,
            metalness: 0.02,
            envMapIntensity: 1.15,
            transparent: true,
            opacity: 0.92,
          })
    ),
    crumble: trackMat(
      new THREE.MeshStandardMaterial({
        map: crumble,
        roughness: 0.94,
        metalness: 0.0,
        normalScale: shadersEnabled ? new THREE.Vector2(1.15, 1.15) : undefined,
      })
    ),
    moving: trackMat(
      new THREE.MeshStandardMaterial({
        map: moving,
        roughness: shadersEnabled ? 0.28 : 0.42,
        metalness: shadersEnabled ? 0.7 : 0.55,
      })
    ),
    quartz: trackMat(
      shadersEnabled
        ? new THREE.MeshPhysicalMaterial({
            map: quartz,
            normalMap: getNormalFor(quartz, 2.0),
            normalScale: new THREE.Vector2(0.75, 0.75),
            roughness: 0.2,
            metalness: 0.08,
            clearcoat: 0.92,
            clearcoatRoughness: 0.1,
            envMapIntensity: 1.7,
          })
        : new THREE.MeshStandardMaterial({ map: quartz, roughness: 0.58, metalness: 0.08 })
    ),
    obsidian: trackMat(
      shadersEnabled
        ? new THREE.MeshPhysicalMaterial({
            map: obsidian,
            normalMap: getNormalFor(obsidian, 2.3),
            normalScale: new THREE.Vector2(0.9, 0.9),
            roughness: 0.16,
            metalness: 0.42,
            clearcoat: 0.85,
            clearcoatRoughness: 0.12,
            envMapIntensity: 1.75,
          })
        : new THREE.MeshStandardMaterial({ map: obsidian, roughness: 0.32, metalness: 0.35 })
    ),
    emerald: trackMat(
      shadersEnabled
        ? new THREE.MeshPhysicalMaterial({
            map: emerald,
            normalMap: getNormalFor(emerald, 2.4),
            normalScale: new THREE.Vector2(0.85, 0.85),
            roughness: 0.14,
            metalness: 0.45,
            clearcoat: 0.9,
            clearcoatRoughness: 0.08,
            emissive: new THREE.Color(0x0b5e30),
            emissiveIntensity: 0.3,
            envMapIntensity: 1.85,
          })
        : new THREE.MeshStandardMaterial({
            map: emerald,
            roughness: 0.26,
            metalness: 0.45,
            emissive: new THREE.Color(0x0b5e30),
            emissiveIntensity: 0.25,
          })
    ),
    checkpoint: trackMat(
      new THREE.MeshStandardMaterial({
        map: checkpoint,
        roughness: shadersEnabled ? 0.26 : 0.38,
        metalness: shadersEnabled ? 0.52 : 0.4,
        emissive: new THREE.Color(shadersEnabled ? 0x1e5c45 : 0x000000),
        emissiveIntensity: shadersEnabled ? 0.22 : 0,
      })
    ),
    log: [logSideMat, logSideMat, logTopMat, logTopMat, logSideMat, logSideMat],
    leaves: trackMat(new THREE.MeshStandardMaterial({ map: leaves, roughness: 0.9, metalness: 0.0 })),
    cactus: trackMat(new THREE.MeshStandardMaterial({ map: cactus, roughness: 0.85, metalness: 0.0 })),
    gold: trackMat(
      shadersEnabled
        ? new THREE.MeshPhysicalMaterial({
            map: gold,
            normalMap: getNormalFor(gold, 2.1),
            normalScale: new THREE.Vector2(0.7, 0.7),
            roughness: 0.15,
            metalness: 0.9,
            clearcoat: 0.72,
            clearcoatRoughness: 0.1,
            envMapIntensity: 1.95,
          })
        : new THREE.MeshStandardMaterial({
            map: gold,
            roughness: 0.28,
            metalness: 0.8,
          })
    ),
    lantern: trackMat(
      new THREE.MeshStandardMaterial({
        map: lantern,
        emissive: new THREE.Color(0xffb84a),
        emissiveIntensity: shadersEnabled ? 0.96 : 1.05,
        roughness: 0.38,
      })
    ),
  };

  return {
    getMaterial(kind: BlockKind) {
      return map[kind];
    },
    textures,
    dispose() {
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
