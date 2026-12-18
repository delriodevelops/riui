"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/llm/types";
import { api } from "./api";
import { Icon } from "./icons";
import { useProject } from "./project-context";

/**
 * The production assistant. One conversation per project, kept while you move
 * between sections. It edits the project through tools and never generates:
 * generations are always the user's click.
 */

interface Entry {
  role: "user" | "assistant";
  text: string;
  changes?: string[];
}
interface Ctx {
  open: boolean;
  setOpen: (v: boolean) => void;
  ask: (text: string) => void;
  entries: Entry[];
  busy: boolean;
  send: (text: string) => Promise<void>;
  llm: { id: string; label: string; available: boolean }[];
  provider: string;
  setProvider: (v: string) => void;
}

const AssistantCtx = createContext<Ctx | null>(null);
export const useAssistant = () => {
  const c = useContext(AssistantCtx);
  if (!c) throw new Error("useAssistant outside AssistantProvider");
  return c;
};

export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const { project, reload } = useProject();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [llm, setLlm] = useState<Ctx["llm"]>([]);
  const [provider, setProvider] = useState("");
  const [draft, setDraft] = useState<string | null>(null);

  useEffect(() => {
    api<{ llms: Ctx["llm"] }>("/api/settings").then((s) => {
      setLlm(s.llms);
      setProvider((p) => p || s.llms.find((l) => l.available)?.id || "");
    });
  }, []);

  const send = useCallback(
    async (text: string) => {
      if (!text.trim() || busy) return;
      const next: ChatMessage[] = [...history, { role: "user", content: text }];
      setEntries((e) => [...e, { role: "user", text }]);
      setBusy(true);
      try {
        const r = await api<{ reply: string; changes: string[] }>("/api/assistant", { body: { projectId: project.id, messages: next, provider: provider || undefined } });
        setHistory([...next, { role: "assistant", content: r.reply }]);
        setEntries((e) => [...e, { role: "assistant", text: r.reply, changes: r.changes }]);
        if (r.changes.length) await reload();
      } catch (e) {
        setEntries((en) => [...en, { role: "assistant", text: `⚠ ${(e as Error).message}` }]);
      } finally {
        setBusy(false);
      }
    },
    [busy, history, project.id, provider, reload],
  );

  const ask = useCallback((text: string) => {
    setOpen(true);
    setDraft(text);
  }, []);

  return (
    <AssistantCtx.Provider value={{ open, setOpen, ask, entries, busy, send, llm, provider, setProvider }}>
      <DraftCtx.Provider value={{ draft, clear: () => setDraft(null) }}>{children}</DraftCtx.Provider>
    </AssistantCtx.Provider>
  );
}

const DraftCtx = createContext<{ draft: string | null; clear: () => void }>({ draft: null, clear: () => {} });

const SUGGESTIONS = [
  "Analiza el guion y crea los personajes, el lugar y los objetos",
  "Propón entre 4 y 6 planos con su acción y cámara",
  "Escribe el mapa del lugar con distancias fijas",
  "Revisa la continuidad entre planos",
];

/** Minimal, safe rendering of the assistant's markdown: paragraphs, lists, `code`, **bold**. */
function Rich({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  const inline = (s: string) =>
    s.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : part.startsWith("**") ? <b key={i}>{part.slice(2, -2)}</b> : part,
    );
  return (
    <>
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*([-*]|\d+\.)\s/.test(l)))
          return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*([-*]|\d+\.)\s/, ""))}</li>)}</ul>;
        return <p key={i}>{lines.map((l, j) => <span key={j}>{inline(l)}{j < lines.length - 1 && <br />}</span>)}</p>;
      })}
    </>
  );
}

export function AssistantPanel({ onClose }: { onClose?: () => void }) {
  const a = useAssistant();
  const { draft, clear } = useContext(DraftCtx);
  const [text, setText] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (draft) {
      setText(draft);
      clear();
      input.current?.focus();
    }
  }, [draft, clear]);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [a.entries.length, a.busy]);

  const noLlm = a.llm.length > 0 && !a.llm.some((l) => l.available);
  const submit = () => {
    const t = text;
    setText("");
    a.send(t);
  };

  return (
    <div className="chat">
      <div className="chat__log" ref={log}>
        {a.entries.length === 0 && (
          <div className="stack-s">
            <p className="muted" style={{ margin: 0, fontSize: "var(--fs-s)" }}>
              Te ayudo a pasar del guion a los planos: extraigo personajes y lugar, propongo planos, escribo la biblia y reviso la continuidad. Preparo; tú decides qué se genera.
            </p>
            {noLlm && (
              <div className="issue issue--error">
                <span className="dot dot--err" />
                <div>
                  No hay ningún modelo de lenguaje configurado. Añade <code>ANTHROPIC_API_KEY</code>, <code>OPENAI_API_KEY</code> u <code>OPENAI_COMPAT_BASE_URL</code> en <code>.env</code> y reinicia.
                </div>
              </div>
            )}
          </div>
        )}
        {a.entries.map((e, i) => (
          <div key={i} className={`msg msg--${e.role}`}>
            {e.role === "assistant" ? <Rich text={e.text} /> : e.text}
            {e.changes && e.changes.length > 0 && (
              <div className="msg__changes">
                {[...new Set(e.changes)].map((c) => (
                  <span key={c} className="badge badge--ok">
                    <Icon name="check" size={11} /> {c}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
        {a.busy && (
          <div className="row muted" style={{ fontSize: "var(--fs-s)" }}>
            <span className="spinner" /> Pensando…
          </div>
        )}
      </div>
      <div className="chat__compose">
        {a.entries.length === 0 && (
          <div className="suggest">
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => a.send(s)} disabled={a.busy || noLlm}>
                {s}
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={input}
          className="textarea"
          placeholder="Pide algo sobre el proyecto…  (Enter envía, Mayús+Enter salto de línea)"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="row">
          <select className="select" style={{ width: "auto", height: 28, padding: "2px 28px 2px 8px", fontSize: "var(--fs-xs)" }} value={a.provider} onChange={(e) => a.setProvider(e.target.value)} aria-label="Modelo de lenguaje">
            {a.llm.map((l) => (
              <option key={l.id} value={l.id} disabled={!l.available}>
                {l.label}
                {l.available ? "" : " (sin clave)"}
              </option>
            ))}
          </select>
          <span className="spacer" />
          {onClose && (
            <button className="btn btn--ghost btn--sm" onClick={onClose}>
              Cerrar
            </button>
          )}
          <button className="btn btn--primary btn--sm" onClick={submit} disabled={!text.trim() || a.busy || noLlm}>
            <Icon name="send" size={13} /> Enviar
          </button>
        </div>
      </div>
    </div>
  );
}
