import { db } from "@/db";
import { projects } from "@/db/schema";
import { eq } from "drizzle-orm";
import { writeSlides } from "@/lib/ai";
import { getProject } from "@/lib/projects";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/** Пишет текст и подбирает фото для пачки слайдов [from, from+count). */
export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const b = await req.json();
    const p = await getProject(id);
    if (!p) return Response.json({ error: "Не найдено" }, { status: 404 });
    const from = Math.max(0, Math.floor(Number(b.from) || 0));
    const count = Math.min(6, Math.max(1, Math.floor(Number(b.count) || 4)));
    if (from >= p.slides.length) return Response.json({ done: 0, total: p.slides.length });

    const outline = p.slides.map((s, i) => ({ title: s.title, purpose: s.hint || "", layout: i === 0 ? ("cover" as const) : s.layout }));
    const written = await writeSlides({ topic: p.topic, kind: p.kind, wishes: p.wishes, title: p.title, outline, from, count });

    // берём свежую версию, чтобы не затереть параллельные правки
    const fresh = (await getProject(id)) ?? p;
    const slides = fresh.slides.map((s, i) => {
      const w = written[i - from];
      if (!w) return s;
      return { ...s, ...w, id: s.id, hint: s.hint };
    });
    await db.update(projects).set({ slides, updatedAt: new Date() }).where(eq(projects.id, id));
    return Response.json({ done: written.length, total: slides.length });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Ошибка" }, { status: 502 });
  }
}
