"use client";
import { CinemaPlayer } from "./cinema-player";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import { useState } from "react";
import type { AssetKind, RefRole, Resource } from "@/lib/domain/types";
import { REF_ROLES_BY_KIND } from "@/lib/domain/types";
import { CONFIDENCE_LABEL, PROVENANCE_LABEL } from "@/lib/domain/spatial-proxy";
import { mediaUrl } from "./api";
import { Icon } from "./icons";
import { useProject } from "./project-context";
import { Field, Picker, TextArea } from "./ui";
import { KIND_LABEL, SlugInput } from "./asset-editor";

const ROLE_LABEL: Record<RefRole, string> = { face: "Cara", outfit: "Vestuario", sheet: "Hoja", plate: "Plancha", reverse: "Contraplano", object: "Objeto", style: "Estilo", sweep: "Barrido 360°" };
const KINDS: AssetKind[] = ["character", "location", "prop", "style"];
const GUIDE_KIND_LABEL: Record<NonNullable<Resource["spatialGuidance"]>["kind"], string> = {
  rgb: "Encaje RGB",
  plate: "Encuadre",
  depth: "Profundidad relativa",
  segmentation: "Siluetas",
  placement: "Colocación",
};

function spatialNotice(resource: Resource) {
  if (resource.spatialGuidance) {
    const meta = resource.spatialGuidance;
    return {
      badge: "Guía espacial · estimada · no canónica",
      detail: `${GUIDE_KIND_LABEL[meta.kind]} · ${PROVENANCE_LABEL[meta.provenance] ?? meta.provenance} · ${meta.width}×${meta.height}`,
      text: "Diagrama esquemático de bloqueo para este plano. No es verdad física ni referencia canónica: nunca sustituye plancha, decorado, cara, vestuario o atrezo, y no puede convertirse en referencia de un asset.",
    };
  }
  if (resource.spatialMotionReference) {
    const meta = resource.spatialMotionReference;
    return {
      badge: "Referencia de movimiento 3D · estimada · no canónica",
      detail: `${meta.kind === "depth" ? "mapa de profundidad" : "guía de bloqueo"} · ${meta.width}×${meta.height} · ${meta.fps} fps · ${meta.durationS} s · ${meta.providerId}`,
      text: meta.note ?? "Vídeo esquemático renderizado desde la escena 3D del plano: solo movimiento de cámara, profundidad y bloqueo; nunca identidad, vestuario ni materiales y nunca sustituye referencias canónicas.",
    };
  }
  if (resource.spatialReconstruction) {
    const meta = resource.spatialReconstruction;
    const mock = meta.providerId === "aha-3d-mock";
    return {
      badge: mock ? "Reconstrucción simulada · estimada · no canónica" : `${PROVENANCE_LABEL[meta.provenance] ?? meta.provenance} · no canónica`,
      detail: `${meta.providerId} · ${meta.model ?? "sin modelo"} · modo ${meta.mode} · ${CONFIDENCE_LABEL[meta.confidence] ?? meta.confidence}`,
      text: mock
        ? "Simulación determinista del contrato AHA-3D: habitación, cámaras y artefactos de ejemplo. No reconstruye el lugar real ni puede convertirse en referencia de un asset."
        : "Reconstrucción de la localización con AHA-3D (escena de Blender, cámaras, geometría y luz) convertida a las coordenadas de RIUI. Es una ayuda espacial no canónica: nunca sustituye la plancha, la cara, el vestuario o el atrezo y no puede convertirse en referencia de un asset.",
    };
  }
  if (resource.spatialAnalysis) {
    const meta = resource.spatialAnalysis;
    return {
      badge: "Análisis espacial · estimado · no canónico",
      detail: `${meta.kind === "depth" ? "Profundidad relativa" : meta.kind} · ${meta.model ?? meta.providerId} · ${CONFIDENCE_LABEL[meta.confidence] ?? meta.confidence}`,
      text: "Profundidad relativa monocular sin escala métrica ni reconstrucción verificada. Es material auxiliar no canónico y no puede convertirse en referencia de un asset.",
    };
  }
  return null;
}

/**
 * One loose resource: preview, name, @slug and what it shows (the note that a
 * prompt uses when it is mentioned). From here it can become an asset, or a
 * reference (or the voice) of an asset that already exists.
 */
