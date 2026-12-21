import Phaser from 'phaser';
import { audio } from '../audio/AudioEngine';
import { themeForCity } from '../audio/musicThemes';
import { voice } from '../audio/voice';
import { BusView } from '../bus/BusView';
import { DEFAULT_DESIGN, type BodyType } from '../bus/design';
import { loadBusStatus, loadDesign, loadGarage, restyleBus, saveBusStatus, saveGarage } from '../bus/garage';
import { DRIVE_SCALE } from '../bus/geometry';
import { getSettings, updateSettings } from '../core/settings';
import { C, GAME_H, GAME_W } from '../config';
import { bridgeLiftAt, bridgeSlopeDegAt } from '../core/bridge';
import { START_X, generateLevel, type LevelData, type LightData, type StopData, type StopPlace } from '../core/level';
import { planJunction, type Branch, type JunctionPlan } from '../core/junction';
import type { Env } from '../core/world';
import type { CrossroadData } from './CrossroadScene';
import { mulberry32 } from '../core/rng';
import {
  POINTS,
  ScoreKeeper,
  crossedLine,
  hasMissedStop,
  isInStopZone,
  PHYSICS,
  brakingDistance,
  canStopBefore,
  countMatchingDestinations,
  isWaitingBeforeLine,
} from '../core/rules';
import { TrafficLightModel, type LightState } from '../core/traffic';
import { t, type TextKey } from '../i18n';
import { benchSeats, drawBench, drawShelter, shelterSeats, type Seat } from '../ui/stopShelter';
import { Icons, drawChildrenSign, drawCrosswalkSign, drawMiniLight, drawPlaceIcon, drawRoadStopSign, drawStar, drawStopSign } from '../ui/draw';
import { GROUND_Y, PASSENGER_VARIANTS, SIDEWALK_FEET_Y, SIT_HIP, STREET_Y, WALK_FRAMES, isKid } from '../ui/textures';
import { BridgeView } from '../ui/bridge';
import { createScenery } from '../ui/scenery';
import { DoorFolk } from '../ui/doorFolk';
import { cityForLevel, landmarkForLevel } from '../core/campaign';
import { drawLandmark } from '../ui/landmarks';
import { drawLandmarkBig } from '../ui/landmarkScenes';
import { Walkers } from '../traffic/Walkers';
import type { DepotResult } from './DepotScene';
import { TrafficManager } from '../traffic/TrafficManager';
import { BUMP, CHILDREN, LOW_FUEL, MAX_FUEL, MAX_HEALTH, NITRO, bumpDamage, bumpResult, childrenZoneResult, conditionOf, crashDamage, fuelPerformance, fuelUse, nitroStep, performanceFor, REVERSE } from '../core/rules';
import { LaneTraffic, type LaneCrash } from '../traffic/LaneTraffic';
import { Crossing, depthForY } from '../traffic/Crossing';
import { createLaneMotion, startLaneChange, stepLaneChange, type LaneIndex, type LaneMotion } from '../traffic/lanes';
import { precipKind, resolveEnv } from '../core/world';
import { exhaustLook } from '../core/exhaust';
import { SNOWMAN_ROOM, planSnowmen } from '../core/snowmen';
import { drawSignalPost } from '../ui/trafficLight';
import { Annoyance } from '../core/snowballs';
import { ScreenSnow, Snowballs, type SnowTarget } from '../ui/snowballs';
import { createSnowmanSpot, type SnowmanHandle } from '../ui/snowmen';
import { Button, HoldButton, floatText, label } from '../ui/widgets';
import { addAudioToggles } from './MenuScene';

type G = Phaser.GameObjects.Graphics;

const ROAD_TOP = STREET_Y + 50;
const ROAD_BOTTOM = STREET_Y + 180;
const PAX_SCALE = 0.85;

interface StopPerson {
  /** Which of the passenger pictures this person uses (standing: `pax<n>`, sitting: `paxSit<n>`). */
  variant: number;
  /** Sitting on a bench until the bus stops; then they get up and walk over. */
  sitting: boolean;
  img: Phaser.GameObjects.Image;
  arm: G;
  destination: StopPlace;
}

interface StopRt {
  data: StopData;
  state: 'waiting' | 'serving' | 'done' | 'missed';
  people: StopPerson[];
  arrow: Phaser.GameObjects.Container;
  announced: boolean;
  waving?: boolean;
  laneHinted?: boolean;
  /** The arrow was shown again after the stop was missed (we can back up to it). */
  retryHinted?: boolean;
  last: boolean;
}

interface LightRt {
  data: LightData;
  model: TrafficLightModel;
  /** The signal post on the far pavement. */
  lamps: G;
  night: boolean;
  forced: boolean;
  rewarded: boolean;
  hintFor: LightState | null;
  waitedAtRed: boolean;
  /** People crossing on the zebra while the light is red. */
  crossing: Crossing;
  prevState: LightState;
}

interface StationRt {
  zoneEnd: number;
  /** A gas station (petrol) or a repair depot (the child fixes the bus by hand). */
  kind: 'fuel' | 'depot';
  state: 'waiting' | 'serving' | 'done' | 'skipped';
  arrow: Phaser.GameObjects.Container;
  announced: boolean;
  /** x of the two pumps on the sidewalk. */
  pumps: number[];
}

/** The junction in the middle of the route: the bus stops here and turns left or right on the crossroad screen. */
interface JunctionRt {
  x: number;
  state: 'waiting' | 'choosing' | 'done';
  arrow: Phaser.GameObjects.Container;
  announced: boolean;
}

/** Everything the road is made of in one stretch (a whole level, or one street after the junction). */
type RoutePart = Pick<LevelData, 'items' | 'stations' | 'depots' | 'bumps' | 'crosswalks' | 'stopSigns' | 'parked' | 'children' | 'bridges'>;

interface CrosswalkRt {
  lineX: number;
  crossing: Crossing;
  spawned: boolean;
  rewarded: boolean;
  hinted: boolean;
  penalty: boolean;
}

interface StopSignRt {
  lineX: number;
  stopped: boolean;
  hold: number;
  hinted: boolean;
  penalty: boolean;
}

type Phase = 'driving' | 'serving' | 'finishing' | 'ended';

export interface DriveResult {
  level: number;
  score: number;
  mistakes: number;
  passengers: number;
  /** Condition of the bus at the end, 0..100. */
  health: number;
  /** Remaining petrol at the end, 0..100. */
  fuel?: number;
  fuelActive?: boolean;
}

export class DriveScene extends Phaser.Scene {
  private level!: LevelData;
  /** The junction and its two streets (none on level 1); `level` is only the first part of the route until a street is chosen. */
  private plan: JunctionPlan | null = null;
  private junction: JunctionRt | null = null;
  private barObjs: Phaser.GameObjects.GameObject[] = [];
  private envNow!: Env;
  /** Stretches of the near pavement with a bus shelter, pumps or a workshop on them (walkers go round). */
  private sidewalkBlocks: Array<{ x0: number; x1: number }> = [];
  private backdrop!: ReturnType<typeof createScenery>;
  /** People going in and out of the doors of the buildings behind the street. */
  private doorFolk!: DoorFolk;
  private bus!: BusView;
  private score!: ScoreKeeper;
  private stops: StopRt[] = [];
  private signals: LightRt[] = [];
  private crosswalks: CrosswalkRt[] = [];
  private stopSigns: StopSignRt[] = [];
  private bridgeViews: BridgeView[] = [];
  private phase: Phase = 'driving';
  private v = 0;
  private stillTime = 0;
  private aboard = 0;
  private paused = false;
  private gasTouched = false;
  private assist = false;
  private traffic!: TrafficManager;
  private lane!: LaneTraffic;
  private walkers!: Walkers;
  /** Winter: the snowmen along the road, and the snowballs thrown by tapping the screen. */
  private snowmen: SnowmanHandle[] = [];
  private snowballs: Snowballs | null = null;
  private screenSnow: ScreenSnow | null = null;
  /** 100 = like new. Crashes and hard bumps wear the bus out. */
  private health = MAX_HEALTH;
  private hpC!: Phaser.GameObjects.Container;
  private hpBar!: G;
  private hpText!: Phaser.GameObjects.Text;
  private smoke: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private smokeLevel = 0;
  private coughTimer = 4;
  /** Petrol: 100 = full. Level 1 has no petrol system. */
  private fuel = MAX_FUEL;
  private fuelActive = false;
  private fuelC!: Phaser.GameObjects.Container;
  private fuelBar!: G;
  private fuelText!: Phaser.GameObjects.Text;
  private lowFuelShown = false;
  private emptyShown = false;
  private emptyTimer = 0;
  private stations: StationRt[] = [];
  private stillTimeSt = 0;
  private fuelPrevV = 0;
  /** Reverse gear: the pedal drives backwards. `vr` is the speed backwards (px/s, ≥ 0), `v` stays the forward speed. */
  private reverseMode = false;
  private vr = 0;
  private beepT = 0;
  private reverseBtn!: Button;
  private reverseHinted = false;
  /** Where the bus is on the screen (its centre, px): it moves forward when we speed up and back when we brake or reverse. */
  private leadNow = 360;
  /** Nitro: a short burst of speed. */
  private nitro: number = NITRO.max;
  private nitroLocked = false;
  private boosting = false;
  private nitroBtn!: HoldButton;
  private laneBtn!: Button;
  private busLane: LaneMotion = createLaneMotion(0);
  private lastBlinkerPhase = -1;
  private nitroC!: Phaser.GameObjects.Container;
  private nitroBar!: G;
  private nitroShown = -1;
  private flame: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  /** Puffs from the exhaust pipe: hardly seen in summer, thick white clouds in winter. */
  private exhaust: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private exhaustEvery = 0;
  private streaks: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  /** Speed bumps the bus has already driven over. */
  private bumpsDone = new Set<number>();
  /** World x of the sewer covers in the road: each wheel that rolls over one clanks. */
  private manholes: Array<{ x: number; g: G }> = [];
  private childrenDone = new Set<number>();
  private childrenHinted = new Set<number>();
  /** Seconds the bus is still shaken after hitting somebody (no gas). */
  private stun = 0;
  private crashCooldown = 0;
  private lastHorn = -1000;
  private busBody: BodyType = 'city';
  private rainActive = false;
  private wiperTimer = 0;
  private wasMovingFast = false;
  /** Screen x of the bus centre; leaves more road visible ahead of the bus. */
  private camLead = 360;
  private rng = mulberry32(1);

  private gas!: HoldButton;
  private brake!: HoldButton;
  private keys!: Record<'right' | 'left' | 'd' | 'a' | 'shift' | 'n', Phaser.Input.Keyboard.Key>;
  private scoreText!: Phaser.GameObjects.Text;
  private paxText!: Phaser.GameObjects.Text;
  private aboardDestinations: StopPlace[] = [];
  private destHud!: Phaser.GameObjects.Container;
  private progressBus!: G;
  private toBar: (worldX: number) => number = () => 0;
  private banner: Phaser.GameObjects.Container | null = null;
  private pauseLayer: Phaser.GameObjects.Container | null = null;
  private startHint: Phaser.GameObjects.Container | null = null;

  constructor() {
    super('Drive');
  }

  init(data: { level?: number }): void {
    const n = Math.max(1, data.level ?? 1);
    this.plan = getSettings().junction ? planJunction(n) : null;
    this.junction = null;
    this.barObjs = [];
    this.sidewalkBlocks = [];
    this.level = this.plan ? this.plan.trunk : generateLevel(n);
    this.score = new ScoreKeeper();
    this.stops = [];
    this.signals = [];
    this.crosswalks = [];
    this.stopSigns = [];
    this.bridgeViews = [];
    this.phase = 'driving';
    this.v = 0;
    this.stillTime = 0;
    this.aboard = 0;
    this.aboardDestinations = [];
    this.paused = false;
    this.gasTouched = false;
    this.assist = getSettings().assist;
    this.stun = 0;
    this.crashCooldown = 0;
    this.bumpsDone = new Set<number>();
    this.manholes = [];
    this.childrenDone = new Set<number>();
    this.childrenHinted = new Set<number>();
    const status = loadBusStatus();
    this.health = status.health;
    this.smoke = null;
    this.smokeLevel = 0;
    this.coughTimer = 4;
    this.fuelActive = this.level.level >= 2;
    this.fuel = this.fuelActive ? status.fuel : MAX_FUEL;
    this.lowFuelShown = this.fuelActive && this.fuel <= LOW_FUEL;
    this.emptyShown = false;
    this.emptyTimer = 0;
    this.stations = [];
    this.stillTimeSt = 0;
    this.fuelPrevV = 0;
    this.reverseMode = false;
    this.vr = 0;
    this.beepT = 0;
    this.reverseHinted = false;
    this.nitro = NITRO.max;
    this.nitroLocked = false;
    this.boosting = false;
    this.nitroShown = -1;
    this.busLane = createLaneMotion(0);
    this.lastBlinkerPhase = -1;
    this.flame = null;
    this.exhaust = null;
    this.exhaustEvery = 0;
    this.streaks = null;
    this.banner = null;
    this.pauseLayer = null;
    this.rng = mulberry32(this.level.level * 31 + 5);
  }

  create(): void {
    this.time.paused = false;
    this.tweens.resumeAll();
    this.cameras.main.fadeIn(300, 45, 42, 50);
    this.cameras.main.setBounds(0, 0, this.level.length, GAME_H);
    const env = { ...resolveEnv(this.level.level, getSettings().world), city: cityForLevel(this.level.level) };
    this.backdrop = createScenery(this, env);
    this.doorFolk = new DoorFolk(this, this.backdrop, { night: env.time === 'night', rainy: env.precip && env.season !== 'winter' });
    this.envNow = env;

    const design = loadDesign() ?? { ...DEFAULT_DESIGN };
    this.busBody = design.body;
    this.bus = new BusView(this, START_X, GROUND_Y, design);
    this.bus.setScale(DRIVE_SCALE[design.body]).setDepth(10);
    this.camLead = 140 + this.bus.lengthWorld() / 2;
    this.leadNow = this.camLead;
    this.bus.setNight(env.time === 'night');
    this.bus.setWipers(env.precip);
    this.createExhaust(env);
    this.bus.setDamage(1 - this.health / MAX_HEALTH);
    this.updateSmoke();
    this.traffic = new TrafficManager(this, {
      night: env.time === 'night',
      level: this.level.level,
      bumps: this.level.bumps,
      bridges: this.level.bridges,
      off: !getSettings().traffic,
    });
    this.traffic.prewarm(Phaser.Math.Clamp(START_X - this.camLead, 0, this.level.length - GAME_W));
    this.lane = new LaneTraffic(this, {
      night: env.time === 'night',
      level: this.level.level,
      bumps: this.level.bumps,
      parked: this.level.parked,
      stops: this.level.items.filter((i) => i.kind === 'stop').map((i) => i.zoneEnd),
      bridges: this.level.bridges,
      off: !getSettings().traffic,
    });
    this.lane.prewarm(START_X);
    this.walkers = new Walkers(this, {
      night: env.time === 'night',
      rainy: env.precip && env.season !== 'winter',
      bridges: () => this.level.bridges,
      blocked: () => this.sidewalkBlocks,
    });
    this.walkers.prewarm(Phaser.Math.Clamp(START_X - this.camLead, 0, this.level.length - GAME_W));
    this.bus.setPassengers(0);
    this.bridgeViews = [];
    this.snowmen = [];
    this.snowballs = null;
    this.screenSnow = null;

    this.addRouteObjects(this.level, env, !this.plan);
    if (this.plan) this.createJunction(this.plan.junctionX);
    else this.createFinish(env.time === 'night');
    this.createHud();
    this.createHealthBar();
    this.createNitroGauge();
    if (this.fuelActive) this.createFuelGauge();
    this.createControls();
    if (env.season === 'winter' && getSettings().snowballs) this.setupSnowballs(env.time === 'night');

    audio.setMusicTheme(themeForCity(env.city), { night: env.time === 'night' });
    audio.setMusicIntensity(0.2);
    audio.setMusicPaused(false);
    audio.startEngine();
    const precip = env.precip ? precipKind(env) : null;
    this.rainActive = precip === 'rain';
    this.wiperTimer = 0.8;
    this.wasMovingFast = false;
    if (precip === 'rain') audio.startAmbience('rain');
    else if (precip === 'snow') audio.startAmbience('snow');
    else if (env.time === 'night') audio.startAmbience('night');
    this.events.once('shutdown', () => {
      this.time.paused = false;
      this.tweens.resumeAll();
      audio.stopEngine();
      audio.stopAmbience();
      audio.stopSiren();
      audio.nitroOff();
      audio.setMusicPaused(false);
      voice.stop();
    });

    this.showStartHint();
  }

