import Foundation
import Observation
import UIKit

/// App state: the room session, the fire button, aim, and persisted settings.
@MainActor
@Observable
final class ControllerModel {
    // persisted
    var name: String {
        didSet { store.name = String(name.prefix(12)) }
    }
    var sensitivity: Double {
        didSet {
            store.sensitivity = sensitivity
            motion.sensitivity = sensitivity
        }
    }

    /// Gun (default): turn the phone to aim, FIRE shoots, DUCK takes cover.
    /// Trigger: press anywhere to peek/aim, lift to fire.
    /// Point to peek: barrel level = up and aiming, pointed at the floor = ducked, tap to fire.
    var controls: ControlMode {
        didSet {
            store.controls = controls
            if oldValue != controls { resetPad() }
        }
    }
    var raiseMode: Bool { controls == .point }
    var duckAngle: Double {
        didSet {
            store.duckAngle = duckAngle
            stance.duckAt = duckAngle
        }
    }
    /// Degrees the barrel (top edge) points below level.
    private(set) var tilt = 0.0
    private(set) var raised = false

    // room
    private(set) var session: RoomSession?
    var codeInput = ""
    var joinError: String?

    // pad
    private(set) var held = false
    private(set) var aim = AimPoint.zero
    private(set) var motionOn = false
    /// Gun controls: taking cover (DUCK) rather than standing and aiming.
    private(set) var ducked = true
    /// Gun controls: a FIRE tap is waiting for the aim to settle.
    private(set) var firePending = false

    @ObservationIgnored private var drag = AimPoint.zero
    @ObservationIgnored private var stance = StanceDetector()
    @ObservationIgnored private var quiet = false
    @ObservationIgnored private var fireGapUntil = 0.0
    @ObservationIgnored private var seq = 0
    @ObservationIgnored private var throttle = InputThrottle()
    @ObservationIgnored private var timer: Timer?
    @ObservationIgnored private var lastTick = 0.0
    @ObservationIgnored private var socket: PhoenixSocket?
    private let store: Store
    let motion = MotionAim()
    let haptics = Haptics()
    @ObservationIgnored private var lastRole: Role?
    @ObservationIgnored private var gun = GunTrigger()

    init(store: Store = Store()) {
        self.store = store
        name = store.name
        sensitivity = store.sensitivity
        motion.sensitivity = store.sensitivity
        controls = store.controls
        duckAngle = store.duckAngle
        stance = StanceDetector(duckAt: store.duckAngle)
        if let last = store.lastRoom, Date().timeIntervalSince(last.at) < 3 * 3600 {
            codeInput = last.code
        }
    }

    var view: CtrlView? { session?.view }
    var slot: Int? { session?.slot }
    var isJoined: Bool { session?.isJoined ?? false }
    var isJoining: Bool {
        guard let s = session else { return false }
        return s.status == .connecting || s.status == .seeking
    }

    var rejoinCode: String? {
        guard let last = store.lastRoom, Date().timeIntervalSince(last.at) < 3 * 3600 else { return nil }
        return last.code
    }

    // MARK: joining

    /// Join from typed text, a scanned QR link or a highrise:// link.
    @discardableResult
    func join(_ raw: String) -> Bool {
        guard let code = RoomCode.parse(raw) else {
            joinError = "Enter the 4-character code shown on the TV."
            return false
        }
        joinError = nil
        codeInput = code
        leave(keepCode: true)
        let socket = PhoenixSocket(baseURL: Config.supabaseURL, key: Config.supabaseKey, topic: RoomCode.topic(code))
        let s = RoomSession(code: code, pid: store.pid(for: code), name: name.trimmingCharacters(in: .whitespaces), channel: socket)
        s.onSeat = { [weak self] code, pid in
            self?.store.setPid(pid, for: code)
            self?.store.setLastRoom(code)
        }
        s.onBuzz = { [weak self] pattern in self?.haptics.play(pattern) }
        self.socket = socket
        session = s
        s.start()
        startLoop()
        motion.start()
        motionOn = motion.state == .on
        UIApplication.shared.isIdleTimerDisabled = true
        return true
    }

    func leave(keepCode: Bool = false) {
        release(send: false)
        session?.close()
        session = nil
        socket = nil
        timer?.invalidate()
        timer = nil
        motion.stop()
        UIApplication.shared.isIdleTimerDisabled = false
        if !keepCode { store.setLastRoom(nil) }
    }

    func handle(url: URL) {
        join(url.absoluteString)
    }

    // MARK: lobby commands

    func start1v1() { send(.cmd(.start1v1)); haptics.tap() }
    func startBot(_ d: Difficulty) { send(.cmd(.startBot, difficulty: d)); haptics.tap() }
    func rematch() { send(.cmd(.rematch)); haptics.tap() }
    func backToLobby() { send(.cmd(.lobby)); haptics.tap() }

    // MARK: fire button

    /// Raise-to-peek is in effect: chosen, and the motion sensors are running.
    var raiseActive: Bool { controls == .point && motion.state == .on }

    /// Gun controls are in effect. They work without a gyroscope too (aim stays centred).
    var gunActive: Bool { controls == .gun }

    /// Gun: FIRE. Shoots on touch-down; if you're ducked it stands you up and shoots
    /// as soon as the TV will take the shot.
    func fire() {
        guard gunActive, isJoined, view?.screen == .game, view?.role == .shoot else { return }
        if ducked {
            ducked = false
            haptics.press()
        }
        let now = ProcessInfo.processInfo.systemUptime
        if gun.pull(now: now) { shoot() } else { firePending = true }
    }

