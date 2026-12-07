import Phaser from 'phaser';
import { audio } from '../audio/AudioEngine';
import { voice } from '../audio/voice';
import { BusView } from '../bus/BusView';
import { DEFAULT_DESIGN } from '../bus/design';
import { loadBusStatus, loadDesign } from '../bus/garage';
import { DRIVE_SCALE } from '../bus/geometry';
import { C, GAME_W } from '../config';
import { completedCount, loadProgress } from '../core/progress';
import { MAX_HEALTH } from '../core/rules';
import { LEVEL_COUNT } from '../core/campaign';
import { getSettings, updateSettings } from '../core/settings';
import { DICTS, LANGS, t } from '../i18n';
import { Icons } from '../ui/draw';
import { GROUND_Y } from '../ui/textures';
import { createScenery, currentEnv } from '../ui/scenery';
import { Button, label } from '../ui/widgets';

/** Sound + music toggles, reused by every scene. */
export function addAudioToggles(scene: Phaser.Scene, x: number, y: number): void {
  const soundBtn: Button = new Button(scene, x, y, {
    r: 34,
    color: C.blue,
    icon: (g, size) => Icons.sound(g, size, getSettings().sound),
    onClick: () => {
      updateSettings({ sound: !getSettings().sound });
      soundBtn.setIcon((g, size) => Icons.sound(g, size, getSettings().sound));
      audio.click();
    },
  });
  const musicBtn: Button = new Button(scene, x - 84, y, {
    r: 34,
    color: C.purple,
    icon: (g, size) => Icons.music(g, size, getSettings().music),
    onClick: () => {
      updateSettings({ music: !getSettings().music });
      musicBtn.setIcon((g, size) => Icons.music(g, size, getSettings().music));
    },
  });
  const voiceBtn: Button = new Button(scene, x - 168, y, {
    r: 34,
    color: C.green,
    icon: (g, size) => Icons.voice(g, size, getSettings().voice),
    onClick: () => {
      const next = !getSettings().voice;
      updateSettings({ voice: next });
      voiceBtn.setIcon((g, size) => Icons.voice(g, size, next));
      if (next) voice.speak('go', { priority: true });
    },
  });
  soundBtn.setScrollFactor(0).setDepth(90);
  musicBtn.setScrollFactor(0).setDepth(90);
  voiceBtn.setScrollFactor(0).setDepth(90);
}

const ASSIST_OFF = 0xb9b0a0;

export class MenuScene extends Phaser.Scene {
  private backdrop!: ReturnType<typeof createScenery>;
  private scrollX = 0;
  private bus!: BusView;

  constructor() {
    super('Menu');
  }

