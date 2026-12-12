import Foundation

enum Config {
    /// Supabase project that carries the realtime room channels (shared/config.ts).
    /// The publishable key is meant to ship in client apps: it can only use
    /// Realtime broadcast here, and the app keeps no other secrets.
    static let supabaseURL = "https://qxicmbqqyedtggaowvrr.supabase.co"
    static let supabaseKey = "sb_publishable_2DraoIRP7pOVEWa6syJeFQ_iA6qyw5M"

    /// Where the TV page lives, shown on the join screen.
    static let tvURL = "shooterr.lovable.app/tv"
}

/// Small persisted settings (UserDefaults).
struct Store {
    let defaults: UserDefaults

    init(_ defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    var name: String {
        get { defaults.string(forKey: "hh.name") ?? "" }
        nonmutating set { defaults.set(newValue, forKey: "hh.name") }
    }

    var sensitivity: Double {
        get { defaults.object(forKey: "hh.sens") as? Double ?? 1 }
        nonmutating set { defaults.set(newValue, forKey: "hh.sens") }
    }

    /// Raise to peek (true) or hold the button (false).
    var raiseMode: Bool {
        get { defaults.object(forKey: "hh.raise.on") as? Bool ?? true }
        nonmutating set { defaults.set(newValue, forKey: "hh.raise.on") }
    }

    var raiseAngle: Double {
        get { defaults.object(forKey: "hh.raise.angle") as? Double ?? StanceDetector.defaultRaiseAngle }
        nonmutating set { defaults.set(newValue, forKey: "hh.raise.angle") }
    }

    func pid(for code: String) -> String? {
        defaults.string(forKey: "hh.pid.\(code)")
    }

    func setPid(_ pid: String, for code: String) {
        defaults.set(pid, forKey: "hh.pid.\(code)")
    }

    /// The last room joined, offered as "Rejoin" for a while (rooms live as long as the TV page).
    var lastRoom: (code: String, at: Date)? {
        guard let code = defaults.string(forKey: "hh.last.code"),
            let at = defaults.object(forKey: "hh.last.at") as? Date
        else { return nil }
        return (code, at)
    }

    func setLastRoom(_ code: String?) {
        defaults.set(code, forKey: "hh.last.code")
        defaults.set(code == nil ? nil : Date(), forKey: "hh.last.at")
    }
}
