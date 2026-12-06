import type Phaser from 'phaser';
import { mix, shade } from '../config';
import { pick, type Rng } from '../core/rng';
import type { Env, Palette } from '../core/world';

type G = Phaser.GameObjects.Graphics;

/** The texture is 512 px wide and repeats: everything here is placed so that it joins up at the edges. */
const W = 512;
const SLAB = 64;
const SLABS = W / SLAB;

/**
 * A pavement of staggered paving slabs, each a slightly different tone, with joints, cracks and stains.
 * On top comes the season:
 *  - summer: clean, with grass and dandelions growing in the joints and along the kerb;
 *  - spring: wet-looking slabs, small puddles, grass starting to grow;
 *  - autumn: piles of fallen leaves, damp patches and puddles;
 *  - rain (any season but winter): the slabs turn dark and wet, with puddles that have ripples and shine;
 *  - winter: a thick blanket of snow with drifts along the kerb and the wall, a trodden path with footprints
 *    and slush in the middle, and patches of ice.
 * `y0`..`y0 + h` is the strip of the texture; `near` is the wide pavement in front (the far one is thinner).
 */
export function drawPavement(g: G, env: Env, p: Palette, y0: number, h: number, near: boolean, rng: Rng): void {
  const night = env.time === 'night';
  const winter = env.season === 'winter';
  const rain = env.precip && !winter;
  const rowH = near ? 22 : 17;
  const rows = Math.max(1, Math.round(h / rowH));
  const rh = h / rows;

  // 1. slabs: staggered, each a little lighter or darker than its neighbours
  const tones = Array.from({ length: rows * SLABS }, () => (rng() - 0.5) * 0.12);
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (SLAB / 2);
    for (let m = -1; m <= SLABS; m++) {
      // the slab that starts at off + m * SLAB; the ones that wrap round the edge share a tone, so the seam is invisible
      const wrapped = ((m % SLABS) + SLABS) % SLABS;
      g.fillStyle(shade(p.sidewalk, tones[r * SLABS + wrapped]!), 1);
      g.fillRect(off + m * SLAB, y0 + r * rh, SLAB, rh + 1);
    }
  }
  // joints
  g.fillStyle(p.sidewalkJoint, 1);
  for (let r = 0; r < rows; r++) {
    g.fillRect(0, y0 + r * rh, W, 2);
    const off = (r % 2) * (SLAB / 2);
    for (let x = off; x < W; x += SLAB) g.fillRect(x, y0 + r * rh, 2, rh);
  }
  // a darker line where the pavement meets the kerb, and an edge of light along the top of the kerb
  g.fillStyle(0x000000, 0.1);
  g.fillRect(0, y0, W, near ? 5 : 3);

  // 2. wear: cracks, chips and stains (placed inside the strip, away from the seam)
  g.lineStyle(1.5, shade(p.sidewalkJoint, -0.2), 0.8);
  for (let i = 0; i < (near ? 7 : 3); i++) {
    const x = 30 + rng() * (W - 90);
    const y = y0 + 4 + rng() * (h - 12);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 8 + rng() * 10, y + (rng() - 0.3) * 6);
    g.lineTo(x + 18 + rng() * 14, y + (rng() - 0.2) * 9);
    g.strokePath();
  }
  g.fillStyle(0x000000, 0.06);
  for (let i = 0; i < (near ? 8 : 3); i++) g.fillEllipse(30 + rng() * (W - 60), y0 + 6 + rng() * (h - 12), 12 + rng() * 26, 4 + rng() * 6);

  if (winter) return winterCover(g, p, night, y0, h, near, rng);

  // 3. seasons
  const wetDark = (a: number): void => {
    g.fillStyle(mix(p.road, 0x1b2048, night ? 0.3 : 0), a);
    g.fillRect(0, y0, W, h);
  };
  if (rain) wetDark(0.16);
  else if (env.season === 'autumn') {
    // damp patches
    g.fillStyle(0x000000, 0.07);
    for (let i = 0; i < (near ? 5 : 2); i++) g.fillEllipse(40 + rng() * (W - 80), y0 + h * (0.3 + rng() * 0.5), 60 + rng() * 80, h * 0.3);
  }
  if (env.season === 'spring') {
    g.fillStyle(0x000000, 0.05);
    for (let i = 0; i < (near ? 4 : 2); i++) g.fillEllipse(40 + rng() * (W - 80), y0 + h * (0.3 + rng() * 0.5), 50 + rng() * 70, h * 0.25);
  }

  // grass tufts in the joints and along the kerb: most in summer, some in spring, a little in autumn
  const grassy = env.season === 'summer' ? 1 : env.season === 'spring' ? 0.6 : 0.25;
  const blade = (x: number, y: number, hgt: number, col: number): void => {
    g.lineStyle(2, col, 1);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - 2, y - hgt);
    g.moveTo(x + 1, y);
    g.lineTo(x + 1, y - hgt - 2);
    g.moveTo(x + 2, y);
    g.lineTo(x + 4, y - hgt);
    g.strokePath();
  };
  const grassCol = (): number => shade(pick(rng, p.foliage), night ? -0.15 : -0.05);
  for (let i = 0; i < Math.round((near ? 16 : 8) * grassy); i++) {
    const row = Math.floor(rng() * rows);
    const off = (row % 2) * (SLAB / 2);
    const x = off + Math.floor(rng() * (SLABS - 1)) * SLAB + 2;
    blade(x, y0 + (row + 1) * rh - 1, 4 + rng() * 5, grassCol());
  }
  if (grassy > 0.5) {
    // a ragged line of short grass along the kerb
    for (let x = 6; x < W - 6; x += 9 + Math.floor(rng() * 8)) blade(x, y0 + (near ? 5 : 3), 2 + rng() * 3, grassCol());
    // dandelions and daisies
    for (let i = 0; i < (near ? 6 : 3); i++) {
      const x = 20 + rng() * (W - 40);
      const y = y0 + 8 + rng() * (h - 16);
      g.fillStyle(night ? mix(0xffd23f, 0x1b2048, 0.4) : rng() < 0.6 ? 0xffd23f : 0xffffff, 1);
      g.fillCircle(x, y, near ? 2.6 : 1.8);
    }
  }

  if (env.season === 'autumn') {
    // fallen leaves: loose ones, and little drifts piled by the kerb
    const leaf = (x: number, y: number): void => {
      g.fillStyle(night ? mix(pick(rng, p.foliage), 0x1b2048, 0.3) : pick(rng, p.foliage), 1);
      g.fillEllipse(x, y, near ? 12 : 8, near ? 6 : 4);
    };
    for (let i = 0; i < (near ? 18 : 8); i++) leaf(10 + rng() * (W - 20), y0 + 4 + rng() * (h - 8));
    for (let i = 0; i < (near ? 5 : 2); i++) {
      const cx = 40 + rng() * (W - 80);
      const cy = y0 + (near ? 10 + rng() * 14 : 6);
      for (let k = 0; k < 9; k++) leaf(cx + (rng() - 0.5) * 36, cy + (rng() - 0.5) * 10);
    }
  }

  // puddles: autumn and any rain (a few small ones in spring too)
  const puddles = rain ? (near ? 4 : 2) : env.season === 'autumn' ? (near ? 3 : 1) : env.season === 'spring' ? (near ? 2 : 1) : 0;
  for (let i = 0; i < puddles; i++) {
    const pw = (near ? 56 : 34) + rng() * (near ? 60 : 24);
    const ph = near ? 16 + rng() * 9 : 7 + rng() * 3;
    const px = 50 + rng() * (W - 100);
    const py = y0 + h * (near ? 0.38 + rng() * 0.42 : 0.5);
    g.fillStyle(night ? 0x3a4a78 : 0x7fb3d4, 0.85);
    g.fillEllipse(px, py, pw, ph);
    g.lineStyle(2, night ? 0x24304f : 0x4f86a8, 0.9);
    g.strokeEllipse(px, py, pw, ph);
    // the shine (the sky reflected) and, in rain, ripples
    g.fillStyle(0xffffff, night ? 0.25 : 0.55);
    g.fillEllipse(px - pw * 0.15, py - ph * 0.15, pw * 0.4, ph * 0.3);
    if (rain) {
      g.lineStyle(1.5, 0xffffff, 0.7);
      g.strokeEllipse(px + pw * 0.2, py + ph * 0.1, pw * 0.22, ph * 0.38);
      g.strokeEllipse(px + pw * 0.2, py + ph * 0.1, pw * 0.1, ph * 0.18);
    }
  }
}

