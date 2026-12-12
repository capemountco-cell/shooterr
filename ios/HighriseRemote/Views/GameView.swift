import SwiftUI

struct GameView: View {
    @Environment(ControllerModel.self) private var model
    let view: CtrlView

    var body: some View {
        VStack(spacing: 8) {
            // HP
            ZStack {
                GeometryReader { g in
                    RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Theme.raised)
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .fill(view.hpFraction > 0.35 ? Theme.ok : Theme.danger)
                        .frame(width: g.size.width * view.hpFraction)
                        .animation(.easeOut(duration: 0.2), value: view.hpFraction)
                }
                Text("\(view.name) · \(max(0, Int(view.hp.rounded(.up)))) HP")
                    .font(.system(size: 15, weight: .heavy))
                    .foregroundStyle(Theme.ink)
                    .shadow(color: .black.opacity(0.5), radius: 1)
            }
            .frame(height: 28)
            .accessibilityElement(children: .combine)

            HStack {
                Text("Rounds \(view.myRounds)–\(view.theirRounds)")
                Spacer()
                if view.role == .shoot {
                    Text(String(repeating: "●", count: max(0, view.ammo)) + String(repeating: "○", count: max(0, 3 - view.ammo)))
                        .foregroundStyle(Theme.accent)
                        .accessibilityLabel("\(view.ammo) bullets")
                }
                Spacer()
                Text(view.timeLeft > 0 ? String(format: "%.1fs", view.timeLeft) : " ")
            }
            .font(.system(size: 19, weight: .heavy).monospacedDigit())
            .foregroundStyle(Theme.ink)

            Text(view.banner.isEmpty ? " " : view.banner)
                .font(.system(size: 21, weight: .black))
                .tracking(0.8)
                .foregroundStyle(Theme.ink)
                .frame(maxWidth: .infinity)
                .lineLimit(1)
                .minimumScaleFactor(0.6)

            if model.raiseActive {
                RaisePanel(role: view.role)
            } else {
                FireButton(role: view.role)
            }
        }
        .padding(.horizontal, 10)
        .padding(.bottom, 10)
        .contentShape(Rectangle())
        // The whole screen is the trigger: in a pistol grip the index finger lands
        // wherever it lands. Point to peek: touch-down fires. Trigger: press = peek/aim,
        // lift = fire.
        .gesture(
            DragGesture(minimumDistance: 0)
                .onChanged { v in
                    if !touching {
                        touching = true
                        model.press()
                    }
                    model.dragged(dx: v.translation.width, dy: v.translation.height, width: screenWidth)
                }
                .onEnded { _ in
                    touching = false
                    model.release()
                }
        )
        .background(GeometryReader { g in
            Color.clear
                .onAppear { screenWidth = g.size.width }
                .onChange(of: g.size.width) { _, w in screenWidth = w }
        })
    }

    @State private var screenWidth = 390.0

    @State private var touching = false
}

/// Raise-to-peek status: what you're doing and how upright the phone is.
struct RaisePanel: View {
    @Environment(ControllerModel.self) private var model
    let role: Role

    private var label: String {
        switch role {
        case .shoot: return model.held ? "TAP TO FIRE" : "POINT TO AIM"
        case .hide: return model.held ? "PEEKING!" : "DUCKED"
        case .wait: return "WAIT"
        }
    }

    private var hint: String {
        switch role {
        case .shoot: return model.held ? "move the phone to aim · point down to duck" : "point the top of your phone at the TV"
        case .hide: return model.held ? "point it down to duck" : "point it up to peek and bait a shot"
        case .wait: return ""
        }
    }

    private var fill: AnyShapeStyle {
        switch role {
        case .shoot:
            return AnyShapeStyle(RadialGradient(colors: [Theme.shootTop, Theme.shootBottom], center: UnitPoint(x: 0.5, y: 0.4), startRadius: 10, endRadius: 320))
        case .hide:
            return AnyShapeStyle(RadialGradient(colors: [Theme.hideTop, Theme.hideBottom], center: UnitPoint(x: 0.5, y: 0.4), startRadius: 10, endRadius: 320))
        case .wait:
            return AnyShapeStyle(Theme.raised)
        }
    }

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: Theme.radiusFire, style: .continuous).fill(fill)
            if role == .shoot && model.held {
                Crosshair(aim: model.aim)
            }
            VStack(spacing: 10) {
                Text(label)
                    .font(.system(size: 36, weight: .black))
                    .tracking(1.4)
                    .foregroundStyle(role == .wait ? Theme.muted : .white)
                    .minimumScaleFactor(0.6)
                    .lineLimit(1)
                Text(hint)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(.white.opacity(0.85))
                TiltMeter(away: model.tilt, duckAt: model.duckAngle, raised: model.raised)
                    .frame(height: 10)
                    .padding(.horizontal, 28)
                    .padding(.top, 6)
            }
            .padding(.horizontal, 16)
        }
        .brightness(model.held ? 0.12 : 0)
        .animation(.easeOut(duration: 0.08), value: model.held)
        .frame(minHeight: 180)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { model.tapFire() }
    }
}

/// How far the barrel points below level, with a mark at the duck angle.
struct TiltMeter: View {
    let away: Double
    let duckAt: Double
    let raised: Bool

