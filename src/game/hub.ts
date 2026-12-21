import {
  BIOMES,
  type BiomeConfig,
  type BlockInstanceData,
  type BlockKind,
  type PortalId,
  type StarInstanceData,
} from './types';
import type { DecorSpec } from './generator';
import type { VoxelCell } from './models';

export interface PortalZone {
  id: PortalId;
  title: string;
  subtitle: string;
  color: number;
  x: number;
  y: number;
  z: number;
  halfW: number;
  halfH: number;
  halfD: number;
  labelX: number;
  labelY: number;
  labelZ: number;
  rotY?: number;
}

export interface HubStructure {
  blocks: BlockInstanceData[];
  stars: StarInstanceData[];
  decors: DecorSpec[];
  portals: PortalZone[];
  archCells: { x: number; y: number; z: number; rotY?: number; cells: VoxelCell[] }[];
  spawnPos: { x: number; y: number; z: number };
  leaderboardLabelPos: { x: number; y: number; z: number };
  computerPos: { x: number; y: number; z: number };
  computerLabelPos: { x: number; y: number; z: number };
}

function getBiomeById(id: BiomeConfig['id']): BiomeConfig {
  return BIOMES.find((b) => b.id === id) ?? BIOMES[0];
}

/**
 * Generates an expanded Hypixel-style Sky Lobby Hub (44×44 central courtyard + grand wings):
 * - North Promenade: Custom Seed, Play Obby, Hard Obby
 * - West Arcade Wing: Don't Splash, Don't Slip, Prison Escape
 * - East BedFights Pavilion: Solo (1v1), Duo (2v2), Triplet (3v3), 4v4v4 (3-Team!)
 * - South Plaza: Leaderboard Monument (West) & Gorilla Tag 3D CRT Computer Terminal (East)
 */
