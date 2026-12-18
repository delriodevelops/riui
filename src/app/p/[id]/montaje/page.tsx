"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useProject } from "@/components/project-context";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icons";
import { Thumb } from "@/components/ui";
import { useRouter } from "next/navigation";
import { api, mediaUrl } from "@/components/api";
import { useToast } from "@/components/toast";

/**
 * The cut. Plays the timeline in order (video when there is one, otherwise the
 * approved frame held for the shot's duration, so the animatic works from the
 * first frame) and exports one MP4 with ffmpeg.
 */
const pad = (n: number) => String(n).padStart(2, "0");

export default function CutPage() {
  const { project, selectShot } = useProject();
  const toast = useToast();
  const router = useRouter();
  const shots = project.shots;
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [cut, setCut] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const shot = shots[i];
  const hasVideo = shot?.video?.status === "done" && !!shot.video.mediaId;
  const total = shots.reduce((s, x) => s + x.duration, 0);

  useEffect(() => {
    if (!playing || !shot || hasVideo) return;
    const t = setTimeout(() => (i < shots.length - 1 ? setI(i + 1) : setPlaying(false)), shot.duration * 1000);
    return () => clearTimeout(t);
  }, [playing, i, shot, hasVideo, shots.length]);
  useEffect(() => {
    if (playing && hasVideo) video.current?.play().catch(() => {});
  }, [playing, i, hasVideo]);

  const exportCut = async () => {
    setExporting(true);
    try {
      const r = await api<{ mediaId: string; clips: number; missing: string[] }>(`/api/projects/${project.id}/export`, { body: {} });
      setCut(r.mediaId);
      toast(r.missing.length ? `Montaje con ${r.clips} clips. Sin vídeo: ${r.missing.join(", ")}` : `Montaje listo: ${r.clips} clips`, r.missing.length ? "info" : "ok");
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <Topbar title="Montaje">
        <Link className="btn btn--ghost btn--sm" href={`/p/${project.id}/print`} target="_blank">
          <Icon name="print" size={14} /> Imprimir
        </Link>
        <button className="btn btn--sm btn--primary" onClick={exportCut} disabled={exporting || !shots.some((s) => s.video?.status === "done")}>
          {exporting ? <span className="spinner" /> : <Icon name="download" size={14} />} Exportar MP4
        </button>
      </Topbar>
      <div className="page" style={{ background: "var(--stage)" }}>
        <div className="page__inner stack" style={{ maxWidth: 980, gap: 20 }}>
          {!shots.length ? (
            <div className="empty" style={{ background: "var(--bg)" }}>
              <b>No hay planos</b>
              Créalos en Planos.
            </div>
          ) : (
            <>
              <div className="frame" style={{ width: "100%", aspectRatio: project.settings.aspect.replace(":", " / ") }}>
                {cut ? (
                  <video src={mediaUrl(cut)} controls autoPlay />
                ) : hasVideo ? (
                  <video ref={video} key={shot.video!.mediaId} src={mediaUrl(shot.video!.mediaId)} controls={!playing} onEnded={() => (playing && i < shots.length - 1 ? setI(i + 1) : setPlaying(false))} />
                ) : shot?.keyframe?.mediaId ? (
                  <img src={mediaUrl(shot.keyframe.mediaId)} alt={shot.title} />
                ) : (
                  <div className="frame__empty">Plano sin fotograma</div>
                )}
                {!cut && !hasVideo && shot?.keyframe?.mediaId && (
                  <div className="frame__status">
                    <span className="badge">Fotograma fijo</span>
                  </div>
                )}
              </div>
              <div className="row">
                {cut ? (
                  <>
                    <a className="btn btn--primary" href={mediaUrl(cut)} download={`${project.name}.mp4`}>
                      <Icon name="download" size={14} /> Descargar MP4
                    </a>
                    <button className="btn btn--ghost" onClick={() => setCut(null)}>
                      Volver a la secuencia
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="btn"
                      onClick={() => {
                        if (!playing && i === shots.length - 1) setI(0);
                        setPlaying(!playing);
                        if (playing) video.current?.pause();
                      }}
                    >
                      <Icon name={playing ? "pause" : "play"} size={14} /> {playing ? "Pausa" : "Reproducir"}
                    </button>
                    <span className="hint mono">
                      {pad(i + 1)} · {shot?.title} · {total}s en total
                    </span>
                  </>
                )}
              </div>
              <div className="timeline__track" style={{ padding: "4px 0" }}>
                {shots.map((s, k) => (
                  <button
                    key={s.id}
                    className="clip"
                    aria-current={!cut && k === i}
                    onClick={() => {
                      setCut(null);
                      setI(k);
                      setPlaying(false);
                    }}
                    onDoubleClick={() => {
                      selectShot(s.id);
                      router.push(`/p/${project.id}/storyboard`);
                    }}
                    title="Doble clic para abrir el plano"
                  >
                    <div className="clip__thumb">
                      <Thumb id={s.keyframe?.mediaId} />
                      <span className="clip__num">{pad(k + 1)}</span>
                      {s.video?.status === "done" && (
                        <span className="clip__state">
                          <span className="badge" style={{ height: 18, padding: "0 5px" }}>
                            <Icon name="video" size={11} />
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="clip__meta">
                      <span>{s.title}</span>
                      <em>{s.duration}s</em>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
