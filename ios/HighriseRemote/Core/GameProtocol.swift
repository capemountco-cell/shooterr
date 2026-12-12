import Foundation

// Mirrors shared/protocol.ts and shared/rt-transport.ts in this repository.
// Phone and TV talk over one Supabase Realtime broadcast channel per room,
// topic "hh-room-<CODE>". Events:
//   join    phone → tv   { nonce, pid?, name? }
//   joined  tv → phone   { nonce, ok: true, slot, pid } | { nonce, ok: false, reason }
//   c       phone → tv   { pid, m: CtrlMsg }
//   v       tv → phone   { to: 0 | 1 | "all", m: TvMsg }
//   rping   phone → tv   { pid, id }     rpong  tv → phone  { pid, id }

enum Screen: String, Codable, Equatable { case lobby, game, over }
enum Role: String, Codable, Equatable { case shoot, hide, wait }
enum Difficulty: Int, CaseIterable, Identifiable {
    case easy = 0, normal = 1, hard = 2
    var id: Int { rawValue }
    var label: String { ["Easy", "Normal", "Hard"][rawValue] }
}

/// What the TV wants this phone to show. Sent whenever it changes.
struct CtrlView: Codable, Equatable {
    var screen: Screen
    var role: Role
    var name: String
    var color: String
    var host: Bool
    var hp: Double
    var maxHp: Double
    var ammo: Int
    var timeLeft: Double
    var rounds: [Int]
    var banner: String
    var canStart1v1: Bool
    var won: Bool?

    var myRounds: Int { rounds.first ?? 0 }
    var theirRounds: Int { rounds.count > 1 ? rounds[1] : 0 }
    var hpFraction: Double { maxHp > 0 ? max(0, min(1, hp / maxHp)) : 0 }
}

/// TV → phone
enum TvMsg: Equatable {
    case ping(id: Int)
    case view(CtrlView)
    case buzz([Int])

    init?(json: JSON) {
        switch json["k"]?.string {
        case "ping":
            guard let id = json["id"]?.int else { return nil }
            self = .ping(id: id)
        case "buzz":
            self = .buzz((json["p"]?.array ?? []).compactMap { $0.int })
        case "view":
            guard let v = json["v"], let view = try? JSONDecoder().decode(CtrlView.self, from: v.encoded()) else { return nil }
            self = .view(view)
        default:
            return nil
        }
    }
}

enum Command: String { case start1v1, startBot, rematch, lobby }

/// Phone → TV
enum CtrlMsg: Equatable {
    /// Input sample. seq increases by one per sample; ct is this phone's clock in ms.
    /// quiet: this release ducks without firing (the phone was lowered, raise-to-peek).
    case input(seq: Int, held: Bool, x: Double, y: Double, ct: Double, quiet: Bool = false)
    case pong(id: Int, ct: Double)
    case cmd(Command, difficulty: Difficulty? = nil)

    var json: JSON {
        switch self {
        case let .input(seq, held, x, y, ct, quiet):
            var o: [String: JSON] = ["k": "in", "s": .number(Double(seq)), "h": .number(held ? 1 : 0), "x": .number(x), "y": .number(y), "ct": .number(ct)]
            if quiet && !held { o["q"] = .number(1) }
            return .object(o)
        case let .pong(id, ct):
            return ["k": "pong", "id": .number(Double(id)), "ct": .number(ct)]
        case let .cmd(c, d):
            var o: [String: JSON] = ["k": "cmd", "c": .string(c.rawValue)]
            if let d { o["d"] = .number(Double(d.rawValue)) }
            return .object(o)
        }
    }
}

enum RoomCode {
    static let alphabet = Set("ABCDEFGHJKLMNPQRSTUVWXYZ23456789")
    static let length = 4

    /// Accepts a bare code ("k7xm"), the TV's QR link (https://…/play/?c=K7XM)
    /// or the app's own link (highrise://join?c=K7XM). Returns the upper-cased code.
    static func parse(_ raw: String) -> String? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.contains("://") || text.contains("?") {
            guard let comps = URLComponents(string: text),
                let c = comps.queryItems?.first(where: { $0.name == "c" })?.value
            else { return nil }
            return validate(c)
        }
        return validate(text)
    }

    static func validate(_ s: String) -> String? {
        let up = s.uppercased()
        guard up.count == length, up.allSatisfy({ alphabet.contains($0) }) else { return nil }
        return up
    }

    /// Keeps what the user types in the code box tidy: upper-case, alphabet only, max 4.
    static func sanitizeInput(_ s: String) -> String {
        String(s.uppercased().filter { alphabet.contains($0) }.prefix(length))
    }

    static func topic(_ code: String) -> String { "hh-room-\(code.uppercased())" }
}
