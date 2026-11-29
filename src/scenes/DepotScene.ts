import Phaser from 'phaser';
import { audio } from '../audio/AudioEngine';
import { BusView, drawWheel } from '../bus/BusView';
import { STRIPE_COLORS, WHEEL_TYPES, type BusDesign, type DecorType, type WheelType } from '../bus/design';
import { BODY_SIZE } from '../bus/geometry';
import { planParts, type Part } from '../bus/parts';
import { C, GAME_H, GAME_W } from '../config';
import { MAX_FUEL, MAX_HEALTH } from '../core/rules';
import { t } from '../i18n';
import { Icons } from '../ui/draw';
import { Button, confetti, floatText, label } from '../ui/widgets';

export interface DepotData {
  design: BusDesign;
  health: number;
  fuel: number;
  fuelActive: boolean;
  /** Called when the child drives on, with the state of the bus. */
  onDone: (result: DepotResult) => void;
}

/** What the child leaves the depot with: the bus's condition and tank, and its new look. */
export interface DepotResult {
  health: number;
  fuel: number;
  wheels: WheelType;
  stripe: number | null;
  decor: DecorType;
}

const FLOOR_Y = 585;
const FUEL_STEP = 20;

interface Marker {
  part: Part;
  done: number;
  at: { x: number; y: number };
  c: Phaser.GameObjects.Container;
  ring: Phaser.GameObjects.Graphics;
  pips: Phaser.GameObjects.Graphics;
  zone: Phaser.GameObjects.Zone;
  /** Radius of the ring on screen. */
  r: number;
}

/**
 * The repair depot: its own screen. Every broken part of the bus pulses; the child taps it until it is fixed
 * (each part needs a couple of taps) and the health bar climbs to 100%. A pump fills the tank.
 */
export class DepotScene extends Phaser.Scene {
  private d!: DepotData;
  private bus!: BusView;
  private markers: Marker[] = [];
  private healthStart = 0;
  private health = 0;
  private fuel = 0;
  private hpBar!: Phaser.GameObjects.Graphics;
  private hpText!: Phaser.GameObjects.Text;
  private fuelBar!: Phaser.GameObjects.Graphics;
  private fuelText!: Phaser.GameObjects.Text;
  private hint!: Phaser.GameObjects.Text;
  private go!: Button;
  private celebrated = false;
  private hadParts = false;
  private left = false;
  private wheelsNow: WheelType = 'classic';
  private stripeNow: number | null = null;
  private decorNow: DecorType = 'stripe';
  private pickerKind: 'wheels' | 'paint' | null = null;
  private picker: Phaser.GameObjects.Container | null = null;
  private tabs: Partial<Record<'wheels' | 'paint', Button>> = {};
  private busy = false;

  constructor() {
    super('Depot');
  }

  init(data: DepotData): void {
    this.d = data;
    this.health = Math.min(MAX_HEALTH, Math.max(0, data.health));
    this.healthStart = this.health;
    this.fuel = data.fuel;
    this.markers = [];
    this.celebrated = false;
    this.left = false;
    this.wheelsNow = data.design.wheels;
    this.stripeNow = data.design.stripe;
    this.decorNow = data.design.decor;
    this.pickerKind = null;
    this.picker = null;
    this.tabs = {};
    this.busy = false;
  }