  // ---------------------------------------------------------------- world

  private drawZebra(x: number): void {
    const road = this.add.graphics().setDepth(-4);
    // Stop lines: ours across our two lanes (the lower half of the road), the oncoming one,
    // on the far side of the zebra crossing, across the two oncoming lanes.
    road.fillStyle(C.roadLine, 1);
    const centre = ROAD_TOP + 66;
    const stopLine = (lx: number, y0: number, y1: number) =>
      road.fillPoints(
        [
          new Phaser.Math.Vector2(lx - 6 - 12 * ((y0 - ROAD_TOP) / (ROAD_BOTTOM - ROAD_TOP)), y0),
          new Phaser.Math.Vector2(lx + 6 - 12 * ((y0 - ROAD_TOP) / (ROAD_BOTTOM - ROAD_TOP)), y0),
          new Phaser.Math.Vector2(lx + 6 - 12 * ((y1 - ROAD_TOP) / (ROAD_BOTTOM - ROAD_TOP)), y1),
          new Phaser.Math.Vector2(lx - 6 - 12 * ((y1 - ROAD_TOP) / (ROAD_BOTTOM - ROAD_TOP)), y1),
        ],
        true,
      );
    stopLine(x, centre, ROAD_BOTTOM);
    stopLine(x + 185, ROAD_TOP, centre - 4);
    // Zebra crossing: the bars run ALONG the road, one behind the other across its width,
    // and people walk over them (bars across the road would be a pattern for cars, not for people).
    road.fillStyle(C.roadLine, 0.92);
    const rows = 7;
    const roadH = ROAD_BOTTOM - ROAD_TOP;
    let y = ROAD_TOP + 8;
    for (let r = 0; r < rows; r++) {
      const near = r / (rows - 1); // 0 = far side of the road, 1 = near side
      const barH = 8 + 4 * near; // nearer bars look a little thicker
      const slant = -12 * ((y - ROAD_TOP) / roadH); // same slant as the stop line
      road.fillRoundedRect(x + 26 + slant, y, 144, barH, 3);
      y += barH + 6 + 3 * near;
    }
  }

  private createLight(data: LightData, night: boolean): void {
    const x = data.lineX;
    this.drawZebra(x);

    // one post on the far pavement, past the zebra
    const lamps = this.add.graphics().setDepth(-2);
    const rt: LightRt = {
      data,
      model: new TrafficLightModel(mulberry32(data.seed), data.initial),
      lamps,
      night,
      forced: false,
      rewarded: false,
      hintFor: null,
      waitedAtRed: false,
      crossing: new Crossing(this, x + 26, x + 170),
      prevState: data.initial,
    };
    this.signals.push(rt);
    this.drawLamps(rt);
  }

  /** Uncontrolled zebra crossing with a blue pedestrian sign on the far sidewalk. */
  private createCrosswalk(x: number): void {
    this.drawZebra(x);
    const sx = x + 200;
    const pole = this.add.graphics().setDepth(-3);
    pole.fillStyle(0x4a4650, 1);
    pole.lineStyle(3, C.ink, 1);
    pole.fillRect(sx - 5, 290, 10, STREET_Y + 44 - 290);
    pole.strokeRect(sx - 5, 290, 10, STREET_Y + 44 - 290);
    drawCrosswalkSign(pole, sx, 265, 34);
    this.crosswalks.push({
      lineX: x,
      crossing: new Crossing(this, x + 26, x + 170),
      spawned: false,
      rewarded: false,
      hinted: false,
      penalty: false,
    });
  }

  /** Stop line across our lanes with a red octagonal STOP sign on the near sidewalk. */
  private createStopSign(x: number): void {
    const road = this.add.graphics().setDepth(-4);
    const centre = ROAD_TOP + 66;
    const roadH = ROAD_BOTTOM - ROAD_TOP;
    const slant0 = -12 * ((centre - ROAD_TOP) / roadH);
    const slant1 = -12;
    road.fillStyle(C.roadLine, 1);
    road.fillPoints(
      [
        new Phaser.Math.Vector2(x - 7 + slant0, centre),
        new Phaser.Math.Vector2(x + 7 + slant0, centre),
        new Phaser.Math.Vector2(x + 7 + slant1, ROAD_BOTTOM),
        new Phaser.Math.Vector2(x - 7 + slant1, ROAD_BOTTOM),
      ],
      true,
    );

    const sx = x + 36;
    const sign = this.add.graphics().setDepth(20);
    sign.fillStyle(0x4a4650, 1);
    sign.lineStyle(3, C.ink, 1);
    sign.fillRect(sx - 5, 530, 10, SIDEWALK_FEET_Y + 4 - 530);
    sign.strokeRect(sx - 5, 530, 10, SIDEWALK_FEET_Y + 4 - 530);
    drawRoadStopSign(sign, sx, 515, 36);
    label(this, sx, 515, 'STOP', { size: 17, color: C.cream, strokeThickness: 0 }).setDepth(21);

    this.stopSigns.push({ lineX: x, stopped: false, hold: 0, hinted: false, penalty: false });
  }

  /** Triangular "Children" sign on the near sidewalk: slow down as you pass. */
  private createChildrenSign(x: number): void {
    const sign = this.add.graphics().setDepth(20);
    sign.fillStyle(0x4a4650, 1);
    sign.lineStyle(3, C.ink, 1);
    sign.fillRect(x - 4, 584, 8, SIDEWALK_FEET_Y + 4 - 584);
    sign.strokeRect(x - 4, 584, 8, SIDEWALK_FEET_Y + 4 - 584);
    drawChildrenSign(sign, x, 554, 34);
  }

  private drawLamps(rt: LightRt): void {
    const x = rt.data.lineX;
    drawSignalPost(rt.lamps, x + 200, STREET_Y + 44, 120, 2.5, rt.model.state, rt.night);
  }

  /** A few sewer covers in the road, in the gaps away from stops, lights, bumps, crossings, stations and bridges. Pure decoration. */
  private addManholes(part: RoutePart, night: boolean): void {
    const avoid: Array<[number, number]> = [];
    for (const item of part.items) {
      if (item.kind === 'stop') avoid.push([item.zoneEnd - 400, item.zoneEnd + 150]);
      else avoid.push([item.lineX - 150, item.lineX + 450]);
    }
    for (const x of [...part.stations, ...part.depots, ...part.bumps, ...part.crosswalks, ...part.stopSigns, ...part.parked, ...part.children]) avoid.push([x - 350, x + 350]);
    for (const b of part.bridges) avoid.push([b.x0 - 300, b.x1 + 300]);
    if (this.plan) avoid.push([this.plan.junctionX - 600, this.plan.junctionX + 900]);
    const xs = [...part.items.map((i) => (i.kind === 'stop' ? i.zoneEnd : i.lineX)), ...part.stations, ...part.depots];
    if (xs.length === 0) return;
    const from = Math.max(1200, Math.min(...xs) - 1200);
    const to = (Number.isFinite(this.level.finishX) ? Math.min(this.level.finishX, Math.max(...xs) + 1200) : Math.max(...xs) + 1200) - 300;
    const rng = mulberry32(this.level.level * 977 + Math.round(from));
    for (let x = from + rng() * 600; x < to; x += 1500 + rng() * 1300) {
      if (avoid.some(([a, b]) => x > a && x < b)) continue;
      // in one of our two lanes (the lower half of the road), where the bus and the cars drive over it
      this.drawManhole(x, ROAD_TOP + 86 + rng() * 34, night);
    }
  }

  /** A round cast-iron sewer cover seen at an angle: rim, grid of ridges and a glint. */
  private drawManhole(x: number, y: number, night: boolean): void {
    const g = this.add.graphics().setDepth(-4);
    this.manholes.push({ x, g });
    const w = 78;
    const h = 24;
    const metal = night ? 0x2a2c35 : 0x4a4d57;
    g.fillStyle(0x000000, 0.28); // the dark gap round the cover
    g.fillEllipse(x, y + 1, w + 8, h + 5);
    g.fillStyle(metal, 1);
    g.fillEllipse(x, y, w, h);
    g.lineStyle(2, night ? 0x4a4d5a : 0x7a7e8a, 0.9); // the rim
    g.strokeEllipse(x, y, w - 4, h - 3);
    // ridges: criss-cross lines clipped to the ellipse by calculating the chord at each offset
    g.lineStyle(2, 0x000000, 0.4);
    const a = w / 2 - 6;
    const b = h / 2 - 3;
    for (let i = -3; i <= 3; i++) {
      const dx = (i / 3.4) * a;
      const dy = b * Math.sqrt(Math.max(0, 1 - (dx / a) ** 2));
      g.lineBetween(x + dx, y - dy, x + dx, y + dy);
    }
    for (let j = -1; j <= 1; j++) {
      const dy = (j / 1.6) * b;
      const dx = a * Math.sqrt(Math.max(0, 1 - (dy / b) ** 2));
      g.lineBetween(x - dx, y + dy, x + dx, y + dy);
    }
    g.fillStyle(0xffffff, night ? 0.1 : 0.22); // a glint on the upper left
    g.fillEllipse(x - w * 0.2, y - h * 0.25, w * 0.22, h * 0.14);
  }

  /** A yellow-and-black speed bump across the road, with a warning sign before it. */
  private createBump(bx: number): void {
    const g = this.add.graphics().setDepth(-4);
    const w = 52;
    const h = ROAD_BOTTOM - ROAD_TOP;
    const rows = 9;
    const slant = 12; // the same slant as the zebra crossing
    for (let i = 0; i < rows; i++) {
      const y0 = ROAD_TOP + (h * i) / rows;
      const y1 = ROAD_TOP + (h * (i + 1)) / rows;
      const o0 = -slant * (i / rows);
      const o1 = -slant * ((i + 1) / rows);
      g.fillStyle(i % 2 === 0 ? 0xffd23f : 0x2d2a32, 1);
      g.fillPoints(
        [new Phaser.Math.Vector2(bx - w / 2 + o0, y0), new Phaser.Math.Vector2(bx + w / 2 + o0, y0), new Phaser.Math.Vector2(bx + w / 2 + o1, y1), new Phaser.Math.Vector2(bx - w / 2 + o1, y1)],
        true,
      );
    }
    // round, raised look: a light edge on the left, a shadow on the right
    g.lineStyle(5, 0xfff3b0, 0.9);
    g.lineBetween(bx - w / 2, ROAD_TOP, bx - w / 2 - slant, ROAD_BOTTOM);
    g.lineStyle(7, C.ink, 0.45);
    g.lineBetween(bx + w / 2 + 2, ROAD_TOP, bx + w / 2 + 2 - slant, ROAD_BOTTOM);

    // warning sign on the near sidewalk, a little before the bump
    const sx = bx - 420;
    const sign = this.add.graphics().setDepth(20);
    sign.fillStyle(0x4a4650, 1);
    sign.fillRect(sx - 4, 590, 8, SIDEWALK_FEET_Y + 4 - 590);
    sign.fillStyle(C.cream, 1);
    sign.lineStyle(6, C.red, 1);
    const tri = [new Phaser.Math.Vector2(sx, 520), new Phaser.Math.Vector2(sx + 36, 586), new Phaser.Math.Vector2(sx - 36, 586)];
    sign.fillPoints(tri, true);
    sign.strokePoints(tri, true, true);
    sign.lineStyle(5, C.ink, 1);
    sign.beginPath();
    sign.arc(sx, 578, 20, Math.PI * 1.1, Math.PI * 1.9, false);
    sign.strokePath();
    sign.lineBetween(sx - 24, 578, sx + 24, 578);
  }

  private createStop(data: StopData, last: boolean, night: boolean): void {
    const busLen = this.bus.lengthWorld();
    const x1 = data.zoneEnd;
    const x0 = x1 - busLen + 10;

    // Yellow "bus zone" on the road
    const road = this.add.graphics().setDepth(-4);
    road.fillStyle(C.yellow, 0.25);
    road.fillRect(x0, ROAD_TOP + 66, x1 - x0, ROAD_BOTTOM - ROAD_TOP - 66);
    road.lineStyle(6, C.yellow, 1);
    road.strokeRect(x0, ROAD_TOP + 66, x1 - x0, ROAD_BOTTOM - ROAD_TOP - 66);
    road.lineStyle(4, C.yellow, 0.8);
    for (let x = x0 + 20; x < x1 - 10; x += 40) road.lineBetween(x, ROAD_BOTTOM - 4, x + 26, ROAD_TOP + 70);

    // Bus-stop sign + destination theme badge on the near sidewalk, just ahead of the bus front.
    const sign = this.add.graphics().setDepth(20);
    const sx = x1 + 70;
    sign.fillStyle(0x4a4650, 1);
    sign.lineStyle(3, C.ink, 1);
    sign.fillRect(sx - 5, 470, 10, SIDEWALK_FEET_Y + 4 - 470);
    sign.strokeRect(sx - 5, 470, 10, SIDEWALK_FEET_Y + 4 - 470);
    drawStopSign(sign, sx, 530, 30);

    // A glass shelter with a bench inside, and one more bench beside it (behind the waiting people).
    const shelterW = Math.min(220, Math.max(150, (x1 - x0) * 0.55));
    const furniture = this.add.graphics().setDepth(19);
    drawShelter(furniture, x0 + 22, SIDEWALK_FEET_Y, shelterW, night);
    const seats: Seat[] = shelterSeats(x0 + 22, SIDEWALK_FEET_Y, shelterW);
    // a second bench beside the shelter only when there is room for a proper gap between them (and before the sign)
    const benchX = x0 + 22 + shelterW + 70;
    if (benchX + 96 <= x1 + 40) {
      drawBench(furniture, benchX, SIDEWALK_FEET_Y, 96);
      seats.push(...benchSeats(benchX, SIDEWALK_FEET_Y, 96));
    }
    // some people sit on the benches (about half of them, as long as there are free seats), the rest stand
    for (let i = seats.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [seats[i], seats[j]] = [seats[j]!, seats[i]!];
    }
    const sitters: Array<Seat | null> = Array.from({ length: data.waiting }, () => (seats.length > 0 && this.rng() < 0.55 ? seats.pop()! : null));
    const standing = sitters.filter((x) => x === null).length;
    const taken = sitters.filter((x): x is Seat => x !== null).map((x) => x.x);

    // Waiting passengers with an animated waving arm
    const people: StopPerson[] = [];
    const span = Math.max(80, x1 - x0 - 80);
    let nextStanding = 0;
    for (let i = 0; i < data.waiting; i++) {
      const seat = sitters[i] ?? null;
      let px: number;
      if (seat) px = seat.x;
      else {
        px = x0 + 40 + (span * (nextStanding++ + 0.5)) / Math.max(1, standing);
        // don't stand right in front of somebody who is sitting
        if (taken.some((tx) => Math.abs(tx - px) < 30)) px += px + 40 < x1 ? 40 : -40;
      }
      const dest = data.destinations[i] ?? data.place;
      const variant = Math.floor(this.rng() * PASSENGER_VARIANTS);
      const kidK = isKid(variant) ? 0.75 : 1;
      const sitY = seat ? seat.y + (SIT_HIP * kidK - 8) * PAX_SCALE : SIDEWALK_FEET_Y;
      const img = this.add
        .image(px, sitY, seat ? `paxSit${variant}` : `pax${variant}`)
        .setOrigin(0.5, 1)
        .setScale(PAX_SCALE)
        .setDepth(21);
      const arm = this.add.graphics({ x: px + 11, y: SIDEWALK_FEET_Y - 56 }).setDepth(22);
      arm.lineStyle(3, C.ink, 1);
      arm.fillStyle(0xf6d5b8, 1);
      arm.fillRoundedRect(-4, -22, 8, 24, 4);
      arm.strokeRoundedRect(-4, -22, 8, 24, 4);
      arm.setAngle(15);
      if (seat) arm.setVisible(false); // they wave once they are on their feet

      // idle sway (standing people only)
      if (!seat) this.tweens.add({ targets: img, angle: { from: -3, to: 3 }, yoyo: true, repeat: -1, duration: 600 + this.rng() * 400, ease: 'Sine.easeInOut' });
      people.push({ variant, sitting: seat !== null, img, arm, destination: dest });
    }

    // Bouncing arrow above the zone
    const arrow = this.add.container((x0 + x1) / 2, 250).setDepth(30);
    const ag = this.add.graphics();
    ag.fillStyle(C.yellow, 1);
    ag.lineStyle(5, C.ink, 1);
    const pts = [
      new Phaser.Math.Vector2(-18, -50),
      new Phaser.Math.Vector2(18, -50),
      new Phaser.Math.Vector2(18, -10),
      new Phaser.Math.Vector2(38, -10),
      new Phaser.Math.Vector2(0, 30),
      new Phaser.Math.Vector2(-38, -10),
      new Phaser.Math.Vector2(-18, -10),
    ];
    ag.fillPoints(pts, true);
    ag.strokePoints(pts, true, true);
    arrow.add(ag);
    if (data.waiting === 0) arrow.setVisible(false);
    this.tweens.add({ targets: arrow, y: 280, yoyo: true, repeat: -1, duration: 450, ease: 'Sine.easeInOut' });

    this.stops.push({ data, state: 'waiting', people, arrow, announced: false, last });
  }

