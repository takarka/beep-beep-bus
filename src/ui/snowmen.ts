import Phaser from 'phaser';
import { C, mix, shade } from '../config';
import type { SnowmanHat, SnowmanSpot } from '../core/snowmen';
import { SIDEWALK_FEET_Y } from './textures';

/** The size of the people on the pavement (the same as at the bus stops). */
const PAX_SCALE_SNOW = 0.85;

type G = Phaser.GameObjects.Graphics;

/**
 * A snowman drawn from three snowballs (feet at y = 0, x = 0 the middle): coal eyes and smile, a carrot nose,
 * stick arms, buttons, a scarf and a hat (a bucket, a top hat or a knitted hat). `balls`: how many balls are
 * stacked (a half-built one has two and no face yet).
 */
export function drawSnowman(g: G, night: boolean, hat: SnowmanHat, color: number, balls: 2 | 3 = 3): void {
  const snow = night ? 0xcdd8ee : 0xffffff;
  const shadow = night ? 0x8fa0c4 : 0xd3e0f0;
  const ball = (cx: number, cy: number, r: number): void => {
    g.fillStyle(snow, 1);
    g.fillCircle(cx, cy, r);
    g.fillStyle(shadow, 1); // the shady lower right
    g.slice(cx, cy, r, 0.15, 1.9, false);
    g.fillPath();
    g.fillStyle(snow, 1);
    g.fillCircle(cx - r * 0.1, cy - r * 0.12, r * 0.86);
    g.lineStyle(3, C.ink, 0.85);
    g.strokeCircle(cx, cy, r);
  };
  // a patch of trampled snow under it
  g.fillStyle(shadow, 0.6);
  g.fillEllipse(0, 2, 92, 14);
  ball(0, -30, 32);
  ball(0, -66, 24);
  // stick arms from the middle ball
  g.lineStyle(4, 0x6b4a33, 1);
  g.lineBetween(-20, -70, -50, -88);
  g.lineBetween(-38, -81, -46, -70);
  g.lineBetween(20, -70, 48, -92);
  g.lineBetween(36, -83, 46, -96);
  g.fillStyle(0x2d2a32, 1);
  for (const by of [-74, -63, -52]) g.fillCircle(0, by, 3);
  if (balls === 2) return;
  ball(0, -96, 17);
  // face: two coal eyes, a carrot nose pointing right, a smile of coal
  g.fillStyle(0x2d2a32, 1);
  g.fillCircle(-6, -100, 2.6);
  g.fillCircle(6, -100, 2.6);
  for (let i = 0; i < 5; i++) {
    const a = 0.5 + (i / 4) * 2.1;
    g.fillCircle(Math.cos(a) * 9, -92 + Math.sin(a) * 6, 1.7);
  }
  g.fillStyle(0xff8c1a, 1);
  g.lineStyle(2, C.ink, 0.8);
  g.fillTriangle(0, -97, 0, -92, 17, -94);
  g.strokeTriangle(0, -97, 0, -92, 17, -94);
  // the scarf: a band at the neck and two tails
  g.fillStyle(color, 1);
  g.lineStyle(3, C.ink, 0.85);
  g.fillRoundedRect(-18, -83, 36, 9, 4);
  g.strokeRoundedRect(-18, -83, 36, 9, 4);
  g.fillRoundedRect(8, -76, 9, 20, 3);
  g.strokeRoundedRect(8, -76, 9, 20, 3);
  g.fillStyle(shade(color, 0.35), 1);
  g.fillRect(9, -66, 7, 3);
  // the hat
  if (hat === 'bucket') {
    g.fillStyle(0x9a9fa8, 1);
    g.fillPoints([new Phaser.Math.Vector2(-13, -110), new Phaser.Math.Vector2(13, -110), new Phaser.Math.Vector2(10, -128), new Phaser.Math.Vector2(-10, -128)], true);
    g.strokePoints([new Phaser.Math.Vector2(-13, -110), new Phaser.Math.Vector2(13, -110), new Phaser.Math.Vector2(10, -128), new Phaser.Math.Vector2(-10, -128)], true, true);
    g.fillStyle(0x6b6e75, 1);
    g.fillRect(-14, -111, 28, 4);
  } else if (hat === 'top') {
    g.fillStyle(0x2d2a32, 1);
    g.fillRoundedRect(-17, -113, 34, 6, 2);
    g.fillRoundedRect(-11, -136, 22, 24, 3);
    g.fillStyle(color, 1);
    g.fillRect(-11, -120, 22, 5);
  } else {
    g.fillStyle(color, 1);
    g.slice(0, -108, 15, Math.PI, 2 * Math.PI, false);
    g.fillPath();
    g.beginPath();
    g.arc(0, -108, 15, Math.PI, 2 * Math.PI, false);
    g.strokePath();
    g.fillStyle(shade(color, -0.2), 1);
    g.fillRoundedRect(-16, -112, 32, 7, 3);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(0, -126, 5);
    g.strokeCircle(0, -126, 5);
  }
}

