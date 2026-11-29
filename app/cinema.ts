export type Role = "host" | "guest";
export type Session = { id: string; token: string; role: Role; invite?: string };
export type Playback = { video: string | null; playing: boolean; position: number; changed: number; version: number };
export type Room = Playback & { role: Role; serverTime: number; hostOnline: boolean; guestOnline: boolean; guestJoined: boolean };
export type PlaybackCommand =
  | { type: "load"; video: string }
  | { type: "play" | "pause" | "seek" | "finish"; position: number };

export const tokenPattern = /^[a-f0-9]{48}$/;
export const roomPattern = /^[a-f0-9]{24}$/;
export const videoPattern = /^[A-Za-z0-9_-]{11}$/;

export function youtubeId(input: string) {
  try {
    const url = new URL(input.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.toLowerCase();
    const parts = url.pathname.split("/").filter(Boolean);
    let id: string | null = null;
    if (host === "youtu.be") id = parts[0];
    if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)) {
      if (parts[0] === "watch") id = url.searchParams.get("v");
      if (["shorts", "live", "embed"].includes(parts[0])) id = parts[1];
    }
    return id && videoPattern.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function playbackTime(state: Playback, now: number) {
  return state.position + (state.playing ? Math.max(0, now - state.changed) / 1000 : 0);
}
