import Phaser from 'phaser';
import { audio } from '../audio/AudioEngine';
import type { BusDesign } from '../bus/design';
import { BODY_SIZE } from '../bus/geometry';
import { C, GAME_H, GAME_W, luminance, shade } from '../config';
import type { BranchZone, StopPlace } from '../core/level';
import { t, type TextKey } from '../i18n';
import { drawPlaceIcon, Icons } from '../ui/draw';
import { Button, label } from '../ui/widgets';

export interface CrossroadStreet {
  zone: BranchZone;
  /** The two places this street leads to (the pictures on its road sign). */
  places: readonly [StopPlace, StopPlace];
}

export interface CrossroadData {
  design: BusDesign;
  /** Where the riders aboard want to go. */
  aboard: readonly StopPlace[];
  /** Left and right streets. */
  streets: readonly [CrossroadStreet, CrossroadStreet];
  /** Called with 0 (left) or 1 (right) when the bus has turned. */
  onDone: (choice: 0 | 1) => void;
}

const JX = GAME_W / 2;
const JY = 420;
const ROAD_W = 150;
/** Where each street ends (the road sign stands there). */
const ENDS = [
  { x: 210, y: 190 },
  { x: GAME_W - 210, y: 190 },
] as const;

/**
 * The crossroad, seen from above: the bus drives up to the junction and the child turns it left or right
 * onto one of two streets. The road signs show where each street leads, and the pictures of the riders'
 * destinations light up on the street that goes there.
 */
export class CrossroadScene extends Phaser.Scene {
  private d!: CrossroadData;
  private bus!: Phaser.GameObjects.Container;
  private buttons: Button[] = [];
  private choosing = false;
  private blinker: Phaser.GameObjects.Graphics | null = null;

  constructor() {
    super('Crossroad');
  }

  init(data: CrossroadData): void {
    this.d = data;
    this.choosing = false;
    this.buttons = [];
    this.blinker = null;
  }

  create(): void {
    this.cameras.main.fadeIn(250, 45, 42, 50);
    this.drawGround();
    this.drawRoads();
    this.drawSigns();
    this.createBus();
    this.createPanel();

    // the bus drives up to the junction, then the arrows appear
    this.bus.setPosition(JX, GAME_H + 120);
    audio.dingDong();
    this.tweens.add({
      targets: this.bus,
      y: JY + 130,
      duration: 1100,
      ease: 'Sine.easeOut',
      onComplete: () => this.showArrows(),
    });
  }

  // ---------------------------------------------------------------- the picture

  private drawGround(): void {
    const g = this.add.graphics();
    g.fillStyle(0x8cc084, 1);
    g.fillRect(0, 0, GAME_W, GAME_H);
    // patches of lighter and darker grass, so it is not flat
    const patch = (x: number, y: number, w: number, h: number, col: number): void => {
      g.fillStyle(col, 1);
      g.fillEllipse(x, y, w, h);
    };
    for (const [x, y, w, h] of [[120, 560, 300, 120], [1160, 600, 320, 130], [300, 80, 260, 90], [1000, 70, 280, 100], [640, 40, 360, 60]] as const) patch(x, y, w, h, 0x9bd08f);
    for (const [x, y, w, h] of [[60, 330, 200, 90], [1230, 330, 210, 100], [430, 640, 220, 80], [880, 650, 240, 80]] as const) patch(x, y, w, h, 0x7ab374);
    // little trees and bushes beside the roads
    const tree = (x: number, y: number, r: number): void => {
      g.fillStyle(0x000000, 0.14);
      g.fillEllipse(x + 6, y + 8, r * 2.1, r * 1.5);
      g.fillStyle(0x4f9a5c, 1);
      g.lineStyle(4, C.ink, 1);
      g.fillCircle(x, y, r);
      g.strokeCircle(x, y, r);
      g.fillStyle(0x6cbc78, 1);
      g.fillCircle(x - r * 0.3, y - r * 0.3, r * 0.45);
    };
    for (const [x, y, r] of [[90, 470, 38], [180, 640, 30], [420, 560, 34], [860, 570, 32], [1100, 480, 40], [1190, 650, 30], [60, 100, 34], [1230, 90, 36], [470, 90, 26], [810, 80, 28]] as const) tree(x, y, r);
  }

