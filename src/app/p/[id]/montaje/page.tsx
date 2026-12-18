"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useProject } from "@/components/project-context";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icons";
import { StatusDot, Thumb } from "@/components/ui";
import { api, mediaUrl } from "@/components/api";
import { useToast } from "@/components/toast";

/**
 * The cut. Plays the timeline in order (video when there is one, otherwise the
 * approved frame held for the shot's duration, so the animatic works from the
 * first frame) and exports one MP4 with ffmpeg.
 */
export default function CutPage() {
  const { project, selectShot } = useProject();
  const toast = useToast();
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
          <Icon name="print" size={14} /> Hoja de storyboard
        </Link>
        <button className="btn btn--sm btn--primary" onClick={exportCut} disabled={exporting || !shots.some((s) => s.video?.status === "done")}>
          {exporting ? <span className="spinner" /> : <Icon name="download" size={14} />} Exportar MP4
        </button>
      </Topbar>
      <div className="page">
        <div className="page__inner" style={{ maxWidth: 1180 }}>
          {!shots.length ? (
            <div className="empty">
              <b>No hay planos</b>
              Crea los planos en el Storyboard.
            </div>
          ) : (
            <div className="split" style={{ gridTemplateColumns: "1fr 340px" }}>
              <div className="stack">
                <div className="frame" style={{ height: "auto", width: "100%", aspectRatio: project.settings.aspect.replace(":", " / ") }}>
                  {cut ? (
                    <video src={mediaUrl(cut)} controls autoPlay />
                  ) : hasVideo ? (
                    <video ref={video} key={shot.video!.mediaId} src={mediaUrl(shot.video!.mediaId)} controls={!playing} onEnded={() => (playing && i < shots.length - 1 ? setI(i + 1) : setPlaying(false))} />
                  ) : shot?.keyframe?.mediaId ? (
                    <img src={mediaUrl(shot.keyframe.mediaId)} alt={shot.title} />
                  ) : (
                    <div className="frame__empty">Plano sin fotograma</div>
                  )}
                  {!cut && (
                    <div className="frame__status">
                      <span className="badge" style={{ background: "rgb(0 0 0 / .55)" }}>
                        {String(i + 1).padStart(2, "0")} · {shot?.title}
                      </span>
                      {!hasVideo && <span className="badge badge--warn" style={{ background: "rgb(0 0 0 / .55)" }}>fotograma fijo</span>}
                    </div>
                  )}
                </div>
                <div className="row">
                  {cut ? (
                    <>
                      <a className="btn" href={mediaUrl(cut)} download={`${project.name}.mp4`}>
                        <Icon name="download" size={14} /> Descargar
                      </a>
                      <button className="btn btn--ghost" onClick={() => setCut(null)}>
                        Volver a la secuencia
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className="btn btn--primary"
                        onClick={() => {
                          if (!playing && i === shots.length - 1) setI(0);
                          setPlaying(!playing);
                          if (playing) video.current?.pause();
                        }}
                      >
                        <Icon name={playing ? "pause" : "play"} size={14} /> {playing ? "Pausa" : "Reproducir secuencia"}
                      </button>
                      <span className="hint mono">{total}s en total</span>
                    </>
                  )}
                </div>
              </div>
              <div className="card">
                <div className="card__head">
                  <h3>Planos</h3>
                </div>
                <div style={{ display: "grid" }}>
                  {shots.map((s, k) => (
                    <button
                      key={s.id}
                      onClick={() => {
                        setCut(null);
                        setI(k);
                        setPlaying(false);
                      }}
                      className="row"
                      style={{ gap: 10, padding: "8px 12px", border: 0, borderBottom: "1px solid var(--line)", background: k === i ? "var(--raised)" : "transparent", textAlign: "left", cursor: "pointer" }}
                    >
                      <span style={{ width: 64, aspectRatio: "16/9", borderRadius: 4, overflow: "hidden", background: "var(--bg)", flex: "none" }}>
                        <Thumb id={s.keyframe?.mediaId} />
                      </span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <b style={{ fontSize: "var(--fs-s)", display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {k + 1}. {s.title}
                        </b>
                        <span className="hint mono">{s.duration}s · {s.video?.status === "done" ? s.video.model.split("/").pop() : "sin vídeo"}</span>
                      </span>
                      <StatusDot status={s.video?.status} />
                    </button>
                  ))}
                </div>
                <div className="card__body">
                  <Link className="btn btn--sm" href={`/p/${project.id}/storyboard`} onClick={() => shot && selectShot(shot.id)}>
                    Abrir este plano en el Storyboard
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
