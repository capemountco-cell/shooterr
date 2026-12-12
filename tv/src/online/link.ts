// One match between two phones, on its own broadcast channel "hh-match-<room>".
//   hi {p}                both, until the other side is heard; answered with hey {p}
//   pg {t} / po {t}       once a second each way: round-trip time and liveness
//   ready {}              "Ready now" on the matched screen
//   go {}                 host → guest: the match starts
//   in {h, x, y}          guest → host input (~30 Hz while it changes, 4 Hz keepalive)
//   st Snapshot           host → guest (20 Hz)
//   shot {…}              host → guest, as it happens
//   rematch {}  skip {}  bye {}
import { PhoenixChannel } from "../../../shared/phoenix.ts";
import { SUPABASE_KEY, SUPABASE_URL } from "../../../shared/config.ts";

export class MatchLink {
  lastHeard = 0;
  heard = false;
  rtt = 0;
  private ch: PhoenixChannel;
  private hi: ReturnType<typeof setInterval>;
  private ping: ReturnType<typeof setInterval>;

  constructor(
    readonly room: string,
    private hello: () => object,
    private onMsg: (ev: string, m: any) => void,
  ) {
    this.ch = new PhoenixChannel({
      url: SUPABASE_URL,
      key: SUPABASE_KEY,
      topic: `hh-match-${room}`,
      onJoin: () => this.send("hi", this.hello()),
      onBroadcast: (ev, m) => {
        m = m && typeof m === "object" ? m : {};
        this.lastHeard = performance.now();
        this.heard = true;
        if (ev === "hi") this.send("hey", this.hello());
        if (ev === "pg") return this.send("po", { t: m.t });
        if (ev === "po") {
          const r = performance.now() - Number(m.t);
          if (r >= 0 && r < 10_000) this.rtt = this.rtt ? this.rtt * 0.7 + r * 0.3 : r;
          return;
        }
        this.onMsg(ev, m);
      },
    });
    this.hi = setInterval(() => {
      if (!this.heard) this.send("hi", this.hello());
      else clearInterval(this.hi);
    }, 500);
    this.ping = setInterval(() => this.heard && this.send("pg", { t: performance.now() }), 1000);
  }

  get ready() {
    return this.ch.ready;
  }

  send(ev: string, m: object) {
    this.ch.broadcast(ev, m);
  }

  close(bye = true) {
    clearInterval(this.hi);
    clearInterval(this.ping);
    if (bye) this.send("bye", {});
    // let the goodbye get out before the socket closes
    setTimeout(() => this.ch.close(), 150);
  }
}
