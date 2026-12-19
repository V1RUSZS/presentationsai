import { generatedImage, searchImages } from "@/lib/images";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const q = (u.searchParams.get("q") || "").trim();
  const gen = u.searchParams.get("gen") === "1";
  if (!q) return Response.json({ images: [] });
  if (gen) {
    const seed = Math.floor(Math.random() * 100000);
    return Response.json({ images: [generatedImage(q, seed), generatedImage(q, seed + 1)] });
  }
  const images = await searchImages(q, 12, false);
  return Response.json({ images });
}
