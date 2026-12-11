// Supabase Realtime transport. Drop-in replacement for the ws relay: it accepts
// the same envelopes (TvToServer / CtrlToServer) and emits the same ones
// (ServerToTv / ServerToCtrl), so the TV and controller code don't change.
// The TV does the relay's job of handing out seats.
//
// Channel protocol (topic hh-room-<CODE>, all "broadcast" events). The iOS app speaks this too:
//   join    ctrl → tv   { nonce, pid?, name? }
//   joined  tv → ctrl   { nonce, ok: true, slot, pid } | { nonce, ok: false, reason: "full" }
//   c       ctrl → tv   { pid, m: CtrlMsg }
//   v       tv → ctrl   { to: 0 | 1 | "all", m: TvMsg }
//   rping   ctrl → tv   { pid, id }      rpong  tv → ctrl  { pid, id }
// Liveness: phones send input at least every 500 ms, the TV pings every 1 s.

import { PhoenixChannel } from "./phoenix.ts";
import { SUPABASE_KEY, SUPABASE_URL, roomTopic } from "./config.ts";
import { CODE_ALPHABET, CODE_LEN, type CtrlToServer, type ServerToCtrl, type ServerToTv, type Slot, type TvToServer } from "./protocol.ts";

interface Handlers<In> {
  onOpen: () => void;
  onMessage: (m: In) => void;
  onClose?: () => void;
}

const SEAT_TIMEOUT_MS = 3500; // no input for this long -> phone is "down"
const SEAT_GRACE_MS = 20_000; // a down seat can be taken by someone else after this
const TV_TIMEOUT_MS = 4000;

