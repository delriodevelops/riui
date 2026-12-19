"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
export function Disclosure({ title, peek, open, onToggle, children, badge, className }: { title: string; peek?: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode; badge?: React.ReactNode; className?: string }) {
  return (
    <section className={`disc${className ? ` ${className}` : ""}`} data-open={open}>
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

/** Native `<details>` with the same disclosure look, for sections that do not need controlled state. */
export function NativeDisclosure({ title, peek, badge, children, className }: { title: React.ReactNode; peek?: React.ReactNode; badge?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <details className={`disc disc--native${className ? ` ${className}` : ""}`}>
      <summary className="disc__head">
        <span>{title}</span>
        {badge}
        {peek ? <span className="disc__peek">{peek}</span> : <span className="spacer" />}
        <span className="chev">
          <Icon name="chevron" size={14} />
        </span>
      </summary>
      <div className="disc__body">{children}</div>
    </details>
  );
}

/** Key/value rows for a technical summary (model, ratio, skill, cost). */
export function TechFacts({ rows }: { rows: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="tech-facts">
      {rows.map((row) => (
        <div key={row.label} className="tech-facts__row">
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Ordered reference thumbnails inside a technical section; each downloads its image. */
export function RefThumbs({ ids, label = "imagen" }: { ids: string[]; label?: string }) {
  if (!ids.length) return <span className="hint">Sin referencias adjuntas: este paso va solo con texto.</span>;
  return (
    <div className="tech-refs">
      {ids.map((id, index) => (
        <a key={`${id}-${index}`} className="tech-ref" href={mediaUrl(id)} download title="Descargar referencia">
          <span className="tech-ref__img">
            <img src={mediaUrl(id)} alt="" />
          </span>
          <span className="mono">{label} {index + 1}</span>
        </a>
      ))}
    </div>
  );
}

export interface PickerOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

/**
 * Accessible custom select: a compact trigger plus a floating listbox with
 * keyboard navigation. Replaces native selects where the options carry a
 * hint (models, providers) and where the OS menu feels out of place.
 */
export function Picker({
  value,
  options,
  onChange,
  label,
  placeholder = "Elegir…",
  size = "md",
  leading,
  className,
  placement = "bottom",
  disabled,
}: {
  value: string;
  options: PickerOption[];
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  size?: "sm" | "md";
  leading?: string;
  className?: string;
  placement?: "top" | "bottom";
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const listId = `${id}-listbox`;
  const optionId = (index: number) => `${id}-opt-${index}`;
  const selected = options.find((option) => option.value === value);

  const close = (focus = false) => {
    setOpen(false);
    if (focus) requestAnimationFrame(() => trigger.current?.focus());
  };
  const openMenu = () => {
    if (disabled || !options.length) return;
    setCoords(null);
    const current = options.findIndex((option) => option.value === value);
    setActive(current >= 0 ? current : Math.max(0, options.findIndex((option) => !option.disabled)));
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (option.value !== value) onChange(option.value);
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const step = (dir: 1 | -1) => {
    if (!options.length) return;
    let next = active;
    for (let i = 0; i < options.length; i++) {
      next = (next + dir + options.length) % options.length;
      if (!options[next].disabled) {
        setActive(next);
        return;
      }
    }
  };
  const firstEnabled = options.findIndex((option) => !option.disabled);
  const lastEnabled = options.length - 1 - [...options].reverse().findIndex((option) => !option.disabled);

  const place = () => {
    const el = trigger.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(Math.max(r.width, 240), Math.max(200, vw - 16));
    const left = Math.min(Math.max(8, r.left), Math.max(8, vw - width - 8));
    const below = vh - r.bottom - 12;
    const above = r.top - 12;
    const estimated = Math.min(320, Math.max(150, options.length * 54 + 12));
    const openUp = placement === "top" ? above >= Math.min(estimated, below) || below < 180 : below < estimated && above > below;
    const available = Math.max(140, Math.min(340, openUp ? above : below));
    const measured = menu.current?.offsetHeight ?? Math.min(estimated, available);
    const height = Math.min(measured, available);
    const top = openUp ? Math.max(8, r.top - height - 6) : Math.min(vh - height - 8, r.bottom + 6);
    setCoords({ top, left, width, maxHeight: available });
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const onResize = () => place();
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && menu.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (trigger.current?.contains(target) || menu.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const el = document.getElementById(optionId(active));
    el?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, open]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (!open) {
        openMenu();
        return;
      }
      step(event.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (event.key === "Home" && open) {
      event.preventDefault();
      event.stopPropagation();
      if (firstEnabled >= 0) setActive(firstEnabled);
      return;
    }
    if (event.key === "End" && open) {
      event.preventDefault();
      event.stopPropagation();
      if (lastEnabled >= 0) setActive(lastEnabled);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && open) {
      event.preventDefault();
      event.stopPropagation();
      choose(active);
      return;
    }
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === "Tab" && open) setOpen(false);
  };

  const menuNode =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menu}
            id={listId}
            role="listbox"
            aria-label={label}
            className={`picker__menu${coords ? " is-placed" : ""}`}
            style={
              coords
                ? { top: coords.top, left: coords.left, width: coords.width, maxHeight: coords.maxHeight }
                : { top: 0, left: 0, visibility: "hidden" }
            }
          >
            {options.map((option, index) => (
              <div
                key={option.value}
                id={optionId(index)}
                role="option"
                aria-selected={option.value === value}
                aria-disabled={option.disabled || undefined}
                className={`picker__option${index === active ? " is-active" : ""}${option.value === value ? " is-selected" : ""}${option.disabled ? " is-disabled" : ""}`}
                onPointerMove={() => {
                  if (!option.disabled) setActive(index);
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(index)}
              >
                <span className="picker__option-text">
                  <span className="picker__option-label">{option.label}</span>
                  {option.hint && <span className="picker__option-hint">{option.hint}</span>}
                </span>
                {option.value === value && <Icon name="check" size={14} />}
              </div>
            ))}
            {!options.length && <span className="picker__empty">Sin opciones disponibles</span>}
          </div>,
          trigger.current?.closest("dialog[open]") ?? document.body,
        )
      : null;

  return (
    <div className={`picker picker--${size}${className ? ` ${className}` : ""}`}>
      <button
        ref={trigger}
        type="button"
        className="picker__trigger"
        disabled={disabled}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? optionId(active) : undefined}
      >
        {leading && <Icon name={leading} size={14} />}
        <span className={`picker__value${selected ? "" : " is-placeholder"}`}>{selected?.label ?? placeholder}</span>
        <span className="picker__chev" aria-hidden="true">
          <Icon name="chevron" size={13} />
        </span>
      </button>
      {menuNode}
    </div>
  );
}

/** Right-hand drawer over the page. Escape or the scrim closes it. */
export function Drawer({ title, onClose, children, actions, wide }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode; actions?: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="drawer-scrim" onClick={onClose} />
      <aside className={`drawer${wide ? " drawer--wide" : ""}`} role="dialog" aria-label={typeof title === "string" ? title : undefined}>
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
