import Foundation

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
