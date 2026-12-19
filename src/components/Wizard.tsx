"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { ChatMsg, Kind, Slide, SlideImage, Suggestions, Theme } from "@/lib/types";
import { ChatPanel } from "./ChatPanel";
import { SlideFrame } from "./SlideView";
import { uid } from "@/lib/actions";
import { DEFAULT_THEME } from "@/lib/theme";

type Entry = { title: string; purpose: string; layout: Slide["layout"] };
type Mine = { id: string; title: string; kind: Kind; theme: Theme; updatedAt: string; slideCount: number; cover: string | null };

const LS_KEY = "tour-studio-projects";
const readIds = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || "[]");
  } catch {
    return [];
  }
};

const EXAMPLES: Record<Kind, string[]> = {
  tour: ["Прогулка по Венеции", "Эрмитаж за час", "Озеро Байкал", "Древний Рим", "Космос: тур по Солнечной системе"],
  presentation: ["Как работает искусственный интеллект", "Стартап по доставке цветов", "История джаза", "Здоровый сон", "Возобновляемая энергетика"],
};

const STEPS = ["Идея", "Оформление и структура", "Текст и создание"];

function sampleSlide(title: string, subtitle: string, image: SlideImage | null): Slide {
  return { id: "s", layout: "cover", title, subtitle, body: "", bullets: [], image, location: "", notes: "" };
}

