import { RelayClient, relayUrl } from "../../shared/relay-client.ts";
import { RealtimeTv, useRealtime } from "../../shared/rt-transport.ts";
import type { CtrlMsg, ServerToTv, Slot, TvMsg, TvToServer } from "../../shared/protocol.ts";

/** Latest input state + latency stats for one phone. */
export class PadState {
  connected = false;
  name = "";
  held = false;
  quiet = false;
  x = 0;
  y = 0;
  seq = 0;
  lastInputAt = 0;
  // latency
  rtt = 0; // TV <-> phone round trip through the relay, smoothed
  private offset: number | null = null; // phone clock - TV clock (ms)
  private bestRtt = Infinity;
  private bestAge = 0;
  lat: number[] = []; // one-way input latency samples (ms)
  rateCount = 0;
  rate = 0; // input msgs / s
  gaps = 0;

  onSample(m: Extract<CtrlMsg, { k: "in" }>, recvAt: number) {
    if (this.seq && m.s !== this.seq + 1) this.gaps++;
    this.seq = m.s;
    this.held = m.h === 1;
    this.quiet = m.q === 1;
    this.x = m.x;
    this.y = m.y;
    this.lastInputAt = recvAt;
    this.rateCount++;
    if (this.offset !== null) {
      const sentTv = m.ct - this.offset;
      const lat = recvAt - sentTv;
      this.lat.push(lat);
      if (this.lat.length > 120) this.lat.shift();
    }
  }

  onPong(sentAt: number, ct: number, now: number) {
    const rtt = now - sentAt;
    this.rtt = this.rtt ? this.rtt * 0.8 + rtt * 0.2 : rtt;
    // clock offset from the lowest-RTT recent sample (least queueing noise)
    this.bestAge++;
    if (rtt <= this.bestRtt || this.bestAge > 15) {
      this.bestRtt = rtt;
      this.bestAge = 0;
      this.offset = ct - (sentAt + rtt / 2);
    }
  }

  latencyStats() {
    if (!this.lat.length) return null;
    const s = [...this.lat].sort((a, b) => a - b);
    const avg = s.reduce((a, b) => a + b, 0) / s.length;
    return { avg, p95: s[Math.floor(s.length * 0.95)]!, max: s[s.length - 1]! };
  }
}

export class TvNet {
  code = "";
  pads: [PadState, PadState] = [new PadState(), new PadState()];
  onCmd?: (slot: Slot, m: Extract<CtrlMsg, { k: "cmd" }>) => void;
  onInput?: (slot: Slot) => void;
  onPeer?: (slot: Slot, up: boolean) => void;
  private client: { send(m: TvToServer): void; connected: boolean; rtt: number };
  readonly transport = useRealtime() ? "supabase" : "relay";
  private pingId = 0;
  private pings = new Map<number, number>();

  constructor() {
    const handlers = {
      onOpen: () => {
        const saved = sessionStorage.getItem(`hh:tv:${this.transport}`);
        const resume = saved ? (JSON.parse(saved) as { code: string; token: string }) : undefined;
        this.client.send({ t: "host", resume });
      },
      onMessage: (m: ServerToTv) => this.onMessage(m),
      onClose: () => {
        for (const p of this.pads) p.connected = false;
      },
    };
    this.client =
      this.transport === "supabase" ? new RealtimeTv(handlers) : new RelayClient<TvToServer, ServerToTv>(relayUrl(), handlers);
    setInterval(() => this.pingPads(), 1000);
    setInterval(() => {
      for (const p of this.pads) {
        p.rate = p.rateCount;
        p.rateCount = 0;
      }
    }, 1000);
  }

  get connected() {
    return this.client.connected;
  }
  get serverRtt() {
    return this.client.rtt;
  }

  private onMessage(m: ServerToTv) {
    switch (m.t) {
      case "hosted":
        this.code = m.code;
        sessionStorage.setItem(`hh:tv:${this.transport}`, JSON.stringify({ code: m.code, token: m.token }));
        for (const p of this.pads) p.connected = false;
        for (const p of m.players) {
          this.pads[p.slot].connected = p.up;
          this.pads[p.slot].name = p.name;
        }
        break;
      case "peer": {
        const pad = this.pads[m.slot];
        pad.connected = m.up;
        pad.name = m.name;
        if (!m.up) pad.held = false;
        this.onPeer?.(m.slot, m.up);
        break;
      }
      case "c": {
        const now = performance.now();
        const pad = this.pads[m.slot];
        if (m.m.k === "in") {
          pad.onSample(m.m, now);
          this.onInput?.(m.slot);
        } else if (m.m.k === "pong") {
          const sent = this.pings.get(m.m.id);
          if (sent !== undefined) pad.onPong(sent, m.m.ct, now);
        } else if (m.m.k === "cmd") this.onCmd?.(m.slot, m.m);
        break;
      }
    }
  }

  private pingPads() {
    const id = ++this.pingId;
    this.pings.set(id, performance.now());
    if (this.pings.size > 20) this.pings.delete(this.pings.keys().next().value!);
    this.toAll({ k: "ping", id });
  }

  to(slot: Slot, m: TvMsg) {
    if (this.pads[slot].connected) this.client.send({ t: "to", slot, m });
  }
  toAll(m: TvMsg) {
    this.client.send({ t: "to", slot: "all", m });
  }
}