/**
 * One place with a snowman, built in the world at `spot.x` just by the near pavement: a lone snowman, a family
 * building one (dad lifts the head up, the son rolls a snowball, the daughter pats the snow), or a family
 * admiring a finished one (they hop for joy).
 */
export function createSnowmanSpot(scene: Phaser.Scene, spot: SnowmanSpot, night: boolean): void {
  const y = SIDEWALK_FEET_Y - 8;
  const dir = spot.flip ? -1 : 1;
  const sg = scene.add.graphics({ x: spot.x, y }).setDepth(19.6);
  drawSnowman(sg, night, spot.hat, spot.color, spot.kind === 'building' ? 2 : 3);
  if (spot.kind === 'lone') {
    // a tiny sway so it is not dead still
    scene.tweens.add({ targets: sg, scaleX: { from: 1, to: 1.015 }, yoyo: true, repeat: -1, duration: 2400, ease: 'Sine.easeInOut' });
    return;
  }

  const person = (variant: number, px: number, scale = PAX_SCALE_SNOW): Phaser.GameObjects.Image => {
    const img = scene.add
      .image(spot.x + dir * px, SIDEWALK_FEET_Y - 4, `pax${variant}`)
      .setOrigin(0.5, 1)
      .setScale(scale)
      .setDepth(20.1)
      .setFlipX(dir < 0);
    return img;
  };
  const dad = person(spot.dad, 78);
  const kidVariant = (k: 'son' | 'daughter'): number => (k === 'son' ? 5 : 2);

  if (spot.kind === 'building') {
    // dad lifts the head up towards the snowman; the head is a snowball that rises and falls a little
    const head = scene.add.graphics({ x: spot.x + dir * 52, y: y - 78 }).setDepth(20.3);
    head.fillStyle(night ? 0xcdd8ee : 0xffffff, 1);
    head.fillCircle(0, 0, 17);
    head.lineStyle(3, C.ink, 0.85);
    head.strokeCircle(0, 0, 17);
    // from dad's hands, up and over to the top of the two balls, and back for the next try
    scene.tweens.add({ targets: head, x: spot.x, y: y - 111, yoyo: true, repeat: -1, duration: 1700, ease: 'Sine.easeInOut', hold: 500, repeatDelay: 300 });
    scene.tweens.add({ targets: dad, angle: { from: -2, to: 2 }, yoyo: true, repeat: -1, duration: 750, ease: 'Sine.easeInOut' });
    scene.tweens.add({ targets: dad, scaleY: PAX_SCALE_SNOW * 1.02, yoyo: true, repeat: -1, duration: 750 });
  } else {
    scene.tweens.add({ targets: dad, y: dad.y - 6, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.easeOut', delay: 400 });
  }

  spot.kids.forEach((kid, i) => {
    const px = -70 - i * 52;
    const img = person(kidVariant(kid), px);
    if (spot.kind === 'building' && kid === 'son') {
      // the son pushes a growing snowball back and forth along the pavement
      const ballG = scene.add.graphics({ x: spot.x + dir * (px - 40), y: SIDEWALK_FEET_Y - 4 }).setDepth(20.2);
      ballG.fillStyle(night ? 0xcdd8ee : 0xffffff, 1);
      ballG.fillCircle(0, -14, 14);
      ballG.lineStyle(3, C.ink, 0.85);
      ballG.strokeCircle(0, -14, 14);
      ballG.fillStyle(mix(0xcdd8ee, 0x8fa0c4, 0.5), 1);
      ballG.fillCircle(4, -10, 5);
      scene.tweens.add({ targets: ballG, x: spot.x + dir * (px - 62), yoyo: true, repeat: -1, duration: 1700, ease: 'Sine.easeInOut' });
      scene.tweens.add({ targets: img, x: img.x - dir * 22, yoyo: true, repeat: -1, duration: 1700, ease: 'Sine.easeInOut' });
      scene.tweens.add({ targets: img, angle: { from: dir * 6, to: dir * 12 }, yoyo: true, repeat: -1, duration: 420 });
    } else if (spot.kind === 'building') {
      // the daughter pats the snow on the snowman's body
      scene.tweens.add({ targets: img, x: img.x + dir * 8, angle: { from: 0, to: dir * 5 }, yoyo: true, repeat: -1, duration: 500, ease: 'Sine.easeInOut' });
    } else {
      // the kids hop for joy round the finished snowman, one after the other
      scene.tweens.add({ targets: img, y: img.y - 14, yoyo: true, repeat: -1, duration: 380 + i * 90, ease: 'Sine.easeOut', delay: i * 230 });
    }
  });
}
