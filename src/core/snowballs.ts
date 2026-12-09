/**
 * Snowballs (winter only): a tap on the screen sends a snowball from the bus to that spot. Pure helpers for the
 * flight and for deciding what was hit; the drawing is in `ui/snowballs.ts`.
 */

/** Seconds between two throws, so that a finger cannot bury the scene in snow. */
export const SNOWBALL_COOLDOWN = 0.25;
/** The most white patches left on things at one time (the oldest melt away first). */
export const MAX_SPLATS = 24;
/** Seconds a patch of snow stays on a person, a car or the bus before it has melted. */
export const SPLAT_LIFE = 4.5;
/** Extra room around a target, in pixels: a snowball that lands close counts. */
export const HIT_PAD = 14;

export type SnowTargetKind = 'snowman' | 'person' | 'vehicle' | 'bus';
/** Which target gets the snowball when several are under the same spot (the first in this list). */
export const HIT_ORDER: readonly SnowTargetKind[] = ['snowman', 'person', 'vehicle', 'bus'];

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How long the flight takes: a quick throw near by, a longer lob to a far target. */
export function flightTime(dist: number): number {
  return Math.min(0.75, Math.max(0.35, 0.3 + dist / 1800));
}

/** How high the arc rises above the straight line. */
export function arcLift(dist: number): number {
  return 40 + dist * 0.22;
}

/** The snowball at `t` (0..1) of its flight from (x0, y0) to (x1, y1): a parabola. */
export function arcPoint(x0: number, y0: number, x1: number, y1: number, t: number, lift: number): { x: number; y: number } {
  const k = Math.min(1, Math.max(0, t));
  return { x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k - 4 * lift * k * (1 - k) };
}

export function inRect(r: Rect, x: number, y: number, pad = 0): boolean {
  return x >= r.x - pad && x <= r.x + r.width + pad && y >= r.y - pad && y <= r.y + r.height + pad;
}

/** What a snowball landing at (x, y) hits: the first target by `HIT_ORDER` (then by list order) with that spot in reach. */
export function pickHit<T extends { kind: SnowTargetKind; rect: Rect }>(targets: readonly T[], x: number, y: number, pad = HIT_PAD): T | null {
  for (const kind of HIT_ORDER) {
    const hit = targets.find((t) => t.kind === kind && inRect(t.rect, x, y, pad));
    if (hit) return hit;
  }
  return null;
}

// ---------------------------------------------------------------- the people throw back

/** After this many snowballs on people (3 to 5, drawn each time) somebody throws a few back at the player. */
export const REVENGE = { min: 3, max: 5, volleyMin: 3, volleyMax: 4, forgetAfter: 30, splatLife: 7 } as const;

/**
 * Counts the snowballs that landed on people. When it has been enough (3–5, a new number is drawn every time)
 * `hit` says true: that person gets annoyed and throws snowballs back at the screen. Hits more than 30 s apart are forgotten.
 */
export class Annoyance {
  private n = 0;
  private need: number;
  private last = -1e9;

  constructor(private readonly rng: () => number) {
    this.need = this.draw();
  }

  private draw(): number {
    return REVENGE.min + Math.floor(this.rng() * (REVENGE.max - REVENGE.min + 1));
  }

  /** A snowball hit a person at time `now` (seconds). */
  hit(now: number): boolean {
    if (now - this.last > REVENGE.forgetAfter) this.n = 0;
    this.last = now;
    this.n++;
    if (this.n < this.need) return false;
    this.n = 0;
    this.need = this.draw();
    return true;
  }
}

/** How many snowballs come back in one volley. */
export function volleySize(rng: () => number): number {
  return REVENGE.volleyMin + Math.floor(rng() * (REVENGE.volleyMax - REVENGE.volleyMin + 1));
}

export interface ScreenSpot {
  x: number;
  y: number;
  r: number;
}

/** Where `n` snowballs land on the screen: spread out, away from the edges. */
export function screenSpots(rng: () => number, n: number, w = 1280, h = 720): ScreenSpot[] {
  const spots: ScreenSpot[] = [];
  for (let i = 0; i < n; i++) {
    let spot: ScreenSpot = { x: 0, y: 0, r: 0 };
    for (let tries = 0; tries < 12; tries++) {
      spot = { x: 170 + rng() * (w - 340), y: 170 + rng() * (h - 330), r: 36 + rng() * 28 };
      if (spots.every((o) => Math.hypot(o.x - spot.x, o.y - spot.y) > 120)) break;
    }
    spots.push(spot);
  }
  return spots;
}

/** A patch of snow on the screen melting: it stays whole for a while, then fades and sags. `t` is 0..1 of its life. */
export function melt(t: number): { alpha: number; sag: number } {
  const k = Math.min(1, Math.max(0, t));
  if (k < 0.3) return { alpha: 1, sag: 0 };
  const m = (k - 0.3) / 0.7;
  return { alpha: 1 - m * m, sag: m };
}
