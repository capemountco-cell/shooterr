import CoreMotion
import Foundation

/// Native gyro aim at 100 Hz. No permission prompt is needed for the gyroscope,
/// unlike Safari's DeviceMotion API.
@MainActor
final class MotionAim {
    enum State { case off, on, unavailable }

    private let manager = CMMotionManager()
    private var integrator = AimIntegrator()
    private var smoother = AimSmoother()
    private var smoothed = AimPoint.zero
    private var lastTimestamp: TimeInterval?
    private(set) var state: State = .off
    private(set) var gotSample = false
    /// World "up" in device coordinates (z out of the screen); drives raise-to-peek.
    private(set) var up = Vec3(x: 0, y: 1, z: 0)

    var sensitivity = 1.0

    func start() {
        guard state == .off else { return }
        guard manager.isDeviceMotionAvailable else {
            state = .unavailable
            return
        }
        manager.deviceMotionUpdateInterval = 1.0 / 100
        manager.startDeviceMotionUpdates(using: .xArbitraryZVertical, to: .main) { [weak self] motion, _ in
            guard let motion else { return }
            MainActor.assumeIsolated { self?.consume(motion) }
        }
        state = .on
    }

    func stop() {
        manager.stopDeviceMotionUpdates()
        if state == .on { state = .off }
        lastTimestamp = nil
    }

    private func consume(_ m: CMDeviceMotion) {
        let dt = lastTimestamp.map { m.timestamp - $0 } ?? 0
        lastTimestamp = m.timestamp
        let deg = 180 / Double.pi
        let rate = Vec3(x: m.rotationRate.x * deg, y: m.rotationRate.y * deg, z: m.rotationRate.z * deg)
        let up = Vec3(x: -m.gravity.x, y: -m.gravity.y, z: -m.gravity.z)
        integrator.integrate(rate: rate, up: up, dt: dt)
        integrator.limit(sensitivity: sensitivity)
        smoothed = smoother.update(integrator.offset(sensitivity: sensitivity), dt: dt)
        self.up = up
        gotSample = true
    }

    func recenter() {
        integrator.recenter()
        smoother.reset()
        smoothed = .zero
    }

    var offset: AimPoint {
        state == .on ? smoothed : .zero
    }
}