  create(): void {
    this.cameras.main.fadeIn(250, 45, 42, 50);
    this.drawWorkshop();

    // the bus on the lift
    const { L, H } = BODY_SIZE[this.d.design.body];
    const s = Math.min(960 / (L + 30), 390 / (H + 50));
    this.bus = new BusView(this, GAME_W / 2, FLOOR_Y, this.d.design);
    this.bus.setScale(s);
    const parts = planParts(MAX_HEALTH - Math.round(this.health), this.bus.layout);
    this.hadParts = parts.length > 0;
    this.bus.setParts(parts);
    for (const part of parts) this.addMarker(part, parts);

    this.createTitle();
    this.createHealthBar();
    this.createFuelPanel();

    this.hint = label(this, GAME_W / 2, 668, '', { size: 30, color: C.cream, strokeThickness: 6 });
    this.tweens.add({ targets: this.hint, scale: { from: 1, to: 1.05 }, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.easeInOut' });

    this.go = new Button(this, GAME_W - 110, 625, { r: 62, color: C.green, icon: (g, sz) => Icons.play(g, sz), onClick: () => this.leave() });
    label(this, GAME_W - 110, 698, t('depotGo'), { size: 22, strokeThickness: 5 });

    this.createTabs();

    this.refresh();
    if (!this.hadParts) this.celebrated = true; // nothing to fix: no fanfare
  }

  // ---------------------------------------------------------------- the picture

  private drawWorkshop(): void {
    const g = this.add.graphics();
    // back wall with a lighter upper part
    g.fillStyle(0x3f6f7a, 1);
    g.fillRect(0, 0, GAME_W, GAME_H);
    g.fillStyle(0x34606a, 1);
    g.fillRect(0, 330, GAME_W, FLOOR_Y - 330);
    g.lineStyle(3, 0x2b535c, 1);
    for (let x = 0; x < GAME_W; x += 160) g.lineBetween(x, 0, x, FLOOR_Y);
    // high windows
    for (const wx of [90, GAME_W - 230]) {
      g.fillStyle(0xbfe6f2, 1);
      g.fillRect(wx, 150, 140, 90);
      g.lineStyle(6, C.ink, 1);
      g.strokeRect(wx, 150, 140, 90);
      g.lineBetween(wx + 70, 150, wx + 70, 240);
      g.lineBetween(wx, 195, wx + 140, 195);
    }
    // tool board on the left wall
    g.fillStyle(0x8a6a4a, 1);
    g.lineStyle(5, C.ink, 1);
    g.fillRoundedRect(36, 290, 150, 150, 10);
    g.strokeRoundedRect(36, 290, 150, 150, 10);
    g.lineStyle(7, 0xcfd3d8, 1);
    g.lineBetween(64, 316, 64, 410);
    g.lineBetween(110, 316, 110, 392);
    g.lineBetween(156, 316, 156, 404);
    g.fillStyle(C.red, 1);
    g.fillRoundedRect(52, 404, 24, 22, 4);
    g.fillStyle(C.yellow, 1);
    g.fillRoundedRect(98, 386, 24, 22, 4);
    g.fillStyle(C.blue, 1);
    g.fillRoundedRect(144, 398, 24, 22, 4);
    // tyres on the right
    for (let i = 0; i < 3; i++) {
      g.fillStyle(0x2d2a32, 1);
      g.lineStyle(4, C.ink, 1);
      g.fillEllipse(GAME_W - 96, FLOOR_Y - 20 - i * 34, 120, 40);
      g.strokeEllipse(GAME_W - 96, FLOOR_Y - 20 - i * 34, 120, 40);
      g.fillStyle(0x9a9fa8, 1);
      g.fillEllipse(GAME_W - 96, FLOOR_Y - 20 - i * 34, 52, 18);
    }
    // hanging lamps with a warm glow
    for (const lx of [300, GAME_W / 2, GAME_W - 300]) {
      g.lineStyle(4, C.ink, 1);
      g.lineBetween(lx, 0, lx, 118);
      g.fillStyle(0x4a4650, 1);
      g.fillTriangle(lx - 40, 150, lx + 40, 150, lx, 112);
      g.fillStyle(C.yellow, 0.18);
      g.fillTriangle(lx - 90, 330, lx + 90, 330, lx, 150);
    }
    // floor with a hazard stripe at the front
    g.fillStyle(0x77747d, 1);
    g.fillRect(0, FLOOR_Y, GAME_W, GAME_H - FLOOR_Y);
    g.lineStyle(5, C.ink, 1);
    g.lineBetween(0, FLOOR_Y, GAME_W, FLOOR_Y);
    for (let x = -40; x < GAME_W; x += 56) {
      g.fillStyle(C.yellow, 1);
      g.fillPoints(
        [new Phaser.Math.Vector2(x, FLOOR_Y + 6), new Phaser.Math.Vector2(x + 28, FLOOR_Y + 6), new Phaser.Math.Vector2(x + 14, FLOOR_Y + 22), new Phaser.Math.Vector2(x - 14, FLOOR_Y + 22)],
        true,
      );
    }
    // the lift under the bus
    g.fillStyle(0x4a4650, 1);
    g.lineStyle(4, C.ink, 1);
    const { L } = BODY_SIZE[this.d.design.body];
    const half = Math.min(500, (L + 40) * 0.7);
    g.fillRoundedRect(GAME_W / 2 - half, FLOOR_Y - 6, half * 2, 14, 6);
    g.strokeRoundedRect(GAME_W / 2 - half, FLOOR_Y - 6, half * 2, 14, 6);
  }

  private createTitle(): void {
    const sign = this.add.graphics();
    sign.fillStyle(C.cream, 1);
    sign.lineStyle(6, C.ink, 1);
    sign.fillRoundedRect(GAME_W / 2 - 300, 20, 600, 78, 24);
    sign.strokeRoundedRect(GAME_W / 2 - 300, 20, 600, 78, 24);
    sign.fillStyle(C.orange, 1);
    sign.fillCircle(GAME_W / 2 - 250, 59, 28);
    sign.strokeCircle(GAME_W / 2 - 250, 59, 28);
    const w = this.add.graphics({ x: GAME_W / 2 - 250, y: 59 });
    Icons.wrench(w, 38, C.cream);
    label(this, GAME_W / 2 + 30, 60, t('depot'), { size: 44, color: C.ink, strokeThickness: 0 });
  }

  private createHealthBar(): void {
    const x = GAME_W / 2 - 230;
    const y = 112;
    const panel = this.add.graphics();
    panel.fillStyle(C.cream, 0.96);
    panel.lineStyle(4, C.ink, 1);
    panel.fillRoundedRect(x, y, 460, 40, 16);
    panel.strokeRoundedRect(x, y, 460, 40, 16);
    const icon = this.add.graphics({ x: x + 30, y: y + 20 });
    Icons.wrench(icon, 32, C.ink);
    this.hpBar = this.add.graphics();
    this.hpText = label(this, x + 400, y + 21, '', { size: 20, color: C.ink, strokeThickness: 0 });
  }

  private createFuelPanel(): void {
    if (!this.d.fuelActive) return;
    const x = 40;
    const y = 610;
    const pump = new Button(this, x + 52, y + 20, {
      r: 50,
      color: 0x3a86ff,
      icon: (g, sz) => Icons.pump(g, sz),
      onClick: () => this.fill(),
    });
    pump.setName('pump');
    const panel = this.add.graphics();
    panel.fillStyle(C.cream, 0.96);
    panel.lineStyle(4, C.ink, 1);
    panel.fillRoundedRect(x + 118, y + 2, 230, 36, 14);
    panel.strokeRoundedRect(x + 118, y + 2, 230, 36, 14);
    this.fuelBar = this.add.graphics();
    this.fuelText = label(this, x + 322, y + 21, '', { size: 18, color: C.ink, strokeThickness: 0 });
    this.tweens.add({ targets: pump, scale: { from: 1, to: 1.06 }, yoyo: true, repeat: -1, duration: 800, ease: 'Sine.easeInOut' });
  }

  // ---------------------------------------------------------------- broken parts

  /** The ring is as big as there is room for, so crowded parts can still be told apart by a finger. */
  private ringFor(part: Part, all: readonly Part[]): number {
    const at = this.bus.partWorld(part);
    let near = 1e9;
    for (const o of all) {
      if (o === part) continue;
      const w = this.bus.partWorld(o);
      near = Math.min(near, Math.hypot(w.x - at.x, w.y - at.y));
    }
    return Phaser.Math.Clamp(near * 0.42, 24, 40);
  }

  private addMarker(part: Part, all: readonly Part[]): void {
    const at = this.bus.partWorld(part);
    const r = this.ringFor(part, all);
    const c = this.add.container(at.x, at.y).setDepth(10);
    const ring = this.add.graphics();
    const pips = this.add.graphics();
    const wrench = this.add.graphics({ x: 0, y: -r - 12 });
    Icons.wrench(wrench, 34, C.orange);
    c.add([ring, pips, wrench]);
    this.tweens.add({ targets: ring, scale: { from: 0.88, to: 1.12 }, yoyo: true, repeat: -1, duration: 520 + Math.random() * 180, ease: 'Sine.easeInOut' });
    this.tweens.add({ targets: wrench, y: -r - 20, yoyo: true, repeat: -1, duration: 480, ease: 'Sine.easeInOut' });
    const zone = this.add.zone(at.x, at.y, r * 2 + 10, r * 2 + 10).setInteractive({ useHandCursor: true }).setDepth(11);
    const m: Marker = { part, done: 0, at, c, ring, pips, zone, r };
    zone.on('pointerdown', () => this.tapPart(m));
    this.drawMarker(m);
    this.markers.push(m);
  }

  private drawMarker(m: Marker): void {
    m.ring.clear();
    m.ring.lineStyle(7, C.ink, 1);
    m.ring.strokeCircle(0, 0, m.r);
    m.ring.lineStyle(5, C.orange, 1);
    m.ring.strokeCircle(0, 0, m.r);
    m.pips.clear();
    const n = m.part.taps;
    for (let i = 0; i < n; i++) {
      const px = (i - (n - 1) / 2) * 17;
      m.pips.fillStyle(i < m.done ? C.green : C.cream, 1);
      m.pips.lineStyle(3, C.ink, 1);
      m.pips.fillCircle(px, m.r + 16, 6);
      m.pips.strokeCircle(px, m.r + 16, 6);
    }
  }

  private tapPart(m: Marker): void {
    if (this.left || !this.markers.includes(m)) return;
    m.done++;
    this.health = Math.min(MAX_HEALTH, this.health + m.part.value / m.part.taps);
    this.spark(m.at.x, m.at.y);
    audio.clank();
    // the bus shudders a little under the tool
    const s = this.bus.scaleX;
    this.tweens.add({ targets: this.bus, scaleY: s * 0.985, yoyo: true, duration: 70, onComplete: () => this.bus.setScale(s) });
    this.tweens.add({ targets: m.c, scale: { from: 1.25, to: 1 }, duration: 160, ease: 'Back.easeOut' });

    if (m.done >= m.part.taps) {
      this.markers = this.markers.filter((x) => x !== m);
      this.bus.setParts(this.markers.map((x) => x.part));
      this.spark(m.at.x, m.at.y, 14);
      audio.coin();
      floatText(this, m.at.x, m.at.y - 30, `+${m.part.value}`, C.green, 38);
      m.zone.destroy();
      this.tweens.add({ targets: m.c, scale: 1.6, alpha: 0, duration: 260, onComplete: () => m.c.destroy() });
    } else {
      this.drawMarker(m);
    }
    this.refresh();
    if (this.markers.length === 0) this.celebrate();
  }

  private spark(x: number, y: number, count = 8): void {
    for (let i = 0; i < count; i++) {
      const dot = this.add.graphics({ x, y }).setDepth(30);
      dot.fillStyle(i % 2 ? C.yellow : C.orange, 1);
      dot.fillCircle(0, 0, 5 + (i % 3));
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      const r = 40 + Math.random() * 40;
      this.tweens.add({ targets: dot, x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, alpha: 0, scale: 0.3, duration: 380, ease: 'Cubic.easeOut', onComplete: () => dot.destroy() });
    }
  }

  private celebrate(): void {
    if (this.celebrated) return;
    this.celebrated = true;
    this.health = MAX_HEALTH;
    this.refresh();
    audio.fanfare();
    confetti(this, GAME_W / 2, 560, 70);
    this.tweens.add({ targets: this.go, scale: { from: 1, to: 1.14 }, yoyo: true, repeat: -1, duration: 500, ease: 'Sine.easeInOut' });
  }

  // ---------------------------------------------------------------- fuel

  private fill(): void {
    if (this.left || this.fuel >= MAX_FUEL) return;
    this.fuel = Math.min(MAX_FUEL, this.fuel + FUEL_STEP);
    audio.glug();
    const pump = this.children.getByName('pump') as Button | null;
    if (pump) this.tweens.add({ targets: pump, scale: { from: 1.2, to: 1 }, duration: 180, ease: 'Back.easeOut' });
    this.refresh();
    if (this.fuel >= MAX_FUEL) audio.coin();
  }

  // ---------------------------------------------------------------- wheels and paint

  /** Two round buttons on the right wall: new wheels, new stripe colour. */
  private createTabs(): void {
    const mk = (kind: 'wheels' | 'paint', y: number, color: number, icon: (g: Phaser.GameObjects.Graphics, s: number) => void, text: string): void => {
      const b = new Button(this, GAME_W - 70, y, { r: 38, color, icon, onClick: () => this.togglePicker(kind) });
      this.tabs[kind] = b;
      label(this, GAME_W - 70, y + 56, text, { size: 20, strokeThickness: 5 });
    };
    mk('wheels', 270, C.blue, (g, s) => Icons.tyre(g, s), t('depotWheels'));
    mk('paint', 400, C.purple, (g, s) => Icons.roller(g, s), t('depotPaint'));
  }

  private togglePicker(kind: 'wheels' | 'paint'): void {
    if (this.busy || this.left) return;
    audio.click();
    const same = this.pickerKind === kind;
    this.closePicker();
    if (same) return;
    this.pickerKind = kind;
    for (const [k, b] of Object.entries(this.tabs)) b?.setSelected(k === kind);
    this.hint.setVisible(false);
    this.openPicker(kind);
  }

  private closePicker(): void {
    this.picker?.destroy();
    this.picker = null;
    this.pickerKind = null;
    for (const b of Object.values(this.tabs)) b?.setSelected(false);
    this.hint.setVisible(true);
  }

  /** A strip above the floor with the choices: four kinds of wheels, or nine colours. */
  private openPicker(kind: 'wheels' | 'paint'): void {
    const c = this.add.container(0, 0).setDepth(40);
    const items: Array<{ key: string | number; draw: (g: Phaser.GameObjects.Graphics) => void; current: boolean; pick: () => void }> = [];
    if (kind === 'wheels') {
      for (const w of WHEEL_TYPES) {
        items.push({
          key: w,
          current: w === this.wheelsNow,
          draw: (g) => {
            const r = 24;
            g.setScale(1);
            drawWheel(g, w, r);
          },
          pick: () => this.changeWheels(w),
        });
      }
    } else {
      for (const col of STRIPE_COLORS) {
        items.push({
          key: col,
          current: col === this.stripeNow,
          draw: (g) => {
            g.fillStyle(col, 1);
            g.lineStyle(4, C.ink, 1);
            g.fillCircle(0, 0, 21);
            g.strokeCircle(0, 0, 21);
            g.fillStyle(0xffffff, 0.45);
            g.fillCircle(-7, -7, 5);
          },
          pick: () => this.changePaint(col),
        });
      }
    }
    const pitch = kind === 'wheels' ? 92 : 62;
    const w = items.length * pitch + 24;
    const x0 = GAME_W / 2 + 20 - w / 2;
    const y = 655;
    const panel = this.add.graphics();
    panel.fillStyle(C.cream, 0.97);
    panel.lineStyle(5, C.ink, 1);
    panel.fillRoundedRect(x0, y - 38, w, 76, 22);
    panel.strokeRoundedRect(x0, y - 38, w, 76, 22);
    c.add(panel);
    items.forEach((it, i) => {
      const ix = x0 + 12 + pitch / 2 + i * pitch;
      const ring = this.add.graphics({ x: ix, y });
      if (it.current) {
        ring.lineStyle(6, C.green, 1);
        ring.strokeCircle(0, 0, kind === 'wheels' ? 33 : 28);
      }
      const g = this.add.graphics({ x: ix, y });
      it.draw(g);
      const zone = this.add.zone(ix, y, pitch - 6, 70).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => it.pick());
      this.tweens.add({ targets: [g, ring], scale: { from: 0.4, to: 1 }, duration: 220 + i * 25, ease: 'Back.easeOut' });
      c.add([ring, g, zone]);
    });
    this.picker = c;
  }

  /** While something is being changed the repair rings step aside. */
  private dimMarkers(on: boolean): void {
    for (const m of this.markers) this.tweens.add({ targets: m.c, alpha: on ? 0.2 : 1, duration: 200 });
  }

  /**
   * New wheels with a little show: a jack lifts the bus, the old wheels spin off and shrink away,
   * the new ones pop out of nothing with a spin and sparks, and the bus drops back with a bounce.
   */
  private changeWheels(type: WheelType): void {
    if (this.busy || this.left || type === this.wheelsNow) return;
    this.busy = true;
    this.closePicker();
    this.dimMarkers(true);
    const bus = this.bus;
    const baseY = bus.y;
    const s = bus.scaleX;
    const lift = 26;

    // the jack under the middle of the bus
    const jack = this.add.container(bus.x, FLOOR_Y + 2).setDepth(9);
    const jg = this.add.graphics();
    jg.fillStyle(0x4a4650, 1);
    jg.lineStyle(4, C.ink, 1);
    jg.fillRoundedRect(-34, -8, 68, 12, 4);
    jg.strokeRoundedRect(-34, -8, 68, 12, 4);
    jg.fillStyle(C.orange, 1);
    jg.fillRect(-12, -lift - 6, 24, lift);
    jg.strokeRect(-12, -lift - 6, 24, lift);
    jack.add(jg);
    jack.setScale(1, 0.1);
    audio.clank();
    this.tweens.add({ targets: jack, scaleY: 1, duration: 320, ease: 'Sine.easeOut' });
    this.tweens.add({ targets: bus, y: baseY - lift, duration: 320, ease: 'Sine.easeOut' });

    const wheels = bus.wheelViews;
    const xs = wheels.map((w) => bus.x + w.x * s);
    // old wheels: spin and shrink away one after another
    wheels.forEach((w, i) => {
      this.tweens.add({
        targets: w,
        rotation: w.rotation + Math.PI * 4,
        scale: 0,
        duration: 340,
        delay: 360 + i * 130,
        ease: 'Back.easeIn',
        onStart: () => audio.clank(),
        onComplete: () => this.spark(xs[i]!, baseY - lift - bus.layout.wheelR * s * 0.4, 10),
      });
    });
    const swapAt = 360 + wheels.length * 130 + 360;
    this.time.delayedCall(swapAt, () => {
      bus.setWheels(type);
      this.wheelsNow = type;
      wheels.forEach((w) => w.setScale(0));
      // new wheels: pop out with a spin, a little overshoot and sparkles
      wheels.forEach((w, i) => {
        this.tweens.add({
          targets: w,
          scale: 1,
          rotation: w.rotation - Math.PI * 3,
          duration: 420,
          delay: i * 130,
          ease: 'Back.easeOut',
          onStart: () => {
            audio.coin();
            this.spark(xs[i]!, baseY - lift - bus.layout.wheelR * s * 0.4, 14);
          },
        });
      });
      // the bus comes down with a bounce, the jack goes back
      const downAt = wheels.length * 130 + 380;
      this.time.delayedCall(downAt, () => {
        this.tweens.add({ targets: bus, y: baseY, duration: 520, ease: 'Bounce.easeOut' });
        this.tweens.add({ targets: jack, scaleY: 0.1, duration: 260, onComplete: () => jack.destroy() });
        this.time.delayedCall(380, () => {
          audio.reward();
          confetti(this, bus.x, FLOOR_Y - 40, 28);
          this.dimMarkers(false);
          this.busy = false;
        });
      });
    });
  }

  /**
   * New colour for the stripe: a paint roller rolls along the side of the bus from the back to the front,
   * leaving the new colour behind it, with drops flying off. (A bus without a stripe gets one.)
   */
  private changePaint(color: number): void {
    if (this.busy || this.left || color === this.stripeNow) return;
    this.busy = true;
    this.closePicker();
    this.dimMarkers(true);
    const bus = this.bus;
    const s = bus.scaleX;
    if (this.decorNow === 'none') {
      this.decorNow = 'stripe';
      bus.setDesign({ ...bus.design, decor: 'stripe' });
    }
    const roller = this.add.container(bus.x, bus.y).setDepth(12);
    const rg = this.add.graphics();
    rg.fillStyle(color, 1);
    rg.lineStyle(4, C.ink, 1);
    rg.fillRoundedRect(-9, -26, 18, 52, 6); // the fat roller across the stripe
    rg.strokeRoundedRect(-9, -26, 18, 52, 6);
    rg.fillStyle(0xffffff, 0.4);
    rg.fillRect(-5, -22, 4, 44);
    rg.lineStyle(5, C.ink, 1);
    rg.lineBetween(0, -26, 0, -52); // the handle goes up
    rg.lineStyle(9, 0x8a6a4a, 1);
    rg.lineBetween(0, -52, 0, -92);
    roller.add(rg);
    roller.setAlpha(0);
    this.tweens.add({ targets: roller, alpha: 1, duration: 200 });
    audio.glug();
    let drip = 0;
    const midY = (): number => bus.y + bus.stripeMidY * s;
    bus.paintStripe(
      color,
      1700,
      (lx) => {
        roller.setPosition(bus.x + lx * s, midY());
        roller.setAngle(Math.sin(lx * 0.05) * 4);
        if (++drip % 4 === 0) this.drop(bus.x + lx * s, midY() + 26, color);
      },
      () => {
        this.stripeNow = color;
        this.tweens.add({ targets: roller, alpha: 0, y: roller.y - 60, duration: 300, onComplete: () => roller.destroy() });
        audio.reward();
        this.spark(bus.x, midY(), 16);
        this.tweens.add({ targets: bus, scaleY: s * 1.03, yoyo: true, duration: 140, onComplete: () => bus.setScale(s) });
        this.dimMarkers(false);
        this.busy = false;
      },
    );
  }

  /** A drop of paint falling off the roller. */
  private drop(x: number, y: number, color: number): void {
    const d = this.add.graphics({ x, y }).setDepth(11);
    d.fillStyle(color, 1);
    d.fillCircle(0, 0, 4);
    this.tweens.add({ targets: d, y: y + 40 + Math.random() * 30, alpha: 0, scaleY: 1.6, duration: 450, ease: 'Quad.easeIn', onComplete: () => d.destroy() });
  }

  // ---------------------------------------------------------------- readouts

  private refresh(): void {
    const x = GAME_W / 2 - 230;
    const y = 112;
    const k = this.health / MAX_HEALTH;
    const g = this.hpBar;
    g.clear();
    g.fillStyle(0x9a9fa8, 1);
    g.fillRoundedRect(x + 56, y + 9, 290, 22, 9);
    g.fillStyle(k >= 0.7 ? C.green : k >= 0.4 ? C.yellow : C.red, 1);
    if (k > 0) g.fillRoundedRect(x + 56, y + 9, Math.max(16, 290 * k), 22, 9);
    g.lineStyle(3, C.ink, 1);
    g.strokeRoundedRect(x + 56, y + 9, 290, 22, 9);
    this.hpText.setText(`${Math.round(this.health)}%`);

    if (this.d.fuelActive) {
      const fx = 40 + 118;
      const fy = 610;
      const fk = this.fuel / MAX_FUEL;
      const f = this.fuelBar;
      f.clear();
      f.fillStyle(0x9a9fa8, 1);
      f.fillRoundedRect(fx + 12, fy + 9, 150, 20, 8);
      f.fillStyle(fk >= 0.5 ? 0x3a86ff : fk > 0.25 ? C.yellow : C.red, 1);
      if (fk > 0) f.fillRoundedRect(fx + 12, fy + 9, Math.max(14, 150 * fk), 20, 8);
      f.lineStyle(3, C.ink, 1);
      f.strokeRoundedRect(fx + 12, fy + 9, 150, 20, 8);
      this.fuelText.setText(`${Math.round(this.fuel)}%`);
    }

    this.hint.setText(this.markers.length > 0 ? t('depotTap') : this.d.fuelActive && this.fuel < MAX_FUEL ? t('depotFuel') : t('depotDone'));
  }

  private leave(): void {
    if (this.left) return;
    this.left = true;
    audio.select();
    const result: DepotResult = {
      health: Math.round(this.markers.length === 0 && this.hadParts ? MAX_HEALTH : Math.max(this.healthStart, this.health)),
      fuel: this.fuel,
      wheels: this.wheelsNow,
      stripe: this.stripeNow,
      decor: this.decorNow,
    };
    this.cameras.main.fadeOut(200, 45, 42, 50);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.d.onDone(result);
      this.scene.stop();
    });
  }
}
