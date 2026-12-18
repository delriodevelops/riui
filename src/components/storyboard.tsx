"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Asset, Generation, Shot } from "@/lib/domain/types";
import { SHOT_SIZES } from "@/lib/domain/types";
import { IMAGE_MODELS, VIDEO_MODELS, estimateImageCost, estimateVideoCost, imageModel, videoModel } from "@/lib/providers/catalog";
import { buildContext, compileShotImage, compileShotVideo, type Compiled } from "@/lib/prompting";
import { api, mediaUrl, money, uploadFile } from "./api";
import { AssistantPanel, useAssistant } from "./assistant";
import { Icon } from "./icons";
import { useProject } from "./project-context";
import { useToast } from "./toast";
import { Copy, Field, Input, Issues, StatusDot, TextArea, Thumb } from "./ui";

type View = "keyframe" | "video";
type ShotPatch = Omit<Partial<Shot>, "editOf"> & { editOf?: string | null };
const running = (g?: Generation) => !!g && (g.status === "queued" || g.status === "running");
const aspectCss = (a: string) => (a === "2.35:1" ? "2.35 / 1" : a.replace(":", " / "));
const aspectNum = (a: string) => {
  const [w, h] = a.split(":").map(Number);
  return w && h ? w / h : 16 / 9;
};

/* ============================== Studio ============================== */

