import type { FontKey, Layout, StyleKey, Theme } from "./types";

export const FONT_STACKS: Record<FontKey, string> = {
  serif: '"Playfair Display", Georgia, "Times New Roman", serif',
  sans: 'Inter, "Segoe UI", system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif',
  display: 'Montserrat, "Trebuchet MS", "Segoe UI", system-ui, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  rounded: 'Nunito, "Varela Round", "Segoe UI", system-ui, sans-serif',
};

export const FONT_LABELS: Record<FontKey, string> = {
  serif: "Антиква (Playfair)",
  sans: "Гротеск (Inter)",
  display: "Акцидентный (Montserrat)",
  mono: "Моно (JetBrains)",
  rounded: "Округлый (Nunito)",
};

export const STYLE_LABELS: Record<StyleKey, string> = {
  minimal: "Минимализм",
  bold: "Смелый",
  elegant: "Элегантный",
  tech: "Технологичный",
  playful: "Игривый",
  cinematic: "Кинематографичный",
};

export const LAYOUT_LABELS: Record<Layout, string> = {
  cover: "Обложка",
  full: "Фото на весь экран",
  "split-left": "Фото слева",
  "split-right": "Фото справа",
  text: "Только текст",
  quote: "Цитата",
};

export const FONT_KEYS = Object.keys(FONT_STACKS) as FontKey[];
export const STYLE_KEYS = Object.keys(STYLE_LABELS) as StyleKey[];
export const LAYOUT_KEYS = Object.keys(LAYOUT_LABELS) as Layout[];

export const DEFAULT_THEME: Theme = {
  name: "Полночь",
  bg: "#0f172a",
  surface: "#1e293b",
  text: "#f8fafc",
  muted: "#94a3b8",
  accent: "#f59e0b",
  headingFont: "serif",
  bodyFont: "sans",
  style: "elegant",
  overlay: 0.45,
};

export const isHex = (s: unknown): s is string =>
  typeof s === "string" && /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(s.trim());

function expand(hex: string): string {
  const h = hex.trim();
  if (h.length === 4) return "#" + [1, 2, 3].map((i) => h[i] + h[i]).join("");
  return h.toLowerCase();
}

function luminance(hex: string): number {
  const h = expand(hex).slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function hexToRgba(hex: string, alpha: number): string {
  const h = expand(hex).slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${alpha})`;
}

export function sanitizeTheme(input: unknown, base: Theme = DEFAULT_THEME): Theme {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const t: Theme = { ...base };
  if (typeof i.name === "string" && i.name.trim()) t.name = i.name.trim().slice(0, 40);
  for (const k of ["bg", "surface", "text", "muted", "accent"] as const) {
    if (isHex(i[k])) t[k] = expand(i[k] as string);
  }
  if (typeof i.headingFont === "string" && FONT_KEYS.includes(i.headingFont as FontKey))
    t.headingFont = i.headingFont as FontKey;
  if (typeof i.bodyFont === "string" && FONT_KEYS.includes(i.bodyFont as FontKey))
    t.bodyFont = i.bodyFont as FontKey;
  if (typeof i.style === "string" && STYLE_KEYS.includes(i.style as StyleKey))
    t.style = i.style as StyleKey;
  if (typeof i.overlay === "number" && isFinite(i.overlay))
    t.overlay = Math.min(0.85, Math.max(0, i.overlay));
  // читаемость: текст должен контрастировать с фоном и поверхностью
  if (contrast(t.text, t.bg) < 4.5) t.text = luminance(t.bg) > 0.4 ? "#111827" : "#f8fafc";
  if (contrast(t.text, t.surface) < 3.5) t.surface = t.bg;
  if (contrast(t.muted, t.bg) < 3) t.muted = luminance(t.bg) > 0.4 ? "#4b5563" : "#cbd5e1";
  return t;
}
