import XCTest
@testable import HighriseRemote

final class AimMathTests: XCTestCase {
    private let upright = Vec3(x: 0, y: 1, z: 0) // phone held upright in portrait
    private let flat = Vec3(x: 0, y: 0, z: 1) // phone lying flat, screen up

    private func spin(_ a: inout AimIntegrator, rate: Vec3, up: Vec3, seconds: Double) {
        let steps = Int(seconds * 100)
        for _ in 0..<steps { a.integrate(rate: rate, up: up, dt: 0.01) }
    }

    func testTurningLeftWhileUprightAimsLeft() {
        var a = AimIntegrator()
        spin(&a, rate: Vec3(x: 0, y: 11, z: 0), up: upright, seconds: 1) // 11° about up
        XCTAssertEqual(a.offset(sensitivity: 1).x, -0.5, accuracy: 0.001)
        XCTAssertEqual(a.offset(sensitivity: 1).y, 0, accuracy: 0.001)
    }

    func testTiltingBackAimsUp() {
        var a = AimIntegrator()
        spin(&a, rate: Vec3(x: 7, y: 0, z: 0), up: upright, seconds: 1)
        XCTAssertEqual(a.offset(sensitivity: 1).y, 0.5, accuracy: 0.001)
        XCTAssertEqual(a.offset(sensitivity: 1).x, 0, accuracy: 0.001)
    }

    func testYawUsesWorldUpWhenFlat() {
        var a = AimIntegrator()
        spin(&a, rate: Vec3(x: 0, y: 0, z: -22), up: flat, seconds: 1) // turning right on a table
        XCTAssertEqual(a.offset(sensitivity: 1).x, 1, accuracy: 0.001)
    }

    func testSensitivityScalesAndRecenterResets() {
        var a = AimIntegrator()
        spin(&a, rate: Vec3(x: 0, y: -11, z: 0), up: upright, seconds: 1)
        XCTAssertEqual(a.offset(sensitivity: 2).x, 1, accuracy: 0.001)
        a.recenter()
        XCTAssertEqual(a.offset(sensitivity: 2), .zero)
    }

    func testLongGapsAreCapped() {
        var a = AimIntegrator()
        a.integrate(rate: Vec3(x: 0, y: 100, z: 0), up: upright, dt: 5) // app was paused
        XCTAssertEqual(a.yaw, 10, accuracy: 0.0001)
        a.integrate(rate: Vec3(x: 0, y: 100, z: 0), up: upright, dt: -1)
        XCTAssertEqual(a.yaw, 10, accuracy: 0.0001)
    }

    func testUnnormalisedGravityIsHandled() {
        var a = AimIntegrator()
        a.integrate(rate: Vec3(x: 0, y: 10, z: 0), up: Vec3(x: 0, y: 0.98, z: 0), dt: 0.1)
        XCTAssertEqual(a.yaw, 1, accuracy: 0.0001)
    }

    func testCombineClampsAndRounds() {
        let a = Aim.combine(AimPoint(x: 0.8, y: -0.12345), AimPoint(x: 0.5, y: 0))
        XCTAssertEqual(a, AimPoint(x: 1, y: -0.123))
        XCTAssertEqual(Aim.combine(AimPoint(x: -3, y: 3), .zero), AimPoint(x: -1, y: 1))
    }

    func testDragMatchesWebScaling() {
        // 390 pt wide button: 40% of the width = full deflection; up is +y
        let d = Aim.drag(dx: 156, dy: -78, width: 390)
        XCTAssertEqual(d.x, 1, accuracy: 0.0001)
        XCTAssertEqual(d.y, 0.5, accuracy: 0.0001)
        // wide screens are capped at 500 pt like the web controller
        XCTAssertEqual(Aim.drag(dx: 200, dy: 0, width: 1000).x, 1, accuracy: 0.0001)
    }
}

