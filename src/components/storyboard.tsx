"use client";
import { CinemaPlayer } from "./cinema-player";
import { Button } from "@/components/ui/button";
import { InputControl, TextControl } from "@/components/ui/input";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Asset, Cut, Generation, ReviewFact, ReviewStatus, Shot, ShotRepair, ShotReview } from "@/lib/domain/types";
import { REVIEW_FACTS, SHOT_SIZES, chainedStartFrameOf } from "@/lib/domain/types";
import { aspectLabel } from "@/lib/domain/reference-aspects";
import { EDIT_FPS, keyframeOf, setOf, timecode, videoOf } from "@/lib/domain/timeline";
import { planClips } from "@/lib/domain/clip-plan";
import { IMAGE_MODELS, VIDEO_MODELS, estimateImageCost, estimateVideoCost, imageModel, videoModel } from "@/lib/providers/catalog";
import { blockingIssues, buildContext, compileShotEndImage, compileShotImage, compileShotRepair, compileShotSetImage, compileShotVideo, recommendShotImage, type Compiled } from "@/lib/prompting";
import { api, mediaUrl, money, posterUrl, uploadFile } from "./api";
import { Icon } from "./icons";
import { useProject } from "./project-context";
import { useAssistant } from "./assistant";
import { useToast } from "./toast";
import { Copy, Disclosure, Field, Input, Issues, Modal, NativeDisclosure, Picker, RefThumbs, TechFacts, TextArea, Thumb } from "./ui";
import { PromptOrigin } from "./prompt-trace";
import { MentionChips, MentionTextArea } from "./mentions";
import { SlugInput } from "./asset-editor";
import { findMentions } from "@/lib/domain/mentions";
import type { ShotQuote } from "@/lib/generation/service";
import { carryLegacyStates } from "@/lib/domain/continuity";
import { resolveLocationView } from "@/lib/domain/spatial";
import { setObjects } from "@/lib/domain/set-objects";
import { shotFreshness } from "@/lib/prompting/dependencies";
import { VisualAuditPanel } from "./visual-audit";
import { SpatialPlanPanel } from "./spatial-plan";
import { ShotScene3DPanel } from "./scene-3d";
import { TemporalAuditPanel } from "./temporal-audit";
import { imageFile, useFileDrop, videoFile } from "./drop";
import { ShotThumbnail } from "./shot-thumbnail";

/** set: the empty set from the shot's camera; keyframe: first frame; endframe: final frame; video. */
type View = "set" | "keyframe" | "endframe" | "video";
const stages = [
  { view: "set", name: "Decorado", empty: "Lugar sin reparto" },
  { view: "keyframe", name: "Fotograma inicial", empty: "Imagen fija del plano" },
  { view: "endframe", name: "Fotograma final", empty: "Último instante del plano" },
  { view: "video", name: "Clip", empty: "Vídeo del plano" },
] as const;
const genOf = (shot: Shot | null | undefined, view: View): Generation | undefined =>
  !shot ? undefined : view === "set" ? shot.set : view === "keyframe" ? shot.keyframe : view === "endframe" ? shot.endKeyframe : shot.video;
const candidateOf = (shot: Shot | null | undefined, view: View): Generation | undefined =>
  !shot ? undefined : view === "set" ? shot.setCandidate : view === "keyframe" ? shot.keyframeCandidate : view === "endframe" ? shot.endKeyframeCandidate : shot.videoCandidate;
const versionsOf = (shot: Shot | null | undefined, view: View): Generation[] =>
  !shot ? [] : view === "set" ? shot.setVersions ?? [] : view === "keyframe" ? shot.keyframeVersions : view === "endframe" ? shot.endKeyframeVersions ?? [] : shot.videoVersions;
type ShotPatch = Omit<Partial<Shot>, "editOf"> & { editOf?: string | null; review?: ShotReview };
type Section = "action" | "review" | "camera" | "cuts" | "positions" | "dialogue" | "notes" | "prompt";
const running = (g?: Generation) => !!g && (g.status === "queued" || g.status === "running");
const aspectCss = (a: string) => (a === "2.35:1" ? "2.35 / 1" : a.replace(":", " / "));
const aspectNum = (a: string) => {
  const [w, h] = a.split(":").map(Number);
  return w && h ? w / h : 16 / 9;
};
const pad = (n: number) => String(n).padStart(2, "0");
/** One-line summary for a folded section: short enough to stay readable in the inspector. */
const brief = (text: string | undefined, max = 52) => {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  return !clean ? "" : clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
};

/* ============================== Studio ============================== */

/**
 * The shot studio: the frame in the middle, the shot on the right, the
 * sequence below. One primary action at a time (generate what you are
 * looking at); everything advanced is folded.
 */
export function Studio() {
  const { project, selectedShotId, selectShot, assetMap } = useProject();
  const shot = project.shots.find((s) => s.id === selectedShotId) ?? null;
  const [choice, setChoice] = useState<{ shotId: string; view: View } | null>(null);
  const stageContext = useMemo(() => shot ? buildContext(project, assetMap, shot) : undefined, [project, assetMap, shot]);
  const prepareSet = shot && stageContext && !shot.editOf && !keyframeOf(shot) && !running(shot.keyframe) &&
    !stageContext.setMediaId && (setOf(shot) || setObjects(stageContext).length > 0);
  const view = shot && choice?.shotId === shot.id ? choice.view : shot && (videoOf(shot) || shot.fromKeyframe === false) ? "video" : prepareSet ? "set" : "keyframe";
  const setView = (view: View) => shot && setChoice({ shotId: shot.id, view });

  // Deep link from the to-do list or the gallery: /storyboard?shot=<id>
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const id = query.get("shot");
    const slot = stages.find((item) => item.view === query.get("view"));
    if (id) {
      selectShot(id);
      if (slot) setChoice({ shotId: id, view: slot.view });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [role=\"option\"], [contenteditable], dialog, [role=dialog], .drawer")) return;
      const i = project.shots.findIndex((s) => s.id === selectedShotId);
      if (e.key === "ArrowRight" && i < project.shots.length - 1) selectShot(project.shots[i + 1].id);
      if (e.key === "ArrowLeft" && i > 0) selectShot(project.shots[i - 1].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [project.shots, selectedShotId, selectShot]);

  return (
    <div className="studio" style={{ "--aspect": aspectCss(project.settings.aspect), "--ar": aspectNum(project.settings.aspect) } as React.CSSProperties}>
      <Canvas shot={shot} view={view} setView={setView} />
      <aside className="inspector" aria-label="Plano">
        {shot ? (
          <Inspector key={shot.id} shot={shot} view={view} />
        ) : (
          <div className="inspector__main" style={{ paddingTop: 24 }}>
            <p className="muted" style={{ margin: 0 }}>
              Sin planos todavía. Añade uno abajo o pide al asistente que los proponga desde el guion.
            </p>
          </div>
        )}
      </aside>
      <Timeline />
    </div>
  );
}

/* ============================== Canvas ============================== */