  /** The finish is the landmark of this level (Baiterek, Astana Arena, ...), standing behind the road. */
  private createFinish(night: boolean): void {
    const x = this.level.finishX;
    const id = landmarkForLevel(this.level.level);
    const cx = x + 260;
    const farSidewalkBack = STREET_Y + 44;
    const g = this.add.graphics({ x: cx, y: farSidewalkBack }).setDepth(-3);
    drawLandmarkBig(g, id, night);
    // name board in front of it
    const board = this.add.container(cx, farSidewalkBack - 14).setDepth(-2);
    const name = label(this, 0, 0, t(`lm_${id}` as TextKey), { size: 24, color: C.ink, strokeThickness: 0 });
    const bw = name.width + 40;
    const bg = this.add.graphics();
    bg.fillStyle(C.cream, 1);
    bg.fillRoundedRect(-bw / 2, -22, bw, 44, 14);
    bg.lineStyle(4, C.ink, 1);
    bg.strokeRoundedRect(-bw / 2, -22, bw, 44, 14);
    board.add([bg, name]);
    // checkered finish line on the road
    const road = this.add.graphics().setDepth(-4);
    const cell = 16;
    for (let row = 0; row < Math.ceil((ROAD_BOTTOM - ROAD_TOP) / cell); row++)
      for (let col = 0; col < 2; col++) {
        road.fillStyle((row + col) % 2 ? C.ink : C.cream, 1);
        road.fillRect(x + col * cell, ROAD_TOP + row * cell, cell, Math.min(cell, ROAD_BOTTOM - ROAD_TOP - row * cell));
      }
    // flags
    const flag = this.add.graphics({ x: x + 10, y: 150 }).setDepth(-2);
    Icons.flag(flag, 90);
  }

  // ---------------------------------------------------------------- HUD + controls

  private hudPanel(x: number, w: number): G {
    const g = this.add.graphics().setScrollFactor(0).setDepth(90);
    g.fillStyle(C.cream, 0.95);
    g.fillRoundedRect(x, 22, w, 62, 20);
    g.lineStyle(5, C.ink, 1);
    g.strokeRoundedRect(x, 22, w, 62, 20);
    return g;
  }

  /**
   * The route progress bar with its markers. Before a street is chosen at the junction it shows the first
   * part of the route up to a fork sign; after the choice it is built again for the whole route to the flag.
   */
  private buildProgressBar(): void {
    for (const o of this.barObjs) o.destroy();
    this.barObjs = [];
    const keep = <T extends Phaser.GameObjects.GameObject>(o: T): T => {
      this.barObjs.push(o);
      return o;
    };
    const bx0 = 370;
    const bx1 = 860;
    const bar = keep(this.hudPanel(bx0 - 20, bx1 - bx0 + 70));
    bar.lineStyle(8, 0x9a8f80, 1);
    bar.lineBetween(bx0, 53, bx1, 53);
    const trunkOnly = !Number.isFinite(this.level.finishX);
    const endX = trunkOnly ? this.junctionBarEnd() : this.level.finishX;
    const toBar = (wx: number) => bx0 + ((wx - START_X) / (endX - START_X)) * (bx1 - bx0);
    this.toBar = toBar;
    for (const b of this.level.bridges) {
      const mx0 = toBar(b.x0);
      const mx1 = toBar(b.x1);
      // Blue water band + subtle arch mark on the progress bar
      bar.fillStyle(0x4eaee0, 0.9);
      bar.fillRoundedRect(mx0, 53, Math.max(10, mx1 - mx0), 8, 3);
      bar.lineStyle(4, C.ink, 0.85);
      bar.beginPath();
      const mid = (mx0 + mx1) / 2;
      bar.moveTo(mx0, 53);
      bar.lineTo(mid, 47);
      bar.lineTo(mx1, 53);
      bar.strokePath();
    }
    for (const item of this.level.items) {
      if (item.kind === 'light') {
        const mg = keep(this.add.graphics({ x: toBar(item.lineX), y: 53 }).setScrollFactor(0).setDepth(91));
        drawMiniLight(mg, 34, 'red');
      } else {
        drawStopSign(bar, toBar(item.zoneEnd), 53, 12);
        drawPlaceIcon(bar, item.place, toBar(item.zoneEnd), 31, 9);
      }
    }
    for (const cx of this.level.crosswalks) {
      drawCrosswalkSign(bar, toBar(cx), 53, 9);
    }
    for (const sx of this.level.stopSigns) {
      drawRoadStopSign(bar, toBar(sx), 53, 10);
    }
    for (const [xs, depot] of [...this.level.stations.map((x) => [x, false] as const), ...this.level.depots.map((x) => [x, true] as const)]) {
      const pg = keep(this.add.graphics({ x: toBar(xs), y: 53 }).setScrollFactor(0).setDepth(91));
      pg.fillStyle(depot ? C.orange : 0x3a86ff, 1);
      pg.lineStyle(3, C.ink, 1);
      pg.fillCircle(0, 0, 13);
      pg.strokeCircle(0, 0, 13);
      if (depot) Icons.wrench(pg, 17);
      else Icons.pump(pg, 17);
    }
    // the end of the bar: the flag, or (before the choice) the fork of the junction
    const fg = keep(this.add.graphics({ x: bx1 + 22, y: 53 }).setScrollFactor(0).setDepth(91));
    if (trunkOnly) {
      fg.fillStyle(C.purple, 1);
      fg.lineStyle(3, C.ink, 1);
      fg.fillCircle(0, 0, 17);
      fg.strokeCircle(0, 0, 17);
      Icons.fork(fg, 26);
    } else Icons.flag(fg, 40);
    this.progressBus = keep(this.add.graphics({ x: bx0, y: 53 }).setScrollFactor(0).setDepth(92));
    this.progressBus.fillStyle(this.bus.design.color, 1);
    this.progressBus.lineStyle(3, C.ink, 1);
    this.progressBus.fillRoundedRect(-16, -14, 32, 22, { tl: 4, tr: 9, bl: 3, br: 3 });
    this.progressBus.strokeRoundedRect(-16, -14, 32, 22, { tl: 4, tr: 9, bl: 3, br: 3 });
    this.progressBus.fillStyle(C.ink, 1);
    this.progressBus.fillCircle(-8, 10, 5);
    this.progressBus.fillCircle(9, 10, 5);
  }

  /** Before a street is chosen the bar ends a little past the junction. */
  private junctionBarEnd(): number {
    return (this.plan?.junctionX ?? 0) + 400;
  }

  // ---------------------------------------------------------------- the junction

  /**
   * A purple zone on the road, a sign with a fork, a bouncing arrow and a warning board far before it.
   * The bus stops here by itself and the crossroad screen opens.
   */
  private createJunction(x: number): void {
    const PURPLE = C.purple;
    const road = this.add.graphics().setDepth(-4);
    road.fillStyle(PURPLE, 0.2);
    road.fillRect(x - 420, ROAD_TOP + 66, 360, ROAD_BOTTOM - ROAD_TOP - 66);
    road.lineStyle(6, PURPLE, 1);
    road.strokeRect(x - 420, ROAD_TOP + 66, 360, ROAD_BOTTOM - ROAD_TOP - 66);
    // the stop line and a fork painted on the road
    road.lineStyle(10, 0xf4f1de, 1);
    road.lineBetween(x - 60, ROAD_TOP + 66, x - 60, ROAD_BOTTOM);
    // a big sign on the sidewalk with the two streets: a left arrow and a right arrow with their pictures
    const sx = x + 40;
    const sign = this.add.graphics().setDepth(20);
    sign.fillStyle(0x4a4650, 1);
    sign.lineStyle(4, C.ink, 1);
    sign.fillRect(sx - 6, 392, 12, SIDEWALK_FEET_Y + 4 - 392);
    sign.strokeRect(sx - 6, 392, 12, SIDEWALK_FEET_Y + 4 - 392);
    sign.fillStyle(PURPLE, 1);
    sign.fillRoundedRect(sx - 110, 290, 220, 110, 16);
    sign.strokeRoundedRect(sx - 110, 290, 220, 110, 16);
    if (this.plan) {
      this.plan.branches.forEach((br, i) => {
        const bx = sx - 52 + i * 104;
        sign.fillStyle(0xffffff, 0.95);
        sign.fillCircle(bx, 322, 30);
        drawPlaceIcon(sign, br.places[0], bx, 322, 20);
        sign.fillStyle(C.cream, 1);
        const dir = i === 0 ? -1 : 1;
        sign.fillTriangle(bx + dir * 28, 370, bx - dir * 6, 358, bx - dir * 6, 382);
      });
    }
    // a warning board far before the junction
    const wx = x - 1500;
    const board = this.add.graphics().setDepth(20);
    board.fillStyle(0x4a4650, 1);
    board.fillRect(wx - 4, 590, 8, SIDEWALK_FEET_Y + 4 - 590);
    board.fillStyle(PURPLE, 1);
    board.lineStyle(4, C.ink, 1);
    board.fillRoundedRect(wx - 34, 520, 68, 68, 12);
    board.strokeRoundedRect(wx - 34, 520, 68, 68, 12);
    const bi = this.add.graphics({ x: wx, y: 554 }).setDepth(21);
    Icons.fork(bi, 50);
    // bouncing purple arrow above the zone
    const arrow = this.add.container(x - 240, 250).setDepth(30);
    const ag = this.add.graphics();
    ag.fillStyle(PURPLE, 1);
    ag.lineStyle(5, C.ink, 1);
    const pts = [new Phaser.Math.Vector2(-18, -50), new Phaser.Math.Vector2(18, -50), new Phaser.Math.Vector2(18, -10), new Phaser.Math.Vector2(38, -10), new Phaser.Math.Vector2(0, 30), new Phaser.Math.Vector2(-38, -10), new Phaser.Math.Vector2(-18, -10)];
    ag.fillPoints(pts, true);
    ag.strokePoints(pts, true, true);
    arrow.add(ag);
    this.tweens.add({ targets: arrow, y: 280, yoyo: true, repeat: -1, duration: 450, ease: 'Sine.easeInOut' });
    this.junction = { x, state: 'waiting', arrow, announced: false };
  }

  /** Must we brake for the junction? The bus has to stop at its line before it can turn. */
  private junctionBrakes(front: number): boolean {
    const j = this.junction;
    if (!j || j.state !== 'waiting' || this.reverseMode || this.phase !== 'driving') return false;
    const dist = j.x - 70 - front;
    return this.v > 0 && (dist <= 0 || brakingDistance(this.v) + 30 >= dist) && front > j.x - 900;
  }

  private updateJunction(front: number): void {
    const j = this.junction;
    if (!j || j.state !== 'waiting') return;
    if (!j.announced && j.x - front < 1300 && front < j.x) {
      j.announced = true;
      audio.dingDong();
      voice.speak('stop');
      this.showBanner(t('junctionAhead'), C.purple, 2200, (g) => Icons.fork(g, 40, C.cream));
    }
    if (this.phase === 'driving' && this.v < 3 && this.vr < 3 && front > j.x - 380) this.openCrossroad(j);
  }

  /** The route sleeps and the crossroad screen opens; the child turns left or right. */
  private openCrossroad(j: JunctionRt): void {
    if (!this.plan) return;
    j.state = 'choosing';
    this.phase = 'serving';
    this.v = 0;
    audio.setEngine(0);
    this.tweens.add({ targets: j.arrow, alpha: 0, duration: 300 });
    const data: CrossroadData = {
      design: this.bus.design,
      aboard: [...this.aboardDestinations],
      streets: [
        { zone: this.plan.branches[0].zone, places: this.plan.branches[0].places },
        { zone: this.plan.branches[1].zone, places: this.plan.branches[1].places },
      ],
      onDone: (choice) => this.closeCrossroad(j, choice),
    };
    this.scene.launch('Crossroad', data);
    this.scene.sleep();
  }

  private closeCrossroad(j: JunctionRt, choice: 0 | 1): void {
    this.scene.wake();
    if (this.plan) this.applyBranch(this.plan.branches[choice]);
    j.state = 'done';
    this.phase = 'driving';
  }

  /** The chosen street becomes the rest of the route: its things appear along the road, the scenery changes. */
  private applyBranch(br: Branch): void {
    const lvl = this.level;
    lvl.items = [...lvl.items, ...br.items];
    lvl.stations = [...lvl.stations, ...br.stations];
    lvl.depots = [...lvl.depots, ...br.depots];
    lvl.bumps = [...lvl.bumps, ...br.bumps];
    lvl.crosswalks = [...lvl.crosswalks, ...br.crosswalks];
    lvl.stopSigns = [...lvl.stopSigns, ...br.stopSigns];
    lvl.parked = [...lvl.parked, ...br.parked];
    lvl.children = [...lvl.children, ...br.children];
    lvl.bridges = [...lvl.bridges, ...br.bridges];
    lvl.finishX = br.finishX;
    lvl.length = br.length;
    this.cameras.main.setBounds(0, 0, lvl.length, GAME_H);

    this.envNow = { ...this.envNow, zone: br.zone };
    this.backdrop.setEnv(this.envNow);
    this.addRouteObjects(br, this.envNow, true);
    this.traffic.extend({ bumps: br.bumps, bridges: br.bridges });
    this.lane.extend({ bumps: br.bumps, bridges: br.bridges, stops: br.items.filter((i) => i.kind === 'stop').map((i) => i.zoneEnd), parked: br.parked });
    this.createFinish(this.envNow.time === 'night');
    this.buildProgressBar();
    this.showBanner(t(`zone_${br.zone}` as TextKey), br.zone === 'park' ? 0x2e8b57 : 0x2b6cb0, 2000, (g) => drawPlaceIcon(g, br.places[0], 0, 0, 26));
  }

  /** Winter: snowmen (lone, or a family building one) stand along the pavement, away from stops, stations, depots and bridges. */
  private addSnowmen(part: RoutePart, night: boolean, busLen: number): void {
    const avoid: Array<[number, number]> = [];
    for (const item of part.items) {
      if (item.kind === 'stop') avoid.push([item.zoneEnd - busLen - 60, item.zoneEnd + 200]);
      else avoid.push([item.lineX - 80, item.lineX + 80]);
    }
    for (const x of part.stations) avoid.push([x - 320, x + 160]);
    for (const x of part.depots) avoid.push([x - 400, x + 120]);
    for (const b of part.bridges) avoid.push([b.x0 - 300, b.x1 + 300]);
    for (const x of part.crosswalks) avoid.push([x - 200, x + 200]);
    for (const x of part.stopSigns) avoid.push([x - 200, x + 200]);
    if (this.plan) avoid.push([this.plan.junctionX - 1700, this.plan.junctionX + 900]);
    const xs = [...part.items.map((i) => (i.kind === 'stop' ? i.zoneEnd : i.lineX)), ...part.stations, ...part.depots];
    if (xs.length === 0) return;
    const from = Math.min(...xs) - 1600;
    const to = Number.isFinite(this.level.finishX) ? Math.min(this.level.finishX, Math.max(...xs) + 1600) : Math.max(...xs) + 1600;
    const spots = planSnowmen(Math.max(1500, from), to, this.level.level * 131 + Math.round(from), avoid);
    for (const spot of spots) {
      this.snowmen.push(createSnowmanSpot(this, spot, night));
      const room = SNOWMAN_ROOM[spot.kind];
      this.sidewalkBlocks.push({ x0: spot.x - room, x1: spot.x + room });
    }
  }