export function generateHubWorld(): HubStructure {
  const blocks: BlockInstanceData[] = [];
  const stars: StarInstanceData[] = [];
  const decors: DecorSpec[] = [];
  const portals: PortalZone[] = [];
  const archCells: { x: number; y: number; z: number; rotY?: number; cells: VoxelCell[] }[] = [];

  const meadow = getBiomeById('meadow');
  const glacier = getBiomeById('glacier');
  const nether = getBiomeById('nether');
  const citadel = getBiomeById('citadel');

  let nextBlockId = 100000;
  let nextStarId = 100000;

  const pushBox = (
    kind: BlockKind,
    cx: number,
    topY: number,
    cz: number,
    w: number,
    d: number,
    h = 1,
    extra?: Partial<BlockInstanceData>
  ) => {
    blocks.push({
      id: nextBlockId++,
      stageIndex: 0,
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
      baseX: cx,
      baseY: topY - h * 0.5,
      baseZ: cz,
      vx: 0,
      vy: 0,
      vz: 0,
      crumbleState: 'idle',
      crumbleTimer: 0,
    });
  };

  // --- 1. GRAND COURTYARD PLAZA (42×42 grass base + tiered island underside) ---
  pushBox('grass', 0, 0, 0, 42, 42, 1);
  pushBox('dirt', 0, -1, 0, 36, 36, 1, { isSolid: false });
  pushBox('stone', 0, -2, 0, 28, 28, 1, { isSolid: false });
  pushBox('basalt', 0, -3, 0, 18, 18, 1, { isSolid: false });

  // Grand stone crossroads walkways
  pushBox('stone', 0, 0.04, 0, 6, 42, 0.12, { isSolid: false });
  pushBox('stone', 0, 0.04, 0, 42, 6, 0.12, { isSolid: false });

  // Central Quartz Sky Fountain Plaza
  pushBox('quartz', 0, 0.08, 0, 10, 10, 0.16, { isSolid: false });
  pushBox('ice', 0, 0.14, 0, 5.2, 5.2, 0.2, { isSolid: false, isSlippery: false });
  pushBox('quartz', 0, 1.0, 0, 1.6, 1.6, 1);
  pushBox('emerald', 0, 2.0, 0, 1.1, 1.1, 1);
  pushBox('lantern', 0, 3.0, 0, 0.9, 0.9, 1);
  stars.push({
    id: nextStarId++,
    stageIndex: 0,
    x: 0,
    y: 4.1,
    z: 0,
    collected: false,
    baseY: 4.1,
    phase: 0,
  });

  // 4 Quartz Corner Lantern Pillars around the Central Plaza
  for (const sx of [-5.5, 5.5]) {
    for (const sz of [-5.5, 5.5]) {
      pushBox('quartz', sx, 1, sz, 1, 1, 1);
      pushBox('gold', sx, 2, sz, 0.85, 0.85, 1);
      pushBox('lantern', sx, 3, sz, 0.9, 0.9, 1);
    }
  }

  // --- NORTH OBBY PROMENADE (spans z = -29 to -21) ---
  pushBox('stone', 0, 0, -25, 28, 8, 1);
  pushBox('dirt', 0, -1, -25, 24, 6, 1, { isSolid: false });
  pushBox('stone', 0, -2, -25, 18, 4, 1, { isSolid: false });
  pushBox('quartz', 0, 0.8, -21.5, 6, 1.5, 0.8);

  // --- SOUTH SPAWN OVERLOOK TERRACE ---
  pushBox('quartz', 0, 0, 21.5, 14, 5, 1);
  pushBox('stone', 0, -1, 21.5, 11, 4, 1, { isSolid: false });
  pushBox('lantern', -6, 2, 23, 1, 1, 2);
  pushBox('lantern', 6, 2, 23, 1, 1, 2);

  // --- WEST MINIGAME ARCADE WING (x = -26 to -21, z = -14..14) ---
  pushBox('stone', -24, 0, 0, 9, 28, 1);
  pushBox('dirt', -24, -1, 0, 7, 24, 1, { isSolid: false });
  pushBox('stone', -24, -2, 0, 5, 18, 1, { isSolid: false });

  // --- EAST BEDFIGHTS PAVILION (wide terrace x = 21 to 29, z = -19..19) ---
  pushBox('stone', 25, 0, 0, 10, 38, 1);
  pushBox('dirt', 25, -1, 0, 8, 34, 1, { isSolid: false });
  pushBox('stone', 25, -2, 0, 6, 28, 1, { isSolid: false });
  pushBox('terracotta', 21.5, 0.06, 0, 2, 34, 0.12, { isSolid: false });

  // Outer plaza corner stone pillars & lanterns
  const outerCorners: [number, number][] = [
    [-19.5, 19.5],
    [19.5, 19.5],
    [-19.5, -19.5],
    [19.5, -19.5],
  ];
  for (const [cx, cz] of outerCorners) {
    pushBox('stone', cx, 1, cz, 1.5, 1.5, 1);
    pushBox('quartz', cx, 2, cz, 1.2, 1.2, 1);
    pushBox('lantern', cx, 3, cz, 1, 1, 1);
  }

  // Avenue lamps along North/South walkway
  for (const az of [13, -10, -17]) {
    pushBox('stone', -4.2, 1, az, 1, 1, 1);
    pushBox('lantern', -4.2, 2, az, 1, 1, 1);
    pushBox('stone', 4.2, 1, az, 1, 1, 1);
    pushBox('lantern', 4.2, 2, az, 1, 1, 1);
  }

  // --- STATS / LEADERBOARD MONUMENT (South-West Plaza) ---
  pushBox('quartz', -10, 1, 11, 3.5, 1.2, 1);
  pushBox('obsidian', -10, 2, 11, 3.5, 1.2, 1);
  pushBox('gold', -10, 3, 11, 3.5, 1.2, 1);
  pushBox('lantern', -11.4, 4, 11, 1, 1, 1);
  pushBox('lantern', -8.6, 4, 11, 1, 1, 1);

  // --- COMPUTER TERMINAL PLAZA (South-East Plaza — 3D CRT monitor rendered by ComputerTerminal3D!) ---
  pushBox('quartz', 10, 0.08, 12.2, 7.2, 6.2, 0.16, { isSolid: false });
  pushBox('lantern', 6.8, 1.8, 10.2, 0.7, 0.7, 1.8);
  pushBox('lantern', 13.2, 1.8, 10.2, 0.7, 0.7, 1.8);
  // Solid collider block matching the 3D desk footprint so players don't walk through the desk
  pushBox('planks', 10, 1.0, 10.8, 4.4, 2.2, 1.0, { isSolid: true });

  // --- PORTAL ARCH BUILDER ---
  const buildPortalArch = (
    id: PortalId,
    title: string,
    subtitle: string,
    color: number,
    px: number,
    pz: number,
    pillarKind: BlockKind,
    crownKind: BlockKind,
    accentKind: BlockKind,
    rotY = 0
  ) => {
    const isSide = Math.abs(Math.sin(rotY)) > 0.5;
    pushBox(pillarKind, px, 1, pz, isSide ? 3 : 5, isSide ? 5 : 3, 1);

    const cells: VoxelCell[] = [];
    for (let y = 0; y <= 4; y++) {
      const k = y === 2 ? accentKind : pillarKind;
      cells.push({ x: -2, y, z: 0, kind: k });
      cells.push({ x: 2, y, z: 0, kind: k });
    }
    for (let x = -2; x <= 2; x++) {
      cells.push({ x, y: 5, z: 0, kind: x === 0 ? accentKind : crownKind });
    }
    cells.push({ x: -1, y: 6, z: 0, kind: crownKind });
    cells.push({ x: 0, y: 6, z: 0, kind: accentKind });
    cells.push({ x: 1, y: 6, z: 0, kind: crownKind });
    cells.push({ x: -2, y: 6, z: 0, kind: 'lantern' });
    cells.push({ x: 2, y: 6, z: 0, kind: 'lantern' });

    archCells.push({ x: px, y: 1.5, z: pz, rotY, cells });

    portals.push({
      id,
      title,
      subtitle,
      color,
      x: px,
      y: 3.5,
      z: pz,
      halfW: isSide ? 0.95 : 1.5,
      halfH: 2.5,
      halfD: isSide ? 1.5 : 0.95,
      labelX: px,
      labelY: 8.85,
      labelZ: pz,
      rotY,
    });
  };

  // North Obby Portals
  buildPortalArch('seed', 'CUSTOM SEED', 'Pick or randomize seed', 0x38bdf8, -9, -25.5, 'quartz', 'ice', 'emerald');
  buildPortalArch('normal', 'PLAY OBBY', 'Normal random course', 0x10b981, 0, -25.5, 'quartz', 'emerald', 'gold');
  buildPortalArch('hard', 'HARD OBBY', 'Tight jumps & hazards', 0xf97316, 9, -25.5, 'obsidian', 'netherrack', 'gold');

  // West Minigames Wing
  buildPortalArch('splash', "DON'T SPLASH", 'Poolrooms · Find 3 Valves', 0x06b6d4, -24, -9, 'quartz', 'ice', 'gold', Math.PI / 2);
  buildPortalArch('slip', "DON'T SLIP", 'Iron Bars · Water Monster', 0xf43f5e, -24, 0, 'basalt', 'obsidian', 'lantern', Math.PI / 2);
  buildPortalArch('prison', 'PRISON ESCAPE', 'Max Security Escape', 0xfacc15, -24, 9, 'stone', 'obsidian', 'gold', Math.PI / 2);

  // East BedFights Pavilion — 4 dedicated modes!
  buildPortalArch('bedfights_solo', 'BEDFIGHTS SOLO', '1v1 · Break Red Bed', 0xef4444, 25, -13.5, 'quartz', 'terracotta', 'gold', -Math.PI / 2);
  buildPortalArch('bedfights_duo', 'BEDFIGHTS DUO', '2v2 · Team Bridge Fight', 0xf97316, 25, -4.5, 'quartz', 'gold', 'terracotta', -Math.PI / 2);
  buildPortalArch('bedfights_triplet', 'BEDFIGHTS TRIPLET', '3v3 · Big Bridge Battle', 0xa855f7, 25, 4.5, 'obsidian', 'quartz', 'terracotta', -Math.PI / 2);
  buildPortalArch('bedfights_4v4v4', 'BEDFIGHTS 4v4v4', '3 Teams · Blue/Red/Green', 0x22c55e, 25, 13.5, 'quartz', 'emerald', 'gold', -Math.PI / 2);

  // --- WARM-UP LOBBY PARKOUR TOWER (North-West Corner Terrace) ---
  pushBox('emerald', -14, 1, -13, 2.5, 2.5, 1);
  pushBox('slime', -17, 1, -17, 2.5, 2.5, 1, { isBounce: true });
  pushBox('quartz', -17, 4, -23, 3.2, 3.2, 1);
  pushBox('gold', -14, 5, -26, 2.5, 2.5, 1);
  pushBox('emerald', -16, 7, -30, 3.5, 3.5, 1);
  pushBox('lantern', -17, 8, -31, 1, 1, 1);
  stars.push({
    id: nextStarId++,
    stageIndex: 0,
    x: -16,
    y: 8.5,
    z: -30,
    collected: false,
    baseY: 8.5,
    phase: 1.7,
  });

  // --- NATURAL PERIMETER DECOR ---
  decors.push(
    { kind: 'tree', x: -14, y: 0.5, z: -6, biome: meadow, stageIndex: 0 },
    { kind: 'tree', x: -14, y: 0.5, z: 6, biome: meadow, stageIndex: 0 },
    { kind: 'tree', x: 14, y: 0.5, z: -9, biome: meadow, stageIndex: 0 },
    { kind: 'tree', x: 14, y: 0.5, z: 3, biome: meadow, stageIndex: 0 },
    { kind: 'tree', x: -14, y: 0.5, z: 16, biome: meadow, stageIndex: 0 },
    { kind: 'tree', x: 16, y: 0.5, z: 16, biome: meadow, stageIndex: 0 },
    { kind: 'pillar', x: -13.5, y: 0.5, z: -25.5, biome: glacier, stageIndex: 0 },
    { kind: 'pillar', x: 13.5, y: 0.5, z: -25.5, biome: nether, stageIndex: 0 },
    { kind: 'lantern', x: -6, y: 0.5, z: 20, biome: meadow, stageIndex: 0 },
    { kind: 'lantern', x: 6, y: 0.5, z: 20, biome: meadow, stageIndex: 0 }
  );

  // Grand encircling floating sky islands
  decors.push(
    { kind: 'floatingIsland', x: -38, y: 5, z: -26, biome: glacier, stageIndex: 0 },
    { kind: 'floatingIsland', x: 42, y: 6, z: -28, biome: nether, stageIndex: 0 },
    { kind: 'floatingIsland', x: -30, y: 8, z: -50, biome: citadel, stageIndex: 0 },
    { kind: 'floatingIsland', x: 30, y: 9, z: -52, biome: meadow, stageIndex: 0 },
    { kind: 'floatingIsland', x: -40, y: -1, z: 18, biome: meadow, stageIndex: 0 },
    { kind: 'floatingIsland', x: 40, y: 1, z: 20, biome: citadel, stageIndex: 0 },
    { kind: 'floatingIsland', x: 0, y: 10, z: -56, biome: glacier, stageIndex: 0 }
  );

  return {
    blocks,
    stars,
    decors,
    portals,
    archCells,
    spawnPos: { x: 0, y: 0.1, z: 17.5 },
    leaderboardLabelPos: { x: -10, y: 4.5, z: 11 },
    computerPos: { x: 10, y: 0, z: 10.8 },
    computerLabelPos: { x: 10, y: 4.2, z: 10.8 },
  };
}