export function ResourceEditor({ resource, onDone }: { resource: Resource; onDone: (assetId?: string) => void }) {
  const { projectAssets, patchResource, deleteResource, promoteResource } = useProject();
  const [busy, setBusy] = useState(false);
  const targets = projectAssets.filter((a) => (resource.type === "audio" ? a.kind === "character" : resource.type === "image"));
  const [target, setTarget] = useState(targets[0]?.id ?? "");
  const targetAsset = projectAssets.find((a) => a.id === target);
  const [role, setRole] = useState<RefRole | "">("");
  const spatial = spatialNotice(resource);

  const promote = async (body: { kind?: AssetKind; assetId?: string; role?: RefRole }) => {
    setBusy(true);
    const asset = await promoteResource(resource.id, body);
    setBusy(false);
    if (asset) onDone(asset.id);
  };

  return (
    <div>
      <div className="res-preview">
        {resource.type === "image" ? (
          <img src={mediaUrl(resource.mediaId)} alt={resource.name} />
        ) : resource.type === "video" ? (
          <CinemaPlayer key={resource.mediaId} title={resource.name} src={mediaUrl(resource.mediaId)!} />
        ) : resource.type === "audio" ? (
          <CinemaPlayer key={resource.mediaId} title={resource.name} src={mediaUrl(resource.mediaId)!} audio />
        ) : (
          <a className="btn btn--sm" href={mediaUrl(resource.mediaId)} download={resource.file || resource.name}>Descargar original</a>
        )}
      </div>
      <div className="inspector__main" style={{ paddingTop: 16 }}>
        {spatial && (
          <div role="note" style={{ display: "grid", gap: 6, marginBottom: 12 }}>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <span className="badge badge--warn">{spatial.badge}</span>
              <span className="hint mono">{spatial.detail}</span>
            </div>
            <p className="hint" style={{ margin: 0 }}>{spatial.text}</p>
          </div>
        )}
        <InputControl className="title-input" defaultValue={resource.name} key={resource.name} aria-label="Nombre" onBlur={(e) => e.target.value.trim() && e.target.value !== resource.name && patchResource(resource.id, { name: e.target.value.trim() })} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
        <SlugInput value={resource.slug} onCommit={(slug) => patchResource(resource.id, { slug })} />
        <Field label="Qué muestra" hint="En inglés, una línea. Es lo que entra en el prompt cuando lo mencionas con @.">
          <TextArea value={resource.note} onCommit={(note) => patchResource(resource.id, { note })} placeholder="a black 1940s revolver with a worn wooden grip" />
        </Field>
        {resource.file && <span className="hint mono">{resource.file}</span>}
      </div>

      {!spatial && resource.type !== "video" && resource.type === "image" && (
        <section className="disc" data-open="true">
          <div className="disc__body" style={{ paddingTop: 16 }}>
            <span className="label">Es un…</span>
            <div className="row" style={{ flexWrap: "wrap" }}>
              {KINDS.map((k) => (
                <Button key={k} variant="default" size="sm" disabled={busy} onClick={() => promote({ kind: k })}>
                  {KIND_LABEL[k]}
                </Button>
              ))}
            </div>
            <span className="hint">Crea el asset con esta imagen como primera referencia y conserva el @.</span>
          </div>
        </section>
      )}

      {!spatial && targets.length > 0 && resource.type !== "video" && (
        <section className="disc" data-open="true">
          <div className="disc__body" style={{ paddingTop: 16 }}>
            <span className="label">{resource.type === "audio" ? "Es la voz de…" : "O es de un asset que ya existe"}</span>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <Picker
                value={target}
                onChange={setTarget}
                label="Asset"
                size="sm"
                options={targets.map((a) => ({ value: a.id, label: `${a.name} (@${a.slug})` }))}
              />
              {resource.type === "image" && targetAsset && (
                <Picker
                  value={role}
                  onChange={(value) => setRole(value as RefRole)}
                  label="Papel de la imagen"
                  size="sm"
                  options={[
                    { value: "", label: "Papel por defecto" },
                    ...REF_ROLES_BY_KIND[targetAsset.kind].map((r) => ({ value: r, label: ROLE_LABEL[r] })),
                  ]}
                />
              )}
              <Button variant="primary" size="sm" disabled={busy || !target} onClick={() => promote({ assetId: target, role: role || undefined })}>
                {busy ? <span className="spinner" /> : <Icon name="check" size={13} />} Añadir
              </Button>
            </div>
            {resource.type === "audio" && <span className="hint">Se guarda como clip de voz y, si hay ffmpeg, se hace su vídeo de voz.</span>}
          </div>
        </section>
      )}

      <div className="inspector__main" style={{ borderTop: "1px solid var(--line)", paddingTop: 16 }}>
        <div className="row">
          <span className="hint">Vídeos y audios sueltos se mencionan con @ en las notas del plano.</span>
          <span className="spacer" />
          <Button
            variant="ghost" size="sm" className="btn--danger"
            disabled={busy}
            onClick={async () => {
              if (!confirm(`¿Quitar «${resource.name}» del proyecto?`)) return;
              setBusy(true);
              const deleted = await deleteResource(resource.id);
              setBusy(false);
              if (deleted) onDone();
            }}
          >
            {busy ? <span className="spinner" /> : <Icon name="trash" size={13} />} {busy ? "Quitando…" : "Quitar"}
          </Button>
        </div>
      </div>
    </div>
  );
}

