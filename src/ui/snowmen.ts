import Phaser from 'phaser';
import { audio } from '../audio/AudioEngine';
import { C, shade } from '../config';
import { SNOWMAN_HITS, type SnowmanHat, type SnowmanSpot } from '../core/snowmen';
import { SIDEWALK_FEET_Y } from './textures';

type G = Phaser.GameObjects.Graphics;

/** The size of the people on the pavement (the same as at the bus stops). */
const PAX_SCALE_SNOW = 0.85;

/** What is still standing: a snowman goes through these as it is hit (see `stagesFor`). */
interface Parts {
  hat: boolean;
  /** The scarf and the carrot nose. */
  trimmings: boolean;
  head: boolean;
  arms: boolean;
  /** 0 = the middle ball is gone, 1 = it has slumped, 2 = whole. */
  middle: 0 | 1 | 2;
  /** The bottom ball: whole, or slumped into a mound. */
  bottom: 'whole' | 'mound';
}

const WHOLE: Parts = { hat: true, trimmings: true, head: true, arms: true, middle: 2, bottom: 'whole' };

/**
 * What is left after `hits` taps: 1 knocks the hat off, 2 the scarf and nose, 3 the head, 4 the arms and the
 * middle ball slumps, `SNOWMAN_HITS` leaves only a heap of snow.
 */
export function partsAfter(hits: number): Parts {
  const n = Math.min(Math.max(hits, 0), SNOWMAN_HITS);
  return {
    hat: n < 1,
    trimmings: n < 2,
    head: n < 3,
    arms: n < 4,
    middle: n < 4 ? 2 : n < SNOWMAN_HITS ? 1 : 0,
    bottom: n < SNOWMAN_HITS ? 'whole' : 'mound',
  };
}

const snowOf = (night: boolean): number => (night ? 0xcdd8ee : 0xffffff);
const shadowOf = (night: boolean): number => (night ? 0x8fa0c4 : 0xd3e0f0);

function ball(g: G, night: boolean, cx: number, cy: number, r: number): void {
  g.fillStyle(snowOf(night), 1);
  g.fillCircle(cx, cy, r);
  g.fillStyle(shadowOf(night), 1); // the shady lower right
  g.slice(cx, cy, r, 0.15, 1.9, false);
  g.fillPath();
  g.fillStyle(snowOf(night), 1);
  g.fillCircle(cx - r * 0.1, cy - r * 0.12, r * 0.86);
  g.lineStyle(3, C.ink, 0.85);
  g.strokeCircle(cx, cy, r);
}

/** The hat, drawn with its brim at y = 0 (so it can be put on a head or thrown on the ground). */
function hatShape(g: G, hat: SnowmanHat, color: number): void {
  g.lineStyle(3, C.ink, 0.85);
  if (hat === 'bucket') {
    const pts = [new Phaser.Math.Vector2(-13, 0), new Phaser.Math.Vector2(13, 0), new Phaser.Math.Vector2(10, -18), new Phaser.Math.Vector2(-10, -18)];
    g.fillStyle(0x9a9fa8, 1);
    g.fillPoints(pts, true);
    g.strokePoints(pts, true, true);
    g.fillStyle(0x6b6e75, 1);
    g.fillRect(-14, -1, 28, 4);
  } else if (hat === 'top') {
    g.fillStyle(0x2d2a32, 1);
    g.fillRoundedRect(-17, -3, 34, 6, 2);
    g.fillRoundedRect(-11, -26, 22, 24, 3);
    g.fillStyle(color, 1);
    g.fillRect(-11, -10, 22, 5);
  } else {
    g.fillStyle(color, 1);
    g.slice(0, 2, 15, Math.PI, 2 * Math.PI, false);
    g.fillPath();
    g.beginPath();
    g.arc(0, 2, 15, Math.PI, 2 * Math.PI, false);
    g.strokePath();
    g.fillStyle(shade(color, -0.2), 1);
    g.fillRoundedRect(-16, -2, 32, 7, 3);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(0, -16, 5);
    g.strokeCircle(0, -16, 5);
  }
}

