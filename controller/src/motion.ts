// Gyro aiming.
//
// We integrate the gyroscope's rotation rate instead of reading absolute Euler
// angles: Euler angles hit gimbal lock exactly when a phone is held upright in
// portrait (beta ≈ 90°), which is how people hold a controller. The rotation rate
// (device frame) is projected onto the world "up" axis (yaw) and the horizontal
// "right" axis (pitch), so aiming works whether the phone is upright or flat.
// Aim is recentred on every press, which also cancels gyro drift.

type State = "off" | "on" | "denied" | "unavailable" | "insecure";

const YAW_RANGE = 22; // degrees of phone turn for full-scale aim
const PITCH_RANGE = 14;

export class MotionAim {
  state: State = "off";
  sensitivity = 1;
  onChange?: (s: State) => void;

  /** world up in device coords (z out of the screen), from deviceorientation */
  up = { x: 0, y: 1, z: 0 };
  /** true once an orientation sample has arrived (raise-to-peek needs it) */
  hasTilt = false;
  private yaw = 0; // accumulated degrees since recenter
  private pitch = 0;
  private lastT = 0;
  private gotSample = false;

  constructor() {
    if (typeof DeviceMotionEvent === "undefined") this.state = "unavailable";
    else if (!window.isSecureContext) this.state = "insecure";
    // Android/desktop: no permission prompt, so listen straight away.
    else if (typeof (DeviceMotionEvent as any).requestPermission !== "function") this.listen();
  }

  status(): string {
    switch (this.state) {
      case "on":
        return this.gotSample ? "Motion aim on. Turn the phone to aim." : "Motion aim on (waiting for sensor…). Dragging your finger also works.";
      case "denied":
        return "Motion permission denied. Drag your finger on the screen to aim.";
      case "unavailable":
        return "No motion sensor. Drag your finger on the screen to aim.";
      case "insecure":
        return "Motion aim needs HTTPS (run `npm run game:https`). Finger-drag works.";
      default:
        return "Tap to allow motion aim, or just drag your finger.";
    }
  }

  async ensurePermission() {
    if (this.state !== "off") return;
    const DM = DeviceMotionEvent as any;
    const DO = (window as any).DeviceOrientationEvent;
    try {
      if (typeof DM.requestPermission === "function") {
        const r = await DM.requestPermission();
        if (r !== "granted") return this.set("denied");
        if (typeof DO?.requestPermission === "function") await DO.requestPermission();
      }
      this.listen();
    } catch {
      this.set("denied");
    }
  }

  private listen() {
    window.addEventListener("deviceorientation", (e) => {
      if (e.beta == null || e.gamma == null) return;
      const b = (e.beta * Math.PI) / 180;
      const g = (e.gamma * Math.PI) / 180;
      this.up = { x: -Math.cos(b) * Math.sin(g), y: Math.sin(b), z: Math.cos(b) * Math.cos(g) };
      if (!this.hasTilt) {
        this.hasTilt = true;
        this.onChange?.(this.state);
      }
    });
    window.addEventListener("devicemotion", (e) => {
      const r = e.rotationRate;
      if (!r || r.alpha == null || r.beta == null || r.gamma == null) return;
      const now = performance.now();
      const dt = this.lastT ? Math.min(0.1, (now - this.lastT) / 1000) : 0;
      this.lastT = now;
      // angular velocity in device frame: beta about x, gamma about y, alpha about z (deg/s)
      const w = { x: r.beta, y: r.gamma, z: r.alpha };
      const u = this.up;
      const yawRate = w.x * u.x + w.y * u.y + w.z * u.z;
      const pitchRate = pitchRateOf(w, u);
      this.yaw += yawRate * dt;
      this.pitch += pitchRate * dt;
      if (!this.gotSample && (r.alpha || r.beta || r.gamma)) {
        this.gotSample = true;
        this.onChange?.(this.state);
      }
    });
    this.set("on");
  }

  private set(s: State) {
    this.state = s;
    this.onChange?.(s);
  }

  recenter() {
    this.yaw = 0;
    this.pitch = 0;
  }

  /** Aim offset in [-1,1]; +x right, +y up. */
  offset(): { x: number; y: number } {
    if (this.state !== "on") return { x: 0, y: 0 };
    const k = this.sensitivity;
    // turning left is a positive rotation about "up", so negate for +x = right
    return { x: (-this.yaw / YAW_RANGE) * k, y: (this.pitch / PITCH_RANGE) * k };
  }
}

type V = { x: number; y: number; z: number };
/**
 * How fast the aim tips up (+) or down, deg/s, whatever the grip. Two edges can be
 * "forward": the top edge (the barrel, in a pistol grip, screen up or turned on its side)
 * and the back camera (phone upright, screen facing you, portrait or landscape). Each
 * counts by how level it is, so the one pointing at the TV drives the aim and the one
 * pointing at the floor or sky drops out. With the phone on its side both are level and
 * either motion aims, so up/down works however it is held. Same maths in
 * ios/…/AimMath.swift.
 */
export function pitchRateOf(w: V, up: V): number {
  const l = Math.hypot(up.x, up.y, up.z) || 1;
  const u = { x: up.x / l, y: up.y / l, z: up.z / l };
  const term = (v: V) => {
    const d = v.x * u.x + v.y * u.y + v.z * u.z;
    const level = Math.sqrt(Math.max(0, 1 - d * d));
    // how fast the edge rises: (w × v) · up
    const c = { x: w.y * v.z - w.z * v.y, y: w.z * v.x - w.x * v.z, z: w.x * v.y - w.y * v.x };
    return level * (c.x * u.x + c.y * u.y + c.z * u.z);
  };
  return term({ x: 0, y: 1, z: 0 }) + term({ x: 0, y: 0, z: -1 });
}
