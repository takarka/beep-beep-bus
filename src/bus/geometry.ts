import type { BusDesign } from './design';

/**
 * Pure bus layout maths (no Phaser). Coordinates are local to the bus:
 * x = 0 is the middle of the bus, y = 0 is the road (wheels touch it), up is negative.
 * The bus faces right (+x), driving left → right; doors are on the visible side.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BusLayout {
  backX: number;
  frontX: number;
  /** Front of the passenger box. */
  boxFrontX: number;
  bottom: number;
  top: number;
  height: number;
  /** The accordion between the two sections of the articulated ("bendy") bus. */
  joint: { x0: number; x1: number } | null;
  wheelR: number;
  wheelXs: number[];
  doors: Rect[];
  windows: Rect[];
  windshield: Rect;
  routeSign: Rect;
  numberBadge: { x: number; y: number; r: number };
  headlight: { x: number; y: number };
  taillight: { x: number; y: number };
  /** The end of the exhaust pipe, under the back of the bus: smoke (and the nitro flame) come out here. */
  exhaust: { x: number; y: number };
}

export const BODY_SIZE = {
  city: { L: 480, H: 190 },
  bendy: { L: 800, H: 190 },
  /** A retro two-tone van (like the 1960s Volkswagen Transporter): short, tall, round. */
  van: { L: 340, H: 172 },
  /** A tall two-storey bus: a lower deck with the doors and an upper deck with its own windows. */
  double: { L: 500, H: 285 },
  /** The GAZelle minibus: a tall box with a short nose (the cab stands behind the engine), a sliding side door. */
  gazelle: { L: 470, H: 160 },
} as const;

/** How big each body is drawn on the road, so the long bus doesn't hide the street ahead. */
export const DRIVE_SCALE = { city: 0.8, bendy: 0.62, van: 0.85, double: 0.64, gazelle: 0.8 } as const;

export const WHEEL_RADIUS = { classic: 36, sport: 36, big: 46, retro: 38 } as const;

export const DOOR_W = 62;
const VAN_DOOR_W = 52;
const GAP = 12;
const WIN_GAP = 8;
const WIN_TARGET_W = 84;
const VAN_WIN_TARGET_W = 56;
const JOINT_W = 48;
/** Distance from the back of the bus to the start of the accordion. */
const JOINT_AT = 360;

function splitWindows(a: number, b: number, y: number, h: number, out: Rect[], target = WIN_TARGET_W): void {
  const span = b - a;
  if (span < 36) return;
  const n = Math.max(1, Math.round(span / target));
  const w = (span - (n - 1) * WIN_GAP) / n;
  for (let i = 0; i < n; i++) out.push({ x: a + i * (w + WIN_GAP), y, w, h });
}

