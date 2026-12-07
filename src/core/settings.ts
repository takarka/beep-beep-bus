import { detectLang, isLang, setLang, type Lang } from '../i18n';
import { loadJSON, saveJSON } from './storage';
import { DEFAULT_WORLD, sanitizeWorld, type WorldSetting } from './world';

const KEY = 'bbbus.settings.v1';

export interface Settings {
  lang: Lang;
  sound: boolean;
  music: boolean;
  voice: boolean;
  /** "Helper" mode: the bus brakes by itself at red lights and bus stops. */
  assist: boolean;
  /** Crashes and hard bumps damage the bus. Off by default (gentler for the youngest players). */
  damage: boolean;
  /** Junctions with a choice of two streets (temporarily off by default). */
  junction: boolean;
  /** In winter a tap on the screen throws a snowball from the bus. */
  snowballs: boolean;
  /** Other vehicles on the road (cars, buses, police…). Off = only our bus. */
  traffic: boolean;
  /** Season / day-night / weather chosen on the weather screen (or "auto"). */
  world: WorldSetting;
}

type Listener = (s: Settings) => void;
const listeners: Listener[] = [];

function load(): Settings {
  const raw = loadJSON(KEY) as Partial<Settings> | null;
  const navLangs = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [];
  return {
    lang: raw && isLang(raw.lang) ? raw.lang : detectLang(navLangs),
    sound: raw?.sound ?? true,
    music: raw?.music ?? true,
    voice: raw?.voice ?? true,
    assist: raw?.assist ?? false,
    damage: raw?.damage ?? false,
    traffic: raw?.traffic ?? true,
    junction: raw?.junction ?? false,
    snowballs: raw?.snowballs ?? true,
    world: raw?.world ? sanitizeWorld(raw.world) : { ...DEFAULT_WORLD },
  };
}

let current: Settings = load();
setLang(current.lang);

export const getSettings = (): Settings => current;

export function updateSettings(patch: Partial<Settings>): Settings {
  current = { ...current, ...patch };
  setLang(current.lang);
  saveJSON(KEY, current);
  listeners.forEach((l) => l(current));
  return current;
}

export function onSettingsChange(l: Listener): void {
  listeners.push(l);
}
