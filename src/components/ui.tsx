"use client";
import { Button } from "@/components/ui/button";
import { TextControl, InputControl } from "@/components/ui/input";
import { cloneElement, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Dialog, Popover, Select } from "radix-ui";
import { Command } from "cmdk";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { Icon } from "./icons";
import { mediaUrl } from "./api";
import type { Issue } from "@/lib/prompting/lint";

export function Field({
  label,
  hint,
  aside,
  children,
}: {
  label: string;
  hint?: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const hintId = `${id}-hint`;
  const directControl =
    isValidElement(children) &&
    ((typeof children.type === "string" && ["input", "select", "textarea"].includes(children.type)) ||
      children.type === InputControl ||
      children.type === TextControl ||
      children.type === Input ||
      children.type === TextArea);
  const control = directControl ? (
    cloneElement(children as React.ReactElement<{ id?: string; "aria-describedby"?: string }>, {
      id: (children.props as { id?: string }).id ?? id,
      "aria-describedby": hint ? hintId : undefined,
    })
  ) : (
    <div role="group" aria-labelledby={labelId} aria-describedby={hint ? hintId : undefined}>
      {children}
    </div>
  );
  return (
    <div className="field">
      <span className="label">
        {directControl ? (
          <label htmlFor={(children.props as { id?: string }).id ?? id}>{label}</label>
        ) : (
          <span id={labelId}>{label}</span>
        )}
        {aside}
      </span>
      {control}
      {hint && (
        <span id={hintId} className="hint">
          {hint}
        </span>
      )}
    </div>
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
  id,
  "aria-describedby": describedBy,
}: {
  value: string;
  onCommit: (v: string) => void;
  rows?: number;
  mono?: boolean;
  placeholder?: string;
  maxHeight?: number;
  bare?: boolean;
  id?: string;
  "aria-describedby"?: string;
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
    <TextControl
      ref={ref}
      className={`textarea${mono ? " textarea--mono" : ""}${bare ? " textarea--bare" : ""}`}
      id={id}
      aria-describedby={describedBy}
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

export function Input({
  value,
  onCommit,
  type = "text",
  placeholder,
  id,
  "aria-describedby": describedBy,
  ...rest
}: {
  value: string | number;
  onCommit: (v: string) => void;
  type?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  id?: string;
  "aria-describedby"?: string;
}) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <InputControl
      className="input"
      id={id}
      aria-describedby={describedBy}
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
export function LinesField({
  label,
  hint,
  value,
  onCommit,
  placeholder,
}: {
  label: string;
  hint?: string;
  value: string[];
  onCommit: (v: string[]) => void;
  placeholder?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <TextArea
        value={value.join("\n")}
        placeholder={placeholder}
        onCommit={(t) =>
          onCommit(
            t
              .split("\n")
              .map((l) => l.trim())
              .filter(Boolean),
          )
        }
      />
    </Field>
  );
}

export function Thumb({
  id,
  alt = "",
  fallback,
}: {
  id?: string | null;
  alt?: string;
  fallback?: React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [id]);
  return id && !failed ? (
    <img src={mediaUrl(id)} alt={alt} loading="lazy" draggable={false} onError={() => setFailed(true)} />
  ) : (
    <>{fallback ?? null}</>
  );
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
          <span
            className={`dot ${i.severity === "error" ? "dot--err" : i.severity === "warning" ? "dot--warn" : ""}`}
          />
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

export function Modal({
  open,
  title,
  children,
  footer,
  onClose,
  className,
}: {
  open: boolean;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  onClose: () => void;
  className?: string;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          data-slot="dialog-content"
          aria-describedby={undefined}
          className={`modal ${className ?? ""}`}
        >
          <div className="modal__head row">
            <Dialog.Title>{title}</Dialog.Title>
            <span className="spacer" />
            <Dialog.Close asChild>
              <Button type="button" variant="ghost" size="sm" className="btn--icon" aria-label="Cerrar">
                <Icon name="close" />
              </Button>
            </Dialog.Close>
          </div>
          <div className="modal__body">{children}</div>
          {footer && <div className="modal__foot">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function StatusDot({ status }: { status?: string }) {
  const cls =
    status === "done"
      ? "dot--ok"
      : status === "failed" || status === "cancelled"
        ? "dot--err"
        : status === "queued" || status === "running"
          ? "dot--run"
          : "";
  return <span className={`dot ${cls}`} />;
}

export function Copy({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "ok" | "failed">("idle");
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setState("ok");
          setTimeout(() => setState("idle"), 1400);
        } catch {
          setState("failed");
          setTimeout(() => setState("idle"), 3000);
        }
      }}
      aria-live="polite"
    >
      <Icon name={state === "ok" ? "check" : "copy"} size={14} />{" "}
      {state === "ok" ? "Copiado" : state === "failed" ? "No se pudo copiar" : "Copiar"}
    </Button>
  );
}

/** A folded section: a quiet header with an optional one-line peek of what is inside. */
export function Disclosure({
  title,
  icon,
  peek,
  open,
  onToggle,
  children,
  badge,
  className,
}: {
  title: React.ReactNode;
  icon?: string;
  peek?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
}) {
  return (
    <Collapsible open={open} onOpenChange={onToggle} className={`disc ${className ?? ""}`} data-open={open}>
      <CollapsibleTrigger className="disc__head">
        {icon && <Icon name={icon} size={16} />}<span>{title}</span>
        {badge}
        {!open && peek ? <span className="disc__peek">{peek}</span> : <span className="spacer" />}
        <span className="chev">
          <Icon name="chevron" size={15} />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="disc__body">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function NativeDisclosure({
  title,
  peek,
  badge,
  children,
  className,
  defaultOpen = false,
}: {
  title: React.ReactNode;
  peek?: React.ReactNode;
  badge?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Disclosure
      title={title}
      peek={peek}
      badge={badge}
      open={open}
      onToggle={() => setOpen(!open)}
      className={className}
    >
      {children}
    </Disclosure>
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
          <span className="mono">
            {label} {index + 1}
          </span>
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
  /** Optional leading mark shown in the trigger (when selected) and in the option row. */
  icon?: React.ReactNode;
  badge?: React.ReactNode;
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
  searchable = false,
  searchPlaceholder = "Buscar…",
}: {
  value: string;
  options: PickerOption[];
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  size?: "sm" | "md";
  leading?: string | React.ReactNode;
  className?: string;
  placement?: "top" | "bottom";
  disabled?: boolean;
  /** Show a search field at the top of the menu; useful for long model lists. */
  searchable?: boolean;
  searchPlaceholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  const trigger = (
    <Button type="button" className="picker__trigger" aria-label={label} disabled={disabled || !options.length}>
      {selected?.icon ?? (typeof leading === "string" ? <Icon name={leading} size={15} /> : leading)}
      <span className={`picker__value${selected ? "" : " is-placeholder"}`}>{selected?.label ?? placeholder}</span>
      <ChevronsUpDown size={15} aria-hidden />
    </Button>
  );
  const item = (o: PickerOption) => (
    <>
      {o.badge && <span className="picker__option-badge">{o.badge}</span>}
      {o.icon && <span className="picker__option-icon">{o.icon}</span>}
      <span className="picker__option-text">
        <span className="picker__option-label">{o.label}</span>
        {o.hint && <span className="picker__option-hint">{o.hint}</span>}
      </span>
      {value === o.value && <Check size={16} aria-hidden />}
    </>
  );
  // Radix reserves the empty string for clearing a select. Empty is a real choice in RIUI.
  const key = (v: string) => "v:" + v;
  function choose(v: string) {
    setOpen(false);
    if (v !== value) onChange(v);
  }
  return (
    <div className={`picker picker--${size} ${className ?? ""}`}>
      {searchable ? (
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger asChild>{trigger}</Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              data-slot="popover-content"
              className="select-popup search-popup"
              side={placement}
              sideOffset={5}
              collisionPadding={10}
              align="start"
              aria-label={label}
            >
              <Command label={label} loop>
                <div className="command-search">
                  <Search size={16} />
                  <Command.Input placeholder={searchPlaceholder} aria-label={searchPlaceholder} />
                </div>
                <Command.List>
                  <Command.Empty className="picker__empty">Sin resultados</Command.Empty>
                  {options.map((o) => (
                    <Command.Item
                      key={o.value}
                      value={key(o.value)}
                      keywords={[o.label, o.hint ?? ""]}
                      disabled={o.disabled}
                      onSelect={() => choose(o.value)}
                      className="picker__option"
                    >
                      {item(o)}
                    </Command.Item>
                  ))}
                </Command.List>
              </Command>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      ) : (
        <Select.Root
          value={key(value)}
          onValueChange={(v) => choose(v.slice(2))}
          disabled={disabled || !options.length}
        >
          <Select.Trigger asChild>{trigger}</Select.Trigger>
          <Select.Portal>
            <Select.Content
              data-slot="select-content"
              className="select-popup"
              position="popper"
              side={placement}
              align="start"
              sideOffset={5}
              collisionPadding={10}
            >
              <Select.Viewport>
                {options.map((o) => (
                  <Select.Item
                    key={o.value}
                    value={key(o.value)}
                    textValue={o.label}
                    disabled={o.disabled}
                    className="picker__option"
                  >
                    <Select.ItemText asChild>
                      <span className="select-item-inner">{item(o)}</span>
                    </Select.ItemText>
                  </Select.Item>
                ))}
              </Select.Viewport>
            </Select.Content>
          </Select.Portal>
        </Select.Root>
      )}
    </div>
  );
}

/** Right-hand drawer over the page. Escape or the scrim closes it. */
export function Drawer({
  title,
  onClose,
  children,
  actions,
  wide,
  expanded,
}: {
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  actions?: React.ReactNode;
  wide?: boolean;
  expanded?: boolean;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="drawer-scrim" />
        <Dialog.Content
          data-slot="sheet-content"
          aria-describedby={undefined}
          className={`drawer${wide ? " drawer--wide" : ""}${expanded ? " drawer--expanded" : ""}`}
        >
          <div className="drawer__head">
            <Dialog.Title asChild>
              <h3>{title}</h3>
            </Dialog.Title>
            {actions}
            <Dialog.Close asChild>
              <Button variant="ghost" size="sm" className="btn--icon" aria-label="Cerrar">
                <Icon name="close" />
              </Button>
            </Dialog.Close>
          </div>
          <div className="drawer__body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
