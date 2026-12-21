"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  LoaderCircle,
} from "lucide-react";
import { InputControl } from "./ui/input";
import { Button } from "./ui/button";
import s from "./cinema-player.module.css";

const clock = (time: number) => Math.floor(time / 60) + ":" + String(Math.floor(time % 60)).padStart(2, "0");
const cues = [
  { at: 5, end: 10, title: "Explorar la risa", step: 3 },
  { at: 23, end: 30, title: "Revelar la foto", step: 4 },
];
type Props = {
  startAt?: number;
  onPosition?: (time: number) => void;
  src: string;
  title: string;
  poster?: string;
  autoPlay?: boolean;
  onClose?: () => void;
  onExplore?: (step: number) => void;
  onEnded?: () => void;
  muted?: boolean;
  loop?: boolean;
  audio?: boolean;
};
export function CinemaPlayer({
  startAt,
  onPosition,
  src,
  title,
  poster,
  autoPlay,
  onClose,
  onExplore,
  onEnded,
  audio,
  muted,
  loop,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const media = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(!!autoPlay);
  const [error, setError] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [volume, setVolume] = useState(muted ? 0 : 1);
  const [speed, setSpeed] = useState(1);
  const [full, setFull] = useState(false);
  const [idle, setIdle] = useState(false);
  const [ended, setEnded] = useState(false);
  const [hover, setHover] = useState<number>();
  const theater = !!onClose;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  function wake() {
    setIdle(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setIdle(true), 2600);
  }
  function toggle() {
    const v = media.current!;
    if (!v.paused) return v.pause();
    if (error) {
      setError(false);
      v.load();
    }
    void v.play().catch((e) => {
      if (e.name !== "AbortError" && e.name !== "NotAllowedError") setError(true);
    });
  }
  function seek(t: number) {
    const v = media.current!;
    v.currentTime = Math.max(0, Math.min(length, t));
    setTime(v.currentTime);
    setEnded(false);
    wake();
  }
  function mute() {
    const v = media.current!;
    if (!v.volume) {
      v.volume = 1;
      v.muted = false;
    } else v.muted = !v.muted;
  }
  function fullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void box.current?.requestFullscreen?.().catch(() => {});
  }
  useEffect(() => {
    const update = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", update);
    if (theater) box.current?.focus({ preventScroll: true });
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("fullscreenchange", update);
    };
  }, [theater]);
  const hidden = idle && playing && !waiting && hover === undefined && !audio;
  const pct = length ? (time / length) * 100 : 0;
  const frame = Math.min(73, Math.floor((hover ?? 0) * length));
  const target = ended ? { step: 1, title: "Empezar la visita" } : cues.find((c) => time >= c.at && time < c.end);
  return (
    <div
      ref={box}
      className={s.player}
      data-audio={audio}
      data-idle={hidden}
      role="group"
      aria-label={title}
      tabIndex={0}
      onPointerMove={wake}
      onFocus={wake}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const k = e.key.toLowerCase();
        wake();
        if (e.target instanceof HTMLInputElement && k.startsWith("arrow")) return;
        if (k === " " && e.target instanceof HTMLButtonElement) return;
        if (k === " " || k === "k") toggle();
        else if (k === "arrowleft") seek(time - 10);
        else if (k === "arrowright") seek(time + 10);
        else if (k === "m") mute();
        else if (k === "f" && !audio) fullscreen();
        else if (k === "escape" && !document.fullscreenElement && onClose) onClose();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <video
        crossOrigin="anonymous"
        loop={loop}
        muted={muted}
        ref={media}
        src={src}
        aria-label={title}
        poster={poster}
        playsInline
        preload="metadata"
        autoPlay={autoPlay}
        onClick={() => {
          wake();
          toggle();
        }}
        onLoadedMetadata={(e) => {
          setLength(e.currentTarget.duration);
          if (startAt && startAt < e.currentTarget.duration) e.currentTarget.currentTime = startAt;
        }}
        onTimeUpdate={(e) => {
          setTime(e.currentTarget.currentTime);
          onPosition?.(e.currentTarget.currentTime);
        }}
        onWaiting={() => setWaiting(true)}
        onCanPlay={() => setWaiting(false)}
        onPlaying={() => {
          wake();
          setWaiting(false);
          setPlaying(true);
          setEnded(false);
        }}
        onPause={() => setPlaying(false)}
        onVolumeChange={(e) => setVolume(e.currentTarget.muted ? 0 : e.currentTarget.volume)}
        onEnded={() => {
          onPosition?.(0);
          setEnded(true);
          onEnded?.();
        }}
        onError={() => {
          setError(true);
          setWaiting(false);
        }}
      />
      {waiting && !audio && <LoaderCircle className={s.loading} size={38} />}
      {error && (
        <Button className={s.retry} onClick={toggle}>
          Error de reproducción · Reintentar
        </Button>
      )}
      {!playing && !audio && !waiting && !error && !ended && (
        <Button className={s.center} aria-label="Reproducir vídeo" onClick={toggle}>
          <Play fill="currentColor" />
        </Button>
      )}
      {onClose && (
        <div className={s.top}>
          <Button aria-label="Volver a HANAMI" onClick={onClose}>
            <ArrowLeft /> HANAMI
          </Button>
        </div>
      )}
      {onExplore && target !== undefined && (
        <Button className={s.cue} onClick={() => onExplore(target.step)}>
          {target.title} <ArrowRight size={17} />
        </Button>
      )}
      <div className={s.controls}>
        <div className={s.track}>
          <InputControl
            type="range"
            min={0}
            max={length || 1}
            step={0.05}
            value={time}
            aria-label={audio ? "Posición del audio" : "Posición del vídeo"}
            aria-valuetext={clock(time)}
            disabled={!length}
            style={{ background: `linear-gradient(90deg,#ff367d ${pct}%,#ffffff59 ${pct}%)` }}
            onChange={(e) => seek(Number(e.target.value))}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setHover(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
            }}
            onPointerLeave={() => setHover(undefined)}
          />
          {onExplore &&
            length > 0 &&
            cues.map((c) => <i key={c.at} style={{ left: (c.at / length) * 100 + "%" }} />)}
          {hover !== undefined && !audio && (
            <div className={s.preview} style={{ left: `clamp(82px,${hover * 100}%,100% - 82px)` }}>
              {onExplore && (
                <div style={{ backgroundPosition: `${-(frame % 10) * 160}px ${-Math.floor(frame / 10) * 90}px` }} />
              )}
              {clock(hover * length)}
            </div>
          )}
        </div>
        <div className={s.bar}>
          <Button
            title={playing ? "Pausar (K)" : "Reproducir (K)"}
            aria-label={playing ? "Pausar" : "Reproducir"}
            onClick={toggle}
          >
            {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </Button>
          {!audio && (
            <>
              <Button
                title="Retroceder 10 s (←)"
                aria-label="Retroceder 10 segundos"
                onClick={() => seek(time - 10)}
              >
                <RotateCcw />
                <small>10</small>
              </Button>
              <Button title="Avanzar 10 s (→)" aria-label="Avanzar 10 segundos" onClick={() => seek(time + 10)}>
                <RotateCw />
                <small>10</small>
              </Button>
            </>
          )}
          <Button title="Sonido (M)" aria-label={volume ? "Silenciar" : "Activar sonido"} onClick={mute}>
            {volume ? <Volume2 /> : <VolumeX />}
          </Button>
          <InputControl
            aria-label="Volumen"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => {
              media.current!.muted = false;
              media.current!.volume = Number(e.target.value);
            }}
          />
          <time>
            {clock(time)} / {clock(length)}
          </time>
          <b>{title}</b>
          {!audio && (
            <>
              <Button
                aria-label={"Velocidad " + speed + "×"}
                title="Cambiar velocidad"
                onClick={() => {
                  const rate = speed === 2 ? 0.5 : speed + 0.25;
                  media.current!.playbackRate = rate;
                  setSpeed(rate);
                }}
              >
                {speed}×
              </Button>
              <Button
                title="Pantalla completa (F)"
                aria-label={full ? "Salir de pantalla completa" : "Pantalla completa"}
                onClick={fullscreen}
              >
                {full ? <Minimize /> : <Maximize />}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
