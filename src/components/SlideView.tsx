"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Kind, Slide, Theme } from "@/lib/types";
import { FONT_STACKS, hexToRgba } from "@/lib/theme";

const W = 1280;
const H = 720;

function Img({ src, kb, style }: { src: string; kb?: boolean; style?: CSSProperties }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (failed) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return (
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`absolute inset-0 h-full w-full object-cover ${kb ? "kb" : ""}`}
      style={style}
    />
  );
}

const RADIUS: Record<Theme["style"], number> = {
  minimal: 10,
  bold: 0,
  elegant: 4,
  tech: 8,
  playful: 36,
  cinematic: 2,
};

function headingStyle(theme: Theme, size: number): CSSProperties {
  const base: CSSProperties = {
    fontFamily: FONT_STACKS[theme.headingFont],
    fontSize: size,
    lineHeight: 1.08,
    color: theme.text,
    fontWeight: 700,
    margin: 0,
    overflowWrap: "anywhere",
  };
  switch (theme.style) {
    case "bold":
      return { ...base, textTransform: "uppercase", fontWeight: 900, letterSpacing: "-0.01em", fontSize: size * 0.92 };
    case "elegant":
      return { ...base, fontWeight: 600, letterSpacing: "0.005em" };
    case "tech":
      return { ...base, letterSpacing: "0.01em", fontWeight: 700 };
    case "playful":
      return { ...base, fontWeight: 800 };
    case "cinematic":
      return { ...base, textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 600, fontSize: size * 0.82 };
    default:
      return base;
  }
}

function AccentBar({ theme, w = 96 }: { theme: Theme; w?: number }) {
  const common: CSSProperties = { background: theme.accent, marginBottom: 22 };
  switch (theme.style) {
    case "bold":
      return <div style={{ ...common, width: w, height: 14 }} />;
    case "elegant":
      return <div style={{ ...common, width: w, height: 2 }} />;
    case "playful":
      return <div style={{ ...common, width: w * 0.6, height: 14, borderRadius: 14 }} />;
    case "tech":
      return (
        <div style={{ color: theme.accent, fontFamily: FONT_STACKS.mono, fontSize: 26, marginBottom: 14, fontWeight: 700 }}>
          {"//"}
        </div>
      );
    case "cinematic":
      return <div style={{ ...common, width: w * 1.6, height: 2, opacity: 0.9 }} />;
    default:
      return <div style={{ ...common, width: w * 0.6, height: 6, borderRadius: 6 }} />;
  }
}

const bodySize = (len: number) => (len > 650 ? 21 : len > 450 ? 24 : len > 280 ? 27 : 31);
const titleSize = (len: number, base: number) => (len > 70 ? base * 0.62 : len > 45 ? base * 0.78 : len > 28 ? base * 0.9 : base);

function Bullets({ items, theme, size, onImage }: { items: string[]; theme: Theme; size: number; onImage?: boolean }) {
  if (!items.length) return null;
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: size * 0.45 }}>
      {items.map((b, i) => (
        <li key={i} style={{ display: "flex", gap: 14, alignItems: "flex-start", fontSize: size, lineHeight: 1.3, color: onImage ? theme.text : theme.text }}>
          <span
            style={{
              flex: "none",
              marginTop: size * 0.38,
              width: size * 0.38,
              height: size * 0.38,
              background: theme.accent,
              borderRadius: theme.style === "playful" ? 99 : theme.style === "bold" ? 0 : 3,
              transform: theme.style === "elegant" ? "rotate(45deg)" : undefined,
            }}
          />
          <span style={{ overflowWrap: "anywhere" }}>{b}</span>
        </li>
      ))}
    </ul>
  );
}

function Placeholder({ text, theme, size }: { text: string; theme: Theme; size: number }) {
  return <div style={{ fontSize: size, color: theme.muted, opacity: 0.7, fontStyle: "italic", lineHeight: 1.35 }}>{text}</div>;
}

