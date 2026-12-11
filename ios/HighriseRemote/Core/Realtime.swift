import Foundation

/// One frame of the Phoenix channels v1 JSON protocol that Supabase Realtime speaks.
struct PhoenixFrame: Codable, Equatable {
    var topic: String
    var event: String
    var payload: JSON
    var ref: String?
    var join_ref: String?

    static func join(topic: String, key: String, ref: String) -> PhoenixFrame {
        PhoenixFrame(
            topic: "realtime:\(topic)",
            event: "phx_join",
            payload: [
                "config": [
                    "broadcast": ["self": false, "ack": false],
                    "presence": ["key": ""],
                    "private": false,
                ],
                "access_token": .string(key),
            ],
            ref: ref,
            join_ref: ref
        )
    }

    static func broadcast(topic: String, event: String, payload: JSON, ref: String, joinRef: String) -> PhoenixFrame {
        PhoenixFrame(
            topic: "realtime:\(topic)",
            event: "broadcast",
            payload: ["type": "broadcast", "event": .string(event), "payload": payload],
            ref: ref,
            join_ref: joinRef
        )
    }

    static func heartbeat(ref: String) -> PhoenixFrame {
        PhoenixFrame(topic: "phoenix", event: "heartbeat", payload: [:], ref: ref, join_ref: nil)
    }

    func encodedString() -> String {
        let data = (try? JSONEncoder().encode(self)) ?? Data()
        return String(decoding: data, as: UTF8.self)
    }

    static func decode(_ text: String) -> PhoenixFrame? {
        try? JSONDecoder().decode(PhoenixFrame.self, from: Data(text.utf8))
    }
}

/// A broadcast channel the room session talks through. The real one is
/// `PhoenixSocket`; tests use a fake.
@MainActor
protocol RealtimeChannel: AnyObject {
    var isReady: Bool { get }
    var onJoin: (() -> Void)? { get set }
    var onBroadcast: ((String, JSON) -> Void)? { get set }
    var onDrop: (() -> Void)? { get set }
    func start()
    func broadcast(_ event: String, _ payload: JSON)
    func close()
}

/// Minimal Supabase Realtime client: one broadcast channel over a WebSocket,
/// heartbeats, and reconnect with backoff. Same wire format as shared/phoenix.ts.
@MainActor
final class PhoenixSocket: RealtimeChannel {
    var onJoin: (() -> Void)?
    var onBroadcast: ((String, JSON) -> Void)?
    var onDrop: (() -> Void)?
    private(set) var isReady = false

    private let baseURL: String
    private let key: String
    private let topic: String
    private let session = URLSession(configuration: .default)
    private var task: URLSessionWebSocketTask?
    private var heartbeat: Timer?
    private var ref = 0
    private var joinRef = ""
    private var retry = 0
    private var closed = false

    init(baseURL: String, key: String, topic: String) {
        self.baseURL = baseURL
        self.key = key
        self.topic = topic
    }

    func start() {
        closed = false
        connect()
    }

    private func nextRef() -> String {
        ref += 1
        return String(ref)
    }

    private func connect() {
        guard !closed, task == nil else { return }
        let ws = baseURL.replacingOccurrences(of: "https://", with: "wss://")
        guard var comps = URLComponents(string: ws + "/realtime/v1/websocket") else { return }
        comps.queryItems = [URLQueryItem(name: "apikey", value: key), URLQueryItem(name: "vsn", value: "1.0.0")]
        guard let url = comps.url else { return }
        let t = session.webSocketTask(with: url)
        task = t
        t.resume()
        joinRef = nextRef()
        send(.join(topic: topic, key: key, ref: joinRef))
        receive(t)
        heartbeat?.invalidate()
        heartbeat = Timer.scheduledTimer(withTimeInterval: 25, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.send(.heartbeat(ref: self.nextRef()))
            }
        }
    }

    private func receive(_ t: URLSessionWebSocketTask) {
        t.receive { [weak self] result in
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    guard let self, self.task === t else { return }
                    switch result {
                    case let .success(message):
                        switch message {
                        case let .string(text): self.handle(text)
                        case let .data(data): self.handle(String(decoding: data, as: UTF8.self))
                        @unknown default: break
                        }
                        self.receive(t)
                    case .failure:
                        self.drop(t)
                    }
                }
            }
        }
    }

    private func handle(_ text: String) {
        guard let f = PhoenixFrame.decode(text) else { return }
        switch f.event {
        case "phx_reply" where f.ref == joinRef:
            if f.payload["status"]?.string == "ok" {
                isReady = true
                retry = 0
                onJoin?()
            } else if let t = task {
                drop(t)
            }
        case "broadcast":
            if let event = f.payload["event"]?.string {
                onBroadcast?(event, f.payload["payload"] ?? .null)
            }
        case "phx_error", "phx_close":
            if f.topic == "realtime:\(topic)", let t = task { drop(t) }
        default:
            break
        }
    }

    private func send(_ frame: PhoenixFrame) {
        guard let t = task else { return }
        t.send(.string(frame.encodedString())) { [weak self] error in
            guard error != nil else { return }
            DispatchQueue.main.async {
                MainActor.assumeIsolated { self?.drop(t) }
            }
        }
    }

    private func drop(_ t: URLSessionWebSocketTask) {
        guard task === t else { return }
        t.cancel(with: .goingAway, reason: nil)
        task = nil
        heartbeat?.invalidate()
        heartbeat = nil
        let wasReady = isReady
        isReady = false
        if wasReady { onDrop?() }
        guard !closed else { return }
        let delay = min(5.0, 0.3 * pow(2, Double(retry)))
        retry += 1
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
            MainActor.assumeIsolated { self?.connect() }
        }
    }

    func broadcast(_ event: String, _ payload: JSON) {
        guard isReady else { return }
        send(.broadcast(topic: topic, event: event, payload: payload, ref: nextRef(), joinRef: joinRef))
    }

    func close() {
        closed = true
        if let t = task {
            t.cancel(with: .normalClosure, reason: nil)
            task = nil
        }
        heartbeat?.invalidate()
        heartbeat = nil
        isReady = false
    }

    /// Reconnect straight away (e.g. the app came back to the foreground).
    func kick() {
        if let t = task, !isReady { drop(t) }
        if task == nil && !closed { retry = 0; connect() }
    }
}