  /** The main road from below and the two streets going off to the upper left and right. */
  private drawRoads(): void {
    const g = this.add.graphics();
    const strokes: Array<[number, number, number, number]> = [
      [JX, GAME_H + 40, JX, JY],
      [JX, JY, ENDS[0].x, ENDS[0].y],
      [JX, JY, ENDS[1].x, ENDS[1].y],
    ];
    // kerb (dark outline) first, then the road on top, so the three roads join into one shape
    for (const [w, col] of [[ROAD_W + 16, C.ink], [ROAD_W, 0x5b5f67]] as const) {
      g.lineStyle(w, col, 1);
      g.fillStyle(col, 1);
      for (const [x0, y0, x1, y1] of strokes) g.lineBetween(x0, y0, x1, y1);
      g.fillCircle(JX, JY, w / 2);
      g.fillCircle(ENDS[0].x, ENDS[0].y, w / 2);
      g.fillCircle(ENDS[1].x, ENDS[1].y, w / 2);
    }
    // dashed white middle lines
    g.lineStyle(6, 0xf4f1de, 0.9);
    const dash = (x0: number, y0: number, x1: number, y1: number): void => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const n = Math.floor(len / 46);
      for (let i = 0; i < n; i++) {
        const a = (i * 46) / len;
        const b = (i * 46 + 24) / len;
        g.lineBetween(x0 + (x1 - x0) * a, y0 + (y1 - y0) * a, x0 + (x1 - x0) * b, y0 + (y1 - y0) * b);
      }
    };
    dash(JX, GAME_H + 40, JX, JY + 40);
    dash(JX - 24, JY - 30, ENDS[0].x + 10, ENDS[0].y + 20);
    dash(JX + 24, JY - 30, ENDS[1].x - 10, ENDS[1].y + 20);
    // zebra crossings at the foot of the fork
    g.fillStyle(0xf4f1de, 0.9);
    for (let i = -3; i <= 3; i++) g.fillRect(JX + i * 20 - 7, JY + 76, 14, 30);
  }

  /** A road sign at the end of each street: its name, two pictures of the places it leads to. */
  private drawSigns(): void {
    this.d.streets.forEach((st, i) => {
      const e = ENDS[i]!;
      const dir = i === 0 ? -1 : 1;
      const bx = e.x + dir * 30;
      const by = e.y - 120;
      const g = this.add.graphics();
      // the post and the board
      g.fillStyle(0x4a4650, 1);
      g.lineStyle(4, C.ink, 1);
      g.fillRect(bx - 5, by + 60, 10, 66);
      g.fillStyle(st.zone === 'park' ? 0x2e8b57 : 0x2b6cb0, 1);
      g.fillRoundedRect(bx - 130, by - 66, 260, 132, 18);
      g.strokeRoundedRect(bx - 130, by - 66, 260, 132, 18);
      g.lineStyle(3, 0xffffff, 0.9);
      g.strokeRoundedRect(bx - 122, by - 58, 244, 116, 14);
      // two picture badges, ringed in yellow when somebody on the bus wants to go there
      const aboard = new Set(this.d.aboard);
      st.places.forEach((place, k) => {
        const px = bx - 56 + k * 112;
        const py = by - 18;
        if (aboard.has(place)) {
          g.fillStyle(C.yellow, 1);
          g.fillCircle(px, py, 40);
          this.tweens.add({ targets: this.add.graphics({ x: px, y: py }).lineStyle(5, C.yellow, 1).strokeCircle(0, 0, 46), scale: { from: 1, to: 1.25 }, alpha: { from: 1, to: 0 }, repeat: -1, duration: 900 });
        } else {
          g.fillStyle(0xffffff, 0.95);
          g.fillCircle(px, py, 36);
        }
        drawPlaceIcon(g, place, px, py, 24);
      });
      label(this, bx, by + 42, t(`zone_${st.zone}` as TextKey), { size: 23, strokeThickness: 5 });
      // a picture of what the street is like: a tree for the park, waves for the embankment
      const deco = this.add.graphics({ x: e.x + dir * 6, y: e.y + 8 });
      if (st.zone === 'park') {
        deco.fillStyle(0x4f9a5c, 1);
        deco.lineStyle(4, C.ink, 1);
        deco.fillCircle(dir * 130, 20, 40);
        deco.strokeCircle(dir * 130, 20, 40);
        deco.fillStyle(0x8a5a3b, 1);
        deco.fillRect(dir * 130 - 6, 56, 12, 28);
      } else {
        deco.fillStyle(0x4eaee0, 1);
        deco.lineStyle(4, C.ink, 1);
        deco.fillRoundedRect(dir * 130 - 60, 10, 120, 70, 14);
        deco.strokeRoundedRect(dir * 130 - 60, 10, 120, 70, 14);
        deco.lineStyle(4, 0xffffff, 0.9);
        for (const wy of [32, 50, 68]) {
          deco.beginPath();
          deco.moveTo(dir * 130 - 44, wy);
          for (let k = 0; k <= 4; k++) deco.lineTo(dir * 130 - 44 + k * 22, wy + (k % 2 ? -6 : 6));
          deco.strokePath();
        }
      }
    });
  }

  /** The bus seen from above, facing up: body in its own colour, roof stripe, dark windows, headlights, wheels. */
  private createBus(): void {
    const { L } = BODY_SIZE[this.d.design.body];
    const len = Math.round(L * 0.34) + 20;
    const w = 66;
    const c = this.add.container(JX, JY + 130).setDepth(10);
    const g = this.add.graphics();
    const body = this.d.design.color;
    const stripe = this.d.design.stripe ?? (luminance(body) > 0.68 ? C.red : C.cream);
    // shadow, wheels, body
    g.fillStyle(0x000000, 0.18);
    g.fillRoundedRect(-w / 2 + 6, -len / 2 + 10, w, len, 16);
    g.fillStyle(C.ink, 1);
    for (const sy of [-len * 0.28, len * 0.3]) {
      g.fillRoundedRect(-w / 2 - 6, sy - 14, 12, 28, 4);
      g.fillRoundedRect(w / 2 - 6, sy - 14, 12, 28, 4);
    }
    g.fillStyle(body, 1);
    g.lineStyle(5, C.ink, 1);
    g.fillRoundedRect(-w / 2, -len / 2, w, len, 16);
    g.strokeRoundedRect(-w / 2, -len / 2, w, len, 16);
    // the stripe along the roof and a darker roof panel
    g.fillStyle(shade(body, -0.12), 1);
    g.fillRoundedRect(-w / 2 + 8, -len / 2 + 30, w - 16, len - 52, 8);
    g.fillStyle(stripe, 1);
    g.fillRect(-4, -len / 2 + 30, 8, len - 52);
    // windscreen at the front, rear window
    g.fillStyle(C.glass, 1);
    g.fillRoundedRect(-w / 2 + 7, -len / 2 + 8, w - 14, 18, 7);
    g.fillRoundedRect(-w / 2 + 9, len / 2 - 16, w - 18, 8, 3);
    g.lineStyle(3, C.ink, 1);
    g.strokeRoundedRect(-w / 2 + 7, -len / 2 + 8, w - 14, 18, 7);
    // articulation line for the long bus, two decks line for the tall one
    if (this.d.design.body === 'bendy') {
      g.lineStyle(5, C.ink, 1);
      g.lineBetween(-w / 2 + 2, 0, w / 2 - 2, 0);
    }
    // headlights
    g.fillStyle(0xfff3b0, 1);
    g.fillCircle(-w / 2 + 11, -len / 2 + 3, 6);
    g.fillCircle(w / 2 - 11, -len / 2 + 3, 6);
    c.add(g);
    // the turn signals flash on the side we are turning to
    this.blinker = this.add.graphics();
    c.add(this.blinker);
    c.setData('len', len);
    this.bus = c;
  }

  private createPanel(): void {
    const title = label(this, GAME_W / 2, 56, t('whichWay'), { size: 52, color: C.yellow, strokeThickness: 10 });
    this.tweens.add({ targets: title, scale: { from: 1, to: 1.05 }, yoyo: true, repeat: -1, duration: 800, ease: 'Sine.easeInOut' });
    // who is aboard and where they want to go
    const counts = new Map<StopPlace, number>();
    for (const p of this.d.aboard) counts.set(p, (counts.get(p) ?? 0) + 1);
    if (counts.size > 0) {
      const w = counts.size * 84 + 28;
      const x0 = GAME_W / 2 - w / 2;
      const g = this.add.graphics();
      g.fillStyle(C.cream, 0.95);
      g.lineStyle(5, C.ink, 1);
      g.fillRoundedRect(x0, 100, w, 64, 20);
      g.strokeRoundedRect(x0, 100, w, 64, 20);
      let i = 0;
      for (const [place, n] of counts) {
        const ix = x0 + 14 + 24 + i * 84;
        drawPlaceIcon(g, place, ix, 132, 17);
        label(this, ix + 32, 133, String(n), { size: 26, color: C.ink, strokeThickness: 0 });
        i++;
      }
    }
  }

  // ---------------------------------------------------------------- choosing

  private showArrows(): void {
    // two big arrows beside the junction: the street on that side
    this.d.streets.forEach((_, i) => {
      const dir = i === 0 ? -1 : 1;
      const b = new Button(this, JX + dir * 250, JY + 40, {
        r: 62,
        color: C.green,
        icon: (g, s) => (dir < 0 ? Icons.arrowLeft(g, s) : Icons.arrowRight(g, s)),
        onClick: () => this.choose(i as 0 | 1),
      });
      b.setDepth(30);
      b.setScale(0.4);
      this.tweens.add({ targets: b, scale: 1, duration: 320, ease: 'Back.easeOut' });
      this.tweens.add({ targets: b, y: b.y - 8, yoyo: true, repeat: -1, duration: 600, ease: 'Sine.easeInOut', delay: 320 });
      this.buttons.push(b);
    });
    // the bus rolls up to the line
    this.tweens.add({ targets: this.bus, y: JY + 70, duration: 500, ease: 'Sine.easeOut' });
  }

  private choose(i: 0 | 1): void {
    if (this.choosing) return;
    this.choosing = true;
    audio.select();
    for (const b of this.buttons) this.tweens.add({ targets: b, scale: 0, alpha: 0, duration: 200 });
    const dir = i === 0 ? -1 : 1;
    const e = ENDS[i]!;

    // blink the turn signal on that side
    const len = this.bus.getData('len') as number;
    const bl = this.blinker!;
    let on = false;
    const timer = this.time.addEvent({
      delay: 180,
      loop: true,
      callback: () => {
        on = !on;
        bl.clear();
        if (on) {
          bl.fillStyle(0xffb703, 1);
          bl.fillCircle(dir * 33, -len / 2 + 6, 6);
          bl.fillCircle(dir * 33, len / 2 - 6, 6);
          audio.blinker(true);
        }
      },
    });

    // the turn: a smooth curve from the line, into the street, and away along it
    const curve = new Phaser.Curves.CubicBezier(
      new Phaser.Math.Vector2(JX, JY + 70),
      new Phaser.Math.Vector2(JX, JY - 40),
      new Phaser.Math.Vector2(JX + dir * 60, JY - 80),
      new Phaser.Math.Vector2(e.x - dir * 20, e.y + 20),
    );
    const prog = { t: 0 };
    this.time.delayedCall(450, () => {
      this.tweens.add({
        targets: prog,
        t: 1,
        duration: 1700,
        ease: 'Sine.easeInOut',
        onUpdate: () => {
          const p = curve.getPoint(prog.t);
          const tan = curve.getTangent(prog.t);
          this.bus.setPosition(p.x, p.y);
          this.bus.setRotation(Math.atan2(tan.x, -tan.y));
          this.bus.setScale(1 - 0.35 * prog.t);
        },
        onComplete: () => {
          timer.remove();
          this.cameras.main.fadeOut(250, 45, 42, 50);
          this.cameras.main.once('camerafadeoutcomplete', () => {
            this.d.onDone(i);
            this.scene.stop();
          });
        },
      });
    });
  }
}
