"use client";
import { useEffect, useRef, useState } from "react";
import type { Asset, AssetKind, RefRole } from "@/lib/domain/types";
import { REF_ROLES_BY_KIND } from "@/lib/domain/types";
import { IMAGE_MODELS, estimateImageCost, imageModel, VOICE_MODELS } from "@/lib/providers/catalog";
import type { AssetCompiled } from "@/lib/prompting/assets";
import type { Generation } from "@/lib/domain/types";
import { api, mediaUrl, money, uploadFile } from "./api";
import { Icon } from "./icons";
import { useToast } from "./toast";
import { Copy, Disclosure, Field, Input, Issues, LinesField, Modal, TextArea, Thumb } from "./ui";

export const KIND_LABEL: Record<AssetKind, string> = { character: "Personaje", location: "Localización", prop: "Atrezo", style: "Estilo" };
export const KIND_PLURAL: Record<AssetKind, string> = { character: "Personajes", location: "Localizaciones", prop: "Atrezo", style: "Estilo" };

const ROLE: Record<RefRole, { label: string; help: string }> = {
  face: { label: "Cara", help: "Face lock frontal sobre gris 18 %. Solo identidad." },
  outfit: { label: "Vestuario", help: "Cuerpo entero con la cara de la referencia. Solo ropa." },
  sheet: { label: "Hoja", help: "Tres paneles: frente sin cabeza, espalda, cara. La que usan los planos." },
  plate: { label: "Plancha", help: "El lugar vacío, vista principal." },
  reverse: { label: "Contraplano", help: "El mismo lugar visto desde el lado contrario." },
  object: { label: "Objeto", help: "El objeto sobre gris; la escala va en texto." },
  style: { label: "Estilo", help: "Solo color y grano. Se sube, no se genera." },
};

/**
 * Edits one asset. It lives in the library, so a change here reaches every
 * project and shot that uses it. Works inside a project (uses its bible and
 * image model) or from the library alone.
 */
