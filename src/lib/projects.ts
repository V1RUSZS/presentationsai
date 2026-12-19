import { db } from "@/db";
import { projects, type ProjectRow } from "@/db/schema";
import { eq } from "drizzle-orm";
import type { ChatMsg, Kind, Project, Slide, Theme } from "./types";

export const isUuid = (s: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export function toProject(row: ProjectRow): Project {
  return {
    id: row.id,
    title: row.title,
    topic: row.topic,
    kind: (row.kind === "tour" ? "tour" : "presentation") as Kind,
    textMode: row.textMode === "user" ? "user" : "ai",
    wishes: row.wishes,
    theme: row.theme as Theme,
    slides: row.slides as Slide[],
    chat: row.chat as ChatMsg[],
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getProject(id: string): Promise<Project | null> {
  if (!isUuid(id)) return null;
  const rows = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
  return rows[0] ? toProject(rows[0]) : null;
}
