import { describe, expect, it } from 'vitest';
import { coldness, exhaustLook } from '../src/core/exhaust';

const env = (season: 'summer' | 'autumn' | 'winter' | 'spring', extra: { time?: 'day' | 'night'; precip?: boolean; fog?: boolean } = {}) => ({ season, time: extra.time ?? ('day' as const), precip: extra.precip ?? false, fog: extra.fog });

describe('exhaust smoke', () => {
  it('hardly shows in summer, a little in spring and autumn, a lot in winter', () => {
    const s = exhaustLook(env('summer'), 0);
    const a = exhaustLook(env('autumn'), 0);
    const w = exhaustLook(env('winter'), 0);
    expect(s.alpha).toBeLessThan(0.13); // just a hint of it
    expect(a.alpha).toBeGreaterThan(s.alpha);
    expect(w.alpha).toBeGreaterThan(a.alpha * 1.5);
    expect(w.scaleEnd).toBeGreaterThan(s.scaleEnd * 2);
    expect(w.lifespan).toBeGreaterThan(s.lifespan * 2);
    expect(w.every).toBeLessThan(s.every); // more puffs when it is cold
  });

  it('night, rain and fog make it colder', () => {
    expect(coldness(env('autumn', { time: 'night' }))).toBeGreaterThan(coldness(env('autumn')));
    expect(coldness(env('spring', { precip: true }))).toBeGreaterThan(coldness(env('spring')));
    expect(coldness(env('spring', { fog: true }))).toBeGreaterThan(coldness(env('spring')));
    expect(coldness(env('winter', { time: 'night', precip: true, fog: true }))).toBe(1);
  });

  it('the gas makes more smoke than idling', () => {
    expect(exhaustLook(env('winter'), 1).every).toBeLessThan(exhaustLook(env('winter'), 0).every);
    expect(exhaustLook(env('winter'), 1).alpha).toBeGreaterThan(exhaustLook(env('winter'), 0).alpha);
  });
});
