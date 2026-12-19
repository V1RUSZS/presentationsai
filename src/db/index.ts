import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzleLite } from "drizzle-orm/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";

// Если задан DATABASE_URL (хостинг, например Neon) — используется он.
// Иначе работает встроенная база PGlite, данные лежат в папке ./data.
const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title text NOT NULL,
    topic text NOT NULL DEFAULT '',
    kind text NOT NULL DEFAULT 'presentation',
    text_mode text NOT NULL DEFAULT 'ai',
    wishes text NOT NULL DEFAULT '',
    theme jsonb NOT NULL,
    slides jsonb NOT NULL,
    chat jsonb NOT NULL DEFAULT '[]',
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  );
`;

type Globals = typeof globalThis & { __appDb?: PgDatabase<PgQueryResultHKT> };
const g = globalThis as Globals;

function create(): PgDatabase<PgQueryResultHKT> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const pool = new Pool({ connectionString: url, max: 5 });
    // Таблица создаётся до остальных запросов (pg выполняет их по очереди на одном соединении при старте).
    const ready = pool.query(SCHEMA_SQL).catch((e) => console.error("schema", e));
    const origQuery = pool.query.bind(pool) as (...a: unknown[]) => Promise<unknown>;
    (pool as unknown as { query: unknown }).query = async (...a: unknown[]) => {
      await ready;
      return origQuery(...a);
    };
    return drizzlePg(pool) as unknown as PgDatabase<PgQueryResultHKT>;
  }
  const client = new PGlite(process.env.DATA_DIR || "./data");
  void client.exec(SCHEMA_SQL); // запросы PGlite идут по очереди
  return drizzleLite(client) as unknown as PgDatabase<PgQueryResultHKT>;
}

export const db = g.__appDb ?? (g.__appDb = create());