function scarfShape(g: G, color: number): void {
  g.fillStyle(color, 1);
  g.lineStyle(3, C.ink, 0.85);
  g.fillRoundedRect(-18, -4, 36, 9, 4);
  g.strokeRoundedRect(-18, -4, 36, 9, 4);
  g.fillRoundedRect(8, 3, 9, 20, 3);
  g.strokeRoundedRect(8, 3, 9, 20, 3);
  g.fillStyle(shade(color, 0.35), 1);
  g.fillRect(9, 13, 7, 3);
}

function noseShape(g: G): void {
  g.fillStyle(0xff8c1a, 1);
  g.lineStyle(2, C.ink, 0.8);
  g.fillTriangle(0, -3, 0, 2, 17, 0);
  g.strokeTriangle(0, -3, 0, 2, 17, 0);
}

/**
 * A snowman drawn from three snowballs (feet at y = 0, x = 0 the middle): coal eyes and smile, a carrot nose,
 * stick arms, buttons, a scarf and a hat. `parts` says what is still there (see `partsAfter`).
 */
export function drawSnowman(g: G, night: boolean, hat: SnowmanHat, color: number, parts: Parts = WHOLE): void {
  const shadow = shadowOf(night);
  g.fillStyle(shadow, 0.6);
  g.fillEllipse(0, 2, parts.bottom === 'mound' ? 110 : 92, 14); // a patch of trampled snow
  if (parts.bottom === 'mound') {
    // all that is left: a heap of snow lumps, a carrot and two sticks lying on it
    for (const [dx, dy, r] of [[-22, -8, 14], [8, -10, 17], [30, -5, 11], [-6, -20, 11], [14, -26, 8]] as const) ball(g, night, dx, dy, r);
    g.lineStyle(4, 0x6b4a33, 1);
    g.lineBetween(-44, -4, -26, -18);
    g.lineBetween(26, -22, 46, -10);
    g.fillStyle(0x2d2a32, 1);
    for (const [dx, dy] of [[-12, -4], [2, -2], [20, -5]] as const) g.fillCircle(dx, dy, 3);
    g.save();
    g.translateCanvas(34, -7);
    noseShape(g);
    g.restore();
    return;
  }
  ball(g, night, 0, -30, 32);
  if (parts.middle === 1) {
    // the middle ball has slumped into a lumpy mound on the bottom one
    ball(g, night, -6, -58, 22);
    ball(g, night, 12, -54, 14);
  } else if (parts.middle === 2) {
    ball(g, night, 0, -66, 24);
    g.fillStyle(0x2d2a32, 1);
    for (const by of [-74, -63, -52]) g.fillCircle(0, by, 3);
  }
  if (parts.arms && parts.middle === 2) {
    g.lineStyle(4, 0x6b4a33, 1);
    g.lineBetween(-20, -70, -50, -88);
    g.lineBetween(-38, -81, -46, -70);
    g.lineBetween(20, -70, 48, -92);
    g.lineBetween(36, -83, 46, -96);
  }
  if (!parts.head || parts.middle !== 2) return;
  ball(g, night, 0, -96, 17);
  g.fillStyle(0x2d2a32, 1);
  g.fillCircle(-6, -100, 2.6);
  g.fillCircle(6, -100, 2.6);
  for (let i = 0; i < 5; i++) {
    const a = 0.5 + (i / 4) * 2.1;
    g.fillCircle(Math.cos(a) * 9, -92 + Math.sin(a) * 6, 1.7);
  }
  // the carrot nose and the scarf, then the hat on top of the head
  if (parts.trimmings) {
    g.save();
    g.translateCanvas(0, -95);
    noseShape(g);
    g.restore();
    g.save();
    g.translateCanvas(0, -79);
    scarfShape(g, color);
    g.restore();
  }
  if (parts.hat) {
    g.save();
    g.translateCanvas(0, -108);
    hatShape(g, hat, color);
    g.restore();
  }
}

