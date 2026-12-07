import Phaser from 'phaser';
import { audio } from '../audio/AudioEngine';
import { C } from '../config';
import { MAX_SPLATS, SNOWBALL_COOLDOWN, SPLAT_LIFE, arcLift, arcPoint, flightTime, pickHit, type SnowTargetKind } from '../core/snowballs';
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
