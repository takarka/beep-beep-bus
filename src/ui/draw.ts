import Phaser from 'phaser';
import { C } from '../config';
import type { StopPlace } from '../core/level';

type G = Phaser.GameObjects.Graphics;

export function starPoints(x: number, y: number, ro: number, ri: number, n = 5): Phaser.Math.Vector2[] {
  const pts: Phaser.Math.Vector2[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const r = i % 2 === 0 ? ro : ri;
    pts.push(new Phaser.Math.Vector2(x + Math.cos(a) * r, y + Math.sin(a) * r));
  }
  return pts;
}

export function drawStar(g: G, x: number, y: number, ro: number, fill: number, stroke: number | null = C.ink, lw = 4): void {
  const pts = starPoints(x, y, ro, ro * 0.48);
  g.fillStyle(fill, 1);
  g.fillPoints(pts, true);
  if (stroke !== null) {
    g.lineStyle(lw, stroke, 1);
    g.strokePoints(pts, true, true);
  }
}

/**
 * Simple vector icons, drawn centred at (0, 0) inside a box of size `s`.
 * Keeping icons in code means no image assets and they scale crisply.
 */
export const Icons = {
  play(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillTriangle(-s * 0.28, -s * 0.36, -s * 0.28, s * 0.36, s * 0.38, 0);
  },
  arrowRight(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillRect(-s * 0.34, -s * 0.11, s * 0.4, s * 0.22);
    g.fillTriangle(s * 0.02, -s * 0.32, s * 0.02, s * 0.32, s * 0.38, 0);
  },
  arrowLeft(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillRect(-s * 0.06, -s * 0.11, s * 0.4, s * 0.22);
    g.fillTriangle(-s * 0.02, -s * 0.32, -s * 0.02, s * 0.32, -s * 0.38, 0);
  },
  home(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillTriangle(-s * 0.38, -s * 0.02, s * 0.38, -s * 0.02, 0, -s * 0.38);
    g.fillRect(-s * 0.26, -s * 0.04, s * 0.52, s * 0.36);
  },
  pause(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillRoundedRect(-s * 0.26, -s * 0.3, s * 0.18, s * 0.6, 3);
    g.fillRoundedRect(s * 0.08, -s * 0.3, s * 0.18, s * 0.6, 3);
  },
  sound(g: G, s: number, on: boolean, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillRect(-s * 0.34, -s * 0.12, s * 0.16, s * 0.24);
    g.fillTriangle(-s * 0.2, -s * 0.12, -s * 0.2, s * 0.12, 0, -s * 0.32);
    g.fillTriangle(-s * 0.2, s * 0.12, 0, s * 0.32, 0, -s * 0.32);
    g.lineStyle(s * 0.07, color, 1);
    if (on) {
      g.beginPath();
      g.arc(0, 0, s * 0.18, -0.9, 0.9);
      g.strokePath();
      g.beginPath();
      g.arc(0, 0, s * 0.32, -0.9, 0.9);
      g.strokePath();
    } else {
      g.lineBetween(s * 0.1, -s * 0.14, s * 0.36, s * 0.14);
      g.lineBetween(s * 0.1, s * 0.14, s * 0.36, -s * 0.14);
    }
  },
  music(g: G, s: number, on: boolean, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillEllipse(-s * 0.16, s * 0.22, s * 0.24, s * 0.18);
    g.fillEllipse(s * 0.2, s * 0.14, s * 0.24, s * 0.18);
    g.fillRect(-s * 0.06, -s * 0.3, s * 0.07, s * 0.52);
    g.fillRect(s * 0.3, -s * 0.38, s * 0.07, s * 0.52);
    g.fillPoints(
      [
        new Phaser.Math.Vector2(-s * 0.06, -s * 0.3),
        new Phaser.Math.Vector2(s * 0.37, -s * 0.38),
        new Phaser.Math.Vector2(s * 0.37, -s * 0.24),
        new Phaser.Math.Vector2(-s * 0.06, -s * 0.16),
      ],
      true,
    );
    if (!on) {
      g.lineStyle(s * 0.08, C.red, 1);
      g.lineBetween(-s * 0.38, -s * 0.38, s * 0.38, s * 0.38);
    }
  },
  voice(g: G, s: number, on: boolean, color: number = C.cream) {
    // Speech bubble with little dots inside
    g.fillStyle(color, 1);
    g.fillRoundedRect(-s * 0.34, -s * 0.28, s * 0.68, s * 0.44, s * 0.14);
    g.fillTriangle(-s * 0.14, s * 0.14, -s * 0.26, s * 0.34, s * 0.04, s * 0.14);
    g.fillStyle(C.ink, 0.75);
    for (const dx of [-0.15, 0, 0.15]) g.fillCircle(s * dx, -s * 0.06, s * 0.045);
    if (!on) {
      g.lineStyle(s * 0.08, C.red, 1);
      g.lineBetween(-s * 0.38, -s * 0.38, s * 0.38, s * 0.38);
    }
  },
  retry(g: G, s: number, color: number = C.cream) {
    g.lineStyle(s * 0.12, color, 1);
    g.beginPath();
    g.arc(0, 0, s * 0.27, -2.6, 2.2);
    g.strokePath();
    g.fillStyle(color, 1);
    const ax = Math.cos(-2.6) * s * 0.27;
    const ay = Math.sin(-2.6) * s * 0.27;
    g.fillTriangle(ax - s * 0.17, ay - s * 0.02, ax + s * 0.13, ay - s * 0.14, ax + s * 0.05, ay + s * 0.18);
  },
  sun(g: G, s: number, color: number = C.yellow) {
    g.fillStyle(color, 1);
    g.fillCircle(0, 0, s * 0.19);
    g.lineStyle(s * 0.07, color, 1);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.lineBetween(Math.cos(a) * s * 0.28, Math.sin(a) * s * 0.28, Math.cos(a) * s * 0.4, Math.sin(a) * s * 0.4);
    }
  },
  /** Crescent moon; `bg` is the colour of the button behind it. */
  moon(g: G, s: number, bg: number, color: number = 0xfff3d6) {
    g.fillStyle(color, 1);
    g.fillCircle(0, 0, s * 0.3);
    g.fillStyle(bg, 1);
    g.fillCircle(s * 0.15, -s * 0.1, s * 0.27);
  },
  leaf(g: G, s: number, color: number = 0xffffff) {
    const pts: Phaser.Math.Vector2[] = [];
    const rot = -0.7;
    const put = (x: number, y: number) =>
      pts.push(new Phaser.Math.Vector2(x * Math.cos(rot) - y * Math.sin(rot), x * Math.sin(rot) + y * Math.cos(rot)));
    for (let i = 0; i <= 10; i++) put(-s * 0.36 + (i / 10) * s * 0.72, -Math.sin((i / 10) * Math.PI) * s * 0.22);
    for (let i = 10; i >= 0; i--) put(-s * 0.36 + (i / 10) * s * 0.72, Math.sin((i / 10) * Math.PI) * s * 0.22);
    g.fillStyle(color, 1);
    g.fillPoints(pts, true);
    g.lineStyle(s * 0.04, C.ink, 0.6);
    g.lineBetween(-s * 0.3 * Math.cos(rot), -s * 0.3 * Math.sin(rot), s * 0.36 * Math.cos(rot), s * 0.36 * Math.sin(rot));
  },
  snowflake(g: G, s: number, color: number = 0xffffff) {
    g.lineStyle(s * 0.07, color, 1);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI;
      g.lineBetween(-Math.cos(a) * s * 0.36, -Math.sin(a) * s * 0.36, Math.cos(a) * s * 0.36, Math.sin(a) * s * 0.36);
    }
    g.fillStyle(color, 1);
    g.fillCircle(0, 0, s * 0.08);
  },
  flower(g: G, s: number) {
    g.fillStyle(0xffffff, 1);
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i / 5) * Math.PI * 2;
      g.fillCircle(Math.cos(a) * s * 0.18, Math.sin(a) * s * 0.18, s * 0.13);
    }
    g.fillStyle(C.yellow, 1);
    g.fillCircle(0, 0, s * 0.1);
  },
  /** Cloud with rain drops or snow dots under it. */
  cloudPrecip(g: G, s: number, snow: boolean, color: number = 0xffffff) {
    g.fillStyle(color, 1);
    g.fillCircle(-s * 0.15, -s * 0.12, s * 0.14);
    g.fillCircle(s * 0.04, -s * 0.2, s * 0.18);
    g.fillCircle(s * 0.2, -s * 0.1, s * 0.13);
    g.fillRoundedRect(-s * 0.3, -s * 0.14, s * 0.6, s * 0.16, s * 0.08);
    if (snow) {
      for (const x of [-0.18, 0, 0.18]) g.fillCircle(x * s, s * 0.22 + (x === 0 ? s * 0.06 : 0), s * 0.05);
    } else {
      g.lineStyle(s * 0.06, 0x9ad0ff, 1);
      for (const x of [-0.18, 0, 0.18]) g.lineBetween(x * s + s * 0.04, s * 0.14, x * s - s * 0.04, s * 0.32);
    }
  },
  /** Horizontal mist bars for the fog toggle. */
  fog(g: G, s: number) {
    g.fillStyle(0xffffff, 0.92);
    for (const [y, w] of [[-0.2, 0.56], [0, 0.7], [0.2, 0.48]] as const) {
      g.fillRoundedRect(-s * (w / 2), s * y - s * 0.055, s * w, s * 0.11, s * 0.055);
    }
  },
  /** Sun peeking out from behind a cloud: the "weather" menu button. */
  weather(g: G, s: number) {
    g.fillStyle(C.yellow, 1);
    g.fillCircle(-s * 0.12, -s * 0.12, s * 0.2);
    g.lineStyle(s * 0.06, C.yellow, 1);
    for (let i = 0; i < 6; i++) {
      const a = Math.PI + (i / 5) * (Math.PI * 1.2) - 0.1;
      g.lineBetween(-s * 0.12 + Math.cos(a) * s * 0.27, -s * 0.12 + Math.sin(a) * s * 0.27, -s * 0.12 + Math.cos(a) * s * 0.37, -s * 0.12 + Math.sin(a) * s * 0.37);
    }
    g.fillStyle(0xffffff, 1);
    g.fillCircle(-s * 0.02, s * 0.12, s * 0.13);
    g.fillCircle(s * 0.14, s * 0.04, s * 0.17);
    g.fillCircle(s * 0.28, s * 0.14, s * 0.11);
    g.fillRoundedRect(-s * 0.15, s * 0.1, s * 0.5, s * 0.15, s * 0.07);
  },
  plus(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillRoundedRect(-s * 0.3, -s * 0.07, s * 0.6, s * 0.14, s * 0.05);
    g.fillRoundedRect(-s * 0.07, -s * 0.3, s * 0.14, s * 0.6, s * 0.05);
  },
  cross(g: G, s: number, color: number = C.cream) {
    g.lineStyle(s * 0.14, color, 1);
    g.lineBetween(-s * 0.24, -s * 0.24, s * 0.24, s * 0.24);
    g.lineBetween(-s * 0.24, s * 0.24, s * 0.24, -s * 0.24);
  },
  pencil(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillPoints(
      [
        new Phaser.Math.Vector2(-s * 0.3, s * 0.3),
        new Phaser.Math.Vector2(-s * 0.26, s * 0.1),
        new Phaser.Math.Vector2(s * 0.18, -s * 0.34),
        new Phaser.Math.Vector2(s * 0.34, -s * 0.18),
        new Phaser.Math.Vector2(-s * 0.1, s * 0.26),
      ],
      true,
    );
    g.fillStyle(C.ink, 0.35);
    g.fillTriangle(-s * 0.3, s * 0.3, -s * 0.26, s * 0.1, -s * 0.1, s * 0.26);
  },
  /** Flame: the nitro boost. */
  flame(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillPoints(
      [
        new Phaser.Math.Vector2(0, -s * 0.42),
        new Phaser.Math.Vector2(s * 0.22, -s * 0.1),
        new Phaser.Math.Vector2(s * 0.3, s * 0.12),
        new Phaser.Math.Vector2(s * 0.14, s * 0.38),
        new Phaser.Math.Vector2(-s * 0.14, s * 0.38),
        new Phaser.Math.Vector2(-s * 0.3, s * 0.12),
        new Phaser.Math.Vector2(-s * 0.18, -s * 0.14),
        new Phaser.Math.Vector2(-s * 0.06, s * 0.02),
      ],
      true,
    );
    g.fillStyle(C.orange, 1);
    g.fillCircle(0, s * 0.18, s * 0.11);
  },
  /** Lane-change arrow (up to the passing lane, or down back to the main lane). */
  laneChange(g: G, s: number, up = true, color: number = C.cream) {
    const dir = up ? -1 : 1;
    // dashed lane divider across the middle
    g.fillStyle(color, 0.5);
    g.fillRoundedRect(-s * 0.36, -s * 0.03, s * 0.18, s * 0.06, s * 0.02);
    g.fillRoundedRect(s * 0.18, -s * 0.03, s * 0.18, s * 0.06, s * 0.02);
    // bold arrow pointing to the target lane
    g.fillStyle(color, 1);
    g.fillRoundedRect(-s * 0.09, up ? -s * 0.06 : -s * 0.34, s * 0.18, s * 0.4, s * 0.05);
    g.fillTriangle(0, dir * s * 0.38, -s * 0.26, dir * s * 0.04, s * 0.26, dir * s * 0.04);
  },
  /** A fuel pump: the sign of the gas station. */
  pump(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillRoundedRect(-s * 0.3, -s * 0.38, s * 0.4, s * 0.74, s * 0.07);
    g.fillRect(-s * 0.36, s * 0.32, s * 0.52, s * 0.08);
    g.fillStyle(C.ink, 1);
    g.fillRect(-s * 0.23, -s * 0.3, s * 0.26, s * 0.17);
    g.lineStyle(s * 0.07, color, 1);
    g.beginPath();
    g.moveTo(s * 0.1, -s * 0.2);
    g.lineTo(s * 0.28, -s * 0.12);
    g.lineTo(s * 0.28, s * 0.14);
    g.strokePath();
    g.fillRect(s * 0.22, s * 0.12, s * 0.12, s * 0.12);
  },
  /** A ring spanner: "repair / condition of the bus". */
  wrench(g: G, s: number, color: number = C.cream) {
    g.lineStyle(s * 0.17, color, 1);
    g.lineBetween(-s * 0.32, s * 0.32, s * 0.08, -s * 0.08);
    g.lineStyle(s * 0.12, color, 1);
    g.strokeCircle(s * 0.2, -s * 0.2, s * 0.18);
  },
  /** A road that forks in two: "a junction". */
  fork(g: G, s: number, color: number = C.cream) {
    g.lineStyle(s * 0.14, color, 1);
    g.lineBetween(0, s * 0.38, 0, -s * 0.02);
    g.lineBetween(0, -s * 0.02, -s * 0.3, -s * 0.34);
    g.lineBetween(0, -s * 0.02, s * 0.3, -s * 0.34);
    g.fillStyle(color, 1);
    g.fillTriangle(-s * 0.4, -s * 0.2, -s * 0.18, -s * 0.44, -s * 0.12, -s * 0.2);
    g.fillTriangle(s * 0.4, -s * 0.2, s * 0.18, -s * 0.44, s * 0.12, -s * 0.2);
  },
  /** A snowflake: "snowballs". */
  snow(g: G, s: number, color: number = C.cream) {
    g.lineStyle(s * 0.1, color, 1);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI;
      g.lineBetween(-Math.cos(a) * s * 0.4, -Math.sin(a) * s * 0.4, Math.cos(a) * s * 0.4, Math.sin(a) * s * 0.4);
    }
    g.fillStyle(color, 1);
    g.fillCircle(0, 0, s * 0.1);
  },
  /** A tyre with a hub: "change the wheels". */
  tyre(g: G, s: number, color: number = C.cream) {
    g.lineStyle(s * 0.16, color, 1);
    g.strokeCircle(0, 0, s * 0.3);
    g.fillStyle(color, 1);
    g.fillCircle(0, 0, s * 0.1);
    g.lineStyle(s * 0.06, color, 1);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      g.lineBetween(Math.cos(a) * s * 0.1, Math.sin(a) * s * 0.1, Math.cos(a) * s * 0.26, Math.sin(a) * s * 0.26);
    }
  },
  /** A paint roller: "paint the stripe". */
  roller(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillRoundedRect(-s * 0.36, -s * 0.34, s * 0.62, s * 0.24, s * 0.08);
    g.lineStyle(s * 0.07, color, 1);
    g.lineBetween(s * 0.26, -s * 0.22, s * 0.34, -s * 0.22);
    g.lineBetween(s * 0.34, -s * 0.22, s * 0.34, s * 0.06);
    g.lineBetween(s * 0.34, s * 0.06, -s * 0.02, s * 0.06);
    g.lineStyle(s * 0.1, color, 1);
    g.lineBetween(-s * 0.02, s * 0.06, -s * 0.02, s * 0.36);
  },
  /** Car horn: a flared trumpet with sound waves. */
  horn(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillPoints(
      [
        new Phaser.Math.Vector2(-s * 0.38, -s * 0.1),
        new Phaser.Math.Vector2(-s * 0.1, -s * 0.1),
        new Phaser.Math.Vector2(s * 0.14, -s * 0.3),
        new Phaser.Math.Vector2(s * 0.14, s * 0.3),
        new Phaser.Math.Vector2(-s * 0.1, s * 0.1),
        new Phaser.Math.Vector2(-s * 0.38, s * 0.1),
      ],
      true,
    );
    g.lineStyle(s * 0.07, color, 1);
    for (const rr of [0.2, 0.34]) {
      g.beginPath();
      g.arc(s * 0.14, 0, s * rr, -0.8, 0.8);
      g.strokePath();
    }
  },
  /** Steering wheel: the "helper drives for you" switch. */
  wheel(g: G, s: number, color: number = C.cream) {
    g.lineStyle(s * 0.1, color, 1);
    g.strokeCircle(0, 0, s * 0.3);
    g.lineBetween(-s * 0.3, 0, -s * 0.08, 0);
    g.lineBetween(s * 0.08, 0, s * 0.3, 0);
    g.lineBetween(0, s * 0.08, 0, s * 0.3);
    g.fillStyle(color, 1);
    g.fillCircle(0, 0, s * 0.1);
  },
  fullscreen(g: G, s: number, color: number = C.cream) {
    g.lineStyle(s * 0.1, color, 1);
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      g.beginPath();
      g.moveTo(sx * s * 0.34, sy * s * 0.12);
      g.lineTo(sx * s * 0.34, sy * s * 0.34);
      g.lineTo(sx * s * 0.12, sy * s * 0.34);
      g.strokePath();
    }
  },
  /** Little bus (used for "back to the factory"). */
  bus(g: G, s: number, color: number = C.yellow) {
    g.lineStyle(Math.max(2, s * 0.05), C.ink, 1);
    g.fillStyle(color, 1);
    g.fillRoundedRect(-s * 0.4, -s * 0.26, s * 0.8, s * 0.42, { tl: s * 0.06, tr: s * 0.16, bl: s * 0.04, br: s * 0.04 });
    g.strokeRoundedRect(-s * 0.4, -s * 0.26, s * 0.8, s * 0.42, { tl: s * 0.06, tr: s * 0.16, bl: s * 0.04, br: s * 0.04 });
    g.fillStyle(C.glass, 1);
    g.fillRect(-s * 0.32, -s * 0.18, s * 0.18, s * 0.14);
    g.fillRect(-s * 0.08, -s * 0.18, s * 0.18, s * 0.14);
    g.fillRect(s * 0.16, -s * 0.18, s * 0.16, s * 0.14);
    g.fillStyle(C.ink, 1);
    g.fillCircle(-s * 0.2, s * 0.18, s * 0.1);
    g.fillCircle(s * 0.22, s * 0.18, s * 0.1);
  },
  /** A little car (other road users). */
  car(g: G, s: number, color: number = C.red) {
    g.lineStyle(Math.max(2, s * 0.05), C.ink, 1);
    g.fillStyle(color, 1);
    g.fillRoundedRect(-s * 0.42, -s * 0.02, s * 0.84, s * 0.24, s * 0.06);
    g.strokeRoundedRect(-s * 0.42, -s * 0.02, s * 0.84, s * 0.24, s * 0.06);
    g.fillRoundedRect(-s * 0.24, -s * 0.24, s * 0.46, s * 0.24, { tl: s * 0.1, tr: s * 0.12, bl: 0, br: 0 });
    g.strokeRoundedRect(-s * 0.24, -s * 0.24, s * 0.46, s * 0.24, { tl: s * 0.1, tr: s * 0.12, bl: 0, br: 0 });
    g.fillStyle(C.glass, 1);
    g.fillRect(-s * 0.18, -s * 0.18, s * 0.16, s * 0.14);
    g.fillRect(s * 0.02, -s * 0.18, s * 0.14, s * 0.14);
    g.fillStyle(C.ink, 1);
    g.fillCircle(-s * 0.24, s * 0.22, s * 0.09);
    g.fillCircle(s * 0.24, s * 0.22, s * 0.09);
  },
  dice(g: G, s: number) {
    g.fillStyle(C.cream, 1);
    g.fillRoundedRect(-s * 0.32, -s * 0.32, s * 0.64, s * 0.64, s * 0.12);
    g.fillStyle(C.ink, 1);
    for (const [x, y] of [[-1, -1], [1, 1], [0, 0], [1, -1], [-1, 1]] as const)
      g.fillCircle(x * s * 0.15, y * s * 0.15, s * 0.06);
  },
  backspace(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillPoints(
      [
        new Phaser.Math.Vector2(-s * 0.38, 0),
        new Phaser.Math.Vector2(-s * 0.16, -s * 0.24),
        new Phaser.Math.Vector2(s * 0.36, -s * 0.24),
        new Phaser.Math.Vector2(s * 0.36, s * 0.24),
        new Phaser.Math.Vector2(-s * 0.16, s * 0.24),
      ],
      true,
    );
    g.lineStyle(s * 0.07, C.ink, 1);
    g.lineBetween(-s * 0.02, -s * 0.1, s * 0.2, s * 0.1);
    g.lineBetween(-s * 0.02, s * 0.1, s * 0.2, -s * 0.1);
  },
  check(g: G, s: number, color: number = C.cream) {
    g.lineStyle(s * 0.14, color, 1);
    g.beginPath();
    g.moveTo(-s * 0.3, 0);
    g.lineTo(-s * 0.08, s * 0.22);
    g.lineTo(s * 0.32, -s * 0.22);
    g.strokePath();
  },
  person(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.fillCircle(0, -s * 0.2, s * 0.15);
    g.fillRoundedRect(-s * 0.2, -s * 0.02, s * 0.4, s * 0.38, { tl: s * 0.18, tr: s * 0.18, bl: 2, br: 2 });
  },
  flag(g: G, s: number) {
    g.fillStyle(C.ink, 1);
    g.fillRect(-s * 0.3, -s * 0.38, s * 0.07, s * 0.76);
    const cell = s * 0.13;
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++) {
        g.fillStyle((i + j) % 2 === 0 ? C.cream : C.ink, 1);
        g.fillRect(-s * 0.23 + i * cell, -s * 0.38 + j * cell, cell, cell);
      }
    g.lineStyle(2, C.ink, 1);
    g.strokeRect(-s * 0.23, -s * 0.38, cell * 4, cell * 3);
  },
  /** Postcard with a picture frame, stamp and text lines. */
  postcard(g: G, s: number, color: number = C.cream) {
    g.fillStyle(color, 1);
    g.lineStyle(Math.max(2, s * 0.06), C.ink, 1);
    g.fillRoundedRect(-s * 0.4, -s * 0.28, s * 0.8, s * 0.56, s * 0.08);
    g.strokeRoundedRect(-s * 0.4, -s * 0.28, s * 0.8, s * 0.56, s * 0.08);
    // picture box on the left
    g.fillStyle(C.blue, 1);
    g.fillRoundedRect(-s * 0.32, -s * 0.18, s * 0.32, s * 0.36, s * 0.04);
    g.fillStyle(C.yellow, 1);
    g.fillCircle(-s * 0.22, -s * 0.08, s * 0.06);
    g.fillStyle(C.green, 1);
    g.fillTriangle(-s * 0.32, s * 0.18, -s * 0.16, -s * 0.02, 0, s * 0.18);
    // stamp in top right
    g.fillStyle(C.red, 1);
    g.fillRect(s * 0.18, -s * 0.2, s * 0.14, s * 0.14);
    // text lines on the right
    g.lineStyle(Math.max(2, s * 0.05), C.ink, 0.7);
    g.lineBetween(s * 0.06, s * 0.04, s * 0.32, s * 0.04);
    g.lineBetween(s * 0.06, s * 0.15, s * 0.26, s * 0.15);
  },
  /** Gas pedal: green, with forward chevrons. */
  gas(g: G, s: number) {
    g.fillStyle(C.cream, 1);
    for (const dx of [-0.16, 0.12]) {
      g.fillPoints(
        [
          new Phaser.Math.Vector2(s * (dx - 0.12), -s * 0.26),
          new Phaser.Math.Vector2(s * (dx + 0.06), -s * 0.26),
          new Phaser.Math.Vector2(s * (dx + 0.24), 0),
          new Phaser.Math.Vector2(s * (dx + 0.06), s * 0.26),
          new Phaser.Math.Vector2(s * (dx - 0.12), s * 0.26),
          new Phaser.Math.Vector2(s * (dx + 0.06), 0),
        ],
        true,
      );
    }
  },
  /** Brake pedal: an open hand ("stop"). */
  brake(g: G, s: number) {
    g.fillStyle(C.cream, 1);
    g.fillRoundedRect(-s * 0.22, -s * 0.06, s * 0.44, s * 0.36, s * 0.12);
    for (let i = 0; i < 4; i++) g.fillRoundedRect(-s * 0.22 + i * s * 0.115, -s * 0.34, s * 0.09, s * 0.34, s * 0.045);
    g.fillRoundedRect(s * 0.16, -s * 0.06, s * 0.2, s * 0.09, s * 0.045);
  },
};

