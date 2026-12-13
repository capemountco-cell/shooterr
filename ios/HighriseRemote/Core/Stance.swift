import Foundation

/// How the phone is played.
enum ControlMode: String, CaseIterable, Identifiable {
    /// Hold it like a gun: turn the phone to aim, FIRE shoots, DUCK takes cover.
    case gun
    /// Whole screen is the trigger: press to peek and aim, lift to fire.
    case trigger
    /// Point the barrel at the TV to stand, at the floor to duck, tap to fire.
    case point

    var id: String { rawValue }
    var label: String {
        switch self {
        case .gun: return "Gun"
        case .trigger: return "Trigger"
        case .point: return "Point to peek"
        }
    }
}

/// Gun controls: when a tap on FIRE may actually shoot. The TV only fires a release that
/// follows at least MIN_AIM_TIME (0.15 s) of aiming, and only lets you aim again
/// REPEEK_COOLDOWN (0.22 s) after a shot, so the phone waits out both, with a margin
/// for network jitter, and keeps an early tap queued instead of dropping it.
struct GunTrigger: Equatable {
    static let minAim = 0.22
    static let afterShot = 0.28

    private(set) var pending = false
    /// When the player last stood up (aiming), on the phone's clock; nil while down.
    private(set) var upSince: Double?
    private(set) var blockedUntil = 0.0

    /// Whether the player should be up (held) given they want to be standing.
    func wantsUp(standing: Bool, now: Double) -> Bool {
        standing && now >= blockedUntil
    }

    mutating func setUp(_ up: Bool, now: Double) {
        if up { if upSince == nil { upSince = now } } else { upSince = nil }
    }

    /// Ask to fire. Returns true if the shot goes now.
    mutating func pull(now: Double) -> Bool {
        pending = true
        return poll(now: now)
    }

    /// Call every frame: true when a queued shot should go now.
    mutating func poll(now: Double) -> Bool {
        guard pending, let since = upSince, now - since >= Self.minAim else { return false }
        pending = false
        upSince = nil
        blockedUntil = now + Self.afterShot
        return true
    }

    mutating func cancel() {
        pending = false
    }
}

/// Pistol grip: palm and thumb hold the phone, the index finger on the screen is the
/// trigger, and the top edge is the barrel, pointed at the TV (screen up or sideways).
///
/// "Point to peek" decides up/ducked from where the barrel points: level or above = up and
/// aiming; pointed down at the floor past `duckAt` degrees = ducked. Turning to aim or
/// rolling the phone in your hand never changes it. Same rule as shared/stance.ts.
struct StanceDetector: Equatable {
    static let defaultDuckAngle = 40.0
    static let raiseMargin = 12.0

    var duckAt: Double
    private(set) var raised = false
    /// How far the barrel points below level, degrees (0 when level or above).
    private(set) var away = 0.0

    init(duckAt: Double = StanceDetector.defaultDuckAngle) {
        self.duckAt = duckAt
    }

    /// Degrees the top edge (device +y) points above the horizon.
    static func barrelElevation(up: Vec3) -> Double {
        let l = up.length
        guard l > 1e-9 else { return .nan }
        return asin(max(-1, min(1, up.y / l))) * 180 / .pi
    }

    @discardableResult
    mutating func update(up: Vec3) -> Bool {
        let el = Self.barrelElevation(up: up)
        guard el.isFinite else { return raised }
        away = max(0, -el)
        raised = raised ? away < duckAt : away <= duckAt - Self.raiseMargin
        return raised
    }
}
