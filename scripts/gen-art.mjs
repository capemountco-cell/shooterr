#!/usr/bin/env node
// Generates all of the game's art with the OpenAI Images API:
//   - UI art: logo, portraits, icon, lobby key art, skyline panorama
//   - in-game character sprites (front/back × crouch/aim), drawn from each portrait
//     as a reference image so every pose is the same character
//   - painted textures for the cover blocks, roof, barrels, container, crates
//
//   OPENAI_API_KEY=sk-... npm run game:art            # generate missing images
//   OPENAI_API_KEY=sk-... npm run game:art -- --force # regenerate everything
//   npm run game:art -- --only=logo,sprite-a-aim-front
//
// Every prompt describes original characters and branding.
import { mkdir, writeFile, readFile, copyFile, access } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TV = join(root, "tv/public/art");
const PAD = join(root, "controller/public/art");
const MODEL = process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-2";
const API = process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";
const QUALITY = process.env.OPENAI_IMAGE_QUALITY ?? "medium";
const key = process.env.OPENAI_API_KEY;
if (!key) {
  console.error("Set OPENAI_API_KEY first.");
  process.exit(1);
}
const force = process.argv.includes("--force");
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");

const STYLE =
  "Polished digital painting in a bold comic-book illustration style: clean dark ink outlines, cel shading with soft painted gradients, rich saturated sunny colors, warm golden daylight, crisp detail, high-quality mobile game art. No text, no watermark, no signature.";
const MAGENTA =
  "The background is one perfectly flat solid magenta color (#FF00FF): no floor, no cast shadow, no scenery, no gradient. Do not use magenta or pink anywhere on the subject.";
const TILE =
  "Seamless tileable texture filling the entire square edge to edge, viewed straight on and evenly lit, no perspective, no vignette, no objects, no text.";

// ---- characters (original designs) ----
const CHARS = {
  a: {
    name: "Rivet",
    look: "a confident young woman who works as a rooftop steel rigger: warm brown skin, short dark curly hair under a glossy yellow construction hard hat, hi-vis orange safety vest with white reflective stripes over a navy long-sleeve work shirt, navy cargo work trousers, tan tool belt with pouches, tan leather work boots, fingerless work gloves, a smudge of dust on one cheek",
    bg: "warm orange",
  },
  b: {
    name: "Magpie",
    look: "a lanky young bike courier: deep brown skin, thin mustache, cream-white knit beanie, wraparound teal-tinted visor goggles pushed up on the forehead, dark navy windbreaker with a cream collar and teal zip, grey jogger trousers, white high-top sneakers, black courier bag strap across the chest, smug grin",
    bg: "cool cyan",
  },
  bot: {
    name: "UNIT-7",
    look: "a boxy construction maintenance robot: gunmetal-grey armored panels with scuffed yellow-and-black hazard stripes, one large glowing cyan camera eye in a rectangular visor, a thin antenna with a red tip, chunky shoulder pads, hydraulic legs with rubber feet, small rivets and bolts",
    bg: "dark teal",
  },
};

const RIFLE = "holding a compact black scoped rifle";
// rise-* are the in-between frame for the peek animation (crouch -> rise -> aim)
const POSES = {
  "crouch-back": `seen from directly BEHIND (we see the back), kneeling low on one knee as if hiding behind a low wall, ${RIFLE} close to the chest, head turned slightly to the right so a little of the profile shows`,
  "aim-back": `seen from directly BEHIND (we see the back), standing upright and aiming the rifle forward away from the viewer, ${RIFLE.replace("holding", "shouldering")}, elbows out, the rifle barrel pointing straight ahead into the distance`,
  "rise-back": `seen from directly BEHIND (we see the back), mid-motion rising from a kneel into a half-crouch, knees bent, torso leaning forward, ${RIFLE} coming up toward the shoulder, head up looking ahead`,
  "crouch-front": `seen from the FRONT, kneeling low on one knee as if hiding behind a low wall, ${RIFLE} upright against the shoulder, wary eyes looking up and to the side`,
  "rise-front": `seen from the FRONT, mid-motion rising from a kneel into a half-crouch, knees bent, torso leaning forward, ${RIFLE} coming up toward the shoulder, eyes fixed on the viewer`,
  "aim-front": `seen from the FRONT, standing and aiming ${RIFLE.replace("holding ", "")} straight at the viewer, cheek on the stock, one eye behind the scope, intense expression`,
};