export function SlideCanvas({
  slide,
  theme,
  kind,
  kenburns,
  placeholders,
  index,
}: {
  slide: Slide;
  theme: Theme;
  kind: Kind;
  kenburns?: boolean;
  placeholders?: boolean;
  index?: number;
}) {
  const bodyFont = FONT_STACKS[theme.bodyFont];
  const r = RADIUS[theme.style];
  const img = slide.image?.url;
  const textLen = (slide.body?.length || 0) + slide.bullets.join("").length;
  const bs = bodySize(textLen);
  const ts = titleSize(slide.title.length, 56);
  const hasTitle = slide.title.trim().length > 0;

  const titleEl = (size: number) =>
    hasTitle ? (
      <h2 style={headingStyle(theme, size)}>{slide.title}</h2>
    ) : placeholders ? (
      <h2 style={{ ...headingStyle(theme, size), opacity: 0.35 }}>Заголовок слайда</h2>
    ) : null;

  const bodyEl = (size: number) =>
    slide.body ? (
      <p style={{ margin: 0, fontSize: size, lineHeight: 1.45, color: theme.text, opacity: 0.92, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{slide.body}</p>
    ) : placeholders && slide.bullets.length === 0 ? (
      <Placeholder text={slide.hint ? `Напишите здесь: ${slide.hint}` : "Здесь будет текст слайда…"} theme={theme} size={size * 0.9} />
    ) : null;

  const subtitleEl = (size: number) =>
    slide.subtitle ? (
      <div style={{ fontSize: size, color: theme.muted, lineHeight: 1.3, fontFamily: theme.style === "tech" ? FONT_STACKS.mono : undefined, overflowWrap: "anywhere" }}>{slide.subtitle}</div>
    ) : null;

  const locEl = slide.location ? (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        alignSelf: "flex-start",
        background: theme.accent,
        color: contrastText(theme.accent),
        padding: "7px 16px",
        borderRadius: theme.style === "bold" ? 0 : 99,
        fontSize: 20,
        fontWeight: 700,
        letterSpacing: "0.02em",
      }}
    >
      <span>📍</span>
      {slide.location}
    </div>
  ) : null;

  let content: ReactNode;

  if (slide.layout === "cover") {
    content = (
      <>
        {img ? (
          <>
            <Img src={img} kb={kenburns} />
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: `linear-gradient(95deg, ${hexToRgba(theme.bg, 0.55 + theme.overlay * 0.4)} 0%, ${hexToRgba(theme.bg, 0.25 + theme.overlay * 0.5)} 55%, ${hexToRgba(theme.bg, theme.overlay * 0.5)} 100%)`,
              }}
            />
          </>
        ) : (
          <div style={{ position: "absolute", inset: 0, background: `radial-gradient(circle at 80% 20%, ${hexToRgba(theme.accent, 0.35)}, transparent 55%), linear-gradient(135deg, ${theme.bg}, ${theme.surface})` }} />
        )}
        <div style={{ position: "absolute", left: 96, right: 160, bottom: 110, display: "flex", flexDirection: "column", gap: 18 }}>
          {kind === "tour" && (
            <div style={{ color: theme.accent, fontWeight: 700, letterSpacing: "0.22em", textTransform: "uppercase", fontSize: 20 }}>Виртуальный тур</div>
          )}
          <AccentBar theme={theme} />
          {hasTitle ? <h1 style={headingStyle(theme, titleSize(slide.title.length, 88))}>{slide.title}</h1> : placeholders ? <h1 style={{ ...headingStyle(theme, 80), opacity: 0.35 }}>Название</h1> : null}
          {subtitleEl(34)}
          {slide.body && <p style={{ margin: 0, fontSize: 24, lineHeight: 1.4, maxWidth: 760, color: theme.text, opacity: 0.85 }}>{slide.body}</p>}
        </div>
      </>
    );
  } else if (slide.layout === "full") {
    content = (
      <>
        {img ? (
          <>
            <Img src={img} kb={kenburns} />
            <div style={{ position: "absolute", inset: 0, background: `linear-gradient(180deg, ${hexToRgba(theme.bg, theme.overlay * 0.35)} 0%, ${hexToRgba(theme.bg, theme.overlay * 0.9)} 100%)` }} />
          </>
        ) : (
          <div style={{ position: "absolute", inset: 0, background: `radial-gradient(circle at 20% 80%, ${hexToRgba(theme.accent, 0.3)}, transparent 55%), linear-gradient(135deg, ${theme.bg}, ${theme.surface})` }} />
        )}
        <div
          style={{
            position: "absolute",
            left: 56,
            bottom: 56,
            width: 700,
            maxHeight: 610,
            overflow: "hidden",
            padding: "36px 42px",
            background: hexToRgba(theme.surface, 0.9),
            backdropFilter: "blur(14px)",
            borderRadius: r,
            borderLeft: theme.style === "cinematic" || theme.style === "elegant" ? undefined : `8px solid ${theme.accent}`,
            borderTop: theme.style === "cinematic" || theme.style === "elegant" ? `3px solid ${theme.accent}` : undefined,
            display: "flex",
            flexDirection: "column",
            gap: 16,
            boxShadow: "0 20px 60px rgba(0,0,0,.35)",
          }}
        >
          {locEl}
          {titleEl(ts * 0.85)}
          {subtitleEl(24)}
          {bodyEl(bs * 0.9)}
          <Bullets items={slide.bullets} theme={theme} size={bs * 0.85} />
        </div>
      </>
    );
  } else if (slide.layout === "split-left" || slide.layout === "split-right") {
    const imgLeft = slide.layout === "split-left";
    content = (
      <>
        <div style={{ position: "absolute", inset: 0, background: `linear-gradient(135deg, ${theme.bg}, ${theme.surface})` }} />
        <div
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            [imgLeft ? "left" : "right"]: 0,
            width: 560,
            background: hexToRgba(theme.accent, 0.18),
            overflow: "hidden",
            display: "grid",
            placeItems: "center",
          }}
        >
          {img ? (
            <Img src={img} kb={kenburns} />
          ) : (
            <div style={{ color: theme.muted, fontSize: 22, opacity: 0.8, textAlign: "center", padding: 40 }}>{placeholders ? "🖼 Здесь будет картинка" : ""}</div>
          )}
        </div>
        <div
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            [imgLeft ? "right" : "left"]: 0,
            width: W - 560,
            padding: "64px 72px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: 18,
            overflow: "hidden",
          }}
        >
          {locEl}
          <AccentBar theme={theme} w={72} />
          {titleEl(ts)}
          {subtitleEl(26)}
          {bodyEl(bs)}
          <Bullets items={slide.bullets} theme={theme} size={bs * 0.92} />
        </div>
      </>
    );
  } else if (slide.layout === "quote") {
    content = (
      <>
        {img ? (
          <>
            <Img src={img} kb={kenburns} />
            <div style={{ position: "absolute", inset: 0, background: hexToRgba(theme.bg, 0.55 + theme.overlay * 0.4) }} />
          </>
        ) : (
          <div style={{ position: "absolute", inset: 0, background: `linear-gradient(135deg, ${theme.bg}, ${theme.surface})` }} />
        )}
        <div style={{ position: "absolute", inset: 0, padding: "70px 150px", display: "flex", flexDirection: "column", justifyContent: "center", gap: 28 }}>
          <div style={{ fontSize: 170, lineHeight: 0.6, color: theme.accent, fontFamily: FONT_STACKS.serif, height: 80 }}>“</div>
          {slide.body ? (
            <p style={{ margin: 0, fontSize: slide.body.length > 220 ? 34 : slide.body.length > 120 ? 42 : 52, lineHeight: 1.3, fontFamily: FONT_STACKS[theme.headingFont], fontStyle: theme.headingFont === "serif" ? "italic" : "normal", color: theme.text, overflowWrap: "anywhere" }}>{slide.body}</p>
          ) : placeholders ? (
            <Placeholder text="Текст цитаты…" theme={theme} size={40} />
          ) : null}
          {hasTitle && <div style={{ fontSize: 26, color: theme.accent, fontWeight: 700 }}>— {slide.title}</div>}
          {subtitleEl(22)}
        </div>
      </>
    );
  } else {
    // text
    const hasBoth = !!slide.body && slide.bullets.length > 0;
    content = (
      <>
        <div style={{ position: "absolute", inset: 0, background: `linear-gradient(135deg, ${theme.bg}, ${theme.surface})` }} />
        <div style={{ position: "absolute", right: -120, top: -120, width: 420, height: 420, borderRadius: 999, background: hexToRgba(theme.accent, 0.12) }} />
        <div style={{ position: "absolute", inset: 0, padding: "70px 96px", display: "flex", flexDirection: "column", gap: 20, overflow: "hidden" }}>
          {locEl}
          <AccentBar theme={theme} />
          {titleEl(ts)}
          {subtitleEl(28)}
          <div style={{ display: "grid", gridTemplateColumns: hasBoth ? "1fr 1fr" : "1fr", gap: 56, marginTop: 8 }}>
            {bodyEl(bs)}
            <Bullets items={slide.bullets} theme={theme} size={bs} />
          </div>
        </div>
      </>
    );
  }

  return (
    <div style={{ width: W, height: H, position: "relative", overflow: "hidden", background: theme.bg, color: theme.text, fontFamily: bodyFont }}>
      {content}
      {typeof index === "number" && slide.layout !== "cover" && (
        <div style={{ position: "absolute", right: 36, bottom: 24, fontSize: 18, color: theme.text, opacity: 0.55, fontFamily: FONT_STACKS.mono }}>{String(index + 1).padStart(2, "0")}</div>
      )}
    </div>
  );
}

function contrastText(hex: string): string {
  const h = hex.replace("#", "");
  const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#111827" : "#ffffff";
}

/** Масштабирует слайд 1280×720 под ширину контейнера. */
export function SlideFrame({
  slide,
  theme,
  kind,
  kenburns,
  placeholders,
  index,
  className = "",
}: {
  slide: Slide;
  theme: Theme;
  kind: Kind;
  kenburns?: boolean;
  placeholders?: boolean;
  index?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setScale(el.clientWidth / W);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className={`relative w-full overflow-hidden ${className}`} style={{ aspectRatio: "16 / 9" }}>
      <div style={{ width: W, height: H, transform: `scale(${scale})`, transformOrigin: "top left", visibility: scale ? "visible" : "hidden" }}>
        <SlideCanvas slide={slide} theme={theme} kind={kind} kenburns={kenburns} placeholders={placeholders} index={index} />
      </div>
    </div>
  );
}
