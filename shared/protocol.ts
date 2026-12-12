// Wire protocol shared by tv, controller and server.
// The server is a thin relay: it only understands the envelope (t: ...).
// Everything inside `m` is opaque to it and is defined by the TV/controller pair.

export type Slot = 0 | 1;

// ---------- envelopes ----------
export type TvToServer =
  | { t: "host"; resume?: { code: string; token: string } }
  | { t: "to"; slot: Slot | "all"; m: TvMsg }
  | { t: "ping"; id: number };

export type ServerToTv =
  | { t: "hosted"; code: string; token: string; resumed: boolean; players: PeerInfo[] }
  | { t: "peer"; slot: Slot; up: boolean; name: string }
  | { t: "c"; slot: Slot; m: CtrlMsg }
  | { t: "pong"; id: number }
  | { t: "err"; reason: string };

export type CtrlToServer =
  | { t: "join"; code: string; pid?: string; name?: string }
  | { t: "c"; m: CtrlMsg }
  | { t: "ping"; id: number };

export type ServerToCtrl =
  | { t: "joined"; code: string; slot: Slot; pid: string }
  | { t: "tv"; up: boolean }
  | { t: "v"; m: TvMsg }
  | { t: "pong"; id: number }
  | { t: "err"; reason: "no-room" | "full" | "bad-request" };

export interface PeerInfo {
  slot: Slot;
  name: string;
  up: boolean;
}

// ---------- payloads (TV <-> controller) ----------
export type Difficulty = 0 | 1 | 2;

/** Controller -> TV */
export type CtrlMsg =
  /** input sample. s=seq, h=held, x/y aim in [-1,1], ct=controller clock (ms).
   *  q=1: a release that should NOT fire (the phone was lowered to duck, raise-to-peek controls). */
  | { k: "in"; s: number; h: 0 | 1; x: number; y: number; ct: number; q?: 0 | 1 }
  /** reply to a TV latency ping, ct=controller clock at reply */
  | { k: "pong"; id: number; ct: number }
  | { k: "cmd"; c: "start1v1" | "startBot" | "rematch" | "lobby"; d?: Difficulty };

export type Role = "shoot" | "hide" | "wait";
export type Screen = "lobby" | "game" | "over";

export interface CtrlView {
  screen: Screen;
  role: Role;
  name: string;
  color: string;
  host: boolean;
  hp: number;
  maxHp: number;
  ammo: number;
  timeLeft: number;
  rounds: [number, number]; // [mine, theirs]
  banner: string;
  canStart1v1: boolean;
  won?: boolean;
}

/** TV -> controller */
export type TvMsg =
  | { k: "ping"; id: number }
  | { k: "view"; v: CtrlView }
  | { k: "buzz"; p: number[] };

export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LEN = 4;
