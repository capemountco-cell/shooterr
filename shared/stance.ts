// "Raise to peek": how upright the phone is decides whether your fighter is up or ducked.
//
// tilt = angle of the screen from lying flat (0° = flat on a table, screen up;
// 90° = upright in front of your face, like a camera viewfinder). Raised above
// `upAt`, ducked below `upAt - HYSTERESIS`, so small wobbles don't flicker.
// The iOS app implements the same rule in Swift (ios/HighriseRemote/Core/Stance.swift).

export const HYSTERESIS = 14;
export const DEFAULT_RAISE_ANGLE = 62;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Screen tilt in degrees from world "up" expressed in device coordinates (z out of the screen). */
export function screenTilt(up: Vec3): number {
  return (Math.atan2(Math.hypot(up.x, up.y), up.z) * 180) / Math.PI;
}

export class Stance {
  raised = false;
  tilt = 0;
  constructor(public upAt = DEFAULT_RAISE_ANGLE) {}

  update(up: Vec3): boolean {
    const t = screenTilt(up);
    if (!Number.isFinite(t)) return this.raised;
    this.tilt = t;
    // face-down (past ~160°) is "phone put away", not raised
    if (this.raised) this.raised = t > this.upAt - HYSTERESIS && t < 165;
    else this.raised = t >= this.upAt && t < 150;
    return this.raised;
  }
}
