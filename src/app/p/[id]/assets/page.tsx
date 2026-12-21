"use client";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { AssetKind, Media, RefRole, Resource } from "@/lib/domain/types";
import { useProject } from "@/components/project-context";
import { useAssistant } from "@/components/assistant";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icons";
import { Drawer, Modal } from "@/components/ui";
import { useToast } from "@/components/toast";
import { mediaUrl } from "@/components/api";
import { AssetCard, AssetEditor, KIND_LABEL, KIND_PLURAL } from "@/components/asset-editor";
import { SpatialViews } from "@/components/spatial-views";
import { SpatialSceneEditor } from "@/components/spatial-plan";
import { VisualVariants } from "@/components/visual-variants";
import { ResourceEditor } from "@/components/resource-editor";
import { Dropzone, stageText, useIntake } from "@/components/intake";
import { DropVeil, useFileDrop } from "@/components/drop";
import { normalizeSearchText } from "@/lib/search";

const KINDS: AssetKind[] = ["character", "location", "prop", "style"];
const ROLE_LABEL: Record<RefRole, string> = { face: "cara", outfit: "vestuario", sheet: "hoja", plate: "plancha", reverse: "contraplano", object: "objeto", style: "estilo", sweep: "barrido 360°" };
const GUIDE_KIND_LABEL: Record<NonNullable<Resource["spatialGuidance"]>["kind"], string> = {
  rgb: "encaje RGB",
  plate: "encuadre",
  depth: "profundidad",
  segmentation: "siluetas",
  placement: "colocación",
};

function resourceSubLabel(r: Resource): string {
  if (r.spatialGuidance) return `Guía espacial (estimada) · ${GUIDE_KIND_LABEL[r.spatialGuidance.kind]} · no canónica`;
  if (r.spatialMotionReference) return `Referencia de movimiento 3D (${r.spatialMotionReference.kind === "depth" ? "mapa de profundidad" : "bloqueo"}) · no canónica`;
  if (r.spatialReconstruction) return r.spatialReconstruction.providerId === "aha-3d-mock"
    ? "Reconstrucción AHA-3D simulada · no canónica"
    : `Reconstrucción AHA-3D (${r.spatialReconstruction.provenance === "reconstructed" ? "reconstruida" : "estimada"}) · no canónica`;
  if (r.spatialAnalysis) return `Análisis espacial (estimado) · ${r.spatialAnalysis.kind === "depth" ? "profundidad relativa" : r.spatialAnalysis.kind} · no canónico`;
  return r.note ? "Material" : "Material · sin describir";
}

type Tab = "cast" | "gallery";
type Filter = "all" | "loose" | "cast" | "shots";

interface Item {
  key: string;
  mediaId: string;
  type: Media["type"];
  slug: string;
  title: string;
  sub: string;
  filter: Exclude<Filter, "all">;
  open: { asset?: string; resource?: string; shot?: string; view?: "set" | "keyframe" | "video" };
}

/**
 * Everything the project is made of. "Reparto y lugares": the cast, places,
 * props and styles (library assets, reusable anywhere). "Galería": every
 * file in the project — references, keyframes, clips, voices and loose
 * material — each with its @slug, so it can be called from any field.
 */
