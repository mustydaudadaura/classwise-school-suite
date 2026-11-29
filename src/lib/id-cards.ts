/** Shared ID card helpers. */
export type IdDesign = { primary: string; accent: string; text: string; layout: "horizontal" | "vertical"; title: string };
export const DEFAULT_STUDENT_DESIGN: IdDesign = { primary: "#0f5132", accent: "#d4a017", text: "#ffffff", layout: "horizontal", title: "STUDENT ID CARD" };
export const DEFAULT_STAFF_DESIGN: IdDesign = { primary: "#1e3a8a", accent: "#d4a017", text: "#ffffff", layout: "horizontal", title: "STAFF ID CARD" };
const HEX = /^#[0-9a-fA-F]{6}$/;

export function resolveDesign(value: unknown, fallback: IdDesign): IdDesign {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    primary: typeof v.primary === "string" && HEX.test(v.primary) ? v.primary : fallback.primary,
    accent: typeof v.accent === "string" && HEX.test(v.accent) ? v.accent : fallback.accent,
    text: typeof v.text === "string" && HEX.test(v.text) ? v.text : fallback.text,
    layout: v.layout === "vertical" ? "vertical" : v.layout === "horizontal" ? "horizontal" : fallback.layout,
    title: typeof v.title === "string" && v.title.trim() ? v.title.slice(0, 40) : fallback.title,
  };
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** 12-character random verification code (no look-alike characters). */
export function newCardCode(): string {
  const buf = new Uint8Array(12);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

/** Cards per A4 sheet: 2 × 5 landscape cards or 3 × 3 portrait cards. */
export function perSheet(layout: IdDesign["layout"]) { return layout === "vertical" ? 9 : 10; }
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Mixes a hex colour towards black (amount < 0) or white (amount > 0); amount is -1..1. */
export function shade(hex: string, amount: number): string {
  const target = amount < 0 ? 0 : 255;
  const t = Math.min(1, Math.abs(amount));
  const out = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(c + (target - c) * t).toString(16).padStart(2, "0");
  });
  return `#${out.join("")}`;
}

function luminance(r: number, g: number, b: number) { return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }
function hueOf(r: number, g: number, b: number) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/**
 * Picks card colours from a logo's RGBA pixels: the most-used colour becomes the main colour and the
 * most-used colour of a clearly different hue (or shade) becomes the accent. Transparent, white and
 * grey pixels are ignored. Returns null when the logo has no usable colour.
 */
export function coloursFromLogoPixels(data: ArrayLike<number>): Pick<IdDesign, "primary" | "accent" | "text"> | null {
  type Bucket = { n: number; r: number; g: number; b: number };
  const buckets = new Map<string, Bucket>();
  for (let i = 0; i + 3 < data.length; i += 4) {
    const r = data[i] ?? 0, g = data[i + 1] ?? 0, b = data[i + 2] ?? 0, a = data[i + 3] ?? 0;
    if (a < 128) continue;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (min > 232 || max - min < 28) continue; // white / grey / black
    const key = `${Math.floor(hueOf(r, g, b) / 30)}-${Math.floor(luminance(r, g, b) * 3)}`;
    const k = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    k.n += 1; k.r += r; k.g += g; k.b += b;
    buckets.set(key, k);
  }
  const list = [...buckets.values()].sort((x, y) => y.n - x.n).map((k) => ({ n: k.n, r: k.r / k.n, g: k.g / k.n, b: k.b / k.n }));
  const first = list[0];
  if (!first) return null;
  const hex = (c: { r: number; g: number; b: number }) => `#${[c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  const hueGap = (x: typeof first, y: typeof first) => { const d = Math.abs(hueOf(x.r, x.g, x.b) - hueOf(y.r, y.g, y.b)); return Math.min(d, 360 - d); };
  // Prefer a darker colour for the main band so the school name stays readable.
  const dark = list.find((c) => luminance(c.r, c.g, c.b) < 0.55 && c.n >= first.n * 0.25) ?? first;
  const other = list.find((c) => c !== dark && hueGap(c, dark) >= 30 && c.n >= dark.n * 0.05)
    ?? list.find((c) => c !== dark && Math.abs(luminance(c.r, c.g, c.b) - luminance(dark.r, dark.g, dark.b)) > 0.15);
  const primary = hex(dark);
  return { primary, accent: other ? hex(other) : shade(primary, 0.45), text: luminance(dark.r, dark.g, dark.b) > 0.6 ? "#111827" : "#ffffff" };
}

/** Rows of a back sheet, mirrored left-to-right so backs line up with fronts when printed on both sides. */
export function mirrorRows<T>(items: T[], cols: number): (T | null)[] {
  const out: (T | null)[] = [];
  for (const row of chunk<T | null>(items, cols)) {
    while (row.length < cols) row.push(null);
    out.push(...row.reverse());
  }
  return out;
}

/** First usable phone for a pupil's card: the primary parent first, then any linked parent. */
export function parentPhoneFor(links: { is_primary?: boolean | null; phone?: string | null }[]): string {
  const withPhone = links.filter((l) => (l.phone ?? "").trim());
  return ((withPhone.find((l) => l.is_primary) ?? withPhone[0])?.phone ?? "").trim();
}
