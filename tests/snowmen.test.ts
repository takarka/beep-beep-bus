import { describe, expect, it } from 'vitest';
import { SNOWMAN_GAP, SNOWMAN_HITS, SNOWMAN_ROOM, isClear, planSnowmen } from '../src/core/snowmen';

describe('snowmen', () => {
  it('are placed along the road, not too often, and not too close to each other', () => {
    for (const seed of [1, 7, 42]) {
      const spots = planSnowmen(0, 40000, seed, []);
      expect(spots.length).toBeGreaterThanOrEqual(5);
      expect(spots.length).toBeLessThanOrEqual(13);
      for (let i = 1; i < spots.length; i++) expect(spots[i]!.x - spots[i - 1]!.x).toBeGreaterThanOrEqual(SNOWMAN_GAP.min);
    }
  });

  it('are deterministic and mix lone snowmen with families of different sizes', () => {
    expect(planSnowmen(0, 60000, 5, [])).toEqual(planSnowmen(0, 60000, 5, []));
    const spots = [1, 2, 3, 4, 5].flatMap((s) => planSnowmen(0, 60000, s, []));
    expect(spots.some((s) => s.kind === 'lone')).toBe(true);
    expect(spots.some((s) => s.kind === 'family')).toBe(true);
    expect(spots.every((s) => s.kind === 'lone' || s.kind === 'family')).toBe(true);
    expect(spots.some((s) => s.kids.length === 2)).toBe(true);
    expect(spots.some((s) => s.kids.length === 1 && s.kids[0] === 'daughter')).toBe(true);
    expect(spots.some((s) => s.kids.length === 1 && s.kids[0] === 'son')).toBe(true);
  });

  it('keep away from bus stops, stations, depots and bridges', () => {
    const avoid: Array<[number, number]> = [[5000, 7000], [12000, 14000], [20000, 24000]];
    for (const seed of [1, 2, 3, 4]) {
      for (const s of planSnowmen(0, 40000, seed, avoid)) {
        expect(isClear(s.x, SNOWMAN_ROOM[s.kind], avoid)).toBe(true);
      }
    }
  });

  it('take a few taps to knock down', () => {
    expect(SNOWMAN_HITS).toBeGreaterThanOrEqual(4);
    expect(SNOWMAN_HITS).toBeLessThanOrEqual(10);
  });

  it('a spot needs room on both sides', () => {
    expect(isClear(100, 50, [[200, 300]])).toBe(true);
    expect(isClear(160, 50, [[200, 300]])).toBe(false);
    expect(isClear(340, 50, [[200, 300]])).toBe(false);
    expect(isClear(360, 50, [[200, 300]])).toBe(true);
  });
});
