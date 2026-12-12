// Random online matchmaking over Supabase Realtime broadcast. No database, no server:
// everyone looking for a game sits on one lobby channel and pairs up peer to peer.
//
// Lobby channel "hh-lobby":
//   seek    { id, t, p: Profile, skip: string[] }   every second while searching
//   propose { to, from, room, p }                   lower id → higher id only
//   accept  { to, from, room, p }   |   decline { to, from }
// Only the lower id proposes, and a client with its own proposal out turns others
// down, so the highest searcher can always accept: no deadlock, no double match.
// The match itself then runs on its own channel "hh-match-<room>" (see match.ts).

import { PhoenixChannel } from "../../../shared/phoenix.ts";
import { SUPABASE_KEY, SUPABASE_URL } from "../../../shared/config.ts";
import type { Profile } from "../game.ts";
import { cleanProfile } from "./profile.ts";

const SEEK_EVERY = 1000;
const SEEN_FOR = 2600; // a seeker counts as present this long after its last seek
const PROPOSAL_TIMEOUT = 2500;
const SKIP_FOR = 60_000; // someone you skipped (or who skipped you) isn't offered again for this long
const COOLDOWN = 4000; // after a decline, don't propose to the same peer for this long

export interface Found {
  room: string;
  host: boolean; // the lower id hosts (simulates) the match
  them: Profile;
  themId: string;
}

interface Seeker {
  t: number;
  p: Profile;
  skip: string[];
  seen: number;
}

const rid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

export class Matchmaker {
  readonly id = `${Date.now().toString(36)}${rid()}`;
  searching = false;
  onFound?: (f: Found) => void;
  onCount?: (n: number) => void;

  private ch: PhoenixChannel;
  private since = 0;
  private seekers = new Map<string, Seeker>();
  private skipped = new Map<string, number>(); // id -> until
  private cooldown = new Map<string, number>();
  private pending: { to: string; room: string; at: number } | null = null;
  private timer: ReturnType<typeof setInterval>;

  constructor(private me: () => Profile) {
    this.ch = new PhoenixChannel({
      url: SUPABASE_URL,
      key: SUPABASE_KEY,
      topic: "hh-lobby",
      onJoin: () => this.searching && this.tick(),
      onBroadcast: (ev, p) => this.onMsg(ev, p),
    });
    this.timer = setInterval(() => this.tick(), SEEK_EVERY);
  }

  get online() {
    return this.ch.ready;
  }

  /** Players seen searching in the last few seconds (not counting you). */
  get waiting() {
    const now = Date.now();
    return [...this.seekers.values()].filter((s) => now - s.seen < SEEN_FOR).length;
  }

  start() {
    if (this.searching) return;
    this.searching = true;
    this.since = Date.now();
    this.pending = null;
    this.tick();
  }

  stop() {
    this.searching = false;
    this.pending = null;
  }

  /** Don't pair with this player again for a minute. */
  skip(id: string) {
    this.skipped.set(id, Date.now() + SKIP_FOR);
  }

  close() {
    clearInterval(this.timer);
    this.ch.close();
  }

  private skipList(now: number) {
    for (const [id, until] of this.skipped) if (until < now) this.skipped.delete(id);
    return [...this.skipped.keys()];
  }

  private eligible(id: string, s: Seeker, now: number) {
    return (
      now - s.seen < SEEN_FOR &&
      !this.skipped.has(id) &&
      !s.skip.includes(this.id) &&
      (this.cooldown.get(id) ?? 0) < now
    );
  }

  private tick() {
    const now = Date.now();
    for (const [id, s] of this.seekers) if (now - s.seen > SEEN_FOR * 3) this.seekers.delete(id);
    this.onCount?.(this.waiting);
    if (!this.searching || !this.ch.ready) return;
    this.ch.broadcast("seek", { id: this.id, t: this.since, p: this.me(), skip: this.skipList(now) });
    if (this.pending && now - this.pending.at > PROPOSAL_TIMEOUT) {
      this.cooldown.set(this.pending.to, now + COOLDOWN);
      this.pending = null;
    }
    if (this.pending) return;
    // propose to the longest-waiting eligible player with a higher id
    let best: [string, Seeker] | null = null;
    for (const [id, s] of this.seekers) {
      if (id <= this.id || !this.eligible(id, s, now)) continue;
      if (!best || s.t < best[1].t || (s.t === best[1].t && id < best[0])) best = [id, s];
    }
    if (!best) return;
    const room = `${this.id.slice(-6)}${rid()}`;
    this.pending = { to: best[0], room, at: now };
    this.ch.broadcast("propose", { to: best[0], from: this.id, room, p: this.me() });
  }

  private onMsg(ev: string, m: any) {
    if (!m || typeof m !== "object") return;
    const now = Date.now();
    if (ev === "seek") {
      if (typeof m.id !== "string" || m.id === this.id) return;
      this.seekers.set(m.id, {
        t: Number(m.t) || now,
        p: cleanProfile(m.p),
        skip: Array.isArray(m.skip) ? m.skip.filter((x: unknown) => typeof x === "string").slice(0, 200) : [],
        seen: now,
      });
      return;
    }
    if (m.to !== this.id || typeof m.from !== "string") return;
    if (ev === "propose") {
      const s = this.seekers.get(m.from);
      const ok =
        this.searching && !this.pending && m.from < this.id && typeof m.room === "string" && (!s || this.eligible(m.from, s, now)) && !this.skipped.has(m.from);
      if (!ok) {
        this.ch.broadcast("decline", { to: m.from, from: this.id });
        return;
      }
      this.ch.broadcast("accept", { to: m.from, from: this.id, room: m.room, p: this.me() });
      this.found({ room: m.room, host: false, them: cleanProfile(m.p), themId: m.from });
    } else if (ev === "accept") {
      if (!this.searching || !this.pending || this.pending.to !== m.from || this.pending.room !== m.room) return;
      this.found({ room: m.room, host: true, them: cleanProfile(m.p), themId: m.from });
    } else if (ev === "decline") {
      if (this.pending?.to !== m.from) return;
      this.cooldown.set(m.from, now + COOLDOWN);
      this.pending = null;
    }
  }

  private found(f: Found) {
    this.searching = false;
    this.pending = null;
    this.seekers.delete(f.themId);
    this.onFound?.(f);
  }
}