final class InputThrottleTests: XCTestCase {
    func testSendsOnChangeAtMost30HzAndKeepsAlive() {
        var t = InputThrottle()
        XCTAssertTrue(t.shouldSend(held: false, aim: .zero, now: 0))
        XCTAssertFalse(t.shouldSend(held: false, aim: .zero, now: 0.1), "nothing changed")
        XCTAssertTrue(t.shouldSend(held: false, aim: AimPoint(x: 0.5, y: 0), now: 0.2))
        XCTAssertFalse(t.shouldSend(held: false, aim: AimPoint(x: 0.6, y: 0), now: 0.21), "changed but within 1/30 s")
        XCTAssertTrue(t.shouldSend(held: false, aim: AimPoint(x: 0.6, y: 0), now: 0.24))
        XCTAssertFalse(t.shouldSend(held: false, aim: AimPoint(x: 0.601, y: 0), now: 0.4), "below the change threshold")
        XCTAssertTrue(t.shouldSend(held: false, aim: AimPoint(x: 0.6, y: 0), now: 0.75), "keepalive")
    }

    func testForcedSamplesAlwaysGo() {
        var t = InputThrottle()
        XCTAssertTrue(t.shouldSend(held: true, aim: .zero, now: 1, force: true))
        XCTAssertTrue(t.shouldSend(held: false, aim: .zero, now: 1.001, force: true))
        XCTAssertEqual(t.lastHeld, false)
    }
}

final class HapticPatternTests: XCTestCase {
    func testOnOffPattern() {
        XCTAssertEqual(
            HapticPattern.pulses([40, 60, 120]),
            [HapticPattern.Pulse(start: 0, duration: 0.04), HapticPattern.Pulse(start: 0.1, duration: 0.12)]
        )
        XCTAssertEqual(HapticPattern.pulses([]), [])
        XCTAssertEqual(HapticPattern.pulses([0, 50, 30]), [HapticPattern.Pulse(start: 0.05, duration: 0.03)])
    }
}

final class RoomCodeTests: XCTestCase {
    func testBareCodes() {
        XCTAssertEqual(RoomCode.parse("k7xm"), "K7XM")
        XCTAssertEqual(RoomCode.parse("  ABCD \n"), "ABCD")
        XCTAssertNil(RoomCode.parse("ABC"))
        XCTAssertNil(RoomCode.parse("ABCDE"))
        XCTAssertNil(RoomCode.parse("AB0D"), "0, O, 1 and I are not used in codes")
        XCTAssertNil(RoomCode.parse("ABIO"))
    }

    func testLinks() {
        XCTAssertEqual(RoomCode.parse("https://shooterr.lovable.app/play/?c=k7xm"), "K7XM")
        XCTAssertEqual(RoomCode.parse("http://192.168.1.20:5174/?c=QWER&transport=rt"), "QWER")
        XCTAssertEqual(RoomCode.parse("highrise://join?c=ZZ99"), "ZZ99")
        XCTAssertNil(RoomCode.parse("https://example.com/?q=ABCD"))
        XCTAssertNil(RoomCode.parse("https://example.com/play/?c=TOOLONG"))
    }

    func testSanitizeAndTopic() {
        XCTAssertEqual(RoomCode.sanitizeInput("ab-c d9x"), "ABCD")
        XCTAssertEqual(RoomCode.sanitizeInput("o0i1"), "")
        XCTAssertEqual(RoomCode.topic("abcd"), "hh-room-ABCD")
    }
}

final class ProtocolTests: XCTestCase {
    func testInputEncodesLikeTheWebController() {
        let m = CtrlMsg.input(seq: 7, held: true, x: 0.25, y: -0.5, ct: 1234.5).json
        XCTAssertEqual(m["k"], "in")
        XCTAssertEqual(m["s"]?.int, 7)
        XCTAssertEqual(m["h"]?.int, 1)
        XCTAssertEqual(m["x"]?.double, 0.25)
        XCTAssertEqual(m["y"]?.double, -0.5)
        XCTAssertEqual(m["ct"]?.double, 1234.5)
    }

