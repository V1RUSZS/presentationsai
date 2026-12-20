import type { Doc, FontKey, Kind, Slide } from "./types";
import { proxied, safeName } from "./download";

const FONT: Record<FontKey, string> = {
  serif: "Georgia",
  sans: "Calibri",
  display: "Trebuchet MS",
  mono: "Consolas",
  rounded: "Segoe UI",
};

const hex = (c: string, fallback = "FFFFFF") => {
  let s = (c || "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(s)) s = s.split("").map((x) => x + x).join("");
  return /^[0-9a-f]{6}$/i.test(s) ? s.toUpperCase() : fallback;
};

/** Загружает картинку и обрезает по пропорциям рамки (cover). Если не вышло, возвращает null. */
async function loadCover(url: string, frameW: number, frameH: number): Promise<string | null> {
  try {
    const res = await fetch(proxied(url)).catch(() => null);
    if (!res || !res.ok) return null;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const im = new Image();
      im.onload = () => ok(im);
      im.onerror = () => fail(new Error("img"));
      im.src = objUrl;
    });
    const ratio = frameW / frameH;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;
    if (sw / sh > ratio) sw = sh * ratio;
    else sh = sw / ratio;
    const sx = (img.naturalWidth - sw) / 2;
    const sy = (img.naturalHeight - sh) / 2;
    const outW = Math.min(1600, Math.round(sw));
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = Math.round(outW / ratio);
    canvas.getContext("2d")!.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(objUrl);
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return null;
  }
}

export async function exportPptx(doc: Doc, kind: Kind): Promise<{ blob: Blob; name: string; skippedImages: number }> {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_16x9"; // 10 x 5.625 дюймов
  pptx.title = doc.title;
  const W = 10;
  const H = 5.625;
  const t = doc.theme;
  const bg = hex(t.bg, "0F172A");
  const text = hex(t.text, "F8FAFC");
  const muted = hex(t.muted, "94A3B8");
  const accent = hex(t.accent, "F59E0B");
  const hf = FONT[t.headingFont] || "Calibri";
  const bf = FONT[t.bodyFont] || "Calibri";
  let skipped = 0;

  for (const s of doc.slides) {
    const slide = pptx.addSlide();
    slide.background = { color: bg };
    await buildSlide(slide, s);
    if (s.notes) slide.addNotes(s.notes);
  }

  async function buildSlide(slide: ReturnType<typeof pptx.addSlide>, s: Slide) {
    const layout = s.layout;
    const wantsImage = !!s.image?.url;
    let textX = 0.6;
    let textW = W - 1.2;
    let onImage = false; // текст поверх фото
    let tc = text;
    let mc = muted;

    if (wantsImage) {
      if (layout === "split-left" || layout === "split-right") {
        const imgW = W * 0.45;
        const imgX = layout === "split-left" ? 0 : W - imgW;
        const data = await loadCover(s.image!.url, imgW, H);
        if (data) slide.addImage({ data, x: imgX, y: 0, w: imgW, h: H });
        else skipped++;
        textW = W - imgW - 1.0;
        textX = layout === "split-left" ? imgW + 0.5 : 0.5;
      } else if (layout === "cover" || layout === "full") {
        const data = await loadCover(s.image!.url, W, H);
        if (data) {
          slide.addImage({ data, x: 0, y: 0, w: W, h: H });
          slide.addShape("rect", {
            x: 0, y: 0, w: W, h: H,
            fill: { color: "000000", transparency: Math.round((1 - Math.min(0.85, Math.max(0.35, t.overlay + 0.15))) * 100) },
            line: { color: "000000", transparency: 100 },
          });
          onImage = true;
          tc = "FFFFFF";
          mc = "E2E8F0";
        } else skipped++;
      }
    }

    if (layout === "quote") {
      slide.addText(`“${s.body || s.title}”`, {
        x: 0.9, y: 0.9, w: W - 1.8, h: 3, fontFace: hf, fontSize: 30, italic: true, color: tc, align: "center", valign: "middle", fit: "shrink",
      });
      const who = [s.subtitle, s.location].filter(Boolean).join(" · ");
      if (who) slide.addText("— " + who, { x: 0.9, y: 4.2, w: W - 1.8, h: 0.6, fontFace: bf, fontSize: 16, color: accent, align: "center" });
      return;
    }

    const isHero = layout === "cover" || (layout === "full" && onImage);
    if (isHero) {
      slide.addShape("rect", { x: textX, y: 2.05, w: 0.9, h: 0.07, fill: { color: accent }, line: { color: accent } });
      slide.addText(s.title, { x: textX, y: 2.2, w: textW, h: 1.3, fontFace: hf, fontSize: layout === "cover" ? 38 : 32, bold: true, color: tc, valign: "top", fit: "shrink" });
      const sub = [s.subtitle, s.body].filter(Boolean).join("\n");
      if (sub) slide.addText(sub, { x: textX, y: 3.55, w: textW, h: 1.4, fontFace: bf, fontSize: 16, color: mc, valign: "top", fit: "shrink" });
      if (s.location) slide.addText("📍 " + s.location, { x: textX, y: 5.0, w: textW, h: 0.4, fontFace: bf, fontSize: 12, color: accent });
      return;
    }

    slide.addText(s.title, { x: textX, y: 0.45, w: textW, h: 0.9, fontFace: hf, fontSize: 28, bold: true, color: tc, valign: "top", fit: "shrink" });
    slide.addShape("rect", { x: textX, y: 1.4, w: 0.8, h: 0.06, fill: { color: accent }, line: { color: accent } });
    let y = 1.65;
    if (s.subtitle) {
      slide.addText(s.subtitle, { x: textX, y, w: textW, h: 0.5, fontFace: bf, fontSize: 16, italic: true, color: mc, valign: "top", fit: "shrink" });
      y += 0.6;
    }
    if (s.body) {
      const h = s.bullets.length ? 1.3 : H - y - 0.7;
      slide.addText(s.body, { x: textX, y, w: textW, h, fontFace: bf, fontSize: 16, color: tc, valign: "top", fit: "shrink" });
      y += h + 0.1;
    }
    if (s.bullets.length) {
      slide.addText(
        s.bullets.map((b) => ({ text: b, options: { bullet: { code: "25CF" }, color: tc, breakLine: true } })),
        { x: textX, y, w: textW, h: Math.max(0.8, H - y - 0.6), fontFace: bf, fontSize: 16, color: tc, valign: "top", paraSpaceAfter: 6, fit: "shrink" },
      );
    }
    if (s.location) slide.addText("📍 " + s.location, { x: textX, y: H - 0.55, w: textW, h: 0.35, fontFace: bf, fontSize: 11, color: accent });
  }

  const out = await pptx.write({ outputType: "blob" });
  const blob = out instanceof Blob ? out : new Blob([out as ArrayBuffer], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
  return { blob, name: `${safeName(doc.title, kind === "tour" ? "tour" : "presentation")}.pptx`, skippedImages: skipped };
}
