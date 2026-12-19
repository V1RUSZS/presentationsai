import { briefChat, editorChat } from "@/lib/ai";
import { sanitizeTheme } from "@/lib/theme";
import { newSlide } from "@/lib/actions";
import type { Slide } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

type Hist = { role: "user" | "assistant"; content: string }[];

const cleanHistory = (m: unknown): Hist =>
  (Array.isArray(m) ? m : [])
    .filter((x) => x && (x.role === "user" || x.role === "assistant") && typeof x.content === "string" && x.content.trim())
    .map((x) => ({ role: x.role as "user" | "assistant", content: String(x.content).slice(0, 6000) }))
    .slice(-20);

export async function POST(req: Request) {
  try {
    const b = await req.json();
    const messages = cleanHistory(b.messages);
    if (messages.length === 0 || messages[messages.length - 1].role !== "user")
      return Response.json({ error: "Пустое сообщение" }, { status: 400 });

    if (b.mode === "brief") {
      const r = await briefChat({
        messages,
        brief: {
          topic: String(b.brief?.topic || "").slice(0, 300),
          kind: b.brief?.kind === "tour" ? "tour" : "presentation",
          wishes: String(b.brief?.wishes || "").slice(0, 1500),
        },
      });
      return Response.json(r);
    }

    const slides = (Array.isArray(b.doc?.slides) ? b.doc.slides : []).slice(0, 60) as Slide[];
    const r = await editorChat({
      messages,
      doc: {
        title: String(b.doc?.title || "").slice(0, 120),
        theme: sanitizeTheme(b.doc?.theme),
        slides: slides.map((s) => ({ ...newSlide(s), id: String(s.id), image: s.image ?? null })),
      },
      meta: {
        kind: b.meta?.kind === "tour" ? "tour" : "presentation",
        topic: String(b.meta?.topic || "").slice(0, 300),
        textMode: b.meta?.textMode === "user" ? "user" : "ai",
        wishes: String(b.meta?.wishes || "").slice(0, 1500),
        selected: Number.isFinite(b.meta?.selected) ? b.meta.selected : 0,
      },
    });
    return Response.json(r);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Ошибка" }, { status: 502 });
  }
}