  /** Makes everything of one stretch of road: lights, stops, bumps, crossings, signs, stations, depots, bridges. */
  private addRouteObjects(part: RoutePart, env: Env, markLast: boolean): void {
    const night = env.time === 'night';
    const total = part.items.filter((i) => i.kind === 'stop').length;
    let idx = 0;
    for (const item of part.items) {
      if (item.kind === 'light') this.createLight(item, night);
      else this.createStop(item, markLast && ++idx === total, night);
    }
    part.bumps.forEach((bx) => this.createBump(bx));
    this.addManholes(part, env.time === 'night');
    part.crosswalks.forEach((cx) => this.createCrosswalk(cx));
    part.stopSigns.forEach((sx) => this.createStopSign(sx));
    part.children.forEach((cx) => this.createChildrenSign(cx));
    part.stations.forEach((sx) => this.createStation(sx, 'fuel'));
    part.depots.forEach((sx) => this.createStation(sx, 'depot'));
    for (const b of part.bridges) this.bridgeViews.push(new BridgeView(this, b, env));
    const len = this.bus.lengthWorld();
    for (const item of part.items) if (item.kind === 'stop') this.sidewalkBlocks.push({ x0: item.zoneEnd - len - 20, x1: item.zoneEnd + 100 });
    for (const x of part.stations) this.sidewalkBlocks.push({ x0: x - 270, x1: x - 60 });
    for (const x of part.depots) this.sidewalkBlocks.push({ x0: x - 350, x1: x });
    if (env.season === 'winter') this.addSnowmen(part, env.time === 'night', len);
  }

  private createHud(): void {
    const sp = this.hudPanel(20, 170);
    drawStar(sp, 56, 53, 22, C.yellow, C.ink, 3);
    this.scoreText = label(this, 128, 54, '0', { size: 36, color: C.ink, strokeThickness: 0 }).setScrollFactor(0).setDepth(91);

    const pp = this.hudPanel(204, 140);
    pp.fillStyle(C.blue, 1);
    pp.fillCircle(240, 53, 22);
    const pi = this.add.graphics({ x: 240, y: 55 }).setScrollFactor(0).setDepth(91);
    Icons.person(pi, 34);
    this.paxText = label(this, 300, 54, '0', { size: 36, color: C.ink, strokeThickness: 0 }).setScrollFactor(0).setDepth(91);

    this.buildProgressBar();

    const pause = new Button(this, GAME_W - 308, 52, { r: 34, color: C.orange, icon: (g, s) => Icons.pause(g, s), onClick: () => this.setPaused(true) });
    pause.setScrollFactor(0, 0, true).setDepth(90);
    addAudioToggles(this, GAME_W - 56, 52);

    this.destHud = this.add.container(584, 90).setScrollFactor(0).setDepth(90);
    this.refreshDestinationHud();
  }

  /** Shows compact icons of where passengers currently aboard want to get off. */
  private refreshDestinationHud(): void {
    if (!this.destHud) return;
    this.destHud.removeAll(true);
    if (this.aboardDestinations.length === 0) return;

    const counts = new Map<StopPlace, number>();
    for (const d of this.aboardDestinations) counts.set(d, (counts.get(d) ?? 0) + 1);
    const entries = [...counts.entries()];
    const w = 14 + entries.length * 58;
    const panel = this.add.graphics();
    panel.fillStyle(C.cream, 0.95);
    panel.fillRoundedRect(0, 0, w, 34, 14);
    panel.lineStyle(4, C.ink, 1);
    panel.strokeRoundedRect(0, 0, w, 34, 14);
    this.destHud.add(panel);

    entries.forEach(([place, count], idx) => {
      const ix = 22 + idx * 58;
      const g = this.add.graphics();
      drawPlaceIcon(g, place, ix, 17, 12);
      const txt = label(this, ix + 22, 18, String(count), { size: 17, color: C.ink, strokeThickness: 0 });
      this.destHud.add([g, txt]);
    });
  }

  /** The box of the bus in the world (the pictures are Graphics, which have no bounds). */
  private busRect(): Phaser.Geom.Rectangle {
    const L = this.bus.layout;
    const s = this.bus.scaleX;
    return new Phaser.Geom.Rectangle(this.bus.x + L.backX * s, this.bus.y + L.top * s, (L.frontX - L.backX) * s, (L.bottom - L.top) * s);
  }

  /** Winter: a tap on a free spot of the screen throws a snowball from the bus roof to it (taps on buttons do not). */
  private setupSnowballs(night: boolean): void {
    // a person who gets hit too often (3 to 5 times) throws snowballs back at the player: they stick to the screen and melt
    const annoyance = new Annoyance(Math.random);
    this.screenSnow = new ScreenSnow(this, night);
    const throwBack = (img: Phaser.GameObjects.Image): void => {
      const cam = this.cameras.main;
      this.walkers.startle(img, 3.2);
      floatText(this, img.x, img.y - img.displayHeight - 10, '!', C.red, 44);
      this.time.delayedCall(450, () => {
        if (!img.active) return;
        const x = Phaser.Math.Clamp(img.x - cam.scrollX, 40, GAME_W - 40);
        this.screenSnow?.volley(x, img.y - img.displayHeight * 0.6, () => img.active);
      });
    };
    const rectOf = (img: Phaser.GameObjects.Image): Phaser.Geom.Rectangle => new Phaser.Geom.Rectangle(img.x - img.displayWidth / 2, img.y - img.displayHeight, img.displayWidth, img.displayHeight);
    const followOf = (o: Phaser.GameObjects.Image | Phaser.GameObjects.Container) => () => (o.active ? { x: o.x, y: o.y, depth: o.depth } : null);
    this.snowballs = new Snowballs(
      this,
      night,
      () => {
        const b = this.busRect();
        return { x: b.centerX, y: b.top + 20 };
      },
      () => {
        const cam = this.cameras.main;
        const onScreen = (r: Phaser.Geom.Rectangle): boolean => r.right > cam.scrollX - 100 && r.x < cam.scrollX + GAME_W + 100;
        const list: SnowTarget[] = [];
        for (const sm of this.snowmen) list.push({ kind: 'snowman', rect: sm.rect, hit: sm.hit });
        for (const img of this.walkers.images()) {
          const rect = rectOf(img);
          if (onScreen(rect)) list.push({ kind: 'person', rect, hit: () => {
              this.walkers.startle(img);
              if (annoyance.hit(this.time.now / 1000)) throwBack(img);
            },
            follow: followOf(img),
          });
        }
        for (const { view, len } of [...this.traffic.bodies(), ...this.lane.bodies()]) {
          // (the pictures are made of Graphics, which have no bounds: the box is worked out from the length)
          const h = len * 0.4;
          const rect = new Phaser.Geom.Rectangle(view.x - len / 2, view.y - h, len, h);
          if (onScreen(rect)) list.push({ kind: 'vehicle', rect, hit: () => undefined, follow: followOf(view) });
        }
        list.push({ kind: 'bus', rect: this.busRect(), hit: () => undefined, follow: followOf(this.bus) });
        return list;
      },
    );
    this.input.on('pointerdown', (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      if (over.length === 0 && !this.time.paused) {
        // no snowballs at a mosque: the tap does nothing but a small cross
        if (this.onMosque(p.x, p.y, p.worldX, p.worldY)) floatText(this, p.worldX, p.worldY, 'X', C.red, 40);
        else this.snowballs?.throwAt(p.worldX, p.worldY);
      }
    });
    this.events.once('shutdown', () => {
      this.input.off('pointerdown');
      this.snowballs?.destroy();
      this.snowballs = null;
      this.screenSnow?.destroy();
      this.screenSnow = null;
    });
  }

  /** Is this spot (on the screen / in the world) on a mosque: one of the buildings behind the street, or the mosque at the finish? */
  private onMosque(sx: number, sy: number, wx: number, wy: number): boolean {
    const pad = 10;
    if (this.backdrop.mosques().some((r) => Phaser.Geom.Rectangle.Inflate(Phaser.Geom.Rectangle.Clone(r), pad, pad).contains(sx, sy))) return true;
    if (landmarkForLevel(this.level.level) !== 'mosque' || !Number.isFinite(this.level.finishX)) return false;
    const cx = this.level.finishX + 260; // the landmark: see createFinish
    return wx > cx - 250 - pad && wx < cx + 250 + pad && wy > STREET_Y + 44 - 300 - pad && wy < STREET_Y + 44 + pad;
  }

  private createControls(): void {
    this.brake = new HoldButton(this, 100, GAME_H - 84, 44, C.red, (g, s) => Icons.brake(g, s)); // the same size as the nitro button
    this.gas = new HoldButton(this, GAME_W - 120, GAME_H - 110, 76, C.green, (g, s) => Icons.gas(g, s));
    for (const b of [this.brake, this.gas]) b.setScrollFactor(0, 0, true).setDepth(95);

    // Horn: reacts the moment it is touched
    const horn = new Button(this, GAME_W - 292, GAME_H - 84, {
      r: 50,
      color: C.yellow,
      icon: (g, s) => Icons.horn(g, s, C.ink),
      silent: true,
      onDown: () => this.honk(),
      onClick: () => undefined,
    });
    horn.setScrollFactor(0, 0, true).setDepth(95);

    // Lane change: tap to switch between the main lane and the passing lane
    this.laneBtn = new Button(this, 212, GAME_H - 84, {
      r: 44,
      color: C.blue,
      icon: (g, s) => Icons.laneChange(g, s, true),
      onDown: () => this.requestLane(this.busLane.lane === 0 ? 1 : 0),
      onClick: () => undefined,
    });
    this.laneBtn.setScrollFactor(0, 0, true).setDepth(95);

    // Reverse gear: the pedal drives backwards while it is on (only possible when stopped)
    this.reverseBtn = new Button(this, 324, GAME_H - 84, { r: 44, color: 0xb9b0a0, text: 'R', textSize: 40, onClick: () => this.toggleReverse() });
    this.reverseBtn.setScrollFactor(0, 0, true).setDepth(95);

    // Nitro: hold it for a burst of speed
    this.nitroBtn = new HoldButton(this, GAME_W - 292 - 112, GAME_H - 84, 44, C.orange, (g, s) => Icons.flame(g, s));
    this.nitroBtn.setScrollFactor(0, 0, true).setDepth(95);

    const kb = this.input.keyboard;
    if (kb) {
      const K = Phaser.Input.Keyboard.KeyCodes;
      this.keys = kb.addKeys({
        right: K.RIGHT, left: K.LEFT, d: K.D, a: K.A, shift: K.SHIFT, n: K.N,
      }) as DriveScene['keys'];
      kb.on('keydown-ESC', () => this.setPaused(!this.paused));
      kb.on('keydown-P', () => this.setPaused(!this.paused));
      kb.on('keydown-H', () => this.honk());
      kb.on('keydown-R', () => this.toggleReverse());
      kb.on('keydown-SPACE', () => this.honk());
      kb.on('keydown-UP', () => this.requestLane(1));
      kb.on('keydown-W', () => this.requestLane(1));
      kb.on('keydown-DOWN', () => this.requestLane(0));
      kb.on('keydown-S', () => this.requestLane(0));
      kb.addCapture('SPACE'); // never scroll the page
      kb.addCapture('UP');
      kb.addCapture('DOWN');
    }
    // coming back from the depot: forget keys and pedals that were released while the route was asleep
    this.events.on('wake', () => {
      this.input.keyboard?.resetKeys();
      this.gas.reset();
      this.brake.reset();
      this.nitroBtn.reset();
      this.cameras.main.fadeIn(250, 45, 42, 50);
    });
  }

  private requestLane(to: LaneIndex): void {
    if (this.paused || this.phase !== 'driving' || this.stun > 0) return;
    if (startLaneChange(this.busLane, to)) {
      this.lastBlinkerPhase = -1;
      this.refreshLaneBtn();
    }
  }

  private refreshLaneBtn(): void {
    this.laneBtn.setIcon((g, s) => Icons.laneChange(g, s, this.busLane.lane === 0));
  }

  /** Reverse gear on / off. It can only be changed when the bus has stopped. */
  private toggleReverse(): void {
    if (this.paused || this.phase !== 'driving') return;
    if (this.v > 4 || this.vr > 4) {
      this.showBanner(t('stopFirst'), C.orange, 1100);
      return;
    }
    this.reverseMode = !this.reverseMode;
    this.reverseBtn.setColor(this.reverseMode ? C.yellow : 0xb9b0a0);
    this.bus.setReverse(this.reverseMode);
    audio.select();
    if (this.reverseMode) this.showBanner(t('reverse'), C.yellow, 1000);
  }

  private honk(): void {
    if (this.paused || this.phase === 'ended') return;
    const now = this.time.now;
    if (now - this.lastHorn < 500) return;
    this.lastHorn = now;
    audio.horn(this.busBody);
    this.walkers.honk(this.cameras.main.scrollX);
    const lift = bridgeLiftAt(this.level.bridges, this.bus.x);
    floatText(this, this.bus.frontWorldX() - 40, 400 - lift, t('beep'), C.yellow, 44);
    const s = this.bus.scaleX;
    this.tweens.add({ targets: this.bus, scaleY: s * 0.93, yoyo: true, duration: 90, onComplete: () => this.bus.setScale(s) });
  }

  private showStartHint(): void {
    const c = this.add.container(GAME_W - 120, GAME_H - 260).setScrollFactor(0).setDepth(96);
    const g = this.add.graphics();
    g.fillStyle(C.yellow, 1);
    g.lineStyle(5, C.ink, 1);
    const pts = [
      new Phaser.Math.Vector2(-16, -46),
      new Phaser.Math.Vector2(16, -46),
      new Phaser.Math.Vector2(16, -6),
      new Phaser.Math.Vector2(34, -6),
      new Phaser.Math.Vector2(0, 30),
      new Phaser.Math.Vector2(-34, -6),
      new Phaser.Math.Vector2(-16, -6),
    ];
    g.fillPoints(pts, true);
    g.strokePoints(pts, true, true);
    c.add(g);
    this.tweens.add({ targets: c, y: GAME_H - 240, yoyo: true, repeat: -1, duration: 400 });
    this.startHint = c;
    this.showBanner(t('holdGas'), C.green, 4000);
  }

  private showBanner(text: string, color: number, ms = 1600, icon?: (g: G) => void): void {
    this.banner?.destroy();
    // Centred over the bus (left part of the screen) so it never hides the traffic light ahead.
    const txt = label(this, 0, 0, text, { size: 36, color: C.cream });
    const w0 = txt.width + (icon ? 110 : 60);
    const cx = Phaser.Math.Clamp(this.camLead + 40, w0 / 2 + 16, GAME_W - w0 / 2 - 16);
    const c = this.add.container(cx, 160).setScrollFactor(0).setDepth(97);
    txt.x = icon ? 30 : 0;
    const w = txt.width + (icon ? 110 : 60);
    const g = this.add.graphics();
    g.fillStyle(color, 1);
    g.fillRoundedRect(-w / 2, -40, w, 80, 26);
    g.lineStyle(5, C.ink, 1);
    g.strokeRoundedRect(-w / 2, -40, w, 80, 26);
    c.add([g, txt]);
    if (icon) {
      const ig = this.add.graphics({ x: -w / 2 + 45, y: 0 });
      icon(ig);
      c.add(ig);
    }
    c.setScale(0);
    this.tweens.add({ targets: c, scale: 1, duration: 300, ease: 'Back.easeOut' });
    this.tweens.add({ targets: c, alpha: 0, delay: ms, duration: 300, onComplete: () => c.destroy() });
    this.banner = c;
  }

