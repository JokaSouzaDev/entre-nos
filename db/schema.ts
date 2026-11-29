import { bigint, boolean, doublePrecision, integer, pgTable, text } from "drizzle-orm/pg-core";

export const rooms = pgTable("cinema_rooms", {
  id: text().primaryKey(),
  hostHash: text("host_hash").notNull(),
  inviteHash: text("invite_hash").notNull(),
  guestHash: text("guest_hash"),
  hostSeen: bigint("host_seen", { mode: "number" }).notNull(),
  guestSeen: bigint("guest_seen", { mode: "number" }).notNull().default(0),
  expires: bigint({ mode: "number" }).notNull(),
  video: text(),
  playing: boolean().notNull().default(false),
  position: doublePrecision().notNull().default(0),
  changed: bigint({ mode: "number" }).notNull(),
  version: integer().notNull().default(0),
});
