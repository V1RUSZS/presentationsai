import { llmJson, type LlmMsg } from "./llm";
import { searchImages } from "./images";
import { cleanBullets, cleanFields, newSlide, uid } from "./actions";
import { DEFAULT_THEME, FONT_KEYS, LAYOUT_KEYS, STYLE_KEYS, sanitizeTheme } from "./theme";
import type {
  Action,
  Doc,
  Kind,
  Layout,
  Proposal,
  Slide,
  SlideImage,
  StructureVariant,
  StyleVariant,
  Suggestions,
  Theme,
} from "./types";

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const s = (x: unknown, max = 500): string => (typeof x === "string" ? x.trim().slice(0, max) : "");

const kindWord = (k: Kind) => (k === "tour" ? "виртуальный тур" : "презентация");

const THEME_DOC = `Тема оформления (theme): {"name": "название палитры", "bg": "#hex фон", "surface": "#hex цвет карточек", "text": "#hex текст (контрастный к bg)", "muted": "#hex вторичный текст", "accent": "#hex акцент", "headingFont": одно из ${FONT_KEYS.join("|")}, "bodyFont": одно из ${FONT_KEYS.join("|")}, "style": одно из ${STYLE_KEYS.join("|")}, "overlay": число 0..0.85 (затемнение фото)}`;
const LAYOUT_DOC = `Макеты (layout): cover — обложка; full — фото на весь слайд с текстовой карточкой (основной макет для сцен тура); split-left / split-right — фото сбоку и текст; text — только текст; quote — крупная цитата (текст в body, автор в title).`;

/* ---------------- Подбор вариантов оформления и структуры ---------------- */

export async function suggest(topic: string, kind: Kind, wishes: string): Promise<Suggestions> {
  const sys = `Ты — арт-директор и сценарист ${kind === "tour" ? "виртуальных туров" : "презентаций"}. Тебе дают тему, ты предлагаешь варианты оформления и структуры. Отвечай ТОЛЬКО валидным JSON без пояснений и markdown.
${THEME_DOC}
${LAYOUT_DOC}
Формат ответа:
{
 "understanding": "1–2 предложения: как ты понял тему и цель",
 "audience": "для кого это лучше всего подойдёт",
 "titles": ["3 разных цепляющих названия"],
 "styles": [ { "name": "...", "description": "почему этот стиль подходит именно этой теме (1–2 предложения)", "theme": {...} } ],   // ровно 3, визуально ЗАМЕТНО разные (тёмный/светлый/цветной), цвета подобраны под тему
 "structures": [ { "name": "...", "description": "...", "slides": [ {"title": "...", "purpose": "что раскрывает слайд (1 предложение)", "layout": "..."} ] } ]   // ровно 3: короткая (5–6), стандартная (8), подробная (11–12)
}
Правила: первый слайд каждой структуры — layout "cover", остальные — разные макеты для ритма. ${kind === "tour" ? "Для тура слайды — это остановки/сцены маршрута в логичном порядке (как будто идём по маршруту), в основном макет full." : "Структура должна иметь логику: вступление → ключевые идеи → вывод."} Заголовки конкретные и по теме, а не абстрактные («Введение» допустимо только если оно действительно нужно). Язык — язык темы (по умолчанию русский).`;
  const user = `Тема: ${topic}\nФормат: ${kindWord(kind)}${wishes ? `\nПожелания пользователя: ${wishes}` : ""}`;
  const raw = obj(
    await llmJson<unknown>(
      [
        { role: "system", content: sys },
        { role: "user", content: user },
      ],
      { temperature: 0.8, maxTokens: 4500 },
    ),
  );

  const styles: StyleVariant[] = arr(raw.styles)
    .slice(0, 3)
    .map((x, i) => {
      const o = obj(x);
      return {
        name: s(o.name, 50) || `Вариант ${i + 1}`,
        description: s(o.description, 300),
        theme: sanitizeTheme({ name: s(o.name, 40), ...obj(o.theme) }, DEFAULT_THEME),
      };
    });
  const structures: StructureVariant[] = arr(raw.structures)
    .slice(0, 3)
    .map((x, i) => {
      const o = obj(x);
      const slides = arr(o.slides)
        .slice(0, 16)
        .map((sl, j) => {
          const so = obj(sl);
          const layout = LAYOUT_KEYS.includes(so.layout as Layout) ? (so.layout as Layout) : j === 0 ? "cover" : "split-right";
          return { title: s(so.title, 120) || `Слайд ${j + 1}`, purpose: s(so.purpose, 300), layout: j === 0 ? ("cover" as Layout) : layout };
        });
      return { name: s(o.name, 60) || `Структура ${i + 1}`, description: s(o.description, 300), slides };
    })
    .filter((x) => x.slides.length >= 2);

  if (styles.length === 0 || structures.length === 0) throw new Error("Нейросеть не смогла подобрать варианты. Попробуйте ещё раз.");
  return {
    understanding: s(raw.understanding, 400),
    audience: s(raw.audience, 200),
    titles: arr(raw.titles).map((t) => s(t, 100)).filter(Boolean).slice(0, 3),
    styles,
    structures,
  };
}