  private setPaused(on: boolean): void {
    if (this.phase === 'ended' || on === this.paused) return;
    this.paused = on;
    if (on) {
      if (this.boosting) this.setBoosting(false);
      this.tweens.pauseAll();
      this.time.paused = true;
      audio.setEngine(0);
      audio.setMusicPaused(true);
      voice.stop();
      const layer = this.add.container(0, 0).setScrollFactor(0).setDepth(200);
      const dim = this.add.rectangle(0, 0, GAME_W, GAME_H, C.ink, 0.6).setOrigin(0).setInteractive();
      const panel = this.add.graphics();
      panel.fillStyle(C.cream, 1);
      panel.fillRoundedRect(GAME_W / 2 - 370, 180, 740, 340, 30);
      panel.lineStyle(6, C.ink, 1);
      panel.strokeRoundedRect(GAME_W / 2 - 370, 180, 740, 340, 30);
      const title = label(this, GAME_W / 2, 250, t('paused'), { size: 54, color: C.yellow });
      const cx = GAME_W / 2;
      const resume = new Button(this, cx, 395, { r: 68, color: C.green, icon: (g, s) => Icons.play(g, s), onClick: () => this.setPaused(false) });
      const retry = new Button(this, cx - 160, 405, { r: 46, color: C.orange, icon: (g, s) => Icons.retry(g, s), onClick: () => this.scene.restart({ level: this.level.level }) });
      const home = new Button(this, cx - 290, 405, { r: 46, color: C.red, icon: (g, s) => Icons.home(g, s), onClick: () => this.scene.start('Menu') });
      const edit = new Button(this, cx + 160, 405, { r: 46, color: C.purple, icon: (g, s) => Icons.bus(g, s), onClick: () => this.scene.start('Garage') });
      const helper: Button = new Button(this, cx + 290, 405, {
        r: 46,
        color: this.assist ? C.green : 0xb9b0a0,
        icon: (g, s) => Icons.wheel(g, s),
        onClick: () => {
          this.assist = !this.assist;
          updateSettings({ assist: this.assist });
          helper.setColor(this.assist ? C.green : 0xb9b0a0);
        },
      });
      const helperLabel = label(this, cx + 290, 484, t('assist'), { size: 20, color: C.ink, strokeThickness: 0, wrap: 120 });
      const editLabel = label(this, cx + 160, 484, t('garage'), { size: 20, color: C.ink, strokeThickness: 0, wrap: 120 });
      layer.add([dim, panel, title, resume, retry, home, edit, helper, helperLabel, editLabel]);
      // Children need scrollFactor 0 too, otherwise their hit areas shift with the camera.
      layer.setScrollFactor(0, 0, true);
      this.pauseLayer = layer;
    } else {
      this.tweens.resumeAll();
      this.time.paused = false;
      audio.setMusicPaused(false);
      this.pauseLayer?.destroy();
      this.pauseLayer = null;
      this.gas.reset();
      this.brake.reset();
    }
  }

  // ---------------------------------------------------------------- scoring helpers

  private award(delta: number, worldX: number): void {
    const applied = this.score.add(delta);
    const shown = delta < 0 ? delta : applied;
    floatText(this, worldX, 330, `${shown > 0 ? '+' : ''}${shown}`, delta >= 0 ? C.yellow : C.red);
    this.refreshHud();
  }

  private refreshHud(): void {
    if (this.scoreText.text !== String(this.score.score)) {
      this.scoreText.setText(String(this.score.score));
      this.tweens.add({ targets: this.scoreText, scale: { from: 1.4, to: 1 }, duration: 250 });
    }
    this.paxText.setText(String(this.aboard));
  }

  private mistake(text: string, delta: number, worldX: number): void {
    this.award(delta, worldX);
    audio.oops();
    this.cameras.main.shake(250, 0.006);
    this.showBanner(text, C.red, 1800);
    if (this.score.takeWarning()) this.startSiren();
  }

  /** Three mistakes in a row: the police siren wails and the screen flashes red and blue for 3 seconds. */
  private startSiren(): void {
    audio.siren(3);
    this.showBanner(t('siren'), C.blue, 3000, (g) => {
      g.fillStyle(C.red, 1);
      g.fillCircle(-12, 0, 13);
      g.fillStyle(0x3a86ff, 1);
      g.fillCircle(12, 0, 13);
      g.lineStyle(3, C.ink, 1);
      g.strokeCircle(-12, 0, 13);
      g.strokeCircle(12, 0, 13);
    });
    const flash = this.add.graphics().setScrollFactor(0).setDepth(150);
    let n = 0;
    this.time.addEvent({
      delay: 220,
      repeat: 13,
      callback: () => {
        const red = n++ % 2 === 0;
        flash.clear();
        flash.fillStyle(red ? 0xe63946 : 0x3a86ff, 0.26);
        flash.fillRect(0, 0, GAME_W / 2, GAME_H);
        flash.fillStyle(red ? 0x3a86ff : 0xe63946, 0.26);
        flash.fillRect(GAME_W / 2, 0, GAME_W / 2, GAME_H);
      },
    });
    this.time.delayedCall(3100, () => flash.destroy());
  }

  /** Every wheel of the bus that rolls over a sewer cover clanks, louder the faster we go. */
  private checkManholes(prevX: number): void {
    if (this.v < 20) return;
    const power = Math.min(1, this.v / this.level.maxSpeed);
    for (const wx of this.bus.layout.wheelXs) {
      const off = wx * this.bus.scaleX;
      for (const m of this.manholes) {
        if (!(prevX + off < m.x && this.bus.x + off >= m.x)) continue;
        audio.manhole(power);
        // the loose cover jumps up and rattles back into its seat
        this.tweens.killTweensOf(m.g);
        m.g.y = 0;
        this.tweens.add({ targets: m.g, y: -(5 + 7 * power), duration: 70, yoyo: true, repeat: 2, ease: 'Quad.easeOut', onComplete: () => (m.g.y = 0) });
      }
    }
  }

  /** The front wheels of the bus reach a speed bump: shake, slow down, and judge the speed. */
  private checkBumps(prevX: number): void {
    const axle = this.bus.layout.wheelXs[this.bus.layout.wheelXs.length - 1]! * this.bus.scaleX;
    for (const bx of this.level.bumps) {
      if (this.bumpsDone.has(bx) || !(prevX + axle < bx && this.bus.x + axle >= bx)) continue;
      this.bumpsDone.add(bx);
      const r = bumpResult(this.v);
      this.bus.jolt(r.power);
      audio.bump(r.power);
      this.damageBus(bumpDamage(r));
      if (r.kind === 'hard') {
        this.cameras.main.shake(280, 0.006 + 0.008 * r.power);
        this.mistakeBump(bx);
      } else if (r.kind === 'gentle') {
        this.award(r.points, this.bus.x);
        audio.reward();
        this.showBanner(t('careful'), C.green, 1300, (g) => drawStar(g, 0, 0, 26, C.yellow, C.ink, 3));
      }
      this.v *= r.speedFactor;
    }
  }

  private mistakeBump(bx: number): void {
    this.mistake(t('tooFast'), POINTS.speedBump, bx);
  }

  // ---------------------------------------------------------------- nitro

  private createNitroGauge(): void {
    const c = this.add.container(584, 90).setScrollFactor(0).setDepth(90);
    const panel = this.add.graphics();
    panel.fillStyle(C.cream, 0.95);
    panel.fillRoundedRect(0, 0, 214, 34, 14);
    panel.lineStyle(4, C.ink, 1);
    panel.strokeRoundedRect(0, 0, 214, 34, 14);
    const icon = this.add.graphics({ x: 26, y: 17 });
    Icons.flame(icon, 30, C.ink);
    this.nitroBar = this.add.graphics();
    c.add([panel, icon, this.nitroBar]);
    this.nitroC = c;
    this.refreshNitroBar();
  }

  private refreshNitroBar(): void {
    const shown = Math.round(this.nitro / 2) + (this.nitroLocked ? 1000 : 0); // redraw only when the bar visibly changes
    if (shown === this.nitroShown) return;
    this.nitroShown = shown;
    const w = 142;
    const k = this.nitro / NITRO.max;
    const g = this.nitroBar;
    g.clear();
    g.fillStyle(0x9a9fa8, 1);
    g.fillRoundedRect(54, 8, w, 18, 8);
    g.fillStyle(this.nitroLocked ? 0xb9b0a0 : C.orange, 1);
    if (k > 0) g.fillRoundedRect(54, 8, Math.max(14, w * k), 18, 8);
    g.lineStyle(3, C.ink, 1);
    g.strokeRoundedRect(54, 8, w, 18, 8);
  }

  /** The boost starts or stops: a whoosh, fire behind the bus, speed lines. */
  private setBoosting(on: boolean): void {
    this.boosting = on;
    if (on) {
      audio.nitroOn();
      this.cameras.main.shake(180, 0.004);
      if (!this.flame) {
        this.flame = this.add.particles(0, 0, 'dot', {
          lifespan: 360,
          speedX: { min: -420, max: -260 },
          speedY: { min: -40, max: 20 },
          scale: { start: 1.7, end: 0.2 },
          alpha: { start: 1, end: 0 },
          tint: [0xfff3b0, 0xffd23f, 0xff9f1c, 0xe63946],
          // normal blending: on white winter steam an additive flame would turn white and vanish
          frequency: 14,
          quantity: 2,
          emitting: false,
        });
        this.flame.setDepth(12);
        this.streaks = this.add.particles(GAME_W + 20, 0, 'raindrop', {
          y: { min: 130, max: 560 },
          speedX: { min: -1900, max: -1500 },
          lifespan: 600,
          rotate: 90,
          alpha: { start: 0.55, end: 0 },
          scale: { min: 1, max: 2 },
          frequency: 22,
          emitting: false,
        });
        this.streaks.setScrollFactor(0).setDepth(85);
      }
      this.flame.start();
      this.streaks?.start();
    } else {
      audio.nitroOff();
      this.flame?.stop();
      this.streaks?.stop();
    }
  }

  /** Where the exhaust pipe ends, in the world. */
  private exhaustWorld(): { x: number; y: number } {
    const L = this.bus.layout;
    const s = this.bus.scaleX;
    const lift = bridgeLiftAt(this.level.bridges, this.bus.x);
    return { x: this.bus.x + L.exhaust.x * s, y: this.busLane.y - lift + L.exhaust.y * s };
  }

  private nitroEffects(): void {
    if (this.boosting && this.flame) {
      // the nitro fire comes out of the exhaust pipe, low at the back
      const p = this.exhaustWorld();
      this.flame.setPosition(p.x - 4, p.y);
    }
  }

  private createExhaust(env: Env): void {
    const look = exhaustLook(env, 0);
    this.exhaustEvery = look.every;
    this.exhaust = this.add.particles(0, 0, 'dot', {
      lifespan: { min: look.lifespan * 0.7, max: look.lifespan },
      speedX: { min: -70, max: -25 },
      speedY: { min: -30, max: -8 },
      accelerationY: -14, // warm puffs rise
      scale: { start: look.scaleStart, end: look.scaleEnd },
      alpha: { start: look.alpha, end: 0 },
      tint: look.tint,
      frequency: look.every,
      quantity: 1,
    });
    this.exhaust.setDepth(9);
  }

  /** Follows the exhaust pipe and puffs more while the gas is pushed (and when it is cold). */
  private exhaustEffects(gas: boolean): void {
    const e = this.exhaust;
    if (!e) return;
    const p = this.exhaustWorld();
    e.setPosition(p.x, p.y);
    e.setDepth(this.bus.depth - 0.01);
    const load = gas && this.phase === 'driving' ? Math.min(1, 0.4 + Math.max(this.v, this.vr) / 300) : 0;
    const every = exhaustLook(this.envNow, load).every;
    if (every !== this.exhaustEvery) {
      this.exhaustEvery = every;
      e.frequency = every;
    }
  }

  /** Nitro as a reward for good driving (a properly served bus stop). */
  private addNitro(amount: number): void {
    this.nitro = Math.min(NITRO.max, this.nitro + amount);
    if (this.nitroLocked && this.nitro >= NITRO.minToStart) this.nitroLocked = false;
    this.nitroShown = -1;
    this.refreshNitroBar();
    this.tweens.add({ targets: this.nitroC, scale: { from: 1.25, to: 1 }, duration: 300, ease: 'Back.easeOut' });
  }

  // ---------------------------------------------------------------- petrol and the gas station

  /**
   * A coloured zone on the road and a sign on the sidewalk: stop here like at a bus stop.
   * Gas station (blue): two pumps. Repair depot (orange): a workshop building.
   */
  private createStation(zoneEnd: number, kind: 'fuel' | 'depot'): void {
    const busLen = this.bus.lengthWorld();
    const x1 = zoneEnd;
    const x0 = x1 - busLen + 10;
    const BLUE = kind === 'depot' ? C.orange : 0x3a86ff;
    const sign = (g: Phaser.GameObjects.Graphics, size: number, color?: number): void => (kind === 'depot' ? Icons.wrench(g, size, color) : Icons.pump(g, size, color));

    const road = this.add.graphics().setDepth(-4);
    road.fillStyle(BLUE, 0.22);
    road.fillRect(x0, ROAD_TOP + 66, x1 - x0, ROAD_BOTTOM - ROAD_TOP - 66);
    road.lineStyle(6, BLUE, 1);
    road.strokeRect(x0, ROAD_TOP + 66, x1 - x0, ROAD_BOTTOM - ROAD_TOP - 66);
    road.lineStyle(4, BLUE, 0.7);
    for (let x = x0 + 20; x < x1 - 10; x += 40) road.lineBetween(x, ROAD_BOTTOM - 4, x + 26, ROAD_TOP + 70);

    // two pumps on the near sidewalk (a depot has a workshop instead)
    const pumps = kind === 'fuel' ? [x1 - 215, x1 - 115] : [];
    const pg = this.add.graphics().setDepth(21);
    const feet = SIDEWALK_FEET_Y + 6;
    if (kind === 'depot') this.drawWorkshop(pg, x1 - 330, x1 - 20, feet);
    for (const px of pumps) {
      pg.fillStyle(0x4a4650, 1);
      pg.lineStyle(4, C.ink, 1);
      pg.fillRoundedRect(px - 30, feet - 8, 60, 10, 4);
      pg.fillStyle(C.red, 1);
      pg.fillRoundedRect(px - 22, feet - 104, 44, 98, 8);
      pg.strokeRoundedRect(px - 22, feet - 104, 44, 98, 8);
      pg.fillStyle(C.cream, 1);
      pg.fillRoundedRect(px - 16, feet - 96, 32, 26, 4);
      pg.strokeRoundedRect(px - 16, feet - 96, 32, 26, 4);
      pg.fillStyle(C.ink, 1);
      pg.fillRect(px - 11, feet - 90, 22, 8);
      pg.fillStyle(C.yellow, 1);
      pg.fillRect(px - 22, feet - 56, 44, 8);
      pg.lineStyle(5, C.ink, 1);
      pg.lineBetween(px + 22, feet - 78, px + 34, feet - 60);
      pg.lineBetween(px + 34, feet - 60, px + 34, feet - 34);
    }

    // round blue sign with a pump, just ahead of the zone
    const signG = this.add.graphics().setDepth(20);
    const sx = x1 + 80;
    signG.fillStyle(0x4a4650, 1);
    signG.lineStyle(3, C.ink, 1);
    signG.fillRect(sx - 5, 540, 10, SIDEWALK_FEET_Y + 4 - 540);
    signG.strokeRect(sx - 5, 540, 10, SIDEWALK_FEET_Y + 4 - 540);
    signG.fillStyle(BLUE, 1);
    signG.lineStyle(4, C.ink, 1);
    signG.fillCircle(sx, 530, 32);
    signG.strokeCircle(sx, 530, 32);
    const icon = this.add.graphics({ x: sx, y: 530 }).setDepth(21);
    sign(icon, 42);

    // a warning board far before the station, so the child sees it coming
    const wx = x1 - 1200;
    const board = this.add.graphics().setDepth(20);
    board.fillStyle(0x4a4650, 1);
    board.fillRect(wx - 4, 590, 8, SIDEWALK_FEET_Y + 4 - 590);
    board.fillStyle(BLUE, 1);
    board.lineStyle(4, C.ink, 1);
    board.fillRoundedRect(wx - 34, 520, 68, 68, 12);
    board.strokeRoundedRect(wx - 34, 520, 68, 68, 12);
    const bi = this.add.graphics({ x: wx, y: 554 }).setDepth(21);
    sign(bi, 46);

    // bouncing blue arrow above the zone
    const arrow = this.add.container((x0 + x1) / 2, 250).setDepth(30);
    const ag = this.add.graphics();
    ag.fillStyle(BLUE, 1);
    ag.lineStyle(5, C.ink, 1);
    const pts = [
      new Phaser.Math.Vector2(-18, -50),
      new Phaser.Math.Vector2(18, -50),
      new Phaser.Math.Vector2(18, -10),
      new Phaser.Math.Vector2(38, -10),
      new Phaser.Math.Vector2(0, 30),
      new Phaser.Math.Vector2(-38, -10),
      new Phaser.Math.Vector2(-18, -10),
    ];
    ag.fillPoints(pts, true);
    ag.strokePoints(pts, true, true);
    arrow.add(ag);
    this.tweens.add({ targets: arrow, y: 280, yoyo: true, repeat: -1, duration: 450, ease: 'Sine.easeInOut' });

    this.stations.push({ zoneEnd, kind, state: 'waiting', arrow, announced: false, pumps });
  }

