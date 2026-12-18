"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/llm/types";
import { api } from "./api";
import { Icon } from "./icons";
import { useProject } from "./project-context";
import { useMentions } from "./mentions";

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
  llm: { id: string; label: string; available: boolean; model: string }[];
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
    api<{ llms: Ctx["llm"]; activeLlm?: string }>("/api/settings").then((s) => {
      setLlm(s.llms);
      const ready = s.llms.filter((l) => l.available);
      setProvider((p) => p || ready.find((l) => l.id === s.activeLlm)?.id || ready[0]?.id || "");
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
  "¿Qué falta para terminar? Ve por orden",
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

export function AssistantPanel() {
  const a = useAssistant();
  const { mentionables } = useProject();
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

  const m = useMentions({ items: mentionables, ref: input, setValue: setText, placement: "above" });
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
            <p className="muted" style={{ margin: 0 }}>
              Te ayudo a pasar del guion a los planos. Preparo y reviso; lo que cuesta dinero lo lanzas tú.
            </p>
            {noLlm && (
              <div className="issue">
                <span className="dot dot--warn" />
                <div>
                  Conecta un modelo de lenguaje en <a href="/ajustes">Ajustes</a>: Claude, OpenAI, Gemini, OpenRouter, Ollama o cualquier compatible. Con tu propia clave.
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
        <div className="composer">
          <div className="m-wrap">
            <textarea
              ref={input}
              placeholder="Pide algo sobre el proyecto… Usa @ para nombrar cualquier cosa."
              aria-label="Mensaje al asistente"
              value={text}
              {...m.fieldProps}
              onChange={(e) => {
                setText(e.target.value);
                m.sync();
              }}
              onKeyDown={(e) => {
                if (m.onKeyDown(e)) return;
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            {m.popover}
          </div>
          <div className="row">
            {a.llm.some((l) => l.available) && <select className="select select--sm" value={a.provider} onChange={(e) => a.setProvider(e.target.value)} aria-label="Modelo de lenguaje">
              {a.llm.filter((l) => l.available).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}{l.model ? ` · ${l.model}` : ""}
                </option>
              ))}
            </select>}
            <span className="spacer" />
            <button className="btn btn--primary btn--sm btn--icon" onClick={submit} disabled={!text.trim() || a.busy || noLlm} aria-label="Enviar">
              <Icon name="send" size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
