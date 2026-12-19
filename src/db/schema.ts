import { jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const projects = pgTable("projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  title: text("title").notNull(),
  topic: text("topic").notNull().default(""),
  kind: text("kind").notNull().default("presentation"),
  textMode: text("text_mode").notNull().default("ai"),
  wishes: text("wishes").notNull().default(""),
  theme: jsonb("theme").notNull(),
  slides: jsonb("slides").notNull(),
  chat: jsonb("chat").notNull().default([]),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type ProjectRow = typeof projects.$inferSelect;
