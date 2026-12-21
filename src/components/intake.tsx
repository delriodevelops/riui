"use client";
import { NativeDisclosure as FoldPanel } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import { useRef, useState } from "react";
import type { IntakeReport } from "@/lib/domain/types";
import { api, uploadFile } from "./api";
import { Icon } from "./icons";

/**
 * Drop-anything intake, client side: read text files, upload media, then let
 * the server sort it all (POST /api/projects/:id/intake). Used when creating
 * a project, on its home and in the gallery.
 */

/** Pasted text longer than this is treated as a document (it may be the whole script). */
const LONG_NOTE = 600;

export type IntakeStage = null | { stage: "upload"; done: number; total: number } | { stage: "organize" };

export function useIntake() {
  const [stage, setStage] = useState<IntakeStage>(null);

  /** Returns the report, plus the names of files that could not be read. */
  const run = async (projectId: string, files: File[], notes: string, opts: { organize?: boolean; provider?: string; complete?: boolean } = {}) => {
    const skipped: string[] = [];
    const docs: { name: string; text: string }[] = [];
    let shortNotes = notes.trim();
    if (shortNotes.length > LONG_NOTE) {
      docs.unshift({ name: "Texto pegado", text: shortNotes });
      shortNotes = "";
    }
    const uploaded: { mediaId: string; name: string }[] = [];
    setStage({ stage: "upload", done: 0, total: files.length });
    // Three uploads at a time: fast without flooding the dev server.
    const queue = [...files];
    await Promise.all(
      Array.from({ length: Math.min(3, queue.length) }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) {
          try {
            const m = await uploadFile(f);
            uploaded.push({ mediaId: m.id, name: f.name });
          } catch {
            skipped.push(f.name);
          }
          setStage({ stage: "upload", done: uploaded.length + skipped.length, total: files.length });
        }
      }),
    );
    if (!uploaded.length && !docs.length && !shortNotes) {
      setStage(null);
      return { report: null, skipped };
    }
    setStage({ stage: "organize" });
    try {
      const report = await api<IntakeReport>(`/api/projects/${projectId}/intake`, { body: { notes: shortNotes, files: uploaded, docs, organize: opts.organize, provider: opts.provider, complete: opts.complete } });
      return { report, skipped };
    } finally {
      setStage(null);
    }
  };
  return { stage, run };
}

export function stageText(s: IntakeStage, organize = true) {
  if (!s) return "";
  if (s.stage === "upload") return s.total ? `Subiendo ${s.done} de ${s.total}…` : "Preparando…";
  return organize ? "La IA está ordenando tu material…" : "Guardando…";
}

/** A drop area that also opens the file picker. It only collects files; the parent decides what to do. */
export function Dropzone({ onFiles, compact, disabled, children }: { onFiles: (files: File[]) => void; compact?: boolean; disabled?: boolean; children?: React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`drop${compact ? " drop--compact" : ""}${over ? " is-over" : ""}${disabled ? " is-disabled" : ""}`}
      onDragOver={(e) => {
        if (disabled) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled && e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]);
      }}
    >
      <Icon name="inbox" size={compact ? 18 : 22} />
      <div className="drop__text">
        {children ?? (
          <>
            <b>Suelta aquí lo que tengas</b>
            <span>Guion o notas, fotos de personajes, lugares y objetos, voces, vídeos de referencia.</span>
          </>
        )}
      </div>
      <Button type="button" variant="default" size="sm" onClick={() => input.current?.click()} disabled={disabled}>
        <Icon name="upload" size={14} /> Elegir archivos
      </Button>
      <InputControl
        ref={input}
        type="file"
        multiple
        hidden
        accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.docm,.pptx,.xlsx,.odt,.ods,.odp,.txt,.md,.fountain,.fdx,.csv,.json,.srt"
        onChange={(e) => {
          if (e.target.files?.length) onFiles([...e.target.files]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

export function FileList({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  if (!files.length) return null;
  return (
    <ul className="filelist">
      {files.map((f, i) => (
        <li key={f.name + i}>
          <Icon name={f.type.startsWith("image/") ? "image" : f.type.startsWith("video/") ? "video" : f.type.startsWith("audio/") ? "mic" : "script"} size={14} />
          <span>{f.name}</span>
          <Button type="button" variant="ghost" size="sm" className="btn--icon" onClick={() => onRemove(i)} aria-label={`Quitar ${f.name}`}>
            <Icon name="close" size={12} />
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** What the assistant understood from the last drop: summary, what it created, and its questions. */
export function IntakeCard({ report, answered, onAsk, onDismiss }: { report: IntakeReport; answered: number; onAsk: (q: string) => void; onDismiss: () => void }) {
  const original = (
    <>
      <p>{report.summary}</p>
      {report.created.length > 0 && (
        <ul className="intake-card__made">
          {report.created.map((c) => (
            <li key={c}>
              <Icon name="check" size={12} /> {c}
            </li>
          ))}
        </ul>
      )}
    </>
  );
  return (
    <section className="intake-card" aria-label="Resumen de la ingesta">
      <div className="row">
        {answered ? <span className="badge badge--ok">
          <Icon name="check" size={11} /> {answered === 1 ? "1 respuesta aplicada" : `${answered} respuestas aplicadas`}
        </span> : <span className="badge badge--accent">
          <Icon name="sparkle" size={11} /> Lo que he entendido
        </span>}
        <span className="spacer" />
        <Button variant="ghost" size="sm" className="btn--icon" onClick={onDismiss} aria-label="Cerrar resumen">
          <Icon name="close" size={13} />
        </Button>
      </div>
      {answered ? <FoldPanel className="intake-card__original" title="Ver resumen inicial">
        {original}
      </FoldPanel> : original}
      {report.documents?.filter((doc) => doc.warning).map((doc, index) => <p key={index} className="hint">{doc.name} ? {doc.warning}</p>)}
      {report.questions.length > 0 && (
        <div className="stack-s">
          <span className="label">Para afinar</span>
          {report.questions.map((q) => (
            <Button key={q} className="intake-q" onClick={() => onAsk(q)}>
              <span>{q}</span>
              <span className="faint">Responder</span>
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
