import Phaser from 'phaser';
import { C } from '../config';
import type { LightState } from '../core/traffic';

type G = Phaser.GameObjects.Graphics;

const METAL = 0x4a4650;
const HOUSING = 0x2f2b35;
const HOUSING_SIDE = 0x1f1c24;
const OFF = 0x4a4452;
const COLORS: Record<LightState, number> = { red: C.red, yellow: C.yellow, green: C.green };
const ORDER: readonly LightState[] = ['red', 'yellow', 'green'];

const HEAD_H = 84;

/**
 * One traffic-light post as seen from the side of the road: a thin pole with the car head and the pedestrian head on it.
 * Real heads are turned a little towards the street, so that the drivers coming from the left and the people waiting
 * to cross can both see them: here the head is drawn at an angle (its face looks left and towards us, with the dark
 * side showing on the right), and the pedestrian head is turned towards us. `k` is the size of the heads (the far post
 * is smaller), (x, base) is where the pole stands and `poleH` how tall it is (the head sits on top of it), `state` is the car light.
 */
export function drawSignalPost(g: G, x: number, base: number, poleH: number, k: number, state: LightState, night: boolean): void {
  g.clear();
  const top = base - poleH;
  const lineW = Math.max(2, 2 * k);
  const pk = Math.min(k, 1.3); // the pole does not grow as much as the heads

  // the pole, with a foot
  g.fillStyle(METAL, 1);
  g.lineStyle(lineW, C.ink, 1);
  g.fillRect(x - 3.5 * pk, top, 7 * pk, base - top);
  g.strokeRect(x - 3.5 * pk, top, 7 * pk, base - top);
  g.fillRect(x - 7 * pk, base - 8 * pk, 14 * pk, 8 * pk);
  g.strokeRect(x - 7 * pk, base - 8 * pk, 14 * pk, 8 * pk);

  // the car head: front face (looks left and towards us) and the dark side on the right
  const hTop = top - HEAD_H * k;
  const fx0 = x - 19 * k; // the front face spans fx0..fx1, a bit squeezed because it is turned
  const fx1 = x + 3 * k;
  const sx1 = x + 12 * k;
  g.fillStyle(HOUSING_SIDE, 1);
  g.fillPoints([new Phaser.Math.Vector2(fx1, hTop), new Phaser.Math.Vector2(sx1, hTop + 5 * k), new Phaser.Math.Vector2(sx1, hTop + HEAD_H * k - 3 * k), new Phaser.Math.Vector2(fx1, hTop + HEAD_H * k)], true);
  g.lineStyle(lineW, C.ink, 1);
  g.strokePoints([new Phaser.Math.Vector2(fx1, hTop), new Phaser.Math.Vector2(sx1, hTop + 5 * k), new Phaser.Math.Vector2(sx1, hTop + HEAD_H * k - 3 * k), new Phaser.Math.Vector2(fx1, hTop + HEAD_H * k)], false, true);
  g.fillStyle(HOUSING, 1);
  g.fillRoundedRect(fx0, hTop, fx1 - fx0, HEAD_H * k, 4 * k);
  g.strokeRoundedRect(fx0, hTop, fx1 - fx0, HEAD_H * k, 4 * k);

  // the lamps: ellipses (the face is turned), each under a visor
  const cx = (fx0 + fx1) / 2;
  ORDER.forEach((s, i) => {
    const cy = hTop + (17 + i * 25) * k;
    const on = state === s;
    if (on) {
      g.fillStyle(COLORS[s], night ? 0.34 : 0.22);
      g.fillCircle(cx - 4 * k, cy, (night ? 30 : 22) * k);
    }
    g.fillStyle(on ? COLORS[s] : OFF, 1);
    g.fillEllipse(cx, cy, 15 * k, 18 * k);
    g.lineStyle(Math.max(1.5, 2 * k), C.ink, 1);
    g.strokeEllipse(cx, cy, 15 * k, 18 * k);
    if (on) {
      g.fillStyle(0xffffff, 0.65);
      g.fillEllipse(cx - 2.5 * k, cy - 3 * k, 4 * k, 5 * k);
    }
    // the visor over the lamp
    g.fillStyle(HOUSING_SIDE, 1);
    g.slice(cx, cy - 1 * k, 11 * k, Math.PI * 1.02, Math.PI * 1.98, false);
    g.fillPath();
  });

  // the pedestrian head: a small box turned towards us, lower on the same pole, with a red or a green figure
  const walk = state === 'red';
  const pw = 22 * k;
  const ph = 28 * k;
  const px = x + 16 * k - pw / 2;
  const py = top + 6 * k;
  g.fillStyle(METAL, 1);
  g.fillRect(x, py + ph * 0.4, 12 * k, 4 * k); // the arm that holds it
  g.fillStyle(HOUSING, 1);
  g.lineStyle(lineW, C.ink, 1);
  g.fillRoundedRect(px, py, pw, ph, 4 * k);
  g.strokeRoundedRect(px, py, pw, ph, 4 * k);
  const fcx = px + pw / 2;
  const col = walk ? C.green : C.red;
  if (walk && night) {
    g.fillStyle(col, 0.25);
    g.fillCircle(fcx, py + ph / 2, 18 * k);
  }
  g.fillStyle(col, 1);
  g.fillCircle(fcx, py + 6.5 * k, 2.6 * k); // head
  g.lineStyle(Math.max(1.6, 2.2 * k), col, 1);
  if (walk) {
    // walking: legs apart, an arm swinging
    g.lineBetween(fcx, py + 9 * k, fcx, py + 17 * k);
    g.lineBetween(fcx, py + 17 * k, fcx - 4 * k, py + 24 * k);
    g.lineBetween(fcx, py + 17 * k, fcx + 4 * k, py + 23 * k);
    g.lineBetween(fcx, py + 11 * k, fcx + 5 * k, py + 15 * k);
    g.lineBetween(fcx, py + 11 * k, fcx - 4 * k, py + 14 * k);
  } else {
    // standing: arms down, legs together
    g.lineBetween(fcx, py + 9 * k, fcx, py + 18 * k);
    g.lineBetween(fcx, py + 18 * k, fcx - 2 * k, py + 25 * k);
    g.lineBetween(fcx, py + 18 * k, fcx + 2 * k, py + 25 * k);
    g.lineBetween(fcx, py + 11 * k, fcx - 4 * k, py + 17 * k);
    g.lineBetween(fcx, py + 11 * k, fcx + 4 * k, py + 17 * k);
  }
}