export default function Wizard() {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>("tour");
  const [topic, setTopic] = useState("");
  const [wishes, setWishes] = useState("");
  const [step, setStep] = useState(1);
  const [sug, setSug] = useState<Suggestions | null>(null);
  const [styleIdx, setStyleIdx] = useState(0);
  const [structIdx, setStructIdx] = useState(1);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [title, setTitle] = useState("");
  const [textMode, setTextMode] = useState<"ai" | "user">("ai");
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [phase, setPhase] = useState(0);
  const [error, setError] = useState("");
  const [previewImg, setPreviewImg] = useState<SlideImage | null>(null);
  const [mine, setMine] = useState<Mine[]>([]);
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [stale, setStale] = useState(false);

  const loadMine = useCallback(async () => {
    const ids = readIds();
    if (!ids.length) return;
    try {
      const r = await fetch(`/api/projects?ids=${ids.join(",")}`);
      const d = await r.json();
      setMine(d.projects || []);
      localStorage.setItem(LS_KEY, JSON.stringify((d.projects || []).map((p: Mine) => p.id)));
    } catch {
      /* офлайн */
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadMine();
  }, [loadMine]);

  useEffect(() => {
    if (!creating) return;
    const t = setInterval(() => setPhase((p) => Math.min(p + 1, 3)), textMode === "ai" ? 16000 : 2500);
    return () => clearInterval(t);
  }, [creating, textMode]);

  const theme = sug?.styles[styleIdx]?.theme ?? DEFAULT_THEME;

  const fetchSuggestions = async () => {
    if (!topic.trim()) {
      setError("Сначала напишите тему — или расскажите о задумке в чате справа.");
      return;
    }
    setError("");
    setLoading(true);
    setStale(false);
    try {
      const r = await fetch("/api/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, kind, wishes }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Не удалось подобрать варианты");
      const s = d as Suggestions;
      setSug(s);
      setStyleIdx(0);
      const si = Math.min(1, s.structures.length - 1);
      setStructIdx(si);
      setEntries(s.structures[si].slides.map((x) => ({ ...x })));
      setTitle(s.titles[0] || topic);
      setStep(2);
      setPreviewImg(null);
      fetch(`/api/images?q=${encodeURIComponent(topic)}`)
        .then((x) => x.json())
        .then((x) => setPreviewImg(x.images?.[0] ?? null))
        .catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setLoading(false);
    }
  };

  const pickStructure = (i: number) => {
    if (!sug) return;
    setStructIdx(i);
    setEntries(sug.structures[i].slides.map((x) => ({ ...x })));
  };

  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [createdId, setCreatedId] = useState<string | null>(null);

  const writeBatches = async (id: string, total: number, startAt: number) => {
    const BATCH = 4;
    for (let from = startAt; from < total; from += BATCH) {
      let ok = false;
      let lastErr = "";
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        try {
          const r = await fetch(`/api/projects/${id}/write`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ from, count: BATCH }),
          });
          const d = await r.json();
          if (!r.ok) throw new Error(d.error || "Ошибка генерации");
          ok = true;
        } catch (e) {
          lastErr = e instanceof Error ? e.message : "Ошибка";
        }
      }
      if (!ok) {
        setProgress((p) => ({ ...p, done: from }));
        throw new Error(`${lastErr} (слайды с ${from + 1} не написаны)`);
      }
      setProgress({ done: Math.min(total, from + BATCH), total });
    }
  };

  const create = async (resume?: { id: string; from: number }) => {
    if (!sug || entries.length === 0) return;
    setError("");
    setCreating(true);
    setPhase(0);
    try {
      let id = resume?.id ?? "";
      if (!resume) {
        const r = await fetch("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic, kind, wishes, title, theme, structure: entries, textMode }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Не удалось создать проект");
        id = d.id;
        setCreatedId(id);
        const ids = readIds();
        localStorage.setItem(LS_KEY, JSON.stringify([id, ...ids.filter((x) => x !== id)]));
      }
      if (textMode === "ai") {
        setProgress({ done: resume?.from ?? 0, total: entries.length });
        await writeBatches(id, entries.length, resume?.from ?? 0);
      }
      router.push(`/p/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
      setCreating(false);
    }
  };

  const sendChat = async (text: string) => {
    const user: ChatMsg = { id: uid(), role: "user", content: text, ts: Date.now() };
    const next = [...msgs, user];
    setMsgs(next);
    setChatBusy(true);
    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "brief",
          messages: next.map((m) => ({ role: m.role, content: m.content })),
          brief: { topic, kind, wishes },
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Ошибка");
      const applied: string[] = [];
      const b = d.brief || {};
      if (b.topic && b.topic !== topic) {
        setTopic(b.topic);
        applied.push(`Тема: «${b.topic}»`);
      }
      if (b.kind && b.kind !== kind) {
        setKind(b.kind);
        applied.push(`Формат: ${b.kind === "tour" ? "виртуальный тур" : "презентация"}`);
      }
      if (b.wishes && b.wishes !== wishes) {
        setWishes(b.wishes);
        applied.push("Пожелания в форме обновлены");
      }
      if (applied.length && step > 1) setStale(true);
      setMsgs([...next, { id: uid(), role: "assistant", content: d.reply || "…", ts: Date.now(), applied }]);
    } catch (e) {
      setMsgs([...next, { id: uid(), role: "assistant", content: e instanceof Error ? e.message : "Ошибка", ts: Date.now(), error: true }]);
    } finally {
      setChatBusy(false);
    }
  };

  const removeMine = async (id: string) => {
    if (!confirm("Удалить проект безвозвратно?")) return;
    await fetch(`/api/projects/${id}`, { method: "DELETE" });
    localStorage.setItem(LS_KEY, JSON.stringify(readIds().filter((x) => x !== id)));
    setMine((m) => m.filter((p) => p.id !== id));
  };

  const phases = useMemo(
    () =>
      textMode === "ai"
        ? ["Продумываю сюжет и пишу тексты…", "Подбираю реальные фотографии в интернете…", "Верстаю слайды в выбранном стиле…", "Почти готово, сохраняю проект…"]
        : ["Создаю структуру проекта…", "Применяю оформление…", "Готовлю редактор…", "Почти готово…"],
    [textMode],
  );

  return (
    <div className="min-h-screen bg-gradient-to-b from-violet-50 via-slate-50 to-slate-50">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-violet-600 to-cyan-400 text-lg text-white shadow">🧭</span>
          <span className="text-lg font-extrabold tracking-tight">Тур-Студия</span>
        </Link>
        <div className="hidden items-center gap-1.5 text-sm text-slate-500 sm:flex">
          {STEPS.map((s, i) => (
            <div key={s} className="flex items-center gap-1.5">
              <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${step > i ? "bg-violet-600 text-white" : "bg-slate-200 text-slate-500"}`}>{i + 1}</span>
              <span className={step === i + 1 ? "font-semibold text-slate-900" : ""}>{s}</span>
              {i < 2 && <span className="mx-1 text-slate-300">—</span>}
            </div>
          ))}
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-6 px-5 pb-16 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="min-w-0">
          {step === 1 && (
            <div className="fade-up">
              <h1 className="max-w-2xl text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
                Виртуальный тур или презентация <span className="bg-gradient-to-r from-violet-600 to-cyan-500 bg-clip-text text-transparent">на любую тему</span>
              </h1>
              <p className="mt-3 max-w-xl text-lg text-slate-600">Назовите тему — нейросеть предложит стиль и структуру, напишет текст, подберёт фото и будет править слайды по вашим словам.</p>

              <div className="mt-7 rounded-3xl bg-white p-5 shadow-xl shadow-violet-200/40 ring-1 ring-slate-200 sm:p-7">
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      ["tour", "🌍", "Виртуальный тур", "Сцены-остановки с фото, рассказом гида и автопрогулкой"],
                      ["presentation", "📊", "Презентация", "Слайды с тезисами, картинками и заметками докладчика"],
                    ] as const
                  ).map(([k, ic, name, desc]) => (
                    <button
                      key={k}
                      onClick={() => setKind(k)}
                      className={`rounded-2xl border-2 p-4 text-left transition ${kind === k ? "border-violet-500 bg-violet-50 shadow-sm" : "border-slate-200 hover:border-violet-300"}`}
                    >
                      <div className="text-2xl">{ic}</div>
                      <div className="mt-1 font-bold">{name}</div>
                      <div className="mt-0.5 text-xs text-slate-500">{desc}</div>
                    </button>
                  ))}
                </div>

                <label className="mt-5 block text-sm font-semibold text-slate-700">О чём?</label>
                <input
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !loading && fetchSuggestions()}
                  placeholder={kind === "tour" ? "Например: Прогулка по старому Токио" : "Например: Как работает блокчейн"}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-lg outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {EXAMPLES[kind].map((e) => (
                    <button key={e} onClick={() => setTopic(e)} className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600 hover:bg-violet-100 hover:text-violet-700">
                      {e}
                    </button>
                  ))}
                </div>

                <label className="mt-5 block text-sm font-semibold text-slate-700">
                  Пожелания <span className="font-normal text-slate-400">— необязательно, можно рассказать боту справа</span>
                </label>
                <textarea
                  value={wishes}
                  onChange={(e) => setWishes(e.target.value)}
                  rows={2}
                  placeholder="Для кого, какой тон, сколько времени, что обязательно показать…"
                  className="mt-1.5 w-full resize-none rounded-xl border border-slate-300 bg-white px-4 py-2.5 outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100"
                />

                {error && <div className="mt-3 rounded-xl bg-rose-50 px-4 py-2.5 text-sm text-rose-700 ring-1 ring-rose-200">{error}</div>}

                <button
                  onClick={fetchSuggestions}
                  disabled={loading}
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-6 py-3.5 text-base font-bold text-white shadow-lg shadow-violet-300/50 transition hover:brightness-110 disabled:opacity-70"
                >
                  {loading ? (
                    <>
                      <span className="dot" /> <span className="dot" /> <span className="dot" />
                      <span className="ml-2">Нейросеть подбирает варианты…</span>
                    </>
                  ) : (
                    "✨ Подобрать оформление и структуру"
                  )}
                </button>
              </div>
            </div>
          )}

          {step >= 2 && sug && (
            <div className="fade-up space-y-8">
              <div className="rounded-3xl bg-white p-5 ring-1 ring-slate-200 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold uppercase tracking-wider text-violet-600">{kind === "tour" ? "Виртуальный тур" : "Презентация"}</div>
                    <h2 className="text-2xl font-extrabold">{topic}</h2>
                  </div>
                  <button onClick={() => { setStep(1); }} className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">← Изменить тему</button>
                </div>
                {sug.understanding && <p className="mt-2 text-slate-600">🧠 {sug.understanding}</p>}
                {sug.audience && <p className="mt-1 text-sm text-slate-500">👥 Для кого: {sug.audience}</p>}
                {stale && (
                  <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">
                    После разговора с ботом тема или пожелания изменились.
                    <button onClick={fetchSuggestions} disabled={loading} className="rounded-lg bg-amber-500 px-3 py-1 font-semibold text-white hover:bg-amber-600 disabled:opacity-60">
                      {loading ? "Подбираю…" : "Подобрать варианты заново"}
                    </button>
                  </div>
                )}
                <label className="mt-4 block text-sm font-semibold text-slate-700">Название</label>
                <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-lg font-semibold outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100" />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {sug.titles.map((t) => (
                    <button key={t} onClick={() => setTitle(t)} className={`rounded-full px-3 py-1 text-xs ${title === t ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-violet-100"}`}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="mb-3 text-lg font-bold">1. Выберите стиль оформления</h3>
                <div className="grid gap-4 md:grid-cols-3">
                  {sug.styles.map((s, i) => (
                    <button
                      key={i}
                      onClick={() => setStyleIdx(i)}
                      className={`overflow-hidden rounded-2xl bg-white text-left ring-2 transition ${styleIdx === i ? "ring-violet-500 shadow-lg shadow-violet-200/60" : "ring-slate-200 hover:ring-violet-300"}`}
                    >
                      <SlideFrame slide={sampleSlide(title || topic, s.name, previewImg)} theme={s.theme} kind={kind} />
                      <div className="p-3.5">
                        <div className="flex items-center justify-between">
                          <div className="font-bold">{s.name}</div>
                          <div className="flex overflow-hidden rounded-md ring-1 ring-black/10">
                            {[s.theme.bg, s.theme.surface, s.theme.accent, s.theme.text].map((c, j) => (
                              <span key={j} className="h-5 w-5" style={{ background: c }} />
                            ))}
                          </div>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-500">{s.description}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="mb-3 text-lg font-bold">2. Выберите структуру {kind === "tour" ? "маршрута" : "презентации"}</h3>
                <div className="grid gap-4 md:grid-cols-3">
                  {sug.structures.map((st, i) => (
                    <button
                      key={i}
                      onClick={() => pickStructure(i)}
                      className={`rounded-2xl bg-white p-4 text-left ring-2 transition ${structIdx === i ? "ring-violet-500 shadow-lg shadow-violet-200/60" : "ring-slate-200 hover:ring-violet-300"}`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="font-bold">{st.name}</div>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{st.slides.length} сл.</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">{st.description}</p>
                      <ol className="mt-2 space-y-0.5 text-xs text-slate-600">
                        {st.slides.slice(0, 5).map((x, j) => (
                          <li key={j} className="truncate">{j + 1}. {x.title}</li>
                        ))}
                        {st.slides.length > 5 && <li className="text-slate-400">…и ещё {st.slides.length - 5}</li>}
                      </ol>
                    </button>
                  ))}
                </div>

                <div className="mt-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                  <div className="mb-2 text-sm font-semibold text-slate-700">Быстрая правка выбранной структуры</div>
                  <ol className="space-y-1.5">
                    {entries.map((en, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <span className="w-6 text-right text-xs text-slate-400">{i + 1}</span>
                        <input
                          value={en.title}
                          onChange={(e) => setEntries((l) => l.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                          className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-sm outline-none focus:border-violet-400"
                        />
                        <button disabled={i === 0} onClick={() => setEntries((l) => { const c = [...l]; [c[i - 1], c[i]] = [c[i], c[i - 1]]; return c; })} className="rounded px-1.5 text-slate-400 hover:bg-slate-100 disabled:opacity-30" title="Выше">↑</button>
                        <button disabled={i === entries.length - 1} onClick={() => setEntries((l) => { const c = [...l]; [c[i + 1], c[i]] = [c[i], c[i + 1]]; return c; })} className="rounded px-1.5 text-slate-400 hover:bg-slate-100 disabled:opacity-30" title="Ниже">↓</button>
                        <button disabled={entries.length <= 2} onClick={() => setEntries((l) => l.filter((_, j) => j !== i))} className="rounded px-1.5 text-rose-400 hover:bg-rose-50 disabled:opacity-30" title="Убрать">✕</button>
                      </li>
                    ))}
                  </ol>
                  <button onClick={() => setEntries((l) => [...l, { title: `Новый слайд ${l.length + 1}`, purpose: "", layout: "split-right" }])} className="mt-2 text-sm font-medium text-violet-600 hover:underline">+ Добавить слайд</button>
                </div>
              </div>

              <div>
                <h3 className="mb-3 text-lg font-bold">3. Кто напишет текст?</h3>
                <div className="grid gap-4 md:grid-cols-2">
                  {(
                    [
                      ["ai", "🤖", "Нейросеть", "Напишет весь текст, подберёт фото и расставит акценты. Всё можно будет править вручную или командами в чате."],
                      ["user", "✍️", "Я сам", "Получите готовую структуру с подсказками, что писать на каждом слайде. ИИ поможет, когда попросите."],
                    ] as const
                  ).map(([k, ic, name, desc]) => (
                    <button key={k} onClick={() => setTextMode(k)} className={`rounded-2xl bg-white p-5 text-left ring-2 transition ${textMode === k ? "ring-violet-500 shadow-lg shadow-violet-200/60" : "ring-slate-200 hover:ring-violet-300"}`}>
                      <div className="text-3xl">{ic}</div>
                      <div className="mt-1 text-lg font-bold">Текст пишет: {name}</div>
                      <p className="mt-1 text-sm text-slate-500">{desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700 ring-1 ring-rose-200">
                  {error}
                  {createdId && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button onClick={() => create({ id: createdId, from: progress.done })} className="rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700">Повторить генерацию</button>
                      <button onClick={() => router.push(`/p/${createdId}`)} className="rounded-lg bg-white px-3 py-1 font-semibold text-rose-700 ring-1 ring-rose-300 hover:bg-rose-100">Открыть редактор как есть</button>
                    </div>
                  )}
                </div>
              )}
              <button onClick={() => create()} disabled={creating || entries.length === 0} className="w-full rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 px-6 py-4 text-lg font-extrabold text-white shadow-xl shadow-violet-300/50 transition hover:brightness-110 disabled:opacity-60">
                🚀 Создать {kind === "tour" ? "тур" : "презентацию"}
              </button>
            </div>
          )}

          {step === 1 && mine.length > 0 && (
            <div className="mt-12">
              <h2 className="mb-4 text-xl font-bold">Ваши проекты</h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {mine.map((p) => (
                  <div key={p.id} className="group overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200 transition hover:shadow-lg">
                    <Link href={`/p/${p.id}`} className="block">
                      <div className="relative aspect-video" style={{ background: `linear-gradient(135deg, ${p.theme.bg}, ${p.theme.surface})` }}>
                        {p.cover && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.cover} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
                        )}
                        <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">{p.kind === "tour" ? "🌍 Тур" : "📊 Презентация"}</span>
                      </div>
                      <div className="p-3.5">
                        <div className="truncate font-bold">{p.title}</div>
                        <div className="text-xs text-slate-500">{p.slideCount} слайдов · {new Date(p.updatedAt).toLocaleDateString("ru-RU")}</div>
                      </div>
                    </Link>
                    <div className="flex gap-2 border-t border-slate-100 px-3.5 py-2 text-sm">
                      <Link href={`/p/${p.id}`} className="font-medium text-violet-600 hover:underline">Редактировать</Link>
                      <Link href={`/p/${p.id}/view`} className="font-medium text-slate-600 hover:underline">Смотреть</Link>
                      <button onClick={() => removeMine(p.id)} className="ml-auto text-rose-500 hover:underline">Удалить</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          <div className="flex h-[560px] flex-col overflow-hidden rounded-3xl bg-white shadow-xl shadow-violet-200/40 ring-1 ring-slate-200 lg:h-[calc(100vh-2rem)] lg:max-h-[720px]">
            <div className="flex items-center gap-2.5 border-b border-slate-200 bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-3 text-white">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-white/20 text-lg">🤖</span>
              <div>
                <div className="text-sm font-bold leading-tight">Помощник по замыслу</div>
                <div className="text-xs text-white/80">Расскажите идею своими словами — можно и просто поболтать</div>
              </div>
            </div>
            <div className="min-h-0 flex-1">
              <ChatPanel
                messages={msgs}
                busy={chatBusy}
                onSend={sendChat}
                placeholder="Опишите, какой тур или презентацию хотите…"
                welcome={"Привет! Я помогу сформулировать задумку. Расскажите, **о чём** будет проект, **для кого** он и **в каком настроении** — а я задам уточняющие вопросы и заполню форму. Если захотите просто поговорить о чём-то другом — тоже можно 🙂"}
                chips={["Хочу тур по Парижу для школьников", "Презентация стартапа для инвесторов", "Не знаю, с чего начать — помоги придумать"]}
              />
            </div>
          </div>
        </aside>
      </main>

      {creating && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/70 p-6 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-2xl">
            <div className="mx-auto mb-5 h-14 w-14 animate-spin rounded-full border-4 border-violet-200 border-t-violet-600" />
            <div className="text-xl font-extrabold">Создаю «{title}»</div>
            <div className="mt-2 min-h-[2.5rem] text-slate-600">
              {textMode === "ai" && progress.total > 0
                ? `Пишу текст и подбираю фото: слайды ${Math.min(progress.done + 1, progress.total)}–${Math.min(progress.done + 4, progress.total)} из ${progress.total}…`
                : phases[Math.min(phase, phases.length - 1)]}
            </div>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all duration-1000" style={{ width: `${textMode === "ai" && progress.total > 0 ? 8 + (progress.done / progress.total) * 90 : 25 + phase * 22}%` }} />
            </div>
            {textMode === "ai" && <div className="mt-3 text-xs text-slate-400">Каждая пачка слайдов занимает 20–60 секунд — не закрывайте вкладку</div>}
          </div>
        </div>
      )}
    </div>
  );
}