export default function ResourcesPage() {
  const ctx = useProject();
  const { project, projectAssets, assets, patchAsset, createAsset, patchProject, trackAssetGeneration, pendingAssetGens } = ctx;
  const a = useAssistant();
  const toast = useToast();
  const intake = useIntake();
  const [tab, setTab] = useState<Tab>("cast");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [resource, setResource] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [organize, setOrganize] = useState(true);
  const current = projectAssets.find((x) => x.id === selected);
  const currentRes = project.resources.find((r) => r.id === resource);
  const others = assets.filter((x) => !project.assetIds.includes(x.id));
  const pickerTerm = normalizeSearchText(pickerQuery);
  const pickerAssets = others.filter((asset) => !pickerTerm || [asset.name, asset.slug, asset.handle, asset.description, ...asset.tags].some((value) => normalizeSearchText(value).includes(pickerTerm)));

  // Deep links: ?asset=<id> opens it, ?tab=galeria opens the gallery.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("asset")) setSelected(q.get("asset"));
    if (q.get("tab") === "galeria") setTab("gallery");
  }, []);

  const add = async (kind: AssetKind) => {
    const created = await createAsset({ kind, name: `${KIND_LABEL[kind]} nuevo` });
    if (created) setSelected(created.id);
  };

  const drop = async (files: File[]) => {
    try {
      const { report, skipped } = await intake.run(project.id, files, "", { organize, provider: a.provider || undefined });
      if (skipped.length) toast(`No pude leer: ${skipped.join(", ")}`, "err");
      if (report) {
        await ctx.reload();
        toast(report.created.length ? report.created.slice(0, 2).join(" · ") : "Material añadido", "ok");
      }
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };

  const galleryDrop = useFileDrop({ onFiles: drop, disabled: !!intake.stage || tab !== "gallery" });

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const r of project.resources)
      out.push({ key: r.id, mediaId: r.mediaId, type: r.type, slug: r.slug, title: r.name, sub: resourceSubLabel(r), filter: "loose", open: { resource: r.id } });
    for (const x of projectAssets) {
      for (const ref of x.refs) out.push({ key: `${x.id}-${ref.role}-${ref.mediaId}`, mediaId: ref.mediaId, type: ref.role === "sweep" ? "video" : "image", slug: x.slug, title: x.name, sub: `${KIND_LABEL[x.kind]} · ${ROLE_LABEL[ref.role]}`, filter: "cast", open: { asset: x.id } });
      if (x.voice?.clipMediaId) out.push({ key: `${x.id}-voice`, mediaId: x.voice.clipMediaId, type: "audio", slug: x.slug, title: x.name, sub: "Voz", filter: "cast", open: { asset: x.id } });
    }
    project.shots.forEach((s, i) => {
      const n = String(i + 1).padStart(2, "0");
      if (s.set?.status === "done" && s.set.mediaId) out.push({ key: `${s.id}-set`, mediaId: s.set.mediaId, type: "image", slug: s.slug, title: `${n} · ${s.title}`, sub: "Decorado", filter: "shots", open: { shot: s.id, view: "set" } });
      if (s.keyframe?.status === "done" && s.keyframe.mediaId) out.push({ key: `${s.id}-kf`, mediaId: s.keyframe.mediaId, type: "image", slug: s.slug, title: `${n} · ${s.title}`, sub: s.approved ? "Fotograma aprobado" : "Fotograma", filter: "shots", open: { shot: s.id, view: "keyframe" } });
      if (s.video?.status === "done" && s.video.mediaId) out.push({ key: `${s.id}-v`, mediaId: s.video.mediaId, type: "video", slug: s.slug, title: `${n} · ${s.title}`, sub: "Clip", filter: "shots", open: { shot: s.id, view: "video" } });
    });
    return out;
  }, [project, projectAssets]);
  const normalizedQuery = normalizeSearchText(query);
  const matches = (item: Item) => !normalizedQuery || [item.title, item.slug, item.sub].some((value) => normalizeSearchText(value).includes(normalizedQuery));
  const shown = items.filter((i) => (filter === "all" || i.filter === filter) && matches(i));
  const count = (f: Filter) => items.filter((i) => f === "all" || i.filter === f).length;

  return (
    <>
      <Topbar title="Recursos">
        {tab === "cast" ? (
          <>
            <Button variant="ghost" size="sm" onClick={() => setPicker(true)} disabled={!others.length}>
              <Icon name="library" size={14} /> De la biblioteca
            </Button>
            <Button variant="default" size="sm" onClick={() => a.ask("Analiza el guion y crea los personajes, el lugar y los objetos que falten, con descripción en inglés, apodo visual y medidas.")}>
              <Icon name="wand" size={14} /> Sacar del guion
            </Button>
          </>
        ) : (
          project.resources.length > 0 && (
            <Button variant="default" size="sm" onClick={() => a.ask("Revisa el material suelto del proyecto: describe cada recurso en inglés y propón cuáles convertir en personaje, lugar u objeto.")}>
              <Icon name="wand" size={14} /> Ordenar material
            </Button>
          )
        )}
      </Topbar>
      <div className="page">
        <div className="page__inner stack" style={{ gap: 28 }}>
          <div className="row">
            <div className="seg" role="group" aria-label="Vista">
              <Button variant="custom" aria-pressed={tab === "cast"} onClick={() => setTab("cast")}>
                <Icon name="assets" size={13} /> Reparto y lugares
              </Button>
              <Button variant="custom" aria-pressed={tab === "gallery"} onClick={() => setTab("gallery")}>
                <Icon name="gallery" size={13} /> Galería <span className="mono faint">{items.length}</span>
              </Button>
            </div>
            <span className="spacer" />
            <span className="hint row">
              <Icon name="at" size={13} /> Todo tiene un @: escríbelo en cualquier campo para usarlo.
            </span>
          </div>
          <div className="collection-tools">
            <label className="collection-search">
              <Icon name="search" size={15} />
              <InputControl type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tab === "cast" ? "Buscar en los recursos del proyecto…" : "Buscar en la galería…"} aria-label={tab === "cast" ? "Buscar en reparto y lugares" : "Buscar en la galería"} />
              {query && <Button type="button" className="collection-search__clear" onClick={() => setQuery("")} aria-label="Borrar búsqueda"><Icon name="close" size={15}/></Button>}
            </label>
            <span className="hint" aria-live="polite">{tab === "gallery" ? `${shown.length} de ${items.length} elementos` : `${projectAssets.filter((asset) => !normalizedQuery || [asset.name, asset.slug, asset.handle, asset.description, ...asset.tags].some((value) => normalizeSearchText(value).includes(normalizedQuery))).length} assets`}</span>
          </div>

          {tab === "cast" ? (
            <div className="asset-groups">
              {KINDS.filter((k) => k !== "style" || projectAssets.some((x) => x.kind === "style")).map((kind) => {
                const list = projectAssets.filter((x) => x.kind === kind && (!normalizedQuery || [x.name, x.slug, x.handle, x.description, ...x.tags].some((value) => normalizeSearchText(value).includes(normalizedQuery))));
                return (
                  <section key={kind}>
                    <div className="group-head">
                      <h3>{KIND_PLURAL[kind]}</h3>
                      <span className="faint mono">{list.length}</span>
                    </div>
                    <div className="asset-grid">
                      {list.map((x) => (
                        <AssetCard key={x.id} asset={x} selected={x.id === selected} onClick={() => setSelected(x.id)} />
                      ))}
                      <Button className="asset-card asset-card--add" onClick={() => add(kind)}>
                        <div className="asset-card__img">
                          <Icon name="plus" size={20} />
                        </div>
                        <div className="asset-card__meta">
                          <b>Nuevo</b>
                          <span>{KIND_LABEL[kind].toLowerCase()}</span>
                        </div>
                      </Button>
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
            <div className={`stack gallery-drop${galleryDrop.over ? " is-over" : ""}`} style={{ gap: 20 }} {...galleryDrop.handlers}>
              {galleryDrop.over && <DropVeil title="Suelta los archivos en la galería" hint={organize ? "La IA los clasificará como personaje, lugar, objeto o material." : "Se guardarán como material con su @."} />}
              <Dropzone onFiles={drop} compact disabled={!!intake.stage}>
                {intake.stage ? (
                  <b className="row">
                    <span className="spinner" /> {stageText(intake.stage, organize)}
                  </b>
                ) : (
                  <>
                    <b>Añadir archivos</b>
                    <label className="row" style={{ gap: 6 }} onClick={(e) => e.stopPropagation()}>
                      <InputControl type="checkbox" checked={organize} onChange={(e) => setOrganize(e.target.checked)} />
                      <span>Que la IA los clasifique (personaje, lugar, objeto o material)</span>
                    </label>
                  </>
                )}
              </Dropzone>
              <div className="seg" role="group" aria-label="Filtrar" style={{ justifySelf: "start" }}>
                {(
                  [
                    ["all", "Todo"],
                    ["loose", "Material suelto"],
                    ["cast", "Reparto y lugares"],
                    ["shots", "Planos"],
                  ] as [Filter, string][]
                ).map(([f, label]) => (
                  <Button variant="custom" key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                    {label} <span className="mono">{count(f)}</span>
                  </Button>
                ))}
              </div>
              {shown.length === 0 ? (
                <div className="empty">
                  <b>{normalizedQuery ? "No hay resultados" : filter === "loose" ? "No hay material suelto" : "Todavía no hay nada aquí"}</b>
                  {normalizedQuery ? "Prueba con otro término o cambia el filtro." : "Suelta archivos arriba, o genera referencias y fotogramas: todo aparece aquí con su @."}
                  {normalizedQuery && <Button variant="default" size="sm" onClick={() => setQuery("")}>Borrar búsqueda</Button>}
                </div>
              ) : (
                <div className="gallery">
                  {shown.map((it) => {
                    const body = (
                      <>
                        <div className="gallery__media">
                          {it.type === "image" ? (
                            <img src={mediaUrl(it.mediaId)} alt="" loading="lazy" />
                          ) : it.type === "video" ? (
                            <video src={mediaUrl(it.mediaId)} muted preload="metadata" />
                          ) : (
                            <Icon name={it.type === "document" ? "script" : "mic"} size={22} />
                          )}
                          {it.type !== "image" && <span className="gallery__type">{it.type === "video" ? <Icon name="video" size={12} /> : <Icon name={it.type === "document" ? "script" : "mic"} size={12} />}</span>}
                        </div>
                        <div className="gallery__meta">
                          <b className="mono">@{it.slug}</b>
                          <span>{it.title}</span>
                          <em>{it.sub}</em>
                        </div>
                      </>
                    );
                    return it.open.shot ? (
                      <Link key={it.key} href={`/p/${project.id}/storyboard?shot=${it.open.shot}&view=${it.open.view}`} className="gallery__item">
                        {body}
                      </Link>
                    ) : (
                      <Button key={it.key} className="gallery__item" onClick={() => (it.open.asset ? setSelected(it.open.asset) : setResource(it.open.resource!))}>
                        {body}
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {current && (
        <Drawer title={current.name} onClose={() => setSelected(null)}>
          <AssetEditor
            key={current.id}
            asset={current}
            projectId={project.id}
            defaultModel={project.settings.imageModel}
            onPatch={(p) => patchAsset(current.id, p)}
            onReload={ctx.reload}
            onGenerated={trackAssetGeneration}
            pending={pendingAssetGens[current.id]}
            lightStates={(project.bible.lightStates ?? []).map((l) => l.name)}
            sweep={{ videoModel: project.settings.videoModel, angles: project.resources.filter((r) => r.sweep?.assetId === current.id), reload: ctx.reload }}
            onRemove={() => {
              patchProject({ assetIds: project.assetIds.filter((x) => x !== current.id) });
              setSelected(null);
            }}
          />
          {(current.kind === "character" || current.kind === "prop") && <VisualVariants key={"variants-" + current.id} asset={current} />}
          {current.kind === "location" && <SpatialSceneEditor key={"scene-" + current.id} asset={current} />}
          {current.kind === "location" && <SpatialViews key={"views-" + current.id} asset={current} />}
        </Drawer>
      )}
      {currentRes && (
        <Drawer title={currentRes.name} onClose={() => setResource(null)}>
          <ResourceEditor
            key={currentRes.id}
            resource={currentRes}
            onDone={(assetId) => {
              setResource(null);
              if (assetId) setSelected(assetId);
            }}
          />
        </Drawer>
      )}
      <Modal open={picker} title="Añadir desde la biblioteca" onClose={() => { setPicker(false); setPickerQuery(""); }}>
        <p className="muted" style={{ margin: 0 }}>Assets de otros proyectos. Se comparten: si los editas, cambian en todos.</p>
        <label className="collection-search">
          <Icon name="search" size={15} />
          <InputControl type="search" value={pickerQuery} onChange={(event) => setPickerQuery(event.target.value)} placeholder="Buscar por nombre, @ o descripción…" aria-label="Buscar assets de la biblioteca" />
          {pickerQuery && <Button type="button" className="collection-search__clear" onClick={() => setPickerQuery("")} aria-label="Borrar búsqueda"><Icon name="close" size={15}/></Button>}
        </label>
        <span className="hint" aria-live="polite">{pickerAssets.length} de {others.length} assets disponibles</span>
        <div className="asset-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", maxHeight: 420, overflow: "auto" }}>
          {pickerAssets.map((x) => (
            <AssetCard
              key={x.id}
              asset={x}
              onClick={() => {
                patchProject({ assetIds: [...project.assetIds, x.id] });
                setSelected(x.id);
                setPicker(false);
                setPickerQuery("");
              }}
            />
          ))}
        </div>
        {pickerAssets.length === 0 && <div className="empty"><b>No hay resultados</b>Prueba otro nombre o apodo con @.</div>}
      </Modal>
    </>
  );
}
