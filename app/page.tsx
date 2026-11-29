"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Clapperboard, Copy, DoorOpen, Film, Link2, LockKeyhole, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Ticket, UserRound, Volume2, VolumeX } from "lucide-react";
import { CinemaPlayer, type PlayerControls } from "./player";
import { playbackTime, roomPattern, tokenPattern, youtubeId, type PlaybackCommand, type Room, type Session } from "./cinema";

type Snapshot = { room: Room; receivedAt: number };
type Invite = { id: string; token: string };
type Result = { room?: Room; session?: Session; invite?: string; error?: string };

class CinemaError extends Error {
  constructor(message: string, public status: number, public room?: Room) { super(message); }
}

async function request(body: object, signal?: AbortSignal): Promise<Result> {
  const response = await fetch("/api/cinema", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal,
  });
  const result = await response.json().catch(() => ({})) as Result;
  if (!response.ok) throw new CinemaError(result.error ?? "Não foi possível conectar à sala.", response.status, result.room);
  return result;
}

const storageKey = (id: string) => "entre-nos:" + id;

function persist(session: Session) {
  try { localStorage.setItem(storageKey(session.id), JSON.stringify(session)); } catch {}
}

function forget(id: string) {
  try { localStorage.removeItem(storageKey(id)); } catch {}
}

function formatTime(seconds: number) {
  const time = Math.max(0, Math.floor(seconds));
  const min = Math.floor(time / 60);
  return `${min}:${String(time % 60).padStart(2, "0")}`;
}

