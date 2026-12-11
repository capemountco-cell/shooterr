// End-to-end test of the relay: spins up the real server and talks to it with ws.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";

const PORT = 18787;
const URL = `ws://127.0.0.1:${PORT}/ws`;
let proc: ChildProcess;

before(async () => {
  proc = spawn(process.execPath, ["src/index.ts"], { env: { ...process.env, PORT: String(PORT) }, stdio: "pipe" });
  await new Promise<void>((res) => proc.stdout!.on("data", (d) => String(d).includes("listening") && res()));
});
after(() => proc.kill());

function client() {
  const ws = new WebSocket(URL);
  const inbox: any[] = [];
  const waiters: Array<(m: any) => void> = [];
  ws.on("message", (d) => {
    const m = JSON.parse(String(d));
    const w = waiters.shift();
    w ? w(m) : inbox.push(m);
  });
  return {
    ws,
    open: () => new Promise((r) => ws.once("open", r)),
    send: (m: unknown) => ws.send(JSON.stringify(m)),
    next: (): Promise<any> =>
      inbox.length ? Promise.resolve(inbox.shift()) : new Promise((r) => waiters.push(r)),
    close: () => ws.close(),
  };
}

test("host, join, relay both ways, reconnect", async () => {
  const tv = client();
  await tv.open();
  tv.send({ t: "host" });
  const hosted = await tv.next();
  assert.equal(hosted.t, "hosted");
  assert.match(hosted.code, /^[A-Z2-9]{4}$/);

  const p1 = client();
  await p1.open();
  p1.send({ t: "join", code: hosted.code.toLowerCase(), name: "Ana" });
  const j1 = await p1.next();
  assert.deepEqual([j1.t, j1.slot], ["joined", 0]);
  assert.equal((await p1.next()).t, "tv");
  assert.deepEqual(await tv.next(), { t: "peer", slot: 0, up: true, name: "Ana" });

  const p2 = client();
  await p2.open();
  p2.send({ t: "join", code: hosted.code });
  const j2 = await p2.next();
  assert.equal(j2.slot, 1);
  await p2.next();
  await tv.next();

  // third phone is refused
  const p3 = client();
  await p3.open();
  p3.send({ t: "join", code: hosted.code });
  assert.deepEqual(await p3.next(), { t: "err", reason: "full" });
  p3.close();

  // controller -> tv
  p2.send({ t: "c", m: { k: "in", s: 1, h: 1, x: 0.5, y: 0, ct: 1 } });
  const fwd = await tv.next();
  assert.deepEqual(fwd, { t: "c", slot: 1, m: { k: "in", s: 1, h: 1, x: 0.5, y: 0, ct: 1 } });

  // tv -> one controller
  tv.send({ t: "to", slot: 0, m: { k: "buzz", p: [30] } });
  assert.deepEqual(await p1.next(), { t: "v", m: { k: "buzz", p: [30] } });

  // reconnect with pid keeps the slot
  p1.close();
  assert.equal((await tv.next()).up, false);
  const p1b = client();
  await p1b.open();
  p1b.send({ t: "join", code: hosted.code, pid: j1.pid });
  const j1b = await p1b.next();
  assert.deepEqual([j1b.slot, j1b.pid], [0, j1.pid]);

  // TV resume keeps the room
  tv.close();
  assert.deepEqual(await p1b.next(), { t: "tv", up: true });
  assert.deepEqual(await p1b.next(), { t: "tv", up: false });
  const tv2 = client();
  await tv2.open();
  tv2.send({ t: "host", resume: { code: hosted.code, token: hosted.token } });
  const re = await tv2.next();
  assert.equal(re.resumed, true);
  assert.equal(re.code, hosted.code);
  assert.equal(re.players.length, 2);

  // unknown room
  const px = client();
  await px.open();
  px.send({ t: "join", code: "ZZZZ" });
  assert.deepEqual(await px.next(), { t: "err", reason: "no-room" });

  for (const c of [p1b, p2, tv2, px]) c.close();
});
