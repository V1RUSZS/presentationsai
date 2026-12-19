"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Action, ChatMsg, Proposal } from "@/lib/types";
import { describeAction } from "@/lib/actions";

function inline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (p.startsWith("`") && p.endsWith("`") && p.length > 2)
      return (
        <code key={i} className="rounded bg-black/10 px-1 py-0.5 text-[0.9em]">
          {p.slice(1, -1)}
        </code>
      );
    return <span key={i}>{p}</span>;
  });
}

export function RichText({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  let ordered = false;
  const flush = () => {
    if (!list.length) return;
    const items = list.map((l, i) => <li key={i}>{inline(l)}</li>);
    blocks.push(
      ordered ? (
        <ol key={blocks.length} className="my-1 list-decimal space-y-0.5 pl-5">
          {items}
        </ol>
      ) : (
        <ul key={blocks.length} className="my-1 list-disc space-y-0.5 pl-5">
          {items}
        </ul>
      ),
    );
    list = [];
  };
  for (const line of lines) {
    const ul = /^\s*[-•*]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      const isOrdered = !!ol;
      if (list.length && isOrdered !== ordered) flush();
      ordered = isOrdered;
      list.push((ul || ol)![1]);
      continue;
    }
    flush();
    if (line.trim() === "") blocks.push(<div key={blocks.length} className="h-1.5" />);
    else blocks.push(<p key={blocks.length}>{inline(line)}</p>);
  }
  flush();
  return <div className="space-y-0.5 leading-relaxed">{blocks}</div>;
}

function ProposalPreview({ actions }: { actions: Action[] }) {
  const imgs: string[] = [];
  const colors: string[] = [];
  for (const a of actions) {
    if (a.type === "set_image" && a.image?.url) imgs.push(a.image.url);
    if (a.type === "add_slide" && a.slide?.image?.url) imgs.push(a.slide.image.url);
    if (a.type === "set_theme" && a.theme) {
      for (const k of ["bg", "surface", "accent", "text"] as const) {
        const c = a.theme[k];
        if (typeof c === "string") colors.push(c);
      }
    }
  }
  if (!imgs.length && !colors.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {imgs.slice(0, 3).map((u, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={i} src={u} alt="" referrerPolicy="no-referrer" className="h-14 w-24 rounded-md object-cover ring-1 ring-black/10" />
      ))}
      {colors.length > 0 && (
        <div className="flex overflow-hidden rounded-md ring-1 ring-black/10">
          {colors.map((c, i) => (
            <span key={i} className="h-7 w-7" style={{ background: c }} />
          ))}
        </div>
      )}
    </div>
  );
}

function ProposalCard({
  p,
  onApply,
  onDismiss,
}: {
  p: Proposal;
  onApply: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      className={`rounded-xl border p-3 text-sm ${
        p.status === "applied" ? "border-emerald-300 bg-emerald-50" : p.status === "dismissed" ? "border-slate-200 bg-slate-50 opacity-60" : "border-violet-200 bg-violet-50/60"
      }`}
    >
      <div className="font-semibold text-slate-900">💡 {p.title}</div>
      {p.description && <div className="mt-0.5 text-slate-600">{p.description}</div>}
      <ul className="mt-1.5 space-y-0.5 text-xs text-slate-500">
        {p.actions.slice(0, 6).map((a, i) => (
          <li key={i}>• {describeAction(a)}</li>
        ))}
      </ul>
      <ProposalPreview actions={p.actions} />
      {p.status === "pending" ? (
        <div className="mt-2.5 flex gap-2">
          <button onClick={onApply} className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700">
            Применить
          </button>
          <button onClick={onDismiss} className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100">
            Не нужно
          </button>
        </div>
      ) : (
        <div className="mt-2 text-xs font-medium text-slate-500">{p.status === "applied" ? "✓ Применено" : "Отклонено"}</div>
      )}
    </div>
  );
}