export function computeLayout(d: Pick<BusDesign, 'body' | 'doors' | 'wheels'>): BusLayout {
  const { L, H } = BODY_SIZE[d.body];
  const r = WHEEL_RADIUS[d.wheels];
  const double = d.body === 'double';
  const gaz = d.body === 'gazelle';
  const van = d.body === 'van';
  const bendy = d.body === 'bendy';

  const backX = -L / 2;
  const frontX = L / 2;
  // The Gazelle: the roof ends above the cab, then a raked windscreen and a short sloping bonnet (see gazelleOutline).
  const boxFrontX = gaz ? frontX - 60 : frontX;
  const bottom = -Math.round(r * 0.6);
  const top = bottom - H;
  const joint = bendy ? { x0: backX + JOINT_AT, x1: backX + JOINT_AT + JOINT_W } : null;

  // Wheels: the articulated bus has a middle axle just behind the front section's doors.
  const rearWheel = gaz ? backX + 120 : backX + 82;
  const frontWheel = van ? frontX - 76 : gaz ? frontX - 74 : frontX - 140;
  const wheelXs = [rearWheel];
  if (joint) wheelXs.push(joint.x1 + 70);
  wheelXs.push(frontWheel);
  const rearWheelEdge = rearWheel + r;

  // Doors: the front door is always right behind the windshield, others fill the middle.
  // (The van's cab door sits above the front wheel, like on the real thing; it has a sliding door behind it.)
  const small = van || gaz; // the short bodies have a cab door and one sliding door
  const doorW = small ? VAN_DOOR_W : DOOR_W;
  const doorTop = top + (van ? 26 : gaz ? 14 : double ? 130 : 38);
  const doorBottom = bottom - 4;
  const doorH = doorBottom - doorTop;
  const frontDoorX = boxFrontX - (gaz ? 6 : 26) - doorW;
  const slot = (a: number, b: number): Rect => ({ x: (a + b) / 2 - doorW / 2, y: doorTop, w: doorW, h: doorH });

  const doors: Rect[] = [];
  if (joint) {
    // Rear section, then front section (between the middle and front axles).
    // (four doors: two in each section)
    if (d.doors === 4) {
      const a = rearWheelEdge + GAP;
      const b = joint.x0 - GAP;
      // one right behind the rear wheel, the other at the accordion
      doors.push({ x: a, y: doorTop, w: doorW, h: doorH }, { x: b - doorW, y: doorTop, w: doorW, h: doorH });
    } else if (d.doors >= 2) doors.push(slot(rearWheelEdge + GAP, joint.x0 - GAP));
    if (d.doors >= 3) doors.push(slot(wheelXs[1]! + r + 4, frontWheel - r - 4));
  } else if (gaz) {
    // The Gazelle (after a side photo of the real one): the cab door for the driver and his mate, and behind it
    // ONE wide passenger door that slides back along the body. The number of doors chosen in the factory does not matter.
    doors.push({ x: frontX - 286, y: doorTop, w: 113, h: doorH });
    doors.push({ x: frontX - 170, y: doorTop, w: 91, h: doorH });
  } else if (small) {
    // A short van: the sliding door between the wheels (the third door setting is the same as two).
    if (d.doors >= 2) doors.push(slot(rearWheelEdge + GAP, frontWheel - r - GAP));
  } else {
    const regionStart = rearWheelEdge + GAP;
    const regionEnd = frontWheel - r - GAP;
    if (d.doors === 3) {
      doors.push({ x: regionStart, y: doorTop, w: DOOR_W, h: doorH });
      const a = regionStart + DOOR_W + GAP;
      doors.push({ x: (a + regionEnd) / 2 - DOOR_W / 2, y: doorTop, w: DOOR_W, h: doorH });
    } else if (d.doors === 2) {
      doors.push({ x: (regionStart + regionEnd) / 2 - DOOR_W / 2, y: doorTop, w: DOOR_W, h: doorH });
    }
  }
  if (!gaz) doors.push({ x: frontDoorX, y: doorTop, w: doorW, h: doorH });

  // Windows fill the gaps between doors (and the accordion).
  const numberPanelW = small ? 50 : 70;
  const winTop = top + (van ? 26 : gaz ? 26 : double ? 150 : 40);
  const winH = gaz ? 50 : small ? Math.round(H * 0.36) : double ? 56 : Math.round(H * 0.42);
  const windows: Rect[] = [];
  const obstacles = doors.map((door) => ({ x0: door.x, x1: door.x + door.w }));
  if (joint) obstacles.push(joint);
  obstacles.sort((p, q) => p.x0 - q.x0);
  let cursor = backX + numberPanelW;
  if (gaz) {
    // two side windows behind the sliding door: a short one at the back and a long one (the doors have their own glass)
    windows.push({ x: backX + 20, y: winTop, w: 54, h: winH }, { x: backX + 87, y: winTop, w: 89, h: winH });
  } else
    for (const o of obstacles) {
      splitWindows(cursor, o.x0 - WIN_GAP, winTop, winH, windows, small ? VAN_WIN_TARGET_W : WIN_TARGET_W);
      cursor = o.x1 + WIN_GAP;
    }

  // The upper deck of the double-decker has a row of windows of its own, all along the bus.
  if (double) splitWindows(backX + 24, boxFrontX - 26, top + 38, 54, windows, 66);

  const shieldTop = top + (van ? 14 : gaz ? 16 : double ? 136 : 18);
  const windshield: Rect = gaz ? { x: frontX - 123, y: top + 16, w: 40, h: H - 116 } : { x: boxFrontX - 22, y: shieldTop, w: 16, h: winTop + winH + 12 - shieldTop };
  const routeSign: Rect = van ? { x: boxFrontX - 120, y: top + 6, w: 76, h: 18 } : gaz ? { x: backX + 90, y: top + 6, w: 70, h: 16 } : double ? { x: boxFrontX - 150, y: top + 10, w: 110, h: 20 } : { x: boxFrontX - 196, y: top + 8, w: 150, h: 24 };
  const numberBadge = gaz ? { x: backX + 30, y: bottom - 58, r: 18 } : small ? { x: backX + 30, y: winTop + winH / 2, r: 20 } : { x: backX + 38, y: winTop + winH / 2, r: 26 };

  return {
    backX,
    frontX,
    boxFrontX,
    bottom,
    top,
    height: H,
    joint,
    wheelR: r,
    wheelXs,
    doors,
    windows,
    windshield,
    routeSign,
    numberBadge,
    headlight: { x: gaz ? frontX - 9 : frontX - 14, y: gaz ? bottom - 46 : bottom - 34 },
    taillight: { x: backX + 8, y: bottom - 36 },
    exhaust: { x: backX - 8, y: bottom - 4 },
  };
}

/**
 * The side silhouette of the Gazelle (facing right), traced from a side photo of the real minibus: a long flat
 * roof, a vertical rear, the roof's rounded front corner above the cab, a raked windscreen down to a short bonnet
 * that slopes gently to a rounded front face, and the bumper. Points in bus-local coordinates.
 */
export function gazelleOutline(L: BusLayout): Array<{ x: number; y: number }> {
  const f = L.frontX;
  const b = L.bottom;
  const t = L.top;
  return [
    { x: L.backX + 10, y: b },
    { x: L.backX, y: b - 14 },
    { x: L.backX, y: t + 12 },
    { x: L.backX + 10, y: t },
    { x: f - 136, y: t },
    { x: f - 124, y: t + 3 },
    { x: f - 117, y: t + 12 },
    { x: f - 76, y: b - 99 }, // the bottom of the windscreen
    { x: f - 40, y: b - 80 },
    { x: f - 9, y: b - 62 },
    { x: f - 2, y: b - 54 },
    { x: f, y: b - 44 },
    { x: f, y: b - 10 },
    { x: f - 6, y: b },
  ];
}
