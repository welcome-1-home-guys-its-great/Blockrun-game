// Deterministic seeded PRNG (Mulberry32) with string hashing

export class SeededRng {
  private state: number;

  constructor(seed: string | number) {
    this.state = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
    if (this.state === 0) this.state = 0x6d2b79f5;
  }

  /** Returns a float in [0, 1) */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns a float in [min, max) */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Returns an integer in [min, max] inclusive */
  int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }

  /** Returns true with given probability [0, 1] */
  chance(probability: number): boolean {
    return this.next() < probability;
  }

  /** Picks a random element from a non-empty array */
  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }
}

export function hashSeed(input: string): number {
  const cleaned = input.trim().toLowerCase() || 'blockrun';
  let h = 2166136261 >>> 0;
  for (let i = 0; i < cleaned.length; i++) {
    h ^= cleaned.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const ADJECTIVES = [
  'emerald',
  'copper',
  'frost',
  'amber',
  'cinder',
  'quartz',
  'mossy',
  'cobalt',
  'obsidian',
  'birch',
  'prism',
  'slate',
  'golden',
  'cedar',
  'crimson',
  'spruce',
  'sand',
  'glacier',
];

const NOUNS = [
  'sky',
  'ridge',
  'spire',
  'trail',
  'bridge',
  'vault',
  'peaks',
  'mesa',
  'isle',
  'drift',
  'arch',
  'steps',
  'tower',
  'basin',
  'cliff',
  'run',
  'gate',
  'forge',
];

export function generateRandomSeed(): string {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  const num = Math.floor(100 + Math.random() * 900);
  return `${adj}-${noun}-${num}`;
}