export function ChatPanel({
  messages,
  busy,
  onSend,
  onApply,
  onDismiss,
  onUndo,
  placeholder,
  chips = [],
  welcome,
}: {
  messages: ChatMsg[];
  busy: boolean;
  onSend: (text: string) => void;
  onApply?: (msgId: string, proposalId: string) => void;
  onDismiss?: (msgId: string, proposalId: string) => void;
  onUndo?: (msgId: string) => void;
  placeholder: string;
  chips?: string[];
  welcome?: string;
}) {
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, busy]);

  const send = (t: string) => {
    const v = t.trim();
    if (!v || busy) return;
    onSend(v);
    setText("");
    if (taRef.current) taRef.current.style.height = "auto";
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {messages.length === 0 && welcome && (
          <div className="rounded-2xl rounded-tl-sm bg-slate-100 px-3.5 py-2.5 text-sm text-slate-800">
            <RichText text={welcome} />
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`fade-up flex flex-col gap-2 ${m.role === "user" ? "items-end" : "items-start"}`}>
            {m.content && (
              <div
                className={`max-w-[94%] rounded-2xl px-3.5 py-2.5 text-sm ${
                  m.role === "user"
                    ? "rounded-tr-sm bg-gradient-to-br from-violet-600 to-indigo-600 text-white"
                    : m.error
                      ? "rounded-tl-sm bg-rose-50 text-rose-800 ring-1 ring-rose-200"
                      : "rounded-tl-sm bg-slate-100 text-slate-800"
                }`}
              >
                {m.role === "user" ? <span className="whitespace-pre-wrap">{m.content}</span> : <RichText text={m.content} />}
              </div>
            )}
            {m.applied && m.applied.length > 0 && (
              <div className="w-full max-w-[94%] rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-900">
                <div className="mb-1 font-semibold">Внесено в проект:</div>
                <ul className="space-y-0.5">
                  {m.applied.map((a, i) => (
                    <li key={i}>✓ {a}</li>
                  ))}
                </ul>
                {m.canUndo && onUndo && (
                  <button onClick={() => onUndo(m.id)} className="mt-2 rounded-md bg-white px-2.5 py-1 font-medium text-emerald-800 ring-1 ring-emerald-300 hover:bg-emerald-100">
                    ↶ Отменить эти изменения
                  </button>
                )}
              </div>
            )}
            {m.proposals && m.proposals.length > 0 && (
              <div className="w-full max-w-[94%] space-y-2">
                <div className="text-xs font-medium text-slate-500">Предложения — ничего не изменится, пока вы не нажмёте «Применить»</div>
                {m.proposals.map((p) => (
                  <ProposalCard key={p.id} p={p} onApply={() => onApply?.(m.id, p.id)} onDismiss={() => onDismiss?.(m.id, p.id)} />
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && (
          <div className="flex items-center gap-1.5 text-slate-400">
            <span className="rounded-2xl rounded-tl-sm bg-slate-100 px-3.5 py-3">
              <span className="dot" /> <span className="dot" /> <span className="dot" />
            </span>
          </div>
        )}
        <div ref={endRef} />
      </div>
      <div className="border-t border-slate-200 bg-white p-2.5">
        {chips.length > 0 && messages.length < 4 && (
          <div className="scroll-thin mb-2 flex gap-1.5 overflow-x-auto pb-1">
            {chips.map((c) => (
              <button
                key={c}
                disabled={busy}
                onClick={() => send(c)}
                className="shrink-0 rounded-full bg-violet-50 px-3 py-1 text-xs font-medium text-violet-700 ring-1 ring-violet-200 hover:bg-violet-100 disabled:opacity-50"
              >
                {c}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <textarea
            ref={taRef}
            value={text}
            rows={1}
            onChange={(e) => {
              setText(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = Math.min(e.target.scrollHeight, 140) + "px";
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(text);
              }
            }}
            placeholder={placeholder}
            className="max-h-36 min-h-[42px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-violet-400 focus:bg-white focus:ring-2 focus:ring-violet-100"
          />
          <button
            onClick={() => send(text)}
            disabled={busy || !text.trim()}
            className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-sm transition hover:brightness-110 disabled:opacity-40"
            aria-label="Отправить"
          >
            ➤
          </button>
        </div>
      </div>
    </div>
  );
}
