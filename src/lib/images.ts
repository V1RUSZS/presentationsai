import type { SlideImage } from "./types";

const UA = "VirtualTourBuilder/1.0 (educational project; https://example.com)";
const cache = new Map<string, { at: number; items: SlideImage[] }>();

type CommonsPage = {
  title: string;
  imageinfo?: {
    thumburl?: string;
    url?: string;
    mime?: string;
    width?: number;
    height?: number;
    extmetadata?: Record<string, { value?: string }>;
  }[];
};

const stripHtml = (s: string) => s.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").trim();

async function getJson(url: string, timeout = 9000): Promise<unknown> {
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

async function commons(q: string, n: number): Promise<SlideImage[]> {
  const url =
    "https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=24&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=1600&format=json&origin=*&gsrsearch=" +
    encodeURIComponent(`${q} filetype:bitmap`);
  let data = (await getJson(url)) as { query?: { pages?: Record<string, CommonsPage> }; error?: unknown };
  if (data.error) {
    await new Promise((r) => setTimeout(r, 1200));
    data = (await getJson(url)) as typeof data;
  }
  const pages = Object.values(data.query?.pages ?? {}) as (CommonsPage & { index?: number })[];
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const out: { img: SlideImage; landscape: boolean }[] = [];
  for (const p of pages) {
    const ii = p.imageinfo?.[0];
    if (!ii || !ii.thumburl) continue;
    if (!/^image\/(jpeg|png)$/.test(ii.mime || "")) continue;
    if ((ii.width ?? 0) < 900 || (ii.height ?? 0) < 500) continue;
    if (/\b(map|logo|flag|diagram|coat of arms|locator|icon)\b/i.test(p.title)) continue;
    const meta = ii.extmetadata || {};
    const artist = meta.Artist?.value ? stripHtml(meta.Artist.value) : "";
    const lic = meta.LicenseShortName?.value || "";
    out.push({
      landscape: (ii.width ?? 0) >= (ii.height ?? 0),
      img: {
        url: ii.thumburl,
        query: q,
        source: "commons",
        credit: ["Wikimedia Commons", artist, lic].filter(Boolean).join(" · ").slice(0, 160),
      },
    });
  }
  out.sort((a, b) => Number(b.landscape) - Number(a.landscape));
  return out.slice(0, n).map((x) => x.img);
}

async function wikipedia(q: string, n: number): Promise<SlideImage[]> {
  const out: SlideImage[] = [];
  const isCyr = /[а-яё]/i.test(q);
  for (const lang of isCyr ? ["ru", "en"] : ["en", "ru"]) {
    try {
      const url = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=10&prop=pageimages&piprop=thumbnail&pithumbsize=1600&format=json&origin=*`;
      const data = (await getJson(url)) as {
        query?: { pages?: Record<string, { title: string; index?: number; thumbnail?: { source: string; width: number; height: number } }> };
      };
      const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      for (const p of pages) {
        if (!p.thumbnail || /\.svg/i.test(p.thumbnail.source)) continue;
        out.push({
          url: p.thumbnail.source,
          query: q,
          source: "wikipedia",
          credit: `Wikipedia · ${p.title}`,
        });
      }
    } catch {
      /* пробуем следующий язык */
    }
    if (out.length >= n) break;
  }
  return out.slice(0, n);
}

export function generatedImage(q: string, seed = 1): SlideImage {
  return {
    url: `https://image.pollinations.ai/prompt/${encodeURIComponent(q + ", high quality, detailed, professional photography")}?width=1600&height=900&nologo=true&seed=${seed}`,
    query: q,
    source: "generated",
    credit: "Сгенерировано ИИ (Pollinations)",
  };
}

/** Ищет реальные фотографии в интернете (Wikimedia Commons → Wikipedia). Если ничего нет — генерирует картинку. */
export async function searchImages(query: string, n = 8, allowGenerated = true): Promise<SlideImage[]> {
  const q = query.trim().slice(0, 140);
  if (!q) return [];
  const key = `${q}|${n}|${allowGenerated}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.items;

  let items: SlideImage[] = [];
  try {
    items = await commons(q, n);
  } catch {
    /* дальше */
  }
  if (items.length < Math.min(n, 3)) {
    try {
      const more = await wikipedia(q, n);
      const seen = new Set(items.map((i) => i.url));
      items = [...items, ...more.filter((m) => !seen.has(m.url))].slice(0, n);
    } catch {
      /* дальше */
    }
  }
  if (items.length === 0 && allowGenerated) items = [generatedImage(q, Math.floor(Math.random() * 1000))];
  if (items.length) cache.set(key, { at: Date.now(), items });
  return items;
}
