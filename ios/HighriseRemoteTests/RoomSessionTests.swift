import XCTest
@testable import HighriseRemote

@MainActor
private final class FakeChannel: RealtimeChannel {
    var isReady = false
    var onJoin: (() -> Void)?
    var onBroadcast: ((String, JSON) -> Void)?
    var onDrop: (() -> Void)?
    var sent: [(event: String, payload: JSON)] = []
    var closed = false

    func start() {}
    func broadcast(_ event: String, _ payload: JSON) { sent.append((event, payload)) }
    func close() { closed = true; isReady = false }

    func open() { isReady = true; onJoin?() }
    func deliver(_ event: String, _ payload: JSON) { onBroadcast?(event, payload) }
    func last(_ event: String) -> JSON? { sent.last(where: { $0.event == event })?.payload }
    func count(_ event: String) -> Int { sent.filter { $0.event == event }.count }
}

@MainActor
final class RoomSessionTests: XCTestCase {
    private var now = 100.0
    private var nonces = 0
    private var channel: FakeChannel!
    private var session: RoomSession!

    override func setUp() async throws {
        now = 100
        nonces = 0
        channel = FakeChannel()
        session = RoomSession(
            code: "ABCD", pid: "old-pid", name: "Ana", channel: channel,
            clock: { [unowned self] in self.now },
            makeNonce: { [unowned self] in self.nonces += 1; return "n\(self.nonces)" }
        )
    }

    private func seat(slot: Int = 1, pid: String = "pid-1") {
        channel.open()
        let nonce = channel.last("join")?["nonce"] ?? .null
        channel.deliver("joined", ["nonce": nonce, "ok": true, "slot": .number(Double(slot)), "pid": .string(pid)])
    }

    func testAsksForASeatWithStoredPidAndName() {
        var saved: (String, String)?
        session.onSeat = { saved = ($0, $1) }
        XCTAssertEqual(session.status, .connecting)
        channel.open()
        XCTAssertEqual(session.status, .seeking)
        XCTAssertEqual(channel.last("join"), ["nonce": "n1", "pid": "old-pid", "name": "Ana"])

        channel.deliver("joined", ["nonce": "someone-else", "ok": true, "slot": 0, "pid": "x"])
        XCTAssertEqual(session.status, .seeking, "replies to other phones are ignored")

        channel.deliver("joined", ["nonce": "n1", "ok": true, "slot": 1, "pid": "pid-1"])
        XCTAssertEqual(session.status, .joined)
        XCTAssertEqual(session.slot, 1)
        XCTAssertEqual(session.pid, "pid-1")
        XCTAssertTrue(session.tvUp)
        XCTAssertEqual(saved?.0, "ABCD")
        XCTAssertEqual(saved?.1, "pid-1")
    }

    func testNoTvMeansNoRoomAfterRetries() {
        channel.open()
        for _ in 0..<3 {
            now += 1
            session.tick()
        }
        XCTAssertEqual(channel.count("join"), 4)
        XCTAssertEqual(session.status, .seeking)
        now += 1
        session.tick()
        XCTAssertEqual(session.status, .failed(.noRoom))
        XCTAssertTrue(channel.closed)
    }

    func testFullRoom() {
        channel.open()
        channel.deliver("joined", ["nonce": "n1", "ok": false, "reason": "full"])
        XCTAssertEqual(session.status, .failed(.full))
        XCTAssertTrue(channel.closed)
    }

    func testOnlyMessagesForThisSeatAreUsed() {
        seat(slot: 1)
        let view: JSON = ["screen": "lobby", "role": "wait", "name": "MAGPIE", "color": "#4fc3ff", "host": false, "hp": 100,
                          "maxHp": 100, "ammo": 3, "timeLeft": 0, "rounds": [0, 0], "banner": "", "canStart1v1": true]
        channel.deliver("v", ["to": 0, "m": ["k": "view", "v": view]])
        XCTAssertNil(session.view, "addressed to the other phone")
        channel.deliver("v", ["to": 1, "m": ["k": "view", "v": view]])
        XCTAssertEqual(session.view?.name, "MAGPIE")

        var buzzed: [Int] = []
        session.onBuzz = { buzzed = $0 }
        channel.deliver("v", ["to": "all", "m": ["k": "buzz", "p": [50]]])
        XCTAssertEqual(buzzed, [50])
    }

    func testAnswersTvPingsWithItsClock() {
        seat()
        now = 200.5
        channel.deliver("v", ["to": "all", "m": ["k": "ping", "id": 42]])
        XCTAssertEqual(channel.last("c"), ["pid": "pid-1", "m": ["k": "pong", "id": 42, "ct": 200500]])
    }

    func testInputCarriesPidAndIsDroppedBeforeSeating() {
        session.send(.input(seq: 1, held: true, x: 0, y: 0, ct: 1))
        XCTAssertEqual(channel.count("c"), 0)
        seat()
        session.send(.input(seq: 2, held: true, x: 0.5, y: 0, ct: 2))
        XCTAssertEqual(channel.last("c")?["pid"], "pid-1")
        XCTAssertEqual(channel.last("c")?["m"]?["k"], "in")
    }

    func testTvSilenceIsNoticedAndSeatReclaimed() {
        seat()
        now += 1
        session.tick()
        XCTAssertTrue(session.tvUp)
        now += 4
        session.tick()
        XCTAssertFalse(session.tvUp)
        XCTAssertEqual(session.status, .joined, "a quiet TV doesn't kick the player out")
        let joins = channel.count("join")
        XCTAssertGreaterThan(joins, 1, "re-announced so a reloaded TV seats us again")
        XCTAssertEqual(channel.last("join")?["pid"], "pid-1")

        // TV comes back and answers
        let nonce = channel.last("join")?["nonce"] ?? .null
        channel.deliver("joined", ["nonce": nonce, "ok": true, "slot": 1, "pid": "pid-1"])
        XCTAssertTrue(session.tvUp)
        XCTAssertEqual(session.status, .joined)
    }

    func testRoundTripPing() {
        seat()
        now += 1
        session.tick()
        let ping = try! XCTUnwrap(channel.last("rping"))
        now += 0.08
        channel.deliver("rpong", ["pid": "pid-1", "id": ping["id"]!])
        XCTAssertEqual(session.rtt, 80, accuracy: 0.001)
    }

    func testReconnectReannouncesWithoutLosingSeat() {
        seat()
        channel.onDrop?()
        XCTAssertFalse(session.connected)
        let before = channel.count("join")
        channel.open()
        XCTAssertEqual(session.status, .joined)
        XCTAssertEqual(channel.count("join"), before + 1)
    }
}
