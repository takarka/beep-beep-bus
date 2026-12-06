import { mulberry32, pick, randInt } from './rng';

/**
 * Snowmen along the pavement in winter: now and then a lone one, and now and then a family (dad with his son and / or
 * daughter) standing by a finished one. A tap on a snowman knocks it down bit by bit. Not too many: one place every few thousand pixels, never at a bus stop,
 * petrol station, depot, junction or bridge. Pure maths (no Phaser).
 */

export type SnowmanKind = 'lone' | 'family';
export type SnowmanHat = 'bucket' | 'top' | 'beanie';

export interface SnowmanSpot {
  /** World x of the snowman. */
  x: number;
  kind: SnowmanKind;
  hat: SnowmanHat;
  /** A bright colour for the scarf and the hat. */
  color: number;
  /** For a family scene: who is there besides dad (the son and the daughter, one or both). */
  kids: Array<'son' | 'daughter'>;
  /** Which dad picture to use (a man from the town's people). */
  dad: number;
  /** Does the family stand to the left or to the right of the snowman? */
  flip: boolean;
}

/** How much road a spot needs on each side of its x (a family scene is wider). */
export const SNOWMAN_ROOM = { lone: 90, family: 230 } as const;

/** How many taps it takes to knock a snowman down completely. */
export const SNOWMAN_HITS = 5;

export const SNOWMAN_GAP = { min: 3400, max: 5200 } as const;

const COLORS = [0xe63946, 0x3a86ff, 0xffd23f, 0x57cc99, 0x9b5de5, 0xf4a261];
/** Men among the pictures of the town's people (see LOOKS): a man, a man in a cap, a man in a skullcap. */
const DADS = [0, 1, 4];

/** Is the stretch [x - room, x + room] clear of every blocked range? */
export function isClear(x: number, room: number, avoid: ReadonlyArray<readonly [number, number]>): boolean {
  return avoid.every(([a, b]) => x + room < a || x - room > b);
}

/**
 * Places the snowmen between `from` and `to`. `avoid` are ranges of world x that must stay free (stops, stations…).
 * Two places in five are a lone snowman, the rest a family.
 */
export function planSnowmen(from: number, to: number, seed: number, avoid: ReadonlyArray<readonly [number, number]>): SnowmanSpot[] {
  const rng = mulberry32(seed);
  const out: SnowmanSpot[] = [];
  let x = from + 600 + rng() * 1400;
  while (x < to) {
    const r = rng();
    const kind: SnowmanKind = r < 0.4 ? 'lone' : 'family';
    const room = SNOWMAN_ROOM[kind];
    if (isClear(x, room, avoid)) {
      const kidsRoll = rng();
      out.push({
        x: Math.round(x),
        kind,
        hat: pick(rng, ['bucket', 'top', 'beanie'] as const),
        color: pick(rng, COLORS),
        kids: kidsRoll < 0.34 ? ['son'] : kidsRoll < 0.64 ? ['daughter'] : ['son', 'daughter'],
        dad: pick(rng, DADS),
        flip: rng() < 0.5,
      });
      x += randInt(rng, SNOWMAN_GAP.min, SNOWMAN_GAP.max);
    } else {
      x += 260; // try a little further on
    }
  }
  return out;
}
