import Phaser from 'phaser';
import { GAME_W } from '../config';
import { bridgeLiftAt, type BridgeData } from '../core/bridge';
import { mulberry32, type Rng } from '../core/rng';
import { PASSENGER_VARIANTS, STREET_Y, WALK_FRAMES } from '../ui/textures';

/**
 * Townspeople walking along both pavements: grown-ups, children, pairs, some with a dog, some under an
 * umbrella in the rain. They only decorate the street (they never step on the road) and keep it alive.
 * Each one is shown from the side, walking in the direction they go, in a eight-picture walking cycle; a honk makes the people on the screen jump.
 */

const NEAR_SCALE = 0.8;
const FAR_SCALE = 0.4;
const FAR_FEET: [number, number] = [STREET_Y + 26, STREET_Y + 38];
const NEAR_FEET: [number, number] = [660, 700];
const UMBRELLA_TINTS = [0xe63946, 0x3a86ff, 0xf4a261, 0x57cc99, 0x9d4edd, 0xffd23f];

interface Walker {
  img: Phaser.GameObjects.Image;
  dog: Phaser.GameObjects.Image | null;
  umbrella: Phaser.GameObjects.Image | null;
  variant: number;
  x: number;
  dir: 1 | -1;
  speed: number;
  /** Where on the pavement this person likes to walk (feet y), and where they are now (they step aside). */
  feetY: number;
  y: number;
  scale: number;
  far: boolean;
  phase: number;
  /** Standing still for a moment (looking around), in seconds. */
  pause: number;
  /** 0..1 while jumping after a honk. */
  hop: number;
}

export interface WalkerOpts {
  night: boolean;
  rainy: boolean;
  /** The bridges on the route: people walk up and over them with the road. */
  bridges?: () => readonly BridgeData[];
  /** Stretches of the near pavement taken by a bus shelter, petrol pumps or a workshop: people walk round them. */
  blocked?: () => ReadonlyArray<{ x0: number; x1: number }>;
}

/** On a bridge there is no near pavement, only the kerb at the edge of the deck: people walk along it. */
const BRIDGE_KERB_Y = STREET_Y + 190;
/** The strip of pavement next to the road, in front of a bus shelter or a workshop. */
const PAST_OBSTACLE_Y = 646;

