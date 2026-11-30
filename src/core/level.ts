import { BRIDGE_ARCH, BRIDGE_MAX_LEN, BRIDGE_MIN_LEN, hasBridgeFor, type BridgeData } from './bridge';
import { mulberry32, pick, randInt } from './rng';
import type { LightState } from './traffic';

export { hasBridgeFor, type BridgeData } from './bridge';

export const STOP_PLACES = ['park', 'school', 'shop', 'circus'] as const;
export type StopPlace = (typeof STOP_PLACES)[number];

export interface StopData {
  kind: 'stop';
  /** World x the bus front should reach (± STOP_ZONE). */
  zoneEnd: number;
  waiting: number;
  /** How many riders want to get off here (capped by who is aboard at runtime). */
  exiting: number;
  /** Theme of this stop (park, school, shop, circus). */
  place: StopPlace;
  /** Destination stop theme for each waiting passenger (`destinations.length === waiting`). */
  destinations: StopPlace[];
}

export interface LightData {
  kind: 'light';
  /** World x of the stop line. */
  lineX: number;
  initial: LightState;
  /** First light of a level turns red as the bus approaches, to teach the rule. */
  teach: boolean;
  seed: number;
}

export type LevelItem = StopData | LightData;

export interface LevelData {
  level: number;
  items: LevelItem[];
  /** Where the gas stations are: the world x the bus front should reach (like a stop's `zoneEnd`). */
  stations: number[];
  /** Where the repair depots are (world x the bus front should reach), like `stations`. */
  depots: number[];
  /** World x of the speed bumps (from level 2). */
  bumps: number[];
  /** World x of the stop lines of uncontrolled pedestrian crossings (from level 2). */
  crosswalks: number[];
  /** World x of the stop lines with a STOP sign (from level 3). */
  stopSigns: number[];
  /** World x of parked cars on the main lane (from level 3). */
  parked: number[];
  /** World x of "Children" warning zones (from level 4). */
  children: number[];
  /** Long gently-arched bridges over a lake (on some levels). */
  bridges: BridgeData[];
  finishX: number;
  length: number;
  maxSpeed: number;
}

export const START_X = 470;
const FIRST_ITEM_X = 3200;
/** Minimum / maximum distance between two neighbouring lights or stops (world px). */
export const MIN_GAP = 3300;
export const MAX_GAP = 4100;

/** More stops and lights as the route goes on: 3 on levels 1–2 up to 8 on levels 11+. */
export function levelCounts(level: number): { stops: number; lights: number } {
  const n = Math.min(3 + Math.floor((Math.max(1, level) - 1) / 2), 8);
  return { stops: n, lights: n };
}

/** How many speed bumps a level has: none on level 1, then one more every three levels. */
export const bumpCountFor = (level: number): number => (level < 2 ? 0 : Math.min(1 + Math.floor((Math.max(level, 1) - 1) / 3), 4));

/** Uncontrolled pedestrian crossings: none on level 1, then 1..3 on higher levels. */
export const crosswalkCountFor = (level: number): number => (level < 2 ? 0 : level < 6 ? 1 : level < 11 ? 2 : 3);

/** STOP signs: none on levels 1–2, then 1..2 on higher levels. */
export const stopSignCountFor = (level: number): number => (level < 3 ? 0 : level < 8 ? 1 : 2);

/** Parked cars blocking the right lane: none on levels 1–2, then 1..2 on higher levels. */
export const parkedCountFor = (level: number): number => (level < 3 ? 0 : level < 11 ? 1 : 2);

/** "Children" speed-limit signs: none on levels 1–3, then 1 per route. */
export const childrenCountFor = (level: number): number => (level < 4 ? 0 : 1);

/** Gas stations: none on level 1 (no petrol system yet), one on levels 2–5, two on 6–9, three after that. */
export const stationCountFor = (level: number): number => (level < 2 ? 0 : level <= 5 ? 1 : level <= 9 ? 2 : 3);

/** Repair depots (the bus is fixed there by hand): none on level 1, one per route after that. */
export const depotCountFor = (level: number): number => (level < 2 ? 0 : 1);

/** Bus speed limit for a level (world px/s): gentle at first, rising smoothly across all 24 routes. */
export const maxSpeedFor = (level: number): number => Math.min(340 + (Math.max(1, level) - 1) * 8, 510);

