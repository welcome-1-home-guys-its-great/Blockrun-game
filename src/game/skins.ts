/**
 * Restores the exact plain default 64×64 skin from the provided Emotecraft HTML rig.
 * All preset skins, preset capes, and generated cosmetics have been removed so users
 * start with a clean default skin and can upload their own custom skin/cape PNGs.
 */
export function paintDefaultSkin(): HTMLCanvasElement {
  const sk = document.createElement('canvas');
  sk.width = 64;
  sk.height = 64;
  const sx = sk.getContext('2d')!;
  sx.imageSmoothingEnabled = false;

  // Exact base pixels from the original provided HTML rig
  const fills: [string, number, number, number, number][] = [
    ['#b98a6c', 0, 0, 64, 64],
    ['#4a3222', 8, 0, 8, 8],
    ['#4a3222', 0, 8, 8, 3],
    ['#4a3222', 16, 8, 8, 3],
    ['#4a3222', 24, 8, 8, 8],
    ['#4a3222', 8, 8, 8, 2],
    ['#2f8f8f', 16, 16, 24, 16],
    ['#2f8f8f', 40, 16, 16, 8],
    ['#2f8f8f', 32, 48, 16, 8],
    ['#3d4690', 0, 16, 16, 16],
    ['#3d4690', 16, 48, 16, 16],
    ['#ffffff', 9, 12, 1, 1],
    ['#4a5fa8', 10, 12, 1, 1],
    ['#4a5fa8', 13, 12, 1, 1],
    ['#ffffff', 14, 12, 1, 1],
    ['#6b4634', 10, 14, 4, 1],
  ];
  for (const [color, x, y, w, h] of fills) {
    sx.fillStyle = color;
    sx.fillRect(x, y, w, h);
  }

  // Clear all overlay & unused UV regions cleanly
  const clears: [number, number, number, number][] = [
    [32, 0, 32, 16],
    [0, 32, 56, 16],
    [0, 48, 16, 16],
    [48, 48, 16, 16],
    [0, 0, 8, 8],
    [24, 0, 8, 8],
  ];
  for (const [x, y, w, h] of clears) {
    sx.clearRect(x, y, w, h);
  }

  // Eye markup pixels from the original provided HTML (only active if user turns on Fresh Moves Eyes)
  const eyeMarkup: [string, number, number, number, number][] = [
    ['#b98a6c', 4, 2, 4, 1],
    ['#ffffff', 4, 3, 1, 1],
    ['#222233', 5, 3, 2, 1],
    ['#ffffff', 7, 3, 1, 1],
  ];
  for (const [color, x, y, w, h] of eyeMarkup) {
    sx.fillStyle = color;
    sx.fillRect(x, y, w, h);
  }

  return sk;
}

/**
 * Recolors the exact plain default 64×64 Emotecraft UV layout so Cops, BedFights bots,
 * and CPU/multiplayer avatars share the identical player rig geometry and UVs.
 */
export function paintRoleSkin(options: {
  skinTone?: string;
  hairColor: string;
  shirtColor: string;
  pantsColor: string;
  eyeColor?: string;
  badgeColor?: string;
}): HTMLCanvasElement {
  const sk = document.createElement('canvas');
  sk.width = 64;
  sk.height = 64;
  const sx = sk.getContext('2d')!;
  sx.imageSmoothingEnabled = false;

  const skin = options.skinTone ?? '#b98a6c';
  const eye = options.eyeColor ?? '#4a5fa8';

  const fills: [string, number, number, number, number][] = [
    [skin, 0, 0, 64, 64],
    [options.hairColor, 8, 0, 8, 8],
    [options.hairColor, 0, 8, 8, 3],
    [options.hairColor, 16, 8, 8, 3],
    [options.hairColor, 24, 8, 8, 8],
    [options.hairColor, 8, 8, 8, 2],
    [options.shirtColor, 16, 16, 24, 16],
    [options.shirtColor, 40, 16, 16, 8],
    [options.shirtColor, 32, 48, 16, 8],
    [options.pantsColor, 0, 16, 16, 16],
    [options.pantsColor, 16, 48, 16, 16],
    ['#ffffff', 9, 12, 1, 1],
    [eye, 10, 12, 1, 1],
    [eye, 13, 12, 1, 1],
    ['#ffffff', 14, 12, 1, 1],
    ['#6b4634', 10, 14, 4, 1],
  ];
  for (const [color, x, y, w, h] of fills) {
    sx.fillStyle = color;
    sx.fillRect(x, y, w, h);
  }

  // Optional badge pixel on front torso (for Max Security Cops)
  if (options.badgeColor) {
    sx.fillStyle = options.badgeColor;
    sx.fillRect(25, 22, 1, 1);
  }

  const clears: [number, number, number, number][] = [
    [32, 0, 32, 16],
    [0, 32, 56, 16],
    [0, 48, 16, 16],
    [48, 48, 16, 16],
    [0, 0, 8, 8],
    [24, 0, 8, 8],
  ];
  for (const [x, y, w, h] of clears) {
    sx.clearRect(x, y, w, h);
  }

  return sk;
}

/** Generate a crisp pixelated front-face preview data URL for a 64×64 skin canvas */
export function renderSkinPreviewDataUrl(canvas: HTMLCanvasElement): string {
  const prev = document.createElement('canvas');
  prev.width = 48;
  prev.height = 48;
  const ctx = prev.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, 8, 8, 8, 8, 4, 4, 40, 40);
  ctx.drawImage(canvas, 40, 8, 8, 8, 2, 2, 44, 44);
  return prev.toDataURL();
}
