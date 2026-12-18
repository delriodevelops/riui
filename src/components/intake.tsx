"use client";
import { useRef, useState } from "react";
import type { IntakeReport } from "@/lib/domain/types";
import { api, uploadFile } from "./api";
import { Icon } from "./icons";

/**
 * Drop-anything intake, client side: read text files, upload media, then let
 * the server sort it all (POST /api/projects/:id/intake). Used when creating
 * a project, on its home and in the gallery.
 */

const TEXT_EXT = /\.(txt|md|markdown|fountain|fdx|csv|json|srt|vtt|rtf)$/i;
const MEDIA_MIME = /^(image\/(png|jpeg|webp|gif)|video\/(mp4|quicktime|webm)|audio\/(mpeg|wav|x-wav|wave|mp4|x-m4a|aac|ogg|webm))$/;
/** Pasted text longer than this is treated as a document (it may be the whole script). */
const LONG_NOTE = 600;

const isText = (f: File) => f.type.startsWith("text/") || TEXT_EXT.test(f.name);

async function readText(f: File): Promise<string> {
  const raw = await f.text();
  // Final Draft is XML: keep the words, drop the tags.
  return /\.fdx$/i.test(f.name) ? raw.replace(/<\/Paragraph>/g, "\n").replace(/<[^>]+>/g, "").replace(/\n{3,}/g, "\n\n").trim() : raw;
}

export type IntakeStage = null | { stage: "upload"; done: number; total: number } | { stage: "organize" };

export function useIntake() {
  const [stage, setStage] = useState<IntakeStage>(null);

  /** Returns the report, plus the names of files that could not be read. */
  const run = async (projectId: string, files: File[], notes: string, opts: { organize?: boolean; provider?: string } = {}) => {
    const skipped: string[] = [];
    const docs: { name: string; text: string }[] = [];
    const media: File[] = [];
    for (const f of files) {
      if (isText(f)) docs.push({ name: f.name, text: await readText(f) });
      else if (MEDIA_MIME.test(f.type)) media.push(f);
      else skipped.push(f.name);
    }
    let shortNotes = notes.trim();
    if (shortNotes.length > LONG_NOTE) {
      docs.unshift({ name: "Texto pegado", text: shortNotes });
      shortNotes = "";
    }
    const uploaded: { mediaId: string; name: string }[] = [];
    setStage({ stage: "upload", done: 0, total: media.length });
    // Three uploads at a time: fast without flooding the dev server.
    const queue = [...media];
    await Promise.all(
      Array.from({ length: Math.min(3, queue.length) }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) {
          try {
            const m = await uploadFile(f);
            uploaded.push({ mediaId: m.id, name: f.name });
          } catch {
            skipped.push(f.name);
          }
          setStage({ stage: "upload", done: uploaded.length + skipped.length, total: media.length });
        }
      }),
    );
    if (!uploaded.length && !docs.length && !shortNotes) {
      setStage(null);
      return { report: null, skipped };
    }
    setStage({ stage: "organize" });
    try {
      const report = await api<IntakeReport>(`/api/projects/${projectId}/intake`, { body: { notes: shortNotes, files: uploaded, docs, organize: opts.organize, provider: opts.provider } });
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
      <button type="button" className="btn btn--sm" onClick={() => input.current?.click()} disabled={disabled}>
        <Icon name="upload" size={14} /> Elegir archivos
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept="image/*,video/*,audio/*,.txt,.md,.fountain,.fdx,.csv,.json,.srt"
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
          <button type="button" className="btn btn--ghost btn--icon btn--sm" onClick={() => onRemove(i)} aria-label={`Quitar ${f.name}`}>
            <Icon name="close" size={12} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What the assistant understood from the last drop: summary, what it created, and its questions. */
export function IntakeCard({ report, onAsk, onDismiss }: { report: IntakeReport; onAsk: (q: string) => void; onDismiss: () => void }) {
  return (
    <section className="intake-card" aria-label="Lo que he entendido">
      <div className="row">
        <span className="badge badge--accent">
          <Icon name="sparkle" size={11} /> Lo que he entendido
        </span>
        <span className="spacer" />
        <button className="btn btn--ghost btn--icon btn--sm" onClick={onDismiss} aria-label="Cerrar resumen">
          <Icon name="close" size={13} />
        </button>
      </div>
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
      {report.questions.length > 0 && (
        <div className="stack-s">
          <span className="label">Para afinar</span>
          {report.questions.map((q) => (
            <button key={q} className="intake-q" onClick={() => onAsk(q)}>
              <span>{q}</span>
              <span className="faint">Responder</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
