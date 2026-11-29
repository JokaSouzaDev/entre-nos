import { timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { getDb } from "@/db";
import { rooms } from "@/db/schema";
import { roomPattern, tokenPattern, videoPattern, type Role, type Room } from "@/app/cinema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const DAY = 24 * 60 * 60 * 1000;
const ONLINE_WINDOW = 28_000;
const HEX = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
const random = (length: number) => HEX(crypto.getRandomValues(new Uint8Array(length)));

async function hash(token: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return HEX(new Uint8Array(bytes));
}

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

function error(message: string, status: number) {
  return json({ error: message }, status);
}

function state(row: typeof rooms.$inferSelect, role: Role): Room {
  const now = Date.now();
  return {
    role, serverTime: now, video: row.video, playing: row.playing, position: row.position,
    changed: row.changed, version: row.version, hostOnline: now - row.hostSeen < ONLINE_WINDOW,
    guestOnline: now - row.guestSeen < ONLINE_WINDOW, guestJoined: row.guestHash !== null,
  };
}

export async function POST(request: Request) {
  try {
    return await handle(request);
  } catch (cause) {
    console.error("Cinema request failed", cause instanceof Error ? cause.name : "unknown error");
    return error("O servidor da sala está indisponível. Tente novamente em instantes.", 503);
  }
}

async function handle(request: Request) {
  const url = new URL(request.url);
  const fetchedFrom = request.headers.get("Sec-Fetch-Site");
  const origin = request.headers.get("Origin");
  if (fetchedFrom && fetchedFrom !== "same-origin" && fetchedFrom !== "none") {
    return error("Abra a sala pelo site.", 403);
  }
  if (origin && fetchedFrom !== "same-origin") {
    try {
      if (new URL(origin).host !== url.host) return error("Abra a sala pelo site.", 403);
    } catch {
      return error("Abra a sala pelo site.", 403);
    }
  }

  if (Number(request.headers.get("Content-Length")) > 4096) return error("Pedido muito grande.", 413);
  const raw = await request.text();
  if (raw.length > 4096) return error("Pedido muito grande.", 413);
  let input;
  try {
    input = JSON.parse(raw);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error();
  } catch {
    return error("Pedido inválido.", 400);
  }

  const now = Date.now();
  const db = getDb();
  if (input.action === "create") {
    const adminKey = process.env.CINEMA_ADMIN_KEY;
    if (!adminKey || adminKey.length < 16) return error("A senha do anfitrião ainda precisa ser configurada.", 503);
    if (typeof input.key !== "string" || !timingSafeEqual(
      Buffer.from(await hash(input.key), "hex"), Buffer.from(await hash(adminKey), "hex"),
    )) return error("Senha do anfitrião incorreta.", 401);
    const id = random(12), token = random(24), invite = random(24);
    const [hostHash, inviteHash] = await Promise.all([hash(token), hash(invite)]);
    await db.delete(rooms).where(lt(rooms.expires, now));
    const [row] = await db.insert(rooms).values({
      id, hostHash, inviteHash, hostSeen: now, expires: now + DAY, changed: now,
    }).returning();
    return json({ session: { id, token, invite, role: "host" }, room: state(row, "host") }, 201);
  }

  const { id, token } = input;
  if (typeof id !== "string" || !roomPattern.test(id) || typeof token !== "string" || !tokenPattern.test(token)) {
    return error("Link da sala inválido.", 400);
  }
  const active = and(eq(rooms.id, id), gt(rooms.expires, now));
  const [room] = await db.select().from(rooms).where(active).limit(1);
  if (!room) return error("Essa sessão expirou ou foi encerrada.", 404);
  const digest = await hash(token);

  if (input.action === "join") {
    if (room.inviteHash !== digest) return error("Esse convite não é válido.", 403);
    if (room.guestHash) return error("O convite já foi usado. Peça outro ao anfitrião.", 409);
    const guestToken = random(24);
    const [row] = await db.update(rooms).set({ guestHash: await hash(guestToken), guestSeen: now })
      .where(and(active, eq(rooms.inviteHash, digest), isNull(rooms.guestHash))).returning();
    if (!row) return error("O convite já foi usado ou trocado.", 409);
    return json({ session: { id, token: guestToken, role: "guest" }, room: state(row, "guest") });
  }

  const role = room.hostHash === digest ? "host" : room.guestHash === digest ? "guest" : null;
  if (!role) return error("Seu acesso a essa sessão foi encerrado.", 403);
  const authenticated = and(active, role === "host" ? eq(rooms.hostHash, digest) : eq(rooms.guestHash, digest));

  if (input.action === "sync") {
    const seen = role === "host" ? room.hostSeen : room.guestSeen;
    if (now - seen < 8_000) return json({ room: state(room, role) });
    const [row] = await db.update(rooms).set(role === "host" ? { hostSeen: now } : { guestSeen: now })
      .where(authenticated).returning();
    if (!row) return error("Seu acesso a essa sessão foi encerrado.", 403);
    return json({ room: state(row, role) });
  }

  if (role !== "host") return error("Só o anfitrião pode controlar a sessão.", 403);

  if (input.action === "close") {
    await db.delete(rooms).where(authenticated);
    return json({ closed: true });
  }
  if (input.action === "invite") {
    const invite = random(24);
    const [row] = await db.update(rooms).set({
      inviteHash: await hash(invite), guestHash: null, guestSeen: 0,
    }).where(authenticated).returning();
    if (!row) return error("Essa sessão já foi encerrada.", 404);
    return json({ invite, room: state(row, role) });
  }
  if (input.action !== "control" || !input.command || typeof input.command !== "object") {
    return error("Comando inválido.", 400);
  }
  if (input.version !== room.version) return json({ error: "A sessão atualizou. Tente novamente.", room: state(room, role) }, 409);

  const { type, position, video } = input.command;
  let change: Partial<typeof rooms.$inferInsert>;
  if (type === "load" && typeof video === "string" && videoPattern.test(video)) {
    change = { video, position: 0, playing: false };
  } else if (room.video && ["play", "pause", "seek", "finish"].includes(type)
    && typeof position === "number" && Number.isFinite(position) && position >= 0 && position <= 86400) {
    change = { position, playing: type === "seek" ? room.playing : type === "play" };
  } else {
    return error("Comando de vídeo inválido.", 400);
  }
  const [row] = await db.update(rooms).set({ ...change, changed: now, hostSeen: now, version: room.version + 1 })
    .where(and(authenticated, eq(rooms.version, room.version))).returning();
  if (!row) return error("A sessão atualizou. Tente novamente.", 409);
  return json({ room: state(row, role) });
}
