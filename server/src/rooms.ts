import { randomBytes, randomUUID } from "node:crypto";
import { CODE_ALPHABET, CODE_LEN, type Slot } from "../../shared/protocol.ts";

/** Minimal socket surface so the room logic is testable without ws. */
export interface Sock {
  send(data: string): void;
  close(): void;
}

export interface PlayerSeat {
  pid: string;
  name: string;
  sock: Sock | null;
  /** when the seat lost its socket (ms), for the reconnect grace period */
  downSince: number;
}

export interface Room {
  code: string;
  token: string;
  tv: Sock | null;
  tvDownSince: number;
  seats: [PlayerSeat | null, PlayerSeat | null];
  createdAt: number;
}

export const SEAT_GRACE_MS = 20_000; // a dropped phone keeps its seat this long
export const ROOM_TTL_MS = 120_000; // room dies this long after the TV leaves

export class Rooms {
  readonly rooms = new Map<string, Room>();
  private now: () => number;
  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  newCode(): string {
    for (let attempt = 0; attempt < 1000; attempt++) {
      const bytes = randomBytes(CODE_LEN);
      let code = "";
      for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
      if (!this.rooms.has(code)) return code;
    }
    throw new Error("room space exhausted");
  }

  create(tv: Sock): Room {
    const room: Room = {
      code: this.newCode(),
      token: randomUUID(),
      tv,
      tvDownSince: 0,
      seats: [null, null],
      createdAt: this.now(),
    };
    this.rooms.set(room.code, room);
    return room;
  }

  resume(code: string, token: string, tv: Sock): Room | null {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.token !== token) return null;
    if (room.tv && room.tv !== tv) room.tv.close();
    room.tv = tv;
    room.tvDownSince = 0;
    return room;
  }

  /** Seat a controller. Returns the slot, or an error string. */
  join(
    code: string,
    sock: Sock,
    pid: string | undefined,
    name: string | undefined,
  ): { room: Room; slot: Slot; seat: PlayerSeat; replaced: Sock | null } | { error: "no-room" | "full" } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { error: "no-room" };
    const now = this.now();

    // 1. reconnect: same pid takes back its own seat
    for (const slot of [0, 1] as const) {
      const seat = room.seats[slot];
      if (seat && pid && seat.pid === pid) {
        const replaced = seat.sock && seat.sock !== sock ? seat.sock : null;
        seat.sock = sock;
        seat.downSince = 0;
        if (name) seat.name = cleanName(name, slot);
        return { room, slot, seat, replaced };
      }
    }
    // 2. empty seat, or a seat whose phone has been gone past the grace period
    for (const slot of [0, 1] as const) {
      const seat = room.seats[slot];
      const free = !seat || (!seat.sock && now - seat.downSince > SEAT_GRACE_MS);
      if (free) {
        const fresh: PlayerSeat = { pid: randomUUID(), name: cleanName(name, slot), sock, downSince: 0 };
        room.seats[slot] = fresh;
        return { room, slot, seat: fresh, replaced: null };
      }
    }
    return { error: "full" };
  }

  /** Mark a socket gone. Returns what it was attached to. */
  drop(sock: Sock): { room: Room; who: "tv" | Slot } | null {
    for (const room of this.rooms.values()) {
      if (room.tv === sock) {
        room.tv = null;
        room.tvDownSince = this.now();
        return { room, who: "tv" };
      }
      for (const slot of [0, 1] as const) {
        const seat = room.seats[slot];
        if (seat && seat.sock === sock) {
          seat.sock = null;
          seat.downSince = this.now();
          return { room, who: slot };
        }
      }
    }
    return null;
  }

  sweep(): string[] {
    const dead: string[] = [];
    const now = this.now();
    for (const [code, room] of this.rooms) {
      if (!room.tv && now - room.tvDownSince > ROOM_TTL_MS) {
        for (const s of room.seats) s?.sock?.close();
        this.rooms.delete(code);
        dead.push(code);
      }
    }
    return dead;
  }
}

export function cleanName(name: string | undefined, slot: Slot): string {
  const n = (name ?? "").replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 12);
  return n || `P${slot + 1}`;
}
