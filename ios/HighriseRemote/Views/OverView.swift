import SwiftUI

struct OverView: View {
    @Environment(ControllerModel.self) private var model
    let view: CtrlView

    var body: some View {
        VStack(spacing: 14) {
            Spacer()
            Text(view.won == true ? "VICTORY" : "DEFEAT")
                .font(.system(size: 48, weight: .black))
                .tracking(2)
                .foregroundStyle(view.won == true ? Theme.accent : Theme.ink)
            Text("Rounds \(view.myRounds)–\(view.theirRounds)")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(Theme.muted)
            Spacer()
            if view.host {
                Button("Rematch") { model.rematch() }
                    .buttonStyle(GameButtonStyle(kind: .primary))
                Button("Back to lobby") { model.backToLobby() }
                    .buttonStyle(GameButtonStyle())
            } else {
                Text("Waiting for P1 to pick rematch or lobby…")
                    .font(.system(size: 15))
                    .foregroundStyle(Theme.muted)
            }
        }
        .padding(.horizontal, 18)
        .padding(.bottom, 18)
        .onAppear {
            if view.won == true {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } else {
                UINotificationFeedbackGenerator().notificationOccurred(.error)
            }
        }
    }
}
