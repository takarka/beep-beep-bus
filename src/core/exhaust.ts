import type { Env } from './world';

/**
 * How the exhaust looks. Real exhaust is mostly water vapour and only shows when the air is cold: on a warm
 * summer day you hardly see it, in autumn and spring a little, and in winter thick white clouds roll out of the
 * pipe. Night, rain and fog make it colder and damper, so a bit more visible. Pushing the gas makes more of it.
 */
export interface ExhaustLook {
  /** 0 = warm (hardly any), 1 = frosty (thick white clouds). */
  cold: number;
  alpha: number;
  scaleStart: number;
  scaleEnd: number;
  /** How long a puff lives (ms). */
  lifespan: number;
  /** Milliseconds between puffs (smaller = more smoke). */
  every: number;
  tint: number[];
}

const SEASON_COLD: Record<Env['season'], number> = { summer: 0.05, spring: 0.35, autumn: 0.45, winter: 1 };

export function coldness(env: Pick<Env, 'season' | 'time' | 'precip' | 'fog'>): number {
  let c = SEASON_COLD[env.season];
  if (env.time === 'night') c += env.season === 'summer' ? 0.05 : 0.12;
  if (env.precip) c += 0.1;
  if (env.fog) c += 0.1;
  return Math.min(1, Math.max(0, c));
}

/** `load`: 0 idling … 1 full throttle. */
export function exhaustLook(env: Pick<Env, 'season' | 'time' | 'precip' | 'fog'>, load: number): ExhaustLook {
  const c = coldness(env);
  const l = Math.min(1, Math.max(0, load));
  return {
    cold: c,
    alpha: 0.09 + 0.5 * c + 0.05 * l,
    scaleStart: 0.35 + 0.35 * c,
    scaleEnd: 1.2 + 3.6 * c,
    lifespan: Math.round(450 + 1800 * c),
    every: Math.round((95 - 50 * l) * (1.6 - 0.9 * c)),
    tint: c > 0.7 ? [0xffffff, 0xeef2f6] : [0xd6d9de, 0xc3c7cd],
  };
}