const ASSETS = [
  {
    id: "logo",
    size: "1536x1024",
    chroma: true,
    prompt: `Video game title logo that reads exactly "HIGHRISE HOLDOUT" on two lines. "HIGHRISE" on top in chunky, slightly chipped blocky letters painted safety-orange with a lighter orange top bevel and a thick dark navy outline; "HOLDOUT" below in heavy steel-white letters with subtle concrete texture and the same outline. A glossy yellow construction hard hat sits tilted on the first letter H, a red crosshair ring overlaps the letter O in HOLDOUT, a strip of yellow-and-black hazard tape crosses behind the words, a few small concrete chips fly off the corners. Bold, punchy, readable from across a room. ${STYLE} ${MAGENTA}`,
  },
  {
    id: "icon",
    size: "1024x1024",
    prompt: `App icon: a glossy yellow construction hard hat with a red crosshair ring over it, on a rounded-square safety-orange background with a hazard-stripe border. Simple, bold, reads at 32 pixels. ${STYLE}`,
  },
  ...Object.entries(CHARS).map(([k, c]) => ({
    id: k === "bot" ? "portrait-bot" : `portrait-${k}`,
    size: "1024x1024",
    prompt: `Square character portrait for a game HUD, head and shoulders, three-quarter view facing the camera, centered, filling the frame, on a simple ${c.bg} gradient background. The character "${c.name}": ${c.look}. ${STYLE}`,
  })),
  {
    id: "keyart",
    size: "1536x1024",
    prompt: `Wide game key art illustration. On the flat concrete rooftop of a skyscraper under construction, a young woman rigger in a yellow hard hat and hi-vis orange vest (${CHARS.a.look}) crouches behind a low wall of grey cinder blocks on the left third of the image, rifle ready, glancing over her shoulder. A bullet tracer streaks in from the right and smashes into the top of the wall in a burst of sparks and concrete chips; one block is already blown out. Yellow oil barrels, cement bags on a pallet, an orange safety rail and a yellow tower crane frame the scene; a sunny city skyline and blue sea haze in the far background. Leave the upper middle of the image calmer for a title. ${STYLE}`,
  },
  {
    id: "skyline",
    size: "1536x1024",
    prompt: `Wide panoramic background painting for a 3D game skybox, seen from high up on a rooftop: bright blue sky with big soft sunny cumulus clouds in the upper half, a hazy city skyline of glass towers and apartment blocks along the lower third, a strip of sparkling sea on the right, two distant yellow tower cranes. Atmospheric perspective, the horizon line exactly at one third from the bottom, nothing in the foreground. The left and right edges should continue naturally so it can repeat. ${STYLE}`,
  },
  // ---- textures ----
  { id: "tex-block", size: "1024x1024", prompt: `${TILE} The flat SOLID face of one weathered grey concrete block, filling the whole square, completely solid with NO holes, no hollow cores, no openings: just a solid concrete surface with chipped edges, small pores, a few hairline cracks and light dust; painted comic-book texture style with subtle ink lines. ${STYLE}` },
  { id: "tex-roof", size: "1024x1024", prompt: `${TILE} Flat poured concrete rooftop floor seen from straight above: light warm grey with faint trowel marks, a few darker water stains, tiny pebbles and dust, subtle seams. Painted comic-book texture style, low contrast so it can repeat. ${STYLE}` },
  { id: "tex-barrel", size: "1024x1024", prompt: `${TILE} The unrolled side of a glossy yellow steel oil drum: horizontal raised ribs at one quarter and three quarters height, scuffs, chipped paint showing dark metal, a few drips. Painted comic-book texture style. ${STYLE}` },
  { id: "tex-container", size: "1024x1024", prompt: `${TILE} The side of a teal-green corrugated steel shipping container: vertical corrugation ridges, rust streaks, scratches and a few faded stencil marks without readable letters. Painted comic-book texture style. ${STYLE}` },
  { id: "tex-crate", size: "1024x1024", prompt: `${TILE} The face of a wooden shipping crate: horizontal pine planks with a diagonal brace, nail heads, worn edges. Painted comic-book texture style. ${STYLE}` },
  { id: "tex-generator", size: "1024x1024", prompt: `${TILE} The side panel of a red portable construction site generator: glossy red sheet-metal housing with a black louvered vent grille, a small control panel with two round gauges and toggle switches, a yellow-and-black hazard sticker without readable text, scuffs and oil smudges. Painted comic-book texture style. ${STYLE}` },
  { id: "tex-sack", size: "1024x1024", prompt: `${TILE} The surface of a stack of heavy paper cement sacks: tan kraft paper with soft folds and creases, a printed blue stripe band, a grey dust coating, without readable text. Painted comic-book texture style. ${STYLE}` },
  { id: "tex-cone", size: "1024x1024", prompt: `${TILE} The unrolled surface of an orange traffic safety cone: bright glossy orange plastic with ONE wide horizontal white reflective band across the middle third, a darker orange band at the very bottom, light scuffs. Painted comic-book texture style. ${STYLE}` },
  // ---- sprites (need the portrait as a reference, so they run in a second pass) ----
  ...Object.entries(CHARS).flatMap(([k, c]) =>
    Object.entries(POSES).map(([pose, desc]) => ({
      id: `sprite-${k}-${pose}`,
      size: "1024x1536",
      chroma: true,
      ref: k === "bot" ? "portrait-bot" : `portrait-${k}`,
      prompt: `Full-body game character sprite of the SAME character as the reference image, keeping the same face, hair, outfit, colors and proportions: "${c.name}", ${c.look}. Pose: ${desc}. Whole body in frame from head to feet, centered, feet resting on the bottom edge area. ${STYLE} ${MAGENTA}`,
    })),
  ),
];

