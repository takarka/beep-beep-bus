import Phaser from 'phaser';
import { GAME_W } from '../config';
import { mulberry32, type Rng } from '../core/rng';
import { PASSENGER_VARIANTS, WALK_FRAMES, type Backdrop } from './textures';

/**
 * People going in and out of the buildings behind the street. The buildings are a picture that slides slowly
 * (the far layer of the parallax), so these people live in the same layer: they stand and walk where the
 * building is, not where the pavement is. Every door that is on the screen gets its turn: somebody comes out
 * and walks away, or somebody walks up to the door and goes in. The door lights up while it is open.
 */

const SCALE = 0.4; // the same size as the other far-away walkers
const DEPTH = -6.85; // in front of the buildings, behind the trees
const SPEED = 42;

interface Visitor {
  img: Phaser.GameObjects.Image;
  door: number;
  kind: 'out' | 'in';
  /** Seconds since the visitor appeared. */
  t: number;
  /** Screen px from the door's centre (the visitor stays with the building when the picture slides). */
  off: number;
  dir: 1 | -1;
  variant: number;
  phase: number;
  /** Seconds spent standing at the door on the way in. */
  stay: number;
}

export class DoorFolk {
  private visitors: Visitor[] = [];
  private wait = new Map<number, number>();
  private lastOut = new Map<number, boolean>();
  private cityId = '';
  private readonly glow: Phaser.GameObjects.Graphics;
  private readonly rng: Rng = mulberry32(Math.floor(Math.random() * 1e9));

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly backdrop: Backdrop,
    private readonly opts: { night: boolean; rainy: boolean },
  ) {
    this.glow = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH - 0.05);
  }

  update(dt: number): void {
    const id = this.backdrop.cityId();
    if (id !== this.cityId) {
      // another street: other buildings, other doors
      this.cityId = id;
      for (const v of this.visitors) v.img.destroy();
      this.visitors = [];
      this.wait.clear();
    }
    const doors = this.backdrop.doors();
    const footY = this.backdrop.doorFootY();
    const rng = this.rng;

    // a free door that is on the screen gets its next visitor
    for (const d of doors) {
      if (d.x < 30 || d.x > GAME_W - 30) continue;
      if (this.visitors.some((v) => v.door === d.id)) continue;
      const left = (this.wait.get(d.id) ?? rng() * 2.5) - dt;
      if (left > 0) {
        this.wait.set(d.id, left);
        continue;
      }
      this.wait.set(d.id, (this.opts.rainy ? 4 : 2.5) + rng() * 4);
      // those who come out and those who go in take turns
      const out = !(this.lastOut.get(d.id) ?? rng() < 0.5);
      this.lastOut.set(d.id, out);
      this.spawn(d.id, out ? 'out' : 'in');
    }

    this.glow.clear();
    const byId = new Map(doors.map((d) => [d.id, d] as const));
    this.visitors = this.visitors.filter((v) => {
      const d = byId.get(v.door);
      if (!d) return this.drop(v);
      v.t += dt;
      let alpha = 1;
      let open = false;
      let walking = true;
      if (v.kind === 'out') {
        // steps out of the open door, then walks away and fades into the distance
        if (v.t < 0.55) {
          open = true;
          walking = false;
          alpha = Math.min(1, v.t / 0.3);
        } else {
          open = v.t < 0.9;
          v.off += v.dir * SPEED * dt;
          if (Math.abs(v.off) > 110) alpha = Math.max(0, 1 - (Math.abs(v.off) - 110) / 40);
          if (alpha <= 0) return this.drop(v);
        }
      } else if (Math.abs(v.off) > 4) {
        // comes out of the distance and walks up to the door
        alpha = Math.min(1, v.t / 0.5);
        v.off += v.dir * SPEED * dt;
      } else {
        // opens the door and goes in
        v.off = 0;
        v.stay += dt;
        open = true;
        walking = false;
        alpha = Math.max(0, 1 - v.stay / 0.5);
        if (alpha <= 0) return this.drop(v);
      }
      if (walking) v.phase += (dt * SPEED) / 5;
      v.img.setTexture(walking ? `side${v.variant}_${Math.floor(v.phase) % WALK_FRAMES}` : `pax${v.variant}`);
      v.img.setFlipX(walking && v.dir < 0);
      v.img.setPosition(d.x + v.off, footY);
      v.img.setAlpha(alpha);
      if (open) this.drawOpen(d.x, d.door.w, d.door.h, footY);
      return true;
    });
  }

  private spawn(door: number, kind: 'out' | 'in'): void {
    const rng = this.rng;
    const variant = Math.floor(rng() * PASSENGER_VARIANTS);
    const dir: 1 | -1 = rng() < 0.5 ? 1 : -1;
    const img = this.scene.add.image(0, 0, `pax${variant}`).setOrigin(0.5, 1).setScale(SCALE).setScrollFactor(0).setDepth(DEPTH).setAlpha(0);
    const off = kind === 'in' ? -dir * (95 + rng() * 45) : 0;
    this.visitors.push({ img, door, kind, t: 0, off, dir, variant, phase: rng() * 4, stay: 0 });
  }

  /** The door stands open: warm light inside. */
  private drawOpen(x: number, w: number, h: number, footY: number): void {
    this.glow.fillStyle(this.opts.night ? 0xffe9a8 : 0xffd98a, 1);
    this.glow.fillRect(x - w / 2, footY - h, w, h);
  }

  private drop(v: Visitor): false {
    v.img.destroy();
    return false;
  }
}