/** A bit of snowman (a hat, the head, an arm…) thrown off by a hit: it flies, falls, lies there a moment and fades. */
function fling(scene: Phaser.Scene, g: G, dx: number, rise: number, fall: number, turns: number): void {
  const x0 = g.x;
  const y0 = g.y;
  scene.tweens.add({ targets: g, x: x0 + dx, rotation: turns * Math.PI, duration: 700, ease: 'Sine.easeOut' });
  scene.tweens.add({ targets: g, y: y0 - rise, duration: 260, ease: 'Quad.easeOut', yoyo: false, onComplete: () => {
    scene.tweens.add({ targets: g, y: y0 + fall, duration: 440, ease: 'Bounce.easeOut', onComplete: () => {
      scene.tweens.add({ targets: g, alpha: 0, delay: 900, duration: 500, onComplete: () => g.destroy() });
    } });
  } });
}

/** A puff of snow flying off where something was hit. */
export function puff(scene: Phaser.Scene, x: number, y: number, night: boolean, count = 9): void {
  for (let i = 0; i < count; i++) {
    const d = scene.add.graphics({ x, y }).setDepth(30);
    d.fillStyle(i % 3 === 0 ? shadowOf(night) : snowOf(night), 1);
    d.fillCircle(0, 0, 3 + (i % 3) * 1.5);
    const a = -Math.PI * (0.1 + 0.8 * (i / count)) + (Math.random() - 0.5) * 0.3;
    const r = 28 + Math.random() * 36;
    scene.tweens.add({ targets: d, x: x + Math.cos(a) * r, y: y + Math.sin(a) * r + 24, alpha: 0, scale: 0.4, duration: 520, ease: 'Quad.easeOut', onComplete: () => d.destroy() });
  }
}

/** What a snowball needs of a snowman: where it is, and what happens when it is hit. */
export interface SnowmanHandle {
  rect: Phaser.Geom.Rectangle;
  /** One hit: knocks a part off, or (once it is a heap) builds it up a step. */
  hit: () => void;
}

/**
 * One place with a snowman, built in the world at `spot.x` just by the near pavement: a lone snowman, or a snowman
 * with a family beside it (dad and his son and / or daughter, who hop for joy). The snowman is finished.
 * **Hit it with a snowball** (a tap on the screen throws one, see `ui/snowballs.ts`): hat, scarf and nose, head, arms fly off one after another and after `SNOWMAN_HITS` taps only a heap of
 * snow is left (the family flinches and then stands still).
 */
