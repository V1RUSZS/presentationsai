import { suggest } from "@/lib/ai";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const topic = String(body.topic || "").trim().slice(0, 300);
    const kind = body.kind === "tour" ? "tour" : "presentation";
    const wishes = String(body.wishes || "").trim().slice(0, 1500);
    if (!topic) return Response.json({ error: "Введите тему" }, { status: 400 });
    const result = await suggest(topic, kind, wishes);
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Ошибка" }, { status: 502 });
  }
}