  private createFuelGauge(): void {
    const c = this.add.container(302, 90).setScrollFactor(0).setDepth(90);
    const panel = this.add.graphics();
    panel.fillStyle(C.cream, 0.95);
    panel.fillRoundedRect(0, 0, 272, 34, 14);
    panel.lineStyle(4, C.ink, 1);
    panel.strokeRoundedRect(0, 0, 272, 34, 14);
    const icon = this.add.graphics({ x: 26, y: 17 });
    Icons.pump(icon, 30, C.ink);
    this.fuelBar = this.add.graphics();
    this.fuelText = label(this, 172, 18, '100%', { size: 15, color: C.ink, strokeThickness: 0 });
    c.add([panel, icon, this.fuelBar, this.fuelText]);
    this.fuelC = c;
    this.refreshFuelBar();
  }

  private refreshFuelBar(): void {
    if (!this.fuelActive) return;
    const w = 184;
    const k = this.fuel / MAX_FUEL;
    const g = this.fuelBar;
    g.clear();
    g.fillStyle(0x9a9fa8, 1);
    g.fillRoundedRect(54, 8, w, 18, 8);
    g.fillStyle(this.fuel <= LOW_FUEL ? C.red : k >= 0.5 ? 0x3a86ff : C.yellow, 1);
    if (k > 0) g.fillRoundedRect(54, 8, Math.max(14, w * k), 18, 8);
    g.lineStyle(3, C.ink, 1);
    g.strokeRoundedRect(54, 8, w, 18, 8);
    this.fuelText.setText(`${Math.round(this.fuel)}%`);
  }

  /** Driving burns petrol like a real engine (see `fuelUse`): speed, hard pushes, nitro, weight and wear all count. */
  private useFuel(dt: number, accelerating: boolean, boosting = false): void {
    if (!this.fuelActive || this.phase === 'finishing') return;
    const before = Math.round(this.fuel);
    const sp = Math.max(this.v, this.vr);
    const accel = dt > 0 ? (sp - this.fuelPrevV) / dt : 0;
    this.fuelPrevV = sp;
    this.fuel = Math.max(0, this.fuel - fuelUse({ dt, v: sp, accel, gas: accelerating, boosting, passengers: this.aboard, health: this.health }));
    if (Math.round(this.fuel) !== before) this.refreshFuelBar();

    if (this.fuel <= LOW_FUEL && this.fuel > 0 && !this.lowFuelShown) {
      this.lowFuelShown = true;
      audio.lowFuel();
      voice.speak('lowFuel');
      this.showBanner(t('lowFuel'), C.orange, 2400, (g) => Icons.pump(g, 40, C.cream));
      this.tweens.add({ targets: this.fuelC, scale: { from: 1.3, to: 1 }, duration: 320, ease: 'Back.easeOut' });
    }
    if (this.fuel <= 0) {
      // Dry: the bus crawls; after a few seconds somebody brings petrol (it costs points).
      if (!this.emptyShown) {
        this.emptyShown = true;
        audio.oops();
        this.showBanner(t('noFuel'), C.red, 2600, (g) => Icons.pump(g, 40, C.cream));
      }
      this.emptyTimer += dt;
      if (this.emptyTimer > 5) {
        this.emptyTimer = 0;
        this.emptyShown = false;
        this.lowFuelShown = false;
        this.fuel = 25;
        this.refreshFuelBar();
        this.mistake(t('noFuel'), POINTS.noFuel, this.bus.x);
      }
    } else {
      this.emptyTimer = 0;
    }
  }

  /** Helper mode stops at a gas station when the tank runs low and at a depot when the bus is in a bad way. */
  private stationWanted(st: StationRt): boolean {
    return st.kind === 'fuel' ? this.fuelActive && this.fuel < 45 : this.health < 60;
  }

  private updateStations(dt: number, front: number, gas: boolean): void {
    for (const s of this.stations) {
      if (s.state !== 'waiting') continue;
      const z = s.zoneEnd;
      const needed = s.kind === 'fuel' ? this.fuelActive && this.fuel < 75 : this.health < 85;
      if (!s.announced && z - front < 1000 && front < z) {
        s.announced = true;
        if (needed) {
          audio.dingDong();
          this.showBanner(t(s.kind === 'fuel' ? 'station' : 'depot'), s.kind === 'fuel' ? 0x3a86ff : C.orange, 1600, (g) => (s.kind === 'fuel' ? Icons.pump(g, 40, C.cream) : Icons.wrench(g, 40, C.cream)));
        }
      }
      if (hasMissedStop(front, z)) {
        s.state = 'skipped'; // driving past is allowed (no penalty); the tank and the bus decide if that was wise
        this.tweens.add({ targets: s.arrow, alpha: 0, duration: 300 });
        continue;
      }
      if (this.phase === 'driving' && isInStopZone(front, z) && this.v < 3 && !gas) {
        if (this.busLane.lane === 0 && this.busLane.changeT <= 0) {
          this.stillTimeSt += dt;
          if (this.stillTimeSt > 0.25) {
            this.stillTimeSt = 0;
            if (s.kind === 'fuel') void this.serveStation(s);
            else this.openDepot(s);
          }
        }
      } else if (isInStopZone(front, z)) {
        this.stillTimeSt = 0;
      }
    }
  }

  /** The workshop of a repair depot: brick hall, a big roller door, a wrench sign and a stack of tyres. */
  private drawWorkshop(g: Phaser.GameObjects.Graphics, x0: number, x1: number, feet: number): void {
    const top = feet - 190;
    g.fillStyle(0xd9674a, 1);
    g.lineStyle(5, C.ink, 1);
    g.fillRect(x0, top, x1 - x0, feet - top);
    g.strokeRect(x0, top, x1 - x0, feet - top);
    g.lineStyle(2, 0xa84a34, 1);
    for (let y = top + 20; y < feet; y += 20) g.lineBetween(x0 + 2, y, x1 - 2, y);
    // roof
    g.fillStyle(0x4a4650, 1);
    g.lineStyle(5, C.ink, 1);
    g.fillRect(x0 - 12, top - 16, x1 - x0 + 24, 20);
    g.strokeRect(x0 - 12, top - 16, x1 - x0 + 24, 20);
    // roller door
    const dx = x0 + 28;
    const dw = x1 - x0 - 120;
    g.fillStyle(0xcfd3d8, 1);
    g.fillRect(dx, top + 52, dw, feet - top - 52);
    g.strokeRect(dx, top + 52, dw, feet - top - 52);
    g.lineStyle(3, 0x8d949c, 1);
    for (let y = top + 70; y < feet - 4; y += 18) g.lineBetween(dx + 3, y, dx + dw - 3, y);
    // round sign with a wrench above the door
    g.fillStyle(C.orange, 1);
    g.lineStyle(4, C.ink, 1);
    g.fillCircle(x0 + dw / 2 + 28, top + 24, 22);
    g.strokeCircle(x0 + dw / 2 + 28, top + 24, 22);
    const w = this.add.graphics({ x: x0 + dw / 2 + 28, y: top + 24 }).setDepth(22);
    Icons.wrench(w, 30, C.cream);
    // tyres
    for (let i = 0; i < 3; i++) {
      const tx = x1 - 50;
      const ty = feet - 14 - i * 26;
      g.fillStyle(0x2d2a32, 1);
      g.lineStyle(3, C.ink, 1);
      g.fillEllipse(tx, ty, 62, 28);
      g.strokeEllipse(tx, ty, 62, 28);
      g.fillStyle(0x9a9fa8, 1);
      g.fillEllipse(tx, ty, 26, 12);
    }
  }

  /** Fills the tank for free (the gas station only sells petrol; fixing the bus is the depot's job). */
  private async serveStation(st: StationRt): Promise<void> {
    this.phase = 'serving';
    st.state = 'serving';
    this.v = 0;
    this.tweens.add({ targets: st.arrow, alpha: 0, duration: 300 });

    const fuel0 = this.fuel;
    const needFuel = MAX_FUEL - fuel0;

    // the hose from the nearest pump to the fuel flap of the bus
    const s = this.bus.scaleX;
    const flapX = this.bus.x + (this.bus.layout.backX + 150) * s;
    const flapY = GROUND_Y + (this.bus.layout.bottom - 62) * s;
    const pumpX = st.pumps.reduce((best, p) => (Math.abs(p - flapX) < Math.abs(best - flapX) ? p : best), st.pumps[0]!);
    const curve = new Phaser.Curves.QuadraticBezier(
      new Phaser.Math.Vector2(pumpX + 34, 672),
      new Phaser.Math.Vector2((pumpX + 34 + flapX) / 2, 730),
      new Phaser.Math.Vector2(flapX, flapY),
    );
    const hose = this.add.graphics().setDepth(22);
    const pts = curve.getPoints(30);
    hose.lineStyle(10, C.ink, 1);
    hose.strokePoints(pts, false, false);
    hose.lineStyle(5, C.yellow, 1);
    hose.strokePoints(pts, false, false);
    hose.fillStyle(C.ink, 1);
    hose.fillCircle(flapX, flapY, 7);
    hose.setAlpha(0);
    this.tweens.add({ targets: hose, alpha: 1, duration: 250 });

    audio.fuel();
    const ms = Phaser.Math.Clamp(needFuel * 30, 1000, 3800);
    const prog = { t: 0 };
    await this.tween({
      targets: prog,
      t: 1,
      duration: ms,
      ease: 'Sine.easeInOut',
      onUpdate: () => {
        this.fuel = fuel0 + needFuel * prog.t;
        this.refreshFuelBar();
      },
    });
    this.fuel = MAX_FUEL;
    this.refreshFuelBar();
    this.tweens.add({ targets: hose, alpha: 0, duration: 250, onComplete: () => hose.destroy() });

    // a reward for filling up before it was too late
    if (fuel0 < 60) this.award(POINTS.refuel, this.bus.x);
    this.lowFuelShown = false;
    this.emptyShown = false;
    audio.reward();
    this.showBanner(t('fueled'), C.green, 1800, (g) => Icons.pump(g, 40, C.cream));
    st.state = 'done';
    this.phase = 'driving';
  }

  /**
   * The repair depot: the route is put to sleep and the Depot screen opens, where the child fixes every
   * broken part by tapping it (and can fill the tank). When it closes, the route wakes up where it stopped.
   */
  private openDepot(st: StationRt): void {
    this.phase = 'serving';
    st.state = 'serving';
    this.v = 0;
    audio.setEngine(0);
    this.tweens.add({ targets: st.arrow, alpha: 0, duration: 300 });
    const health0 = this.health;
    this.scene.launch('Depot', {
      design: this.bus.design,
      health: this.health,
      fuel: this.fuel,
      fuelActive: this.fuelActive,
      onDone: (r: DepotResult) => this.closeDepot(st, health0, r),
    });
    this.scene.sleep();
  }

  private closeDepot(st: StationRt, health0: number, r: DepotResult): void {
    this.scene.wake();
    // new wheels / a new stripe colour from the depot: show them and keep them for this bus
    const look = this.bus.design;
    if (r.wheels !== look.wheels) this.bus.setWheels(r.wheels);
    if (r.stripe !== look.stripe || r.decor !== look.decor) this.bus.setDesign({ ...this.bus.design, stripe: r.stripe, decor: r.decor });
    const garage = loadGarage();
    saveGarage(restyleBus(garage, garage.current, { wheels: r.wheels, stripe: r.stripe, decor: r.decor }));
    this.health = Math.min(MAX_HEALTH, Math.max(health0, r.health));
    this.bus.setDamage(1 - this.health / MAX_HEALTH);
    this.refreshHealthBar();
    this.updateSmoke();
    if (this.fuelActive) {
      if (r.fuel > this.fuel) this.lowFuelShown = false;
      this.fuel = Math.max(this.fuel, r.fuel);
      if (this.fuel > LOW_FUEL) {
        this.emptyShown = false;
        this.emptyTimer = 0;
      }
      this.refreshFuelBar();
    }
    if (health0 < 85 && this.health >= MAX_HEALTH) {
      this.award(POINTS.repaired, this.bus.x);
      this.showBanner(t('repaired'), C.green, 1800, (g) => Icons.wrench(g, 40, C.cream));
    }
    st.state = 'done';
    this.phase = 'driving';
  }

  // ---------------------------------------------------------------- wear and tear

  private createHealthBar(): void {
    const c = this.add.container(20, 90).setScrollFactor(0).setDepth(90);
    const panel = this.add.graphics();
    panel.fillStyle(C.cream, 0.95);
    panel.fillRoundedRect(0, 0, 272, 34, 14);
    panel.lineStyle(4, C.ink, 1);
    panel.strokeRoundedRect(0, 0, 272, 34, 14);
    const icon = this.add.graphics({ x: 26, y: 17 });
    Icons.wrench(icon, 30, C.ink);
    this.hpBar = this.add.graphics();
    this.hpText = label(this, 172, 18, '100%', { size: 15, color: C.ink, strokeThickness: 0 });
    c.add([panel, icon, this.hpBar, this.hpText]);
    this.hpC = c;
    this.refreshHealthBar();
  }

  private refreshHealthBar(): void {
    const w = 184;
    const k = this.health / MAX_HEALTH;
    const g = this.hpBar;
    g.clear();
    g.fillStyle(0x9a9fa8, 1);
    g.fillRoundedRect(54, 8, w, 18, 8);
    g.fillStyle(k >= 0.6 ? C.green : k >= 0.3 ? C.yellow : C.red, 1);
    if (k > 0) g.fillRoundedRect(54, 8, Math.max(14, w * k), 18, 8);
    g.lineStyle(3, C.ink, 1);
    g.strokeRoundedRect(54, 8, w, 18, 8);
    this.hpText.setText(`${Math.round(this.health)}%`);
  }

  /** Crashes and hard bumps wear the bus out: it looks battered, smokes, and drives slower. */
  private damageBus(amount: number): void {
    if (amount <= 0 || !getSettings().damage) return;
    const before = this.health;
    this.health = Math.max(0, this.health - amount);
    const lost = Math.round(before - this.health);
    if (lost <= 0) return;
    this.bus.setDamage(1 - this.health / MAX_HEALTH);
    this.refreshHealthBar();
    this.tweens.add({ targets: this.hpC, scale: { from: 1.3, to: 1 }, duration: 320, ease: 'Back.easeOut' });
    floatText(this, this.bus.x + 40, 400, `-${lost}%`, C.red, 40);
    this.updateSmoke();
    const was = conditionOf(before);
    const now = conditionOf(this.health);
    if (now !== was && (now === 'damaged' || now === 'critical')) {
      this.time.delayedCall(900, () => this.showBanner(t(now === 'critical' ? 'limping' : 'damaged'), C.orange, 2400, (g) => Icons.wrench(g, 40, C.cream)));
    }
  }

  /** Light smoke below 50%, heavy dark smoke below 25%. */
  private updateSmoke(): void {
    const level = this.health < 25 ? 2 : this.health < 50 ? 1 : 0;
    if (level === this.smokeLevel) return;
    this.smoke?.destroy();
    this.smoke = null;
    this.smokeLevel = level;
    if (level === 0) return;
    this.smoke = this.add.particles(0, 0, 'dot', {
      lifespan: 900,
      speedY: { min: -90, max: -45 },
      speedX: { min: -40, max: 10 },
      scale: { start: 0.5, end: 2.2 },
      alpha: { start: level === 2 ? 0.75 : 0.55, end: 0 },
      tint: level === 2 ? [0x4a4650, 0x2d2a32] : [0xe0e0e0, 0xb0b0b0],
      frequency: level === 2 ? 50 : 120,
      quantity: 1,
    });
    this.smoke.setDepth(13);
  }

  /** A worn bus smokes from the front, and a very worn engine coughs now and then. */
  private wearEffects(dt: number): void {
    if (this.smoke) {
      const L = this.bus.layout;
      const lift = bridgeLiftAt(this.level.bridges, this.bus.x);
      this.smoke.setPosition(this.bus.x + (L.boxFrontX - 70) * this.bus.scaleX, this.busLane.y - lift + (L.top + 18) * this.bus.scaleX);
    }
    if (this.health < 40 && this.v > 30) {
      this.coughTimer -= dt;
      if (this.coughTimer <= 0) {
        this.coughTimer = 3 + Math.random() * 3;
        audio.cough();
        this.cameras.main.shake(120, 0.0025);
      }
    }
  }

