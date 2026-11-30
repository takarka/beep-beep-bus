import { BRANCH_PLACES, STOP_PLACES, generateLevel, type BranchZone, type LevelData, type LevelItem, type StopPlace } from './level';
import { mulberry32, pick } from './rng';

/**
 * A junction in the middle of the route: the bus drives up to it, a crossroad screen opens and the child
 * turns left or right. Each street has its own continuation of the route (its own stops, lights, bridge,
 * petrol station), so the choice really takes the bus to different places.
 *
 * The first part of the route (the "trunk") is generated as usual and cut at the junction; each branch is a
 * whole route variant of its own whose second part (after the junction) is used.
 */

/** The left turn goes to the park, the right turn to the embankment. */
export const BRANCH_ORDER: readonly [BranchZone, BranchZone] = ['park', 'river'];

/** Free road between the junction and the first thing on either street. */
export const JUNCTION_MARGIN = 1500;
/** Nothing is placed this close to the junction on the trunk side. */
const CLEAR = 1100;

/** One street after the junction: the same kinds of things as a LevelData, all at x ≥ the junction + margin. */
export interface Branch {
  zone: BranchZone;
  /** Where this street leads (stops with these places only): the picture on its road sign. */
  places: readonly [StopPlace, StopPlace];
  items: LevelItem[];
  stations: number[];
  depots: number[];
  bumps: number[];
  crosswalks: number[];
  stopSigns: number[];
  parked: number[];
  children: number[];
  bridges: LevelData['bridges'];
  finishX: number;
  length: number;
}

export interface JunctionPlan {
  /** The route up to the junction. `finishX` is infinite until a street is chosen. */
  trunk: LevelData;
  /** World x the bus front should reach at the junction. */
  junctionX: number;
  branches: readonly [Branch, Branch];
}

const spotOf = (i: LevelItem): number => (i.kind === 'stop' ? i.zoneEnd : i.lineX);

/** How much it would hurt to lose what is near x (a gas station, depot or bridge matter most). */
function lossAt(base: LevelData, x: number): number {
  const near = (xs: number[]): number => xs.filter((p) => Math.abs(p - x) < CLEAR).length;
  let loss = near(base.bumps) + near(base.crosswalks) + near(base.stopSigns) + near(base.parked) + near(base.children);
  loss += 10 * (near(base.stations) + near(base.depots));
  if (base.bridges.some((b) => x > b.x0 - CLEAR && x < b.x1 + CLEAR)) loss += 20;
  return loss;
}

/** The cut for the junction: the gap about two-fifths along the route where the least would have to be removed. */
function pickGap(base: LevelData, spots: number[]): number {
  const want = Math.min(spots.length - 3, Math.max(1, Math.round(0.4 * (spots.length - 1))));
  let best = want;
  let bestLoss = Infinity;
  for (let g = 1; g <= spots.length - 3; g++) {
    const mid = Math.round((spots[g]! + spots[g + 1]!) / 2);
    const loss = lossAt(base, mid) + Math.abs(g - want) * 0.1;
    if (loss < bestLoss) {
      bestLoss = loss;
      best = g;
    }
  }
  return Math.round((spots[best]! + spots[best + 1]!) / 2);
}

/** Where a street's route variant is cut: late enough to be about 60% of it, early enough to keep stops, lights and the bridge. */
function pickCut(v: LevelData, spots: number[], needBridge: boolean): number {
  const want = Math.min(spots.length - 3, Math.max(1, Math.round(0.4 * (spots.length - 1))));
  for (let c = want; c >= 1; c--) {
    const mid = Math.round((spots[c]! + spots[c + 1]!) / 2);
    const tail = v.items.filter((i) => spotOf(i) >= mid);
    if (tail.some((i) => i.kind === 'stop') && tail.some((i) => i.kind === 'light') && (!needBridge || v.bridges.some((b) => b.x0 >= mid))) return mid;
  }
  return Math.round((spots[want]! + spots[want + 1]!) / 2);
}

/** The junction and its two streets for a level (none on level 1). */
export function planJunction(level: number): JunctionPlan | null {
  if (level < 2) return null;
  const base = generateLevel(level);
  const spots = base.items.map(spotOf).sort((a, b) => a - b);
  if (spots.length < 5) return null;
  const junctionX = pickGap(base, spots);

  const before = (x: number): boolean => x < junctionX;
  // things of the first part that would sit right at the junction are taken away (a bump, a zebra…)
  const farBefore = (x: number): boolean => x < junctionX - CLEAR;
  const rng = mulberry32(level * 7919 + 17);
  const items = base.items.filter((i) => before(spotOf(i)));
  // Riders from the first part of the route may want to go to either street's places, or to a later stop there.
  const laterTrunk = (idx: number): StopPlace[] => items.slice(idx + 1).flatMap((i) => (i.kind === 'stop' ? [i.place] : []));
  const trunkItems: LevelItem[] = items.map((it, idx) =>
    it.kind === 'stop' ? { ...it, destinations: it.destinations.map(() => pick(rng, [...laterTrunk(idx), ...STOP_PLACES])) } : it,
  );
  const trunk: LevelData = {
    ...base,
    items: trunkItems,
    stations: base.stations.filter(farBefore),
    depots: base.depots.filter(farBefore),
    bumps: base.bumps.filter(farBefore),
    crosswalks: base.crosswalks.filter(farBefore),
    stopSigns: base.stopSigns.filter(farBefore),
    parked: base.parked.filter(farBefore),
    children: base.children.filter(farBefore),
    bridges: base.bridges.filter((b) => b.x1 < junctionX - CLEAR),
    finishX: Number.POSITIVE_INFINITY,
    length: junctionX + 5000,
  };

  // Each street is the second part of its own route variant, moved along the road so that it starts after the junction.
  const start = junctionX + JUNCTION_MARGIN;
  const branchOf = (zone: BranchZone, seedOffset: number): Branch => {
    const v = generateLevel(level, level * 7919 + seedOffset, zone);
    const vs = v.items.map(spotOf).sort((a, b) => a - b);
    const cutMid = pickCut(v, vs, zone === 'river');
    const shift = start - cutMid;
    const keep = (x: number): boolean => x >= cutMid;
    const move = (xs: number[]): number[] => xs.filter(keep).map((x) => x + shift);
    const items: LevelItem[] = v.items
      .filter((i) => keep(spotOf(i)))
      .map((i) => (i.kind === 'stop' ? { ...i, zoneEnd: i.zoneEnd + shift } : { ...i, lineX: i.lineX + shift }));
    const finishX = v.finishX + shift;
    return {
      zone,
      places: BRANCH_PLACES[zone],
      items,
      stations: move(v.stations),
      depots: move(v.depots),
      bumps: move(v.bumps),
      crosswalks: move(v.crosswalks),
      stopSigns: move(v.stopSigns),
      parked: move(v.parked),
      children: move(v.children),
      bridges: v.bridges.filter((b) => keep(b.x0)).map((b) => ({ ...b, x0: b.x0 + shift, x1: b.x1 + shift })),
      finishX,
      length: finishX + 1400,
    };
  };
  return { trunk, junctionX, branches: [branchOf(BRANCH_ORDER[0], 101), branchOf(BRANCH_ORDER[1], 202)] };
}
