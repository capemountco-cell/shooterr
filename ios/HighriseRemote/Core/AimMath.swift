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
        let pitchRate = Self.pitchRate(w, up: u)
        yaw += yawRate * dt
        pitch += pitchRate * dt
    }

    /// How fast the aim tips up (+) or down, whatever the grip. Two edges can be "forward":
    /// the top edge (the barrel, in a pistol grip, screen up or on its side) and the back
    /// camera (phone upright, screen facing you). Each counts by how level it is, so the one
    /// pointing at the TV drives the aim; with the phone on its side both are level and
    /// either motion aims. Same maths as controller/src/motion.ts.
    static func pitchRate(_ w: Vec3, up u: Vec3) -> Double {
        func term(_ v: Vec3) -> Double {
            let d = Vec3.dot(v, u)
            let level = (max(0, 1 - d * d)).squareRoot()
            return level * Vec3.dot(Vec3.cross(w, v), u)
        }
        return term(Vec3(x: 0, y: 1, z: 0)) + term(Vec3(x: 0, y: 0, z: -1))
    }

    mutating func recenter() {
        yaw = 0
        pitch = 0
    }

    /// Aim offset; +x right, +y up. Not clamped.
    func offset(sensitivity k: Double) -> AimPoint {
        // turning left is a positive rotation about "up", so negate for +x = right
        AimPoint(x: -yaw / Self.yawRange * k, y: pitch / Self.pitchRange * k)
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