const randomId = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
export function newRoomCode(): string {
  const b = crypto.getRandomValues(new Uint8Array(CODE_LEN));
  return Array.from(b, (x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join("");
}

interface Seat {
  pid: string;
  name: string;
  up: boolean;
  lastSeen: number;
}

export function cleanName(name: string | undefined, slot: Slot): string {
  const n = (name ?? "").replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 12);
  return n || `P${slot + 1}`;
}

/** Seat assignment, shared by the TV transport and its tests. */
export function assignSeat(seats: (Seat | null)[], pid: string | undefined, name: string | undefined, now: number): { slot: Slot; seat: Seat } | null {
  for (const slot of [0, 1] as const) {
    const s = seats[slot];
    if (s && pid && s.pid === pid) {
      s.up = true;
      s.lastSeen = now;
      if (name) s.name = cleanName(name, slot);
      return { slot, seat: s };
    }
  }
  for (const slot of [0, 1] as const) {
    const s = seats[slot];
    if (!s || (!s.up && now - s.lastSeen > SEAT_GRACE_MS)) {
      const seat = { pid: randomId(), name: cleanName(name, slot), up: true, lastSeen: now };
      seats[slot] = seat;
      return { slot, seat };
    }
  }
  return null;
}

export class RealtimeTv {
  connected = false;
  rtt = 0;
  private ch: PhoenixChannel | null = null;
  private code = "";
  private seats: (Seat | null)[] = [null, null];

  constructor(private h: Handlers<ServerToTv>) {
    queueMicrotask(() => h.onOpen());
    setInterval(() => this.sweep(), 1000);
  }

  private emit(m: ServerToTv) {
    this.h.onMessage(m);
  }

  send(m: TvToServer) {
    if (m.t === "ping") return this.emit({ t: "pong", id: m.id });
    if (m.t === "to") {
      this.ch?.broadcast("v", { to: m.slot, m: m.m });
      return;
    }
    if (m.t === "host") {
      const resumed = !!m.resume?.code;
      this.code = (m.resume?.code ?? newRoomCode()).toUpperCase();
      try {
        this.seats = JSON.parse(sessionStorage.getItem(`hh:seats:${this.code}`) ?? "[null,null]");
        for (const s of this.seats) if (s) s.up = false;
      } catch {
        this.seats = [null, null];
      }
      this.ch?.close();
      this.ch = new PhoenixChannel({
        url: SUPABASE_URL,
        key: SUPABASE_KEY,
        topic: roomTopic(this.code),
        onJoin: () => {
          this.connected = true;
          this.emit({
            t: "hosted",
            code: this.code,
            token: "rt",
            resumed,
            players: ([0, 1] as const).flatMap((slot) => {
              const s = this.seats[slot];
              return s ? [{ slot, name: s.name, up: s.up }] : [];
            }),
          });
        },
        onDrop: () => {
          this.connected = false;
          this.h.onClose?.();
        },
        onBroadcast: (ev, p) => this.onBroadcast(ev, p),
      });
    }
  }

  private save() {
    sessionStorage.setItem(`hh:seats:${this.code}`, JSON.stringify(this.seats));
  }

  private slotOf(pid: unknown): Slot | null {
    for (const slot of [0, 1] as const) if (this.seats[slot]?.pid === pid) return slot;
    return null;
  }

  private markUp(slot: Slot) {
    const s = this.seats[slot]!;
    s.lastSeen = performance.now();
    if (!s.up) {
      s.up = true;
      this.emit({ t: "peer", slot, up: true, name: s.name });
    }
  }

  private onBroadcast(ev: string, p: any) {
    if (!p || typeof p !== "object") return;
    if (ev === "join") {
      const r = assignSeat(this.seats, typeof p.pid === "string" ? p.pid : undefined, typeof p.name === "string" ? p.name : undefined, performance.now());
      if (!r) return this.ch?.broadcast("joined", { nonce: p.nonce, ok: false, reason: "full" });
      this.ch?.broadcast("joined", { nonce: p.nonce, ok: true, slot: r.slot, pid: r.seat.pid });
      this.save();
      this.emit({ t: "peer", slot: r.slot, up: true, name: r.seat.name });
      return;
    }
    const slot = this.slotOf(p.pid);
    if (slot === null) return;
    if (ev === "c" && p.m && typeof p.m === "object") {
      this.markUp(slot);
      this.emit({ t: "c", slot, m: p.m });
    } else if (ev === "rping") {
      this.markUp(slot);
      this.ch?.broadcast("rpong", { pid: p.pid, id: p.id });
    }
  }

  private sweep() {
    const now = performance.now();
    for (const slot of [0, 1] as const) {
      const s = this.seats[slot];
      if (s?.up && now - s.lastSeen > SEAT_TIMEOUT_MS) {
        s.up = false;
        s.lastSeen = now;
        this.emit({ t: "peer", slot, up: false, name: s.name });
      }
    }
  }

  reset() {}
}

export class RealtimeCtrl {
  connected = false;
  rtt = 0;
  private ch: PhoenixChannel | null = null;
  private code = "";
  private pid: string | undefined;
  private name: string | undefined;
  private slot: Slot | null = null;
  private nonce = "";
  private joinTimer: ReturnType<typeof setTimeout> | null = null;
  private tvSeen = 0;
  private tvUp = false;
  private pingId = 0;
  private pings = new Map<number, number>();

  constructor(private h: Handlers<ServerToCtrl>) {
    queueMicrotask(() => h.onOpen());
    setInterval(() => this.tick(), 1000);
  }

  private emit(m: ServerToCtrl) {
    this.h.onMessage(m);
  }

  send(m: CtrlToServer) {
    if (m.t === "join") {
      const code = m.code.toUpperCase();
      this.pid = m.pid;
      this.name = m.name;
      if (code !== this.code || !this.ch) {
        this.code = code;
        this.slot = null;
        this.ch?.close();
        this.ch = new PhoenixChannel({
          url: SUPABASE_URL,
          key: SUPABASE_KEY,
          topic: roomTopic(code),
          onJoin: () => {
            this.connected = true;
            // reconnected while seated: just remind the TV; otherwise ask for a seat
            if (this.slot !== null) this.announce();
            else this.requestSeat();
          },
          onDrop: () => {
            this.connected = false;
            this.h.onClose?.();
          },
          onBroadcast: (ev, p) => this.onBroadcast(ev, p),
        });
      } else if (this.ch.ready) this.requestSeat();
      return;
    }
    if (m.t === "c") {
      if (this.pid && this.slot !== null) this.ch?.broadcast("c", { pid: this.pid, m: m.m });
      return;
    }
    // m.t === "ping": the relay measured page<->relay; here we time a TV round trip instead (tick)
  }

  private lastAnnounce = 0;
  private announce(fresh = true) {
    if (fresh) this.nonce = randomId();
    this.lastAnnounce = performance.now();
    this.ch?.broadcast("join", { nonce: this.nonce, pid: this.pid, name: this.name });
  }

  private requestSeat(attempt = 0) {
    this.announce(attempt === 0);
    if (this.joinTimer) clearTimeout(this.joinTimer);
    this.joinTimer = setTimeout(() => {
      if (attempt < 3) return this.requestSeat(attempt + 1);
      // nobody answered: there's no TV hosting this code
      this.ch?.close();
      this.ch = null;
      this.code = "";
      this.connected = false;
      this.emit({ t: "err", reason: "no-room" });
    }, 1000);
  }

  private onBroadcast(ev: string, p: any) {
    if (!p || typeof p !== "object") return;
    if (ev === "joined" && p.nonce === this.nonce) {
      if (this.joinTimer) clearTimeout(this.joinTimer);
      if (!p.ok) {
        if (this.slot !== null) return; // already seated; a re-announce can't lose the seat
        this.ch?.close();
        this.ch = null;
        this.code = "";
        this.emit({ t: "err", reason: "full" });
        return;
      }
      this.slot = p.slot;
      this.pid = p.pid;
      this.seenTv();
      this.emit({ t: "joined", code: this.code, slot: p.slot, pid: p.pid });
      this.emit({ t: "tv", up: true });
      return;
    }
    if (ev === "v" && this.slot !== null && (p.to === "all" || p.to === this.slot)) {
      this.seenTv();
      this.emit({ t: "v", m: p.m });
    } else if (ev === "rpong" && p.pid === this.pid) {
      const t0 = this.pings.get(p.id);
      if (t0 !== undefined) {
        const s = performance.now() - t0;
        this.rtt = this.rtt ? this.rtt * 0.7 + s * 0.3 : s;
        this.pings.delete(p.id);
      }
    }
  }

  private seenTv() {
    this.tvSeen = performance.now();
    if (!this.tvUp) {
      this.tvUp = true;
      if (this.slot !== null) this.emit({ t: "tv", up: true });
    }
  }

  private tick() {
    if (this.slot === null || !this.ch?.ready) return;
    if (this.tvUp && performance.now() - this.tvSeen > TV_TIMEOUT_MS) {
      this.tvUp = false;
      this.emit({ t: "tv", up: false });
    }
    // TV quiet (reloading, asleep): keep re-announcing so it seats us again, without giving up
    if (!this.tvUp && performance.now() - this.lastAnnounce >= 2000) this.announce();
    const id = ++this.pingId;
    this.pings.set(id, performance.now());
    if (this.pings.size > 10) this.pings.delete(this.pings.keys().next().value!);
    this.ch.broadcast("rping", { pid: this.pid, id });
  }

  reset() {
    this.ch?.close();
    this.ch = null;
  }
}

/** Hosted builds use Supabase Realtime; `npm run game` (dev) uses the local ws relay. */
export function useRealtime(): boolean {
  const q = new URLSearchParams(location.search).get("transport");
  if (q) return q === "rt" || q === "supabase";
  const env = (import.meta as unknown as { env?: Record<string, string | boolean | undefined> }).env;
  if (env?.["VITE_TRANSPORT"]) return env["VITE_TRANSPORT"] === "rt";
  return !env?.["DEV"];
}
