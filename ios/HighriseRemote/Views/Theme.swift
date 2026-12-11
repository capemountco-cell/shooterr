import SwiftUI

/// Design tokens shared with the web controller (controller/src/style.css).
enum Theme {
    static let bg = Color(hex: 0x12151C)
    static let panel = Color(hex: 0x1D222D)
    static let raised = Color(hex: 0x2B3242)
    static let stroke = Color(hex: 0x2C3343)
    static let ink = Color(hex: 0xF2F4F8)
    static let muted = Color(hex: 0x8C95A8)
    static let accent = Color(hex: 0xFFB020)
    static let accentInk = Color(hex: 0x1A1200)
    static let danger = Color(hex: 0xFF3B3B)
    static let ok = Color(hex: 0x34D27B)
    static let shootTop = Color(hex: 0xFF6B5C)
    static let shootBottom = Color(hex: 0xC92A1F)
    static let hideTop = Color(hex: 0x4FA3FF)
    static let hideBottom = Color(hex: 0x1F5FC9)

    static let radiusField: CGFloat = 12
    static let radiusButton: CGFloat = 14
    static let radiusCard: CGFloat = 16
    static let radiusFire: CGFloat = 28
}

extension Color {
    init(hex: UInt32) {
        self.init(
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255
        )
    }

    /// "#ff8a1f" → Color; nil if it doesn't parse.
    init?(css: String) {
        var s = css.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6, let v = UInt32(s, radix: 16) else { return nil }
        self.init(hex: v)
    }
}

/// Chunky full-width button, as on the web controller.
struct GameButtonStyle: ButtonStyle {
    enum Kind { case primary, secondary }
    var kind: Kind = .secondary
    var fontSize: CGFloat = 18

    func makeBody(configuration: Configuration) -> some View {
        Wrapper(configuration: configuration, kind: kind, fontSize: fontSize)
    }

    private struct Wrapper: View {
        let configuration: Configuration
        let kind: Kind
        let fontSize: CGFloat
        @Environment(\.isEnabled) private var enabled

        var body: some View {
            configuration.label
                .font(.system(size: fontSize, weight: .bold))
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, minHeight: 52)
                .padding(.horizontal, 6)
                .foregroundStyle(kind == .primary ? Theme.accentInk : Theme.ink)
                .background(kind == .primary ? Theme.accent : Theme.raised, in: RoundedRectangle(cornerRadius: Theme.radiusButton, style: .continuous))
                .opacity(enabled ? 1 : 0.45)
                .scaleEffect(configuration.isPressed ? 0.97 : 1)
                .animation(.easeOut(duration: 0.08), value: configuration.isPressed)
        }
    }
}

struct Card<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        content
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.panel, in: RoundedRectangle(cornerRadius: Theme.radiusCard, style: .continuous))
    }
}

struct FieldStyle: ViewModifier {
    var size: CGFloat = 24
    func body(content: Content) -> some View {
        content
            .font(.system(size: size, weight: .semibold))
            .foregroundStyle(Theme.ink)
            .padding(.horizontal, 14)
            .frame(minHeight: 56)
            .background(Theme.panel, in: RoundedRectangle(cornerRadius: Theme.radiusField, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Theme.radiusField, style: .continuous).stroke(Theme.stroke, lineWidth: 2))
    }
}
