import Foundation
import Observation

/// One phone's membership in a room: asks the TV for a seat, relays input,
/// receives what to show, and notices when the TV goes quiet. Pure logic over a
/// `RealtimeChannel` with an injected clock, so it is unit-tested without a network.
@MainActor
@Observable
final class RoomSession {
    enum Status: Equatable {
        case connecting // opening the realtime channel
        case seeking // channel open, asking the TV for a seat
        case joined
        case failed(Failure)
    }

    enum Failure: String, Equatable {
        case noRoom
        case full
    }

    static let joinRetryEvery = 1.0
    static let joinAttempts = 4
    static let tvTimeout = 4.0
    static let reannounceEvery = 2.0
    static let pingEvery = 1.0

    let code: String
    private(set) var status: Status = .connecting
    private(set) var slot: Int?
    private(set) var pid: String?
    private(set) var tvUp = false
    private(set) var connected = false
    private(set) var view: CtrlView?
    /// Phone ↔ TV round trip through Supabase, smoothed (ms).
    private(set) var rtt: Double = 0

    @ObservationIgnored var onBuzz: (([Int]) -> Void)?
    /// Called when the TV gives us a seat, so the pid can be saved for reconnects.
    @ObservationIgnored var onSeat: ((_ code: String, _ pid: String) -> Void)?

    private let channel: RealtimeChannel
    private let clock: () -> Double
    private let name: String?
    @ObservationIgnored private var nonce = ""
    @ObservationIgnored private var attempts = 0
    @ObservationIgnored private var lastJoinSent = -Double.infinity
    @ObservationIgnored private var tvSeen = 0.0
    @ObservationIgnored private var pingId = 0
    @ObservationIgnored private var lastPing = -Double.infinity
    @ObservationIgnored private var pings: [Int: Double] = [:]
    private let makeNonce: () -> String

    init(
        code: String,
        pid: String?,
        name: String?,
        channel: RealtimeChannel,
        clock: @escaping () -> Double = { ProcessInfo.processInfo.systemUptime },
        makeNonce: @escaping () -> String = { UUID().uuidString }
    ) {
        self.code = code
        self.pid = pid
        self.name = name.flatMap { $0.isEmpty ? nil : $0 }
        self.channel = channel
        self.clock = clock
        self.makeNonce = makeNonce
        channel.onJoin = { [weak self] in self?.channelJoined() }
        channel.onDrop = { [weak self] in self?.channelDropped() }
        channel.onBroadcast = { [weak self] e, p in self?.receive(e, p) }
    }

    func start() {
        channel.start()
    }

    func close() {
        channel.close()
        connected = false
    }

    var isJoined: Bool { status == .joined }

    // MARK: channel events

    func channelJoined() {
        connected = true
        if status == .joined {
            announce() // reconnected: make sure the TV still has us
        } else {
            status = .seeking
            attempts = 0
            nonce = makeNonce()
            announce()
        }
    }

    func channelDropped() {
        connected = false
        tvUp = false
    }

    private func announce() {
        attempts += 1
        lastJoinSent = clock()
        var p: [String: JSON] = ["nonce": .string(nonce)]
        if let pid { p["pid"] = .string(pid) }
        if let name { p["name"] = .string(name) }
        channel.broadcast("join", .object(p))
    }

    func receive(_ event: String, _ p: JSON) {
        let now = clock()
        switch event {
        case "joined":
            guard p["nonce"]?.string == nonce else { return }
            if p["ok"]?.bool == true, let s = p["slot"]?.int, let newPid = p["pid"]?.string {
                slot = s
                pid = newPid
                status = .joined
                tvSeen = now
                tvUp = true
                onSeat?(code, newPid)
            } else if status != .joined {
                status = .failed(.full)
                channel.close()
                connected = false
            }
        case "v":
            guard status == .joined, let slot else { return }
            let to = p["to"]
            guard to?.string == "all" || to?.int == slot else { return }
            tvSeen = now
            tvUp = true
            guard let m = p["m"], let msg = TvMsg(json: m) else { return }
            switch msg {
            case let .ping(id):
                send(.pong(id: id, ct: now * 1000))
            case let .view(v):
                view = v
            case let .buzz(pattern):
                onBuzz?(pattern)
            }
        case "rpong":
            guard p["pid"]?.string == pid, let id = p["id"]?.int, let t0 = pings.removeValue(forKey: id) else { return }
            let sample = (now - t0) * 1000
            rtt = rtt == 0 ? sample : rtt * 0.7 + sample * 0.3
        default:
            break
        }
    }

    // MARK: timers

    /// Call a few times a second.
    func tick() {
        let now = clock()
        guard channel.isReady else { return }
        switch status {
        case .seeking:
            if now - lastJoinSent >= Self.joinRetryEvery {
                if attempts >= Self.joinAttempts {
                    // nobody answered: no TV is hosting this code
                    status = .failed(.noRoom)
                    channel.close()
                    connected = false
                } else {
                    announce()
                }
            }
        case .joined:
            if tvUp && now - tvSeen > Self.tvTimeout { tvUp = false }
            // TV quiet (reloading, asleep): keep re-announcing so it seats us again
            if !tvUp && now - lastJoinSent >= Self.reannounceEvery {
                nonce = makeNonce()
                announce()
            }
            if now - lastPing >= Self.pingEvery, let pid {
                lastPing = now
                pingId += 1
                pings[pingId] = now
                if pings.count > 10, let oldest = pings.keys.min() { pings.removeValue(forKey: oldest) }
                channel.broadcast("rping", ["pid": .string(pid), "id": .number(Double(pingId))])
            }
        default:
            break
        }
    }

    // MARK: sending

    func send(_ m: CtrlMsg) {
        guard status == .joined, let pid else { return }
        channel.broadcast("c", ["pid": .string(pid), "m": m.json])
    }

    /// This phone's clock in ms, as the TV expects in `ct`.
    var nowMs: Double { clock() * 1000 }
}
