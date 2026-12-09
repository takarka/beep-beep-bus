import Phaser from 'phaser';
import { audio } from '../audio/AudioEngine';
import { C } from '../config';
import { MAX_SPLATS, REVENGE, SNOWBALL_COOLDOWN, SPLAT_LIFE, arcLift, arcPoint, flightTime, melt, pickHit, screenSpots, volleySize, type ScreenSpot, type SnowTargetKind } from '../core/snowballs';
import { puff } from './snowmen';

/** Something a snowball can hit. */
export interface SnowTarget {
  kind: SnowTargetKind;
  /** Where it is right now (world coordinates). */
  rect: Phaser.Geom.Rectangle;
  /** What happens to it. */
  hit: () => void;
  /** If a white patch should stay on it: the point the patch moves with, and how it is layered. */
  follow?: () => { x: number; y: number; depth: number } | null;
}

interface Splat {
  g: Phaser.GameObjects.Graphics;
  follow: NonNullable<SnowTarget['follow']>;
  dx: number;
  dy: number;
  life: number;
}

/**
 * Snowballs for winter: `throwAt(x, y)` sends a ball from the bus along an arc to that spot. What is there when it lands
 * gets hit: a snowman is knocked down (or built up), a person jumps, a car or the bus gets a white patch that melts away.
 */
export class Snowballs {
  private last = -1e9;
  private splats: Splat[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly night: boolean,
    /** Where the balls start (world coordinates): the bus. */
    private readonly source: () => { x: number; y: number },
    private readonly targets: () => SnowTarget[],
  ) {}

  throwAt(tx: number, ty: number): boolean {
    const scene = this.scene;
    if (scene.time.now - this.last < SNOWBALL_COOLDOWN * 1000) return false;
    this.last = scene.time.now;
    const from = this.source();
    // what is under the finger is the target; if it moves (a car, a walking person) the ball follows it
    const target = pickHit(this.targets(), tx, ty);
    const a0 = target?.follow?.() ?? null;
    const off = a0 ? { dx: tx - a0.x, dy: ty - a0.y } : { dx: 0, dy: 0 };
    const end = (): { x: number; y: number } => {
      const a = target?.follow?.();
      return a ? { x: a.x + off.dx, y: a.y + off.dy } : { x: tx, y: ty };
    };
    const dist = Math.hypot(tx - from.x, ty - from.y);
    const lift = arcLift(dist);
    const ball = scene.add.graphics({ x: from.x, y: from.y }).setDepth(40);
    ball.fillStyle(this.night ? 0xcdd8ee : 0xffffff, 1);
    ball.fillCircle(0, 0, 10);
    ball.fillStyle(this.night ? 0x8fa0c4 : 0xd3e0f0, 1);
    ball.slice(0, 0, 10, 0.2, 2.0, false);
    ball.fillPath();
    ball.fillStyle(this.night ? 0xcdd8ee : 0xffffff, 1);
    ball.fillCircle(-1, -1.5, 8);
    ball.lineStyle(2, C.ink, 0.8);
    ball.strokeCircle(0, 0, 10);
    audio.throwSnow();
    scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: flightTime(dist) * 1000,
      onUpdate: (tw) => {
        const e = end();
        const p = arcPoint(from.x, from.y, e.x, e.y, tw.getValue() ?? 0, lift);
        ball.setPosition(p.x, p.y).setAngle(ball.angle + 14);
      },
      onComplete: () => {
        ball.destroy();
        const e = end();
        this.land(target, e.x, e.y);
      },
    });
    return true;
  }

  private land(target: SnowTarget | null, x: number, y: number): void {
    if (!target) {
      puff(this.scene, x, y, this.night, 6);
      audio.thud();
      return;
    }
    puff(this.scene, x, y, this.night, 8);
    audio.thud();
    target.hit();
    const anchor = target.follow?.();
    if (target.follow && anchor) this.addSplat(target.follow, x - anchor.x, y - anchor.y);
    else if (target.kind === 'snowman') puff(this.scene, x, y, this.night, 4);
  }

  private addSplat(follow: NonNullable<SnowTarget['follow']>, dx: number, dy: number): void {
    const g = this.scene.add.graphics();
    const white = this.night ? 0xcdd8ee : 0xffffff;
    g.fillStyle(this.night ? 0x8fa0c4 : 0xd3e0f0, 1);
    g.fillCircle(1, 2, 11);
    g.fillStyle(white, 1);
    g.fillCircle(0, 0, 10);
    for (const [px, py, r] of [[-12, 5, 4], [11, -6, 4], [8, 10, 3], [-7, -11, 3]] as const) g.fillCircle(px, py, r);
    this.splats.push({ g, follow, dx, dy, life: SPLAT_LIFE });
    while (this.splats.length > MAX_SPLATS) this.splats.shift()?.g.destroy();
  }

  /** Moves the white patches with whatever they sit on, and melts them. */
  update(dt: number): void {
    this.splats = this.splats.filter((s) => {
      s.life -= dt;
      const at = s.life > 0 ? s.follow() : null;
      if (!at) {
        s.g.destroy();
        return false;
      }
      s.g.setPosition(at.x + s.dx, at.y + s.dy).setDepth(at.depth + 0.01);
      const k = Math.min(1, s.life / 1.5);
      s.g.setAlpha(k).setScale(0.6 + 0.4 * k);
      return true;
    });
  }

  destroy(): void {
    for (const s of this.splats) s.g.destroy();
    this.splats = [];
  }
}