    func testCommands() {
        XCTAssertEqual(CtrlMsg.cmd(.startBot, difficulty: .hard).json, ["k": "cmd", "c": "startBot", "d": 2])
        XCTAssertEqual(CtrlMsg.cmd(.rematch).json, ["k": "cmd", "c": "rematch"])
        XCTAssertEqual(CtrlMsg.pong(id: 3, ct: 10).json, ["k": "pong", "id": 3, "ct": 10])
    }

    func testDecodesTvMessages() throws {
        let text = """
            {"k":"view","v":{"screen":"game","role":"shoot","name":"RIVET","color":"#ff8a1f","host":true,"hp":80,"maxHp":100,
            "ammo":3,"timeLeft":4.2,"rounds":[1,0],"banner":"YOUR SHOT","canStart1v1":false}}
            """
        let json = try XCTUnwrap(JSON.decode(text))
        guard case let .view(v) = try XCTUnwrap(TvMsg(json: json)) else { return XCTFail("not a view") }
        XCTAssertEqual(v.role, .shoot)
        XCTAssertEqual(v.screen, .game)
        XCTAssertEqual(v.hpFraction, 0.8, accuracy: 0.0001)
        XCTAssertEqual(v.myRounds, 1)
        XCTAssertNil(v.won)

        XCTAssertEqual(TvMsg(json: ["k": "ping", "id": 9]), .ping(id: 9))
        XCTAssertEqual(TvMsg(json: ["k": "buzz", "p": [30, 40, 30]]), .buzz([30, 40, 30]))
        XCTAssertNil(TvMsg(json: ["k": "nope"]))
        XCTAssertNil(TvMsg(json: ["k": "view", "v": ["screen": "space"]]))
    }

    func testJSONRoundTripKeepsTypes() throws {
        let j: JSON = ["a": true, "b": 1, "c": [1.5, "x", .null], "d": ["e": false]]
        XCTAssertEqual(JSON.decode(j.encoded()), j)
        XCTAssertEqual(JSON.decode("1")?.bool, nil, "numbers don't become bools")
    }