    /// Gun: DUCK toggles cover. Ducking never fires and drops a queued shot.
    func toggleDuck() {
        guard gunActive, isJoined, view?.screen == .game, view?.role != .wait else { return }
        ducked.toggle()
        if ducked {
            gun.cancel()
            firePending = false
        }
        haptics.tap()
    }

    private func shoot() {
        firePending = false
        held = false
        quiet = false
        haptics.fire()
        sendInput(force: true) // this release is the shot, along this sample's aim
    }

    private func resetPad() {
        if held { release(send: false) }
        held = false
        gun = GunTrigger()
        firePending = false
        ducked = true
        drag = .zero
        motion.recenter()
    }

    /// Raise mode: a tap anywhere fires while you're up and aiming.
    func tapFire() {
        guard raiseActive, view?.role == .shoot, held else { return }
        fireGapUntil = ProcessInfo.processInfo.systemUptime + 0.28
        held = false
        quiet = false
        haptics.fire()
        sendInput(force: true) // this release is the shot
    }

    func press() {
        if gunActive { return }
        if raiseActive {
            tapFire()
            return
        }
        guard !held, isJoined else { return }
        quiet = false
        held = true
        drag = .zero
        motion.recenter()
        haptics.press()
        sendInput(force: true)
    }

    func dragged(dx: Double, dy: Double, width: Double) {
        guard held, !raiseActive, !gunActive else { return }
        drag = Aim.drag(dx: dx, dy: dy, width: width)
    }

    func release(send: Bool = true) {
        guard held else { return }
        if (raiseActive || gunActive) && send { return } // a tap, DUCK or lowering the phone lets go
        held = false
        if send {
            if view?.role == .shoot { haptics.fire() }
            sendInput(force: true) // the TV fires along this final sample's aim
        }
        drag = .zero
        motion.recenter()
    }

    /// App went to the background: let go of the button, reconnect on return.
    func scenePhaseChanged(active: Bool) {
        if !active {
            if (raiseActive || gunActive) && held {
                held = false
                quiet = true
                sendInput(force: true)
            }
            release()
        } else {
            socket?.kick()
        }
    }

    // MARK: loop

    private func startLoop() {
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 1.0 / 60, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.frame() }
        }
    }

    private func frame() {
        guard let s = session else { return }
        let now = ProcessInfo.processInfo.systemUptime
        if now - lastTick > 0.25 {
            lastTick = now
            s.tick()
            if case let .failed(f) = s.status {
                joinError = f == .full ? "That room already has two players." : "No room \u{201C}\(s.code)\u{201D}. Check the code on the TV."
                leave(keepCode: false)
                return
            }
        }
        let role = s.view?.role
        if role != lastRole {
            if role == .wait && held && !gunActive { release() }
            if gunActive { roleChanged(to: role) }
            lastRole = role
        }
        motionOn = motion.state == .on
        updateStance(role: role, now: now)
        if gunActive { updateGun(role: role, now: now) }
        let a = Aim.combine(motion.offset, drag)
        if a != aim { aim = a }
        if s.isJoined && s.connected { sendInput(force: false) }
    }

    private func updateStance(role: Role?, now: Double) {
        let was = stance.raised
        stance.update(up: motion.up)
        if stance.away.rounded() != tilt.rounded() { tilt = stance.away }
        if stance.raised != raised { raised = stance.raised }
        guard raiseActive, view?.screen == .game else {
            if raiseMode && held && motion.state == .on {
                held = false
                quiet = true
                sendInput(force: true)
            }
            return
        }
        if stance.raised && !was {
            motion.recenter() // aim starts dead centre each time you come up
            haptics.press()
        }
        let want = stance.raised && role != nil && role != .wait && now >= fireGapUntil
        if want != held {
            held = want
            quiet = !stance.raised // lowering ducks, it never fires
            sendInput(force: true)
        }
    }

    /// Gun: your turn to shoot starts standing with the aim dead centre on the enemy;
    /// their turn starts in cover.
    private func roleChanged(to role: Role?) {
        gun.cancel()
        firePending = false
        switch role {
        case .shoot:
            ducked = false
            motion.recenter()
        case .hide, .wait, nil:
            ducked = true
        }
    }

    private func updateGun(role: Role?, now: Double) {
        let playing = view?.screen == .game && role != nil && role != .wait
        if !playing {
            if held {
                held = false
                quiet = true
                sendInput(force: true)
            }
            gun.setUp(false, now: now)
            return
        }
        let want = gun.wantsUp(standing: !ducked, now: now)
        if want != held {
            held = want
            quiet = !want // ducking never fires
            sendInput(force: true)
        }
        gun.setUp(held, now: now)
        if held && role == .shoot && gun.poll(now: now) { shoot() }
        if firePending != gun.pending { firePending = gun.pending }
    }

    private func sendInput(force: Bool) {
        guard let s = session, s.isJoined else { return }
        let now = ProcessInfo.processInfo.systemUptime
        let a = Aim.combine(motion.offset, drag)
        aim = a
        guard throttle.shouldSend(held: held, aim: a, now: now, force: force) else { return }
        seq += 1
        s.send(.input(seq: seq, held: held, x: a.x, y: a.y, ct: now * 1000, quiet: !held && quiet))
    }

    private func send(_ m: CtrlMsg) {
        session?.send(m)
    }
}
