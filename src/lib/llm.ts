// Клиент языковой модели с цепочкой провайдеров.
// 1) Свой провайдер через переменные окружения: LLM_BASE_URL, LLM_API_KEY, LLM_MODEL (любой OpenAI-совместимый API)
// 2) Бесплатные провайдеры без ключа (Pollinations, Kilo Gateway) — автоматический запасной вариант.

export type LlmMsg = { role: "system" | "user" | "assistant"; content: string };

type Provider = {
  name: string;
  url: string;
  model: string;
  key?: string;
  extra?: Record<string, unknown>;
  noMaxTokens?: boolean;
};

const cooldown = new Map<string, number>();

function providers(): Provider[] {
  const list: Provider[] = [];
  if (process.env.LLM_BASE_URL && process.env.LLM_MODEL) {
    list.push({
      name: "custom",
      url: process.env.LLM_BASE_URL.replace(/\/$/, "") + "/chat/completions",
      model: process.env.LLM_MODEL,
      key: process.env.LLM_API_KEY,
    });
  }
  list.push({
    name: "pollinations",
    url: "https://text.pollinations.ai/openai",
    model: "openai",
    key: process.env.POLLINATIONS_API_KEY,
    noMaxTokens: true,
  });
  list.push({
    name: "kilo",
    url: "https://api.kilo.ai/api/gateway/chat/completions",
    model: "kilo-auto/free",
    key: process.env.KILO_API_KEY || "anonymous",
    noMaxTokens: true,
    extra: { reasoning: { max_tokens: 600 } },
  });
  list.push({
    name: "kilo-nemotron",
    url: "https://api.kilo.ai/api/gateway/chat/completions",
    model: "nvidia/nemotron-3.5-super-vl:free",
    key: process.env.KILO_API_KEY || "anonymous",
    noMaxTokens: true,
    extra: { reasoning: { max_tokens: 600 } },
  });
  return list;
}

async function callProvider(
  p: Provider,
  messages: LlmMsg[],
  opts: { temperature: number; maxTokens: number; timeoutMs: number },
): Promise<string> {
  const res = await fetch(p.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(p.key ? { Authorization: `Bearer ${p.key}` } : {}),
    },
    body: JSON.stringify({
      model: p.model,
      messages,
      temperature: opts.temperature,
      ...(p.noMaxTokens ? {} : { max_tokens: opts.maxTokens }),
      ...p.extra,
    }),
    signal: AbortSignal.timeout(opts.timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) {
    const m = /Retry after (\d+)s/i.exec(text);
    if (m) cooldown.set(p.name, Date.now() + (parseInt(m[1], 10) + 1) * 1000);
    else if (res.status === 429 || res.status === 402 || res.status === 400) cooldown.set(p.name, Date.now() + 45000);
    throw new Error(`${p.name} ${res.status}: ${text.slice(0, 200)}`);
  }
  let data: { choices?: { message?: { content?: string | null } }[] };
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${p.name}: invalid response`);
  }
  const content = data.choices?.[0]?.message?.content;
  if (!content || !content.trim()) throw new Error(`${p.name}: empty response`);
  return content;
}

export async function llmText(
  messages: LlmMsg[],
  opts: { temperature?: number; maxTokens?: number; timeoutMs?: number } = {},
): Promise<string> {
  const o = {
    temperature: opts.temperature ?? 0.7,
    maxTokens: opts.maxTokens ?? 4000,
    timeoutMs: opts.timeoutMs ?? 100000,
  };
  const errors: string[] = [];
  for (let round = 0; round < 2; round++) {
    for (const p of providers()) {
      const until = cooldown.get(p.name) ?? 0;
      if (until > Date.now() && round === 0) continue;
      const t0 = Date.now();
      try {
        const out = await callProvider(p, messages, o);
        console.log(`[llm] ${p.name} ok in ${Date.now() - t0}ms (${out.length} chars)`);
        return out;
      } catch (e) {
        console.log(`[llm] ${p.name} failed in ${Date.now() - t0}ms: ${e instanceof Error ? e.message.slice(0, 160) : e}`);
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  console.error("LLM failed:", errors.join(" | "));
  throw new Error("Нейросеть временно недоступна. Попробуйте ещё раз через несколько секунд.");
}

/** Достаёт первый сбалансированный JSON-объект из текста модели. */
export function extractJson(text: string): unknown {
  let t = text.replace(/```(?:json)?/gi, "").trim();
  const start = t.indexOf("{");
  if (start < 0) throw new Error("no json");
  t = t.slice(start);
  let depth = 0;
  let inStr = false;
  let esc = false;
  let end = -1;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  const raw = end > 0 ? t.slice(0, end + 1) : t;
  try {
    return JSON.parse(raw);
  } catch {
    return JSON.parse(raw.replace(/,\s*([}\]])/g, "$1").replace(/[\u0000-\u001f]+/g, " "));
  }
}

export async function llmJson<T = unknown>(
  messages: LlmMsg[],
  opts: { temperature?: number; maxTokens?: number; timeoutMs?: number } = {},
): Promise<T> {
  let lastText = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    const msgs: LlmMsg[] =
      attempt === 0
        ? messages
        : [
            ...messages,
            { role: "assistant", content: lastText.slice(0, 1500) },
            {
              role: "user",
              content:
                "Твой предыдущий ответ не был валидным JSON. Повтори тот же ответ целиком строго как один валидный JSON-объект, без пояснений и без markdown.",
            },
          ];
    lastText = await llmText(msgs, opts);
    try {
      return extractJson(lastText) as T;
    } catch {
      /* повторяем */
    }
  }
  throw new Error("Нейросеть вернула ответ в неверном формате. Попробуйте ещё раз.");
}
