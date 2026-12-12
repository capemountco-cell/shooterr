import Foundation

/// "Raise to peek": how upright the phone is decides whether your fighter is up or ducked.
/// Same rule as shared/stance.ts on the web.
///
/// tilt = angle of the screen from lying flat (0° = flat, screen up; 90° = upright in
/// front of your face like a camera viewfinder). Raised at `upAt` or more, ducked below
/// `upAt - hysteresis`, so small wobbles don't flicker.
struct StanceDetector: Equatable {
    static let hysteresis = 14.0
    static let defaultRaiseAngle = 62.0

    var upAt: Double
    private(set) var raised = false
    private(set) var tilt = 0.0

    init(upAt: Double = StanceDetector.defaultRaiseAngle) {
        self.upAt = upAt
    }

    /// Screen tilt in degrees from world "up" in device coordinates (z out of the screen).
    static func screenTilt(_ up: Vec3) -> Double {
        atan2((up.x * up.x + up.y * up.y).squareRoot(), up.z) * 180 / .pi
    }

    @discardableResult
    mutating func update(up: Vec3) -> Bool {
        let t = Self.screenTilt(up)
        guard t.isFinite else { return raised }
        tilt = t
        // face-down (past ~160°) is "phone put away", not raised
        if raised {
            raised = t > upAt - Self.hysteresis && t < 165
        } else {
            raised = t >= upAt && t < 150
        }
        return raised
    }
}
