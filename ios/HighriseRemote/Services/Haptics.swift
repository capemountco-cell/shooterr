import CoreHaptics
import UIKit

/// Plays the TV's vibration patterns with Core Haptics (falls back to UIKit
/// feedback generators on devices without a Taptic Engine).
@MainActor
final class Haptics {
    private var engine: CHHapticEngine?
    private let light = UIImpactFeedbackGenerator(style: .light)
    private let heavy = UIImpactFeedbackGenerator(style: .heavy)
    private let rigid = UIImpactFeedbackGenerator(style: .rigid)

    init() {
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return }
        let e = try? CHHapticEngine()
        e?.isAutoShutdownEnabled = true
        e?.resetHandler = { [weak e] in try? e?.start() }
        engine = e
    }

    /// navigator.vibrate()-style pattern: [on, off, on, …] in ms.
    func play(_ pattern: [Int]) {
        let pulses = HapticPattern.pulses(pattern)
        guard !pulses.isEmpty else { return }
        guard let engine else {
            heavy.impactOccurred()
            return
        }
        let events: [CHHapticEvent] = pulses.map { p in
            let intensity = CHHapticEventParameter(parameterID: .hapticIntensity, value: 1)
            let sharpness = CHHapticEventParameter(parameterID: .hapticSharpness, value: p.duration < 0.05 ? 0.9 : 0.5)
            if p.duration < 0.03 {
                return CHHapticEvent(eventType: .hapticTransient, parameters: [intensity, sharpness], relativeTime: p.start)
            }
            return CHHapticEvent(eventType: .hapticContinuous, parameters: [intensity, sharpness], relativeTime: p.start, duration: p.duration)
        }
        do {
            try engine.start()
            let player = try engine.makePlayer(with: CHHapticPattern(events: events, parameters: []))
            try player.start(atTime: CHHapticTimeImmediate)
        } catch {
            heavy.impactOccurred()
        }
    }

    func press() { light.impactOccurred() }
    func fire() { rigid.impactOccurred(intensity: 1) }
    func tap() { light.impactOccurred(intensity: 0.6) }
}
