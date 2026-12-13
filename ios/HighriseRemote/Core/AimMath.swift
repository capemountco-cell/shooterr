import Foundation

struct Vec3: Equatable {
    var x: Double
    var y: Double
    var z: Double

    static func dot(_ a: Vec3, _ b: Vec3) -> Double { a.x * b.x + a.y * b.y + a.z * b.z }
    static func cross(_ a: Vec3, _ b: Vec3) -> Vec3 {
        Vec3(x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x)
    }
    var length: Double { (x * x + y * y + z * z).squareRoot() }
    var normalized: Vec3 {
        let l = length
        return l > 1e-9 ? Vec3(x: x / l, y: y / l, z: z / l) : self
    }
}

struct AimPoint: Equatable {
    var x: Double
    var y: Double
    static let zero = AimPoint(x: 0, y: 0)
}

/// Gyro aiming, the same maths as the web controller (controller/src/motion.ts).
///
/// It integrates the gyroscope's rotation rate rather than reading absolute angles:
/// Euler angles hit gimbal lock exactly when a phone is held upright in portrait,
/// which is how people hold a controller. The rotation rate (device frame) is
/// projected onto world "up" (yaw) and the horizontal "right" axis (pitch), so
/// aiming works whether the phone is upright or flat. Recentred on every press,
/// which also cancels drift.
struct AimIntegrator {
    /// Degrees of phone turn for full-scale aim.
    static let yawRange = 22.0
    static let pitchRange = 14.0
    /// Larger gaps (app paused, sensor hiccup) are ignored rather than integrated.
    static let maxStep = 0.1

    private(set) var yaw = 0.0
    private(set) var pitch = 0.0

    /// - Parameters:
    ///   - rate: angular velocity in the device frame, degrees per second
    ///     (x = right edge axis, y = top edge axis, z = out of the screen).
    ///   - up: world up expressed in the device frame (minus gravity).
    mutating func integrate(rate w: Vec3, up rawUp: Vec3, dt rawDt: Double) {
        let dt = min(max(rawDt, 0), Self.maxStep)
        let u = rawUp.normalized
        let yawRate = Vec3.dot(w, u)
        let pitchRate = Vec3.dot(w, Self.pitchAxis(up: u))
        yaw += yawRate * dt
        pitch += pitchRate * dt
    }

    /// The horizontal axis that tips aim up and down. "Forward" is where the phone points:
    /// the top edge (the barrel, in a pistol grip, screen up or sideways), or out of the
    /// back camera when the phone is upright in portrait. Pitch is rotation about forward × up.
    static func pitchAxis(up u: Vec3) -> Vec3 {
        func flat(_ v: Vec3) -> Vec3 {
            let d = Vec3.dot(v, u)
            return Vec3(x: v.x - d * u.x, y: v.y - d * u.y, z: v.z - d * u.z)
        }
        var f = flat(Vec3(x: 0, y: 1, z: 0))
        if f.length < 0.5 { f = flat(Vec3(x: 0, y: 0, z: -1)) }
        return Vec3.cross(f, u).normalized
    }

    mutating func recenter() {
        yaw = 0
        pitch = 0
    }

    /// Stops the aim piling up past the edge of the window. Without this, turning 40°
    /// past the edge leaves the crosshair pinned there until you turn all 40° back;
    /// with it, reversing direction moves the aim straight away, like a mouse at the
    /// edge of a screen. Also soaks up gyro drift.
    mutating func limit(sensitivity k: Double) {
        let s = max(k, 0.01)
        yaw = min(max(yaw, -Self.yawRange / s), Self.yawRange / s)
        pitch = min(max(pitch, -Self.pitchRange / s), Self.pitchRange / s)
    }

    /// Aim offset; +x right, +y up. Not clamped.
    func offset(sensitivity k: Double) -> AimPoint {
        // turning left is a positive rotation about "up", so negate for +x = right
        AimPoint(x: -yaw / Self.yawRange * k, y: pitch / Self.pitchRange * k)
    }
}

/// Light low-pass on the aim so hand tremor in a one-handed grip doesn't shake the
/// crosshair. Fast moves still come through: the filter speeds up with the speed of
/// the move (a "1€ filter", simplified).
struct AimSmoother {
    /// Time constant when the hand is still, seconds.
    static let slowTau = 0.06
    /// Speed (full-scale units per second) at which smoothing is all but gone.
    static let fastSpeed = 3.0

    private(set) var value = AimPoint.zero
    private var primed = false

    mutating func update(_ target: AimPoint, dt rawDt: Double) -> AimPoint {
        let dt = min(max(rawDt, 0), 0.1)
        guard primed, dt > 0 else {
            primed = true
            value = target
            return value
        }
        let dx = target.x - value.x, dy = target.y - value.y
        let speed = (dx * dx + dy * dy).squareRoot() / dt
        let tau = Self.slowTau / (1 + speed / Self.fastSpeed * 4)
        let a = 1 - exp(-dt / tau)
        value = AimPoint(x: value.x + dx * a, y: value.y + dy * a)
        return value
    }

    mutating func reset() {
        primed = false
        value = .zero
    }
}

enum Aim {
    static func clamp(_ v: Double) -> Double { min(1, max(-1, v)) }
    static func round3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }

    /// Finger drag on the screen, scaled like the web controller.
    static func drag(dx: Double, dy: Double, width: Double) -> AimPoint {
        let w = max(1, min(width, 500)) * 0.4
        return AimPoint(x: dx / w, y: -dy / w)
    }

    /// Gyro + finger drag, clamped to [-1, 1] and rounded for the wire.
    static func combine(_ motion: AimPoint, _ drag: AimPoint) -> AimPoint {
        AimPoint(x: round3(clamp(motion.x + drag.x)), y: round3(clamp(motion.y + drag.y)))
    }
}

/// Decides when to send an input sample: on change (rate-capped, since Supabase
/// Realtime is metered per message), always on press/release, and every 500 ms as a
/// keepalive so the TV knows the phone is still there.
struct InputThrottle {
    static let keepalive = 0.5
    static let minGap = 1.0 / 30

    private(set) var lastHeld: Bool?
    private(set) var last = AimPoint.zero
    private(set) var lastAt = -Double.infinity

    mutating func shouldSend(held: Bool, aim: AimPoint, now: Double, force: Bool = false) -> Bool {
        let changed = held != lastHeld || abs(aim.x - last.x) > 0.002 || abs(aim.y - last.y) > 0.002
        if !force {
            if !changed && now - lastAt < Self.keepalive { return false }
            if now - lastAt < Self.minGap { return false }
        }
        lastHeld = held
        last = aim
        lastAt = now
        return true
    }
}

/// The TV sends vibration patterns in navigator.vibrate() form: [on, off, on, …] in ms.
enum HapticPattern {
    struct Pulse: Equatable {
        var start: Double // seconds
        var duration: Double
    }

    static func pulses(_ pattern: [Int]) -> [Pulse] {
        var tMs = 0
        var out: [Pulse] = []
        for (i, raw) in pattern.enumerated() {
            let ms = max(0, min(raw, 2000))
            if i % 2 == 0, ms > 0 { out.append(Pulse(start: Double(tMs) / 1000, duration: Double(ms) / 1000)) }
            tMs += ms
        }
        return out
    }
}