/** Traffic-light pictogram used in hints. */
export function drawMiniLight(g: G, s: number, lit: 'red' | 'yellow' | 'green'): void {
  g.fillStyle(C.ink, 1);
  g.fillRoundedRect(-s * 0.2, -s * 0.46, s * 0.4, s * 0.92, s * 0.1);
  const on = { red: C.red, yellow: C.yellow, green: C.green };
  (['red', 'yellow', 'green'] as const).forEach((c, i) => {
    g.fillStyle(c === lit ? on[c] : 0x555060, 1);
    g.fillCircle(0, -s * 0.3 + i * s * 0.3, s * 0.12);
  });
}

/** Round blue bus-stop sign with a little bus. */
export function drawStopSign(g: G, x: number, y: number, r: number): void {
  g.fillStyle(C.blue, 1);
  g.lineStyle(4, C.ink, 1);
  g.fillCircle(x, y, r);
  g.strokeCircle(x, y, r);
  g.fillStyle(C.cream, 1);
  g.fillRoundedRect(x - r * 0.6, y - r * 0.38, r * 1.2, r * 0.6, r * 0.12);
  g.fillStyle(C.blue, 1);
  g.fillRect(x - r * 0.48, y - r * 0.28, r * 0.28, r * 0.2);
  g.fillRect(x - r * 0.14, y - r * 0.28, r * 0.28, r * 0.2);
  g.fillRect(x + r * 0.2, y - r * 0.28, r * 0.26, r * 0.2);
  g.fillStyle(C.cream, 1);
  g.fillCircle(x - r * 0.32, y + r * 0.3, r * 0.14);
  g.fillCircle(x + r * 0.32, y + r * 0.3, r * 0.14);
}