function Canvas({ shot, view, setView }: { shot: Shot | null; view: View; setView: (v: View) => void }) {
  const { project, patchShot, selectShot, reload, assetMap } = useProject();
  const siteContext = useMemo(() => shot ? buildContext(project, assetMap, shot) : undefined, [project, assetMap, shot]);
  const staged = siteContext && view === "set" ? setObjects(siteContext) : [];
  const sharedIndex = project.shots.findIndex(s => s.id === siteContext?.sharedSetShotId);
  const site = shot?.assetIds.map(id => assetMap[id]).find(a => a?.kind === "location");
  const siteRef = shot && site && staged.length ? resolveLocationView(project, shot, site).ref : undefined;
  const toast = useToast();
  const idx = shot ? project.shots.findIndex((s) => s.id === shot.id) : -1;
  const gen = genOf(shot, view);
  const stage = stages.find((item) => item.view === view)!;
  const candidate = candidateOf(shot, view);
  const activeJob = running(candidate) ? candidate : running(gen) ? gen : undefined;
  const versions = versionsOf(shot, view);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [comparison, setComparison] = useState<Generation>();

  const upload = async (file: File) => {
    if (!shot) return;
    setUploading(true);
    try {
      const m = await uploadFile(file);
      await api(`/api/projects/${project.id}/shots/${shot.id}/media`, { body: { slot: view, mediaId: m.id } });
      toast("Archivo añadido al plano", "ok");
      await reload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setUploading(false);
    }
  };
  const useVersion = async (v: Generation) => {
    if (!shot) return;
    try {
      await api(`/api/projects/${project.id}/shots/${shot.id}/media`, { body: { slot: view, generationId: v.id } });
      await reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };
  const drop = useFileDrop({
    disabled: uploading || running(gen),
    onFiles: (files) => {
      const wanted = files.find(view === "video" ? videoFile : imageFile) ?? files[0];
      if (wanted) {
        if (view === "video" && !videoFile(wanted)) { toast("Suelta un vídeo (mp4, mov, webm) en la vista de clip.", "err"); return; }
        if (view !== "video" && !imageFile(wanted)) { toast("Suelta una imagen en la vista de decorado o fotograma.", "err"); return; }
        void upload(wanted);
      }
    },
  });

  if (!shot)
    return (
      <section className="canvas">
        <div className="canvas__stage">
          <div className="empty" style={{ maxWidth: 380, background: "var(--bg)" }}>
            <b>Aún no hay planos</b>
            Añade un clip y elige si quieres trabajar con referencias o con fotogramas.
          </div>
        </div>
      </section>
    );

  const hasMedia = !!gen?.mediaId && gen.status === "done";
  return (
    <section className="canvas" aria-label="Lienzo">
      <header className="shot-view__head">
          <div className="shot-view__identity">
            <div className="mono label">Plano {pad(idx + 1)} / {pad(project.shots.length)} · {stage.name}</div>
            <h2>{shot.title}</h2>
          </div>
          <Button variant="default" size="sm" className="btn--icon" disabled={uploading || running(gen)} onClick={() => fileRef.current?.click()} aria-label={`Subir archivo · ${stage.name}`} title={`Subir archivo · ${stage.name}`}>
            {uploading ? <span className="spinner" /> : <Icon name="upload" size={14} />}
          </Button>
          <span className="spacer" />
          {view === "set" && shot.set?.status === "done" && (
            <Button variant="default" size="sm" aria-pressed={shot.setApproved !== false} onClick={() => patchShot(shot.id, { setApproved: shot.setApproved === false })}>
              <Icon name="check" size={13} /> {shot.setApproved === false ? "Aprobar decorado" : "Decorado aprobado"}
            </Button>
          )}
          {view === "keyframe" && shot.keyframe?.status === "done" && (
            <Button className={`btn btn--sm${shot.approved ? "" : " btn--primary"}`} onClick={() => patchShot(shot.id, { approved: !shot.approved })}>
              <Icon name="check" size={13} /> {shot.approved ? "Aprobado" : "Aprobar"}
            </Button>
          )}
          <div className="seg">
            <Button variant="custom" disabled={idx <= 0} onClick={() => selectShot(project.shots[idx - 1].id)} aria-label="Plano anterior" style={{ transform: "scaleX(-1)" }}>
              <Icon name="chevron" size={14} />
            </Button>
            <Button variant="custom" disabled={idx >= project.shots.length - 1} onClick={() => selectShot(project.shots[idx + 1].id)} aria-label="Plano siguiente">
              <Icon name="chevron" size={14} />
            </Button>
          </div>
      </header>
      <div className={`canvas__stage shot-view__stage${drop.over ? " is-over" : ""}`} {...drop.handlers}>
        <div className="frame">
          {drop.over && (
            <div className="frame__overlay">
              <div className="row"><Icon name="upload" size={15} /> Suelta aquí para sustituir · {stage.name.toLowerCase()}</div>
            </div>
          )}
          {hasMedia ? (
            view === "video" ? (
              <CinemaPlayer key={gen!.mediaId} title={shot.title} src={mediaUrl(gen!.mediaId)!} poster={posterUrl(gen!.mediaId)} />
            ) : (
              <img src={mediaUrl(gen!.mediaId)} alt={shot.title} />
            )
          ) : (
            <div className="frame__empty">
              <div>
                {gen?.status === "failed" ? (
                  <>
                    <b>No salió</b>
                    <span className="muted">{gen.error ?? "Error desconocido"}</span>
                  </>
                ) : (
                  <>
                    {sharedIndex >= 0 && view === "keyframe" ?
                      <img className="set-site-preview" src={mediaUrl(siteContext?.setMediaId)} alt="Decorado aprobado" />
                      : siteRef ? <img className="set-site-preview" src={mediaUrl(siteRef.mediaId)} alt={siteRef.role === "reverse" ? "Contraplano del lugar" : "Vista principal del lugar"} />
                      : <Icon name={view === "video" ? "video" : "image"} size={26} />}
                    <span className="muted">{sharedIndex >= 0 && view === "keyframe" ? `Se usará el decorado aprobado del plano ${sharedIndex + 1} con el encuadre de este plano.` : view === "set" ? staged.length
                      ? `Prepara el decorado con «${staged.map(a => a.name).join("», «")}» antes de añadir al reparto.`
                      : "Fija el lugar y el encuadre antes de añadir al reparto." : view === "endframe" ? "Sin fotograma final todavía." : view !== "video" ? "Sin fotograma todavía." : !chainedStartFrameOf(project, shot) ? "Sin fotograma: se animará solo con referencias y texto." : shot.approved || shot.chainFromPrevious ? "Listo para animar." : "Lo recomendado es aprobar antes el fotograma."}</span>
                  </>
                )}
              </div>
            </div>
          )}
          {activeJob && (
            <div className="frame__overlay">
              <div className="row">
                <span className="spinner" /> {activeJob.status === "queued" ? "En cola…" : `Generando${activeJob.progress ? ` · ${Math.round(activeJob.progress)}%` : "…"}`}
              </div>
            </div>
          )}
        </div>
        <InputControl ref={fileRef} type="file" hidden accept={view === "video" ? "video/*" : "image/*"} onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload(file);
        }} />
      </div>
      <div className="canvas__versions">
        {(versions.length > 1 || (candidate?.status === "done" && versions.length > 0)) && (
          <div className="versions" aria-label="Versiones">
            {versions.map((v) => (
              <Button key={v.id} className="version" aria-pressed={gen?.id === v.id} title={`${v.model} · ${new Date(v.createdAt).toLocaleString("es")}`} onClick={() => setComparison(v)}>
                {v.kind === "video" ? <video src={mediaUrl(v.mediaId)} muted preload="metadata" /> : <img src={mediaUrl(v.mediaId)} alt="" />}
              </Button>
            ))}
          </div>
        )}
      </div>
      <Modal open={!!comparison} title="Comparar versiones" onClose={() => setComparison(undefined)} footer={
        <Button variant="primary" disabled={!comparison || comparison.id === gen?.id} onClick={async () => {
          if (!comparison) return;
          await useVersion(comparison);
          setComparison(undefined);
        }}>Usar esta versión</Button>
      }>
        {comparison && <div className="version-compare">
          {[gen, comparison].map((version, index) => <div key={index} className="stack-s">
            <b>{index === 0 ? "En uso" : "Versión elegida"}</b>
            {version?.mediaId ? (version.kind === "video" ? <CinemaPlayer key={version.mediaId} title={"Comparación"} src={mediaUrl(version.mediaId)!} /> :
              <img src={mediaUrl(version.mediaId)} alt={index === 0 ? "Imagen en uso" : "Imagen elegida"} />) : <span className="hint">Sin imagen</span>}
          </div>)}
        </div>}
      </Modal>
      <div className="shot-materials" role="group" aria-label="Material del plano">
        {stages.map(({ view: slot, name, empty }) => {
          const item = genOf(shot, slot);
          const id = item?.status === "done" ? item.mediaId : undefined;
          const next = candidateOf(shot, slot);
          const status = next?.status === "done" ? "Nueva versión por revisar"
            : next?.status === "failed" ? "La nueva versión no salió"
            : running(item) ? "Generando…" : item?.status === "failed" ? "Error de generación"
            : !id ? `Pendiente · ${empty}` : slot === "keyframe" ? (shot.approved ? "Aprobado" : "Por aprobar")
            : slot === "endframe" ? "Fotograma final listo"
            : slot === "video" ? "Listo para reproducir" : shot.setApproved === false ? "Por revisar" : "Lugar sin reparto";
          return (
            <Button key={slot} className="shot-material" aria-pressed={view === slot} onClick={() => setView(slot)}>
              <span className="shot-material__thumb">
                <ShotThumbnail video={slot === "video" ? id : undefined} image={slot !== "video" ? id : undefined} />
              </span>
              <span><b>{name}</b><small>{status}</small></span>
            </Button>
          );
        })}
      </div>
    </section>
  );
}