/** The most people that may wait at one stop. */
export const maxWaitingFor = (level: number): number => Math.min(3 + Math.floor(Math.max(1, level) / 3), 6);

/** The two roads at a junction: a green park street (more stops) and a river embankment (more lights, a bridge). */
export type BranchZone = 'park' | 'river';
/** The places on each street, so the picture on the road sign tells the child where it leads. */
export const BRANCH_PLACES: Record<BranchZone, readonly [StopPlace, StopPlace]> = {
  park: ['park', 'circus'],
  river: ['shop', 'school'],
};

/**
 * `shape` makes a variant of the route for one side of a junction: the park street has one more stop and one
 * light less, only park and circus stops; the embankment has one more light, always a bridge, only shop and school stops.
 */
export function generateLevel(level: number, seed = level * 7919, shape?: BranchZone): LevelData {
  const rng = mulberry32(seed);
  const base = levelCounts(level);
  const stops = shape === 'park' ? base.stops + 1 : shape === 'river' ? Math.max(2, base.stops - 1) : base.stops;
  const lights = shape === 'park' ? Math.max(2, base.lights - 1) : shape === 'river' ? base.lights + 1 : base.lights;

  // Interleave: light, stop, light, stop…
  const kinds: Array<'stop' | 'light'> = [];
  for (let i = 0; i < Math.max(stops, lights); i++) {
    if (i < lights) kinds.push('light');
    if (i < stops) kinds.push('stop');
  }

  const items: LevelItem[] = [];
  let x = FIRST_ITEM_X;
  let firstLight = true;
  // Assign each stop a theme so adjacent stops differ; later stops serve as destinations for earlier riders.
  const placePool: StopPlace[] = shape ? [...BRANCH_PLACES[shape]] : [...STOP_PLACES];
  for (let i = placePool.length - 1; i > 0; i--) {
    const j = randInt(rng, 0, i);
    [placePool[i], placePool[j]] = [placePool[j]!, placePool[i]!];
  }
  const stopPlaces = Array.from({ length: stops }, (_, i) => placePool[i % placePool.length]!);
  const dropOnlyIdx = level >= 2 && stops >= 4 ? randInt(rng, 1, stops - 2) : -1;
  let stopSeq = 0;

  const wantBridge = shape === 'river' ? true : shape === 'park' ? false : hasBridgeFor(level);
  const neededGaps =
    stationCountFor(level) +
    depotCountFor(level) +
    bumpCountFor(level) +
    crosswalkCountFor(level) +
    stopSignCountFor(level) +
    parkedCountFor(level) +
    childrenCountFor(level);
  // Reserve a dedicated inter-item gap when one is free; otherwise place the bridge on the final approach.
  const bridgeGapIdx = wantBridge && kinds.length - 1 > neededGaps ? Math.floor((kinds.length - 1) / 2) : -1;
  const bridgeLen = wantBridge ? randInt(rng, BRIDGE_MIN_LEN, BRIDGE_MAX_LEN) : 0;
  const bridges: BridgeData[] = [];

  for (let idxItem = 0; idxItem < kinds.length; idxItem++) {
    const kind = kinds[idxItem]!;
    if (kind === 'light') {
      items.push({
        kind,
        lineX: x,
        initial: firstLight ? 'green' : pick(rng, ['green', 'green', 'red', 'yellow'] as const),
        teach: firstLight,
        seed: randInt(rng, 1, 1e9),
      });
      firstLight = false;
    } else {
      const idx = stopSeq++;
      const place = stopPlaces[idx]!;
      const laterPlaces = stopPlaces.slice(idx + 1);
      const isLast = idx === stops - 1;
      const waiting = isLast || idx === dropOnlyIdx ? 0 : randInt(rng, 1, maxWaitingFor(level));
      const destinations = Array.from({ length: waiting }, () =>
        laterPlaces.length > 0 ? pick(rng, laterPlaces) : place,
      );
      items.push({ kind, zoneEnd: x, waiting, exiting: randInt(rng, 0, 3), place, destinations });
    }
    if (idxItem === bridgeGapIdx) {
      const margin = 850;
      bridges.push({ x0: x + margin, x1: x + margin + bridgeLen, arch: BRIDGE_ARCH });
      x += bridgeLen + margin * 2;
    } else {
      x += randInt(rng, MIN_GAP, MAX_GAP);
    }
  }

  const spots = items.map((i) => (i.kind === 'stop' ? i.zoneEnd : i.lineX));
  // The stretch after the last stop is a gap too (a bridge without a gap of its own goes after it).
  spots.push(x);
  const gaps = spots.slice(1).map((_, i) => i).filter((g) => g !== bridgeGapIdx);

  // Gas stations go into gaps spread evenly along the route, in the middle of the gap.
  const stations: number[] = [];
  const nStations = stationCountFor(level);
  for (let k = 0; k < nStations && gaps.length > 0; k++) {
    const want = Math.floor(((k + 0.5) / nStations) * (spots.length - 1));
    let best = 0;
    for (let i = 1; i < gaps.length; i++) if (Math.abs(gaps[i]! - want) < Math.abs(gaps[best]! - want)) best = i;
    const g = gaps.splice(best, 1)[0]!;
    stations.push(Math.round((spots[g]! + spots[g + 1]!) / 2));
  }
  stations.sort((a, b) => a - b);

  // Repair depots take the next free gaps, a bit earlier in each part of the route than the gas stations.
  const depots: number[] = [];
  const nDepots = depotCountFor(level);
  for (let k = 0; k < nDepots && gaps.length > 0; k++) {
    const want = Math.floor(((k + 0.2) / nDepots) * (spots.length - 1));
    let best = 0;
    for (let i = 1; i < gaps.length; i++) if (Math.abs(gaps[i]! - want) < Math.abs(gaps[best]! - want)) best = i;
    const g = gaps.splice(best, 1)[0]!;
    depots.push(Math.round((spots[g]! + spots[g + 1]!) / 2));
  }
  depots.sort((a, b) => a - b);

  // Speed bumps go into the other gaps, well away from lights and stops.
  const bumps: number[] = [];
  for (let n = bumpCountFor(level); n > 0 && gaps.length > 0; n--) {
    const g = gaps.splice(randInt(rng, 0, gaps.length - 1), 1)[0]!;
    bumps.push(Math.round((spots[g]! + spots[g + 1]!) / 2 + randInt(rng, -250, 250)));
  }
  bumps.sort((a, b) => a - b);

  // Uncontrolled pedestrian crossings go into remaining gaps.
  const crosswalks: number[] = [];
  for (let n = crosswalkCountFor(level); n > 0 && gaps.length > 0; n--) {
    const g = gaps.splice(randInt(rng, 0, gaps.length - 1), 1)[0]!;
    crosswalks.push(Math.round((spots[g]! + spots[g + 1]!) / 2 + randInt(rng, -250, 250)));
  }
  crosswalks.sort((a, b) => a - b);

  // STOP signs go into remaining gaps.
  const stopSigns: number[] = [];
  for (let n = stopSignCountFor(level); n > 0 && gaps.length > 0; n--) {
    const g = gaps.splice(randInt(rng, 0, gaps.length - 1), 1)[0]!;
    stopSigns.push(Math.round((spots[g]! + spots[g + 1]!) / 2 + randInt(rng, -250, 250)));
  }
  stopSigns.sort((a, b) => a - b);

  // Parked cars go into remaining gaps.
  const parked: number[] = [];
  for (let n = parkedCountFor(level); n > 0 && gaps.length > 0; n--) {
    const g = gaps.splice(randInt(rng, 0, gaps.length - 1), 1)[0]!;
    parked.push(Math.round((spots[g]! + spots[g + 1]!) / 2 + randInt(rng, -250, 250)));
  }
  parked.sort((a, b) => a - b);

  // "Children" signs go into remaining gaps.
  const children: number[] = [];
  for (let n = childrenCountFor(level); n > 0 && gaps.length > 0; n--) {
    const g = gaps.splice(randInt(rng, 0, gaps.length - 1), 1)[0]!;
    children.push(Math.round((spots[g]! + spots[g + 1]!) / 2 + randInt(rng, -250, 250)));
  }
  children.sort((a, b) => a - b);

  let finishX = x;
  if (wantBridge && bridges.length === 0) {
    const x0 = x + 850;
    const x1 = x0 + bridgeLen;
    bridges.push({ x0, x1, arch: BRIDGE_ARCH });
    finishX = Math.max(finishX, x1 + 1100);
  }
  return {
    level,
    items,
    stations,
    depots,
    bumps,
    crosswalks,
    stopSigns,
    parked,
    children,
    bridges,
    finishX,
    length: finishX + 1400,
    maxSpeed: maxSpeedFor(level),
  };
}
