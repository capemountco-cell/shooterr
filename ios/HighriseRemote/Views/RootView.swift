import SwiftUI

struct RootView: View {
    @Environment(ControllerModel.self) private var model

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            if let session = model.session, session.isJoined {
                VStack(spacing: 0) {
                    StatusBar(session: session)
                    switch session.view?.screen ?? .lobby {
                    case .lobby: LobbyView(session: session)
                    case .game: GameView(view: session.view!)
                    case .over: OverView(view: session.view!)
                    }
                }
                .transition(.opacity)
            } else {
                JoinView()
                    .transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.2), value: model.isJoined)
        .tint(Theme.accent)
    }
}

/// Connection dot, room code, player name and round-trip time.
struct StatusBar: View {
    @Environment(ControllerModel.self) private var model
    let session: RoomSession

    var body: some View {
        HStack(spacing: 10) {
            Circle()
                .fill(session.connected && session.tvUp ? Theme.ok : Theme.danger)
                .frame(width: 10, height: 10)
                .accessibilityLabel(session.tvUp ? "Connected to TV" : "TV not connected")
            Text(session.code)
                .font(.system(size: 15, weight: .heavy))
                .tracking(2)
                .foregroundStyle(Theme.ink)
            Text(session.view?.name ?? "")
                .font(.system(size: 14))
                .foregroundStyle(Theme.muted)
                .lineLimit(1)
            Spacer()
            Text(session.connected ? "\(Int(session.rtt.rounded())) ms" : "offline")
                .font(.system(size: 14).monospacedDigit())
                .foregroundStyle(Theme.muted)
            Menu {
                Button("Leave room", role: .destructive) { model.leave() }
            } label: {
                Image(systemName: "ellipsis.circle")
                    .font(.system(size: 20))
                    .foregroundStyle(Theme.muted)
                    .frame(width: 44, height: 44)
            }
            .accessibilityLabel("Room options")
        }
        .padding(.leading, 16)
        .padding(.trailing, 4)
        .frame(height: 44)
    }
}
