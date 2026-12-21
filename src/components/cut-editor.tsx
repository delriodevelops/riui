"use client";
import { CinemaPlayer } from "./cinema-player";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { buildTimeline, EDIT_FPS, keyframeOf, timecode, videoOf, type TimelineChange, type TimelineEntry } from "@/lib/domain/timeline";
import { api, mediaUrl, posterUrl } from "./api";
import { Icon } from "./icons";
import { useProject } from "./project-context";
import { ShotThumbnail } from "./shot-thumbnail";
import { Topbar } from "./topbar";
import { useToast } from "./toast";

type Range = TimelineEntry["range"];
type Edit = { change: TimelineChange; reverse: TimelineChange };
const seconds = (frames: number) => Number((frames / EDIT_FPS).toFixed(3));
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function CutEditor() {
  const { project, selectedShotId, selectShot, saveTimeline } = useProject();
  const toast = useToast();
  const url = `/api/projects/${project.id}`;
  const sourceKey = project.shots.map(videoOf).filter(Boolean).sort().join(",");
  const [sources, setSources] = useState<{ key: string; frames?: Record<string, number>; error?: string }>();
  const [retry, setRetry] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [cut, setCut] = useState<string>();
  const [manualZoom, setZoom] = useState<number>();
  const [trackWidth, setTrackWidth] = useState(800);
  const zoom = manualZoom ?? Math.min(8, Math.max(1, project.shots.length * 64 / trackWidth));
  const [offset, setOffset] = useState(0);
  const [seek, setSeek] = useState({ offset: 0 });
  const [dragged, setDragged] = useState<string>();
  const [dropTarget, setDropTarget] = useState<{ id: string; side: "before" | "after" }>();
  const [trimDraft, setTrimDraft] = useState<Range>();
  const [history, setHistory] = useState<{ past: Edit[]; future: Edit[] }>({ past: [], future: [] });
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const activeClip = useRef<HTMLButtonElement>(null);
  const revealClip = useRef(true);
  const playOffset = useRef(0);
  const busy = useRef(false);
  const trimDrag = useRef<{ edge: "in" | "out"; x: number; framesPerPixel: number; original: Range } | null>(null);

  useEffect(() => {
    if (!sourceKey) return;
    let active = true;
    api<Record<string, number>>(`${url}/timeline`).then(
      (frames) => active && setSources({ key: sourceKey, frames }),
      (error: Error) => active && setSources({ key: sourceKey, error: error.message }),
    );
    return () => { active = false; };
  }, [sourceKey, url, retry]);

  const matchingSources = sources?.key === sourceKey ? sources : undefined;
  const ready = !sourceKey || !!matchingSources?.frames;
  const timeline = useMemo(() => buildTimeline(project, matchingSources?.frames ?? {}), [project, matchingSources]);
  useEffect(() => {
    if (!scroll.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setTrackWidth(entry.contentRect.width);
    });
    observer.observe(scroll.current);
    return () => observer.disconnect();
  }, [timeline.length]);
  const total = timeline.at(-1) ? timeline.at(-1)!.start + timeline.at(-1)!.duration : 0;
  const index = Math.max(0, timeline.findIndex(({ shot }) => shot.id === selectedShotId));
  const entry = timeline[index];
  const head = entry ? entry.start + clamp(offset, 0, entry.duration) : 0;
  const stillId = entry && keyframeOf(entry.shot);
  const locked = !ready || saving || exporting;

  function showOffset(value: number) {
    playOffset.current = value;
    setOffset(value);
  }

  function goTo(target: TimelineEntry, value = 0, reveal = true) {
    revealClip.current = reveal;
    setCut(undefined);
    selectShot(target.shot.id);
    showOffset(value);
    setSeek({ offset: value });
  }

  function stop() {
    video.current?.pause();
    setPlaying(false);
  }

  function scrub(frame: number, reveal = true) {
    const time = clamp(frame, 0, total);
    const target = timeline.find((item) => time < item.start + item.duration) ?? timeline.at(-1);
    if (!target) return;
    stop();
    goTo(target, time - target.start, reveal);
  }

  const sourceTime = entry && (entry.range.in + Math.min(seek.offset, entry.duration - 1)) / EDIT_FPS;
  useEffect(() => {
    const player = video.current;
    if (!player || sourceTime === undefined) return;
    const positionVideo = () => { player.currentTime = sourceTime; };
    if (player.readyState >= 1) positionVideo();
    else player.addEventListener("loadedmetadata", positionVideo, { once: true });
    return () => player.removeEventListener("loadedmetadata", positionVideo);
  }, [entry?.shot.id, entry?.mediaId, sourceTime, seek, cut]);

  useEffect(() => {
    if (!entry || !playing || cut) return;
    const player = video.current;
    const start = performance.now() - playOffset.current * 1000 / EDIT_FPS;
    let request = 0;
    let active = true;
    if (player) {
      player.play().catch(() => {
        if (!active) return;
        setPlaying(false);
        toast("No se pudo reproducir el vídeo del plano", "err");
      });
    }

    const update = (now: number) => {
      const current = player ? player.currentTime * EDIT_FPS - entry.range.in : (now - start) * EDIT_FPS / 1000;
      if ((!player || !player.seeking) && (current >= entry.duration || player?.ended)) {
        player?.pause();
        const next = timeline[index + 1];
        if (next) goTo(next);
        else {
          showOffset(entry.duration);
          setPlaying(false);
        }
        return;
      }
      if (!player?.seeking) showOffset(clamp(current, 0, entry.duration));
      request = requestAnimationFrame(update);
    };
    request = requestAnimationFrame(update);
    return () => {
      active = false;
      cancelAnimationFrame(request);
      player?.pause();
    };
  // The animation clock uses the selected clip and edit snapshot, and reads the offset from its ref.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cut, entry, index, playing, timeline, seek, toast]);

  useEffect(() => {
    const clip = activeClip.current;
    const viewport = scroll.current;
    if (!clip || !viewport || !revealClip.current) return;
    const bounds = viewport.getBoundingClientRect();
    const item = clip.getBoundingClientRect();
    if (item.left < bounds.left) viewport.scrollLeft += item.left - bounds.left;
    else if (item.right > bounds.right) viewport.scrollLeft += Math.min(item.right - bounds.right, item.left - bounds.left);
  }, [entry?.shot.id, index, zoom, trackWidth]);

  function togglePlay() {
    if (!entry || locked) return;
    if (playing) stop();
    else {
      if (head >= total) goTo(timeline[0]);
      setPlaying(true);
    }
  }

  async function save(change: TimelineChange, focusFrame?: number) {
    if (busy.current || locked) return false;
    const sourceFrame = entry ? entry.range.in + Math.floor(playOffset.current) : 0;
    busy.current = true;
    setSaving(true);
    stop();
    setCut(undefined);
    try {
      await saveTimeline(change);
      if ("range" in change && change.shotId === entry?.shot.id) {
        const range = change.range ?? { in: 0, out: entry.frames };
        const nextOffset = clamp(focusFrame ?? sourceFrame, range.in, range.out - 1) - range.in;
        showOffset(nextOffset);
        setSeek({ offset: nextOffset });
      }
      return true;
    } catch (error) {
      toast((error as Error).message, "err");
      setSeek({ offset: playOffset.current });
      return false;
    } finally {
      setTrimDraft(undefined);
      busy.current = false;
      setSaving(false);
    }
  }

  async function edit(change: TimelineChange, reverse: TimelineChange, focusFrame?: number) {
    revealClip.current = true;
    if (await save(change, focusFrame)) setHistory(({ past }) => ({ past: [...past, { change, reverse }], future: [] }));
  }

  async function undo() {
    const action = history.past.at(-1);
    if (action && await save(action.reverse)) setHistory(({ past, future }) => ({ past: past.slice(0, -1), future: [...future, action] }));
  }

  async function redo() {
    const action = history.future.at(-1);
    if (action && await save(action.change)) setHistory(({ past, future }) => ({ past: [...past, action], future: future.slice(0, -1) }));
  }

  useEffect(() => {
    const shortcuts = (event: KeyboardEvent) => {
      if (locked || cut || !entry || event.repeat) return;
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable], .drawer, [role=dialog], dialog")) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) void redo();
        else void undo();
      } else if (event.code === "Space" && (!target.closest("a, button") || target.closest(".cut-clip__body"))) {
        event.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  });

  function move(id: string, to: number) {
    const order = timeline.map(({ shot }) => shot.id);
    const from = order.indexOf(id);
    if (from < 0 || from === to || to < 0 || to >= order.length) return;
    order.splice(from, 1);
    order.splice(to, 0, id);
    void edit({ order }, { order: timeline.map(({ shot }) => shot.id) });
  }

  function saveTrim(range: Range | null, focusFrame?: number) {
    if (entry?.mediaId) {
      const clip = { shotId: entry.shot.id, mediaId: entry.mediaId };
      void edit({ ...clip, range }, { ...clip, range: { in: entry.range.in, out: entry.range.out } }, focusFrame);
    }
  }

  function trimAtHead(edge: "in" | "out") {
    if (!entry?.mediaId) return;
    const frame = entry.range.in + clamp(Math.floor(playOffset.current), 0, entry.duration - 1);
    const range = edge === "in" ? { in: frame, out: entry.range.out } : { in: entry.range.in, out: frame + 1 };
    if (range.in !== entry.range.in || range.out !== entry.range.out) saveTrim(range);
  }

  function beginTrim(event: PointerEvent<HTMLButtonElement>, edge: "in" | "out") {
    if (!entry || !track.current || locked || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    stop();
    setCut(undefined);
    trimDrag.current = { edge, x: event.clientX, original: entry.range, framesPerPixel: total / track.current.offsetWidth };
  }

  function draggedRange(x: number) {
    if (!entry || !trimDrag.current) return;
    const { edge, original, framesPerPixel } = trimDrag.current;
    const delta = Math.round((x - trimDrag.current.x) * framesPerPixel);
    return edge === "in"
      ? { in: clamp(original.in + delta, 0, original.out - 1), out: original.out }
      : { in: original.in, out: clamp(original.out + delta, original.in + 1, entry.frames) };
  }

  function previewTrim(event: PointerEvent<HTMLButtonElement>) {
    const range = draggedRange(event.clientX);
    if (!range) return;
    setTrimDraft(range);
    if (video.current && video.current.readyState >= 1) {
      video.current.currentTime = (trimDrag.current?.edge === "in" ? range.in : range.out - 1) / EDIT_FPS;
    }
  }

  function finishTrim(event?: PointerEvent<HTMLButtonElement>) {
    const range = event && draggedRange(event.clientX);
    const edge = trimDrag.current?.edge;
    trimDrag.current = null;
    setTrimDraft(undefined);
    if (range && entry && (range.in !== entry.range.in || range.out !== entry.range.out)) {
      saveTrim(range, edge === "in" ? range.in : range.out - 1);
    }
    else setSeek({ offset: playOffset.current });
  }

  async function exportCut() {
    if (locked || busy.current) return;
    busy.current = true;
    stop();
    setExporting(true);
    try {
      const result = await api<{ mediaId: string; missing: string[] }>(`${url}/export`, { body: {} });
      setCut(result.mediaId);
      toast(result.missing.length ? `MP4 listo. Planos en negro: ${result.missing.join(", ")}` : "Montaje listo", result.missing.length ? "info" : "ok");
    } catch (error) {
      toast((error as Error).message, "err");
    } finally {
      busy.current = false;
      setExporting(false);
    }
  }

  const tickSpacing = total * 54 / (trackWidth * zoom);
  const tickStep = [1, 2, 5, 10, 15, 30, 60, 120].map((n) => n * EDIT_FPS).find((n) => n >= tickSpacing) ?? Math.ceil(tickSpacing / (60 * EDIT_FPS)) * 60 * EDIT_FPS;
  const ticks = Array.from({ length: Math.ceil(total / tickStep) }, (_, n) => n * tickStep);
  const trimMarker = entry && trimDraft && (trimDrag.current?.edge === "in"
    ? entry.start + trimDraft.in - entry.range.in
    : entry.start + trimDraft.out - entry.range.in);

  return (
    <>
      <Topbar title="Montaje">
        <Link aria-label="Imprimir" title="Imprimir" className="btn btn--ghost btn--sm" href={`/p/${project.id}/print`} target="_blank"><Icon name="print" size={14} /> Imprimir</Link>
        <Button aria-label={exporting ? "Exportando…" : "Exportar MP4"} title="Exportar MP4" variant="primary" size="sm" onClick={exportCut} disabled={locked || !timeline.some(({ shot, mediaId }) => mediaId || keyframeOf(shot))}>
          {exporting ? <span className="spinner" /> : <Icon name="download" size={14} />} {exporting ? "Exportando…" : "Exportar MP4"}
        </Button>
      </Topbar>
      {!entry ? <div className="page"><div className="empty"><b>No hay planos</b><Link href={`/p/${project.id}/storyboard`}>Ir a Planos</Link></div></div> : (
        <div className="studio cut-editor" style={{ "--aspect": project.settings.aspect.replace(":", " / "), "--ar": Number(project.settings.aspect.split(":")[0]) / Number(project.settings.aspect.split(":")[1]) } as CSSProperties}>
          <section className="canvas" aria-label="Visor del montaje">
            <header className="shot-view__head">
              <div className="shot-view__identity">
                <div className="mono label">{cut ? "Exportación" : `Clip ${String(index + 1).padStart(2, "0")} / ${timeline.length}`}</div>
                <h2>{cut ? project.name : entry.shot.title}</h2>
              </div>
              {cut ? <a className="btn btn--sm" href={mediaUrl(cut)} download={`${project.name}.mp4`}>Descargar MP4</a>
                : <span className="label">{entry.mediaId ? "Vídeo" : stillId ? "Fotograma fijo" : "Plano en negro"}</span>}
            </header>
            <div className="canvas__stage shot-view__stage">
              <div className="frame">
                {cut ? <CinemaPlayer key={cut} title={project.name} src={mediaUrl(cut)!} />
                  : <>
                      {!entry.mediaId && (stillId ? <img src={posterUrl(stillId)} alt={entry.shot.title} /> : <div className="cut-empty-frame">Plano sin vídeo ni fotograma</div>)}
                      {timeline.slice(index, index + 2).filter((clip) => clip.mediaId).map((clip) => {
                        const active = clip.shot.id === entry.shot.id;
                        return <video key={`${clip.shot.id}:${clip.mediaId}`} ref={active ? video : undefined} src={mediaUrl(clip.mediaId)}
                          hidden={!active} muted={!active} poster={active && seek.offset === 0 ? posterUrl(clip.mediaId, clip.range.in) : undefined}
                          preload="auto" playsInline onError={active ? () => { stop(); toast("No se pudo cargar el vídeo del plano", "err"); } : undefined} />;
                      })}
                    </>}
              </div>
            </div>
            <div className="cut-transport">
              {cut ? <Button variant="default" size="sm" onClick={() => setCut(undefined)}>Volver al montaje</Button> : (
                <>
                  <Button variant="default" size="sm" onClick={togglePlay} disabled={locked}><Icon name={playing ? "pause" : "play"} size={14} /> {playing ? "Pausa" : "Reproducir"}</Button>
                  <div className="row cut-frame-steps">
                    <Button variant="default" size="sm" className="btn--icon" title="Fotograma anterior" aria-label="Fotograma anterior" disabled={locked || head <= 0} onClick={() => scrub(Math.floor(head) - 1)}>−1</Button>
                    <Button variant="default" size="sm" className="btn--icon" title="Fotograma siguiente" aria-label="Fotograma siguiente" disabled={locked || head >= total} onClick={() => scrub(Math.floor(head) + 1)}>+1</Button>
                  </div>
                  <InputControl type="range" min={0} max={total} value={Math.floor(head)} aria-label="Posición en el montaje" disabled={locked} onChange={(e) => scrub(Number(e.target.value))} />
                  <span className="mono">{timecode(head, true)} / {timecode(total, true)}</span>
                </>
              )}
            </div>
          </section>
          <aside className="inspector" aria-label="Edición del clip">
            <div className="inspector__scroll">
              <header className="inspector__head">
                <span className="label">Clip seleccionado</span>
                <h2>{entry.shot.title}</h2>
                <span className="muted mono">{timecode(entry.start, true)} – {timecode(entry.start + entry.duration, true)}</span>
              </header>
              <div className="inspector__main">
                <div className="row cut-actions">
                  <Button variant="default" size="sm" disabled={locked || index === 0} onClick={() => move(entry.shot.id, index - 1)}>← Adelantar</Button>
                  <Button variant="default" size="sm" disabled={locked || index === timeline.length - 1} onClick={() => move(entry.shot.id, index + 1)}>Atrasar →</Button>
                </div>
                {entry.mediaId ? <TrimForm key={`${entry.shot.id}:${entry.mediaId}:${entry.range.in}:${entry.range.out}`} entry={entry} draft={trimDraft} disabled={locked || !!cut} onSave={saveTrim} onMark={trimAtHead} />
                  : <p className="hint">{stillId ? "El fotograma se mantiene durante la duración fijada en Planos." : "Añade un vídeo o un fotograma en Planos para cubrir este tramo."}</p>}
                <Link className="btn btn--ghost btn--sm cut-open-shot" href={`/p/${project.id}/storyboard?shot=${entry.shot.id}`}>Abrir en Planos <Icon name="chevron" size={12} /></Link>
                {saving && <span className="row label" role="status"><span className="spinner" /> Guardando…</span>}
              </div>
            </div>
          </aside>
          <section className="timeline cut-timeline" aria-label="Timeline de montaje">
            <header className="timeline__head">
              <b>Línea de tiempo</b>
              <span className="mono muted">{timecode(total, true)}</span>
              <Button variant="ghost" size="sm" title="Ctrl+Z" disabled={locked || !history.past.length} onClick={undo}>Deshacer</Button>
              <Button variant="ghost" size="sm" title="Ctrl+Mayús+Z" disabled={locked || !history.future.length} onClick={redo}>Rehacer</Button>
              <span className="spacer" />
              <label className="cut-zoom label">Zoom <InputControl type="range" min={1} max={8} step={0.25} value={zoom} onChange={(e) => { revealClip.current = true; setZoom(Number(e.target.value)); }} /></label>
              <Button variant="ghost" size="sm" disabled={zoom === 1} onClick={() => { revealClip.current = true; setZoom(1); }}>Ajustar</Button>
            </header>
            {!ready && <div className="cut-timeline__status" role="status">
              {matchingSources?.error ? <>{matchingSources.error} <Button variant="default" size="sm" onClick={() => { setSources(undefined); setRetry(retry + 1); }}>Reintentar</Button></>
                : <><span className="spinner" /> Leyendo los vídeos…</>}
            </div>}
            <div className="cut-scroll" ref={scroll}>
              <div className="cut-track" style={{ width: `${zoom * 100}%` }} ref={track}>
                <div className="cut-ruler" aria-hidden="true" onPointerDown={(e) => {
                  if (locked || e.button !== 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const rect = e.currentTarget.getBoundingClientRect();
                  scrub(Math.round((e.clientX - rect.left) / rect.width * total), false);
                }} onPointerMove={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  scrub(Math.round((e.clientX - rect.left) / rect.width * total), false);
                }}>
                  {ticks.map((tick) => <span className="mono" key={tick} style={{ left: `${tick / total * 100}%` }}>{timecode(tick)}</span>)}
                </div>
                <div className="cut-clips">
                  {timeline.map((clip, k) => {
                    const selected = clip.shot.id === entry.shot.id;
                    return (
                      <div key={clip.shot.id} className="cut-clip" data-selected={selected} data-drop={dropTarget?.id === clip.shot.id ? dropTarget.side : undefined}
                        style={{ width: `${clip.duration / total * 100}%` }}
                        onDragOver={(e) => {
                          if (locked || !dragged || dragged === clip.shot.id) return;
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const side = e.clientX < rect.left + rect.width / 2 ? "before" : "after";
                          setDropTarget((previous) => previous?.id === clip.shot.id && previous.side === side ? previous : { id: clip.shot.id, side });
                        }}
                        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(undefined); }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (dragged && dropTarget?.id === clip.shot.id) {
                            const from = timeline.findIndex(({ shot }) => shot.id === dragged);
                            move(dragged, k + Number(dropTarget.side === "after") - Number(from < k));
                          }
                          setDragged(undefined);
                          setDropTarget(undefined);
                        }}>
                        <Button className="cut-clip__body" ref={selected ? activeClip : undefined} aria-current={selected}
                          aria-label={`Clip ${k + 1}, ${clip.shot.title}, ${seconds(clip.duration)} segundos`}
                          title={`${clip.shot.title} · ${timecode(clip.start, true)}`}
                          onClick={(e) => {
                            stop();
                            const rect = e.currentTarget.getBoundingClientRect();
                            const frame = e.detail ? Math.round((e.clientX - rect.left) / rect.width * (clip.duration - 1)) : 0;
                            goTo(clip, clamp(frame, 0, clip.duration - 1));
                          }}
                          draggable={!locked} onDragStart={(e) => {
                            stop();
                            setDragged(clip.shot.id);
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", clip.shot.id);
                          }} onDragEnd={() => { setDragged(undefined); setDropTarget(undefined); }}>
                          <span className="cut-clip__thumb"><ShotThumbnail video={clip.mediaId} image={keyframeOf(clip.shot)} frame={clip.range.in} /></span>
                          <span className="cut-clip__title"><b className="mono">{String(k + 1).padStart(2, "0")}</b> {clip.shot.title}</span>
                        </Button>
                        {selected && clip.mediaId && !cut && (["in", "out"] as const).map((edge) => (
                          <Button key={edge} type="button" className={`cut-handle cut-handle--${edge}`} tabIndex={-1}
                            aria-label={edge === "in" ? "Arrastrar entrada del clip" : "Arrastrar salida del clip"} disabled={locked}
                            onPointerDown={(e) => beginTrim(e, edge)} onPointerMove={previewTrim}
                            onPointerUp={finishTrim} onPointerCancel={() => finishTrim()} />
                        ))}
                      </div>
                    );
                  })}
                </div>
                {!cut && <div className={`cut-playhead${trimDraft ? " cut-playhead--trim" : ""}`} aria-hidden="true" style={{ left: `${clamp(trimMarker ?? head, 0, total) / total * 100}%` }} />}
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function TrimForm({ entry, draft, disabled, onSave, onMark }: {
  entry: TimelineEntry; draft?: Range; disabled: boolean; onSave: (range: Range | null) => void; onMark: (edge: "in" | "out") => void;
}) {
  const [values, setValues] = useState({ in: String(seconds(entry.range.in)), out: String(seconds(entry.range.out)) });
  const range = { in: Math.round(Number(values.in) * EDIT_FPS), out: Math.round(Number(values.out) * EDIT_FPS) };
  const valid = values.in !== "" && values.out !== "" && range.in >= 0 && range.out <= entry.frames && range.in < range.out;
  const changed = range.in !== entry.range.in || range.out !== entry.range.out;
  const trimmed = entry.range.in > 0 || entry.range.out < entry.frames;
  return (
    <form className="cut-trim stack-s" onSubmit={(e) => { e.preventDefault(); if (valid && changed) onSave(range); }}>
      <div className="row"><b>Recorte</b><span className="spacer" /><span className="label mono">{seconds(entry.frames)} s de origen</span></div>
      <div className="grid2">
        {(["in", "out"] as const).map((edge) => (
          <label className="field" key={edge}>
            <span className="label">{edge === "in" ? "Entrada (s)" : "Salida (s)"}</span>
            <InputControl className="input mono" type="number" step="any" min={0} max={seconds(entry.frames)} disabled={disabled || !!draft}
              value={draft ? seconds(draft[edge]) : values[edge]}
              onChange={(e) => setValues({ ...values, [edge]: e.target.value })} />
          </label>
        ))}
      </div>
      <div className="label" aria-live="polite">
        {valid || draft ? `${seconds((draft ?? range).out - (draft ?? range).in)} s en el montaje` : "La salida debe quedar después de la entrada y dentro del clip."}
      </div>
      <div className="row cut-actions">
        <Button type="submit" variant="default" size="sm" disabled={disabled || !valid || !changed}>Aplicar recorte</Button>
        <Button type="button" variant="ghost" size="sm" disabled={disabled || !trimmed} onClick={() => onSave(null)}>Restablecer</Button>
      </div>
      <div className="row cut-actions">
        <Button type="button" variant="default" size="sm" disabled={disabled} onClick={() => onMark("in")}>Entrada aquí</Button>
        <Button type="button" variant="default" size="sm" disabled={disabled} onClick={() => onMark("out")}>Salida aquí</Button>
      </div>
    </form>
  );
}
