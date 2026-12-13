import SwiftUI

struct LobbyView: View {
    @Environment(ControllerModel.self) private var model
    let session: RoomSession

    private var view: CtrlView? { session.view }
    private var slot: Int { session.slot ?? 0 }
    private var isHost: Bool { view?.host ?? (slot == 0) }
    private var meColor: Color { view.flatMap { Color(css: $0.color) } ?? Color(hex: 0xFF5A4E) }

    var body: some View {
        @Bindable var model = model
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Card {
                    HStack(spacing: 14) {
                        Image(slot == 0 ? "portrait-a" : "portrait-b")
                            .resizable()
                            .scaledToFill()
                            .frame(width: 72, height: 72)
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(meColor, lineWidth: 3))
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(view?.name ?? "P\(slot + 1)")
                                .font(.system(size: 24, weight: .heavy))
                                .foregroundStyle(Theme.ink)
                            Text(session.tvUp ? "Player \(slot + 1) · connected" : "TV disconnected…")
                                .font(.system(size: 15))
                                .foregroundStyle(session.tvUp ? Theme.muted : Theme.danger)
                        }
                    }
                }

                if isHost {
                    Text("Pick a mode").font(.system(size: 15)).foregroundStyle(Theme.muted)
                    Button(view?.canStart1v1 == true ? "1 v 1 · start" : "1 v 1 · waiting for P2 to join") {
                        model.start1v1()
                    }
                    .buttonStyle(GameButtonStyle(kind: .primary))
                    .disabled(view?.canStart1v1 != true)

                    HStack(spacing: 8) {
                        ForEach(Difficulty.allCases) { d in
                            Button("Bot · \(d.label)") { model.startBot(d) }
                                .buttonStyle(GameButtonStyle(fontSize: 15))
                        }
                    }
                } else {
                    Text("Waiting for P1 to pick a mode…")
                        .font(.system(size: 16))
                        .foregroundStyle(Theme.muted)
                        .frame(maxWidth: .infinity, alignment: .center)
                        .padding(.vertical, 8)
                }

                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Controls").font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.ink)
                        Picker("Controls", selection: $model.controls) {
                            ForEach(ControlMode.allCases) { m in
                                Text(m.label).tag(m)
                            }
                        }
                        .pickerStyle(.segmented)
                        if model.controls == .gun {
                            Text("Hold your phone like a gun, top edge pointed at the TV. Turn and tilt it to aim: left, right, up and down. Tap FIRE to shoot. Tap DUCK to stop shooting and take cover; FIRE stands you back up. On their turn, PEEK to bait a shot.")
                                .font(.system(size: 13))
                                .foregroundStyle(Theme.muted)
                        } else if model.raiseMode {
                            Text(model.motionOn
                                ? "Hold your phone like a pistol, top edge pointed at the TV, to stand up and aim. Point it at the floor to duck. Tap the screen to fire."
                                : "No motion sensor found, so the trigger is used.")
                                .font(.system(size: 13))
                                .foregroundStyle(Theme.muted)
                            HStack {
                                Text("Point down to duck").font(.system(size: 14)).foregroundStyle(Theme.ink)
                                Spacer()
                                Text("\(Int(model.duckAngle))° · now \(model.raised ? "aiming" : "ducked")")
                                    .font(.system(size: 14).monospacedDigit())
                                    .foregroundStyle(model.raised ? Theme.ok : Theme.muted)
                            }
                            Slider(value: $model.duckAngle, in: 20...70, step: 2)
                                .accessibilityLabel("How far to point down to duck")
                            TiltMeter(away: model.tilt, duckAt: model.duckAngle, raised: model.raised)
                                .frame(height: 10)
                        } else {
                            Text("Hold your phone like a pistol: thumb and palm hold it, top edge pointed at the TV, index finger on the screen is the trigger. Press anywhere to peek; while shooting, move the phone to aim and lift your finger to fire.")
                                .font(.system(size: 13))
                                .foregroundStyle(Theme.muted)
                        }
                    }
                }

                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(spacing: 8) {
                            Image(systemName: model.motionOn ? "gyroscope" : "hand.draw")
                                .foregroundStyle(Theme.accent)
                            Text(model.motionOn ? "Motion aim on. Turn the phone to aim; dragging your finger also works." : "No gyroscope found. Drag your finger on the screen to aim.")
                                .font(.system(size: 14))
                                .foregroundStyle(Theme.muted)
                        }
                        HStack {
                            Text("Aim sensitivity").font(.system(size: 14)).foregroundStyle(Theme.ink)
                            Spacer()
                            Text(String(format: "%.1f×", model.sensitivity))
                                .font(.system(size: 14).monospacedDigit())
                                .foregroundStyle(Theme.muted)
                        }
                        Slider(value: $model.sensitivity, in: 0.4...2, step: 0.1)
                            .accessibilityLabel("Aim sensitivity")
                        AimPadView(aim: model.aim, active: true)
                            .frame(height: 90)
                        Text(model.controls == .gun ? "Turn the phone to try it. Aim starts centred each turn and stops at the edges." : "Tilt to try it. Aim recentres every time you press.")
                            .font(.system(size: 12))
                            .foregroundStyle(Theme.muted)
                    }
                }

                Text(model.controls == .gun
                    ? "Turn the phone to aim, tap FIRE to shoot, DUCK to take cover. 3 shots, 5 seconds. Peek while they shoot and dodge to earn bonus bullets."
                    : model.raiseMode
                    ? "Point the phone to peek and aim, point it down to duck, tap to fire. 3 shots, 5 seconds. Peek while they shoot and dodge to earn bonus bullets."
                    : "Press anywhere to peek. While shooting, aim by turning the phone or dragging your finger, lift to fire. 3 shots, 5 seconds. Dodge shots while peeking to earn bonus bullets.")
                    .font(.system(size: 13))
                    .foregroundStyle(Theme.muted)
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 8)
        }
    }
}