/** Blue square pedestrian-crossing sign with a white triangle and a walking figure. */
export function drawCrosswalkSign(g: G, x: number, y: number, r: number): void {
  g.fillStyle(C.blue, 1);
  g.lineStyle(4, C.ink, 1);
  g.fillRoundedRect(x - r, y - r, r * 2, r * 2, r * 0.25);
  g.strokeRoundedRect(x - r, y - r, r * 2, r * 2, r * 0.25);
  g.fillStyle(C.cream, 1);
  g.fillTriangle(x, y - r * 0.72, x + r * 0.72, y + r * 0.65, x - r * 0.72, y + r * 0.65);
  // little walking person inside
  g.fillStyle(C.ink, 1);
  g.fillCircle(x, y - r * 0.2, r * 0.14);
  g.lineStyle(Math.max(2, r * 0.13), C.ink, 1);
  g.lineBetween(x, y - r * 0.06, x, y + r * 0.28);
  g.lineBetween(x, y + r * 0.26, x - r * 0.18, y + r * 0.56);
  g.lineBetween(x, y + r * 0.26, x + r * 0.18, y + r * 0.56);
  g.lineBetween(x - r * 0.16, y + r * 0.1, x + r * 0.16, y + r * 0.04);
}

/** Red octagonal STOP road sign with a crisp white rim. */
export function drawRoadStopSign(g: G, x: number, y: number, r: number): void {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) * Math.PI) / 4;
    pts.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r });
  }
  g.fillStyle(C.red, 1);
  g.lineStyle(4, C.ink, 1);
  g.fillPoints(pts, true);
  g.strokePoints(pts, true, true);
  const inner = pts.map((p) => ({ x: x + (p.x - x) * 0.84, y: y + (p.y - y) * 0.84 }));
  g.lineStyle(Math.max(2, r * 0.1), C.cream, 1);
  g.strokePoints(inner, true, true);
}

