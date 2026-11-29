export function normalizeSelectionSeed(seed?: number) {
  if (!Number.isFinite(seed)) {
    return Math.random();
  }

  const numericSeed = seed as number;
  return ((numericSeed % 1) + 1) % 1;
}

function mulberry32(seed: number) {
  let a = seed;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Shuffles `items` in place. The same seed in [0, 1) gives the same order, so a query that
 * takes the seed as an argument stays cacheable; with none, Convex's own Math.random decides.
 */
export function shuffleWithSeed<T>(items: T[], seed?: number): T[] {
  const random = mulberry32(Math.floor(normalizeSelectionSeed(seed) * 4294967296));
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
