#!/usr/bin/env node
// Generates the game's 2D art (logo, portraits, skyline, icon) with the OpenAI
// Images API and writes them into tv/public/art and controller/public/art.
//
//   OPENAI_API_KEY=sk-... npm run game:art            # generate missing images
//   OPENAI_API_KEY=sk-... npm run game:art -- --force # regenerate everything
//   npm run game:art -- --only=logo,skyline           # just some of them
//
// All prompts describe original characters and branding. The 3D scene itself is
// built from primitives in code; these images are UI art only.
import { mkdir, writeFile, copyFile, access } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = [join(root, "tv/public/art"), join(root, "controller/public/art")];
const MODEL = process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-2";
const API = process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";
const key = process.env.OPENAI_API_KEY;
if (!key) {
  console.error("Set OPENAI_API_KEY first.");
  process.exit(1);
}
const force = process.argv.includes("--force");
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");

const STYLE =
  "Stylized low-poly 3D game art, flat-shaded faceted polygons, clean bold shapes, bright saturated daylight palette, soft ambient light, no text unless asked, no watermark, no signature.";
const PORTRAIT =
  "Square character portrait for a game HUD, head and shoulders, three-quarter view facing the camera, centered, fills the frame, simple flat colored background.";

const ASSETS = [
  {
    id: "logo",
    size: "1536x1024",
    chroma: true, // rendered on flat magenta, keyed out by scripts/post-art.py
    prompt:
      'Video game title logo that reads exactly "HIGHRISE HOLDOUT" on two lines: "HIGHRISE" on top in chunky blocky letters painted safety-orange with a thick dark navy outline, "HOLDOUT" below in steel-white blocky letters with the same outline. A small yellow construction hard hat sits on the first letter, a thin crosshair ring overlaps the letter O in HOLDOUT, and a strip of yellow-and-black hazard tape runs behind the words. Bold, playful, readable from across a room. The whole background is one perfectly flat solid magenta color (#FF00FF) with no gradient, no shadow on it and no scene; do not use magenta or pink anywhere in the logo itself.',
  },
  {
    id: "portrait-a",
    size: "1024x1024",
    prompt: `${PORTRAIT} "Rivet": a confident young woman who works as a rooftop steel rigger, warm brown skin, short dark curly hair under a glossy yellow construction hard hat, wearing a hi-vis orange vest with white reflective stripes over a navy work shirt, a smudge of dust on one cheek, determined half-smile. Background: warm orange gradient. ${STYLE}`,
  },
  {
    id: "portrait-b",
    size: "1024x1024",
    prompt: `${PORTRAIT} "Magpie": a lanky bike courier in his twenties, deep brown skin, thin mustache, wearing a cream-white knit beanie, wraparound teal tinted visor goggles pushed up on the forehead, dark navy windbreaker with a cream collar, a courier bag strap across the chest, smug grin. Background: cool cyan gradient. ${STYLE}`,
  },
  {
    id: "portrait-bot",
    size: "1024x1024",
    prompt: `${PORTRAIT} "UNIT-7": a boxy friendly-but-menacing construction maintenance robot, gunmetal grey painted panels with scuffed yellow hazard stripes, one large glowing cyan camera eye in a rectangular visor, a thin antenna with a red blinking tip, small rivets and bolts. Background: dark teal gradient. ${STYLE}`,
  },
  {
    id: "skyline",
    size: "1536x1024",
    prompt: `Wide panoramic backdrop of a distant modern city skyline seen from a rooftop, for use as a 3D game skybox. Clear bright blue sky with a few soft puffy clouds in the top half, hazy pale glass towers and apartment blocks along the horizon in the lower third, a strip of calm sea on one side, two distant yellow tower cranes. Atmospheric perspective, low contrast, gentle haze. No foreground objects, no people, no text. The left and right edges should continue naturally so it can repeat horizontally. ${STYLE}`,
  },
  {
    id: "icon",
    size: "1024x1024",
    prompt: `App icon: a glossy yellow construction hard hat with a red sniper crosshair ring centered over it, on a rounded-square safety-orange background with a subtle hazard-stripe border. Simple, bold, reads well at 32 pixels. ${STYLE}`,
  },
];

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function generate(a) {
  const body = {
    model: MODEL,
    prompt: a.prompt,
    size: a.size,
    quality: process.env.OPENAI_IMAGE_QUALITY ?? "medium",
    output_format: "webp",
    output_compression: 82,
    n: 1,
  };
  const res = await fetch(`${API}/images/generations`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${a.id}: ${res.status} ${JSON.stringify(json.error ?? json)}`);
  return Buffer.from(json.data[0].b64_json, "base64");
}

for (const dir of OUT) await mkdir(dir, { recursive: true });
const todo = ASSETS.filter((a) => !only || only.includes(a.id));
const results = await Promise.allSettled(
  todo.map(async (a) => {
    const target = join(OUT[0], `${a.id}.webp`);
    if (!force && (await exists(target))) {
      console.log(`skip ${a.id} (exists, use --force to regenerate)`);
      return;
    }
    console.log(`generating ${a.id} (${a.size}) …`);
    const buf = await generate(a);
    await writeFile(target, buf);
    console.log(`  wrote ${a.id}.webp (${(buf.length / 1024).toFixed(0)} KB)`);
  }),
);
for (const r of results) if (r.status === "rejected") console.error(`FAILED ${r.reason.message}`);

// key out the logo's magenta backdrop, shrink the favicon (needs python3 + Pillow)
try {
  execFileSync("python3", [join(root, "scripts/post-art.py"), OUT[0]], { stdio: "inherit" });
} catch {
  console.warn("post-processing skipped: install python3 + Pillow, then run scripts/post-art.py tv/public/art");
}
for (const a of ASSETS) {
  const src = join(OUT[0], `${a.id}.webp`);
  if (await exists(src)) for (const d of OUT.slice(1)) await copyFile(src, join(d, `${a.id}.webp`));
}
if (results.some((r) => r.status === "rejected")) process.exit(1);
