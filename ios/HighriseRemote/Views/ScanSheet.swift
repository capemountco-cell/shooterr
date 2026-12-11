import AVFoundation
import SwiftUI

/// Full-screen QR scanner for the code on the TV.
struct ScanSheet: View {
    let onCode: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var access = AVCaptureDevice.authorizationStatus(for: .video)
    @State private var hint: String?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            switch access {
            case .authorized:
                QRScannerView { text in
                    if RoomCode.parse(text) != nil {
                        UINotificationFeedbackGenerator().notificationOccurred(.success)
                        onCode(text)
                    } else {
                        hint = "That QR code isn't a Highrise Holdout room."
                    }
                }
                .ignoresSafeArea()
                viewfinder
            case .notDetermined:
                ProgressView().tint(.white)
                    .task {
                        _ = await AVCaptureDevice.requestAccess(for: .video)
                        access = AVCaptureDevice.authorizationStatus(for: .video)
                    }
            default:
                VStack(spacing: 16) {
                    Image(systemName: "camera.fill").font(.system(size: 44)).foregroundStyle(Theme.muted)
                    Text("Camera access is off")
                        .font(.system(size: 22, weight: .heavy)).foregroundStyle(Theme.ink)
                    Text("Allow the camera in Settings to scan the TV's code, or type the 4-character code instead.")
                        .font(.system(size: 15)).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
                    Button("Open Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    }
                    .buttonStyle(GameButtonStyle(kind: .primary))
                    Button("Type the code") { dismiss() }
                        .buttonStyle(GameButtonStyle())
                }
                .padding(24)
            }
            VStack {
                HStack {
                    Spacer()
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 17, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 44, height: 44)
                            .background(.black.opacity(0.5), in: Circle())
                    }
                    .accessibilityLabel("Close scanner")
                }
                .padding(16)
                Spacer()
            }
        }
    }

    private var viewfinder: some View {
        VStack(spacing: 20) {
            Spacer()
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .stroke(Theme.accent, lineWidth: 4)
                .frame(width: 250, height: 250)
                .shadow(color: .black.opacity(0.5), radius: 8)
            Text(hint ?? "Point at the QR code on the TV")
                .font(.system(size: 17, weight: .bold))
                .foregroundStyle(.white)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(.black.opacity(0.6), in: Capsule())
            Spacer()
        }
        .allowsHitTesting(false)
    }
}

/// AVFoundation camera preview that reports QR payloads.
struct QRScannerView: UIViewControllerRepresentable {
    let onScan: (String) -> Void

    func makeUIViewController(context: Context) -> ScannerController {
        let c = ScannerController()
        c.onScan = onScan
        return c
    }

    func updateUIViewController(_ c: ScannerController, context: Context) {
        c.onScan = onScan
    }
}

final class ScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var onScan: ((String) -> Void)?
    private let session = AVCaptureSession()
    private var preview: AVCaptureVideoPreviewLayer?
    private var last: String?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        guard let device = AVCaptureDevice.default(for: .video),
            let input = try? AVCaptureDeviceInput(device: device),
            session.canAddInput(input)
        else { return }
        session.addInput(input)
        let output = AVCaptureMetadataOutput()
        guard session.canAddOutput(output) else { return }
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: .main)
        output.metadataObjectTypes = [.qr]
        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspectFill
        view.layer.addSublayer(layer)
        preview = layer
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview?.frame = view.bounds
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        let s = session
        DispatchQueue.global(qos: .userInitiated).async { if !s.isRunning { s.startRunning() } }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        let s = session
        DispatchQueue.global(qos: .userInitiated).async { if s.isRunning { s.stopRunning() } }
    }

    nonisolated func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        guard let text = (objects.first as? AVMetadataMachineReadableCodeObject)?.stringValue else { return }
        MainActor.assumeIsolated {
            guard text != last else { return }
            last = text
            onScan?(text)
            // allow the same code again after a moment (e.g. after an error hint)
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
                MainActor.assumeIsolated { self?.last = nil }
            }
        }
    }
}