export default function Page() {
  const [loaded, setLoaded] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [key, setKey] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [online, setOnline] = useState(true);
  const [duration, setDuration] = useState(0);
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [muted, setMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [clock, setClock] = useState(0);
  const [pendingSeek, setPendingSeek] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<"close" | "invite" | null>(null);
  const player = useRef<PlayerControls>(null);
  const theater = useRef<HTMLDivElement>(null);
  const inviteField = useRef<HTMLInputElement>(null);
  const mutating = useRef(false);

  const room = snapshot?.room ?? null;
  const isHost = session?.role === "host";
  const hasVideo = Boolean(room?.video);
  const playing = room?.playing ?? false;
  const time = snapshot
    ? playbackTime(snapshot.room, snapshot.room.serverTime + Math.max(0, clock - snapshot.receivedAt))
    : 0;
  const current = duration > 0 ? Math.min(duration, time) : time;

  const accept = useCallback((next: Room) => {
    const receivedAt = performance.now();
    setClock(receivedAt);
    setSnapshot(previous => previous && (
      previous.room.version > next.version ||
      (previous.room.version === next.version && previous.room.serverTime > next.serverTime)
    ) ? previous : { room: next, receivedAt });
  }, []);

  const leave = useCallback((id: string, message = "") => {
    forget(id);
    window.history.replaceState(null, "", "/");
    setSession(null);
    setSnapshot(null);
    setInvite(null);
    setReady(false);
    setDuration(0);
    setPendingSeek(null);
    setBlocked(false);
    setMuted(false);
    setMediaError("");
    setVideoUrl("");
    setConfirm(null);
    setNotice("");
    setProblem(message);
    setOnline(true);
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("sala");
    const token = new URLSearchParams(url.hash.slice(1)).get("convite");
    if (id && roomPattern.test(id)) {
      try {
        const stored = localStorage.getItem(storageKey(id));
        const saved = stored ? JSON.parse(stored) as Session : null;
        if (saved?.id === id && tokenPattern.test(saved.token) && ["host", "guest"].includes(saved.role)) {
          setSession(saved);
          if (token) window.history.replaceState(null, "", `/?sala=${id}`);
        } else if (token && tokenPattern.test(token)) {
          setInvite({ id, token });
        } else {
          setProblem("Abra o link completo enviado pelo anfitrião.");
        }
      } catch {
        if (token && tokenPattern.test(token)) setInvite({ id, token });
      }
    } else if (id || token) {
      setProblem("Esse link de convite está incompleto.");
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    let fetching = false;
    async function refresh() {
      if (!session || fetching || controller.signal.aborted || document.hidden) return;
      fetching = true;
      const poll = new AbortController();
      const cancel = () => poll.abort();
      const timeout = window.setTimeout(cancel, 8000);
      controller.signal.addEventListener("abort", cancel, { once: true });
      try {
        const result = await request({ action: "sync", id: session.id, token: session.token }, poll.signal);
        if (!controller.signal.aborted && result.room) {
          setOnline(true);
          accept(result.room);
        }
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (cause instanceof CinemaError && [403, 404].includes(cause.status)) leave(session.id, cause.message);
        else setOnline(false);
      } finally {
        window.clearTimeout(timeout);
        controller.signal.removeEventListener("abort", cancel);
        fetching = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 2200);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [session, accept, leave]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setClock(performance.now()), 400);
    return () => window.clearInterval(timer);
  }, [playing]);

  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  async function run(action: () => Promise<void>) {
    if (mutating.current) return;
    mutating.current = true;
    setBusy(true);
    setProblem("");
    setNotice("");
    try { await action(); }
    catch (cause) {
      if (cause instanceof CinemaError && cause.room) accept(cause.room);
      setProblem(cause instanceof Error ? cause.message : "Ocorreu um erro. Tente novamente.");
    } finally {
      mutating.current = false;
      setBusy(false);
    }
  }

  function enter(result: Result) {
    if (!result.session || !result.room) throw new Error("Não foi possível abrir a sala.");
    const next = result.session;
    persist(next);
    window.history.replaceState(null, "", `/?sala=${next.id}`);
    setSession(next);
    setInvite(null);
    setKey("");
    setOnline(true);
    accept(result.room);
  }

  function createRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => enter(await request({ action: "create", key })));
  }

  function joinRoom() {
    if (!invite) return;
    void run(async () => enter(await request({ action: "join", ...invite })));
  }

  function command(next: PlaybackCommand, playLocally = false) {
    if (!session || !room || !isHost || !online || mutating.current) return;
    if (playLocally) player.current?.play(true);
    void run(async () => {
      const result = await request({ action: "control", id: session.id, token: session.token, version: room.version, command: next });
      if (result.room) accept(result.room);
      if (next.type === "load") setVideoUrl("");
    });
  }

  function loadVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const video = youtubeId(videoUrl);
    if (!video) { setProblem("Cole o link de um vídeo do YouTube."); return; }
    command({ type: "load", video });
  }

  function togglePlayback() {
    const at = playing ? (player.current?.position() ?? current) : current;
    const position = !playing && duration > 0 && at >= duration - 0.25 ? 0 : at;
    command({ type: playing ? "pause" : "play", position }, !playing);
  }

  function commitSeek() {
    if (pendingSeek === null) return;
    seek(pendingSeek);
    setPendingSeek(null);
  }

  function seek(seconds: number) {
    command({ type: "seek", position: Math.max(0, duration ? Math.min(seconds, duration) : seconds) });
  }

  async function copyInvite() {
    if (!session?.invite) return;
    const url = `${window.location.origin}/?sala=${session.id}#convite=${session.invite}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Link de convite copiado.");
    } catch {
      inviteField.current?.focus();
      inviteField.current?.select();
      setNotice("Copie o link selecionado.");
    }
  }

  function confirmedAction() {
    if (!session || !confirm) return;
    const action = confirm;
    void run(async () => {
      const result = await request({ action, id: session.id, token: session.token });
      if (action === "close") { leave(session.id, "Sessão encerrada."); return; }
      if (result.invite && result.room) {
        const next = { ...session, invite: result.invite };
        persist(next);
        setSession(next);
        accept(result.room);
        setConfirm(null);
        setNotice("Novo convite criado.");
      }
    });
  }

  function toggleSound() {
    const next = player.current?.toggleMute();
    if (next !== undefined) setMuted(next);
  }

  async function toggleFullscreen() {
    const element = theater.current;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (element?.requestFullscreen) await element.requestFullscreen();
      else setNotice("A tela cheia depende do navegador. Você pode girar o celular para ampliar.");
    } catch {
      setNotice("A tela cheia não está disponível neste navegador.");
    }
  }

  const guestStatus = room?.guestOnline ? "Na sala" : room?.guestJoined ? "Desconectada" : "Aguardando convite";
  const inviteUrl = session?.invite && typeof window !== "undefined"
    ? `${window.location.origin}/?sala=${session.id}#convite=${session.invite}`
    : "";
  const hostControls = isHost && ready && online && !busy && !mediaError;

  return (
    <div className="site">
      <header className="masthead">
        <div className="brand"><span className="brand-icon"><Clapperboard size={21} /></span> Entre Nós</div>
        <div className="masthead-note"><LockKeyhole size={15} /> Cinema privado</div>
      </header>

      <main>
        <div className="page-heading">
          <h1>Cinema a dois<span>.</span></h1>
          <p>Uma sala pra assistir juntos durante a ligação.</p>
        </div>

        <div className="cinema-layout">
          <section className="theater" ref={theater} aria-label="Tela do cinema">
            <div className="theater-top">
              <span><Film size={17} /> Tela do cinema</span>
              <span className="theater-status"><i className={session && online && room ? "lit" : ""} />{session && !online ? "Reconectando" : room ? (playing ? "Em reprodução" : "Sessão aberta") : "Sessão fechada"}</span>
            </div>

            <div className={`screen${hasVideo ? " has-video" : ""}`}>
              {hasVideo && snapshot ? (
                <CinemaPlayer
                  ref={player}
                  room={snapshot.room}
                  receivedAt={snapshot.receivedAt}
                  onReady={setReady}
                  onDuration={setDuration}
                  onBlocked={setBlocked}
                  onError={setMediaError}
                  onEnded={position => command({ type: "finish", position })}
                />
              ) : (
                <div className="screen-empty">
                  <div className="projection-beam" aria-hidden="true" />
                  <div className="screen-corners" aria-hidden="true"><i /><i /><i /><i /></div>
                  <div className="screen-message">
                    <span className="screen-icon"><Play size={28} /></span>
                    <strong>{room ? "Aguardando o vídeo" : "A tela está apagada"}</strong>
                    <p>{isHost ? "Cole um link do YouTube para começar." : session || invite ? "O anfitrião escolhe o que vai passar." : "Abra a sala para começar a sessão."}</p>
                  </div>
                </div>
              )}
            </div>

            <div className="player-bar">
              {isHost && room && (
                <div className="playback-actions">
                  <button type="button" className="icon-button skip" disabled={!hostControls} onClick={() => seek(current - 10)} aria-label="Voltar 10 segundos" title="Voltar 10 segundos"><RotateCcw size={18} /><span>10</span></button>
                  <button type="button" className="icon-button play-button" disabled={!hostControls} onClick={togglePlayback} aria-label={playing ? "Pausar para os dois" : "Reproduzir para os dois"} title={playing ? "Pausar para os dois" : "Reproduzir para os dois"}>{playing ? <Pause size={19} /> : <Play size={19} />}</button>
                  <button type="button" className="icon-button skip" disabled={!hostControls} onClick={() => seek(current + 10)} aria-label="Avançar 10 segundos" title="Avançar 10 segundos"><RotateCw size={18} /><span>10</span></button>
                </div>
              )}
              <span className="time">{formatTime(current)}{duration > 0 && <span> / {formatTime(duration)}</span>}</span>
              {isHost ? (
                <input className="timeline" aria-label="Posição do vídeo" type="range" min="0" max={duration || 1} step="1" value={pendingSeek ?? (duration ? Math.floor(current) : 0)}
                  disabled={!hostControls || !duration}
                  onChange={event => setPendingSeek(Number(event.target.value))}
                  onPointerUp={commitSeek} onPointerCancel={() => setPendingSeek(null)} onKeyUp={commitSeek} onBlur={commitSeek} />
              ) : <progress className="timeline" aria-label="Progresso do vídeo" value={current} max={duration || 1} />}
              <button type="button" className="icon-button" disabled={!ready} onClick={toggleSound} aria-label={muted ? "Ligar som" : "Silenciar"} title={muted ? "Ligar som" : "Silenciar"}>{muted ? <VolumeX size={19} /> : <Volume2 size={19} />}</button>
              <button type="button" className="icon-button" disabled={!hasVideo} onClick={() => void toggleFullscreen()} aria-label={fullscreen ? "Sair da tela cheia" : "Tela cheia"} title={fullscreen ? "Sair da tela cheia" : "Tela cheia"}>{fullscreen ? <Minimize size={19} /> : <Maximize size={19} />}</button>
            </div>

            {mediaError && <div className="player-feedback" role="alert">{mediaError}</div>}
            {blocked && playing && !mediaError && <div className="player-feedback"><button type="button" className="small-button" onClick={() => player.current?.play()}><Play size={16} /> Ativar reprodução neste dispositivo</button></div>}
          </section>

          <aside className="room-card" aria-label="Sessão">
            <div className="room-header">
              <span className="ticket-icon"><Ticket size={21} /></span>
              <div><h2>Sessão privada</h2><p>Dois lugares</p></div>
            </div>

            <div className="seats">
              <div className="seat"><span className="seat-icon"><UserRound size={17} /></span><div><strong>Anfitrião{isHost && " · você"}</strong><small>{room ? (room.hostOnline ? "Na sala" : "Desconectado") : "Controla a reprodução"}</small></div><i className={room?.hostOnline ? "lit" : ""} /></div>
              <div className="seat"><span className="seat-icon"><UserRound size={17} /></span><div><strong>Convidada{session?.role === "guest" && " · você"}</strong><small>{room ? guestStatus : "Entra com o link"}</small></div><i className={room?.guestOnline ? "lit" : ""} /></div>
            </div>

            {loaded && !session && !invite && (
              <form className="room-form" onSubmit={createRoom}>
                <label htmlFor="admin-key">Senha do anfitrião</label>
                <input id="admin-key" type="password" value={key} required autoComplete="current-password" placeholder="Digite sua senha" onChange={event => setKey(event.target.value)} />
                <button className="primary-button" disabled={busy} type="submit"><DoorOpen size={18} />{busy ? "Abrindo sala…" : "Abrir minha sala"}</button>
              </form>
            )}

            {invite && !session && (
              <div className="room-form">
                <button className="primary-button" type="button" disabled={busy} onClick={joinRoom}><DoorOpen size={18} />{busy ? "Entrando…" : "Entrar na sessão"}</button>
              </div>
            )}

            {session && !room && <p className="room-feedback" role="status">{online ? "Conectando à sessão…" : "Reconectando à sessão…"}</p>}

            {room && isHost && (
              <>
                <form className="room-form" onSubmit={loadVideo}>
                  <label htmlFor="video-link">Link do YouTube</label>
                  <div className="input-with-icon"><Link2 size={17} /><input id="video-link" type="url" inputMode="url" placeholder="https://youtu.be/…" value={videoUrl} required onChange={event => setVideoUrl(event.target.value)} /></div>
                  <button className="primary-button" disabled={busy || !online} type="submit"><Film size={17} /> Colocar na tela</button>
                </form>
                <div className="invite-actions">
                  {!room.guestJoined && inviteUrl ? (
                    <>
                      <input ref={inviteField} className="copy-fallback" aria-label="Link do convite" readOnly value={inviteUrl} tabIndex={-1} />
                      <button className="secondary-button" type="button" onClick={() => void copyInvite()}><Copy size={16} /> Copiar convite</button>
                    </>
                  ) : <button className="secondary-button" type="button" disabled={busy || !online} onClick={() => setConfirm("invite")}><Link2 size={17} /> Gerar outro convite</button>}
                  <button className="text-button" type="button" disabled={busy || !online} onClick={() => setConfirm("close")}>Encerrar sessão</button>
                </div>
              </>
            )}

            {room && session?.role === "guest" && <button className="text-button guest-leave" type="button" onClick={() => { window.history.replaceState(null, "", "/"); window.location.reload(); }}><ArrowLeft size={15} /> Sair da sessão</button>}

            {confirm && (
              <div className="confirmation" role="group" aria-label="Confirmação">
                <p>{confirm === "close" ? "Encerrar a sessão para os dois?" : "Trocar o convite encerra o acesso da convidada atual."}</p>
                <div><button type="button" className="small-button" disabled={busy} onClick={confirmedAction}>Confirmar</button><button type="button" className="text-button" disabled={busy} onClick={() => setConfirm(null)}>Cancelar</button></div>
              </div>
            )}

            {problem && <p className="room-feedback problem" role="alert">{problem}</p>}
            {notice && <p className="room-feedback" role="status">{notice}</p>}
          </aside>
        </div>
      </main>
    </div>
  );
}