/** Winter: snow over everything, drifts at the kerb, a trodden path, footprints, slush and ice. */
function winterCover(g: G, p: Palette, night: boolean, y0: number, h: number, near: boolean, rng: Rng): void {
  const snow = night ? 0x9aa6c4 : 0xf4f8fb;
  const snowShade = shade(snow, night ? -0.18 : -0.1);
  const slush = mix(p.sidewalk, night ? 0x4a5060 : 0x8d98a5, 0.45);

  // the blanket: the slabs still show faintly through it
  g.fillStyle(snow, 0.9);
  g.fillRect(0, y0, W, h);
  g.fillStyle(snowShade, 0.5);
  // wind-blown ripples in the snow
  for (let i = 0; i < (near ? 22 : 8); i++) g.fillEllipse(20 + rng() * (W - 40), y0 + 4 + rng() * (h - 8), 22 + rng() * 40, 2 + rng() * 3);

  // the trodden path: slush and the paving showing through, with footprints
  const pathTop = y0 + h * (near ? 0.4 : 0.35);
  const pathH = h * (near ? 0.32 : 0.4);
  g.fillStyle(slush, 0.85);
  for (let x = 0; x < W; x += 16) g.fillEllipse(x + 8, pathTop + pathH / 2 + Math.sin(x * 0.05) * 3, 30, pathH + Math.sin(x * 0.11) * 4);
  g.lineStyle(1.5, shade(p.sidewalkJoint, -0.1), 0.6);
  for (let x = 0; x < W; x += SLAB / 2) g.lineBetween(x, pathTop + 2, x, pathTop + pathH - 2);
  g.fillStyle(shade(slush, -0.25), 0.85);
  for (let x = 6; x < W; x += 32) {
    const left = (x / 32) % 2 === 0;
    g.fillEllipse(x, pathTop + pathH * (left ? 0.3 : 0.68), near ? 9 : 5, near ? 4.5 : 3);
  }

  // drifts: a thick row along the kerb and a lower one at the far side, scalloped so they look piled up
  const drift = (yBase: number, rad: number, step: number): void => {
    for (let k = 0; k < W / step; k++) {
      const r = rad * (0.75 + 0.5 * Math.sin(k * 1.7 + 1) * Math.sin(k * 0.6));
      g.fillStyle(snow, 1);
      g.fillEllipse(k * step + step / 2, yBase, step * 1.5, r * 1.6);
    }
    g.fillStyle(snowShade, 0.55);
    for (let k = 0; k < W / step; k++) g.fillEllipse(k * step + step * 0.7, yBase + rad * 0.45, step * 0.9, rad * 0.5);
  };
  drift(y0 + (near ? 3 : 2), near ? 15 : 7, 32);
  drift(y0 + h - (near ? 2 : 1), near ? 13 : 5, 40);
  // the kerb and the road edge get snow too
  g.fillStyle(snow, 1);
  g.fillRect(0, y0 - (near ? 16 : 10), W, near ? 5 : 3);

  // ice: a couple of glossy bluish patches on the path
  for (let i = 0; i < (near ? 2 : 1); i++) {
    const ix = 70 + rng() * (W - 140);
    g.fillStyle(night ? 0x5a70a0 : 0xbfdcee, 0.9);
    g.fillEllipse(ix, pathTop + pathH * 0.55, near ? 46 : 24, near ? 12 : 6);
    g.fillStyle(0xffffff, 0.8);
    g.fillEllipse(ix - 8, pathTop + pathH * 0.5, near ? 16 : 8, near ? 3 : 2);
  }
}
