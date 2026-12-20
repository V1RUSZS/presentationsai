"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Action, ChatMsg, Doc, Layout, Project, Slide, SlideImage, Theme } from "@/lib/types";
import { applyActions, newSlide, uid } from "@/lib/actions";
import { FONT_KEYS, FONT_LABELS, LAYOUT_KEYS, LAYOUT_LABELS, STYLE_KEYS, STYLE_LABELS, sanitizeTheme } from "@/lib/theme";
import { ChatPanel } from "./ChatPanel";
import { SlideFrame } from "./SlideView";
import { exportPptx } from "@/lib/exportPptx";
import { exportPdf } from "@/lib/exportPdf";
import { isTouchDevice, triggerDownload } from "@/lib/download";

type Tab = "chat" | "slide" | "style";

const LAYOUT_ICON: Record<Layout, string> = {
  cover: "🏷",
  full: "🖼",
  "split-left": "◧",
  "split-right": "◨",
  text: "☰",
  quote: "❝",
};

const inputCls = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100";

export default function Editor({ initial }: { initial: Project }) {
  const [doc, setDocState] = useState<Doc>({ title: initial.title, theme: initial.theme, slides: initial.slides });
  const docRef = useRef(doc);
  const past = useRef<Doc[]>([]);
  const future = useRef<Doc[]>([]);
  const lastKey = useRef({ key: "", t: 0 });
  const [, setVer] = useState(0);
  const [sel, setSel] = useState(0);
  const [tab, setTab] = useState<Tab>("chat");
  const [msgs, setMsgs] = useState<ChatMsg[]>(initial.chat.map((m) => ({ ...m, canUndo: false })));
  const msgsRef = useRef(msgs);
  const [busy, setBusy] = useState(false);
  const [save, setSave] = useState<"saved" | "saving" | "error">("saved");
  const [toast, setToast] = useState("");
  const snapshots = useRef<Record<string, Doc>>({});
  const firstRun = useRef(true);
  const dragFrom = useRef<number | null>(null);

  const [imgQuery, setImgQuery] = useState("");
  const [imgResults, setImgResults] = useState<SlideImage[]>([]);
  const [imgLoading, setImgLoading] = useState(false);
  const [imgError, setImgError] = useState("");
  const [imgUrl, setImgUrl] = useState("");

  const slides = doc.slides;
  const idx = Math.min(sel, slides.length - 1);
  const slide = slides[idx];
  const isTour = initial.kind === "tour";

  const setDoc = (d: Doc) => {
    docRef.current = d;
    setDocState(d);
  };
  const updateMsgs = (fn: (m: ChatMsg[]) => ChatMsg[]) => {
    const next = fn(msgsRef.current);
    msgsRef.current = next;
    setMsgs(next);
  };
  const flash = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(""), 2200);
  };

  const commit = useCallback((next: Doc, key?: string) => {
    const now = Date.now();
    const coalesce = key && lastKey.current.key === key && now - lastKey.current.t < 1500;
    if (!coalesce) {
      past.current.push(docRef.current);
      if (past.current.length > 100) past.current.shift();
    }
    lastKey.current = { key: key || "", t: now };
    future.current = [];
    docRef.current = next;
    setDocState(next);
    if (msgsRef.current.some((m) => m.canUndo)) {
      const cleared = msgsRef.current.map((m) => (m.canUndo ? { ...m, canUndo: false } : m));
      msgsRef.current = cleared;
      setMsgs(cleared);
    }
    setVer((v) => v + 1);
  }, []);

  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(docRef.current);
    lastKey.current = { key: "", t: 0 };
    setDoc(prev);
    setVer((v) => v + 1);
  }, []);
  const redo = useCallback(() => {
    const nxt = future.current.pop();
    if (!nxt) return;
    past.current.push(docRef.current);
    lastKey.current = { key: "", t: 0 };
    setDoc(nxt);
    setVer((v) => v + 1);
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [undo, redo]);

  // автосохранение
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSave("saving");
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/projects/${initial.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: doc.title,
            theme: doc.theme,
            slides: doc.slides,
            chat: msgs.map((m) => ({ ...m, canUndo: false })),
          }),
        });
        setSave(r.ok ? "saved" : "error");
      } catch {
        setSave("error");
      }
    }, 900);
    return () => clearTimeout(t);
  }, [doc, msgs, initial.id]);

  /* ----- правки слайдов вручную ----- */
  const patchSlide = (i: number, patch: Partial<Slide>, key?: string) => {
    const s = docRef.current.slides.map((x, j) => (j === i ? { ...x, ...patch, hint: patch.body !== undefined || patch.bullets !== undefined ? undefined : x.hint } : x));
    commit({ ...docRef.current, slides: s }, key ? `${key}-${docRef.current.slides[i]?.id}` : undefined);
  };
  const addSlide = (afterIdx?: number) => {
    const at = (afterIdx ?? slides.length - 1) + 1;
    const s = [...docRef.current.slides];
    s.splice(at, 0, newSlide({ title: "Новый слайд", layout: "split-right" }));
    commit({ ...docRef.current, slides: s });
    setSel(at);
  };
  const dupSlide = (i: number) => {
    const s = [...docRef.current.slides];
    s.splice(i + 1, 0, { ...s[i], id: uid() });
    commit({ ...docRef.current, slides: s });
    setSel(i + 1);
  };
  const delSlide = (i: number) => {
    if (docRef.current.slides.length <= 1) return flash("Нельзя удалить единственный слайд");
    const s = docRef.current.slides.filter((_, j) => j !== i);
    commit({ ...docRef.current, slides: s });
    setSel(Math.max(0, Math.min(i, s.length - 1)));
  };
  const moveSlide = (from: number, to: number) => {
    if (from === to || to < 0 || to >= docRef.current.slides.length) return;
    const s = [...docRef.current.slides];
    const [x] = s.splice(from, 1);
    s.splice(to, 0, x);
    commit({ ...docRef.current, slides: s });
    setSel(to);
  };
  const patchTheme = (p: Partial<Theme>, key = "theme") => commit({ ...docRef.current, theme: sanitizeTheme({ ...docRef.current.theme, ...p }, docRef.current.theme) }, key);

  /* ----- поиск картинок ----- */
  const searchImgs = async (q: string, gen = false) => {
    if (!q.trim()) return;
    setImgLoading(true);
    setImgError("");
    try {
      const r = await fetch(`/api/images?q=${encodeURIComponent(q.trim())}${gen ? "&gen=1" : ""}`);
      const d = await r.json();
      setImgResults(d.images || []);
      if (!d.images?.length) setImgError("Ничего не нашлось. Попробуйте другой запрос (лучше на английском) или сгенерируйте картинку.");
    } catch {
      setImgError("Не удалось выполнить поиск. Проверьте соединение.");
    } finally {
      setImgLoading(false);
    }
  };
  const setImage = (img: SlideImage | null) => {
    const patch: Partial<Slide> = { image: img };
    if (img && slide.layout === "text") patch.layout = "split-right";
    patchSlide(idx, patch);
  };

  /* ----- чат ----- */
  const history = (list: ChatMsg[]) =>
    list
      .filter((m) => !m.error && (m.content || m.applied?.length))
      .map((m) => {
        let c = m.content;
        if (m.applied?.length) c += `${c ? "\n" : ""}[Внесено в проект: ${m.applied.join("; ")}]`;
        const pend = m.proposals?.filter((p) => p.status === "pending");
        if (pend?.length) c += `\n[Предложено, ждёт решения пользователя: ${pend.map((p) => p.title).join("; ")}]`;
        const done = m.proposals?.filter((p) => p.status !== "pending");
        if (done?.length) c += `\n[Решения по предложениям: ${done.map((p) => `${p.title} — ${p.status === "applied" ? "применено" : "отклонено"}`).join("; ")}]`;
        return { role: m.role, content: c };
      });

  const sendChat = async (text: string) => {
    const user: ChatMsg = { id: uid(), role: "user", content: text, ts: Date.now() };
    updateMsgs((m) => [...m, user]);
    setTab("chat");
    setBusy(true);
    try {
      const d0 = docRef.current;
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "editor",
          messages: history(msgsRef.current),
          doc: d0,
          meta: { kind: initial.kind, topic: initial.topic, textMode: initial.textMode, wishes: initial.wishes, selected: idx },
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Ошибка");
      const actions: Action[] = d.actions || [];
      let applied: string[] | undefined;
      let content: string = d.reply || "";
      const id = uid();
      let canUndo = false;
      if (actions.length) {
        const res = applyActions(docRef.current, actions);
        if (res.log.length) {
          snapshots.current[id] = docRef.current;
          commit(res.doc);
          applied = res.log;
          canUndo = true;
        }
        if (res.skipped.length) content += `${content ? "\n\n" : ""}⚠ Не удалось выполнить: ${res.skipped.join("; ")}.`;
      }
      if (!content && !applied && !(d.proposals || []).length) {
        content = "Нейросеть вернула пустой ответ — попробуйте сформулировать иначе.";
      }
      updateMsgs((m) => [...m, { id, role: "assistant", content, ts: Date.now(), applied, canUndo, proposals: d.proposals || [] }]);
    } catch (e) {
      updateMsgs((m) => [...m, { id: uid(), role: "assistant", content: e instanceof Error ? e.message : "Ошибка", ts: Date.now(), error: true }]);
    } finally {
      setBusy(false);
    }
  };

  const setProposalStatus = (msgId: string, pid: string, status: "applied" | "dismissed") =>
    updateMsgs((list) => list.map((m) => (m.id === msgId ? { ...m, proposals: m.proposals?.map((p) => (p.id === pid ? { ...p, status } : p)) } : m)));

  const applyProposal = (msgId: string, pid: string) => {
    const p = msgsRef.current.find((m) => m.id === msgId)?.proposals?.find((x) => x.id === pid);
    if (!p || p.status !== "pending") return;
    const res = applyActions(docRef.current, p.actions);
    const id = uid();
    if (res.log.length) {
      snapshots.current[id] = docRef.current;
      commit(res.doc);
    }
    setProposalStatus(msgId, pid, "applied");
    updateMsgs((list) => [
      ...list,
      {
        id,
        role: "assistant",
        content: res.skipped.length ? `⚠ Часть не удалось применить: ${res.skipped.join("; ")}.` : "",
        ts: Date.now(),
        applied: res.log.length ? res.log : undefined,
        canUndo: res.log.length > 0,
      },
    ]);
  };

  const undoMsg = (msgId: string) => {
    const snap = snapshots.current[msgId];
    if (!snap) return;
    commit(snap);
    updateMsgs((list) => list.map((m) => (m.id === msgId ? { ...m, canUndo: false, applied: m.applied?.map((a) => a) } : m)));
    flash("Изменения отменены");
  };

  const [exportBusy, setExportBusy] = useState<string | null>(null);
  const [ready, setReady] = useState<{ url: string; name: string; note?: string } | null>(null);
  const runExport = async (kindOut: "pdf" | "pptx") => {
    if (exportBusy) return;
    setReady(null);
    setExportBusy(kindOut === "pdf" ? "Готовлю PDF…" : "Готовлю PPTX…");
    try {
      const d = docRef.current;
      const r =
        kindOut === "pdf"
          ? await exportPdf(d, initial.kind, (n, total) => setExportBusy(`PDF: слайд ${n} из ${total}…`))
          : await exportPptx(d, initial.kind);
      const note = "skippedImages" in r && r.skippedImages ? `Не удалось добавить картинок: ${r.skippedImages}.` : undefined;
      if (isTouchDevice()) {
        // на телефоне ссылку нужно нажать самому: так загрузка работает надёжнее всего
        setReady({ url: URL.createObjectURL(r.blob), name: r.name, note });
      } else {
        triggerDownload(r.blob, r.name);
        if (note) setReady({ url: "", name: r.name, note });
      }
    } catch (e) {
      console.error(e);
      setReady({ url: "", name: "", note: "Не удалось создать файл. Попробуйте ещё раз." });
    } finally {
      setExportBusy(null);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${location.origin}/p/${initial.id}/view`);
      flash("Ссылка на просмотр скопирована");
    } catch {
      flash(`${location.origin}/p/${initial.id}/view`);
    }
  };

  const chips = slide
    ? [
        `Предложи 3 идеи, как улучшить слайд ${idx + 1}`,
        "Предложи другие варианты оформления",
        isTour ? "Добавь в тур ещё одну остановку" : "Добавь в конец слайд с выводами",
        "Расскажи что-нибудь интересное по теме",
      ]
    : [];

  if (!slide) return null;

  return (
    <div className="flex min-h-screen flex-col bg-slate-100 lg:h-screen lg:overflow-hidden">
      {/* Верхняя панель */}
      <header className="no-print flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <Link href="/" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet-600 to-cyan-400 text-lg text-white" title="На главную">🧭</Link>
        <input
          value={doc.title}
          onChange={(e) => commit({ ...docRef.current, title: e.target.value }, "title")}
          className="min-w-0 flex-1 rounded-lg border border-transparent px-2.5 py-1.5 text-base font-bold outline-none hover:border-slate-200 focus:border-violet-400 sm:max-w-md"
        />
        <span className="hidden rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600 sm:inline">{isTour ? "🌍 Виртуальный тур" : "📊 Презентация"}</span>
        <span className={`text-xs ${save === "error" ? "text-rose-600" : "text-slate-400"}`}>{save === "saving" ? "Сохранение…" : save === "error" ? "Ошибка сохранения" : "✓ Сохранено"}</span>
        <div className="ml-auto flex items-center gap-1.5">
          <button onClick={undo} disabled={!past.current.length} className="rounded-lg px-2.5 py-1.5 text-sm ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-35" title="Отменить (Ctrl+Z)">↶</button>
          <button onClick={redo} disabled={!future.current.length} className="rounded-lg px-2.5 py-1.5 text-sm ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-35" title="Вернуть (Ctrl+Y)">↷</button>
          <button onClick={copyLink} className="rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-slate-200 hover:bg-slate-50">🔗 Поделиться</button>
          <button onClick={() => runExport("pdf")} disabled={!!exportBusy} className="rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-50" title="Скачать PDF">
            📄 PDF
          </button>
          <button onClick={() => runExport("pptx")} disabled={!!exportBusy} className="rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-50" title="Скачать файл для PowerPoint">
            📥 PPTX
          </button>
          <Link href={`/p/${initial.id}/view`} target="_blank" className="rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-1.5 text-sm font-bold text-white hover:brightness-110">▶ {isTour ? "Начать тур" : "Показ"}</Link>
        </div>
      </header>
      {exportBusy && (
        <div className="no-print fixed inset-x-3 bottom-4 z-50 mx-auto max-w-sm rounded-2xl bg-slate-900 px-4 py-3 text-center text-sm font-medium text-white shadow-xl">{exportBusy}</div>
      )}
      {ready && !exportBusy && (
        <div className="no-print fixed inset-x-3 bottom-4 z-50 mx-auto max-w-sm rounded-2xl bg-white p-4 shadow-2xl ring-1 ring-slate-200">
          {ready.url ? (
            <>
              <p className="mb-2 text-sm font-semibold text-slate-800">Файл готов</p>
              <a href={ready.url} download={ready.name} className="block rounded-xl bg-violet-600 px-4 py-3 text-center text-sm font-bold text-white">
                ⬇ Скачать {ready.name}
              </a>
            </>
          ) : null}
          {ready.note && <p className="mt-2 text-xs text-slate-600">{ready.note}</p>}
          <button onClick={() => setReady(null)} className="mt-2 w-full text-center text-xs text-slate-500">Закрыть</button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Список слайдов */}
        <aside className="no-print flex shrink-0 gap-2 overflow-x-auto border-b border-slate-200 bg-white p-2 lg:w-52 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden lg:border-b-0 lg:border-r scroll-thin">
          {slides.map((s, i) => (
            <div
              key={s.id}
              draggable
              onDragStart={() => (dragFrom.current = i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragFrom.current !== null) moveSlide(dragFrom.current, i);
                dragFrom.current = null;
              }}
              onClick={() => setSel(i)}
              className={`group relative w-40 shrink-0 cursor-pointer rounded-lg p-1 lg:w-full ${i === idx ? "bg-violet-100 ring-2 ring-violet-500" : "hover:bg-slate-100"}`}
            >
              <div className="flex items-start gap-1.5">
                <span className="w-4 pt-0.5 text-center text-[11px] font-semibold text-slate-400">{i + 1}</span>
                <div className="min-w-0 flex-1 overflow-hidden rounded-md ring-1 ring-black/10">
                  <SlideFrame slide={s} theme={doc.theme} kind={initial.kind} />
                </div>
              </div>
              <div className="mt-1 hidden items-center justify-end gap-0.5 text-xs text-slate-500 group-hover:flex">
                <button title="Выше" onClick={(e) => { e.stopPropagation(); moveSlide(i, i - 1); }} className="rounded px-1 hover:bg-white">↑</button>
                <button title="Ниже" onClick={(e) => { e.stopPropagation(); moveSlide(i, i + 1); }} className="rounded px-1 hover:bg-white">↓</button>
                <button title="Дублировать" onClick={(e) => { e.stopPropagation(); dupSlide(i); }} className="rounded px-1 hover:bg-white">⧉</button>
                <button title="Удалить" onClick={(e) => { e.stopPropagation(); delSlide(i); }} className="rounded px-1 text-rose-500 hover:bg-white">✕</button>
              </div>
            </div>
          ))}
          <button onClick={() => addSlide(idx)} className="w-40 shrink-0 rounded-lg border-2 border-dashed border-slate-300 py-3 text-sm font-medium text-slate-500 hover:border-violet-400 hover:text-violet-600 lg:w-full">
            + Слайд
          </button>
        </aside>

        {/* Холст */}
        <main className="scroll-thin flex min-w-0 flex-1 flex-col items-center overflow-y-auto p-4 lg:p-6">
          <div className="w-full max-w-4xl">
            <div className="overflow-hidden rounded-xl shadow-2xl shadow-slate-400/40 ring-1 ring-black/10">
              <SlideFrame slide={slide} theme={doc.theme} kind={initial.kind} placeholders index={idx} kenburns={false} />
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
              <div>Слайд {idx + 1} из {slides.length}</div>
              <div className="flex gap-1.5">
                <button onClick={() => setSel(Math.max(0, idx - 1))} disabled={idx === 0} className="rounded-lg px-3 py-1 ring-1 ring-slate-300 hover:bg-white disabled:opacity-40">← Назад</button>
                <button onClick={() => setSel(Math.min(slides.length - 1, idx + 1))} disabled={idx === slides.length - 1} className="rounded-lg px-3 py-1 ring-1 ring-slate-300 hover:bg-white disabled:opacity-40">Далее →</button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={busy} onClick={() => sendChat(`Напиши текст для слайда ${idx + 1} («${slide.title || "без названия"}»): заголовок, основной текст и пункты.`)} className="rounded-full bg-violet-100 px-3.5 py-1.5 text-sm font-medium text-violet-700 hover:bg-violet-200 disabled:opacity-50">✨ Написать текст ИИ</button>
              <button disabled={busy} onClick={() => sendChat(`Перепиши текст слайда ${idx + 1} лучше: живее и точнее, без потери смысла.`)} className="rounded-full bg-violet-100 px-3.5 py-1.5 text-sm font-medium text-violet-700 hover:bg-violet-200 disabled:opacity-50">🪄 Улучшить текст</button>
              <button disabled={busy} onClick={() => sendChat(`Подбери для слайда ${idx + 1} другое подходящее фото.`)} className="rounded-full bg-violet-100 px-3.5 py-1.5 text-sm font-medium text-violet-700 hover:bg-violet-200 disabled:opacity-50">🖼 Другое фото</button>
            </div>
          </div>
        </main>

        {/* Правая панель */}
        <aside className="no-print flex h-[640px] shrink-0 flex-col border-t border-slate-200 bg-white lg:h-auto lg:w-[400px] lg:border-l lg:border-t-0">
          <div className="flex border-b border-slate-200 text-sm font-semibold">
            {(
              [
                ["chat", "🤖 Чат с ИИ"],
                ["slide", "✏️ Слайд"],
                ["style", "🎨 Стиль"],
              ] as const
            ).map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} className={`flex-1 px-2 py-3 ${tab === k ? "border-b-2 border-violet-600 text-violet-700" : "text-slate-500 hover:text-slate-800"}`}>
                {l}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1">
            {tab === "chat" && (
              <ChatPanel
                messages={msgs}
                busy={busy}
                onSend={sendChat}
                onApply={applyProposal}
                onDismiss={(m, p) => setProposalStatus(m, p, "dismissed")}
                onUndo={undoMsg}
                placeholder={`Команда или вопрос… (выбран слайд ${idx + 1})`}
                chips={chips}
                welcome={`Я вижу весь проект «${doc.title}» и выбранный слайд. Попросите — **напишу**, **перепишу**, **добавлю слайд**, **найду фото**, **поменяю цвета**. Если попросите совета — предложу варианты и ничего не трону без вашего «Применить». А ещё со мной можно просто болтать на любые темы.`}
              />
            )}

            {tab === "slide" && (
              <div className="scroll-thin h-full space-y-4 overflow-y-auto p-3.5 text-sm">
                <div>
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Макет</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {LAYOUT_KEYS.map((l) => (
                      <button key={l} onClick={() => patchSlide(idx, { layout: l })} className={`rounded-lg px-1.5 py-2 text-xs ${slide.layout === l ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-violet-100"}`}>
                        <div className="text-base">{LAYOUT_ICON[l]}</div>
                        {LAYOUT_LABELS[l]}
                      </button>
                    ))}
                  </div>
                </div>
                <Field label="Заголовок"><input className={inputCls} value={slide.title} onChange={(e) => patchSlide(idx, { title: e.target.value }, "title")} /></Field>
                <Field label="Подзаголовок"><input className={inputCls} value={slide.subtitle} onChange={(e) => patchSlide(idx, { subtitle: e.target.value }, "subtitle")} /></Field>
                {(isTour || slide.location) && (
                  <Field label="📍 Место / остановка"><input className={inputCls} value={slide.location} onChange={(e) => patchSlide(idx, { location: e.target.value }, "location")} placeholder="Например: Площадь Святого Марка" /></Field>
                )}
                <Field label={slide.layout === "quote" ? "Текст цитаты" : isTour ? "Рассказ гида" : "Основной текст"}>
                  <textarea className={inputCls} rows={5} value={slide.body} placeholder={slide.hint ? `Подсказка: ${slide.hint}` : ""} onChange={(e) => patchSlide(idx, { body: e.target.value }, "body")} />
                </Field>
                <Field label={isTour ? "Точки интереса (по одной на строку)" : "Пункты (по одному на строку)"}>
                  <BulletsField key={slide.id} value={slide.bullets} onChange={(b) => patchSlide(idx, { bullets: b }, "bullets")} />
                </Field>
                <Field label="Заметки докладчика"><textarea className={inputCls} rows={3} value={slide.notes} onChange={(e) => patchSlide(idx, { notes: e.target.value }, "notes")} /></Field>

                <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Картинка</div>
                  {slide.image ? (
                    <div className="mb-3 flex gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={slide.image.url} alt="" referrerPolicy="no-referrer" className="h-20 w-32 rounded-lg object-cover ring-1 ring-black/10" />
                      <div className="min-w-0 flex-1 text-xs text-slate-500">
                        <div className="line-clamp-3">{slide.image.credit || "Своё изображение"}</div>
                        <button onClick={() => setImage(null)} className="mt-1.5 font-medium text-rose-600 hover:underline">Убрать</button>
                      </div>
                    </div>
                  ) : (
                    <div className="mb-3 text-xs text-slate-500">Картинки нет. Найдите в интернете, сгенерируйте или вставьте ссылку.</div>
                  )}
                  <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); searchImgs(imgQuery || slide.title); }}>
                    <input className={inputCls} value={imgQuery} onChange={(e) => setImgQuery(e.target.value)} placeholder={`Поиск фото: ${slide.title || "запрос"}`} />
                    <button className="shrink-0 rounded-lg bg-violet-600 px-3 text-sm font-semibold text-white hover:bg-violet-700">Найти</button>
                  </form>
                  <button onClick={() => searchImgs(imgQuery || slide.title, true)} className="mt-1.5 text-xs font-medium text-violet-700 hover:underline">🎨 Сгенерировать картинку нейросетью по этому запросу</button>
                  {imgLoading && <div className="mt-2 text-xs text-slate-500">Ищу…</div>}
                  {imgError && <div className="mt-2 text-xs text-rose-600">{imgError}</div>}
                  {imgResults.length > 0 && (
                    <div className="mt-2 grid grid-cols-3 gap-1.5">
                      {imgResults.map((im, i) => (
                        <button key={i} onClick={() => { setImage({ ...im, query: im.query || imgQuery }); flash("Картинка выбрана"); }} className="overflow-hidden rounded-md ring-1 ring-black/10 hover:ring-2 hover:ring-violet-500" title={im.credit}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={im.url} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-video w-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                  <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (/^https?:\/\//.test(imgUrl.trim())) { setImage({ url: imgUrl.trim(), source: "user", credit: "Своё изображение" }); setImgUrl(""); } else flash("Нужна ссылка вида https://…"); }}>
                    <input className={inputCls} value={imgUrl} onChange={(e) => setImgUrl(e.target.value)} placeholder="Или вставьте ссылку на картинку" />
                    <button className="shrink-0 rounded-lg bg-slate-200 px-3 text-sm font-medium hover:bg-slate-300">ОК</button>
                  </form>
                </div>
              </div>
            )}

            {tab === "style" && (
              <div className="scroll-thin h-full space-y-4 overflow-y-auto p-3.5 text-sm">
                <button disabled={busy} onClick={() => sendChat("Предложи 3 разных варианта оформления для моего проекта (цвета, шрифты, стиль). Ничего не применяй, пока я не выберу.")} className="w-full rounded-xl bg-violet-100 py-2.5 font-semibold text-violet-700 hover:bg-violet-200 disabled:opacity-50">✨ Попросить ИИ предложить оформление</button>
                <Field label="Название палитры"><input className={inputCls} value={doc.theme.name} onChange={(e) => patchTheme({ name: e.target.value }, "tname")} /></Field>
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      ["bg", "Фон"],
                      ["surface", "Карточки"],
                      ["text", "Текст"],
                      ["muted", "Доп. текст"],
                      ["accent", "Акцент"],
                    ] as const
                  ).map(([k, l]) => (
                    <label key={k} className="flex items-center gap-2 rounded-lg bg-slate-50 p-2 ring-1 ring-slate-200">
                      <input type="color" value={doc.theme[k]} onChange={(e) => patchTheme({ [k]: e.target.value }, "c-" + k)} className="h-8 w-10 cursor-pointer rounded border-0 bg-transparent p-0" />
                      <span className="text-xs font-medium text-slate-600">{l}</span>
                    </label>
                  ))}
                </div>
                <Field label="Шрифт заголовков">
                  <select className={inputCls} value={doc.theme.headingFont} onChange={(e) => patchTheme({ headingFont: e.target.value as Theme["headingFont"] })}>
                    {FONT_KEYS.map((f) => <option key={f} value={f}>{FONT_LABELS[f]}</option>)}
                  </select>
                </Field>
                <Field label="Шрифт текста">
                  <select className={inputCls} value={doc.theme.bodyFont} onChange={(e) => patchTheme({ bodyFont: e.target.value as Theme["bodyFont"] })}>
                    {FONT_KEYS.map((f) => <option key={f} value={f}>{FONT_LABELS[f]}</option>)}
                  </select>
                </Field>
                <Field label="Характер оформления">
                  <div className="grid grid-cols-3 gap-1.5">
                    {STYLE_KEYS.map((s) => (
                      <button key={s} onClick={() => patchTheme({ style: s })} className={`rounded-lg px-2 py-2 text-xs ${doc.theme.style === s ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-violet-100"}`}>{STYLE_LABELS[s]}</button>
                    ))}
                  </div>
                </Field>
                <Field label={`Затемнение фото: ${Math.round(doc.theme.overlay * 100)}%`}>
                  <input type="range" min={0} max={85} value={Math.round(doc.theme.overlay * 100)} onChange={(e) => patchTheme({ overlay: Number(e.target.value) / 100 }, "overlay")} className="w-full accent-violet-600" />
                </Field>
              </div>
            )}
          </div>
        </aside>
      </div>

      {toast && <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">{toast}</div>}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function BulletsField({ value, onChange }: { value: string[]; onChange: (b: string[]) => void }) {
  const parse = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean);
  const [text, setText] = useState(value.join("\n"));
  const joined = value.join("\n");
  useEffect(() => {
    // синхронизация при внешних изменениях (ИИ, отмена)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setText((t) => (parse(t).join("\n") === joined ? t : joined));
  }, [joined]);
  return (
    <textarea
      className={inputCls}
      rows={4}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parse(e.target.value));
      }}
    />
  );
}