/**
 * A person who has been hit too often throws snowballs back **at the player**: each ball flies from the person towards the
 * viewer, growing as it comes, and splats on the "glass" of the screen as a big white patch that stays a while and then
 * slowly melts away, sagging and fading. (The patches are drawn above the world but below the buttons, and never block taps.)
 */
export class ScreenSnow {
  private live = new Set<Phaser.GameObjects.Graphics>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly night: boolean,
  ) {}

  /** A volley from the screen point (x, y); `ready` is false if the thrower has gone and nothing should be thrown. */
  volley(x: number, y: number, ready: () => boolean = () => true): number {
    const spots = screenSpots(Math.random, volleySize(Math.random));
    spots.forEach((spot, i) => this.scene.time.delayedCall(i * 380, () => ready() && this.throwOne(x, y, spot)));
    return spots.length;
  }

  private throwOne(x: number, y: number, spot: ScreenSpot): void {
    const scene = this.scene;
    const white = this.night ? 0xcdd8ee : 0xffffff;
    const ball = scene.add.graphics({ x, y }).setScrollFactor(0).setDepth(92);
    ball.fillStyle(this.night ? 0x8fa0c4 : 0xd3e0f0, 1);
    ball.fillCircle(1, 2, 11);
    ball.fillStyle(white, 1);
    ball.fillCircle(0, 0, 10);
    ball.lineStyle(2, C.ink, 0.8);
    ball.strokeCircle(0, 0, 10);
    this.live.add(ball);
    audio.throwSnow();
    const lift = 60 + Math.random() * 60;
    scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 520,
      onUpdate: (tw) => {
        const k = tw.getValue() ?? 0;
        // it comes towards us: it grows, and rises a little before it hits the glass
        ball.setPosition(x + (spot.x - x) * k, y + (spot.y - y) * k - 4 * lift * k * (1 - k)).setScale(0.5 + 3.2 * k * k).setAngle(k * 300);
      },
      onComplete: () => {
        this.live.delete(ball);
        ball.destroy();
        this.splat(spot);
      },
    });
  }

  private splat(spot: ScreenSpot): void {
    const scene = this.scene;
    const white = this.night ? 0xcdd8ee : 0xffffff;
    const shade = this.night ? 0x7f90b4 : 0xaec4de;
    const g = scene.add.graphics({ x: spot.x, y: spot.y }).setScrollFactor(0).setDepth(93);
    const r = spot.r;
    // the splat: a ragged white blot with a bluish rim, flying droplets and a few drips that run down
    const lumps: Array<[number, number, number]> = [[0, 0, r]];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + Math.random() * 0.5;
      lumps.push([Math.cos(a) * r * 0.78, Math.sin(a) * r * 0.78, r * (0.3 + Math.random() * 0.25)]);
    }
    g.fillStyle(shade, 0.95);
    for (const [dx, dy, lr] of lumps) g.fillCircle(dx + 2, dy + 5, lr + 4);
    g.fillStyle(white, 1);
    for (const [dx, dy, lr] of lumps) g.fillCircle(dx, dy, lr);
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = r * (1.3 + Math.random() * 0.8);
      g.fillCircle(Math.cos(a) * d, Math.sin(a) * d, 3 + Math.random() * 5);
    }
    for (const dx of [-0.45, 0.05, 0.5]) {
      const len = r * (0.5 + Math.random() * 0.7);
      g.fillRoundedRect(dx * r - 5, r * 0.3, 10, len, 5);
    }
    g.setScale(0.3);
    this.live.add(g);
    audio.thud();
    scene.cameras.main.shake(80, 0.003);
    scene.tweens.add({ targets: g, scale: 1, duration: 140, ease: 'Back.easeOut' });
    const life = REVENGE.splatLife * 1000;
    scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: life,
      onUpdate: (tw) => {
        const m = melt(tw.getValue() ?? 0);
        g.setAlpha(m.alpha).setY(spot.y + m.sag * 46).setScale(1, 1 + m.sag * 0.35);
      },
      onComplete: () => {
        this.live.delete(g);
        g.destroy();
      },
    });
  }

  destroy(): void {
    for (const g of this.live) g.destroy();
    this.live.clear();
  }
}
