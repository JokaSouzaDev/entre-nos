"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { playbackTime, type Room } from "./cinema";

const UNSTARTED = -1;
const ENDED = 0;
const PLAYING = 1;
const PAUSED = 2;
const BUFFERING = 3;
const CUED = 5;
const COMMAND_GRACE = 4_000;
const DRIFT_COOLDOWN = 12_000;
const DRIFT_TOLERANCE = 6;

type AppliedPlayback = Pick<Room, "video" | "version" | "playing">;

type YouTubePlayer = {
  cueVideoById(options: { videoId: string; startSeconds: number }): void;
  loadVideoById(options: { videoId: string; startSeconds: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getPlayerState(): number;
  getCurrentTime(): number;
  getDuration(): number;
  isMuted(): boolean;
  mute(): void;
  unMute(): void;
  destroy(): void;
};

type PlayerEvent = { target: YouTubePlayer; data: number };
type YouTubeApi = { Player: new (element: HTMLElement, options: {
  videoId: string;
  playerVars: Record<string, number | string>;
  events: Record<string, (event: PlayerEvent) => void>;
}) => YouTubePlayer };

type YouTubeWindow = Window & { YT?: YouTubeApi; onYouTubeIframeAPIReady?: () => void };
let apiPromise: Promise<YouTubeApi> | undefined;

function loadApi() {
  const frameWindow = window as YouTubeWindow;
  if (frameWindow.YT?.Player) return Promise.resolve(frameWindow.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise<YouTubeApi>((resolve, reject) => {
    const script = document.createElement("script");
    const previous = frameWindow.onYouTubeIframeAPIReady;
    const cleanup = () => {
      window.clearTimeout(timeout);
      frameWindow.onYouTubeIframeAPIReady = previous;
    };
    const fail = () => {
      cleanup();
      script.remove();
      apiPromise = undefined;
      reject(new Error("O YouTube demorou a responder."));
    };
    const timeout = window.setTimeout(fail, 15000);
    frameWindow.onYouTubeIframeAPIReady = () => {
      if (!frameWindow.YT?.Player) return fail();
      cleanup();
      previous?.();
      resolve(frameWindow.YT);
    };
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = fail;
    document.head.append(script);
  });
  return apiPromise;
}

export type PlayerControls = {
  play(waitForRoom?: boolean): void;
  position(): number | undefined;
  toggleMute(): boolean | undefined;
};

type Props = {
  room: Room;
  receivedAt: number;
  onReady(ready: boolean): void;
  onDuration(seconds: number): void;
  onBlocked(blocked: boolean): void;
  onEnded(position: number): void;
  onError(message: string): void;
};

export const CinemaPlayer = forwardRef<PlayerControls, Props>(function CinemaPlayer(props, ref) {
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<YouTubePlayer | null>(null);
  const applied = useRef<AppliedPlayback | null>(null);
  const failedVideo = useRef<string | null>(null);
  const playAttempt = useRef<number | null>(null);
  const playingSince = useRef<number | null>(null);
  const lastCommandAt = useRef(-Infinity);
  const manualPlayUntil = useRef(0);
  const pendingPause = useRef<number | null>(null);
  const playbackBlocked = useRef(false);
  const endedVersion = useRef(-1);
  const latest = useRef(props);
  const [ready, setReady] = useState(false);
  latest.current = props;

  useImperativeHandle(ref, () => ({
    play(waitForRoom = false) {
      const target = player.current;
      if (!target) return;
      const now = performance.now();
      playbackBlocked.current = false;
      latest.current.onBlocked(false);
      playAttempt.current = now;
      lastCommandAt.current = now;
      if (waitForRoom) manualPlayUntil.current = now + COMMAND_GRACE;
      target.playVideo();
    },
    position: () => player.current?.getCurrentTime() ?? undefined,
    toggleMute() {
      if (!player.current) return undefined;
      const muted = !player.current.isMuted();
      if (muted) player.current.mute();
      else player.current.unMute();
      return muted;
    },
  }), []);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let cancelled = false;
    let instance: YouTubePlayer | undefined;
    const mount = document.createElement("div");
    element.append(mount);

    loadApi().then(api => {
      const videoId = latest.current.room.video;
      if (cancelled || !videoId) return;
      instance = new api.Player(mount, {
        videoId,
        playerVars: { controls: 0, disablekb: 1, playsinline: 1, rel: 0, fs: 0, origin: window.location.origin },
        events: {
          onReady: ({ target }) => {
            if (cancelled) return;
            player.current = target;
            setReady(true);
            latest.current.onReady(true);
          },
          onStateChange: ({ target, data }) => {
            if (cancelled) return;
            const duration = target.getDuration();
            if (Number.isFinite(duration) && duration > 0) latest.current.onDuration(duration);
            if (data === PLAYING) {
              playingSince.current ??= performance.now();
              playAttempt.current = null;
              playbackBlocked.current = false;
              latest.current.onBlocked(false);
            } else {
              playingSince.current = null;
            }
            const { room, receivedAt } = latest.current;
            const serverPosition = playbackTime(room, room.serverTime + Math.max(0, performance.now() - receivedAt));
            if (data === ENDED && room.role === "host" && room.playing &&
              applied.current?.version === room.version && endedVersion.current !== room.version &&
              duration > 0 && Math.max(serverPosition, target.getCurrentTime()) >= duration - 1.5) {
              endedVersion.current = room.version;
              latest.current.onEnded(duration);
            }
          },
          onAutoplayBlocked: () => {
            if (cancelled) return;
            playbackBlocked.current = true;
            latest.current.onBlocked(true);
          },
          onError: ({ data }) => {
            if (cancelled) return;
            failedVideo.current = applied.current?.video ?? latest.current.room.video;
            latest.current.onError([100, 101, 150].includes(data)
              ? "Esse vídeo não está disponível para reprodução aqui. Peça ao anfitrião para trocar o link."
              : "O YouTube não conseguiu reproduzir esse vídeo. Tente outro link.");
          },
        },
      });
    }).catch(() => {
      if (!cancelled) latest.current.onError("Não foi possível carregar o YouTube. Atualize a página para tentar de novo.");
    });

    return () => {
      cancelled = true;
      instance?.destroy();
      player.current = null;
      element.replaceChildren();
    };
  }, []);

  useEffect(() => {
    if (!ready) return;

    function sync() {
      const target = player.current;
      const { room, receivedAt, onError, onDuration, onBlocked } = latest.current;
      if (!target || !room.video || document.hidden) return;

      const now = performance.now();
      const duration = target.getDuration();
      const time = playbackTime(room, room.serverTime + Math.max(0, now - receivedAt));
      const status = target.getPlayerState();
      const current = target.getCurrentTime();
      const previous = applied.current;
      const changed = previous?.version !== room.version;
      const newMedia = previous?.video !== room.video || (changed && failedVideo.current === room.video);

      if (newMedia || changed) {
        applied.current = { video: room.video, version: room.version, playing: room.playing };
        pendingPause.current = null;
        manualPlayUntil.current = 0;
      }

      if (newMedia) {
        failedVideo.current = null;
        playbackBlocked.current = false;
        playingSince.current = null;
        playAttempt.current = room.playing ? now : null;
        lastCommandAt.current = now;
        onBlocked(false);
        onError("");
        onDuration(0);
        const media = { videoId: room.video, startSeconds: time };
        if (room.playing) target.loadVideoById(media);
        else target.cueVideoById(media);
        return;
      }
      if (failedVideo.current === room.video) return;

      const position = duration > 0 ? Math.min(time, duration) : time;
      const drift = Math.abs(position - current);

      if (!room.playing) {
        if (now < manualPlayUntil.current) return;
        if (changed && drift > 1) pendingPause.current = position;
        playAttempt.current = null;
        if (playbackBlocked.current) {
          playbackBlocked.current = false;
          onBlocked(false);
        }
        if (status === PLAYING || status === BUFFERING) {
          if (changed || now - lastCommandAt.current >= COMMAND_GRACE) {
            lastCommandAt.current = now;
            target.pauseVideo();
          }
          return;
        }
        if (pendingPause.current === null) return;
        const pausedPosition = pendingPause.current;
        pendingPause.current = null;
        lastCommandAt.current = now;
        // seekTo can start a cued or ended player. Cue instead when it isn't paused.
        if (status === PAUSED) target.seekTo(pausedPosition, true);
        else if (status === CUED || status === ENDED || status === UNSTARTED) {
          target.cueVideoById({ videoId: room.video, startSeconds: pausedPosition });
        }
        return;
      }

      if (changed && playbackBlocked.current) {
        playbackBlocked.current = false;
        playAttempt.current = null;
        onBlocked(false);
      }
      const atEnd = duration > 0 && position >= duration - 0.15;
      if (atEnd) return;

      if (changed) {
        const explicitSeek = previous?.playing;
        const active = status === PLAYING || status === BUFFERING;
        if (active) {
          if ((status === PLAYING || explicitSeek) && drift > (explicitSeek ? 1 : 3)) {
            lastCommandAt.current = now;
            target.seekTo(position, true);
          }
        } else if (!playbackBlocked.current) {
          playAttempt.current = now;
          lastCommandAt.current = now;
          if (drift > 1 || status === ENDED) {
            target.loadVideoById({ videoId: room.video, startSeconds: position });
          } else {
            target.playVideo();
          }
        }
        return;
      }

      if (status === BUFFERING || status === ENDED || playbackBlocked.current) return;
      if (status !== PLAYING) {
        if (playAttempt.current === null && now - lastCommandAt.current >= COMMAND_GRACE) {
          playAttempt.current = now;
          lastCommandAt.current = now;
          target.playVideo();
        } else if (playAttempt.current !== null && now - playAttempt.current >= COMMAND_GRACE) {
          playbackBlocked.current = true;
          onBlocked(true);
        }
        return;
      }

      playingSince.current ??= now;
      if (room.role === "guest" && drift >= DRIFT_TOLERANCE &&
        now - playingSince.current >= COMMAND_GRACE && now - lastCommandAt.current >= DRIFT_COOLDOWN) {
        lastCommandAt.current = now;
        target.seekTo(position, true);
      }
    }

    sync();
    const timer = window.setInterval(sync, 1000);
    return () => window.clearInterval(timer);
  }, [ready, props.room.version]);

  return <div className="youtube-player" ref={container} />;
});
