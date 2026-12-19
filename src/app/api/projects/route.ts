import { db } from "@/db";
import { projects } from "@/db/schema";
import { desc, inArray } from "drizzle-orm";
import { skeletonSlides } from "@/lib/ai";
import { sanitizeTheme } from "@/lib/theme";
import { isUuid, toProject } from "@/lib/projects";
import { LAYOUT_KEYS } from "@/lib/theme";
import type { Layout } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("ids") || "")
    .split(",")
    .filter(isUuid)
    .slice(0, 50);
  if (ids.length === 0) return Response.json({ projects: [] });
  const rows = await db.select().from(projects).where(inArray(projects.id, ids)).orderBy(desc(projects.updatedAt));
  return Response.json({
    projects: rows.map((r) => {
      const p = toProject(r);
      return {
        id: p.id,
        title: p.title,
        kind: p.kind,
        theme: p.theme,
        updatedAt: p.updatedAt,
        slideCount: p.slides.length,
        cover: p.slides.find((s) => s.image)?.image?.url ?? null,
      };
    }),
  });
}

export async function POST(req: Request) {
  try {
    const b = await req.json();
    const topic = String(b.topic || "").trim().slice(0, 300);
    const kind = b.kind === "tour" ? "tour" : "presentation";
    const textMode = b.textMode === "user" ? "user" : "ai";
    const wishes = String(b.wishes || "").trim().slice(0, 1500);
    const title = String(b.title || topic).trim().slice(0, 120) || "Без названия";
    const theme = sanitizeTheme(b.theme);
    const structure = (Array.isArray(b.structure) ? b.structure : [])
      .slice(0, 20)
      .map((x: Record<string, unknown>, i: number) => ({
        title: String(x?.title || `Слайд ${i + 1}`).slice(0, 120),
        purpose: String(x?.purpose || "").slice(0, 300),
        layout: (LAYOUT_KEYS.includes(x?.layout as Layout) ? x.layout : i === 0 ? "cover" : "split-right") as Layout,
      }));
    if (!topic || structure.length === 0)
      return Response.json({ error: "Нужны тема и структура" }, { status: 400 });

    const slides = skeletonSlides(structure);
    const [row] = await db
      .insert(projects)
      .values({ title, topic, kind, textMode, wishes, theme, slides, chat: [] })
      .returning({ id: projects.id });
    return Response.json({ id: row.id });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Ошибка" }, { status: 502 });
  }
}
