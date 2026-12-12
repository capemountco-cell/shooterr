import SwiftUI

struct JoinView: View {
    @Environment(ControllerModel.self) private var model
    @State private var scanning = false
    @FocusState private var focus: Field?

    private enum Field { case code, name }

    var body: some View {
        @Bindable var model = model
        ScrollView {
            VStack(spacing: 14) {
                Image("logo")
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: 340)
                    .shadow(color: .black.opacity(0.6), radius: 10, y: 6)
                    .padding(.top, 36)
                    .accessibilityLabel("Highrise Holdout")

                Text("Open **\(Config.tvURL)** on your TV or laptop, then scan its QR code.")
                    .font(.system(size: 15))
                    .foregroundStyle(Color(hex: 0xD7DCE6))
                    .multilineTextAlignment(.center)
                    .shadow(color: .black, radius: 3, y: 1)
                    .padding(.horizontal, 8)

                Button {
                    focus = nil
                    scanning = true
                } label: {
                    Label("Scan TV code", systemImage: "qrcode.viewfinder")
                }
                .buttonStyle(GameButtonStyle(kind: .primary, fontSize: 20))
                .padding(.top, 6)

                HStack {
                    Rectangle().fill(Theme.stroke).frame(height: 1)
                    Text("or type it").font(.system(size: 13)).foregroundStyle(Theme.muted)
                    Rectangle().fill(Theme.stroke).frame(height: 1)
                }

                VStack(alignment: .leading, spacing: 6) {
                    Text("Room code").font(.system(size: 14)).foregroundStyle(Theme.muted)
                    TextField("ABCD", text: $model.codeInput)
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                        .keyboardType(.asciiCapable)
                        .multilineTextAlignment(.center)
                        .modifier(FieldStyle(size: 34))
                        .fontWeight(.heavy)
                        .tracking(10)
                        .focused($focus, equals: .code)
                        .submitLabel(.next)
                        .onSubmit { focus = .name }
                        .onChange(of: model.codeInput) { _, v in
                            let clean = RoomCode.sanitizeInput(v)
                            if clean != v { model.codeInput = clean }
                        }
                        .accessibilityLabel("Room code")
                }

                VStack(alignment: .leading, spacing: 6) {
                    Text("Your name").font(.system(size: 14)).foregroundStyle(Theme.muted)
                    TextField("optional", text: $model.name)
                        .textInputAutocapitalization(.words)
                        .autocorrectionDisabled()
                        .modifier(FieldStyle())
                        .focused($focus, equals: .name)
                        .submitLabel(.join)
                        .onSubmit(join)
                        .onChange(of: model.name) { _, v in
                            if v.count > 12 { model.name = String(v.prefix(12)) }
                        }
                }

                Button(action: join) {
                    if model.isJoining {
                        HStack(spacing: 10) {
                            ProgressView().tint(Theme.accentInk)
                            Text("Joining…")
                        }
                    } else {
                        Text("Join")
                    }
                }
                .buttonStyle(GameButtonStyle(kind: model.codeInput.count == 4 ? .primary : .secondary))
                .disabled(model.isJoining)

                if let err = model.joinError {
                    Text(err)
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(Theme.danger)
                        .multilineTextAlignment(.center)
                }

                Text("Hold your phone like a pistol, index finger on the screen. Press anywhere to peek; while shooting, turn the phone (or drag your finger) to aim and lift to fire.")
                    .font(.system(size: 13))
                    .foregroundStyle(Theme.muted)
                    .multilineTextAlignment(.center)
                    .padding(.top, 8)
            }
            .padding(.horizontal, 18)
            .padding(.bottom, 24)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(alignment: .top) {
            Image("keyart")
                .resizable()
                .scaledToFill()
                .frame(height: 420)
                .clipped()
                .overlay(
                    LinearGradient(
                        stops: [
                            .init(color: Theme.bg.opacity(0), location: 0),
                            .init(color: Theme.bg.opacity(0.35), location: 0.45),
                            .init(color: Theme.bg, location: 1),
                        ],
                        startPoint: .top, endPoint: .bottom)
                )
                .ignoresSafeArea()
                .accessibilityHidden(true)
        }
        .sheet(isPresented: $scanning) {
            ScanSheet { text in
                scanning = false
                model.join(text)
            }
        }
    }

    private func join() {
        focus = nil
        model.join(model.codeInput)
    }
}
