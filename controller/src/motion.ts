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
      const ax = pitchAxis(u);
      const pitchRate = w.x * ax.x + w.y * ax.y + w.z * ax.z;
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
 * The horizontal axis that tips your aim up and down. "Forward" is where the phone
 * points: the top edge (the barrel, in a pistol grip, screen up or sideways), or out
 * of the back camera when the phone is upright in portrait. Pitch is rotation about
 * forward × up. Same maths in ios/…/AimMath.swift.
 */
export function pitchAxis(u: V): V {
  const flat = (v: V): V => {
    const d = v.x * u.x + v.y * u.y + v.z * u.z;
    return { x: v.x - d * u.x, y: v.y - d * u.y, z: v.z - d * u.z };
  };
  let f = flat({ x: 0, y: 1, z: 0 });
  if (Math.hypot(f.x, f.y, f.z) < 0.5) f = flat({ x: 0, y: 0, z: -1 });
  const a = { x: f.y * u.z - f.z * u.y, y: f.z * u.x - f.x * u.z, z: f.x * u.y - f.y * u.x };
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}
