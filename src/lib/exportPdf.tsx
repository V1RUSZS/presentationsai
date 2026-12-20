import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { Doc, Kind } from "./types";
import { SlideCanvas } from "@/components/SlideView";
import { proxied, safeName } from "./download";

const W = 1280;
const H = 720;

async function waitImages(host: HTMLElement, ms = 15000) {
  const imgs = Array.from(host.querySelectorAll("img"));
  await Promise.all(
    imgs.map(
      (im) =>
        new Promise<void>((ok) => {
          if (im.complete) return ok();
          const t = setTimeout(ok, ms);
          im.onload = im.onerror = () => {
            clearTimeout(t);
            ok();
          };
        }),
    ),
  );
}

/** Рисует каждый слайд в картинку и собирает из них PDF. Работает прямо в браузере, в том числе на телефоне. */
export async function exportPdf(
  doc: Doc,
  kind: Kind,
  onProgress?: (done: number, total: number) => void,
): Promise<{ blob: Blob; name: string }> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas-pro"), import("jspdf")]);
  if (document.fonts?.ready) await document.fonts.ready.catch(() => undefined);

  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-99999px;top:0;width:${W}px;height:${H}px;overflow:hidden;pointer-events:none;`;
  document.body.appendChild(host);
  const root = createRoot(host);
  const pdf = new jsPDF({ orientation: "landscape", unit: "px", format: [W, H], compress: true });
  const small = typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const scale = small ? 1 : 1.5;

  try {
    for (let i = 0; i < doc.slides.length; i++) {
      const s = doc.slides[i];
      const slide = { ...s, image: s.image ? { ...s.image, url: proxied(s.image.url) } : null };
      flushSync(() => root.render(<SlideCanvas slide={slide} theme={doc.theme} kind={kind} index={i} />));
      await waitImages(host);
      await new Promise((r) => setTimeout(r, 60));
      const canvas = await html2canvas(host, { scale, useCORS: true, backgroundColor: doc.theme.bg, width: W, height: H, windowWidth: W, windowHeight: H, logging: false });
      if (i > 0) pdf.addPage([W, H], "landscape");
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.88), "JPEG", 0, 0, W, H, undefined, "FAST");
      canvas.width = canvas.height = 0;
      onProgress?.(i + 1, doc.slides.length);
    }
  } finally {
    root.unmount();
    host.remove();
  }
  return { blob: pdf.output("blob"), name: `${safeName(doc.title, kind === "tour" ? "tour" : "presentation")}.pdf` };
}