    func testPhoenixFrames() throws {
        let join = PhoenixFrame.join(topic: "hh-room-ABCD", key: "pk", ref: "1")
        XCTAssertEqual(join.topic, "realtime:hh-room-ABCD")
        XCTAssertEqual(join.event, "phx_join")
        XCTAssertEqual(join.join_ref, "1")
        XCTAssertEqual(join.payload["config"]?["broadcast"]?["self"], false)
        XCTAssertEqual(join.payload["access_token"], "pk")

        let b = PhoenixFrame.broadcast(topic: "hh-room-ABCD", event: "c", payload: ["pid": "p"], ref: "5", joinRef: "1")
        let decoded = try XCTUnwrap(PhoenixFrame.decode(b.encodedString()))
        XCTAssertEqual(decoded, b)
        XCTAssertEqual(decoded.payload["type"], "broadcast")
        XCTAssertEqual(decoded.payload["event"], "c")

        let reply = try XCTUnwrap(PhoenixFrame.decode(#"{"ref":"1","event":"phx_reply","payload":{"status":"ok","response":{}},"topic":"realtime:hh-room-ABCD","join_ref":null}"#))
        XCTAssertEqual(reply.payload["status"], "ok")
        XCTAssertNil(reply.join_ref)
    }
}

final class StanceTests: XCTestCase {
    /// Gun grip pointed down by `d` degrees (top edge forward, screen up).
    private func gunUp(pointedDown d: Double) -> Vec3 {
        let r = d * .pi / 180
        return Vec3(x: 0, y: -sin(r), z: cos(r))
    }

    func testGunGripAimsAndPointingDownDucks() {
        var s = StanceDetector()
        XCTAssertTrue(s.update(up: gunUp(pointedDown: 0))) // level, pointed at the TV
        XCTAssertTrue(s.update(up: gunUp(pointedDown: -12))) // aiming a bit high
        XCTAssertTrue(s.update(up: gunUp(pointedDown: 35))) // wobble: still up
        XCTAssertFalse(s.update(up: gunUp(pointedDown: 55))) // low ready: duck
        XCTAssertFalse(s.update(up: gunUp(pointedDown: 32))) // must come back past 28°
        XCTAssertTrue(s.update(up: gunUp(pointedDown: 20)))
    }

    func testTurningToAimNeverDucks() {
        var s = StanceDetector()
        // yaw doesn't change "up" in device coordinates at all
        for _ in 0..<10 { XCTAssertTrue(s.update(up: Vec3(x: 0, y: 0, z: 1))) }
    }

    func testPistolOnItsSideUsesTheBarrel() {
        var s = StanceDetector()
        // screen facing sideways, right edge up, barrel level: up and aiming
        XCTAssertTrue(s.update(up: Vec3(x: 1, y: 0, z: 0)))
        // same grip, barrel pointed 60° at the floor: ducked
        let r = 60.0 * .pi / 180
        XCTAssertFalse(s.update(up: Vec3(x: cos(r), y: -sin(r), z: 0)))
        XCTAssertEqual(s.away, 60, accuracy: 0.01)
    }

    func testUprightPortraitIsUp() {
        var s = StanceDetector()
        XCTAssertTrue(s.update(up: Vec3(x: 0, y: 1, z: 0)))
    }

    func testQuietReleaseIsEncoded() {
        let m = CtrlMsg.input(seq: 3, held: false, x: 0, y: 0, ct: 1, quiet: true).json
        XCTAssertEqual(m["q"]?.int, 1)
        XCTAssertNil(CtrlMsg.input(seq: 4, held: false, x: 0, y: 0, ct: 1).json["q"])
        XCTAssertNil(CtrlMsg.input(seq: 5, held: true, x: 0, y: 0, ct: 1, quiet: true).json["q"])
    }
}

final class GripAimTests: XCTestCase {
    private func pitch(rate: Vec3, up: Vec3) -> Double {
        var a = AimIntegrator()
        for _ in 0..<100 { a.integrate(rate: rate, up: up, dt: 0.01) }
        return a.offset(sensitivity: 1).y
    }

    func testGunGripTippingTheBarrelUpAimsUp() {
        // flat, top edge forward: barrel up = rotation about +x (top edge rises)
        XCTAssertEqual(pitch(rate: Vec3(x: 7, y: 0, z: 0), up: Vec3(x: 0, y: 0, z: 1)), 0.5, accuracy: 0.01)
        // rolling the phone about its own barrel doesn't move the aim
        XCTAssertEqual(pitch(rate: Vec3(x: 0, y: 7, z: 0), up: Vec3(x: 0, y: 0, z: 1)), 0, accuracy: 0.01)
    }

    func testPistolOnItsSideAimsUpAndDown() {
        // screen facing sideways, right edge (+x) up, barrel (+y) forward:
        // tipping the barrel up = rotation about -z
        XCTAssertEqual(pitch(rate: Vec3(x: 0, y: 0, z: -7), up: Vec3(x: 1, y: 0, z: 0)), 0.5, accuracy: 0.01)
        // rolling about the barrel doesn't move the aim
        XCTAssertEqual(pitch(rate: Vec3(x: 0, y: 7, z: 0), up: Vec3(x: 1, y: 0, z: 0)), 0, accuracy: 0.01)
    }

    func testUprightPortraitUnchanged() {
        XCTAssertEqual(pitch(rate: Vec3(x: 7, y: 0, z: 0), up: Vec3(x: 0, y: 1, z: 0)), 0.5, accuracy: 0.01)
    }
}

final class GunControlTests: XCTestCase {
    private let upright = Vec3(x: 0, y: 1, z: 0)

    func testAimStopsAtTheEdgeAndComesStraightBack() {
        var a = AimIntegrator()
        // turn 60° right: way past the 22° window
        for _ in 0..<100 {
            a.integrate(rate: Vec3(x: 0, y: -60, z: 0), up: upright, dt: 0.01)
            a.limit(sensitivity: 1)
        }
        XCTAssertEqual(a.offset(sensitivity: 1).x, 1, accuracy: 0.001)
        // turning back 11° moves the aim halfway back at once, not after 38° of nothing
        for _ in 0..<100 {
            a.integrate(rate: Vec3(x: 0, y: 11, z: 0), up: upright, dt: 0.01)
            a.limit(sensitivity: 1)
        }
        XCTAssertEqual(a.offset(sensitivity: 1).x, 0.5, accuracy: 0.001)
    }

    func testLimitFollowsSensitivity() {
        var a = AimIntegrator()
        a.integrate(rate: Vec3(x: 100, y: 0, z: 0), up: upright, dt: 0.1)
        a.limit(sensitivity: 2)
        XCTAssertEqual(a.offset(sensitivity: 2).y, 1, accuracy: 0.001)
        XCTAssertEqual(a.pitch, 7, accuracy: 0.001)
    }

    func testSmootherSettlesAndFollowsFastMoves() {
        var s = AimSmoother()
        XCTAssertEqual(s.update(.zero, dt: 0.01), .zero)
        // a tiny tremor is damped
        let small = s.update(AimPoint(x: 0.01, y: 0), dt: 0.01)
        XCTAssertLessThan(small.x, 0.01)
        XCTAssertGreaterThan(small.x, 0)
        // a fast sweep is followed closely
        var t = AimPoint.zero
        for i in 1...10 { t = s.update(AimPoint(x: Double(i) * 0.05, y: 0), dt: 0.01) }
        XCTAssertEqual(t.x, 0.5, accuracy: 0.08)
        // and it settles on the target
        for _ in 0..<100 { t = s.update(AimPoint(x: 0.5, y: -0.2), dt: 0.01) }
        XCTAssertEqual(t.x, 0.5, accuracy: 0.001)
        XCTAssertEqual(t.y, -0.2, accuracy: 0.001)
    }

    func testFireWaitsForTheAimThenShoots() {
        var g = GunTrigger()
        g.setUp(true, now: 0)
        XCTAssertFalse(g.pull(now: 0.05)) // too soon: the TV would drop it
        XCTAssertTrue(g.pending)
        XCTAssertFalse(g.poll(now: 0.1))
        XCTAssertTrue(g.poll(now: 0.25))
        XCTAssertFalse(g.pending)
        // stays down through the TV's re-peek cooldown
        XCTAssertFalse(g.wantsUp(standing: true, now: 0.4))
        XCTAssertTrue(g.wantsUp(standing: true, now: 0.6))
    }

    func testFireWhenAimedShootsAtOnce() {
        var g = GunTrigger()
        g.setUp(true, now: 0)
        g.setUp(true, now: 1) // still up: keeps the first time
        XCTAssertTrue(g.pull(now: 1))
    }

    func testFireWhileDuckedQueuesUntilUp() {
        var g = GunTrigger()
        XCTAssertFalse(g.pull(now: 0))
        g.setUp(true, now: 0.1)
        XCTAssertFalse(g.poll(now: 0.2))
        XCTAssertTrue(g.poll(now: 0.35))
    }

    func testDuckDropsAQueuedShot() {
        var g = GunTrigger()
        g.setUp(true, now: 0)
        _ = g.pull(now: 0.01)
        g.cancel()
        g.setUp(false, now: 0.05)
        XCTAssertFalse(g.poll(now: 1))
    }

    func testControlsDefaultToGunAndKeepOldChoice() {
        let d = UserDefaults(suiteName: "gun-test-\(UUID().uuidString)")!
        let store = Store(d)
        XCTAssertEqual(store.controls, .gun)
        d.set(true, forKey: "hh.point.on")
        XCTAssertEqual(store.controls, .point)
        store.controls = .trigger
        XCTAssertEqual(store.controls, .trigger)
    }
}