/** Triangular warning sign with two little running children. */
export function drawChildrenSign(g: G, x: number, y: number, r: number): void {
  const pts = [
    { x, y: y - r },
    { x: x + r * 0.96, y: y + r * 0.78 },
    { x: x - r * 0.96, y: y + r * 0.78 },
  ];
  g.fillStyle(C.cream, 1);
  g.lineStyle(Math.max(4, r * 0.18), C.red, 1);
  g.fillPoints(pts, true);
  g.strokePoints(pts, true, true);
  // two silhouettes inside
  g.fillStyle(C.ink, 1);
  g.fillCircle(x - r * 0.2, y - r * 0.05, r * 0.13);
  g.fillCircle(x + r * 0.22, y + r * 0.05, r * 0.11);
  g.lineStyle(Math.max(2, r * 0.11), C.ink, 1);
  g.lineBetween(x - r * 0.2, y + r * 0.08, x - r * 0.2, y + r * 0.36);
  g.lineBetween(x - r * 0.2, y + r * 0.34, x - r * 0.36, y + r * 0.58);
  g.lineBetween(x - r * 0.2, y + r * 0.34, x - r * 0.04, y + r * 0.58);
  g.lineBetween(x + r * 0.22, y + r * 0.16, x + r * 0.22, y + r * 0.42);
  g.lineBetween(x + r * 0.22, y + r * 0.4, x + r * 0.08, y + r * 0.58);
  g.lineBetween(x + r * 0.22, y + r * 0.4, x + r * 0.38, y + r * 0.58);
}

