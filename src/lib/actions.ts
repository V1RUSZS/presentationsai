import type { Action, Doc, Layout, Slide, SlideFields, SlideImage } from "./types";
import { LAYOUT_KEYS, sanitizeTheme } from "./theme";

export const uid = () =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

const str = (v: unknown, max = 4000): string | undefined =>
  typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v) : undefined;

export function cleanBullets(v: unknown): string[] | undefined {
  if (Array.isArray(v))
    return v
      .map((x) => (typeof x === "string" ? x.trim() : ""))
      .filter(Boolean)
      .slice(0, 8);
  if (typeof v === "string")
    return v
      .split("\n")
      .map((x) => x.replace(/^[\s\-•*]+/, "").trim())
      .filter(Boolean)
      .slice(0, 8);
  return undefined;
}

export function cleanFields(f: unknown): SlideFields {
  const i = (f && typeof f === "object" ? f : {}) as Record<string, unknown>;
  const out: SlideFields = {};
  const title = str(i.title, 200);
  if (title !== undefined) out.title = title;
  const subtitle = str(i.subtitle, 300);
  if (subtitle !== undefined) out.subtitle = subtitle;
  const body = str(i.body, 3000);
  if (body !== undefined) out.body = body;
  const location = str(i.location, 120);
  if (location !== undefined) out.location = location;
  const notes = str(i.notes, 3000);
  if (notes !== undefined) out.notes = notes;
  const bullets = cleanBullets(i.bullets);
  if (bullets) out.bullets = bullets;
  if (typeof i.layout === "string" && LAYOUT_KEYS.includes(i.layout as Layout))
    out.layout = i.layout as Layout;
  return out;
}

export function newSlide(fields: SlideFields = {}, image: SlideImage | null = null): Slide {
  return {
    id: uid(),
    layout: "split-right",
    title: "",
    subtitle: "",
    body: "",
    bullets: [],
    location: "",
    notes: "",
    image,
    ...cleanFields(fields),
  };
}

const validImage = (img: unknown): img is SlideImage =>
  !!img && typeof img === "object" && typeof (img as SlideImage).url === "string" && /^https?:\/\//.test((img as SlideImage).url);

const clampIdx = (n: unknown, len: number): number | null => {
  const x = typeof n === "number" ? n : parseInt(String(n), 10);
  if (!Number.isFinite(x)) return null;
  const i = Math.round(x) - 1;
  return i >= 0 && i < len ? i : null;
};

export function describeAction(a: Action): string {
  switch (a.type) {
    case "update_slide": {
      const keys = Object.keys(a.fields || {});
      const names: Record<string, string> = {
        title: "заголовок",
        subtitle: "подзаголовок",
        body: "текст",
        bullets: "пункты",
        layout: "макет",
        location: "локация",
        notes: "заметки",
      };
      return `Слайд ${a.slide}: изменено — ${keys.map((k) => names[k] || k).join(", ") || "содержимое"}`;
    }
    case "add_slide":
      return `Добавлен слайд${a.slide?.title ? ` «${a.slide.title}»` : ""}${a.position ? ` на позицию ${a.position}` : ""}`;
    case "delete_slide":
      return `Удалён слайд ${a.slide}`;
    case "move_slide":
      return `Слайд ${a.from} перемещён на позицию ${a.to}`;
    case "set_image":
      return `Слайд ${a.slide}: новая картинка${a.query ? ` («${a.query}»)` : ""}`;
    case "remove_image":
      return `Слайд ${a.slide}: картинка убрана`;
    case "set_theme":
      return `Оформление изменено${a.theme?.name ? ` — «${a.theme.name}»` : ""}`;
    case "set_title":
      return `Название: «${a.title}»`;
    default:
      return "Изменение";
  }
}

/** Чистая функция: применяет действия по очереди (номера слайдов — по текущему состоянию). */
export function applyActions(doc: Doc, actions: Action[]): { doc: Doc; log: string[]; skipped: string[] } {
  let slides = doc.slides.map((s) => ({ ...s }));
  let theme = doc.theme;
  let title = doc.title;
  const log: string[] = [];
  const skipped: string[] = [];

  for (const a of actions) {
    if (!a || typeof a !== "object") continue;
    switch (a.type) {
      case "update_slide": {
        const i = clampIdx(a.slide, slides.length);
        if (i === null) {
          skipped.push(`Слайда ${a.slide} не существует`);
          break;
        }
        slides[i] = { ...slides[i], ...cleanFields(a.fields), hint: undefined };
        log.push(describeAction(a));
        break;
      }
      case "add_slide": {
        const image = validImage(a.slide?.image) ? a.slide.image : null;
        const s = newSlide(a.slide || {}, image);
        const pos = typeof a.position === "number" ? Math.min(Math.max(1, Math.round(a.position)), slides.length + 1) : slides.length + 1;
        slides.splice(pos - 1, 0, s);
        log.push(describeAction({ ...a, position: pos }));
        break;
      }
      case "delete_slide": {
        const i = clampIdx(a.slide, slides.length);
        if (i === null || slides.length <= 1) {
          skipped.push(i === null ? `Слайда ${a.slide} не существует` : "Нельзя удалить единственный слайд");
          break;
        }
        slides.splice(i, 1);
        log.push(describeAction(a));
        break;
      }
      case "move_slide": {
        const from = clampIdx(a.from, slides.length);
        const to = clampIdx(a.to, slides.length);
        if (from === null || to === null) {
          skipped.push("Неверные номера слайдов для перемещения");
          break;
        }
        const [s] = slides.splice(from, 1);
        slides.splice(to, 0, s);
        log.push(describeAction(a));
        break;
      }
      case "set_image": {
        const i = clampIdx(a.slide, slides.length);
        if (i === null) {
          skipped.push(`Слайда ${a.slide} не существует`);
          break;
        }
        if (validImage(a.image)) {
          slides[i] = { ...slides[i], image: { ...a.image, query: a.image.query || a.query } };
          if (slides[i].layout === "text") slides[i].layout = "split-right";
          log.push(describeAction(a));
        } else {
          skipped.push(`Слайд ${a.slide}: не удалось найти картинку «${a.query ?? ""}»`);
        }
        break;
      }
      case "remove_image": {
        const i = clampIdx(a.slide, slides.length);
        if (i === null) break;
        slides[i] = { ...slides[i], image: null };
        log.push(describeAction(a));
        break;
      }
      case "set_theme": {
        theme = sanitizeTheme(a.theme, theme);
        log.push(describeAction(a));
        break;
      }
      case "set_title": {
        const t = str(a.title, 120);
        if (t) {
          title = t;
          log.push(describeAction(a));
        }
        break;
      }
    }
  }
  return { doc: { title, theme, slides }, log, skipped };
}
