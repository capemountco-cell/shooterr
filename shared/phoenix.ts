// Minimal Supabase Realtime (Phoenix channels v1 JSON) client: one broadcast
// channel, auto-reconnect, heartbeats. No dependencies. The iOS app implements
// the same wire format in Swift (ios/HighriseRemote/Realtime.swift).

export interface PhoenixOptions {
  url: string; // https://<ref>.supabase.co
  key: string;
  topic: string;
  onJoin: () => void;
  onBroadcast: (event: string, payload: any) => void;
  onDrop?: () => void;
}

export class PhoenixChannel {
  private ws: WebSocket | null = null;
  private ref = 0;
  private joinRef = "";
  private joined = false;
  private closed = false;
  private retry = 0;
  private hb: ReturnType<typeof setInterval> | null = null;

  constructor(private o: PhoenixOptions) {
    this.connect();
  }

  get ready() {
    return this.joined;
  }

  private connect() {
    if (this.closed) return;
    const wsUrl = `${this.o.url.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${encodeURIComponent(this.o.key)}&vsn=1.0.0`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;
    ws.onopen = () => {
      this.joinRef = String(++this.ref);
      this.raw({
        topic: `realtime:${this.o.topic}`,
        event: "phx_join",
        payload: { config: { broadcast: { self: false, ack: false }, presence: { key: "" }, private: false }, access_token: this.o.key },
        ref: this.joinRef,
        join_ref: this.joinRef,
      });
      this.hb = setInterval(() => this.raw({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(++this.ref) }), 25_000);
    };
    ws.onmessage = (e) => {
      let m: { event: string; payload: any; ref?: string };
      try {
        m = JSON.parse(e.data as string);
      } catch {
        return;
      }
      if (m.event === "phx_reply" && m.ref === this.joinRef) {
        if (m.payload?.status === "ok") {
          this.joined = true;
          this.retry = 0;
          this.o.onJoin();
        } else ws.close();
      } else if (m.event === "broadcast" && m.payload) {
        this.o.onBroadcast(m.payload.event, m.payload.payload);
      } else if (m.event === "phx_error" || m.event === "phx_close") {
        ws.close();
      }
    };
    ws.onclose = () => {
      if (this.hb) clearInterval(this.hb);
      const was = this.joined;
      this.joined = false;
      if (this.ws === ws) this.ws = null;
      if (was) this.o.onDrop?.();
      if (this.closed) return;
      setTimeout(() => this.connect(), Math.min(5000, 300 * 2 ** this.retry++));
    };
    ws.onerror = () => ws.close();
  }

  private raw(m: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  broadcast(event: string, payload: unknown) {
    if (!this.joined) return;
    this.raw({
      topic: `realtime:${this.o.topic}`,
      event: "broadcast",
      payload: { type: "broadcast", event, payload },
      ref: String(++this.ref),
      join_ref: this.joinRef,
    });
  }

  close() {
    this.closed = true;
    this.ws?.close();
  }
}
