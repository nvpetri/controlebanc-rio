import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const compromissos = sqliteTable("compromissos", {
  owner: text("owner").notNull(),
  id: text("id").notNull(),
  bank: text("bank").notNull(),
  title: text("title").notNull(),
  kind: text("kind").notNull(),
  date: text("date").notNull(),
  cents: integer("cents").notNull(),
  paid: integer("paid", {mode: "boolean"}).notNull().default(false),
}, t => [primaryKey({columns: [t.owner, t.id]})]);

export const classificacoes = sqliteTable("classificacoes", {
  owner: text("owner").notNull(),
  id: text("id").notNull(),
  internal: integer("internal", {mode: "boolean"}).notNull(),
}, t => [primaryKey({columns: [t.owner, t.id]})]);

export const integracoes = sqliteTable("integracoes", {
  owner: text("owner").primaryKey(),
  sealed: text("sealed").notNull(),
});