export class Walkers {
  private walkers: Walker[] = [];
  private rng: Rng = mulberry32(Math.floor(Math.random() * 1e9));
  private timer = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly opts: WalkerOpts,
  ) {}

  private target(far: boolean): number {
    const base = far ? 4 : 5;
    return Math.max(1, Math.round(base * (this.opts.night ? 0.55 : 1) * (this.opts.rainy ? 0.7 : 1)));
  }

  /** People already out when the route starts. */
  prewarm(scrollX: number): void {
    for (const far of [false, true]) for (let i = 0; i < this.target(far); i++) this.spawn(far, scrollX + this.rng() * GAME_W);
  }

  /** Somebody who just got off the bus joins the people walking along the pavement. */
  addPerson(x: number, y: number, dir: 1 | -1, variant: number): void {
    this.spawn(false, x, dir, undefined, false, { variant, y, alone: true });
  }

  private spawn(far: boolean, x0: number, dirIn?: 1 | -1, speedIn?: number, kid?: boolean, given?: { variant: number; y: number; alone: boolean }): void {
    let x = x0;
    const rng = this.rng;
    const dir = dirIn ?? (rng() < 0.5 ? 1 : -1);
    const scale = far ? FAR_SCALE : NEAR_SCALE;
    // keep people apart: if somebody is already there, step aside a little (children walk right beside their parent)
    if (!kid && !given) for (let tries = 0; tries < 8 && this.walkers.some((o) => o.far === far && Math.abs(o.x - x) < 110 * scale + 40); tries++) x += (rng() < 0.5 ? -1 : 1) * (90 + rng() * 120);
    let variant = given ? given.variant : Math.floor(rng() * PASSENGER_VARIANTS);
    if (kid) variant = rng() < 0.5 ? 2 : 5; // the two children
    const feetY = (far ? FAR_FEET : NEAR_FEET)[0] + rng() * ((far ? FAR_FEET : NEAR_FEET)[1] - (far ? FAR_FEET : NEAR_FEET)[0]);
    // (far people stand above the bridge deck, so they are not hidden when they cross it)
    const depth = far ? -4.1 + feetY / 100000 : 20 + (feetY - 650) / 1000;
    const img = this.scene.add.image(x, feetY, `side${variant}_1`).setOrigin(0.5, 1).setScale(scale).setDepth(depth);
    const speed = speedIn ?? (far ? 22 + rng() * 22 : 34 + rng() * 38);
    let dog: Phaser.GameObjects.Image | null = null;
    if (!kid && !given && rng() < 0.16) dog = this.scene.add.image(x, feetY, 'dogB').setOrigin(0.5, 1).setScale(scale * 0.8).setDepth(depth);
    let umbrella: Phaser.GameObjects.Image | null = null;
    if (this.opts.rainy) {
      umbrella = this.scene.add
        .image(x, feetY - 96 * scale, 'umbrella')
        .setOrigin(0.5, 1)
        .setScale(scale * 1.1)
        .setTint(UMBRELLA_TINTS[Math.floor(rng() * UMBRELLA_TINTS.length)]!)
        .setDepth(depth + 0.0001);
    }
    const w: Walker = { img, dog, umbrella, variant, x, dir, speed, feetY, y: feetY, scale, far, phase: rng() * 4, pause: 0, hop: 0 };
    w.y = given ? given.y : this.laneFor(w).y;
    this.walkers.push(w);
    // sometimes a parent with a child, walking together
    if (!given && !kid && !dog && rng() < 0.18) this.spawn(far, x - dir * 34 * scale * 1.2, dir, speed, true);
  }

  update(dt: number, scrollX: number): void {
    // fill up from just outside the screen, walking towards or along it
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.5;
      for (const far of [false, true]) {
        if (this.walkers.filter((w) => w.far === far).length >= this.target(far)) continue;
        const r = this.rng();
        if (r < 0.45) this.spawn(far, scrollX + GAME_W + 120 + this.rng() * 300, -1);
        else if (r < 0.75) this.spawn(far, scrollX - 140 - this.rng() * 200, 1);
        else this.spawn(far, scrollX + GAME_W + 120 + this.rng() * 300, 1);
      }
    }

    this.walkers = this.walkers.filter((w) => {
      const gone = w.x < scrollX - 450 || w.x > scrollX + GAME_W + 900;
      if (gone) this.destroy(w);
      return !gone;
    });

    for (const w of this.walkers) {
      if (w.pause > 0) {
        w.pause -= dt;
      } else {
        w.x += w.dir * w.speed * dt;
        w.phase += (dt * w.speed) / (w.far ? 3 : 6);
        if (this.rng() < dt * 0.04) w.pause = 0.8 + this.rng() * 1.8; // now and then somebody stops to look around
      }
      if (w.hop > 0) w.hop = Math.max(0, w.hop - dt / 0.35);
      const frame = Math.floor(w.phase) % WALK_FRAMES;
      const standing = w.pause > 0;
      const bob = 0; // the pictures already rise and dip with each step
      const jump = Math.sin(Math.PI * (1 - w.hop)) * (w.hop > 0 ? 18 * w.scale : 0);
      // walking people are seen from the side, facing where they go; standing ones turn to look at the street
      w.img.setTexture(standing ? `pax${w.variant}` : `side${w.variant}_${frame}`);
      w.img.setFlipX(!standing && w.dir < 0);
      const lane = this.laneFor(w);
      w.y += (lane.y - w.y) * Math.min(1, dt * 4);
      const lift = this.opts.bridges ? bridgeLiftAt(this.opts.bridges(), w.x) : 0;
      const groundY = w.y - lift;
      w.img.setDepth(lane.depth);
      w.dog?.setDepth(lane.depth);
      w.umbrella?.setDepth(lane.depth + 0.0001);
      w.img.setPosition(w.x, groundY - bob - jump);
      w.img.setAngle(0);
      if (w.dog) {
        w.dog.setTexture(standing || Math.floor(frame / 2) % 2 === 1 ? 'dogB' : 'dogA');
        w.dog.setFlipX(w.dir < 0);
        w.dog.setPosition(w.x + w.dir * 52 * w.scale, groundY - (standing ? 0 : bob * 0.6));
      }
      if (w.umbrella) w.umbrella.setPosition(w.x, groundY - bob - jump - 90 * w.scale);
    }
  }

  /**
   * Where a person should walk right now (feet y on a flat road, before the bridge lift) and how they are layered.
   * Near the bridge the near pavement ends and people step onto the kerb of the deck; at a bus shelter,
   * petrol pumps or a workshop they step aside to the strip next to the road and pass behind them.
   */
  private laneFor(w: Walker): { y: number; depth: number } {
    const base = { y: w.feetY, depth: w.far ? -4.1 + w.feetY / 100000 : 20 + (w.feetY - 650) / 1000 };
    if (w.far) return base;
    const bridges = this.opts.bridges?.() ?? [];
    if (bridges.some((b) => w.x > b.x0 - 160 && w.x < b.x1 + 160)) return { y: BRIDGE_KERB_Y, depth: 20 };
    const blocked = this.opts.blocked?.() ?? [];
    if (blocked.some((z) => w.x > z.x0 - 70 && w.x < z.x1 + 70)) return { y: PAST_OBSTACLE_Y + (w.feetY % 7), depth: 18.5 };
    return base;
  }

  /** The bus honks: everybody on the screen hops for a moment. */
  honk(scrollX: number): void {
    for (const w of this.walkers) {
      if (w.x > scrollX - 40 && w.x < scrollX + GAME_W + 40) {
        w.hop = 1;
        w.pause = Math.max(w.pause, 0.5);
      }
    }
  }

  /** The pictures of the people on the screen (what a snowball can hit). */
  images(): Phaser.GameObjects.Image[] {
    return this.walkers.map((w) => w.img);
  }

  /** A snowball hit this person: they jump, stop and look at what happened. */
  startle(img: Phaser.GameObjects.Image, secs = 1.6): void {
    const w = this.walkers.find((o) => o.img === img);
    if (!w) return;
    w.hop = 0.7;
    w.pause = Math.max(w.pause, secs);
  }

  private destroy(w: Walker): void {
    w.img.destroy();
    w.dog?.destroy();
    w.umbrella?.destroy();
  }
}
