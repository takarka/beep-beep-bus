import { describe, expect, it } from 'vitest';
import { HIT_PAD, arcLift, arcPoint, flightTime, inRect, pickHit, type SnowTargetKind } from '../src/core/snowballs';

const r = (x: number, y: number, w = 100, h = 100) => ({ x, y, width: w, height: h });

describe('snowball flight', () => {
  it('starts and ends where it should, and rises in between', () => {
    expect(arcPoint(0, 400, 600, 500, 0, 100)).toEqual({ x: 0, y: 400 });
    expect(arcPoint(0, 400, 600, 500, 1, 100)).toEqual({ x: 600, y: 500 });
    const mid = arcPoint(0, 400, 600, 400, 0.5, 100);
    expect(mid.x).toBe(300);
    expect(mid.y).toBe(300);
  });
  it('clamps t', () => {
    expect(arcPoint(0, 0, 10, 10, 5, 3)).toEqual({ x: 10, y: 10 });
    expect(arcPoint(0, 0, 10, 10, -1, 3)).toEqual({ x: 0, y: 0 });
  });
  it('a far throw takes longer, but always a fair time', () => {
    expect(flightTime(50)).toBeGreaterThanOrEqual(0.35);
    expect(flightTime(5000)).toBeLessThanOrEqual(0.75);
    expect(flightTime(900)).toBeGreaterThan(flightTime(100));
    expect(arcLift(800)).toBeGreaterThan(arcLift(100));
  });
});

describe('what a snowball hits', () => {
  it('rect test with padding', () => {
    expect(inRect(r(0, 0), 50, 50)).toBe(true);
    expect(inRect(r(0, 0), 105, 50)).toBe(false);
    expect(inRect(r(0, 0), 105, 50, HIT_PAD)).toBe(true);
  });
  it('picks by kind: snowman, person, vehicle, bus', () => {
    const ts = [
      { kind: 'bus' as SnowTargetKind, rect: r(0, 0), id: 'bus' },
      { kind: 'vehicle' as SnowTargetKind, rect: r(0, 0), id: 'car' },
      { kind: 'person' as SnowTargetKind, rect: r(0, 0), id: 'man' },
    ];
    expect(pickHit(ts, 50, 50)?.id).toBe('man');
    expect(pickHit(ts.slice(0, 2), 50, 50)?.id).toBe('car');
    expect(pickHit(ts.slice(0, 1), 50, 50)?.id).toBe('bus');
  });
  it('misses when nothing is near', () => {
    expect(pickHit([{ kind: 'bus' as SnowTargetKind, rect: r(0, 0) }], 500, 500)).toBeNull();
    expect(pickHit([], 0, 0)).toBeNull();
  });
});