export function Studio() {
  const { project, selectedShotId, selectShot } = useProject();
  const a = useAssistant();
  const shot = project.shots.find((s) => s.id === selectedShotId) ?? null;
  const [view, setView] = useState<View>("keyframe");
  const [tab, setTab] = useState<"shot" | "prompt" | "assistant">("shot");

  useEffect(() => {
    if (a.open) setTab("assistant");
  }, [a.open]);
  useEffect(() => {
    if (tab !== "assistant" && a.open) a.setOpen(false);
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  // ←/→ move between shots when focus is not in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]")) return;
      const i = project.shots.findIndex((s) => s.id === selectedShotId);
      if (e.key === "ArrowRight" && i < project.shots.length - 1) selectShot(project.shots[i + 1].id);
      if (e.key === "ArrowLeft" && i > 0) selectShot(project.shots[i - 1].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [project.shots, selectedShotId, selectShot]);

  return (
    <div className="studio" style={{ "--aspect": aspectCss(project.settings.aspect), "--ar": aspectNum(project.settings.aspect) } as React.CSSProperties}>
      <Canvas shot={shot} view={view} setView={setView} openPrompt={() => setTab("prompt")} />
      <aside className="side" aria-label="Inspector">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === "shot"} onClick={() => setTab("shot")}>
            Plano
          </button>
          <button role="tab" aria-selected={tab === "prompt"} onClick={() => setTab("prompt")}>
            Prompt
          </button>
          <button role="tab" aria-selected={tab === "assistant"} onClick={() => setTab("assistant")}>
            <Icon name="sparkle" size={13} /> Asistente
          </button>
        </div>
        {tab === "assistant" ? (
          <AssistantPanel />
        ) : !shot ? (
          <div className="side__scroll section muted">Añade un plano en la timeline para empezar.</div>
        ) : tab === "shot" ? (
          <ShotForm key={shot.id} shot={shot} />
        ) : (
          <PromptPanel key={shot.id + view} shot={shot} view={view} setView={setView} />
        )}
      </aside>
      <Timeline />
    </div>
  );
}

/* ============================== Canvas ============================== */

function Canvas({ shot, view, setView, openPrompt }: { shot: Shot | null; view: View; setView: (v: View) => void; openPrompt: () => void }) {
  const { project, patchShot, selectShot } = useProject();
  const toast = useToast();
  const idx = shot ? project.shots.findIndex((s) => s.id === shot.id) : -1;
  const gen = shot ? (view === "keyframe" ? shot.keyframe : shot.video) : undefined;
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    if (!shot) return;
    try {
      const m = await uploadFile(file);
      await api(`/api/projects/${project.id}/shots/${shot.id}/media`, { body: { slot: view, mediaId: m.id } });
      toast("Archivo añadido al plano", "ok");
      location.reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };

  if (!shot)
    return (
      <section className="canvas">
        <div className="canvas__stage">
          <div className="empty" style={{ maxWidth: 420 }}>
            <b>Aún no hay planos</b>
            Crea el primero desde la timeline o pide al asistente que proponga entre 4 y 6 a partir del guion.
          </div>
        </div>
      </section>
    );

  return (
    <section className="canvas" aria-label="Lienzo">
      <div className="canvas__bar">
        <span className="shot-num">{String(idx + 1).padStart(2, "0")}</span>
        <h2>{shot.title}</h2>
        <span className="badge">{shot.size}</span>
        <span className="badge mono">{shot.duration}s</span>
        <span className="spacer" />
        <div className="seg" role="group" aria-label="Qué ver">
          <button aria-pressed={view === "keyframe"} onClick={() => setView("keyframe")}>
            <Icon name="image" size={13} /> Fotograma
          </button>
          <button aria-pressed={view === "video"} onClick={() => setView("video")}>
            <Icon name="video" size={13} /> Vídeo
          </button>
        </div>
        {view === "keyframe" && shot.keyframe?.status === "done" && (
          <button className={`btn btn--sm${shot.approved ? "" : " btn--primary"}`} onClick={() => patchShot(shot.id, { approved: !shot.approved })}>
            <Icon name="check" size={13} /> {shot.approved ? "Aprobado" : "Aprobar fotograma"}
          </button>
        )}
        <button className="btn btn--ghost btn--icon btn--sm" disabled={idx <= 0} onClick={() => selectShot(project.shots[idx - 1].id)} aria-label="Plano anterior" style={{ transform: "scaleX(-1)" }}>
          <Icon name="chevron" />
        </button>
        <button className="btn btn--ghost btn--icon btn--sm" disabled={idx >= project.shots.length - 1} onClick={() => selectShot(project.shots[idx + 1].id)} aria-label="Plano siguiente">
          <Icon name="chevron" />
        </button>
      </div>
      <div className="canvas__stage">
        <div className="frame">
          {gen?.mediaId && gen.status === "done" ? (
            view === "video" ? (
              <video key={gen.mediaId} src={mediaUrl(gen.mediaId)} controls loop playsInline poster={mediaUrl(shot.keyframe?.mediaId)} />
            ) : (
              <img src={mediaUrl(gen.mediaId)} alt={shot.title} />
            )
          ) : (
            <div className="frame__empty">
              <div>
                {view === "video" && !shot.keyframe?.mediaId ? (
                  <>
                    <b style={{ color: "var(--text)" }}>Primero el fotograma</b>
                    <span style={{ fontSize: "var(--fs-s)" }}>El vídeo se anima desde el fotograma aprobado del plano: así el lugar, la escala y los objetos no cambian.</span>
                    <button className="btn" onClick={() => setView("keyframe")}>
                      Ir al fotograma
                    </button>
                  </>
                ) : (
                  <>
                    <Icon name={view === "video" ? "video" : "image"} size={28} />
                    <span style={{ fontSize: "var(--fs-s)" }}>
                      {gen?.status === "failed" ? `Falló: ${gen.error ?? "error desconocido"}` : view === "video" ? "Este plano aún no tiene vídeo." : "Este plano aún no tiene fotograma."}
                    </span>
                    <div className="row">
                      <button className="btn btn--primary" onClick={openPrompt}>
                        <Icon name="sparkle" size={14} /> Revisar prompt y generar
                      </button>
                      <button className="btn" onClick={() => fileRef.current?.click()}>
                        <Icon name="upload" size={14} /> Subir
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
          {running(gen) && (
            <div className="frame__overlay">
              <div className="row">
                <span className="spinner" /> {gen!.status === "queued" ? "En cola…" : `Generando${gen!.progress ? ` · ${Math.round(gen!.progress)}%` : "…"}`}
              </div>
            </div>
          )}
          <div className="frame__status">
            {view === "keyframe" && shot.approved && <span className="badge badge--ok">aprobado</span>}
            {gen?.model && gen.status === "done" && <span className="badge">{gen.model.split("/").pop()}</span>}
          </div>
        </div>
        <input ref={fileRef} type="file" hidden accept={view === "video" ? "video/*" : "image/*"} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </div>
    </section>
  );
}

/* ============================== Shot form ============================== */

function ShotForm({ shot }: { shot: Shot }) {
  const { project, projectAssets, assetMap, patchShot, deleteShot, addShot } = useProject();
  const toast = useToast();
  const set = (patch: ShotPatch) => patchShot(shot.id, patch);
  const inShot = shot.assetIds.map((id) => assetMap[id]).filter(Boolean) as Asset[];
  const props = inShot.filter((a) => a.kind === "prop");
  const absent = projectAssets.filter((a) => a.kind === "character" && !shot.assetIds.includes(a.id));
  const speakers = inShot.filter((a) => a.kind === "character");
  const location = inShot.find((a) => a.kind === "location");
  const editable = project.shots.filter((s) => s.id !== shot.id && s.keyframe?.mediaId);
  const [busyLine, setBusyLine] = useState<number | null>(null);

  const toggleAsset = (id: string) => set({ assetIds: shot.assetIds.includes(id) ? shot.assetIds.filter((x) => x !== id) : [...shot.assetIds, id] });
  const setState = (id: string, v: string) => {
    const next = { ...shot.propStates };
    if (v.trim()) next[id] = v;
    else delete next[id];
    set({ propStates: next });
  };
  const setLine = (i: number, patch: Partial<Shot["dialogue"][number]>) => set({ dialogue: shot.dialogue.map((d, k) => (k === i ? { ...d, ...patch, ...(patch.line !== undefined ? { audioMediaId: undefined } : {}) } : d)) });
  const readLine = async (i: number) => {
    setBusyLine(i);
    try {
      await api(`/api/projects/${project.id}/shots/${shot.id}/line`, { body: { index: i } });
      location_reload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusyLine(null);
    }
  };

  return (
    <div className="side__scroll">
      <section className="section">
        <Field label="Título">
          <Input value={shot.title} onCommit={(title) => set({ title })} />
        </Field>
        <div className="grid2">
          <Field label="Tamaño">
            <select className="select" value={shot.size} onChange={(e) => set({ size: e.target.value as Shot["size"] })}>
              {SHOT_SIZES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Duración (s)">
            <Input type="number" min={1} max={60} value={shot.duration} onCommit={(v) => set({ duration: Math.max(1, Math.min(60, Math.round(Number(v) || 5))) })} />
          </Field>
        </div>
        <Field label="Descripción del guion" hint="En tu idioma. Para ti: no entra en los prompts.">
          <TextArea value={shot.description} onCommit={(description) => set({ description })} />
        </Field>
        <Field label="Acción visible" aside={<span className="badge">inglés</span>} hint="Lo que se ve, en orden. Sin gestos finos de dedos. Es lo que el modelo convierte en imagen.">
          <TextArea value={shot.action} onCommit={(action) => set({ action })} rows={3} placeholder="She stands under the clock, then turns her head toward the train doors…" />
        </Field>
        <div className="grid2">
          <Field label="Cámara" hint="Posición, altura, distancia, movimiento.">
            <TextArea value={shot.camera} onCommit={(camera) => set({ camera })} placeholder="Locked-off at eye level, 4 m away" />
          </Field>
          <Field label="Lente" hint="Grados de campo (mm).">
            <Input value={shot.lens} onCommit={(lens) => set({ lens })} placeholder="47° (50mm)" />
          </Field>
        </div>
      </section>

      <section className="section">
        <header>
          <h3>En el plano</h3>
          <span className="spacer" />
          <span className="hint">El orden fija @image1, @image2…</span>
        </header>
        {projectAssets.length === 0 ? (
          <span className="hint">El proyecto no tiene assets todavía. Créalos en Assets.</span>
        ) : (
          <div className="chips">
            {projectAssets.map((a) => (
              <button key={a.id} className="chip" aria-pressed={shot.assetIds.includes(a.id)} onClick={() => toggleAsset(a.id)}>
                <span className="chip__thumb">
                  <Thumb id={a.refs[0]?.mediaId} fallback={a.name[0]} />
                </span>
                {a.name}
              </button>
            ))}
          </div>
        )}
        {location && location.refs.some((r) => r.role === "reverse") && (
          <div className="row">
            <span className="label">Vista</span>
            <div className="seg">
              <button aria-pressed={shot.view !== "reverse"} onClick={() => set({ view: "master" })}>
                Principal
              </button>
              <button aria-pressed={shot.view === "reverse"} onClick={() => set({ view: "reverse" })}>
                Contraplano
              </button>
            </div>
          </div>
        )}
      </section>

      {(props.length > 0 || absent.length > 0) && (
        <section className="section">
          <header>
            <h3>Estado y posición</h3>
          </header>
          <span className="hint">Dónde está cada objeto en este plano y dónde están los personajes que no salen. Anclado al lugar, nunca «a su derecha».</span>
          {props.map((p) => (
            <Field key={p.id} label={p.name}>
              <Input value={shot.propStates[p.id] ?? ""} onCommit={(v) => setState(p.id, v)} placeholder="standing upright between her and the platform edge" />
            </Field>
          ))}
          {absent.map((c) => (
            <Field key={c.id} label={`${c.name} (fuera de plano)`}>
              <Input value={shot.propStates[c.id] ?? ""} onCommit={(v) => setState(c.id, v)} placeholder="inside the train, unseen" />
            </Field>
          ))}
        </section>
      )}

      <section className="section">
        <header>
          <h3>Diálogo</h3>
          <span className="spacer" />
          <button className="btn btn--ghost btn--sm" disabled={!speakers.length} onClick={() => set({ dialogue: [...shot.dialogue, { assetId: speakers[0].id, line: "" }] })}>
            <Icon name="plus" size={13} /> Frase
          </button>
        </header>
        {shot.dialogue.length === 0 ? (
          <span className="hint">Nadie habla: el prompt lo dirá así.</span>
        ) : (
          shot.dialogue.map((d, i) => (
            <div key={i} className="stack-s" style={{ padding: 10, border: "1px solid var(--line)", borderRadius: "var(--r-s)" }}>
              <div className="row">
                <select className="select" style={{ height: 28, padding: "2px 28px 2px 8px" }} value={d.assetId} onChange={(e) => setLine(i, { assetId: e.target.value })}>
                  {speakers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <span className="spacer" />
                {d.audioMediaId && <audio src={mediaUrl(d.audioMediaId)} controls style={{ height: 28, width: 150 }} />}
                <button className="btn btn--sm" onClick={() => readLine(i)} disabled={!d.line.trim() || busyLine !== null} title="Leer la frase con la voz del personaje (ElevenLabs)">
                  {busyLine === i ? <span className="spinner" /> : <Icon name="mic" size={13} />} {d.audioMediaId ? "Repetir" : "Voz"}
                </button>
                <button className="btn btn--ghost btn--icon btn--sm" onClick={() => set({ dialogue: shot.dialogue.filter((_, k) => k !== i) })} aria-label="Quitar frase">
                  <Icon name="trash" size={13} />
                </button>
              </div>
              <Input value={d.line} onCommit={(line) => setLine(i, { line })} placeholder="La frase, en su idioma" />
              <Input value={d.delivery ?? ""} onCommit={(delivery) => setLine(i, { delivery })} placeholder="Delivery in English: quietly, without looking up" />
            </div>
          ))
        )}
      </section>

      <section className="section">
        <Field label="Construir como edición de" hint="Target / Change / Protected sobre el fotograma de otro plano: el lugar queda idéntico al píxel.">
          <select className="select" value={shot.editOf ?? ""} onChange={(e) => set({ editOf: e.target.value || null })}>
            <option value="">— Fotograma nuevo —</option>
            {editable.map((s) => (
              <option key={s.id} value={s.id}>
                {project.shots.indexOf(s) + 1}. {s.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label={shot.editOf ? "Qué cambia (CHANGE)" : "Notas para el modelo"} aside={<span className="badge">inglés</span>}>
          <TextArea value={shot.notes} onCommit={(notes) => set({ notes })} />
        </Field>
      </section>

      <section className="section">
        <div className="row">
          <button className="btn btn--sm" onClick={() => addShot({ duplicateOf: shot.id, afterId: shot.id })}>
            <Icon name="copy" size={13} /> Duplicar
          </button>
          <span className="spacer" />
          <button className="btn btn--sm btn--danger" onClick={() => confirm(`¿Borrar «${shot.title}»?`) && deleteShot(shot.id)}>
            <Icon name="trash" size={13} /> Borrar plano
          </button>
        </div>
      </section>
    </div>
  );
}

// Dialogue audio is attached server-side; a reload picks it up.
const location_reload = () => window.location.reload();

/* ============================== Prompt panel ============================== */

function PromptPanel({ shot, view, setView }: { shot: Shot; view: View; setView: (v: View) => void }) {
  const { project, assetMap, generateShot, patchShot } = useProject();
  const [model, setModel] = useState(view === "keyframe" ? project.settings.imageModel : project.settings.videoModel);
  const [override, setOverride] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const compiled: Compiled | { error: string } = useMemo(() => {
    try {
      const ctx = buildContext(project, assetMap, shot);
      return view === "keyframe" ? compileShotImage(ctx, model) : compileShotVideo(ctx, model);
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [project, assetMap, shot, view, model]);

  const models = view === "keyframe" ? IMAGE_MODELS : VIDEO_MODELS;
  const current = models.find((m) => m.id === model);
  const cost = view === "keyframe" ? (imageModel(model) ? estimateImageCost(imageModel(model)!) : null) : videoModel(model) ? estimateVideoCost(videoModel(model)!, shot.duration) : null;
  const gen = view === "keyframe" ? shot.keyframe : shot.video;
  const versions = view === "keyframe" ? shot.keyframeVersions : shot.videoVersions;

  if ("error" in compiled) return <div className="side__scroll section">{compiled.error}</div>;
  const blocking = compiled.issues.filter((i) => i.severity === "error" && i.rule !== "too-many-refs");
  const text = override ?? compiled.prompt;
  const limit = view === "video" ? videoModel(model)?.promptLimit : undefined;

  const go = async () => {
    setBusy(true);
    await generateShot(shot.id, view, { model, promptOverride: override ?? undefined });
    setBusy(false);
  };

  return (
    <div className="side__scroll">
      <section className="section">
        <div className="seg" style={{ justifySelf: "start" }}>
          <button aria-pressed={view === "keyframe"} onClick={() => setView("keyframe")}>
            <Icon name="image" size={13} /> Fotograma
          </button>
          <button aria-pressed={view === "video"} onClick={() => setView("video")}>
            <Icon name="video" size={13} /> Vídeo
          </button>
        </div>
        <Field label="Modelo" hint={current?.bestFor}>
          <select className="select" value={model} onChange={(e) => setModel(e.target.value)}>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="row">
          <span className="badge badge--accent">skill · {compiled.skill}</span>
          <span className="badge mono">
            {text.length.toLocaleString("es")}
            {limit ? ` / ${limit.toLocaleString("es")}` : ""} car.
          </span>
        </div>
      </section>

      <section className="section">
        <header>
          <h3>Buenas prácticas</h3>
          <span className="spacer" />
          {compiled.issues.length > 0 && <span className={`badge ${blocking.length ? "badge--err" : "badge--warn"}`}>{compiled.issues.length}</span>}
        </header>
        <Issues issues={compiled.issues} />
      </section>

      <section className="section">
        <header>
          <h3>{view === "keyframe" ? "Referencias" : "Fotograma de inicio y referencias"}</h3>
        </header>
        <div className="refs">
          {view === "video" && (
            <div className="ref">
              <div className="ref__img">
                <Thumb id={shot.keyframe?.mediaId} fallback="—" />
              </div>
              <span>inicio</span>
            </div>
          )}
          {compiled.refs.map((r, i) => (
            <div className="ref" key={r.mediaId + i} title={r.scope}>
              <div className="ref__img">
                <Thumb id={r.mediaId} />
              </div>
              <span>
                @image{i + 1} {r.assetId ? assetMap[r.assetId]?.name : "base"}
              </span>
            </div>
          ))}
          {compiled.refAudios.map((id, i) => (
            <div className="ref" key={id}>
              <div className="ref__img">
                <Icon name="mic" />
              </div>
              <span>@audio{i + 1}</span>
            </div>
          ))}
          {compiled.refVideos.map((id, i) => (
            <div className="ref" key={id}>
              <div className="ref__img">
                <Icon name="video" />
              </div>
              <span>@video{i + 1} voz</span>
            </div>
          ))}
          {compiled.refs.length === 0 && view === "keyframe" && <span className="hint">Sin referencias: el plano no usa assets con imagen.</span>}
        </div>
      </section>

      <section className="section">
        <header>
          <h3>Prompt</h3>
          <span className="spacer" />
          <Copy text={text} />
          {override === null ? (
            <button className="btn btn--ghost btn--sm" onClick={() => setOverride(compiled.prompt)}>
              <Icon name="edit" size={13} /> Editar
            </button>
          ) : (
            <button className="btn btn--ghost btn--sm" onClick={() => setOverride(null)}>
              <Icon name="refresh" size={13} /> Recompilar
            </button>
          )}
        </header>
        {override === null ? (
          <div className="prompt-box">
            <pre>{compiled.prompt}</pre>
          </div>
        ) : (
          <>
            <textarea className="textarea textarea--mono" rows={14} value={override} onChange={(e) => setOverride(e.target.value)} />
            <span className="hint">Editado a mano: se envía tal cual y deja de actualizarse con el plano.</span>
          </>
        )}
      </section>

      <section className="section">
        <button className="btn btn--primary btn--lg" disabled={busy || running(gen) || (blocking.length > 0 && override === null)} onClick={go}>
          {busy || running(gen) ? <span className="spinner" /> : <Icon name={view === "video" ? "video" : "image"} />}
          {running(gen) ? "Generando…" : `${gen?.mediaId ? "Regenerar" : "Generar"} ${view === "video" ? "vídeo" : "fotograma"}`}
          <span className="cost">{money(cost)}</span>
        </button>
        {blocking.length > 0 && override === null && <span className="hint">Corrige los errores marcados (o edita el prompt a mano) para poder generar.</span>}
        {view === "video" && project.settings.draft && <span className="hint">Modo borrador activo (Ajustes del proyecto): más barato, menos resolución.</span>}
      </section>

      {versions.length > 0 && (
        <section className="section">
          <header>
            <h3>Versiones</h3>
            <span className="spacer" />
            <span className="hint">{versions.length}</span>
          </header>
          <div className="versions">
            {versions.map((v) => (
              <button
                key={v.id}
                className="version"
                aria-pressed={gen?.id === v.id}
                title={`${v.model} · ${new Date(v.createdAt).toLocaleString("es")}`}
                onClick={async () => {
                  await api(`/api/projects/${project.id}/shots/${shot.id}/media`, { body: { slot: view, generationId: v.id } });
                  if (view === "keyframe") await patchShot(shot.id, { approved: false });
                  location_reload();
                }}
              >
                {v.kind === "video" ? <video src={mediaUrl(v.mediaId)} muted preload="metadata" /> : <img src={mediaUrl(v.mediaId)} alt="" />}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/* ============================== Timeline ============================== */

const PX_PER_SEC = 26;

function Timeline() {
  const { project, selectedShotId, selectShot, addShot, reorder } = useProject();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const total = project.shots.reduce((s, x) => s + x.duration, 0);
  const approved = project.shots.filter((s) => s.approved).length;
  const filmed = project.shots.filter((s) => s.video?.status === "done").length;

  const drop = (targetId: string) => {
    if (!drag || drag === targetId) return;
    const ids = project.shots.map((s) => s.id).filter((id) => id !== drag);
    ids.splice(ids.indexOf(targetId), 0, drag);
    reorder(ids);
  };

  return (
    <section className="timeline" aria-label="Timeline de planos">
      <div className="timeline__bar">
        <span className="label">Timeline</span>
        <span className="hint mono">
          {project.shots.length} planos · {total}s
        </span>
        <span className="spacer" />
        <span className="hint mono">
          fotogramas aprobados {approved}/{project.shots.length} · vídeos {filmed}/{project.shots.length}
        </span>
        <span className="hint">← → para moverte · arrastra para reordenar</span>
      </div>
      <div className="timeline__track">
        {project.shots.map((s, i) => (
          <button
            key={s.id}
            className={`clip${drag === s.id ? " is-dragging" : ""}${over === s.id && drag !== s.id ? " is-over" : ""}`}
            style={{ width: Math.max(96, s.duration * PX_PER_SEC) }}
            aria-current={s.id === selectedShotId}
            onClick={() => selectShot(s.id)}
            draggable
            onDragStart={(e) => {
              setDrag(s.id);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(s.id);
            }}
            onDragLeave={() => setOver((o) => (o === s.id ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              drop(s.id);
              setDrag(null);
              setOver(null);
            }}
            onDragEnd={() => {
              setDrag(null);
              setOver(null);
            }}
          >
            <div className="clip__thumb">
              <Thumb id={s.keyframe?.status === "done" ? s.keyframe.mediaId : undefined} />
              <div className="frame__status">
                <StatusDot status={s.keyframe?.status} />
                {s.approved && <span className="dot dot--ok" title="Fotograma aprobado" />}
                {s.video && <Icon name="video" size={11} />}
              </div>
            </div>
            <div className="clip__meta">
              <b>{String(i + 1).padStart(2, "0")}</b>
              <span>{s.title}</span>
              <em>{s.duration}s</em>
            </div>
          </button>
        ))}
        <button className="clip clip--add" onClick={() => addShot({ afterId: selectedShotId ?? undefined })} aria-label="Añadir plano">
          <Icon name="plus" size={18} />
        </button>
      </div>
    </section>
  );
}
