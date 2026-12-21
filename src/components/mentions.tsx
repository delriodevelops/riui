"use client";
import { TextControl } from "@/components/ui/input";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { findMentions, mentionAtCaret, searchMentionables, type MentionKind, type Mentionable } from "@/lib/domain/mentions";
import { mediaUrl } from "./api";
import { Icon } from "./icons";

/**
 * @mention autocomplete. Typing "@" in a field opens a list of everything in
 * the project (cast, places, props, shots, loose material) with a thumbnail;
 * arrows move, Enter or Tab inserts "@slug", Escape closes. The slug is the
 * only thing stored: the prompt engine resolves it.
 */

export const MENTION_KIND: Record<MentionKind, string> = {
  character: "Personaje",
  location: "Lugar",
  prop: "Objeto",
  style: "Estilo",
  shot: "Plano",
  resource: "Material",
};

export function MentionThumb({ m, size = 28 }: { m: Pick<Mentionable, "mediaId" | "mediaType" | "kind" | "label">; size?: number }) {
  return (
    <span className="m-thumb" style={{ width: size, height: size }}>
      {m.mediaId && m.mediaType === "image" ? (
        <img src={mediaUrl(m.mediaId)} alt="" loading="lazy" draggable={false} />
      ) : m.mediaType === "video" && m.mediaId ? (
        <Icon name="video" size={13} />
      ) : m.mediaType === "audio" ? (
        <Icon name="mic" size={13} />
      ) : (
        <span>{m.label.replace(/^\d+ · /, "").charAt(0).toUpperCase()}</span>
      )}
    </span>
  );
}

interface Opts {
  items: Mentionable[];
  ref: React.RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  setValue: (v: string) => void;
  placement?: "below" | "above";
}

export function useMentions({ items, ref, setValue, placement = "below" }: Opts) {
  const [q, setQ] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const listId = useId();
  const matches = useMemo(() => (q ? searchMentionables(items, q.query) : []), [q, items]);

  const sync = () => {
    const el = ref.current;
    if (!el) return;
    const next = el.selectionStart === el.selectionEnd ? mentionAtCaret(el.value, el.selectionStart ?? 0) : null;
    setQ((prev) => (prev?.start === next?.start && prev?.query === next?.query ? prev : next));
    setActive(0);
  };

  const pick = (m: Mentionable) => {
    const el = ref.current;
    if (!el || !q) return;
    const caret = el.selectionStart ?? el.value.length;
    const before = el.value.slice(0, q.start);
    const after = el.value.slice(caret);
    const spaced = /^\s/.test(after);
    const insert = `@${m.slug}${spaced ? "" : " "}`;
    setValue(before + insert + after);
    setQ(null);
    // The caret lands after the space, so the list does not reopen on the slug just inserted.
    const pos = before.length + insert.length + (spaced ? 1 : 0);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };

  /** Returns true when the key was used by the list (the field must not act on it). */
  const onKeyDown = (e: React.KeyboardEvent): boolean => {
    if (!q) return false;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setQ(null);
      return true;
    }
    if (!matches.length) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
      return true;
    }
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      pick(matches[active]);
      return true;
    }
    return false;
  };

  const open = !!q && (matches.length > 0 || q.query.length > 0);
  const popover = open ? (
    <div className={`m-pop m-pop--${placement}`} role="listbox" id={listId} aria-label="Menciones">
      {matches.length ? (
        matches.map((m, i) => (
          <div
            key={m.kind + m.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            className="m-opt"
            onMouseDown={(e) => {
              e.preventDefault();
              pick(m);
            }}
            onMouseEnter={() => setActive(i)}
          >
            <MentionThumb m={m} />
            <span className="m-opt__text">
              <b className="mono">@{m.slug}</b>
              <span>{m.label}</span>
            </span>
            <span className="m-opt__kind">{MENTION_KIND[m.kind]}</span>
          </div>
        ))
      ) : (
        <div className="m-empty">Nada se llama «@{q!.query}» en el proyecto.</div>
      )}
      <div className="m-foot">
        <span><kbd>↑</kbd><kbd>↓</kbd> elegir</span>
        <span><kbd>↵</kbd> insertar</span>
        <span><kbd>esc</kbd> cerrar</span>
      </div>
    </div>
  ) : null;

  const fieldProps = {
    role: "combobox",
    "aria-autocomplete": "list" as const,
    "aria-expanded": open,
    "aria-controls": open ? listId : undefined,
    "aria-activedescendant": open && matches.length ? `${listId}-${active}` : undefined,
    onKeyUp: (e: React.KeyboardEvent) => {
      if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key) || !q) sync();
    },
    onClick: sync,
    onBlur: () => setQ(null),
  };
  return { onKeyDown, sync, popover, fieldProps };
}

/** Auto-growing textarea that commits on blur or after a pause, with @mention autocomplete. */
export function MentionTextArea({
  value,
  onCommit,
  items,
  rows = 2,
  placeholder,
  maxHeight = 420,
  ariaLabel,
}: {
  value: string;
  onCommit: (v: string) => void;
  items: Mentionable[];
  rows?: number;
  placeholder?: string;
  maxHeight?: number;
  ariaLabel?: string;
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
  const schedule = (next: string) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(next), 900);
  };
  const m = useMentions({
    items,
    ref,
    setValue: (next) => {
      setV(next);
      schedule(next);
    },
  });
  return (
    <div className="m-wrap">
      <TextControl
        ref={ref}
        className="textarea"
        rows={rows}
        value={v}
        placeholder={placeholder}
        aria-label={ariaLabel}
        {...m.fieldProps}
        onChange={(e) => {
          setV(e.target.value);
          schedule(e.target.value);
          m.sync();
        }}
        onKeyDown={(e) => m.onKeyDown(e)}
        onBlur={(e) => {
          m.fieldProps.onBlur();
          commit(e.target.value);
        }}
      />
      {m.popover}
    </div>
  );
}

/** The things a text mentions, with thumbnails. Unknown slugs are flagged. */
export function MentionChips({ texts, items }: { texts: string[]; items: Mentionable[] }) {
  const slugs = [...new Set(texts.flatMap(findMentions))];
  if (!slugs.length) return null;
  return (
    <div className="m-chips" aria-label="Menciones">
      {slugs.map((slug) => {
        const m = items.find((x) => x.slug === slug);
        return m ? (
          <span key={slug} className="m-chip" title={`${MENTION_KIND[m.kind]} · ${m.label}`}>
            <MentionThumb m={m} size={18} />
            <span className="mono">@{slug}</span>
          </span>
        ) : (
          <span key={slug} className="m-chip m-chip--bad" title="No existe en el proyecto">
            <span className="mono">@{slug}</span> no existe
          </span>
        );
      })}
    </div>
  );
}
