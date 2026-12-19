import { db } from "@/db";
import { projects } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getProject, isUuid } from "@/lib/projects";
import { sanitizeTheme } from "@/lib/theme";
import { cleanFields, uid } from "@/lib/actions";
import type { ChatMsg, Slide } from "@/lib/types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const p = await getProject(id);
  if (!p) return Response.json({ error: "Не найдено" }, { status: 404 });
  return Response.json(p);
}

export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Не найдено" }, { status: 404 });
  const b = await req.json();
  const set: Partial<typeof projects.$inferInsert> = { updatedAt: new Date() };
  if (typeof b.title === "string") set.title = b.title.trim().slice(0, 120) || "Без названия";
  if (b.theme) set.theme = sanitizeTheme(b.theme);
  if (Array.isArray(b.slides)) {
    set.slides = (b.slides as Slide[]).slice(0, 60).map((s) => ({
      id: typeof s.id === "string" ? s.id : uid(),
      layout: "split-right",
      title: "",
      subtitle: "",
      body: "",
      bullets: [],
      location: "",
      notes: "",
      ...cleanFields(s),
      image: s.image && typeof s.image.url === "string" ? s.image : null,
      hint: typeof s.hint === "string" ? s.hint : undefined,
    }));
  }
  if (Array.isArray(b.chat)) set.chat = (b.chat as ChatMsg[]).slice(-60);
  const rows = await db.update(projects).set(set).where(eq(projects.id, id)).returning({ id: projects.id });
  if (!rows[0]) return Response.json({ error: "Не найдено" }, { status: 404 });
  return Response.json({ ok: true });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Не найдено" }, { status: 404 });
  await db.delete(projects).where(eq(projects.id, id));
  return Response.json({ ok: true });
}
