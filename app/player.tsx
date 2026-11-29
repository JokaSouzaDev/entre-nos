"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { playbackTime, type Room } from "./cinema";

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
  play(): void;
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
  const loadedVideo = useRef<string | null>(null);
  const appliedVersion = useRef(-1);
  const failedVideo = useRef<string | null>(null);
  const playbackBlocked = useRef(false);
  const endedVersion = useRef(-1);
  const latest = useRef(props);
  const [ready, setReady] = useState(false);
  latest.current = props;

  useImperativeHandle(ref, () => ({
    play() {
      playbackBlocked.current = false;
      latest.current.onBlocked(false);
      player.current?.playVideo();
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
            if (data === 1) {
              playbackBlocked.current = false;
              latest.current.onBlocked(false);
            }
            const { room } = latest.current;
            if (data === 0 && room.playing && endedVersion.current !== room.version) {
              endedVersion.current = room.version;
              latest.current.onEnded(duration || target.getCurrentTime());
            }
          },
          onAutoplayBlocked: () => {
            if (cancelled) return;
            playbackBlocked.current = true;
            latest.current.onBlocked(true);
          },
          onError: ({ data }) => {
            if (cancelled) return;
            failedVideo.current = loadedVideo.current;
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
      if (!target || !room.video) return;
      const duration = target.getDuration();
      const time = playbackTime(room, room.serverTime + Math.max(0, performance.now() - receivedAt));
      const changed = appliedVersion.current !== room.version;
      if (loadedVideo.current !== room.video || (changed && failedVideo.current === room.video)) {
        loadedVideo.current = room.video;
        appliedVersion.current = room.version;
        failedVideo.current = null;
        playbackBlocked.current = false;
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
      const current = target.getCurrentTime();
      const status = target.getPlayerState();
      appliedVersion.current = room.version;

      if (status === 3) {
        if (!room.playing) target.pauseVideo();
        return;
      }
      if (Math.abs(position - current) > (room.playing && !changed ? 2.5 : 0.8)) target.seekTo(position, true);
      if (room.playing && status !== 1 && !playbackBlocked.current && (!duration || position < duration - 0.15)) target.playVideo();
      if (!room.playing && status === 1) target.pauseVideo();
    }

    sync();
    const timer = window.setInterval(sync, 900);
    return () => window.clearInterval(timer);
  }, [ready, props.room.version]);

  return <div className="youtube-player" ref={container} />;
});