  private onCrash(c: LaneCrash): void {
    const cam = this.cameras.main;
    const visible = c.x > cam.scrollX - 120 && c.x < cam.scrollX + GAME_W + 120;
    if (c.player === 'follower' || (c.player === 'leader' && this.reverseMode)) {
      // We drove into somebody (forwards, or backing up into a car behind us): our mistake.
      if (this.crashCooldown > 0) return;
      this.crashCooldown = 2.5;
      this.stun = 1.1;
      audio.crash();
      this.sparks(c.x, c.y);
      this.damageBus(crashDamage(c.impact, true));
      this.mistake(t('crash'), POINTS.crash, this.bus.x);
    } else if (c.player === 'leader') {
      // Somebody ran into us: not our fault, but it hurts.
      if (this.crashCooldown > 0) return;
      this.crashCooldown = 1.5;
      audio.crash();
      this.sparks(c.x, c.y);
      cam.shake(300, 0.012);
      this.damageBus(crashDamage(c.impact, false));
      this.showBanner(t('bumped'), C.orange, 1800);
    } else if (visible) {
      audio.crash();
      this.sparks(c.x, c.y);
    }
  }

  private sparks(worldX: number, roadY = this.busLane.y): void {
    const lift = bridgeLiftAt(this.level.bridges, worldX);
    const em = this.add.particles(worldX, roadY - lift - 70, 'dot', {
      speed: { min: 90, max: 340 },
      lifespan: 520,
      scale: { start: 0.8, end: 0 },
      tint: [0xffd23f, 0xffffff, 0xf4a261],
      emitting: false,
    });
    em.setDepth(60);
    em.explode(18);
    this.time.delayedCall(700, () => em.destroy());
  }

  // ---------------------------------------------------------------- bus stop sequence

