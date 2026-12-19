"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { mediaUrl } from "./api";
import type { Issue } from "@/lib/prompting/lint";

export function Field({ label, hint, aside, children }: { label: string; hint?: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="field">
      <span className="label">
        <span>{label}</span>
        {aside}
      </span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

/** Textarea that grows with its content and commits on blur (or debounced while typing). */
export function TextArea({
  value,
  onCommit,
  rows = 2,
  mono,
  placeholder,
  maxHeight = 420,
  bare,
}: {
  value: string;
  onCommit: (v: string) => void;
  rows?: number;
  mono?: boolean;
  placeholder?: string;
  maxHeight?: number;
  bare?: boolean;
}) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => setV(value), [value]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, maxHeight)}px`;
  }, [v, maxHeight]);
  const commit = (next: string) => {
    clearTimeout(timer.current);
    if (next !== value) onCommit(next);
  };
  return (
    <textarea
      ref={ref}
      className={`textarea${mono ? " textarea--mono" : ""}${bare ? " textarea--bare" : ""}`}
      rows={rows}
      value={v}
      placeholder={placeholder}
      onChange={(e) => {
        setV(e.target.value);
        clearTimeout(timer.current);
        const next = e.target.value;
        timer.current = setTimeout(() => commit(next), 900);
      }}
      onBlur={(e) => commit(e.target.value)}
    />
  );
}

export function Input({ value, onCommit, type = "text", placeholder, ...rest }: { value: string | number; onCommit: (v: string) => void; type?: string; placeholder?: string; min?: number; max?: number; step?: number }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <input
      className="input"
      type={type}
      value={v}
      placeholder={placeholder}
      {...rest}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== String(value) && onCommit(v)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

/** A list of short lines edited as one textarea, one item per line. */
export function LinesField({ label, hint, value, onCommit, placeholder }: { label: string; hint?: string; value: string[]; onCommit: (v: string[]) => void; placeholder?: string }) {
  return (
    <Field label={label} hint={hint}>
      <TextArea value={value.join("\n")} placeholder={placeholder} onCommit={(t) => onCommit(t.split("\n").map((l) => l.trim()).filter(Boolean))} />
    </Field>
  );
}

export function Thumb({ id, alt = "", fallback }: { id?: string | null; alt?: string; fallback?: React.ReactNode }) {
  return id ? <img src={mediaUrl(id)} alt={alt} loading="lazy" draggable={false} /> : <>{fallback ?? null}</>;
}

export function Issues({ issues, limit }: { issues: Issue[]; limit?: number }) {
  if (!issues.length)
    return (
      <div className="row hint">
        <span className="dot dot--ok" /> Cumple las buenas prácticas de la biblia de producción.
      </div>
    );
  const list = limit ? issues.slice(0, limit) : issues;
  return (
    <div className="issues">
      {list.map((i, k) => (
        <div key={i.rule + k} className={`issue${i.severity === "error" ? " issue--error" : ""}`}>
          <span className={`dot ${i.severity === "error" ? "dot--err" : i.severity === "warning" ? "dot--warn" : ""}`} />
          <div>
            {i.message}
            <small>{i.source}</small>
          </div>
        </div>
      ))}
      {limit && issues.length > limit && <span className="hint">y {issues.length - limit} más…</span>}
    </div>
  );
}

export function Modal({ open, title, children, footer, onClose }: { open: boolean; title: string; children: React.ReactNode; footer?: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="modal" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="modal__head row">
        <h3>{title}</h3>
        <span className="spacer" />
        <button className="btn btn--ghost btn--icon btn--sm" onClick={onClose} aria-label="Cerrar">
          <Icon name="close" />
        </button>
      </div>
      <div className="modal__body">{children}</div>
      {footer && <div className="modal__foot">{footer}</div>}
    </dialog>
  );
}

export function StatusDot({ status }: { status?: string }) {
  const cls = status === "done" ? "dot--ok" : status === "failed" || status === "cancelled" ? "dot--err" : status === "queued" || status === "running" ? "dot--run" : "";
  return <span className={`dot ${cls}`} />;
}

export function Copy({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      className="btn btn--ghost btn--sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setOk(true);
        setTimeout(() => setOk(false), 1400);
      }}
    >
      <Icon name={ok ? "check" : "copy"} size={14} /> {ok ? "Copiado" : "Copiar"}
    </button>
  );
}

/** A folded section: a quiet header with an optional one-line peek of what is inside. */
export function Disclosure({ title, peek, open, onToggle, children, badge }: { title: string; peek?: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode; badge?: React.ReactNode }) {
  return (
    <section className="disc" data-open={open}>
      <button className="disc__head" onClick={onToggle} aria-expanded={open}>
        <span>{title}</span>
        {badge}
        {!open && peek ? <span className="disc__peek">{peek}</span> : <span className="spacer" />}
        <span className="chev">
          <Icon name="chevron" size={14} />
        </span>
      </button>
      {open && <div className="disc__body">{children}</div>}
    </section>
  );
}

/** Right-hand drawer over the page. Escape or the scrim closes it. */
export function Drawer({ title, onClose, children, actions }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode; actions?: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="drawer-scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={typeof title === "string" ? title : undefined}>
        <div className="drawer__head">
          <h3>{title}</h3>
          {actions}
          <button className="btn btn--ghost btn--icon btn--sm" onClick={onClose} aria-label="Cerrar">
            <Icon name="close" />
          </button>
        </div>
        <div className="drawer__body">{children}</div>
      </aside>
    </>
  );
}
