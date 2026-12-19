"use client";
import { useState } from "react";
import type { AssetKind, RefRole, Resource } from "@/lib/domain/types";
import { REF_ROLES_BY_KIND } from "@/lib/domain/types";
import { mediaUrl } from "./api";
import { Icon } from "./icons";
import { useProject } from "./project-context";
import { Field, TextArea } from "./ui";
import { KIND_LABEL, SlugInput } from "./asset-editor";

const ROLE_LABEL: Record<RefRole, string> = { face: "Cara", outfit: "Vestuario", sheet: "Hoja", plate: "Plancha", reverse: "Contraplano", object: "Objeto", style: "Estilo", sweep: "Barrido 360°" };
const KINDS: AssetKind[] = ["character", "location", "prop", "style"];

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
          <video src={mediaUrl(resource.mediaId)} controls playsInline />
        ) : resource.type === "audio" ? (
          <audio src={mediaUrl(resource.mediaId)} controls />
        ) : (
          <a className="btn btn--sm" href={mediaUrl(resource.mediaId)} download={resource.file || resource.name}>Descargar original</a>
        )}
      </div>
      <div className="inspector__main" style={{ paddingTop: 16 }}>
        <input className="title-input" defaultValue={resource.name} key={resource.name} aria-label="Nombre" onBlur={(e) => e.target.value.trim() && e.target.value !== resource.name && patchResource(resource.id, { name: e.target.value.trim() })} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
        <SlugInput value={resource.slug} onCommit={(slug) => patchResource(resource.id, { slug })} />
        <Field label="Qué muestra" hint="En inglés, una línea. Es lo que entra en el prompt cuando lo mencionas con @.">
          <TextArea value={resource.note} onCommit={(note) => patchResource(resource.id, { note })} placeholder="a black 1940s revolver with a worn wooden grip" />
        </Field>
        {resource.file && <span className="hint mono">{resource.file}</span>}
      </div>

      {resource.type === "image" && (
        <section className="disc" data-open="true">
          <div className="disc__body" style={{ paddingTop: 16 }}>
            <span className="label">Es un…</span>
            <div className="row" style={{ flexWrap: "wrap" }}>
              {KINDS.map((k) => (
                <button key={k} className="btn btn--sm" disabled={busy} onClick={() => promote({ kind: k })}>
                  {KIND_LABEL[k]}
                </button>
              ))}
            </div>
            <span className="hint">Crea el asset con esta imagen como primera referencia y conserva el @.</span>
          </div>
        </section>
      )}

      {targets.length > 0 && resource.type !== "video" && (
        <section className="disc" data-open="true">
          <div className="disc__body" style={{ paddingTop: 16 }}>
            <span className="label">{resource.type === "audio" ? "Es la voz de…" : "O es de un asset que ya existe"}</span>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <select className="select select--sm" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Asset">
                {targets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} (@{a.slug})
                  </option>
                ))}
              </select>
              {resource.type === "image" && targetAsset && (
                <select className="select select--sm" value={role} onChange={(e) => setRole(e.target.value as RefRole)} aria-label="Papel de la imagen">
                  <option value="">Papel por defecto</option>
                  {REF_ROLES_BY_KIND[targetAsset.kind].map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              )}
              <button className="btn btn--sm btn--primary" disabled={busy || !target} onClick={() => promote({ assetId: target, role: role || undefined })}>
                {busy ? <span className="spinner" /> : <Icon name="check" size={13} />} Añadir
              </button>
            </div>
            {resource.type === "audio" && <span className="hint">Se guarda como clip de voz y, si hay ffmpeg, se hace su vídeo de voz.</span>}
          </div>
        </section>
      )}

      <div className="inspector__main" style={{ borderTop: "1px solid var(--line)", paddingTop: 16 }}>
        <div className="row">
          <span className="hint">Vídeos y audios sueltos se mencionan con @ en las notas del plano.</span>
          <span className="spacer" />
          <button
            className="btn btn--ghost btn--sm btn--danger"
            onClick={async () => {
              if (!confirm(`¿Quitar «${resource.name}» del proyecto?`)) return;
              await deleteResource(resource.id);
              onDone();
            }}
          >
            <Icon name="trash" size={13} /> Quitar
          </button>
        </div>
      </div>
    </div>
  );
}