const exists = (p) => access(p).then(() => true, () => false);

async function call(a) {
  const common = { model: MODEL, prompt: a.prompt, size: a.size, quality: QUALITY, n: "1" };
  let res;
  if (a.ref) {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ ...common, output_format: "png" })) fd.append(k, String(v));
    const refPath = join(TV, `${a.ref}.webp`);
    fd.append("image[]", new Blob([await readFile(refPath)], { type: "image/webp" }), `${a.ref}.webp`);
    res = await fetch(`${API}/images/edits`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: fd });
  } else {
    res = await fetch(`${API}/images/generations`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ ...common, n: 1, output_format: a.chroma ? "png" : "webp", ...(a.chroma ? {} : { output_compression: 85 }) }),
    });
  }
  const json = await res.json();
  if (!res.ok) throw new Error(`${a.id}: ${res.status} ${JSON.stringify(json.error ?? json)}`);
  return Buffer.from(json.data[0].b64_json, "base64");
}

async function generate(a, attempt = 1) {
  const target = join(TV, `${a.id}.webp`);
  if (!force && (await exists(target))) return console.log(`skip ${a.id}`);
  console.log(`generating ${a.id} …`);
  try {
    const buf = await call(a);
    // chroma assets are saved losslessly (.png) for keying; post-art converts to .webp
    await writeFile(a.chroma ? join(TV, `${a.id}.png`) : target, buf);
    console.log(`  done ${a.id}`);
  } catch (e) {
    if (attempt < 3 && !/400/.test(String(e.message))) return generate(a, attempt + 1);
    throw e;
  }
}

async function pool(items, n, fn) {
  const errors = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) {
        const it = items[i++];
        await fn(it).catch((e) => errors.push(e));
      }
    }),
  );
  return errors;
}

await mkdir(TV, { recursive: true });
await mkdir(PAD, { recursive: true });
const todo = ASSETS.filter((a) => !only || only.includes(a.id));
const errors = [
  ...(await pool(todo.filter((a) => !a.ref), 6, generate)),
  ...(await pool(todo.filter((a) => a.ref), 6, generate)),
];
for (const e of errors) console.error(`FAILED ${e.message}`);

// key magenta backdrops, crop sprites, shrink/convert everything (python3 + Pillow)
try {
  execFileSync("python3", [join(root, "scripts/post-art.py"), TV], { stdio: "inherit" });
} catch {
  console.warn("post-processing failed: install python3 + Pillow, then run scripts/post-art.py tv/public/art");
}
// the controller only needs the UI art
for (const id of ["logo", "icon", "portrait-a", "portrait-b", "portrait-bot", "keyart"]) {
  const src = join(TV, `${id}.webp`);
  if (await exists(src)) await copyFile(src, join(PAD, `${id}.webp`));
}
if (errors.length) process.exit(1);
