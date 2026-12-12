import { LOOK_ART, type Look, type Profile } from "../game.ts";

export const LOOKS: { look: Look; label: string }[] = [
  { look: "rivet", label: "Rivet" },
  { look: "magpie", label: "Magpie" },
  { look: "unit7", label: "UNIT-7" },
];

export const COLORS = [
  { name: "Safety orange", hex: "#ff8a1f" },
  { name: "Sky blue", hex: "#4fa3ff" },
  { name: "Hazard yellow", hex: "#ffd23f" },
  { name: "Mint", hex: "#34d27b" },
  { name: "Signal red", hex: "#ff5a4e" },
  { name: "Violet", hex: "#a98bff" },
];

export const lookLabel = (l: Look) => LOOKS.find((x) => x.look === l)?.label ?? "Rivet";
export const portrait = (l: Look) => `${import.meta.env.BASE_URL}art/${LOOK_ART[l]}.webp`;

export function cleanName(n: unknown): string {
  return String(n ?? "")
    .replace(/[^\p{L}\p{N} _.-]/gu, "")
    .trim()
    .slice(0, 12);
}

/** Anything that arrives from the network goes through here. */
export function cleanProfile(p: any): Profile {
  const look: Look = p && (p.look === "magpie" || p.look === "unit7") ? p.look : "rivet";
  const color = COLORS.some((c) => c.hex === p?.color) ? (p.color as string) : COLORS[0]!.hex;
  return { look, color, name: cleanName(p?.name) || lookLabel(look) };
}

const KEY = "hh:avatar";
export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return cleanProfile(JSON.parse(raw));
  } catch {
    /* fall through */
  }
  const color = COLORS[Math.floor(Math.random() * COLORS.length)]!.hex;
  return { look: "rivet", color, name: "Rivet" };
}

export function saveProfile(p: Profile) {
  localStorage.setItem(KEY, JSON.stringify(cleanProfile(p)));
}
