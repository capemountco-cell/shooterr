// Tiny synthesized sound effects (no audio assets needed).
let ctx: AudioContext | null = null;
let master: GainNode | null = null;

export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
}

function noise(dur: number) {
  const c = ctx!;
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const s = c.createBufferSource();
  s.buffer = buf;
  return s;
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slide = 0) {
  if (!ctx || !master) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, ctx.currentTime + dur);
  g.gain.setValueAtTime(vol, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  o.connect(g).connect(master);
  o.start();
  o.stop(ctx.currentTime + dur);
}

export const sfx = {
  shot() {
    if (!ctx || !master) return;
    const n = noise(0.35);
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 2200;
    const g = ctx.createGain();
    g.gain.value = 0.9;
    n.connect(f).connect(g).connect(master);
    n.start();
    tone(140, 0.18, "square", 0.25, 0.4);
  },
  hit: () => tone(880, 0.12, "triangle", 0.3, 1.5),
  head() {
    tone(1200, 0.1, "square", 0.2, 1.2);
    setTimeout(() => tone(1700, 0.2, "triangle", 0.25), 70);
  },
  chip: () => tone(300, 0.08, "triangle", 0.2, 0.5),
  tick: () => tone(1000, 0.04, "sine", 0.15),
  peek: () => tone(420, 0.05, "sine", 0.08, 1.3),
  bonus: () => tone(660, 0.25, "sine", 0.2, 1.5),
  win() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.25, "triangle", 0.25), i * 110));
  },
};
