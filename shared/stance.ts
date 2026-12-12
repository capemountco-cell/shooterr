// "Raise to peek": how you hold the phone decides whether your fighter is up or ducked.
//
// The phone is held like a gun: level, pointed at the screen (portrait or landscape,
// screen facing up). That's the default "aim pose". Point it down at the floor
// (low ready) and you duck; bring it back up to aim. Players who prefer another
// grip (e.g. upright like a camera) record their own aim pose.
//
// We compare world "up" in device coordinates (z out of the screen) with the aim
// pose's: the angle between them is how far you've lowered the phone. Turning
// left/right (aiming) doesn't change it, so aiming never ducks you.
// The iOS app implements the same rule in Swift (ios/HighriseRemote/Core/Stance.swift).

export const DEFAULT_DUCK_ANGLE = 40; // lower the phone this far from the aim pose to duck
export const RAISE_MARGIN = 12; // come back within (duck angle - this) to stand up again
/** Gun grip: screen facing up, phone level. */
export const GUN_POSE: Vec3 = { x: 0, y: 0, z: 1 };

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};

/** Degrees between two "up" vectors. */
export function angleBetween(a: Vec3, b: Vec3): number {
  const p = norm(a);
  const q = norm(b);
  const d = Math.max(-1, Math.min(1, p.x * q.x + p.y * q.y + p.z * q.z));
  return (Math.acos(d) * 180) / Math.PI;
}

export class Stance {
  raised = false;
  /** how far the phone is from the aim pose, degrees */
  away = 0;
  pose: Vec3;
  constructor(
    public duckAt = DEFAULT_DUCK_ANGLE,
    pose: Vec3 = GUN_POSE,
  ) {
    this.pose = norm(pose);
  }

  update(up: Vec3): boolean {
    const a = angleBetween(up, this.pose);
    if (!Number.isFinite(a)) return this.raised;
    this.away = a;
    this.raised = this.raised ? a < this.duckAt : a <= this.duckAt - RAISE_MARGIN;
    return this.raised;
  }

  setPose(up: Vec3) {
    this.pose = norm(up);
  }
}

/** Saved settings shared by the web controller and the online page. */
export function loadStance(): Stance {
  const duck = Number(localStorage.getItem("hh:duck")) || DEFAULT_DUCK_ANGLE;
  let pose = GUN_POSE;
  try {
    const p = JSON.parse(localStorage.getItem("hh:pose") ?? "null");
    if (p && [p.x, p.y, p.z].every((n: unknown) => typeof n === "number" && Number.isFinite(n))) pose = p;
  } catch {
    /* default */
  }
  return new Stance(duck, pose);
}
export function saveStance(s: Stance) {
  localStorage.setItem("hh:duck", String(s.duckAt));
  localStorage.setItem("hh:pose", JSON.stringify(s.pose));
}
