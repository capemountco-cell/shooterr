import Foundation

/// "Point to peek": how you hold the phone decides whether your fighter is up or ducked.
/// Same rule as shared/stance.ts on the web.
///
/// The default aim pose is a gun grip: phone level, screen facing up, pointed at the TV
/// (portrait or landscape). Point it down at the floor and you duck; bring it back to aim.
/// Players with another grip record their own pose. We compare world "up" in device
/// coordinates with the pose's: turning left/right to aim doesn't change that angle.
struct StanceDetector: Equatable {
    static let defaultDuckAngle = 40.0
    static let raiseMargin = 12.0
    static let gunPose = Vec3(x: 0, y: 0, z: 1)

    var duckAt: Double
    private(set) var pose: Vec3
    private(set) var raised = false
    /// How far the phone is from the aim pose, degrees.
    private(set) var away = 0.0

    init(duckAt: Double = StanceDetector.defaultDuckAngle, pose: Vec3 = StanceDetector.gunPose) {
        self.duckAt = duckAt
        self.pose = pose.normalized
    }

    static func angle(_ a: Vec3, _ b: Vec3) -> Double {
        let d = max(-1, min(1, Vec3.dot(a.normalized, b.normalized)))
        return acos(d) * 180 / .pi
    }

    @discardableResult
    mutating func update(up: Vec3) -> Bool {
        let a = Self.angle(up, pose)
        guard a.isFinite else { return raised }
        away = a
        raised = raised ? a < duckAt : a <= duckAt - Self.raiseMargin
        return raised
    }

    mutating func setPose(_ up: Vec3) {
        pose = up.normalized
    }
}