export function createSnowmanSpot(scene: Phaser.Scene, spot: SnowmanSpot, night: boolean): SnowmanHandle {
  const y = SIDEWALK_FEET_Y - 8;
  const dir = spot.flip ? -1 : 1;
  const body = scene.add.graphics({ x: spot.x, y }).setDepth(19.6);
  const redraw = (hits: number): void => {
    body.clear();
    drawSnowman(body, night, spot.hat, spot.color, partsAfter(hits));
  };
  redraw(0);
  let hits = 0;

  const folk: Phaser.GameObjects.Image[] = [];
  const hops: Array<() => void> = [];
  /** false while it is being knocked down, true once it is a heap and the next taps build it up again */
  let building = false;
  if (spot.kind === 'lone') {
    scene.tweens.add({ targets: body, scaleX: { from: 1, to: 1.015 }, yoyo: true, repeat: -1, duration: 2400, ease: 'Sine.easeInOut' });
  } else {
    const person = (variant: number, px: number): Phaser.GameObjects.Image =>
      scene.add
        .image(spot.x + dir * px, SIDEWALK_FEET_Y - 4, `pax${variant}`)
        .setOrigin(0.5, 1)
        .setScale(PAX_SCALE_SNOW)
        .setDepth(20.1)
        .setFlipX(dir < 0);
    const dad = person(spot.dad, 78);
    folk.push(dad);
    hops.push(() => scene.tweens.add({ targets: dad, y: SIDEWALK_FEET_Y - 4 - 6, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.easeOut', delay: 400 }));
    spot.kids.forEach((kid, i) => {
      const img = person(kid === 'son' ? 5 : 2, -70 - i * 52);
      folk.push(img);
      hops.push(() => scene.tweens.add({ targets: img, y: SIDEWALK_FEET_Y - 4 - 14, yoyo: true, repeat: -1, duration: 380 + i * 90, ease: 'Sine.easeOut', delay: i * 230 }));
    });
    hops.forEach((h) => h());
  }

  // tap it to knock it down, bit by bit
  /** Tapping a heap builds the snowman up again, one part per tap, in the opposite order. */
  const rebuild = (): void => {
    hits--;
    audio.pop();
    scene.cameras.main.shake(50, 0.0015);
    puff(scene, spot.x, y - (hits >= 3 ? 40 : 96), night, 7);
    redraw(hits);
    scene.tweens.add({ targets: body, scaleY: { from: 0.94, to: 1 }, duration: 200, ease: 'Back.easeOut' });
    if (hits === SNOWMAN_HITS - 1) {
      // the family cheer up as soon as it starts to grow
      folk.forEach((f, i) => scene.tweens.add({ targets: f, y: SIDEWALK_FEET_Y - 4 - 10, yoyo: true, duration: 160, delay: i * 70, onComplete: () => f.setY(SIDEWALK_FEET_Y - 4) }));
    }
    if (hits <= 0) {
      building = false;
      hops.forEach((h) => scene.time.delayedCall(450, h));
    }
  };
  const hit = (): void => {
    if (building) return rebuild();
    hits++;
    audio.crunch();
    const before = partsAfter(hits - 1);
    const after = partsAfter(hits);
    puff(scene, spot.x, y - (hits >= 3 ? 50 : 96), night, hits === SNOWMAN_HITS ? 16 : 9);
    scene.cameras.main.shake(70, 0.002);
    // the whole snowman shudders
    scene.tweens.add({ targets: body, angle: { from: -4, to: 0 }, duration: 160, ease: 'Back.easeOut' });
    const side = hits % 2 ? 1 : -1;
    // (what flies off is drawn again as a piece of its own, at the place where it sat)
    const piece = (py: number, draw: (g: G) => void): G => {
      const pg = scene.add.graphics({ x: spot.x, y: y - py }).setDepth(19.9);
      draw(pg);
      return pg;
    };
    if (before.hat && !after.hat) fling(scene, piece(108, (pg) => hatShape(pg, spot.hat, spot.color)), side * 70, 40, 106, side * 2);
    if (before.trimmings && !after.trimmings) {
      fling(scene, piece(79, (pg) => scarfShape(pg, spot.color)), -side * 54, 20, 80, -side);
      fling(scene, piece(95, (pg) => noseShape(pg)), side * 40, 30, 94, side * 3);
    }
    if (before.head && !after.head) {
      // the head tumbles off and breaks up on the ground
      const head = scene.add.graphics({ x: spot.x, y: y - 96 }).setDepth(19.9);
      ball(head, night, 0, 0, 17);
      fling(scene, head, side * 64, 30, 96 - 17, side * 2);
      scene.time.delayedCall(700, () => puff(scene, spot.x + side * 64, y - 20, night, 8));
    }
    if (before.arms && !after.arms) {
      for (const sgn of [-1, 1]) {
        const arm = scene.add.graphics({ x: spot.x + sgn * 34, y: y - 82 }).setDepth(19.9);
        arm.lineStyle(4, 0x6b4a33, 1);
        arm.lineBetween(0, 0, sgn * 28, -14);
        arm.lineBetween(sgn * 14, -7, sgn * 22, 6);
        fling(scene, arm, sgn * 44, 24, 84, sgn * 2);
      }
    }
    redraw(hits);
    if (hits >= SNOWMAN_HITS) {
      audio.pop();
      building = true;
      // the family flinch and then just stand there (until the child builds the snowman again)
      folk.forEach((f, i) => {
        scene.tweens.killTweensOf(f);
        scene.tweens.add({ targets: f, y: SIDEWALK_FEET_Y - 4 - 12, yoyo: true, duration: 140, delay: i * 80, onComplete: () => f.setY(SIDEWALK_FEET_Y - 4) });
      });
    } else {
      folk.forEach((f) => scene.tweens.add({ targets: f, scaleY: PAX_SCALE_SNOW * 1.05, yoyo: true, duration: 90 }));
    }
  };
  return { rect: new Phaser.Geom.Rectangle(spot.x - 48, y - 120, 96, 128), hit };
}
