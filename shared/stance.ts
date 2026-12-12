// Pistol grip: palm and thumb hold the phone, the index finger on the screen is the
// trigger, and the top edge of the phone is the barrel, pointed at the TV (screen
// facing up or sideways, it doesn't matter).
//
// "Point to peek" decides up/ducked from where the barrel points: level (or above)
// = up and aiming; pointed down at the floor past `duckAt` degrees = ducked.
// Turning left/right to aim, or rolling the phone in your hand, never changes it.
// The iOS app implements the same rule in Swift (ios/HighriseRemote/Core/Stance.swift).

export const DEFAULT_DUCK_ANGLE = 40;
export const RAISE_MARGIN = 12; // come back above -(duckAt - this) to stand up again

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Degrees the top edge (device +y) points above the horizon, from world "up" in device coordinates. */
export function barrelElevation(up: Vec3): number {
  const l = Math.hypot(up.x, up.y, up.z) || 1;
  return (Math.asin(Math.max(-1, Math.min(1, up.y / l))) * 180) / Math.PI;
}

export class Stance {
  raised = false;
  /** how far the barrel points below level, degrees (0 when level or above) */
  away = 0;
  constructor(public duckAt = DEFAULT_DUCK_ANGLE) {}

  update(up: Vec3): boolean {
    const el = barrelElevation(up);
    if (!Number.isFinite(el)) return this.raised;
    this.away = Math.max(0, -el);
    this.raised = this.raised ? this.away < this.duckAt : this.away <= this.duckAt - RAISE_MARGIN;
    return this.raised;
  }
}

export function loadStance(): Stance {
  return new Stance(Number(localStorage.getItem("hh:duck")) || DEFAULT_DUCK_ANGLE);
}
export function saveStance(s: Stance) {
  localStorage.setItem("hh:duck", String(s.duckAt));
}