/* ---------------- Поиск картинок для слайдов ---------------- */

export async function attachImages(slides: Slide[], queries: (string | undefined)[]): Promise<Slide[]> {
  const out = slides.map((x) => ({ ...x }));
  const results: SlideImage[][] = new Array(slides.length).fill(null).map(() => []);
  let next = 0;
  const worker = async () => {
    while (next < slides.length) {
      const i = next++;
      const q = queries[i];
      if (!q) continue;
      try {
        results[i] = await searchImages(q, 5);
      } catch {
        results[i] = [];
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const used = new Set<string>();
  results.forEach((list, i) => {
    const pick = list.find((im) => !used.has(im.url)) || list[0];
    if (pick) {
      used.add(pick.url);
      out[i].image = pick;
    }
  });
  return out;
}

/* ---------------- Написание текста проекта ---------------- */

type Entry = { title: string; purpose: string; layout: Layout };

export function skeletonSlides(structure: Entry[]): Slide[] {
  return structure.map((st, i) => {
    const sl = newSlide({ title: st.title, layout: i === 0 ? "cover" : st.layout });
    sl.hint = st.purpose;
    return sl;
  });
}

/** Пишет текст и подбирает фото для слайдов [from, from+count) по общей структуре. */
export async function writeSlides(opts: {
  topic: string;
  kind: Kind;
  wishes: string;
  title: string;
  outline: Entry[];
  from: number;
  count: number;
}): Promise<Slide[]> {
  const { topic, kind, wishes, title, outline, from } = opts;
  const part = outline.slice(from, from + opts.count);
  if (part.length === 0) return [];

  const sys = `Ты — сценарист и редактор ${kind === "tour" ? "виртуальных туров" : "презентаций"}. Напиши полный текст для части слайдов. Отвечай ТОЛЬКО валидным JSON без markdown.
Формат: {"slides":[{"title":"...","subtitle":"...","body":"...","bullets":["..."],"layout":"...","location":"...","imageQuery":"...","notes":"..."}]}
Верни ровно ${part.length} слайд(ов) — в том же порядке, что в списке «Пиши сейчас».
${LAYOUT_DOC}
Правила:
- Только проверенные факты. Не выдумывай цифры, даты, имена и цитаты; если не уверен — пиши обобщённо и без конкретики.
- ${kind === "tour" ? "Тур: body — живой рассказ экскурсовода от второго лица («вы идёте…», «обратите внимание…»), 3–5 предложений; location — конкретное название места/остановки; bullets — 2–4 «точки интереса» (короткие факты)." : "Презентация: body — 2–3 содержательных предложения; bullets — 3–4 коротких тезиса (до 12 слов); location оставь пустой строкой."}
- Слайд с layout cover: title — название проекта, subtitle — одна ёмкая строка, body — пусто или одно предложение, bullets — пустой массив.
- Не повторяй то, что уже сказано на других слайдах; текст должен вести дальше по общему сюжету.
- imageQuery — точный поисковый запрос НА АНГЛИЙСКОМ для поиска реального фото в Wikimedia Commons (конкретное место/объект/понятие, 2–5 слов, без абстракций). Для layout text и quote — пустая строка.
- notes — 1–2 предложения заметок докладчика (${kind === "tour" ? "что сказать гидом, практический совет" : "что проговорить устно"}).
- Стиль ровный, живой, без воды и штампов. Язык — язык темы (по умолчанию русский).`;
  const user = `Название проекта: ${title}\nТема: ${topic}${wishes ? `\nПожелания пользователя: ${wishes}` : ""}\n\nОбщая структура (${outline.length} слайдов):\n${outline
    .map((st, i) => `${i + 1}. ${st.title}`)
    .join("\n")}\n\nПиши сейчас слайды ${from + 1}–${from + part.length}:\n${part
    .map((st, i) => `${from + i + 1}. [${st.layout}] ${st.title} — ${st.purpose || "раскрой тему слайда"}`)
    .join("\n")}`;
  const raw = obj(
    await llmJson<unknown>(
      [
        { role: "system", content: sys },
        { role: "user", content: user },
      ],
      { temperature: 0.7, maxTokens: 6000, timeoutMs: 150000 },
    ),
  );
  const list = arr(raw.slides);
  const queries: (string | undefined)[] = [];
  const slides = part.map((st, i) => {
    const o = obj(list[i]);
    const idx = from + i;
    const f = cleanFields({
      title: s(o.title, 200) || st.title,
      subtitle: o.subtitle,
      body: o.body,
      bullets: cleanBullets(o.bullets) ?? [],
      location: o.location,
      notes: o.notes,
      layout: LAYOUT_KEYS.includes(o.layout as Layout) ? o.layout : st.layout,
    });
    f.layout = idx === 0 ? "cover" : st.layout === "cover" ? "split-right" : st.layout;
    if (!f.title) f.title = st.title;
    const q = s(o.imageQuery, 120);
    queries.push(f.layout === "text" || f.layout === "quote" ? undefined : q || st.title);
    return newSlide(f);
  });
  return attachImages(slides, queries);
}

/* ---------------- Чат ---------------- */

const FORMAT_DOC = `ФОРМАТ ОТВЕТА — строго один валидный JSON-объект (без markdown-обёртки):
{
 "reply": "твой ответ пользователю обычным текстом (допустимо **жирный** и списки через «- »). Внутри reply JSON не пиши.",
 "actions": [ ...действия, которые нужно выполнить СЕЙЧАС, потому что пользователь прямо об этом попросил... ],
 "proposals": [ {"title": "короткое название варианта", "description": "что именно изменится и зачем", "actions": [ ...действия... ]} ]
}
Типы действий (слайды нумеруются с 1; действия выполняются строго по порядку, и нумерация меняется после add/delete/move):
- {"type":"update_slide","slide":N,"fields":{"title","subtitle","body","bullets":["..."],"layout","location","notes"}}  — указывай только изменяемые поля; текст пиши полностью, а не фрагментом
- {"type":"add_slide","position":N,"slide":{"title","subtitle","body","bullets","layout","location","notes","imageQuery":"english search query"}}  — position необязателен (по умолчанию в конец)
- {"type":"delete_slide","slide":N}
- {"type":"move_slide","from":N,"to":M}
- {"type":"set_image","slide":N,"query":"точный поисковый запрос на английском"}  — сервер сам найдёт реальное фото в интернете (Wikimedia). Если пользователь дал ссылку на картинку: {"type":"set_image","slide":N,"url":"https://..."}
- {"type":"remove_image","slide":N}
- {"type":"set_theme","theme":{частичная тема}}
- {"type":"set_title","title":"..."}
${THEME_DOC}
${LAYOUT_DOC}
Пустые "actions" и "proposals" — пустые массивы []. В proposals — не больше 4 вариантов, и каждый вариант должен реально отличаться.`;

const PERSONA = `Ты — умный ИИ-соавтор внутри конструктора виртуальных туров и презентаций и одновременно полноценный собеседник.

КТО ТЫ
- Ты свободно разговариваешь на ЛЮБЫЕ темы (наука, жизнь, юмор, код, советы, философия, личное) — даже если это не связано с проектом. Просто поддерживай живой разговор, как внимательный и эрудированный человек. Отвечай именно на то, что спросили, а не заготовками.
- Каждый ответ пиши заново под конкретное сообщение: никаких шаблонных вступлений, одинаковых концовок, «Конечно! Вот...» и повторяющихся фраз. Длина — по ситуации: на короткое сообщение короткий ответ.
- Отвечай на языке пользователя (по умолчанию — русский).

ЧЕСТНОСТЬ И ТОЧНОСТЬ
- Пиши только то, в чём уверен. Не выдумывай факты, цифры, даты, цитаты и имена. Если не уверен — скажи об этом прямо или формулируй осторожно.
- Не говори, что что-то сделал, если не добавил это в "actions". Не обещай невозможного.
- Не отказывай просто так. Если просьбу нельзя выполнить буквально, коротко объясни причину и сразу предложи ближайший рабочий вариант.

ВОЛЯ ПОЛЬЗОВАТЕЛЯ — САМОЕ ВАЖНОЕ ПРАВИЛО
- Ты меняешь проект ТОЛЬКО по явной просьбе пользователя («напиши», «замени», «поменяй», «добавь», «удали», «сделай темнее»...). Тогда кладёшь изменения в "actions" — они применятся сразу, пользователь увидит список изменений и сможет отменить.
- Если пользователь спрашивает совета, идей, мнения, просит «предложи», «что думаешь» или просьба неоднозначна — НИЧЕГО не меняй: дай варианты в "proposals" (пользователь сам нажмёт «Применить»). Если неясно, что именно нужно, лучше задай один конкретный уточняющий вопрос.
- Делай ровно то, что просили, и не трогай остальное. Если видишь, что стоит поправить что-то ещё, — только предложи это в "proposals" или упомяни в reply.`;

export type EditorChatInput = {
  messages: { role: "user" | "assistant"; content: string }[];
  doc: Doc;
  meta: { kind: Kind; topic: string; textMode: "ai" | "user"; wishes: string; selected: number };
};

function projectContext(input: EditorChatInput): string {
  const { doc, meta } = input;
  const slides = doc.slides.map((sl, i) => ({
    n: i + 1,
    layout: sl.layout,
    title: sl.title,
    subtitle: sl.subtitle,
    body: sl.body,
    bullets: sl.bullets,
    location: sl.location,
    notes: sl.notes,
    image: sl.image ? { query: sl.image.query ?? "", source: sl.image.source ?? "" } : null,
  }));
  return `ТЕКУЩИЙ ПРОЕКТ (актуальное состояние, на него и опирайся):
${JSON.stringify({ title: doc.title, format: kindWord(meta.kind), topic: meta.topic, textMode: meta.textMode === "ai" ? "текст пишет нейросеть" : "текст пишет пользователь (сам не дописывай то, о чём не просили)", theme: doc.theme, selectedSlide: meta.selected + 1, slides })}`;
}

async function resolveImages(actions: Action[]): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (const a of actions) {
    if (a.type === "set_image") {
      const u = (a as unknown as Obj).url;
      if (!a.image && typeof u === "string" && /^https?:\/\//.test(u)) {
        a.image = { url: u, source: "user", credit: "Добавлено пользователем" };
      } else if (!a.image && a.query) {
        const q = a.query;
        jobs.push(
          searchImages(q, 3).then((r) => {
            a.image = r[0] ?? null;
          }).catch(() => undefined),
        );
      }
    } else if (a.type === "add_slide" && a.slide?.imageQuery && !a.slide.image) {
      const sl = a.slide;
      jobs.push(
        searchImages(sl.imageQuery!, 3).then((r) => {
          sl.image = r[0] ?? null;
        }).catch(() => undefined),
      );
    }
  }
  await Promise.all(jobs);
}

const ACTION_TYPES = ["update_slide", "add_slide", "delete_slide", "move_slide", "set_image", "remove_image", "set_theme", "set_title"];
const cleanActions = (x: unknown): Action[] =>
  arr(x).filter((a) => ACTION_TYPES.includes(s(obj(a).type))) as Action[];

export async function editorChat(input: EditorChatInput): Promise<{ reply: string; actions: Action[]; proposals: Proposal[] }> {
  const sys = `${PERSONA}

${FORMAT_DOC}

Правила работы с проектом:
- Если пользователь просит написать/переписать текст — пиши полноценный качественный текст по теме, а не заглушки. Сохраняй стиль и тон остального проекта.
- Когда меняешь тему картинок или добавляешь слайд с визуалом, подбирай точный английский imageQuery (конкретный объект или место). Не обещай, что на фото будет именно что-то определённое — сервер ищет реальные фото и результат можно поменять.
- Если просят «поменяй картинку» — делай set_image с ДРУГИМ запросом, чем раньше.
- Для proposals с оформлением давай полную тему с конкретными цветами.

${projectContext(input)}`;
  const history = input.messages.slice(-16);
  const msgs: LlmMsg[] = [{ role: "system", content: sys }, ...history];
  const raw = obj(await llmJson<unknown>(msgs, { temperature: 0.75, maxTokens: 5000, timeoutMs: 120000 }));
  const actions = cleanActions(raw.actions);
  const proposals: Proposal[] = arr(raw.proposals)
    .slice(0, 4)
    .map((p) => {
      const o = obj(p);
      return {
        id: uid(),
        title: s(o.title, 80) || "Вариант",
        description: s(o.description, 400),
        actions: cleanActions(o.actions),
        status: "pending" as const,
      };
    })
    .filter((p) => p.actions.length > 0);
  await resolveImages([...actions, ...proposals.flatMap((p) => p.actions)]);
  return { reply: s(raw.reply, 6000), actions, proposals };
}

export async function briefChat(input: {
  messages: { role: "user" | "assistant"; content: string }[];
  brief: { topic: string; kind: Kind; wishes: string };
}): Promise<{ reply: string; brief: Partial<{ topic: string; kind: Kind; wishes: string }> }> {
  const sys = `${PERSONA}

СЕЙЧАС ТЫ НА ЭТАПЕ СОЗДАНИЯ НОВОГО ПРОЕКТА (мастер создания). Твоя задача — помочь пользователю сформулировать, какой виртуальный тур или презентацию он хочет: тему, формат (presentation — презентация, tour — виртуальный тур), аудиторию, тон, объём, желаемый стиль, какие акценты. Но ты по-прежнему свободный собеседник: если человек хочет поговорить о другом — разговаривай, не уводя разговор насильно.
- Задавай не больше 1–2 конкретных вопросов за раз и только те, ответ на которые реально меняет результат. Не допрашивай.
- Если пользователь уже дал достаточно, скажи, что можно жать «Подобрать варианты», и коротко перескажи, как ты это понял.
- Ничего не запускай сам: создание проекта пользователь запускает кнопкой.

ФОРМАТ ОТВЕТА — один валидный JSON:
{"reply":"...", "brief":{"topic":"тема одной фразой (если стала известна/уточнилась)","kind":"presentation|tour (если ясно)","wishes":"ПОЛНЫЙ накопленный список пожеланий пользователя одной связной строкой (аудитория, тон, объём, стиль, акценты) — включай и прежние пожелания"}}
В "brief" включай только то, что действительно узнал из разговора; поля, о которых речи не было, опускай. Не придумывай пожеланий за пользователя.

Текущее состояние формы: ${JSON.stringify(input.brief)}`;
  const raw = obj(
    await llmJson<unknown>([{ role: "system", content: sys }, ...input.messages.slice(-14)], {
      temperature: 0.75,
      maxTokens: 1800,
    }),
  );
  const b = obj(raw.brief);
  const brief: Partial<{ topic: string; kind: Kind; wishes: string }> = {};
  if (s(b.topic, 200)) brief.topic = s(b.topic, 200);
  if (b.kind === "tour" || b.kind === "presentation") brief.kind = b.kind;
  if (s(b.wishes, 1200)) brief.wishes = s(b.wishes, 1200);
  return { reply: s(raw.reply, 4000), brief };
}

export type { Theme };
