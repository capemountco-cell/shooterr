// Tiny auto-reconnecting WebSocket wrapper used by the TV and controller.

export function relayUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const fromQuery = new URLSearchParams(location.search).get("relay");
  if (fromQuery) return fromQuery;
  if (env?.["VITE_RELAY_URL"]) return env["VITE_RELAY_URL"];
  // dev: Vite proxies /ws to the relay, so the page origin works for http and https alike
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
}

export class RelayClient<Out, In> {
  private ws: WebSocket | null = null;
  private retry = 0;
  private closed = false;
  connected = false;
  rtt = 0; // ms, page <-> relay
  private pingId = 0;
  private pingSent = new Map<number, number>();

  constructor(
    private url: string,
    private handlers: {
      onOpen: () => void;
      onMessage: (m: In) => void;
      onClose?: () => void;
    },
  ) {
    this.connect();
    setInterval(() => this.ping(), 2000);
  }

  private connect() {
    if (this.closed) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.connected = true;
      this.handlers.onOpen();
    };
    ws.onmessage = (e) => {
      let m: In & { t?: string; id?: number };
      try {
        m = JSON.parse(e.data as string);
      } catch {
        return;
      }
      if (m.t === "pong" && typeof m.id === "number") {
        const t0 = this.pingSent.get(m.id);
        if (t0 !== undefined) {
          const sample = performance.now() - t0;
          this.rtt = this.rtt ? this.rtt * 0.7 + sample * 0.3 : sample;
          this.pingSent.delete(m.id);
        }
        return;
      }
      this.handlers.onMessage(m);
    };
    ws.onclose = () => {
      const was = this.connected;
      this.connected = false;
      if (this.ws === ws) this.ws = null;
      if (was) this.handlers.onClose?.();
      const delay = Math.min(4000, 250 * 2 ** this.retry++);
      setTimeout(() => this.connect(), delay);
    };
    ws.onerror = () => ws.close();
  }

  send(m: Out) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private ping() {
    if (!this.connected) return;
    const id = ++this.pingId;
    this.pingSent.set(id, performance.now());
    if (this.pingSent.size > 10) this.pingSent.delete(this.pingSent.keys().next().value!);
    this.send({ t: "ping", id } as Out);
  }

  /** Drop the socket and reconnect (used after a fatal error such as a dead room). */
  reset() {
    this.ws?.close();
  }
}