/** Colourful destination badge for a bus stop or passenger speech bubble (park / school / shop / circus). */
export function drawPlaceIcon(g: G, place: StopPlace, x: number, y: number, r: number): void {
  const bg: Record<StopPlace, number> = {
    park: 0x5ea85b,
    school: C.yellow,
    shop: 0x3a86ff,
    circus: C.red,
  };
  g.fillStyle(bg[place], 1);
  g.lineStyle(Math.max(2, r * 0.14), C.ink, 1);
  g.fillCircle(x, y, r);
  g.strokeCircle(x, y, r);

  switch (place) {
    case 'park': {
      // Tree trunk + lush crown + tiny flower
      g.fillStyle(0x6b3e26, 1);
      g.fillRect(x - r * 0.1, y + r * 0.06, r * 0.2, r * 0.44);
      g.fillStyle(0x9be070, 1);
      g.lineStyle(Math.max(1.5, r * 0.08), C.ink, 1);
      g.fillCircle(x, y - r * 0.14, r * 0.42);
      g.strokeCircle(x, y - r * 0.14, r * 0.42);
      g.fillStyle(C.yellow, 1);
      g.fillCircle(x + r * 0.22, y - r * 0.24, r * 0.1);
      break;
    }
    case 'school': {
      // Little schoolhouse / open book
      g.fillStyle(C.cream, 1);
      g.lineStyle(Math.max(1.5, r * 0.08), C.ink, 1);
      g.fillRect(x - r * 0.44, y - r * 0.08, r * 0.88, r * 0.52);
      g.strokeRect(x - r * 0.44, y - r * 0.08, r * 0.88, r * 0.52);
      g.fillStyle(C.red, 1);
      g.fillTriangle(x - r * 0.54, y - r * 0.06, x, y - r * 0.56, x + r * 0.54, y - r * 0.06);
      g.strokeTriangle(x - r * 0.54, y - r * 0.06, x, y - r * 0.56, x + r * 0.54, y - r * 0.06);
      g.fillStyle(C.ink, 1);
      g.fillRect(x - r * 0.12, y + r * 0.14, r * 0.24, r * 0.3);
      break;
    }
    case 'shop': {
      // Shopping bag with handles
      g.lineStyle(Math.max(2, r * 0.1), C.cream, 1);
      g.beginPath();
      g.arc(x, y - r * 0.24, r * 0.2, Math.PI, 0, false);
      g.strokePath();
      g.fillStyle(C.orange, 1);
      g.lineStyle(Math.max(1.5, r * 0.08), C.ink, 1);
      g.fillRoundedRect(x - r * 0.4, y - r * 0.22, r * 0.8, r * 0.66, r * 0.1);
      g.strokeRoundedRect(x - r * 0.4, y - r * 0.22, r * 0.8, r * 0.66, r * 0.1);
      g.fillStyle(C.yellow, 1);
      g.fillCircle(x, y + r * 0.1, r * 0.14);
      break;
    }
    case 'circus': {
      // Striped circus tent
      g.fillStyle(C.cream, 1);
      g.lineStyle(Math.max(1.5, r * 0.08), C.ink, 1);
      g.fillTriangle(x - r * 0.52, y + r * 0.36, x, y - r * 0.48, x + r * 0.52, y + r * 0.36);
      g.strokeTriangle(x - r * 0.52, y + r * 0.36, x, y - r * 0.48, x + r * 0.52, y + r * 0.36);
      g.fillStyle(C.yellow, 1);
      g.fillTriangle(x - r * 0.18, y + r * 0.36, x, y - r * 0.48, x + r * 0.18, y + r * 0.36);
      g.fillStyle(C.ink, 1);
      g.fillRect(x - r * 0.1, y + r * 0.12, r * 0.2, r * 0.24);
      g.fillStyle(C.yellow, 1);
      g.fillCircle(x, y - r * 0.52, r * 0.09);
      break;
    }
  }
}
