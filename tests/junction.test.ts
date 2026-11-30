import { describe, expect, it } from 'vitest';
import { BRANCH_ORDER, JUNCTION_MARGIN, planJunction } from '../src/core/junction';
import { BRANCH_PLACES, generateLevel } from '../src/core/level';

const spotOf = (i: { kind: string; zoneEnd?: number; lineX?: number }): number => (i.kind === 'stop' ? i.zoneEnd! : i.lineX!);

describe('junction', () => {
  it('level 1 has none; later levels have one with two streets', () => {
    expect(planJunction(1)).toBeNull();
    for (let l = 2; l <= 24; l++) {
      const p = planJunction(l)!;
      expect(p).not.toBeNull();
      expect(p.branches).toHaveLength(2);
      expect(p.branches.map((b) => b.zone)).toEqual([...BRANCH_ORDER]);
    }
  });

  it('is deterministic', () => {
    for (const l of [2, 7, 15]) expect(planJunction(l)).toEqual(planJunction(l));
  });

  it('the first part of the route stops at the junction, with something to do before it', () => {
    for (let l = 2; l <= 24; l++) {
      const { trunk, junctionX } = planJunction(l)!;
      expect(junctionX).toBeGreaterThan(4000);
      for (const i of trunk.items) expect(spotOf(i)).toBeLessThan(junctionX);
      expect(trunk.items.some((i) => i.kind === 'stop')).toBe(true);
      expect(trunk.items.some((i) => i.kind === 'light')).toBe(true);
      for (const x of [...trunk.stations, ...trunk.depots, ...trunk.bumps, ...trunk.crosswalks, ...trunk.stopSigns, ...trunk.parked, ...trunk.children]) expect(x).toBeLessThan(junctionX);
      for (const b of trunk.bridges) expect(b.x1).toBeLessThan(junctionX);
      expect(trunk.finishX).toBe(Number.POSITIVE_INFINITY);
      expect(trunk.length).toBeGreaterThan(junctionX + GAME_ROOM);
    }
  });

  it('nothing sits right at the junction', () => {
    for (let l = 2; l <= 24; l++) {
      const { trunk, junctionX } = planJunction(l)!;
      const near = [...trunk.items.map(spotOf), ...trunk.stations, ...trunk.depots, ...trunk.bumps].filter((x) => junctionX - x < 800);
      expect(near).toEqual([]);
    }
  });

  it('each street starts well after the junction and has its own stops, lights and a place to refuel', () => {
    for (let l = 2; l <= 24; l++) {
      const p = planJunction(l)!;
      for (const b of p.branches) {
        for (const i of b.items) expect(spotOf(i)).toBeGreaterThanOrEqual(p.junctionX + JUNCTION_MARGIN);
        expect(b.items.some((i) => i.kind === 'stop')).toBe(true);
        expect(b.items.some((i) => i.kind === 'light')).toBe(true);
        expect(b.finishX).toBeGreaterThan(p.junctionX + JUNCTION_MARGIN + 3000);
        expect(b.length).toBeGreaterThan(b.finishX);
        for (const i of b.items) if (i.kind === 'stop') expect(BRANCH_PLACES[b.zone]).toContain(i.place);
      }
    }
  });

  it('the two streets differ: the embankment has the bridge, the park street does not', () => {
    for (let l = 2; l <= 24; l++) {
      const [park, river] = planJunction(l)!.branches;
      expect(park.bridges).toHaveLength(0);
      expect(river.bridges.length).toBeGreaterThanOrEqual(1);
      expect(park.places).toEqual(BRANCH_PLACES.park);
      expect(river.places).toEqual(BRANCH_PLACES.river);
    }
  });

  it('riders from the first part want to go somewhere that exists', () => {
    for (let l = 2; l <= 24; l++) {
      for (const i of planJunction(l)!.trunk.items) if (i.kind === 'stop') expect(i.destinations).toHaveLength(i.waiting);
    }
  });

  it('a plain level is unchanged by the new route variants', () => {
    expect(generateLevel(5)).toEqual(generateLevel(5, 5 * 7919));
  });
});

const GAME_ROOM = 1280;