  private tween(cfg: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise((resolve) => this.tweens.add({ ...cfg, onComplete: () => resolve() }));
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.time.delayedCall(ms, () => resolve()));
  }

  private nearestDoor(x: number): number {
    const doors = this.bus.doorWorldXs();
    return doors.reduce((best, d) => (Math.abs(d - x) < Math.abs(best - x) ? d : best), doors[0]!);
  }

  /** World y of a door's threshold (the bottom of the doorway) and of the kerb next to the bus. */
  private doorSteps(): { threshold: number; kerb: number; pavement: number } {
    const threshold = this.bus.y + (this.bus.layout.bottom - 4) * this.bus.scaleY;
    return { threshold, kerb: STREET_Y + 190, pavement: STREET_Y + 212 };
  }

  /** A person walks (seen from the side, with real steps) to a point on the pavement. */
  private walkTo(img: Phaser.GameObjects.Image, variant: number, x: number, y: number, speed = 170): Promise<void> {
    const x0 = img.x;
    const y0 = img.y;
    const dist = Math.hypot(x - x0, y - y0);
    if (dist < 2) return Promise.resolve();
    if (Math.abs(x - x0) > 1) img.setFlipX(x < x0);
    const prog = { t: 0 };
    return this.tween({
      targets: prog,
      t: 1,
      duration: (dist / speed) * 1000,
      ease: 'Linear',
      onUpdate: () => {
        img.setPosition(x0 + (x - x0) * prog.t, y0 + (y - y0) * prog.t);
        img.setTexture(`side${variant}_${Math.floor((dist * prog.t) / 6) % WALK_FRAMES}`);
      },
    });
  }

  /** One step up or down (onto the kerb, onto the bus step): the foot lifts a little on the way. */
  private stepTo(img: Phaser.GameObjects.Image, variant: number, y: number, ms = 170): Promise<void> {
    const y0 = img.y;
    const prog = { t: 0 };
    img.setTexture(`side${variant}_2`);
    return this.tween({
      targets: prog,
      t: 1,
      duration: ms,
      ease: 'Sine.easeInOut',
      onUpdate: () => img.setY(y0 + (y - y0) * prog.t - Math.sin(Math.PI * prog.t) * 7),
      onComplete: () => img.setTexture(`side${variant}_0`),
    });
  }

  private async serveStop(stop: StopRt): Promise<void> {
    this.phase = 'serving';
    stop.state = 'serving';
    this.v = 0;
    this.tweens.add({ targets: stop.arrow, alpha: 0, duration: 300 });
    audio.doorOpen();
    await this.bus.openDoors();

    // Riders get off (those whose destination matches this stop get a bonus; on the last stop everyone exits)
    const { exiting: matched, remaining } = countMatchingDestinations(this.aboardDestinations, stop.data.place);
    const leaving = stop.last ? this.aboard : matched;
    this.aboardDestinations = stop.last ? [] : remaining;
    this.refreshDestinationHud();
    const doors = this.bus.doorWorldXs();
    const steps = this.doorSteps();
    for (let i = 0; i < leaving; i++) {
      const dx = doors[i % doors.length]!;
      const variant = Math.floor(this.rng() * PASSENGER_VARIANTS);
      const dir: 1 | -1 = i % 2 === 0 ? -1 : 1;
      // somebody appears in the doorway, steps down onto the kerb and the pavement, and walks off
      const img = this.add
        .image(dx, steps.threshold, `side${variant}_0`)
        .setOrigin(0.5, 1)
        .setScale(PAX_SCALE * 0.92)
        .setFlipX(dir < 0)
        .setAlpha(0)
        .setDepth(21);
      this.aboard--;
      this.bus.setPassengers(this.aboard);
      this.score.passenger();
      if (i < matched) {
        this.score.add(POINTS.destination);
        floatText(this, dx, 360, `+${POINTS.passenger + POINTS.destination}`, C.green, 38);
        audio.destinationBonus();
      } else {
        floatText(this, dx, 360, `+${POINTS.passenger}`, C.yellow, 34);
        audio.coin();
      }
      this.refreshHud();
      await this.tween({ targets: img, alpha: 1, duration: 140 });
      await this.stepTo(img, variant, (steps.threshold + steps.kerb) / 2);
      this.tweens.add({ targets: img, scale: PAX_SCALE, duration: 300 });
      await this.stepTo(img, variant, steps.kerb);
      await this.stepTo(img, variant, steps.pavement, 150);
      // from here on they are one of the townspeople walking along the pavement
      this.walkers.addPerson(img.x, img.y, dir, variant);
      img.destroy();
      await this.wait(120);
    }

    // Waiting people get on. First everybody who was sitting gets up (all at once, they heard the doors open).
    await Promise.all(
      stop.people
        .filter((p) => p.sitting)
        .map(async (p, k) => {
          await this.wait(k * 110);
          this.tweens.killTweensOf(p.img);
          await this.tween({ targets: p.img, y: p.img.y - 14, scaleY: PAX_SCALE * 1.04, duration: 140, ease: 'Quad.easeOut' });
          p.img.setTexture(`pax${p.variant}`);
          p.img.setScale(PAX_SCALE);
          await this.tween({ targets: p.img, y: SIDEWALK_FEET_Y, duration: 200, ease: 'Quad.easeIn' });
          p.sitting = false;
        }),
    );
    for (const p of stop.people) {
      this.tweens.killTweensOf(p.img);
      this.tweens.killTweensOf(p.arm);
      p.arm.destroy();
      p.img.setAngle(0);
      const door = this.nearestDoor(p.img.x);
      // walk along the pavement to the door (with real steps), step up onto the kerb and into the bus
      await this.walkTo(p.img, p.variant, door, steps.pavement);
      await this.stepTo(p.img, p.variant, steps.kerb, 150);
      this.tweens.add({ targets: p.img, scale: PAX_SCALE * 0.92, duration: 320 });
      await this.stepTo(p.img, p.variant, (steps.threshold + steps.kerb) / 2);
      await this.stepTo(p.img, p.variant, steps.threshold);
      await this.tween({ targets: p.img, alpha: 0, y: p.img.y - 4, duration: 180, ease: 'Quad.easeIn' });
      p.img.destroy();
      this.aboard++;
      this.aboardDestinations.push(p.destination);
      this.bus.setPassengers(this.aboard);
      this.refreshDestinationHud();
      this.score.passenger();
      floatText(this, door, 360, `+${POINTS.passenger}`, C.yellow, 34);
      audio.coin();
      this.refreshHud();
    }
    stop.people = [];

    await this.wait(250);
    audio.doorClose();
    await this.bus.closeDoors();
    stop.state = 'done';
    this.award(POINTS.stopServed, this.bus.x);
    this.addNitro(NITRO.stopReward);
    audio.reward();
    voice.speak('wellDone');
    this.showBanner(t('wellDone'), C.green, 1400, (g) => drawStar(g, 0, 0, 26, C.yellow, C.ink, 3));
    this.phase = 'driving';
  }

  // ---------------------------------------------------------------- main loop

  update(_: number, delta: number): void {
    if (this.paused || this.phase === 'ended') return;
    const dt = Math.min(delta / 1000, 0.05);
    const k = this.keys;
    let gas = Boolean(this.gas.isDown || (k && (k.right.isDown || k.d.isDown)));
    let brake = Boolean(this.brake.isDown || (k && (k.left.isDown || k.a.isDown)));

    // The junction: the bus has to stop at its line before it can turn.
    if (this.junctionBrakes(this.bus.frontWorldX())) {
      gas = false;
      brake = true;
    }

    // "Helper" mode: the bus brakes by itself before red lights and bus stops, and pulls back to the curb lane for stops.
    if (this.assist && this.phase === 'driving' && !this.reverseMode) {
      const f0 = this.bus.frontWorldX();
      if (this.busLane.lane === 0 && getSettings().traffic && this.level.parked.some((px) => px - f0 > -40 && px - f0 < 650)) {
        this.requestLane(1);
      }
      if (this.busLane.lane === 1) {
        const stopSoon = this.stops.some((s) => s.state === 'waiting' && s.data.zoneEnd - f0 > -40 && s.data.zoneEnd - f0 < 750);
        const stSoon = this.stations.some(
          (st) => st.state === 'waiting' && st.zoneEnd - f0 > -40 && st.zoneEnd - f0 < 750 && this.stationWanted(st),
        );
        if (stopSoon || stSoon) this.requestLane(0);
      }
      if (this.autoBrakeNeeded(f0)) {
        gas = false;
        brake = true;
      }
    }

    // Shaken after a crash: no gas for a moment.
    if (this.stun > 0) {
      this.stun -= dt;
      gas = false;
      brake = true;
    }

    // Nitro: a burst of speed while the button (or Shift / N) is held, never together with the brake.
    const revMode = this.reverseMode && this.phase === 'driving';
    const wantBoost = Boolean(this.nitroBtn.isDown || (k && (k.shift.isDown || k.n.isDown))) && this.phase === 'driving' && !brake && !revMode;
    const nit = nitroStep({ nitro: this.nitro, locked: this.nitroLocked }, wantBoost, dt);
    if (nit.boosting !== this.boosting) this.setBoosting(nit.boosting);
    this.nitro = nit.nitro;
    this.nitroLocked = nit.locked;
    if (nit.boosting) gas = true; // the boost always pushes the gas
    this.refreshNitroBar();

    if (gas && !this.gasTouched) {
      this.gasTouched = true;
      voice.speak('go');
      this.startHint?.destroy();
      this.startHint = null;
    }

    const perf = performanceFor(this.health);
    const fp = this.fuelActive ? fuelPerformance(this.fuel) : 1; // an empty tank: a crawl
    const maxNormal = this.level.maxSpeed * perf.speedFactor * fp;
    const max = this.boosting ? maxNormal * NITRO.speedFactor : maxNormal;
    const vBefore = this.v;
    if (this.phase === 'driving') {
      if (revMode) {
        // reverse gear: the pedal pulls backwards, slowly; the brake stops us
        this.v = Math.max(0, this.v - PHYSICS.brake * dt);
        if (brake) this.vr -= PHYSICS.brake * dt;
        else if (gas) this.vr += REVERSE.accel * perf.accelFactor * fp * dt;
        else this.vr -= PHYSICS.coast * dt;
        this.vr = Phaser.Math.Clamp(this.vr, 0, REVERSE.max * perf.speedFactor * fp);
      } else {
        this.vr = Math.max(0, this.vr - PHYSICS.brake * dt);
        if (brake) this.v -= PHYSICS.brake * dt;
        else if (gas) this.v += PHYSICS.accel * perf.accelFactor * fp * (this.boosting ? NITRO.accelFactor : 1) * dt;
        else this.v -= PHYSICS.coast * dt;
      }
    } else if (this.phase === 'finishing') {
      this.v = Math.max(this.v, 260);
      this.vr = 0;
    } else {
      this.v = 0;
      this.vr = 0;
    }
    // We never exceed the limit by pushing; but speed left over from a boost bleeds off smoothly instead of snapping.
    if (this.v > max) this.v = vBefore > max ? Math.max(max, vBefore - 320 * dt) : max;
    this.v = Math.max(0, this.v);

    const prevFront = this.bus.frontWorldX();
    const prevX = this.bus.x;
    const dx = (this.v - this.vr) * dt; // negative while reversing
    this.bus.x += dx;
    const minX = this.bus.lengthWorld() / 2 + 20; // never back out of the world
    if (this.bus.x < minX) {
      this.bus.x = minX;
      this.vr = 0;
    }
    const steerAngle = stepLaneChange(this.busLane, dt);
    const busLift = bridgeLiftAt(this.level.bridges, this.bus.x);
    const busPitch = bridgeSlopeDegAt(this.level.bridges, this.bus.x);
    this.bus.setRoadPose(this.busLane.y - busLift, steerAngle + busPitch);
    this.bus.setDepth(depthForY(this.busLane.y));
    const blinking = this.busLane.changeT > 0;
    this.bus.setBlinker(blinking, this.time.now);
    if (blinking) {
      const phase = Math.floor(this.time.now / 220) % 2;
      if (phase !== this.lastBlinkerPhase) {
        this.lastBlinkerPhase = phase;
        audio.blinker(phase === 0);
      }
    } else {
      this.lastBlinkerPhase = -1;
    }
    const cam = this.cameras.main;

    // Other road users. A red light (or pedestrians on a zebra) holds them while people are crossing.
    this.crashCooldown = Math.max(0, this.crashCooldown - dt);
    const states = [
      ...this.signals.map((l) => ({
        lineX: l.data.lineX,
        state: l.crossing.busy ? ('red' as LightState) : l.model.state,
      })),
      ...this.crosswalks.map((c) => ({
        lineX: c.lineX,
        state: c.crossing.busy ? ('red' as LightState) : ('green' as LightState),
      })),
    ];
    if (this.phase !== 'finishing') {
      // Traffic in our direction is solid: we can't drive through it, and it may run into us.
      const res = this.lane.update(dt, cam.scrollX, states, {
        x: this.bus.x,
        len: this.bus.lengthWorld(),
        v: this.v - this.vr,
        lane: this.busLane.lane,
        fromLane: this.busLane.fromLane,
        changeT: this.busLane.changeT,
        y: this.busLane.y,
      });
      if (res.player) {
        this.bus.x = res.player.x;
        const rv = res.player.v;
        if (rv >= 0) {
          this.v = Phaser.Math.Clamp(rv, 0, maxNormal * NITRO.speedFactor + 150);
          this.vr = 0;
        } else {
          this.v = 0;
          this.vr = Phaser.Math.Clamp(-rv, 0, REVERSE.max * 2);
        }
      }
      res.crashes.forEach((c) => this.onCrash(c));
      if (res.ambulanceEvent === 'approaching') {
        audio.ambulanceSiren(1.8);
        voice.speak('ambulance', { priority: true });
        this.showBanner(t('yieldAmbulance'), C.red, 2000, (g) => {
          g.fillStyle(C.cream, 1);
          g.fillCircle(0, 0, 22);
          g.fillStyle(C.red, 1);
          g.fillRect(-5, -14, 10, 28);
          g.fillRect(-14, -5, 28, 10);
        });
      } else if (res.ambulanceEvent === 'yielded') {
        this.award(POINTS.yieldAmbulance, this.bus.x);
        audio.reward();
        this.showBanner(t('wellDone'), C.green, 1300, (g) => drawStar(g, 0, 0, 26, C.yellow, C.ink, 3));
      } else if (res.ambulanceEvent === 'blocked') {
        this.mistake(t('blockAmbulance'), POINTS.blockAmbulance, this.bus.x);
      }
      if (this.assist && res.ambulanceLane !== undefined && res.ambulanceLane === this.busLane.lane && this.busLane.changeT <= 0) {
        this.requestLane(res.ambulanceLane === 0 ? 1 : 0);
      }
    } else {
      this.lane.update(dt, cam.scrollX, states, null);
    }
    const front = this.bus.frontWorldX();
    const moving = Math.max(this.v, this.vr);
    const speedRatio = Math.min(1.3, moving / maxNormal);
    this.bus.roll(dx, dt, Math.min(1.4, moving / maxNormal));
    this.beepT -= dt;
    if (this.vr > 5 && this.beepT <= 0) {
      audio.reverseBeep();
      this.beepT = 0.55;
    }
    audio.setEngine(speedRatio);
    audio.setMusicIntensity(0.18 + Math.min(1, speedRatio) * 0.82);
    if (this.v > 85) this.wasMovingFast = true;
    else if (this.v === 0 && this.wasMovingFast) {
      this.wasMovingFast = false;
      if (this.stun <= 0) audio.airBrake();
    }
    if (this.rainActive) {
      this.wiperTimer -= dt;
      if (this.wiperTimer <= 0) {
        this.wiperTimer = 1.45;
        audio.wiper();
      }
    }
    this.nitroEffects();
    this.exhaustEffects(gas);
    this.checkBumps(prevX);
    this.checkManholes(prevX);
    this.wearEffects(dt);
    this.useFuel(dt, gas && this.phase === 'driving', this.boosting);

    // Camera + parallax
    // The bus moves on the screen: towards the middle when we speed up, back to its place when we brake, further back when we reverse.
    const centerLead = GAME_W / 2 - 20;
    const backLead = Math.max(this.bus.lengthWorld() / 2 + 30, this.camLead - 110);
    const targetLead =
      this.vr > 1
        ? Phaser.Math.Linear(this.camLead, backLead, Math.min(1, this.vr / REVERSE.max))
        : Phaser.Math.Linear(this.camLead, centerLead, Math.min(1, this.v / Math.max(1, maxNormal)));
    this.leadNow += (targetLead - this.leadNow) * Math.min(1, dt * 2.2);
    cam.scrollX = Phaser.Math.Clamp(this.bus.x - this.leadNow, 0, this.level.length - GAME_W);
    this.backdrop.update(cam.scrollX, dt);
    this.doorFolk.update(dt);
    for (const bv of this.bridgeViews) bv.update(dt);
    this.traffic.update(dt, cam.scrollX, states);
    this.walkers.update(dt, cam.scrollX);
    this.snowballs?.update(dt);

    this.progressBus.x = Phaser.Math.Clamp(this.toBar(this.bus.x), 370, 860);

    this.updateLights(dt, prevFront, front, gas);
    this.updateCrosswalks(dt, prevFront, front, gas);
    this.updateStopSigns(dt, prevFront, front, gas);
    this.updateChildrenSigns(prevFront, front);
    this.updateStops(dt, front, gas);
    this.updateStations(dt, front, gas);
    this.updateJunction(front);

    if (this.phase === 'driving' && front >= this.level.finishX) this.finishRoute();
  }

  /** True when the helper should be braking: the bus would otherwise overshoot a stop point. */
  private autoBrakeNeeded(front: number): boolean {
    const d = brakingDistance(this.v) + 25;
    for (const L of this.signals) {
      const target = L.data.lineX - 45;
      if (L.model.state !== 'green' && front <= target + 4 && target - front <= d) return true;
    }
    for (const c of this.crosswalks) {
      const target = c.lineX - 45;
      if (c.crossing.busy && front <= target + 4 && target - front <= d) return true;
    }
    for (const s of this.stopSigns) {
      if (s.stopped) continue;
      const target = s.lineX - 45;
      if (front <= target + 4 && target - front <= d) return true;
    }
    for (const s of this.stops) {
      if (s.state !== 'waiting') continue;
      if (s.data.waiting === 0 && !this.aboardDestinations.includes(s.data.place)) continue;
      const target = s.data.zoneEnd - 70;
      if (front <= target + 4 && target - front <= d) return true;
    }
    // Gas station / depot: stop there when the tank is getting empty or the bus is in a bad way.
    for (const st of this.stations) {
      if (st.state !== 'waiting' || !this.stationWanted(st)) continue;
      const target = st.zoneEnd - 70;
      if (front <= target + 4 && target - front <= d) return true;
    }
    for (const cx of this.level.children) {
      if (this.childrenDone.has(cx)) continue;
      const dist = cx - front;
      if (dist < -10 || dist > 650) continue;
      if (this.v > Math.sqrt((CHILDREN.gentle - 15) ** 2 + 2 * PHYSICS.brake * Math.max(0, dist - 20))) return true;
    }
    // Speed bumps: be down to a gentle speed when the front wheels get there.
    // (It is the front axle that hits the bump, a good way behind the nose of the bus.)
    const axle = this.bus.x + this.bus.layout.wheelXs[this.bus.layout.wheelXs.length - 1]! * this.bus.scaleX;
    for (const bx of this.level.bumps) {
      if (this.bumpsDone.has(bx)) continue;
      const dist = bx - axle;
      if (dist < -10 || dist > 700) continue;
      if (this.v > Math.sqrt((BUMP.gentle - 15) ** 2 + 2 * PHYSICS.brake * Math.max(0, dist - 20))) return true;
    }
    // A vehicle in front of us in the lane(s) we occupy: keep behind it, gently.
    const lead = this.lane.leaderAhead(front, this.busLane.lane, this.busLane.fromLane, this.busLane.changeT);
    if (lead && lead.gap <= 70 + Math.max(0, this.v - lead.v) * 0.7) return true;
    return false;
  }

  private updateLights(dt: number, prevFront: number, front: number, gas: boolean): void {
    for (const L of this.signals) {
      const lineX = L.data.lineX;
      if (L.data.teach && !L.forced && front < lineX && lineX - front < 900) {
        L.model.forceToRed();
        L.forced = true;
        this.drawLamps(L);
      }
      // Fairness: a yellow light never turns red while the bus is too close and too fast to stop.
      // And a red light waits until everybody has crossed the zebra.
      const hold =
        (L.model.state === 'yellow' && front < lineX && !canStopBefore(front, lineX, this.v)) ||
        (L.model.state === 'red' && L.crossing.busy);
      if (!hold && L.model.update(dt)) {
        this.drawLamps(L);
        if (L.model.state === 'green' && L.waitedAtRed && front < lineX) {
          audio.select();
          voice.speak('greenLight');
          this.showBanner(t('greenGo'), C.green, 1300, (g) => drawMiniLight(g, 56, 'green'));
          L.waitedAtRed = false;
        }
      }
      const state = L.model.state;
      // Red for the cars: people start to cross (mostly on every red; always on the first one, to teach it).
      if (state === 'red' && L.prevState !== 'red' && Math.abs(lineX - front) < 1600 && (L.data.teach || Math.random() < 0.8)) {
        L.crossing.spawnGroup();
      }
      L.prevState = state;
      L.crossing.update(dt);
      const ahead = front < lineX && lineX - front < 800;

      if (ahead && state !== 'green' && L.hintFor !== state) {
        L.hintFor = state;
        if (state === 'red') {
          voice.speak('redLight', { priority: true });
          this.showBanner(t('redStop'), C.red, 1800, (g) => drawMiniLight(g, 56, 'red'));
        }
      }
      if (state === 'green') L.hintFor = null;

      if (state === 'red' && this.v < 5 && !gas && isWaitingBeforeLine(front, lineX)) {
        L.waitedAtRed = true;
        if (!L.rewarded) {
          L.rewarded = true;
          this.award(POINTS.waitedAtRed, this.bus.x);
          audio.reward();
          this.showBanner(t('wellDone'), C.green, 1300, (g) => drawStar(g, 0, 0, 26, C.yellow, C.ink, 3));
        }
      }

      if (this.phase === 'driving' && crossedLine(prevFront, front, lineX) && state === 'red') {
        this.mistake(t('ranRed'), POINTS.ranRedLight, this.bus.x);
        this.cameras.main.flash(200, 230, 57, 70);
      }
    }
  }

  private updateCrosswalks(dt: number, prevFront: number, front: number, gas: boolean): void {
    for (const c of this.crosswalks) {
      if (!c.spawned && front < c.lineX && c.lineX - front < 950) {
        c.spawned = true;
        c.crossing.spawnGroup();
      }
      c.crossing.update(dt);
      if (c.crossing.busy && !c.hinted && front < c.lineX && c.lineX - front < 700) {
        c.hinted = true;
        voice.speak('pedestrians');
        this.showBanner(t('crosswalk'), C.blue, 1700, (g) => drawCrosswalkSign(g, 0, 0, 26));
      }
      if (c.crossing.busy && this.v < 5 && !gas && isWaitingBeforeLine(front, c.lineX) && !c.rewarded) {
        c.rewarded = true;
        this.award(POINTS.yielded, this.bus.x);
        audio.reward();
        this.showBanner(t('wellDone'), C.green, 1300, (g) => drawStar(g, 0, 0, 26, C.yellow, C.ink, 3));
      }
      if (this.phase === 'driving' && crossedLine(prevFront, front, c.lineX) && c.crossing.busy && !c.penalty) {
        c.penalty = true;
        this.mistake(t('ranCrosswalk'), POINTS.ranCrosswalk, this.bus.x);
        this.cameras.main.flash(200, 230, 57, 70);
      }
    }
  }

  private updateStopSigns(dt: number, prevFront: number, front: number, gas: boolean): void {
    for (const s of this.stopSigns) {
      if (!s.stopped && !s.hinted && front < s.lineX && s.lineX - front < 700) {
        s.hinted = true;
        voice.speak('stopSign');
        this.showBanner(t('stopSign'), C.red, 1600, (g) => drawRoadStopSign(g, 0, 0, 26));
      }
      if (!s.stopped && this.phase === 'driving' && isWaitingBeforeLine(front, s.lineX) && this.v < 5 && !gas) {
        s.hold += dt;
        if (s.hold >= 0.2) {
          s.stopped = true;
          this.award(POINTS.stopSign, this.bus.x);
          audio.reward();
          this.showBanner(t('greenGo'), C.green, 1200, (g) => drawStar(g, 0, 0, 26, C.yellow, C.ink, 3));
        }
      } else if (!s.stopped) {
        s.hold = 0;
      }
      if (this.phase === 'driving' && crossedLine(prevFront, front, s.lineX) && !s.stopped && !s.penalty) {
        s.penalty = true;
        this.mistake(t('ranStopSign'), POINTS.ranStopSign, this.bus.x);
        this.cameras.main.flash(200, 230, 57, 70);
      }
    }
  }

  private updateChildrenSigns(prevFront: number, front: number): void {
    for (const cx of this.level.children) {
      if (!this.childrenHinted.has(cx) && front < cx && cx - front < 700) {
        this.childrenHinted.add(cx);
        voice.speak('children');
        this.showBanner(t('childrenSign'), C.orange, 1700, (g) => drawChildrenSign(g, 0, 0, 26));
      }
      if (!this.childrenDone.has(cx) && prevFront < cx && front >= cx) {
        this.childrenDone.add(cx);
        const res = childrenZoneResult(this.v);
        if (res === 'gentle') {
          this.award(POINTS.carefulChildren, this.bus.x);
          audio.reward();
          this.showBanner(t('careful'), C.green, 1300, (g) => drawStar(g, 0, 0, 26, C.yellow, C.ink, 3));
        } else if (res === 'fast') {
          this.mistake(t('tooFast'), POINTS.fastChildren, cx);
        }
      }
    }
  }

  /** A stop we drove past can still be served: back up into its zone (reverse gear). */
  private retryMissedStop(dt: number, front: number, gas: boolean, s: StopRt): void {
    const z = s.data.zoneEnd;
    if (!s.retryHinted && front < z + 900) {
      s.retryHinted = true;
      s.arrow.setVisible(true);
      this.tweens.add({ targets: s.arrow, alpha: 1, duration: 300 });
    }
    if (this.phase === 'driving' && isInStopZone(front, z) && this.v < 3 && this.vr < 3 && !gas) {
      if (this.busLane.lane === 0 && this.busLane.changeT <= 0) {
        this.stillTime += dt;
        if (this.stillTime > 0.25) {
          this.stillTime = 0;
          void this.serveStop(s);
        }
      }
    } else if (isInStopZone(front, z)) {
      this.stillTime = 0;
    }
  }

  private updateStops(dt: number, front: number, gas: boolean): void {
    for (const s of this.stops) {
      if (s.state === 'missed') {
        this.retryMissedStop(dt, front, gas, s);
        continue;
      }
      if (s.state !== 'waiting') continue;
      const z = s.data.zoneEnd;
      const wantingOff = this.aboardDestinations.filter((d) => d === s.data.place).length;
      const stopNeeded = s.data.waiting > 0 || wantingOff > 0;
      if (stopNeeded && !s.arrow.visible) s.arrow.setVisible(true);

      if (!s.waving && z - front < 1000 && front < z && s.people.length > 0) {
        s.waving = true;
        for (const p of s.people) {
          if (p.sitting) continue;
          this.tweens.add({ targets: p.arm, angle: { from: -48, to: 22 }, yoyo: true, repeat: -1, duration: 170, ease: 'Sine.easeInOut' });
        }
      }
      if (!s.announced && z - front < 1000 && front < z) {
        s.announced = true;
        if (wantingOff > 0) {
          audio.dingDong();
          voice.speak('stop');
          this.showBanner(`${t(`place_${s.data.place}` as TextKey)} — ${t('dropOffHere')}`, C.green, 1900, (g) => drawPlaceIcon(g, s.data.place, 0, 0, 26));
        } else if (s.data.waiting > 0) {
          audio.dingDong();
          voice.speak('stop');
          this.showBanner(`${t('busStop')} · ${t(`place_${s.data.place}` as TextKey)}`, C.blue, 1600, (g) => drawPlaceIcon(g, s.data.place, 0, 0, 26));
        }
      }
      if (hasMissedStop(front, z)) {
        if (!stopNeeded) {
          s.state = 'done';
          s.arrow.setVisible(false);
          continue;
        }
        s.state = 'missed';
        this.tweens.add({ targets: s.arrow, alpha: 0, duration: 300 });
        for (const p of s.people) {
          this.tweens.add({ targets: [p.img, p.arm], y: '-=30', yoyo: true, repeat: 2, duration: 160 });
        }
        this.mistake(t('missedStop'), POINTS.missedStop, this.bus.x);
        if (!this.reverseHinted) {
          this.reverseHinted = true;
          this.time.delayedCall(1500, () => this.showBanner(t('reverseHint'), C.yellow, 2600));
        }
        continue;
      }
      if (this.phase === 'driving' && isInStopZone(front, z) && this.v < 3 && !gas) {
        if (this.busLane.lane === 0 && this.busLane.changeT <= 0) {
          this.stillTime += dt;
          if (this.stillTime > 0.25) {
            this.stillTime = 0;
            void this.serveStop(s);
          }
        } else if (stopNeeded && !s.laneHinted) {
          s.laneHinted = true;
          this.showBanner(t('returnLane'), C.blue, 1800, (g) => Icons.laneChange(g, 38, false));
        }
      } else if (isInStopZone(front, z)) {
        this.stillTime = 0;
      }
    }
  }

  private finishRoute(): void {
    this.phase = 'finishing';
    if (startLaneChange(this.busLane, 0)) this.refreshLaneBtn();
    this.gas.reset();
    this.brake.reset();
    audio.horn(this.busBody);
    voice.speak('finish', { priority: true });
    const arrived = landmarkForLevel(this.level.level);
    this.showBanner(t(`lm_${arrived}` as TextKey), C.blue, 2400, (g) => {
      drawLandmark(g, arrived);
      g.setScale(0.7);
    });
    this.time.delayedCall(1300, () => {
      this.phase = 'ended';
      audio.stopEngine();
      // Carry over the bus's wear and petrol to the next route (only on completed routes).
      const health = Math.round(this.health);
      const fuel = Math.round(this.fuel);
      saveBusStatus(this.fuelActive ? { health, fuel } : { health });
      this.cameras.main.fadeOut(400, 45, 42, 50);
      this.cameras.main.once('camerafadeoutcomplete', () => {
        const result: DriveResult = {
          level: this.level.level,
          score: this.score.score,
          mistakes: this.score.mistakes,
          passengers: this.score.passengersMoved,
          health,
          fuel,
          fuelActive: this.fuelActive,
        };
        this.scene.start('Result', result);
      });
    });
  }
}