    var body: some View {
        GeometryReader { g in
            let w = g.size.width
            ZStack(alignment: .leading) {
                Capsule().fill(.black.opacity(0.35))
                Capsule().fill(raised ? Theme.ok : Color.white.opacity(0.6))
                    .frame(width: w * min(1, max(0, away / 90)))
                Rectangle().fill(.white).frame(width: 3, height: g.size.height + 6)
                    .offset(x: w * duckAt / 90 - 1.5)
            }
        }
        .accessibilityHidden(true)
    }
}

/// Crosshair pad showing where the shot will go.
struct AimPadView: View {
    let aim: AimPoint
    let active: Bool

    var body: some View {
        GeometryReader { g in
            let w = g.size.width, h = g.size.height
            ZStack {
                RoundedRectangle(cornerRadius: Theme.radiusCard, style: .continuous)
                    .fill(RadialGradient(colors: [Color(hex: 0x232A38), Color(hex: 0x1A1F29)], center: .center, startRadius: 0, endRadius: max(w, h) * 0.6))
                RoundedRectangle(cornerRadius: Theme.radiusCard, style: .continuous)
                    .stroke(Theme.stroke, lineWidth: 2)
                Path { p in
                    p.move(to: CGPoint(x: w / 2, y: h * 0.08))
                    p.addLine(to: CGPoint(x: w / 2, y: h * 0.92))
                    p.move(to: CGPoint(x: w * 0.08, y: h / 2))
                    p.addLine(to: CGPoint(x: w * 0.92, y: h / 2))
                }
                .stroke(Color(hex: 0x394256), lineWidth: 1)
                Circle()
                    .fill(Theme.accent)
                    .frame(width: 16, height: 16)
                    .shadow(color: Theme.accent, radius: 8)
                    .position(x: w * (0.5 + aim.x * 0.45), y: h * (0.5 - aim.y * 0.45))
                    .opacity(active ? 1 : 0.4)
            }
        }
        .accessibilityHidden(true)
    }
}

/// Trigger status: the whole screen is pressed to peek / aim and lifted to fire.
struct FireButton: View {
    @Environment(ControllerModel.self) private var model
    let role: Role

    private var label: String {
        switch role {
        case .shoot: return model.held ? "LIFT TO FIRE" : "PRESS TO AIM"
        case .hide: return model.held ? "PEEKING!" : "PRESS TO PEEK"
        case .wait: return "WAIT"
        }
    }

    private var fill: AnyShapeStyle {
        switch role {
        case .shoot:
            return AnyShapeStyle(RadialGradient(colors: [Theme.shootTop, Theme.shootBottom], center: UnitPoint(x: 0.5, y: 0.4), startRadius: 10, endRadius: 320))
        case .hide:
            return AnyShapeStyle(RadialGradient(colors: [Theme.hideTop, Theme.hideBottom], center: UnitPoint(x: 0.5, y: 0.4), startRadius: 10, endRadius: 320))
        case .wait:
            return AnyShapeStyle(Theme.raised)
        }
    }

    var body: some View {
        GeometryReader { g in
            ZStack {
                // chunky inset edge: at the bottom at rest, at the top while pressed
                RoundedRectangle(cornerRadius: Theme.radiusFire, style: .continuous)
                    .fill(fill)
                    .overlay(alignment: model.held ? .top : .bottom) {
                        Rectangle().fill(.black.opacity(model.held ? 0.3 : 0.25)).frame(height: model.held ? 6 : 8)
                    }
                    .clipShape(RoundedRectangle(cornerRadius: Theme.radiusFire, style: .continuous))
                // where the shot will go, drawn inside the giant trigger
                if role == .shoot {
                    Crosshair(aim: model.aim)
                }
                Text(label)
                    .font(.system(size: 36, weight: .black))
                    .tracking(1.4)
                    .foregroundStyle(role == .wait ? Theme.muted : .white)
                    .shadow(color: .black.opacity(0.25), radius: 2, y: 2)
                    .minimumScaleFactor(0.6)
                    .lineLimit(1)
                    .padding(.horizontal, 16)
            }
            .brightness(model.held ? 0.12 : 0)
            .scaleEffect(model.held ? 0.97 : 1)
            .animation(.easeOut(duration: 0.08), value: model.held)
            .accessibilityElement()
            .accessibilityLabel(label)
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { model.press(); model.release() }
        }
        .frame(minHeight: 180)
    }
}

/// Aim crosshair and dot, drawn over the fire button.
struct Crosshair: View {
    let aim: AimPoint

    var body: some View {
        GeometryReader { g in
            let w = g.size.width, h = g.size.height
            ZStack {
                Path { p in
                    p.move(to: CGPoint(x: w / 2, y: h * 0.06))
                    p.addLine(to: CGPoint(x: w / 2, y: h * 0.94))
                    p.move(to: CGPoint(x: w * 0.06, y: h / 2))
                    p.addLine(to: CGPoint(x: w * 0.94, y: h / 2))
                }
                .stroke(.white.opacity(0.25), lineWidth: 1)
                Circle()
                    .fill(.white)
                    .frame(width: 22, height: 22)
                    .shadow(color: .white, radius: 8)
                    .position(x: w * (0.5 + max(-1, min(1, aim.x)) * 0.45), y: h * (0.5 - max(-1, min(1, aim.y)) * 0.45))
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
