import { createServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import type {
  CtrlToServer,
  ServerToCtrl,
  ServerToTv,
  Slot,
  TvToServer,
} from "../../shared/protocol.ts";
import { Rooms, type Room } from "./rooms.ts";

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? "0.0.0.0";
const MAX_MSG = 4096;

const rooms = new Rooms();
type Kind = { kind: "tv"; room: Room } | { kind: "ctrl"; room: Room; slot: Slot } | { kind: "new" };
const meta = new WeakMap<WebSocket, Kind>();
const alive = new WeakMap<WebSocket, boolean>();

const send = (ws: WebSocket | null | undefined, msg: ServerToTv | ServerToCtrl) => {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
};

const http = createServer((req, res) => {
  if (req.url === "/health" || req.url === "/") {
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.rooms.size }));
    return;
  }
  res.writeHead(404).end();
});

const wss = new WebSocketServer({ server: http, maxPayload: MAX_MSG });

wss.on("connection", (ws) => {
  meta.set(ws, { kind: "new" });
  alive.set(ws, true);
  ws.on("pong", () => alive.set(ws, true));

  ws.on("message", (raw) => {
    let msg: TvToServer | CtrlToServer;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object" || typeof msg.t !== "string") return;
    if (msg.t === "ping") return send(ws, { t: "pong", id: msg.id });

    const m = meta.get(ws)!;
    if (m.kind === "new") return onHello(ws, msg);
    if (m.kind === "tv" && msg.t === "to") {
      const targets = msg.slot === "all" ? ([0, 1] as const) : [msg.slot];
      for (const s of targets) send(m.room.seats[s]?.sock as WebSocket | null, { t: "v", m: msg.m });
      return;
    }
    if (m.kind === "ctrl" && msg.t === "c") {
      send(m.room.tv as WebSocket | null, { t: "c", slot: m.slot, m: msg.m });
    }
  });

  ws.on("close", () => {
    const gone = rooms.drop(ws);
    if (!gone) return;
    const { room, who } = gone;
    if (who === "tv") {
      for (const s of room.seats) send(s?.sock as WebSocket | null, { t: "tv", up: false });
    } else {
      send(room.tv as WebSocket | null, { t: "peer", slot: who, up: false, name: room.seats[who]!.name });
    }
  });
});

function onHello(ws: WebSocket, msg: TvToServer | CtrlToServer) {
  if (msg.t === "host") {
    let room: Room | null = null;
    let resumed = false;
    if (msg.resume && typeof msg.resume.code === "string") {
      room = rooms.resume(msg.resume.code, String(msg.resume.token), ws);
      resumed = !!room;
    }
    room ??= rooms.create(ws);
    meta.set(ws, { kind: "tv", room });
    const players = ([0, 1] as const).flatMap((slot) => {
      const s = room!.seats[slot];
      return s ? [{ slot, name: s.name, up: !!s.sock }] : [];
    });
    send(ws, { t: "hosted", code: room.code, token: room.token, resumed, players });
    for (const s of room.seats) send(s?.sock as WebSocket | null, { t: "tv", up: true });
    log(`room ${room.code} ${resumed ? "resumed" : "created"}`);
    return;
  }
  if (msg.t === "join" && typeof msg.code === "string") {
    const r = rooms.join(msg.code, ws, msg.pid, msg.name);
    if ("error" in r) {
      send(ws, { t: "err", reason: r.error });
      return;
    }
    if (r.replaced) {
      meta.set(r.replaced as WebSocket, { kind: "new" });
      r.replaced.close();
    }
    meta.set(ws, { kind: "ctrl", room: r.room, slot: r.slot });
    send(ws, { t: "joined", code: r.room.code, slot: r.slot, pid: r.seat.pid });
    send(ws, { t: "tv", up: !!r.room.tv });
    send(r.room.tv as WebSocket | null, { t: "peer", slot: r.slot, up: true, name: r.seat.name });
    log(`room ${r.room.code} slot ${r.slot} joined (${r.seat.name})`);
    return;
  }
  send(ws, { t: "err", reason: "bad-request" });
}

// heartbeat: kill sockets that stop answering, sweep dead rooms
setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.get(ws)) {
      ws.terminate();
      continue;
    }
    alive.set(ws, false);
    ws.ping();
  }
  for (const code of rooms.sweep()) log(`room ${code} expired`);
}, 10_000).unref();

function log(s: string) {
  console.log(`[relay] ${new Date().toISOString().slice(11, 19)} ${s}`);
}

http.listen(PORT, HOST, () => log(`listening on ${HOST}:${PORT}`));
