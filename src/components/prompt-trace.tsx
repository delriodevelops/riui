"use client";
import { useMemo, useState } from "react";
import type { PromptTrace, TraceReference, TraceSource } from "@/lib/prompting/trace";
import { Disclosure, NativeDisclosure } from "./ui";
import { useProject } from "./project-context";

/**
 * "Where did this prompt come from?" The manifest is computed by the prompt
 * engine from the same context it compiled, never guessed from the prompt text.
 */

const KIND_LABEL: Record<TraceSource["kind"], string> = {
  asset: "Asset",
  shot: "Plano",
  bible: "Biblia",
  continuity: "Continuidad",
  dialogue: "Diálogo",
  mention: "Mención",
  repair: "Retoque",
  project: "Proyecto",
  spatial: "Vista espacial",
};

const ORIGIN_LABEL: Record<TraceReference["origin"], string> = {
  asset: "referencia del asset",
  "edit-base": "fotograma base de la edición",
  set: "decorado",
  mention: "mención del proyecto",
  keyframe: "fotograma inicial",
  dialogue: "audio de diálogo",
  voice: "vídeo de voz",
  "voice-sheet": "hoja de voz",
};

const STATUS_LABEL: Record<TraceSource["status"], string> = {
  used: "usada",
  fallback: "de respaldo",
  advisory: "solo para avisos",
  unused: "no usada en este prompt",
};

function valueText(value: TraceSource["value"]): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.join(" · ") || "—";
  return String(value);
}

function SourceRow({ source, label }: { source: TraceSource; label: string }) {
  return (
    <li>
      <div className="trace-row__head">
        <span>{label}</span>
        {source.status !== "used" && <span className="badge">{STATUS_LABEL[source.status]}</span>}
      </div>
      <code>{valueText(source.value)}</code>
      {source.note && <small>{source.note}</small>}
    </li>
  );
}

export function PromptOrigin({ trace }: { trace: PromptTrace }) {
  const { assetMap, project } = useProject();
  const [open, setOpen] = useState(false);
  const used = trace.sources.filter((source) => source.status === "used" || source.status === "fallback");
  const other = trace.sources.filter((source) => source.status !== "used" && source.status !== "fallback");
  const labelFor = useMemo(
    () => (source: TraceSource) => {
      if (source.kind === "asset") {
        const name = source.id ? assetMap[source.id]?.name : undefined;
        return `${name ? `«${name}»` : "Asset"} · ${source.field}`;
      }
      if (source.kind === "shot") {
        const title = project.shots.find((shot) => shot.id === source.id)?.title;
        return `${title ? `Plano «${title}»` : "Plano"} · ${source.field}`;
      }
      if (source.kind === "continuity") return `Continuidad · ${source.field}`;
      if (source.kind === "bible") return `Biblia · ${source.field}`;
      if (source.kind === "project") return `Proyecto · ${source.field}`;
      return `${KIND_LABEL[source.kind]}${source.id ? ` · ${source.field}` : ` · ${source.field}`}`;
    },
    [assetMap, project.shots],
  );
  const referenceLabel = (ref: TraceReference) =>
    ref.assetId ? assetMap[ref.assetId]?.name ?? ref.label ?? ref.assetId : ref.label ?? ORIGIN_LABEL[ref.origin];

  return (
    <Disclosure
      title="Origen del prompt"
      peek={`${trace.skill} · ${used.length} entradas · ${trace.references.length} referencias`}
      open={open}
      onToggle={() => setOpen((value) => !value)}
    >
      <div className="trace-box">
        <p className="hint" style={{ margin: 0 }}>
          Calculado por el motor con el mismo contexto que compiló el prompt, no buscando coincidencias en el texto. «Usada» significa que contribuyó a este
          prompt o a sus referencias; una entrada no usada aquí no es un error.
        </p>
        <div className="trace-section">
          <h5>Entradas usadas</h5>
          {used.length ? (
            <ul className="trace-list">
              {used.map((source) => <SourceRow key={source.key} source={source} label={labelFor(source)} />)}
            </ul>
          ) : (
            <p className="hint">El prompt se compone con valores por defecto; no hay entradas de texto que mostrar.</p>
          )}
        </div>
        <div className="trace-section">
          <h5>Referencias adjuntas, en orden</h5>
          {trace.references.length ? (
            <ol className="trace-refs">
              {trace.references.map((ref, index) => (
                <li key={`${ref.tag}-${index}`}>
                  <code>{ref.tag}</code> <b>{referenceLabel(ref)}</b>
                  <span className="hint"> · {ORIGIN_LABEL[ref.origin]} · rol {ref.role}</span>
                  <small>{ref.scope}</small>
                </li>
              ))}
            </ol>
          ) : (
            <p className="hint">Este prompt no adjunta referencias.</p>
          )}
        </div>
        {other.length > 0 && (
          <NativeDisclosure title={`Entradas no usadas o solo para avisos (${other.length})`} className="disc--inner">
            <ul className="trace-list">
              {other.map((source) => <SourceRow key={source.key} source={source} label={labelFor(source)} />)}
            </ul>
          </NativeDisclosure>
        )}
        <p className="hint mono" style={{ margin: 0 }}>
          {trace.model} · {trace.target} · {trace.promptHash}
        </p>
      </div>
    </Disclosure>
  );
}