/* ============================== Inspector ============================== */

function Inspector({ shot, view }: { shot: Shot; view: View }) {
  const { project, projectAssets, assetMap, patchShot, deleteShot, addShot, quoteShot, generateShot, mentionables } = useProject();
  const toast = useToast();
  const set = (patch: ShotPatch) => patchShot(shot.id, patch);
  /** Commit a text field; assets it @mentions join the shot, so the chips and the data agree. */
  const setText = (field: "action" | "camera" | "notes", value: string) => {
    const mentioned = findMentions(value)
      .map((slug) => mentionables.find((m) => m.slug === slug && m.kind !== "shot" && m.kind !== "resource"))
      .filter((m) => m && !shot.assetIds.includes(m.id))
      .map((m) => m!.id);
    set({ [field]: value, ...(mentioned.length ? { assetIds: [...shot.assetIds, ...mentioned] } : {}) });
  };
  const [panel, setPanel] = useState("shot");
  const inspectorScroll = useRef<HTMLDivElement>(null);
  function showPanel(next: string) {
    setPanel(next);
    if (inspectorScroll.current) inspectorScroll.current.scrollTop = 0;
  }
  const [open, setOpen] = useState<Section | null>(null);
  const toggle = (s: Section) => setOpen((o) => (o === s ? null : s));
  const [models, setModels] = useState<Partial<Record<View, string>>>({});
  const ctx = useMemo(() => buildContext(project, assetMap, shot), [project, assetMap, shot]);
  const recommendation = recommendShotImage(ctx, view === "set" ? "set" : view === "endframe" ? "endframe" : "keyframe");
  const model = models[view] ?? (view === "video" ? project.settings.videoModel : recommendation.model.id);
  const target = videoModel(models.video ?? project.settings.videoModel);
  const cuts = shot.cuts ?? [];
  const plan = target && planClips(cuts.length ? cuts.map(c => c.duration) : [shot.duration], target.minDuration, target.maxDuration);
  const [quote, setQuote] = useState<ShotQuote | null>(null);
  const [repair, setRepair] = useState<ShotRepair>();
  const activeRepair = view === "keyframe" && repair?.generationId === shot.keyframe?.id ? repair : undefined;
  const [override, setOverride] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setOverride(null), [view]);

  const idx = project.shots.findIndex((s) => s.id === shot.id);
  const inShot = shot.assetIds.map((id) => assetMap[id]).filter(Boolean) as Asset[];
  const props = inShot.filter((a) => a.kind === "prop");
  const absent = projectAssets.filter((a) => a.kind === "character" && !shot.assetIds.includes(a.id));
  const location = inShot.find((a) => a.kind === "location");

  const compiled: Compiled | { error: string } = useMemo(() => {
    try {
      if (activeRepair) return compileShotRepair(ctx, activeRepair, model);
      return view === "set" ? compileShotSetImage(ctx, model)
        : view === "keyframe" ? compileShotImage(ctx, model)
        : view === "endframe" ? compileShotEndImage(ctx, model)
        : compileShotVideo(ctx, model);
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [ctx, view, model, activeRepair]);

  const issues = "error" in compiled ? [] : compiled.issues;
  const blocking = blockingIssues(issues);
  const warnings = issues.filter((i) => i.severity !== "info" && !blocking.includes(i));
  const cost = view !== "video" ? (imageModel(model) ? estimateImageCost(imageModel(model)!) : null) : videoModel(model) ? estimateVideoCost(videoModel(model)!, shot.duration) : null;
  const gen = genOf(shot, view);
  const stale = shotFreshness(project, assetMap, shot, view, gen) === "stale";
  const pending = running(gen) || running(candidateOf(shot, view));
  const canGo = (!activeRepair || !!activeRepair.change.trim()) && !busy && !pending && !("error" in compiled) && (blocking.length === 0 || override !== null);

  const prepare = async (reuseExisting = false) => {
    setBusy(true);
    try {
      setQuote(await quoteShot(shot.id, view, {
        model, ...(activeRepair ? { repair: activeRepair } : { promptOverride: override ?? undefined }),
        ...(reuseExisting ? { reuseExisting: true } : {}),
      }));
    } catch (error) {
      toast((error as Error).message, "err");
    } finally {
      setBusy(false);
    }
  };
  const submit = async () => {
    if (!quote) return;
    setBusy(true);
    try {
      const ok = await generateShot(quote);
      if (ok) setQuote(null);
    } finally {
      setBusy(false);
    }
  };
  const toggleAsset = (id: string) => set({ assetIds: shot.assetIds.includes(id) ? shot.assetIds.filter((x) => x !== id) : [...shot.assetIds, id] });
  const setState = (id: string, v: string) => {
    const next = { ...shot.propStates };
    if (v.trim()) next[id] = v;
    else delete next[id];
    set({ propStates: next });
  };
  const setEnd = (id: string, v: string) => {
    const next = { ...(shot.endStates ?? {}) };
    if (v.trim()) next[id] = v;
    else delete next[id];
    set({ endStates: next });
  };
  const cast = inShot.filter((a) => a.kind === "character");
  const moving = [...cast, ...props];
  /** Where the previous shot left each one: what this shot starts from when it says nothing. */
  const prevEnds = carryLegacyStates(project, { ...shot, propStates: {} }, assetMap).propStates;
  const placed = [...moving, ...absent].filter((a) => (shot.propStates[a.id] ?? prevEnds[a.id])?.trim()).length;

  return (
    <>
      <div className="shot-switch" role="group" aria-label="Controles del plano">
        {([["shot", "board", "Plano"], ["space", "cube", "Escena 3D"], ["review", "shield", "Revisión"]] as const).map(([id, icon, label]) =>
          <button key={id} type="button" aria-pressed={panel === id} onClick={() => showPanel(id)}><Icon name={icon} size={15}/>{label}</button>
        )}
      </div>
      <p className="inspector__hint" role="note">
        {panel === "shot" ? "Qué ocurre, quién está y cómo se divide el clip."
          : panel === "space" ? "Dónde está cada uno y qué ve la cámara."
          : "Qué prompt se enviará y qué conviene revisar antes de generar."}
      </p>
      <div className="inspector__scroll" ref={inspectorScroll}>
        <div hidden={panel !== "shot"}>
        <div className="inspector__head">
          <div className="meta-row">
            <span className="mono">Plano {pad(idx + 1)}</span>
            <SlugInput value={shot.slug} onCommit={(slug) => set({ slug })} />
            <span className="spacer" />
            <Button variant="ghost" size="sm" className="btn--icon" onClick={() => addShot({ duplicateOf: shot.id, afterId: shot.id })} title="Duplicar plano" aria-label="Duplicar plano">
              <Icon name="copy" size={14} />
            </Button>
            <Button variant="ghost" size="sm" className="btn--icon" onClick={() => confirm(`¿Borrar «${shot.title}»?`) && deleteShot(shot.id)} title="Borrar plano" aria-label="Borrar plano">
              <Icon name="trash" size={14} />
            </Button>
          </div>
          <InputControl className="title-input" defaultValue={shot.title} key={shot.title} aria-label="Título del plano" onBlur={(e) => e.target.value.trim() && e.target.value !== shot.title && set({ title: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
          <div className="row">
            <Picker
              value={shot.size}
              onChange={(value) => set({ size: value as Shot["size"] })}
              label="Tamaño de plano"
              size="sm"
              options={SHOT_SIZES.map((s) => ({ value: s.id, label: s.label }))}
            />
            {cuts.length ? <span className="mono">{shot.duration} s</span> : <Picker
              value={String(shot.duration)}
              onChange={(value) => set({ duration: Number(value) })}
              label="Duración"
              size="sm"
              options={Array.from({ length: target?.maxDuration ?? 30 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} s` }))}
            />}
            {location && location.refs.some((r) => r.role === "reverse") && (
              <Picker
                value={shot.view === "reverse" ? "reverse" : "master"}
                onChange={(value) => set({ view: value as Shot["view"] })}
                label="Vista del lugar"
                size="sm"
                options={[
                  { value: "master", label: "Vista principal" },
                  { value: "reverse", label: "Contraplano" },
                ]}
              />
            )}
            {(project.bible.lightStates?.length ?? 0) > 1 && (
              <Picker
                value={project.bible.lightStates!.find((l) => l.name.toLowerCase() === shot.lightState?.toLowerCase())?.name ?? project.bible.lightStates![0].name}
                onChange={(value) => set({ lightState: value })}
                label="Luz del plano"
                size="sm"
                options={project.bible.lightStates!.map((l) => ({ value: l.name, label: `Luz: ${l.name}` }))}
              />
            )}
          </div>
        </div>

        <div className="inspector__main">
          <Field label="Qué ocurre" hint="Una frase: quién hace qué y dónde.">
            <TextArea value={shot.description} onCommit={(description) => set({ description })} rows={2} placeholder="Describe qué sucede en una frase." />
          </Field>
          <Disclosure icon="edit" title="Acción y puesta en escena" peek={shot.action ? brief(shot.action) : "Sin definir"} open={open === "action"} onToggle={() => toggle("action")}>
            <MentionTextArea value={shot.action} onCommit={(v) => setText("action", v)} items={mentionables} rows={4} ariaLabel="Qué se ve" placeholder="@elena stands under the clock, then turns her head toward the train doors…" />
            <MentionChips texts={[shot.action, shot.camera, shot.notes]} items={mentionables} />
            <span className="hint">En inglés y en orden. Escribe @ para llamar a un personaje, lugar, objeto, plano o material: entra con su apodo visual, nunca con su nombre.</span>
            {view === "keyframe" && (
              <>
                <Field label="Momento del fotograma">
                  <Picker
                    value={shot.stillBeat ?? "before"}
                    onChange={(value) => set({ stillBeat: value as Shot["stillBeat"] })}
                    label="Momento del fotograma"
                    size="sm"
                    options={[
                      { value: "before", label: "Al empezar" },
                      { value: "during", label: "Durante la acción" },
                      { value: "after", label: "Al terminar" },
                    ]}
                  />
                </Field>
                <Field label="Acción del fotograma" hint="En inglés. Describe el instante elegido si difiere del inicio.">
                  <TextArea value={shot.stillAction ?? ""} onCommit={(stillAction) => set({ stillAction })} rows={2} />
                </Field>
              </>
            )}
            {view === "endframe" && (
              <Field label="Acción del fotograma final" hint="En inglés. Dónde acaban las personas y los objetos al terminar la acción; es el punto de partida del plano siguiente si lo encadenas.">
                <MentionTextArea value={shot.endAction ?? ""} onCommit={(endAction) => set({ endAction })} items={mentionables} rows={2} ariaLabel="Acción del fotograma final" />
              </Field>
            )}
          </Disclosure>
          <div className="field">
            <span className="label">Reparto y objetos en el plano</span>
            {projectAssets.length === 0 ? (
              <span className="hint">Crea primero el reparto y los lugares.</span>
            ) : (
              <div className="chips">
                {projectAssets.map((a) => (
                  <Button key={a.id} className="chip" aria-pressed={shot.assetIds.includes(a.id)} onClick={() => toggleAsset(a.id)}>
                    <span className="chip__thumb">
                      <Thumb id={a.refs[0]?.mediaId} fallback={a.name[0]} />
                    </span>
                    {a.name}
                  </Button>
                ))}
              </div>
            )}
          </div>
        </div>

        <Disclosure icon="chat" title="Diálogo" peek={shot.dialogue.length ? `${shot.dialogue.length} frase${shot.dialogue.length > 1 ? "s" : ""}` : "Nadie habla"} open={open === "dialogue"} onToggle={() => toggle("dialogue")}>
          <Dialogue shot={shot} speakers={inShot.filter((a) => a.kind === "character")} set={set} />
        </Disclosure>

        <Disclosure
          icon="cut" title="Planos del clip"
          peek={shot.cuts?.length ? `${shot.cuts.length} planos · ${shot.duration} s` : "Un solo plano"}
          open={open === "cuts"}
          onToggle={() => toggle("cuts")}
        >
          <span className="hint">Cada corte suma su duración al clip. Mantén juntos los planos que comparten lugar, luz y reparto. <Link className="help-link" href="/guia#anden" target="_blank">Ver los dos ejemplos de EL ANDÉN</Link></span>
          {(shot.cuts ?? []).map((c, i) => {
            const setCut = (patch: Partial<Cut>) => set({ cuts: shot.cuts!.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
            return (
              <div key={i} className="stack-s" style={{ borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                <div className="row">
                  <span className="mono">Plano {i + 1}</span>
                  <Picker
                    value={c.size}
                    onChange={(value) => setCut({ size: value as Cut["size"] })}
                    label={`Tamaño del plano ${i + 1}`}
                    size="sm"
                    options={SHOT_SIZES.map((z) => ({ value: z.id, label: z.label }))}
                  />
                  <Input type="number" value={c.duration} min={0.5} max={30} step={0.5} onCommit={(v) => Number(v) > 0 && setCut({ duration: Number(v) })} />
                  <span className="spacer" />
                  <Button variant="ghost" size="sm" className="btn--icon" aria-label={`Quitar el plano ${i + 1}`} title="Quitar" onClick={() => set({ cuts: shot.cuts!.filter((_, j) => j !== i) })}>
                    <Icon name="trash" size={14} />
                  </Button>
                </div>
                <Field label="Cámara">
                  <MentionTextArea value={c.camera} onCommit={(v) => setCut({ camera: v })} items={mentionables} ariaLabel={`Cámara del plano ${i + 1}`} placeholder="Handheld, chest height, 2 m in front of them, walking backwards" />
                </Field>
                {location && (
            <>
              <Field label="Vista de referencia" hint={resolveLocationView(project, shot, location).verified?.name ?? "RIUI elige una vista compatible con la luz."}>
                <Picker
                  value={shot.cameraViewId ?? ""}
                  onChange={(value) => set({ cameraViewId: value || null })}
                  label="Vista de referencia"
                  options={[
                    { value: "", label: "Automática" },
                    ...(project.spatialViews ?? [])
                      .filter((item) => item.assetId === location.id && (item.verified || item.id === shot.cameraViewId))
                      .map((item) => ({ value: item.id, label: item.name })),
                  ]}
                />
              </Field>
              <Field label="Lado del eje">
                <Picker
                  value={shot.axisSide ?? ""}
                  onChange={(value) => set({ axisSide: (value || null) as Shot["axisSide"] })}
                  label="Lado del eje"
                  options={[
                    { value: "", label: "Sin fijar" },
                    { value: "A", label: "Lado A" },
                    { value: "B", label: "Lado B" },
                    { value: "on-axis", label: "Sobre el eje" },
                  ]}
                />
              </Field>
              {shot.axisSide && <Field label="Motivo del cambio de eje"><Input value={shot.axisReason ?? ""} onCommit={(axisReason) => set({ axisReason })} /></Field>}
            </>
          )}
          <Field label="Lente">
                  <Input value={c.lens ?? ""} placeholder={shot.lens || "35 mm"} onCommit={(lens) => setCut({ lens: lens.trim() || undefined })} />
                </Field>
                <Picker label="Movimiento en pantalla" size="sm" value={c.travel ?? "none"}
                  options={[{ value: "none", label: "Sin dirección fijada" }, { value: "right", label: "Izquierda → derecha" }, { value: "left", label: "Derecha → izquierda" }]}
                  onChange={v => setCut({ travel: v === "none" ? undefined : v === "right" ? "right" : "left" })} />
                {c.travel && <>
                  <Field label="Quién se mueve"><Input value={c.mover ?? ""} placeholder="the locomotive" onCommit={mover => setCut({ mover })} /></Field>
                  <Field label="Referencia fija"><Input value={c.landmark ?? ""} placeholder="the station columns" onCommit={landmark => setCut({ landmark })} /></Field>
                </>}
                <Field label="Qué pasa">
                  <MentionTextArea value={c.action} onCommit={(v) => setCut({ action: v })} items={mentionables} rows={3} ariaLabel={`Acción del plano ${i + 1}`} placeholder="@lucia laughs and at 1.5 s turns to @dani…" />
                </Field>
              </div>
            );
          })}
          <Button
            variant="default" size="sm"
            onClick={() => set({ cuts: [...(shot.cuts ?? []), { size: shot.size, camera: shot.cuts?.length ? "" : shot.camera, lens: shot.lens || undefined, duration: shot.cuts?.length ? 3 : shot.duration, action: shot.cuts?.length ? "" : shot.action }] })}
          >
            <Icon name="plus" size={13} /> Añadir plano al clip
          </Button>
        </Disclosure>

        </div>
        <div hidden={panel !== "space"}>
          <div className="direction-entry">
            <a className="btn btn--primary" target="_blank" rel="noreferrer" href={`/estudio?project=${project.id}&shot=${shot.id}`}><Icon name="cube" size={16}/> Abrir el Estudio 3D ↗</a>
            <p className="hint">Mueve a los personajes por el andén, coloca la cámara y ensaya la escena. Se abre en otra pestaña y no gasta nada.</p>
            <ol className="direction-steps">
              <li><b>Elige</b> a quien quieres mover.</li>
              <li><b>Coloca</b> tocando el suelo.</li>
              <li><b>Escribe</b> qué hace y reproduce.</li>
            </ol>
          </div>
        <Disclosure icon="camera" title="Cámara del plano" peek={brief([shot.camera, shot.lens].filter(Boolean).join(" · ")) || "Sin definir"} open={open === "camera"} onToggle={() => toggle("camera")}>
          <Field label="Posición y movimiento" hint="Altura, distancia en metros y si se mueve.">
            <MentionTextArea value={shot.camera} onCommit={(v) => setText("camera", v)} items={mentionables} placeholder="Locked-off at eye level, 4 m away" ariaLabel="Posición y movimiento" />
          </Field>
          <Field label="Lente">
            <Input value={shot.lens} onCommit={(lens) => set({ lens })} placeholder="47° (50mm)" />
          </Field>
        </Disclosure>

        {(moving.length > 0 || absent.length > 0) && (
          <Disclosure icon="move" title="Bloqueo de posiciones" peek={`${placed} de ${moving.length + absent.length}`} open={open === "positions"} onToggle={() => toggle("positions")}>
            <span className="hint">Anclado al lugar y en metros, nunca «a su derecha». Dónde acaba cada uno es donde empieza en el plano siguiente.</span>
            {ctx.continuity && moving.map((asset) => {
              const before = ctx.continuity?.before[asset.id];
              const after = ctx.continuity?.after[asset.id];
              if (!before && !after) return null;
              const format = (state: typeof before) => [
                state?.condition,
                state?.placement,
                state?.holder === null ? "Sin portador" : state?.holder && assetMap[state.holder]?.name,
                state?.location && assetMap[state.location]?.name,
                state?.presence === "absent" && "Ausente",
              ].filter(Boolean).join(" · ") || "Indeterminado";
              return <div key={asset.id} className="hint"><b>{asset.name}</b> · Antes {format(before)} → Después {format(after)}</div>;
            })}
            {moving.filter((asset) => project.visualVariants?.some((variant) => variant.assetId === asset.id)).map((asset) => {
              const event = shot.stateEvents?.findLast((entry) => entry.entityId === asset.id && entry.field === "appearance" && entry.beat === "before");
              const inherited = ctx.continuity?.before[asset.id]?.appearance;
              const options = project.visualVariants?.filter((entry) => entry.assetId === asset.id) ?? [];
              return <Field key={asset.id} label={"Aspecto de " + asset.name}>
                <Picker
                  value={event?.next ?? (event ? "canonical" : "inherit")}
                  onChange={(value) => {
                    const previous = (shot.stateEvents ?? []).filter((entry) => !(entry.entityId === asset.id && entry.field === "appearance" && entry.beat === "before"));
                    set({ stateEvents: value === "inherit" ? previous : [...previous, {
                      entityId: asset.id, field: "appearance", beat: "before", next: value === "canonical" ? null : value,
                      evidence: "Decisión de apariencia en el plano «" + shot.title + "».",
                    }] });
                  }}
                  label={"Aspecto de " + asset.name}
                  options={[
                    { value: "inherit", label: `Heredar ${options.find((entry) => entry.id === inherited)?.name ?? "aspecto anterior"}` },
                    { value: "canonical", label: "Volver a la referencia canónica" },
                    ...options.map((entry) => ({ value: entry.id, label: `${entry.name}${entry.approved ? "" : " · por revisar"}` })),
                  ]}
                />
              </Field>;
            })}
            {moving.map((p) => (
              <div key={p.id} className="place-pair">
                <Field label={`${p.name}, al empezar`} hint={!shot.propStates[p.id]?.trim() && prevEnds[p.id] ? `Último estado conocido: ${prevEnds[p.id]}` : undefined}>
                  <Input value={shot.propStates[p.id] ?? ""} onCommit={(v) => setState(p.id, v)} placeholder={prevEnds[p.id] || (p.kind === "character" ? "on the canal side, 40 m from the start" : "standing upright between her and the platform edge")} />
                </Field>
                <Field label={`${p.name}, al acabar`}>
                  <Input value={shot.endStates?.[p.id] ?? ""} onCommit={(v) => setEnd(p.id, v)} placeholder={p.kind === "character" ? "on the canal side, 52 m from the start" : "where it is by the last frame"} />
                </Field>
                {p.kind === "prop" && (
                  <Field label="Posición en el decorado" hint="Indica qué superficie ocupa y qué queda tapado. Déjalo vacío si se añade con el reparto.">
                    <Input value={ctx.continuity?.before[p.id]?.placement ?? ""} placeholder={setObjects({ ...ctx, placementBeat: "before" }).some(a => a.id === p.id) ? "Decorado · concreta su posición" : "Se añade con el reparto"} onCommit={value => {
                      const events = (shot.stateEvents ?? []).filter(e => !(e.entityId === p.id && e.field === "placement" && e.beat === "before"));
                      set({ stateEvents: [...events, { entityId: p.id, field: "placement", beat: "before", next: value.trim() || null, evidence: "Indicación manual en Planos" }] });
                    }} />
                  </Field>
                )}
              </div>
            ))}
            {absent.map((c) => (
              <Field key={c.id} label={`${c.name}, fuera de plano`}>
                <Input value={shot.propStates[c.id] ?? ""} onCommit={(v) => setState(c.id, v)} placeholder="inside the train, unseen" />
              </Field>
            ))}
          </Disclosure>
        )}

        <SpatialPlanPanel key={"spatial-" + shot.id} shot={shot} assets={assetMap} />
        <ShotScene3DPanel key={"scene3d-" + shot.id} shot={shot} />
        </div>
        <div hidden={panel !== "review"}>
        <Disclosure
          icon="wand" title="Prompt y modelo"
          badge={issues.length > 0 ? <span className={`badge ${blocking.length ? "badge--err" : "badge--warn"}`}>{issues.length}</span> : undefined}
          peek={"error" in compiled ? compiled.error : `${compiled.skill} · ${compiled.refs.length + compiled.refVideos.length + compiled.refAudios.length} referencias`}
          open={open === "prompt"}
          onToggle={() => toggle("prompt")}
        >
          <div className="field">
            <span className="label">Modelo</span>
            <Picker
              value={model}
              onChange={(value) => setModels((m) => ({ ...m, [view]: value }))}
              label="Modelo"
              options={(view !== "video" ? IMAGE_MODELS : VIDEO_MODELS).map((m) => ({ value: m.id, label: m.label, hint: m.bestFor }))}
            />
          </div>
          {"error" in compiled ? (
            <span className="hint">{compiled.error}</span>
          ) : (
            <PromptDetail compiled={compiled} shot={shot} view={view} model={model} override={activeRepair ? null : override} setOverride={setOverride} readOnly={!!activeRepair} />
          )}
        </Disclosure>
        <Disclosure icon="script" title="Notas y referencias" peek={brief(shot.notes) || "Sin notas"} open={open === "notes"} onToggle={() => toggle("notes")}>
          <Field label="Partir del fotograma de otro plano" hint="Mismo lugar al píxel; solo cambia lo que digas.">
            <Picker
              value={shot.editOf ?? ""}
              onChange={(value) => set({ editOf: value || null })}
              label="Partir del fotograma de otro plano"
              options={[
                { value: "", label: "No, fotograma nuevo" },
                ...project.shots
                  .filter((s) => s.id !== shot.id && s.keyframe?.mediaId)
                  .map((s) => ({ value: s.id, label: `${pad(project.shots.indexOf(s) + 1)} · ${s.title}` })),
              ]}
            />
          </Field>
          <Field label={shot.editOf ? "Qué cambia" : "Notas para el modelo"} hint="En inglés. Con @ puedes traer un plano o material como referencia extra.">
            <MentionTextArea value={shot.notes} onCommit={(v) => setText("notes", v)} items={mentionables} ariaLabel={shot.editOf ? "Qué cambia" : "Notas para el modelo"} />
          </Field>
          {view === "keyframe" && shot.keyframe?.status === "done" && (
            activeRepair ? <div className="stack-s">
              <Field label="Objetivo del retoque"><Input value={activeRepair.target} onCommit={(target) => setRepair({ ...activeRepair, target })} /></Field>
              <Field label="Cambio localizado"><TextArea value={activeRepair.change} onCommit={(change) => setRepair({ ...activeRepair, change })} rows={2} /></Field>
              <Field label="Qué queda protegido"><TextArea value={activeRepair.protect ?? ""} onCommit={(protect) => setRepair({ ...activeRepair, protect })} rows={2} /></Field>
              <NativeDisclosure title="Corrección localizada con máscara" peek={activeRepair.mask ? `${Math.round(activeRepair.mask.width * 100)}% × ${Math.round(activeRepair.mask.height * 100)}% en (${Math.round(activeRepair.mask.x * 100)}%, ${Math.round(activeRepair.mask.y * 100)}%)` : "Opcional · solo modelos compatibles"} className="disc--inner">
                <div className="row">
                  {(["x", "y", "width", "height"] as const).map((key) => (
                    <Field key={key} label={{ x: "X %", y: "Y %", width: "Ancho %", height: "Alto %" }[key]}>
                      <InputControl className="input" type="number" min={0} max={100} value={activeRepair.mask ? Math.round(activeRepair.mask[key] * 100) : ""} onChange={(e) => {
                        const value = Number(e.target.value);
                        if (!Number.isFinite(value)) return;
                        const base = activeRepair.mask ?? { x: 25, y: 25, width: 50, height: 50 };
                        setRepair({ ...activeRepair, mask: { ...base, [key]: Math.min(1, Math.max(0, value / 100)) } });
                      }} />
                    </Field>
                  ))}
                </div>
                <span className="hint">Si el modelo no admite máscara, la cotización lo avisará antes de gastar. El resto del encuadre queda protegido.</span>
                {activeRepair.mask && <Button variant="default" size="sm" onClick={() => setRepair({ ...activeRepair, mask: undefined })}>Quitar máscara</Button>}
              </NativeDisclosure>
              <Button variant="default" size="sm" onClick={() => setRepair(undefined)}>Volver al plano completo</Button>
            </div> : <Button variant="default" size="sm" onClick={() => {
              if (shot.keyframe) {
                setRepair({ generationId: shot.keyframe.id, target: shot.action || shot.title, change: "" });
                setOverride(null);
              }
            }}>Retocar el fotograma actual</Button>
          )}
        </Disclosure>

        {view === "keyframe" && shot.keyframe?.status === "done" && (
          <FrameReview key={shot.keyframe.id} shot={shot} generationId={shot.keyframe.id} open={open === "review"} onToggle={() => toggle("review")}
            onChange={(review) => set({ review })} onRepair={(proposal) => { setRepair(proposal); setOverride(null); setOpen("notes"); }} />
        )}

        {view === "video" && shot.video?.status === "done" && shot.video.id && <TemporalAuditPanel key={"temporal-" + shot.id + shot.video.id} shot={shot} generationId={shot.video.id} />}

        </div>
      </div>

      <div className="inspector__foot">
        {stale && <p className="hint" role="status">Versión desactualizada. Cambió algún dato o referencia de este resultado.</p>}
        {(blocking.length > 0 && override === null) || warnings.length > 0 ? (
          <Button className="issue" style={{ border: 0, background: "none", padding: 0, cursor: "pointer", textAlign: "left" }} onClick={() => { showPanel("review"); setOpen("prompt"); }}>
            <span className={`dot ${blocking.length && override === null ? "dot--err" : "dot--warn"}`} />
            <span>
              {(blocking.length && override === null ? blocking : warnings)[0].message}{" "}
              {(blocking.length && override === null ? blocking : warnings).length > 1 && <span className="faint">y {(blocking.length && override === null ? blocking : warnings).length - 1} más</span>}
            </span>
          </Button>
        ) : null}
        <div className="stack-s">
          {view === "video" && target && <span className="hint">
            {!plan ? `Revisa los tiempos. Cada clip admite de ${target.minDuration} a ${target.maxDuration} s. Ajusta o divide la acción.`
              : plan.length > 1 ? `Divide en ${plan.length} clips de ${plan.join(" + ")} s para respetar el máximo de ${target.maxDuration} s. Si empalman, usa el final de uno como inicio del siguiente.`
              : cuts.length > 1 ? `Los ${cuts.length} planos caben por duración en un clip de ${plan[0]} s. Si mantienen lugar y luz, prueba solo con referencias.`
              : project.shots.length > 1 ? "Para un empalme exacto, usa el final del clip anterior como inicio. Ambos fotogramas son opcionales." : "Puedes empezar solo con referencias o fijar el encuadre inicial."}
          </span>}
          {view === "video" && shot.endKeyframe?.mediaId && <label className="hint"><InputControl type="checkbox" disabled={!target?.supportsEnd} checked={!!target?.supportsEnd && shot.useEndFrame !== false} onChange={e => set({ useEndFrame: e.target.checked })} /> {target?.supportsEnd ? "Usar fotograma final" : "Este modelo no admite fotograma final"}</label>}
          {view === "video" && (
            <Picker
              value={shot.fromKeyframe === false ? "refs" : shot.chainFromPrevious ? "chain" : "keyframe"}
              onChange={(value) => set({ fromKeyframe: value !== "refs", chainFromPrevious: value === "chain" })}
              label="Desde dónde se anima"
              size="sm"
              options={[
                { value: "keyframe", label: "Animar desde el fotograma inicial de este plano" },
                ...(idx > 0 ? [{ value: "chain", label: `Encadenar desde el fotograma final del plano ${pad(idx)}` }] : []),
                { value: "refs", label: "Sin fotograma inicial" },
              ]}
            />
          )}
          {view === "video" && shot.chainFromPrevious && idx > 0 && !project.shots[idx - 1].endKeyframe?.mediaId && (
            <span className="hint">Genera el fotograma final del plano {pad(idx)} para encadenar desde ahí.</span>
          )}
          {view === "video" && shot.fromKeyframe !== false && !shot.chainFromPrevious && !chainedStartFrameOf(project, shot) && <span className="hint">Sin imagen inicial adjunta. El clip usará las referencias disponibles y el texto.</span>}
          <span className="hint">{(view === "video" ? videoModel(model) : imageModel(model))?.label}{!models[view] && view !== "video" ? " · " + recommendation.reason : ""}</span>
          <Button variant="primary" size="lg" className="btn--block" disabled={!canGo} onClick={() => prepare(false)}>
            {busy || pending ? <span className="spinner" /> : <Icon name="sparkle" size={14} />}
            {pending ? "Generando" : activeRepair ? "Preparar retoque" : stale ? "Preparar nueva versión" : view === "video" ? "Preparar clip" : view === "set" ? "Preparar decorado" : view === "endframe" ? "Preparar fotograma final" : "Preparar fotograma"}
            <span className="cost">{money(cost)}</span>
          </Button>
        </div>
      </div>
      <Modal open={!!quote} title="Confirmar generación" onClose={() => !busy && setQuote(null)} footer={
        <Button variant="primary" disabled={busy || !quote} onClick={submit}>Confirmar · {money(quote?.cost ?? null)}</Button>
      }>
        {quote && <div className="stack-s">
          <p>{quote.title} · {quote.modelLabel} · {money(quote.cost)}</p>
          <p className="hint">{quote.refs.length} imágenes · {quote.refAudios.length} audios · {quote.refVideos.length} vídeos de referencia{quote.startFrame ? " · fotograma inicial" : ""}{quote.endFrame ? " · fotograma final" : ""}{quote.mask ? " · máscara localizada" : ""}</p>
          {quote.reuse && quote.cost !== 0 && <div className="row">
            <span className="hint">Ya existe una versión terminada con estos mismos datos.</span>
            <Button variant="default" size="sm" disabled={busy} onClick={() => prepare(true)}>Reutilizarla · 0 €</Button>
          </div>}
          {quote.reuse && quote.cost === 0 && <p className="hint">Se reutilizará la versión existente sin generar ni cobrar.</p>}
          <Issues issues={quote.issues} />
          <NativeDisclosure
            title="Prompt y referencias"
            peek={`${quote.modelLabel} · ${aspectLabel(project.settings.aspect)} · ${quote.refs.length} img.`}
            className="disc--box"
          >
            <TechFacts rows={[
              { label: "Modelo", value: quote.modelLabel },
              { label: "Proporción", value: aspectLabel(project.settings.aspect) },
              { label: "Referencias", value: `${quote.refs.length} · ${quote.refAudios.length} audio(s) · ${quote.refVideos.length} vídeo(s)` },
              { label: "Coste estimado", value: money(quote.cost) },
            ]} />
            <div className="field">
              <span className="label">Referencias adjuntas, en orden</span>
              <RefThumbs ids={quote.refs.map((ref) => ref.mediaId)} />
              {quote.refs.length > 0 && <ol>{quote.refs.map((ref, i) => <li key={i}><a href={mediaUrl(ref.mediaId)} target="_blank" rel="noreferrer">Imagen {i + 1}</a> · {ref.scope}</li>)}</ol>}
            </div>
            <div className="field">
              <span className="label">
                <span>Prompt cotizado</span>
                <Copy text={quote.prompt} />
              </span>
              <TextControl className="textarea textarea--mono" value={quote.prompt} readOnly rows={8} aria-label="Prompt cotizado" />
            </div>
          </NativeDisclosure>
        </div>}
      </Modal>
    </>
  );
}

const FACT_LABELS: Record<ReviewFact, string> = {
  identity: "Identidad y pelo", wardrobe: "Vestuario", place: "Lugar y puntos de referencia",
  light: "Luz", props: "Objetos y estado", position: "Posiciones y miradas", composition: "Encuadre y acción",
};

function FrameReview({ shot, generationId, open, onToggle, onChange, onRepair }: { shot: Shot; generationId: string; open: boolean; onToggle: () => void; onChange: (review: ShotReview) => void; onRepair: (repair: ShotRepair) => void }) {
  const review = shot.reviews?.[generationId] ?? { generationId, checks: {} };
  const failed = Object.values(review.checks).filter((value) => value === "fail").length;
  const reviewed = Object.keys(review.checks).length;
  return (
    <Disclosure icon="shield" title="Revisión de continuidad" peek={failed ? failed + " discrepancias" : reviewed + "/" + REVIEW_FACTS.length + " revisados"} open={open} onToggle={onToggle}>
      {REVIEW_FACTS.map((fact) => (
        <Field key={fact} label={FACT_LABELS[fact]}>
          <Picker
            value={review.checks[fact] ?? ""}
            onChange={(value) => {
              const checks = { ...review.checks };
              if (value) checks[fact] = value as ReviewStatus;
              else delete checks[fact];
              onChange({ ...review, checks });
            }}
            label={FACT_LABELS[fact]}
            size="sm"
            options={[
              { value: "", label: "Pendiente" },
              { value: "pass", label: "Correcto" },
              { value: "fail", label: "Discrepancia" },
              { value: "unknown", label: "Indeterminado" },
              { value: "not-visible", label: "Fuera de cuadro" },
            ]}
          />
        </Field>
      ))}
      <Field label="Evidencia u observación"><TextArea value={review.notes ?? ""} onCommit={(notes) => onChange({ ...review, notes })} rows={2} /></Field>
      <VisualAuditPanel shot={shot} generationId={generationId} onRepair={onRepair} />
    </Disclosure>
  );
}

function Dialogue({ shot, speakers, set }: { shot: Shot; speakers: Asset[]; set: (p: ShotPatch) => void }) {
  const { project, reload } = useProject();
  const toast = useToast();
  const [busy, setBusy] = useState<number | null>(null);
  const setLine = (i: number, patch: Partial<Shot["dialogue"][number]>) => set({ dialogue: shot.dialogue.map((d, k) => (k === i ? { ...d, ...patch, ...(patch.line !== undefined ? { audioMediaId: undefined } : {}) } : d)) });
  const fileRef = useRef<HTMLInputElement>(null);
  const pending = useRef(0);
  const read = async (i: number, file?: File) => {
    setBusy(i);
    try {
      const extra = file ? { mediaId: (await uploadFile(file)).id } : {};
      await api(`/api/projects/${project.id}/shots/${shot.id}/line`, { body: { index: i, ...extra } });
      await reload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      {shot.dialogue.map((d, i) => (
        <div key={i} className="stack-s">
          <div className="row">
            <Picker
              value={d.assetId}
              onChange={(value) => setLine(i, { assetId: value })}
              label="Quién habla"
              size="sm"
              options={speakers.map((s) => ({ value: s.id, label: s.name }))}
            />
            <span className="spacer" />
            <Button variant="default" size="sm" onClick={() => read(i)} disabled={!d.line.trim() || busy !== null} title="Leer con la voz del personaje">
              {busy === i ? <span className="spinner" /> : <Icon name="mic" size={13} />} {d.audioMediaId ? "Repetir voz" : "Voz"}
            </Button>
            <Button
              variant="ghost" size="sm" className="btn--icon"
              onClick={() => {
                pending.current = i;
                fileRef.current?.click();
              }}
              disabled={busy !== null}
              aria-label="Subir el audio de la frase"
              title="Audio hecho fuera, por ejemplo en ElevenLabs con la voz del personaje"
            >
              <Icon name="upload" size={13} />
            </Button>
            <Button variant="ghost" size="sm" className="btn--icon" onClick={() => set({ dialogue: shot.dialogue.filter((_, k) => k !== i) })} aria-label="Quitar frase">
              <Icon name="trash" size={13} />
            </Button>
          </div>
          <Input value={d.line} onCommit={(line) => setLine(i, { line })} placeholder="La frase, en su idioma" />
          <Input value={d.delivery ?? ""} onCommit={(delivery) => setLine(i, { delivery })} placeholder="How it is said, in English: quietly, without looking up" />
          {d.audioMediaId && <CinemaPlayer key={d.audioMediaId} title={"Diálogo"} src={mediaUrl(d.audioMediaId)!} audio />}
        </div>
      ))}
      <InputControl
        ref={fileRef}
        type="file"
        accept="audio/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) read(pending.current, f);
        }}
      />
      {speakers.length ? (
        <Button variant="default" size="sm" style={{ justifySelf: "start" }} onClick={() => set({ dialogue: [...shot.dialogue, { assetId: speakers[0].id, line: "" }] })}>
          <Icon name="plus" size={13} /> Añadir frase
        </Button>
      ) : (
        <span className="hint">Añade al plano el personaje que habla.</span>
      )}
    </>
  );
}

function VideoReference({ id, tag, role }: { id: string; tag: string; role: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const play = () => { void video.current?.play().catch(() => {}); };
  const stop = () => {
    const el = video.current;
    if (!el) return;
    el.pause();
    if (el.readyState) el.currentTime = 0.1;
  };
  return (
    <a className="ref ref--video" href={mediaUrl(id)} download
      aria-label={`Descargar ${tag} · ${role}`}
      onMouseEnter={play} onMouseLeave={stop} onFocus={play} onBlur={stop}>
      <div className={`ref__img${playing ? " is-playing" : ""}`}>
        {failed ? "Vista previa no disponible" : (
          <video ref={video} src={mediaUrl(id)} muted loop playsInline preload="metadata"
            aria-hidden="true" onLoadedMetadata={({ currentTarget }) => { if (currentTarget.paused) currentTarget.currentTime = 0.1; }}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setFailed(true)} />
        )}
        {!playing && !failed && <span className="ref-video__play" aria-hidden="true">▶</span>}
      </div>
      <span>{tag} · {role}</span>
    </a>
  );
}

function PromptDetail({ compiled, shot, view, model, override, setOverride, readOnly }: { compiled: Compiled; shot: Shot; view: View; model: string; override: string | null; setOverride: (v: string | null) => void; readOnly?: boolean }) {
  const { project, assetMap } = useProject();
  const a = useAssistant();
  const [failed, setFailed] = useState("");
  const text = override ?? compiled.prompt;
  const models = view !== "video" ? IMAGE_MODELS : VIDEO_MODELS;
  const improve = () => {
    const n = String(project.shots.findIndex((s) => s.id === shot.id) + 1).padStart(2, "0");
    const label = models.find((m) => m.id === model)?.label ?? model;
    a.ask(
      `Mejora el prompt de ${view === "video" ? "vídeo" : view === "set" ? "decorado" : view === "endframe" ? "fotograma final" : "fotograma"} del plano ${n} «${shot.title}» (id ${shot.id}) para ${label} (${model}).` +
        (failed.trim() ? ` En la última generación falló esto: ${failed.trim()}.` : "") +
        " Sigue la guía de mejora y aplica los arreglos en los datos del plano.",
    );
  };
  const limit = view === "video" ? videoModel(model)?.promptLimit : undefined;
  return (
    <>
      <Issues issues={compiled.issues} />
      {!!compiled.refVideos.length && <p className="hint">Referencias en el orden de @image y @video. Pasa el ratón o enfoca un vídeo para reproducirlo. Haz clic para descargar.</p>}
      <div className="refs">
        {view === "video" && compiled.startFrame && (
          <a className="ref" title="Fotograma de inicio" href={mediaUrl(compiled.startFrame)} download>
            <div className="ref__img">
              <Thumb id={compiled.startFrame} />
            </div>
            <span>inicio</span>
          </a>
        )}
        {view === "video" && compiled.endFrame && (
          <a className="ref" title="Fotograma final" href={mediaUrl(compiled.endFrame)} download>
            <div className="ref__img">
              <Thumb id={compiled.endFrame} fallback="—" />
            </div>
            <span>final</span>
          </a>
        )}
        {compiled.refs.map((r, i) => (
          <a className="ref" key={r.mediaId + i} title={`@image${i + 1} · ${r.scope}`} href={mediaUrl(r.mediaId)} download>
            <div className="ref__img">
              <Thumb id={r.mediaId} />
            </div>
            {!!compiled.refVideos.length && <span>@image{i + 1}</span>}
            <span>{r.assetId ? assetMap[r.assetId]?.name : r.label ?? "base"}</span>
          </a>
        ))}
        {compiled.refAudios.map((id, i) => (
          <a className="ref" key={id} href={mediaUrl(id)} download title={`@audio${i + 1}`}>
            <div className="ref__img">
              <Icon name="mic" />
            </div>
            <span>@audio{i + 1}</span>
          </a>
        ))}
        {compiled.refVideos.map((id, i) => {
          const kind = project.resources.find(r => r.mediaId === id)?.spatialMotionReference?.kind;
          const role = kind === "rgb" ? "Movimiento 3D en color" : kind === "depth" ? "Profundidad"
            : shot.performance?.transfer?.mediaId === id ? "Interpretación" : "Voz";
          return <VideoReference key={id} id={id} tag={`@video${i + 1}`} role={role} />;
        })}
      </div>
      <div className="stack-s">
        <InputControl className="input" value={failed} onChange={(e) => setFailed(e.target.value)} placeholder="¿Qué salió mal? (opcional)" onKeyDown={(e) => e.key === "Enter" && improve()} />
        <Button variant="default" size="sm" style={{ justifySelf: "start" }} onClick={improve}>
          <Icon name="wand" size={14} /> Mejorar con el asistente
        </Button>
      </div>
      <div className="prompt-box stack-s">
        <div className="row">
          <span className="hint mono">
            {compiled.skill} · {text.length.toLocaleString("es")}
            {limit ? ` / ${limit.toLocaleString("es")}` : ""} car.
          </span>
          <span className="spacer" />
          <Copy text={text} />
          {!readOnly && (override === null ? (
            <Button variant="ghost" size="sm" onClick={() => setOverride(compiled.prompt)}>
              <Icon name="edit" size={13} /> Editar
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setOverride(null)}>
              <Icon name="refresh" size={13} /> Recompilar
            </Button>
          ))}
        </div>
        {override === null ? (
          <pre>{compiled.prompt}</pre>
        ) : (
          <>
            <TextControl className="textarea textarea--mono" rows={14} value={override} onChange={(e) => setOverride(e.target.value)} />
            <span className="hint">Editado a mano: se envía tal cual y deja de seguir al plano.</span>
          </>
        )}
      </div>
      <PromptOrigin trace={compiled.trace} />
    </>
  );
}

/* ============================== Timeline ============================== */

function Timeline() {
  const { project, assetMap, selectedShotId, selectShot, addShot, reorder } = useProject();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const activeClip = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeClip.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedShotId]);
  const staleIds = useMemo(() => new Set(project.shots.filter((shot) =>
    (["set", "keyframe", "endframe", "video"] as const).some((slot) => shotFreshness(project, assetMap, shot, slot, genOf(shot, slot)) === "stale")
  ).map((shot) => shot.id)), [project, assetMap]);
  let elapsed = 0;

  const drop = (targetId: string) => {
    if (!drag || drag === targetId) return;
    const ids = project.shots.map((s) => s.id);
    const destination = ids.indexOf(targetId);
    ids.splice(ids.indexOf(drag), 1);
    ids.splice(destination, 0, drag);
    reorder(ids);
  };

  return (
    <section className="timeline" aria-label="Secuencia de planos">
      <header className="timeline__head">
        <b>Secuencia de planos</b>
        <span className="mono muted">{timecode(project.shots.reduce((sum, s) => sum + Math.round(s.duration * EDIT_FPS), 0))}</span>
      </header>
      <div className="timeline__track">
        {project.shots.map((s, i) => {
          const start = elapsed;
          elapsed += Math.round(s.duration * EDIT_FPS);
          const video = videoOf(s);
          const image = keyframeOf(s);
          return (
          <Button
            key={s.id}
            ref={s.id === selectedShotId ? activeClip : undefined}
            className={`clip${drag === s.id ? " is-dragging" : ""}${over === s.id && drag !== s.id ? " is-over" : ""}`}
            aria-current={s.id === selectedShotId}
            onClick={() => selectShot(s.id)}
            draggable
            onDragStart={(e) => {
              setDrag(s.id);
              e.dataTransfer.setData("text/plain", s.id);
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
              <ShotThumbnail video={video} image={image ?? setOf(s)} />
              <span className="clip__num">{pad(i + 1)}</span>
              <span className="clip__state">
                {running(s.set) || running(s.setCandidate) || running(s.keyframe) || running(s.keyframeCandidate) || running(s.endKeyframe) || running(s.endKeyframeCandidate) || running(s.video) || running(s.videoCandidate) ? <span className="dot dot--run" /> : null}
                {s.video?.status === "done" ? <span className="badge" style={{ height: 18, padding: "0 5px" }}><Icon name="video" size={11} /></span> : s.approved ? <span className="badge badge--ok" style={{ height: 18, padding: "0 5px" }}><Icon name="check" size={11} /></span> : null}
              </span>
            </div>
            <div className="clip__meta">
              <span>{s.title}</span>
              <em>{timecode(start)}</em>
            </div>
            <span className="clip__material">{staleIds.has(s.id) ? "Material desactualizado" : video ? "Clip" : image ? "Fotograma inicial" : setOf(s) ? "Decorado" : "Sin material"} · {s.duration} s{s.endKeyframe?.mediaId ? " · con final" : ""}</span>
          </Button>
          );
        })}
        <Button className="clip clip--add" onClick={() => addShot({ afterId: selectedShotId ?? undefined })} aria-label="Añadir plano" title="Añadir plano">
          <div className="clip__thumb">
            <Icon name="plus" size={18} />
          </div>
          <div className="clip__meta">
            <span>Añadir</span>
          </div>
        </Button>
      </div>
    </section>
  );
}