export function AssetEditor({
  asset,
  onPatch,
  projectId,
  defaultModel,
  onGenerated,
  pending = [],
  onRemove,
  removeLabel = "Quitar del proyecto",
}: {
  asset: Asset;
  onPatch: (patch: Omit<Partial<Asset>, "voice"> & { voice?: Asset["voice"] | null }) => Promise<void> | void;
  projectId?: string;
  defaultModel: string;
  onGenerated: (g: Generation) => void;
  pending?: Generation[];
  onRemove?: () => void;
  removeLabel?: string;
}) {
  const toast = useToast();
  const [genRole, setGenRole] = useState<RefRole | null>(null);
  const roles = REF_ROLES_BY_KIND[asset.kind];

  const attach = async (role: RefRole, file: File) => {
    try {
      const m = await uploadFile(file);
      await onPatch({ refs: [{ role, mediaId: m.id, view: role === "reverse" ? "reverse" : role === "plate" ? "master" : undefined }, ...asset.refs.filter((r) => r.role !== role)] });
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };

  const [open, setOpen] = useState<"details" | "locks" | "voice" | null>(null);
  const t = (k: "details" | "locks" | "voice") => setOpen((o) => (o === k ? null : k));
  return (
    <div>
      <div className="inspector__main" style={{ paddingTop: 20 }}>
        <div className="row">
          <span className="badge">{KIND_LABEL[asset.kind]}</span>
          <span className="spacer" />
          {onRemove && (
            <button className="btn btn--ghost btn--sm btn--danger" onClick={onRemove}>
              {removeLabel}
            </button>
          )}
        </div>
        <input className="title-input" defaultValue={asset.name} key={asset.name} aria-label="Nombre" onBlur={(e) => e.target.value.trim() && e.target.value !== asset.name && onPatch({ name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
        <SlugInput value={asset.slug} onCommit={(slug) => onPatch({ slug })} />
        <div className="field">
          <span className="label">Referencias</span>
          <div className="slots">
            {roles.map((role) => {
              const ref = asset.refs.find((r) => r.role === role);
              const busy = pending.some((g) => (g.params as { role?: string }).role === role);
              return (
                <Slot
                  key={role}
                  role={role}
                  mediaId={ref?.mediaId}
                  busy={busy}
                  canGenerate={role !== "style"}
                  onUpload={(f) => attach(role, f)}
                  onGenerate={() => setGenRole(role)}
                  onClear={() => onPatch({ refs: asset.refs.filter((r) => r.role !== role) })}
                />
              );
            })}
          </div>
          <span className="hint">{asset.kind === "character" ? "En orden: cara, vestuario y hoja. Los planos usan la hoja." : asset.kind === "location" ? "La plancha fija el lugar; el contraplano, el lado contrario." : "Sobre gris neutro; la escala va en texto."}</span>
        </div>
        <Field label="Cómo es" hint="En inglés. Lo visible, igual en todos los planos. Sin nombres ni edades.">
          <TextArea value={asset.description} onCommit={(description) => onPatch({ description })} rows={4} />
        </Field>
      </div>
      <Disclosure title="Apodo y escala" peek={[asset.handle, asset.scale].filter(Boolean).join(" · ") || "Sin definir"} open={open === "details"} onToggle={() => t("details")}>
        <Field label="Apodo visual" hint="Cómo se le llama en los prompts. El nombre nunca entra.">
          <Input value={asset.handle} onCommit={(handle) => onPatch({ handle })} placeholder="the woman in the garnet coat" />
        </Field>
        {asset.kind !== "style" && (
          <Field label="Escala real" hint={asset.kind === "character" ? "Altura y complexión." : "Medidas respecto al cuerpo. Sin ellas, lo grande sale de juguete."}>
            <Input value={asset.scale ?? ""} onCommit={(scale) => onPatch({ scale })} placeholder={asset.kind === "location" ? "the locomotive is 4.3 m tall" : "knee-high, 60 cm wide"} />
          </Field>
        )}
      </Disclosure>
      <Disclosure title="Lo que nunca cambia" peek={asset.locks.length ? `${asset.locks.length} · ${asset.locks[0]}` : "Nada fijado"} open={open === "locks"} onToggle={() => t("locks")}>
        <LinesField label="Una por línea" hint="El abrigo abotonado, una sola correa…" value={asset.locks} onCommit={(locks) => onPatch({ locks })} />
      </Disclosure>
      {asset.kind === "character" && (
        <Disclosure title="Voz" peek={asset.voice?.clipMediaId ? "Lista" : "Solo si habla"} open={open === "voice"} onToggle={() => t("voice")}>
          <VoiceCard asset={asset} onPatch={onPatch} />
        </Disclosure>
      )}

      {genRole && (
        <GenerateRef
          asset={asset}
          role={genRole}
          projectId={projectId}
          defaultModel={defaultModel}
          onClose={() => setGenRole(null)}
          onStarted={(g) => {
            onGenerated(g);
            setGenRole(null);
          }}
        />
      )}
    </div>
  );
}

function Slot({ role, mediaId, busy, canGenerate, onUpload, onGenerate, onClear }: { role: RefRole; mediaId?: string; busy: boolean; canGenerate: boolean; onUpload: (f: File) => void; onGenerate: () => void; onClear: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="slot">
      <button className={`slot__img${mediaId ? " has" : ""}`} onClick={() => (mediaId ? window.open(mediaUrl(mediaId), "_blank") : file.current?.click())} title={ROLE[role].help}>
        {mediaId ? <img src={mediaUrl(mediaId)} alt={ROLE[role].label} /> : <Icon name="upload" size={16} />}
        {busy && (
          <span className="frame__overlay">
            <span className="row">
              <span className="spinner" /> Generando
            </span>
          </span>
        )}
      </button>
      <div className="slot__row">
        <span className="label">{ROLE[role].label}</span>
        <div className="row" style={{ gap: 0 }}>
          {canGenerate && (
            <button className="btn btn--ghost btn--icon btn--sm" onClick={onGenerate} title="Generar con la skill" disabled={busy}>
              <Icon name="sparkle" size={13} />
            </button>
          )}
          <button className="btn btn--ghost btn--icon btn--sm" onClick={() => file.current?.click()} title="Subir imagen">
            <Icon name="upload" size={13} />
          </button>
          {mediaId && (
            <button className="btn btn--ghost btn--icon btn--sm" onClick={onClear} title="Quitar">
              <Icon name="trash" size={13} />
            </button>
          )}
        </div>
      </div>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
    </div>
  );
}

function GenerateRef({ asset, role, projectId, defaultModel, onClose, onStarted }: { asset: Asset; role: RefRole; projectId?: string; defaultModel: string; onClose: () => void; onStarted: (g: Generation) => void }) {
  const toast = useToast();
  const [model, setModel] = useState(defaultModel);
  const [compiled, setCompiled] = useState<AssetCompiled | null>(null);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<AssetCompiled>(`/api/library/${asset.id}/generate`, { body: { role, model, projectId, preview: true } })
      .then((c) => {
        setCompiled(c);
        setPrompt(c.prompt);
      })
      .catch((e) => toast((e as Error).message, "err"));
  }, [asset.id, role, projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  const m = imageModel(model);
  const go = async () => {
    setBusy(true);
    try {
      const g = await api<Generation>(`/api/library/${asset.id}/generate`, { body: { role, model, projectId, prompt: prompt === compiled?.prompt ? undefined : prompt } });
      toast(`${ROLE[role].label} en cola`);
      onStarted(g);
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title={`Generar ${ROLE[role].label.toLowerCase()} · ${asset.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn--primary" onClick={go} disabled={busy || !compiled}>
            {busy ? <span className="spinner" /> : <Icon name="sparkle" size={14} />} Generar <span className="cost">{money(m ? estimateImageCost(m) : null)}</span>
          </button>
        </>
      }
    >
      <Field label="Modelo" hint={m?.bestFor}>
        <select className="select" value={model} onChange={(e) => setModel(e.target.value)}>
          {IMAGE_MODELS.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </Field>
      {!compiled ? (
        <div className="row muted">
          <span className="spinner" /> Compilando con la skill…
        </div>
      ) : (
        <>
          <div className="row">
            <span className="badge badge--accent">skill · {compiled.skill}</span>
            <span className="hint">{compiled.refs.length} referencia{compiled.refs.length === 1 ? "" : "s"} adjunta{compiled.refs.length === 1 ? "" : "s"}</span>
            <span className="spacer" />
            <Copy text={prompt} />
          </div>
          {compiled.refs.length > 0 && (
            <div className="refs">
              {compiled.refs.map((id, i) => (
                <div className="ref" key={id}>
                  <div className="ref__img">
                    <Thumb id={id} />
                  </div>
                  <span>imagen {i + 1}</span>
                </div>
              ))}
            </div>
          )}
          <Issues issues={compiled.issues} />
          <textarea className="textarea textarea--mono" rows={10} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        </>
      )}
    </Modal>
  );
}

function VoiceCard({ asset, onPatch }: { asset: Asset; onPatch: (patch: { voice?: Asset["voice"] | null }) => Promise<void> | void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const v = asset.voice ?? { provider: "elevenlabs", design: "", sample: "" };
  const set = (patch: Partial<NonNullable<Asset["voice"]>>) => onPatch({ voice: { ...v, ...patch } });
  const generate = async () => {
    setBusy(true);
    try {
      await api(`/api/library/${asset.id}/voice`, { body: {} });
      toast("Voz y vídeo de voz listos", "ok");
      window.location.reload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="stack">
        <Field label="Diseño de la voz" aside={<span className="badge">inglés</span>} hint="Sexo, rango de edad visible, acento, timbre y actitud.">
          <TextArea value={v.design} onCommit={(design) => set({ design })} placeholder="Female, late twenties, soft Castilian Spanish accent, low warm timbre, restrained" />
        </Field>
        <Field label="Frase de muestra" hint="Pangrama fonético con etiquetas de emoción ([whispers], [sighs]…). De 5 a 15 s leído.">
          <TextArea value={v.sample} onCommit={(sample) => set({ sample })} />
        </Field>
        <Field label="Id de voz de ElevenLabs" hint={`Opcional. Con cuenta propia: voz diseñada o clonada. Sin ella: ${VOICE_MODELS[1].label}.`}>
          <Input value={v.voiceId ?? ""} onCommit={(voiceId) => set({ voiceId: voiceId || undefined })} />
        </Field>
        {v.clipMediaId && (
          <div className="stack-s">
            <span className="label">Clip de referencia</span>
            <audio src={mediaUrl(v.clipMediaId)} controls style={{ width: "100%" }} />
            {v.videoMediaId && <span className="hint">Vídeo de voz listo (fondo negro, segundos enteros): se adjunta como @video en los planos con diálogo.</span>}
          </div>
        )}
        <div>
          <button className="btn" onClick={generate} disabled={busy || !v.sample.trim()}>
            {busy ? <span className="spinner" /> : <Icon name="mic" size={14} />} {v.clipMediaId ? "Regenerar voz" : "Generar voz"}
          </button>
        </div>
      </div>
    </>
  );
}

/**
 * The @slug of an asset, shot or resource: how it is called from any text
 * field. Lower-case, digits and hyphens; the server checks it is unique.
 */
export function SlugInput({ value, onCommit }: { value: string; onCommit: (slug: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const clean = (s: string) => s.toLowerCase().replace(/^@/, "").replace(/[^a-z0-9-]/g, "-").replace(/-{2,}/g, "-");
  const commit = () => {
    const next = clean(v).replace(/^-+|-+$/g, "");
    if (next && next !== value) onCommit(next);
    else setV(value);
  };
  return (
    <label className="slug-input" title="Escribe @ en cualquier campo para llamarlo">
      <Icon name="at" size={13} />
      <input value={v} onChange={(e) => setV(clean(e.target.value))} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} aria-label="Identificador para mencionar con @" spellCheck={false} maxLength={32} />
      <Copy text={`@${value}`} />
    </label>
  );
}

/** Card used in asset grids (project and library). */
export function AssetCard({ asset, selected, onClick }: { asset: Asset; selected?: boolean; onClick: () => void }) {
  const cover = asset.refs.find((r) => r.role === "sheet" || r.role === "plate" || r.role === "object") ?? asset.refs[0];
  return (
    <button className="asset-card" aria-pressed={selected} onClick={onClick}>
      <div className="asset-card__img">
        <Thumb id={cover?.mediaId} fallback={<Icon name="image" size={20} />} />
      </div>
      <div className="asset-card__meta">
        <b>{asset.name}</b>
        <span>
          <span className="mono">@{asset.slug}</span> · {asset.refs.length ? `${asset.refs.length} ref.` : "sin referencias"}
        </span>
      </div>
    </button>
  );
}

