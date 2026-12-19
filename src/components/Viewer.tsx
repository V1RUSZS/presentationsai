"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Project } from "@/lib/types";
import { SlideCanvas, SlideFrame } from "./SlideView";

export default function Viewer({ project }: { project: Project }) {
  const { slides, theme, kind } = project;
  const isTour = kind === "tour";
  const [i, setI] = useState(0);
  const [size, setSize] = useState({ w: 1280, h: 720 });
  const [idle, setIdle] = useState(false);
  const [auto, setAuto] = useState(false);
  const [voice, setVoice] = useState(false);
  const [list, setList] = useState(false);
  const [notes, setNotes] = useState(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const go = useCallback((n: number) => setI((cur) => Math.max(0, Math.min(slides.length - 1, typeof n === "number" ? n : cur))), [slides.length]);
  const next = useCallback(() => setI((c) => Math.min(slides.length - 1, c + 1)), [slides.length]);
  const prev = useCallback(() => setI((c) => Math.max(0, c - 1)), []);

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const toggleFs = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") prev();
      else if (e.key === "Home") setI(0);
      else if (e.key === "End") setI(slides.length - 1);
      else if (e.key.toLowerCase() === "f") toggleFs();
      else if (e.key.toLowerCase() === "n") setNotes((v) => !v);
      else if (e.key.toLowerCase() === "m") setList((v) => !v);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [next, prev, slides.length, toggleFs]);

  const poke = useCallback(() => {
    setIdle(false);
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setIdle(true), 3200);
  }, []);
  useEffect(() => {
    poke();
    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [poke]);

  const s = slides[i];
  const spoken = [s.location, s.title !== project.title ? s.title : "", s.body, s.bullets.length ? (isTour ? "Обратите внимание: " : "") + s.bullets.join(". ") : ""].filter(Boolean).join(". ");

  // озвучка + автопрогулка
  useEffect(() => {
    const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const advance = (delay: number) => {
      timer = setTimeout(() => {
        if (i >= slides.length - 1) setAuto(false);
        else setI(i + 1);
      }, delay);
    };
    if (voice && synth) {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(spoken);
      u.lang = "ru-RU";
      u.rate = 0.98;
      const v = synth.getVoices().find((x) => x.lang.toLowerCase().startsWith("ru"));
      if (v) u.voice = v;
      u.onend = () => auto && advance(1200);
      u.onerror = () => auto && advance(6000);
      synth.speak(u);
    } else if (auto) {
      advance(Math.max(7000, spoken.length * 60));
    }
    return () => {
      if (timer) clearTimeout(timer);
      synth?.cancel();
    };
  }, [i, auto, voice, spoken, slides.length]);

  const scale = Math.min(size.w / 1280, size.h / 720);
  const hasVoice = typeof window !== "undefined" && "speechSynthesis" in window;
  const barCls = `transition-opacity duration-500 ${idle ? "pointer-events-none opacity-0" : "opacity-100"}`;

  return (
    <div className="fixed inset-0 select-none overflow-hidden bg-black" onMouseMove={poke} onTouchStart={poke} style={{ cursor: idle ? "none" : "default" }}>
      <div className="absolute left-1/2 top-1/2" style={{ width: 1280 * scale, height: 720 * scale, transform: "translate(-50%,-50%)" }}>
        <div key={i} className="fade-up" style={{ width: 1280, height: 720, transform: `scale(${scale})`, transformOrigin: "top left" }}>
          <SlideCanvas slide={s} theme={theme} kind={kind} kenburns={isTour} index={i} />
        </div>
        <button aria-label="Назад" onClick={prev} className="absolute inset-y-0 left-0 w-1/5 cursor-w-resize" />
        <button aria-label="Вперёд" onClick={next} className="absolute inset-y-0 right-0 w-1/5 cursor-e-resize" />
      </div>

      {/* верхняя панель */}
      <div className={`absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/70 to-transparent p-3 text-white ${barCls}`}>
        <Link href={`/p/${project.id}`} className="rounded-lg bg-white/15 px-3 py-1.5 text-sm font-medium backdrop-blur hover:bg-white/25">← В редактор</Link>
        <div className="min-w-0 flex-1 truncate px-2 text-sm font-semibold opacity-90">{project.title}</div>
        <button onClick={() => setList((v) => !v)} className="rounded-lg bg-white/15 px-3 py-1.5 text-sm backdrop-blur hover:bg-white/25">{isTour ? "🗺 Маршрут" : "☰ Слайды"}</button>
        <button onClick={toggleFs} className="rounded-lg bg-white/15 px-3 py-1.5 text-sm backdrop-blur hover:bg-white/25">⛶</button>
      </div>

      {/* нижняя панель */}
      <div className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pb-3 pt-10 text-white ${barCls}`}>
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <button onClick={prev} disabled={i === 0} className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-lg backdrop-blur hover:bg-white/30 disabled:opacity-30">‹</button>
          <div className="flex-1">
            <div className="mb-1 flex justify-between text-xs opacity-80">
              <span>{isTour && s.location ? `📍 ${s.location}` : s.title}</span>
              <span>{i + 1} / {slides.length}</span>
            </div>
            <div className="flex gap-1">
              {slides.map((_, k) => (
                <button key={k} onClick={() => go(k)} aria-label={`Слайд ${k + 1}`} className="h-1.5 flex-1 rounded-full transition" style={{ background: k <= i ? theme.accent : "rgba(255,255,255,.3)" }} />
              ))}
            </div>
          </div>
          <button onClick={next} disabled={i === slides.length - 1} className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-lg backdrop-blur hover:bg-white/30 disabled:opacity-30">›</button>
        </div>
        <div className="mx-auto mt-2 flex max-w-3xl flex-wrap justify-center gap-2 text-sm">
          <button onClick={() => setAuto((v) => !v)} className={`rounded-full px-3.5 py-1 backdrop-blur ${auto ? "bg-white text-slate-900" : "bg-white/15 hover:bg-white/25"}`}>{auto ? "⏸ Остановить" : isTour ? "▶ Автопрогулка" : "▶ Автопоказ"}</button>
          {hasVoice && (
            <button onClick={() => setVoice((v) => !v)} className={`rounded-full px-3.5 py-1 backdrop-blur ${voice ? "bg-white text-slate-900" : "bg-white/15 hover:bg-white/25"}`}>{voice ? "🔊 Озвучка включена" : "🔈 Озвучить"}</button>
          )}
          {!isTour && s.notes && (
            <button onClick={() => setNotes((v) => !v)} className={`rounded-full px-3.5 py-1 backdrop-blur ${notes ? "bg-white text-slate-900" : "bg-white/15 hover:bg-white/25"}`}>📝 Заметки</button>
          )}
        </div>
      </div>

      {notes && s.notes && (
        <div className="absolute inset-x-4 bottom-28 mx-auto max-w-3xl rounded-2xl bg-black/80 p-4 text-sm leading-relaxed text-white backdrop-blur">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide opacity-60">Заметки докладчика</div>
          {s.notes}
        </div>
      )}

      {list && (
        <div className="scroll-thin absolute inset-y-0 right-0 w-72 overflow-y-auto bg-slate-950/90 p-3 text-white backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between">
            <div className="font-bold">{isTour ? "Маршрут" : "Слайды"}</div>
            <button onClick={() => setList(false)} className="rounded px-2 hover:bg-white/10">✕</button>
          </div>
          <div className="space-y-2">
            {slides.map((sl, k) => (
              <button key={sl.id} onClick={() => { setI(k); }} className={`block w-full rounded-lg p-1.5 text-left ${k === i ? "bg-white/20 ring-2 ring-white/60" : "hover:bg-white/10"}`}>
                <div className="overflow-hidden rounded-md"><SlideFrame slide={sl} theme={theme} kind={kind} /></div>
                <div className="mt-1 truncate px-1 text-xs">{k + 1}. {isTour && sl.location ? sl.location : sl.title}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