  create(): void {
    this.scrollX = 0;
    const env = currentEnv();
    audio.setMusicTheme('menu', { night: env.time === 'night' });
    audio.setMusicIntensity(0.4);
    this.backdrop = createScenery(this, env, { behindUi: true });

    const title = label(this, GAME_W / 2, 132, t('title'), { size: 84, color: C.yellow, strokeThickness: 14 });
    this.tweens.add({ targets: title, angle: { from: -2, to: 2 }, yoyo: true, repeat: -1, duration: 1400, ease: 'Sine.easeInOut' });

    const saved = loadDesign();
    const design = saved ?? { ...DEFAULT_DESIGN };
    this.bus = new BusView(this, GAME_W / 2, GROUND_Y, design);
    this.bus.setScale(DRIVE_SCALE[design.body]);
    this.bus.setNight(env.time === 'night');
    this.bus.setWipers(env.precip);
    if (saved) this.bus.setDamage(1 - loadBusStatus().health / MAX_HEALTH);
    this.bus.setPassengers(3);
    // Tap the bus to honk: small kids love it.
    this.bus.setInteractive(new Phaser.Geom.Rectangle(-420, -400, 840, 400), Phaser.Geom.Rectangle.Contains);
    this.bus.on('pointerdown', () => {
      audio.horn(design.body);
      const s = this.bus.scaleX;
      this.tweens.add({ targets: this.bus, scaleY: s * 0.93, yoyo: true, duration: 120, onComplete: () => this.bus.setScale(s) });
    });

    // Play: to the map of Astana if the bus is already built, otherwise to the factory first.
    const play = new Button(this, GAME_W - 190, 290, {
      r: 82,
      color: C.green,
      icon: (g, s) => Icons.play(g, s),
      onClick: () => this.go(saved ? 'Map' : 'Factory'),
    });
    this.tweens.add({ targets: play, scale: { from: 1, to: 1.08 }, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.easeInOut' });
    label(this, play.x, play.y + 112, t('play'), { size: 30 });
    label(this, play.x, play.y + 150, `${completedCount(loadProgress())}/${LEVEL_COUNT}`, { size: 24, strokeThickness: 4 });

    // Edit the bus: always reachable from here (and from pause / results)
    new Button(this, 190, 290, {
      r: 62,
      color: C.purple,
      icon: (g, s) => Icons.bus(g, s),
      onClick: () => this.go('Garage'),
    });
    label(this, 190, 290 + 94, t('garage'), { size: 28 });

    // Language badges
    LANGS.forEach((lang, i) => {
      const b = new Button(this, 64 + i * 100, 46, {
        w: 88,
        h: 52,
        color: getSettings().lang === lang ? C.yellow : C.cream,
        text: DICTS[lang].langBadge,
        textSize: 22,
        onClick: () => {
          updateSettings({ lang });
          this.scene.restart();
        },
      });
      b.setSelected(getSettings().lang === lang);
    });

    addAudioToggles(this, GAME_W - 56, 52);

    // Fullscreen (not available on iPhone Safari: there the game is installed to the home screen instead)
    if (this.scale.fullscreen.available) {
      new Button(this, GAME_W - 224, 52, {
        r: 34,
        color: C.orange,
        icon: (g, s) => Icons.fullscreen(g, s),
        onClick: () => {
          this.scale.toggleFullscreen();
          const lock = (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock;
          if (lock) void lock.call(screen.orientation, 'landscape').catch(() => undefined);
        },
      });
    }

    // Weather / season / day-night
    new Button(this, GAME_W - 70, 650, {
      r: 36,
      color: C.blue,
      icon: (g, s) => Icons.weather(g, s),
      onClick: () => this.go('World'),
    });
    label(this, GAME_W - 118, 650, t('world'), { size: 28, color: C.ink, stroke: C.cream, strokeThickness: 5 }).setOrigin(1, 0.5);

    // "Helper" mode for the youngest players: the bus brakes by itself.
    const helper: Button = new Button(this, 70, 650, {
      r: 36,
      color: getSettings().assist ? C.green : ASSIST_OFF,
      icon: (g, s) => Icons.wheel(g, s),
      onClick: () => {
        const on = !getSettings().assist;
        updateSettings({ assist: on });
        helper.setColor(on ? C.green : ASSIST_OFF);
      },
    });
    // Damage on / off: with it off, crashes and bumps never hurt the bus.
    const dmg: Button = new Button(this, 400, 650, {
      r: 36,
      color: getSettings().damage ? C.green : ASSIST_OFF,
      icon: (g, s) => Icons.wrench(g, s),
      onClick: () => {
        const on = !getSettings().damage;
        updateSettings({ damage: on });
        dmg.setColor(on ? C.green : ASSIST_OFF);
      },
    });
    label(this, 448, 650, t('damageOpt'), { size: 28, color: C.ink, stroke: C.cream, strokeThickness: 5 }).setOrigin(0, 0.5);
    // Turns on / off: junctions with a choice of two streets (off for now).
    const turns: Button = new Button(this, 70, 556, {
      r: 36,
      color: getSettings().junction ? C.green : ASSIST_OFF,
      icon: (g, s) => Icons.fork(g, s),
      onClick: () => {
        const on = !getSettings().junction;
        updateSettings({ junction: on });
        turns.setColor(on ? C.green : ASSIST_OFF);
      },
    });
    label(this, 118, 556, t('turnsOpt'), { size: 28, color: C.ink, stroke: C.cream, strokeThickness: 5 }).setOrigin(0, 0.5);

    // Snowballs on / off: in winter a tap throws a snowball from the bus.
    const snow: Button = new Button(this, 400, 556, {
      r: 36,
      color: getSettings().snowballs ? C.green : ASSIST_OFF,
      icon: (g, s) => Icons.snow(g, s),
      onClick: () => {
        const on = !getSettings().snowballs;
        updateSettings({ snowballs: on });
        snow.setColor(on ? C.green : ASSIST_OFF);
      },
    });
    label(this, 448, 556, t('snowOpt'), { size: 28, color: C.ink, stroke: C.cream, strokeThickness: 5 }).setOrigin(0, 0.5);

    // Traffic on / off: with it off the road is empty, only our bus.
    const cars: Button = new Button(this, 760, 650, {
      r: 36,
      color: getSettings().traffic ? C.green : ASSIST_OFF,
      icon: (g, s) => Icons.car(g, s),
      onClick: () => {
        const on = !getSettings().traffic;
        updateSettings({ traffic: on });
        cars.setColor(on ? C.green : ASSIST_OFF);
      },
    });
    label(this, 808, 650, t('trafficOpt'), { size: 28, color: C.ink, stroke: C.cream, strokeThickness: 5 }).setOrigin(0, 0.5);
    label(this, 118, 650, t('assist'), { size: 28, color: C.ink, stroke: C.cream, strokeThickness: 5 }).setOrigin(0, 0.5);
  }

  private go(scene: string, data?: object): void {
    audio.select();
    this.cameras.main.fadeOut(250, 45, 42, 50);
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(scene, data));
  }

  update(_: number, delta: number): void {
    const dt = delta / 1000;
    this.scrollX += dt * 90;
    this.backdrop.update(this.scrollX, dt);
    this.bus.roll(dt * 90, dt, 0.25);
  }
}
