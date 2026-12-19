"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/llm/types";
import type { ActionSkillEvidence, AssistantAction, AssistantActionStatus, PromptSlot } from "@/lib/domain/assistant-actions";
import type { AssistantRun, AssistantRunStatus, RunToolExecution } from "@/lib/domain/assistant-runs";
import { diffText, parseDiff, singleSideText, type DiffLine } from "@/lib/domain/text-diff";
import { api } from "./api";
import { DiffCounts, DiffLines, PromptDiff, printableValue } from "./diff";
import { Icon } from "./icons";
import { useProject } from "./project-context";
import { Markdown } from "./markdown";
import { useMentions } from "./mentions";
import { Issues, Picker } from "./ui";
import { useToast } from "./toast";

/**
 * The production assistant. One conversation per project, kept while you move
 * between sections. Every edit is a server-recorded action: prepared with a
 * diff, optionally confirmed, applied as previewed, then verified by reading
 * the stored data back. Generations remain a separate explicit click.
 */

interface Entry {
  role: "user" | "assistant";
  text: string;
  actionIds?: string[];
  runId?: string;
  guardApplied?: boolean;
}
interface Ctx {
  open: boolean;
  setOpen: (v: boolean) => void;
  ask: (text: string) => void;
  entries: Entry[];
  runs: AssistantRun[];
  busy: boolean;
  send: (text: string) => Promise<void>;
  llm: { id: string; label: string; available: boolean; model: string }[];
  provider: string;
  setProvider: (v: string) => void;
  actions: AssistantAction[];
  busyAction: string | null;
  confirmAction: (id: string) => Promise<void>;
  discardAction: (id: string) => Promise<void>;
  undoAction: (id: string) => Promise<void>;
}

const AssistantCtx = createContext<Ctx | null>(null);
export const useAssistant = () => {
  const c = useContext(AssistantCtx);
  if (!c) throw new Error("useAssistant outside AssistantProvider");
  return c;
};

export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const { project, reload } = useProject();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [llm, setLlm] = useState<Ctx["llm"]>([]);
  const [provider, setProvider] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [runs, setRuns] = useState<AssistantRun[]>([]);
  const actions = useMemo(
    () => [...(project.assistantActions ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [project.assistantActions],
  );

  useEffect(() => {
    api<{ llms: Ctx["llm"]; activeLlm?: string }>("/api/settings").then((s) => {
      setLlm(s.llms);
      const ready = s.llms.filter((l) => l.available);
      setProvider((p) => p || ready.find((l) => l.id === s.activeLlm)?.id || ready[0]?.id || "");
    });
  }, []);

  // Hydrate the conversation from the durable, project-scoped run history so a
  // reload does not lose what the assistant did or which skills it consulted.
  useEffect(() => {
    let cancelled = false;
    setEntries([]);
    setHistory([]);
    setRuns([]);
    (async () => {
      try {
        const res = await api<{ runs: AssistantRun[] }>(`/api/projects/${project.id}/runs`);
        if (cancelled) return;
        setRuns(res.runs);
        const turns = res.runs.filter((run) => run.actor === "assistant").reverse();
        const builtEntries: Entry[] = [];
        const builtHistory: ChatMessage[] = [];
        for (const run of turns) {
          builtEntries.push({ role: "user", text: run.request });
          builtEntries.push({
            role: "assistant",
            text: run.reply ?? run.error ?? "(sin respuesta registrada)",
            actionIds: run.actionIds,
            runId: run.id,
            guardApplied: run.guardApplied,
          });
          builtHistory.push({ role: "user", content: run.request });
          if (run.reply) builtHistory.push({ role: "assistant", content: run.reply });
        }
        setEntries(builtEntries);
        setHistory(builtHistory);
      } catch {
        // History is helpful, not required to start a new turn.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  const refreshRuns = useCallback(async () => {
    try {
      const res = await api<{ runs: AssistantRun[] }>(`/api/projects/${project.id}/runs`);
      setRuns(res.runs);
    } catch {
      // Keep the last known history if the refresh fails.
    }
  }, [project.id]);

  const send = useCallback(
    async (text: string) => {
      if (!text.trim() || busy) return;
      const next: ChatMessage[] = [...history, { role: "user", content: text }];
      setEntries((e) => [...e, { role: "user", text }]);
      setBusy(true);
      try {
        const r = await api<{ reply: string; changes: string[]; actionIds?: string[]; runId?: string; guardApplied?: boolean }>("/api/assistant", {
          body: { projectId: project.id, messages: next, provider: provider || undefined },
        });
        setHistory([...next, { role: "assistant", content: r.reply }]);
        setEntries((e) => [...e, { role: "assistant", text: r.reply, actionIds: r.actionIds, runId: r.runId, guardApplied: r.guardApplied }]);
        // Reload for any attempted action, including failures/conflicts: the
        // durable history and the project state are the source of truth.
        if (r.actionIds?.length || r.changes.length) await reload();
      } catch (e) {
        // A provider can fail after an earlier tool changed something. Always
        // re-read the project so a partial turn never leaves the interface stale.
        await reload();
        setEntries((en) => [...en, { role: "assistant", text: `⚠ ${(e as Error).message}` }]);
      } finally {
        setBusy(false);
        void refreshRuns();
      }
    },
    [busy, history, project.id, provider, reload, refreshRuns],
  );

  const runAction = useCallback(
    async (id: string, op: "confirm" | "discard" | "undo") => {
      if (busyAction) return;
      setBusyAction(id);
      try {
        const result = await api<AssistantAction>(`/api/projects/${project.id}/actions/${id}`, { body: { op } });
        await reload();
        if (op === "discard") toast("Propuesta descartada", "ok");
        else if (result.status === "verified")
          toast(op === "undo" ? "Cambio deshecho y verificado" : "Cambio aplicado y verificado", "ok");
        else if (result.status === "failed") toast(result.error ?? "No se pudo verificar el cambio", "err");
        else toast("La acción sigue pendiente de confirmación", "info");
      } catch (e) {
        await reload();
        toast((e as Error).message, "err");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, project.id, reload, toast],
  );

  const confirmAction = useCallback((id: string) => runAction(id, "confirm"), [runAction]);
  const discardAction = useCallback((id: string) => runAction(id, "discard"), [runAction]);
  const undoAction = useCallback((id: string) => runAction(id, "undo"), [runAction]);

  const ask = useCallback((text: string) => {
    setOpen(true);
    setDraft(text);
  }, []);

  return (
    <AssistantCtx.Provider
      value={{
        open,
        setOpen,
        ask,
        entries,
        runs,
        busy,
        send,
        llm,
        provider,
        setProvider,
        actions,
        busyAction,
        confirmAction,
        discardAction,
        undoAction,
      }}
    >
      <DraftCtx.Provider value={{ draft, clear: () => setDraft(null) }}>{children}</DraftCtx.Provider>
    </AssistantCtx.Provider>
  );
}

const DraftCtx = createContext<{ draft: string | null; clear: () => void }>({ draft: null, clear: () => {} });

const SUGGESTIONS = [
  "¿Qué falta para terminar? Ve por orden",
  "Analiza el guion y crea personajes, lugar y objetos",
  "Propón entre 4 y 6 planos con acción y cámara",
  "Revisa la continuidad entre planos",
];

const STATUS: Record<AssistantActionStatus, { label: string; cls: string; icon: "edit" | "refresh" | "check" | "close" | "trash" }> = {
  proposed: { label: "Propuesto", cls: "badge--accent", icon: "edit" },
  pending: { label: "Pendiente", cls: "badge--warn", icon: "refresh" },
  executed: { label: "Ejecutado", cls: "badge--warn", icon: "refresh" },
  verified: { label: "Verificado", cls: "badge--ok", icon: "check" },
  failed: { label: "Fallido", cls: "badge--err", icon: "close" },
  discarded: { label: "Descartado", cls: "", icon: "trash" },
  expired: { label: "Caducado", cls: "", icon: "close" },
};

const OP_LABEL: Record<string, string> = { create: "Crear", update: "Editar", delete: "Eliminar", move: "Mover" };
const OP_ICON: Record<string, string> = { create: "plus", update: "edit", delete: "trash", move: "refresh" };
const SLOT_LABEL: Record<PromptSlot, string> = { set: "decorado", keyframe: "fotograma", video: "vídeo" };
const RUN_STATUS: Record<AssistantRunStatus, { label: string; cls: string; icon: string }> = {
  running: { label: "En curso", cls: "badge--warn", icon: "refresh" },
  completed: { label: "Completado", cls: "badge--ok", icon: "check" },
  "awaiting-confirmation": { label: "Esperando confirmación", cls: "badge--warn", icon: "clock" },
  failed: { label: "Fallido", cls: "badge--err", icon: "close" },
  limit: { label: "Límite de pasos", cls: "badge--warn", icon: "alert" },
};
const ACTOR_LABEL: Record<string, string> = { assistant: "Asistente", mcp: "MCP", user: "Usuario" };
const ACTOR_ICON: Record<string, string> = { assistant: "sparkle", mcp: "flow", user: "edit" };
const TOOL_KIND: Record<string, string> = { read: "lectura", mutation: "mutación", blocked: "bloqueada" };

const clock = (iso: string) => new Date(iso).toLocaleTimeString("es");

/**
 * Explicitly separate "the model saw this skill text" (consulted) from "the
 * router or validation selected it for this task" (relevant). Neither proves
 * the skill was obeyed; the compiler, linter and server checks do.
 */
function SkillTags({ skill }: { skill: ActionSkillEvidence }) {
  const consulted = skill.consulted ?? (skill.loadedInto === "assistant" || skill.loadedInto === "both");
  const relevant = skill.relevant ?? skill.trigger !== "validation";
  const chars = skill.chars ?? 0;
  const full = skill.fullChars;
  return (
    <div className="skill-use">
      <div className="skill-tags">
        <code className="skill-id">{skill.id}</code>
        <span className={`action-tag ${consulted ? "action-tag--ok" : "action-tag--off"}`}>
          <Icon name={consulted ? "check" : "minus"} size={10} /> {consulted ? "Consultada" : "No consultada"}
        </span>
        {relevant && (
          <span className="action-tag action-tag--rel">
            <Icon name="sparkle" size={10} /> Relevante
          </span>
        )}
        <span className="action-tag">
          {skill.loadedInto === "both" ? "asistente y validación" : skill.loadedInto === "assistant" ? "asistente" : "validación"}
        </span>
        {skill.trigger === "tool" && <span className="action-tag">read_skill</span>}
        {skill.trigger === "auto" && <span className="action-tag">enrutada</span>}
      </div>
      {(chars > 0 || full) && (
        <span className="hint">
          {chars}{full ? `/${full}` : ""} caracteres{skill.truncated ? " · recortada" : ""} · #{skill.sha256.slice(0, 8)}
        </span>
      )}
      {skill.enforcedBy?.length ? <span className="hint">Capas ejecutadas: {skill.enforcedBy.join(", ")}</span> : null}
    </div>
  );
}

/** Collapsible sub-section inside a card, collapsed by default to keep initial noise low. */
function Fold({
  title,
  icon,
  peek,
  children,
  open,
}: {
  title: string;
  icon?: string;
  peek?: React.ReactNode;
  children: React.ReactNode;
  open?: boolean;
}) {
  return (
    <details className="fold" open={open}>
      <summary>
        <span className="fold__lead">
          {icon && <Icon name={icon} size={13} />}
          <span className="fold__title">{title}</span>
        </span>
        {peek ? <span className="fold__peek">{peek}</span> : <span className="spacer" />}
        <span className="fold__chev" aria-hidden="true">
          <Icon name="chevron" size={13} />
        </span>
      </summary>
      <div className="fold__body">{children}</div>
    </details>
  );
}

type FieldChange = AssistantAction["changes"][number]["fields"][number];

function fieldLines(field: FieldChange): DiffLine[] {
  const before = printableValue(field.before);
  const after = printableValue(field.after);
  if (field.change === "added") return singleSideText(after, "add");
  if (field.change === "removed") return singleSideText(before, "del");
  return diffText(before, after);
}

function DiffField({ field }: { field: FieldChange }) {
  const lines = fieldLines(field);
  const kind = field.change === "added" ? "Nuevo" : field.change === "removed" ? "Quitado" : field.change === "moved" ? "Movido" : "Editado";
  return (
    <div className="action-field">
      <div className="action-field__label">
        <span>{field.label}</span>
        <span className={`diff-kind diff-kind--${field.change}`}>{kind}</span>
        <span className="spacer" />
        <DiffCounts lines={lines} />
      </div>
      <DiffLines lines={lines} label={`Diferencia de ${field.label}`} />
    </div>
  );
}

function traceLines(changes: string[]): DiffLine[] {
  return changes.map((line): DiffLine => {
    if (line.startsWith("+ ")) return { kind: "add", text: line.slice(2) };
    if (line.startsWith("- ")) return { kind: "del", text: line.slice(2) };
    return { kind: "ctx", text: line };
  });
}

function ActionLink({ action }: { action: AssistantAction }) {
  const { project } = useProject();
  const shot = action.changes.find((change) => change.scope === "shot");
  const asset = action.changes.find((change) => change.scope === "asset");
  const href = shot?.entityId
    ? `/p/${project.id}/storyboard?shot=${encodeURIComponent(shot.entityId)}`
    : asset?.entityId
      ? `/p/${project.id}/assets?asset=${encodeURIComponent(asset.entityId)}`
      : action.tool === "update_script" || action.tool === "update_bible"
        ? `/p/${project.id}/guion`
        : undefined;
  if (!href) return null;
  return (
    <a className="btn btn--ghost btn--sm" href={href}>
      Abrir en el proyecto <Icon name="chevron" size={11} />
    </a>
  );
}

function ActionCard({ action }: { action: AssistantAction }) {
  const a = useAssistant();
  const { project } = useProject();
  const status = STATUS[action.status];
  // Always folded at first: the card shows what it proposes, not the whole diff.
  const [open, setOpen] = useState(false);
  const undo = action.status === "verified" && !action.undoneBy && !action.noop;
  const busy = a.busyAction === action.id;
  const disabled = !!a.busyAction;
  const shotName = (id: string) => project.shots.find((shot) => shot.id === id)?.title ?? id;
  const projectName = (id?: string) =>
    !id || id === project.id ? project.name : action.impact.affectedProjects.find((item) => item.id === id)?.name ?? id;
  const promptChanges = action.impact.promptChanges;
  const affected = action.impact.affectedShotIds.length;
  const stale = action.impact.staleGenerations.length;
  const moreProjects = action.impact.affectedProjects.length > 1;
  const impactPeek =
    [affected ? `${affected} plano${affected === 1 ? "" : "s"}` : null, stale ? `${stale} resultado${stale === 1 ? "" : "s"} sin vigencia` : null]
      .filter(Boolean)
      .join(" · ") || "Sin efectos colaterales";
  const slots = Array.from(new Set(promptChanges.map((change) => SLOT_LABEL[change.slot]))).join(", ");
  const verify = action.verification;
  const verifyPeek = verify
    ? `${verify.ok ? "correcta" : "no coincide"} · ${clock(verify.at)}`
    : action.status === "proposed"
      ? "pendiente de confirmar"
      : "sin relectura";
  const evidencePeek = `${action.evidence.skills.length} skill${action.evidence.skills.length === 1 ? "" : "s"} · ${action.evidence.context.length} lectura${action.evidence.context.length === 1 ? "" : "s"}`;

  return (
    <article className={`action-card action-card--${action.status}`} aria-label={`${status.label}: ${action.title}`}>
      <div className="action-card__head">
        <span className={`badge ${status.cls}`}>
          <Icon name={status.icon} size={11} /> {status.label}
        </span>
        {action.status === "proposed" && action.risk === "significant" && (
          <span className="badge badge--warn">
            <Icon name="alert" size={11} /> Requiere confirmación
          </span>
        )}
        {action.risk === "significant" && action.status !== "proposed" && <span className="badge">Cambio importante</span>}
        {action.noop && <span className="badge">Sin cambios escritos</span>}
        {action.undoneBy && <span className="badge badge--warn">Deshecha</span>}
      </div>
      <button className="action-card__title" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="action-card__title-text">{action.title}</span>
        <span className="action-card__toggle-hint">{open ? "Ocultar" : action.changes.length || promptChanges.length ? "Ver cambios" : "Ver detalles"}</span>
        <span className="chev">
          <Icon name="chevron" size={14} />
        </span>
      </button>
      <p className="action-card__summary">{action.impact.summary}</p>
      {action.error && (
        <p className="action-card__error" role="alert">
          <Icon name="alert" size={13} />
          <span>{action.error}</span>
        </p>
      )}
      {verify && (
        <p className={`action-card__verify${verify.ok ? "" : " is-bad"}`}>
          <Icon name={verify.ok ? "shield" : "alert"} size={12} />
          <span>
            {verify.ok ? "Relectura del disco correcta" : "La relectura no coincidió"} · {clock(verify.at)}
            {verify.checks.length ? ` · ${verify.checks.length} comprobación${verify.checks.length === 1 ? "" : "es"}` : ""}
          </span>
        </p>
      )}
      <div className="action-card__actions">
        {action.status === "proposed" && (
          <>
            <button className="btn btn--primary btn--sm" disabled={disabled} onClick={() => a.confirmAction(action.id)} aria-label={`Confirmar ${action.title}`}>
              {busy ? <span className="spinner" /> : <Icon name="check" size={13} />} Confirmar
            </button>
            <button className="btn btn--ghost btn--sm" disabled={disabled} onClick={() => a.discardAction(action.id)}>
              <Icon name="trash" size={13} /> Descartar
            </button>
          </>
        )}
        {undo && (
          <button className="btn btn--ghost btn--sm" disabled={disabled} onClick={() => a.undoAction(action.id)} aria-label={`Deshacer ${action.title}`}>
            <Icon name="refresh" size={12} /> Deshacer
          </button>
        )}
        <ActionLink action={action} />
      </div>
      {open && (
        <div className="action-details">
          {action.changes.length > 0 ? (
            <div className="action-section">
              <div className="action-section__head">
                <Icon name="diff" size={13} />
                <h4>Antes y después</h4>
                <span className="hint">
                  {action.changes.length} cambio{action.changes.length === 1 ? "" : "s"}
                </span>
              </div>
              {action.changes.map((change, i) => (
                <div className="action-change" key={`${change.scope}-${change.entityId ?? i}`}>
                  <div className="action-change__head">
                    <b>{change.label}</b>
                    <span className={`op-pill op-pill--${change.operation}`}>
                      <Icon name={OP_ICON[change.operation] ?? "edit"} size={11} /> {OP_LABEL[change.operation] ?? change.operation}
                    </span>
                  </div>
                  {change.fields.map((field, j) => (
                    <DiffField key={`${field.path}-${j}`} field={field} />
                  ))}
                  {!change.fields.length && <p className="hint">Sin campos visibles que mostrar.</p>}
                </div>
              ))}
            </div>
          ) : (
            <p className="hint" style={{ margin: 0 }}>
              El proyecto ya estaba así; no hubo valores que cambiar.
            </p>
          )}

          {promptChanges.length > 0 && (
            <Fold title={`Prompts afectados (${promptChanges.length})`} icon="script" peek={slots}>
              <p className="hint" style={{ margin: 0 }}>
                Diferencia compilada antes y después desde los datos. Es una consecuencia del cambio, no una generación ni una promesa de resultado visual.
              </p>
              {promptChanges.slice(0, 6).map((change, i) => (
                <div className="action-change" key={`${change.projectId ?? ""}-${change.shotId}-${change.slot}-${i}`}>
                  <div className="action-change__head">
                    <b>
                      {projectName(change.projectId)} · {shotName(change.shotId)} · {SLOT_LABEL[change.slot]}
                    </b>
                    <span className="hint mono">
                      {change.beforeChars ?? "?"} → {change.afterChars ?? "?"} car.
                    </span>
                  </div>
                  {change.refsChanged && (
                    <p className="hint" style={{ margin: 0 }}>
                      <Icon name="image" size={11} /> Referencias adjuntas: {change.beforeRefs?.length ?? 0} → {change.afterRefs?.length ?? 0}
                    </p>
                  )}
                  {change.error ? (
                    <p className="action-card__error">
                      <Icon name="alert" size={13} />
                      <span>{change.error}</span>
                    </p>
                  ) : change.diff ? (
                    <PromptDiff diff={change.diff} label={`Diferencia del prompt de ${shotName(change.shotId)} (${SLOT_LABEL[change.slot]})`} />
                  ) : null}
                  {change.traceChanges?.length ? (
                    <div className="trace-diff">
                      <div className="action-field__label">
                        <span>Origen del prompt</span>
                      </div>
                      <DiffLines lines={traceLines(change.traceChanges.slice(0, 8))} label="Cambios en el origen del prompt" />
                    </div>
                  ) : null}
                </div>
              ))}
              {promptChanges.length > 6 && <p className="hint">y {promptChanges.length - 6} prompts más…</p>}
            </Fold>
          )}

          {(affected > 0 || stale > 0 || moreProjects) && (
            <Fold title="Impacto" icon="board" peek={impactPeek}>
              {affected > 0 && (
                <>
                  <div className="action-field__label">Planos afectados</div>
                  <ul className="action-list">
                    {action.impact.affectedShotIds.slice(0, 8).map((id) => (
                      <li key={id}>Plano «{shotName(id)}»</li>
                    ))}
                    {affected > 8 && <li>y {affected - 8} más…</li>}
                  </ul>
                </>
              )}
              {stale > 0 && (
                <p className="hint" style={{ margin: "4px 0 0" }}>
                  Resultados existentes sin vigencia: {stale}. No se regenera nada automáticamente.
                </p>
              )}
              {moreProjects && (
                <p className="hint" style={{ margin: "4px 0 0" }}>
                  Proyectos afectados: {action.impact.affectedProjects.map((project) => project.name).join(", ")}.
                </p>
              )}
            </Fold>
          )}

          {action.riskReasons.length > 0 && (
            <Fold title="Por qué pide confirmación" icon="alert" peek={`${action.riskReasons.length} motivo${action.riskReasons.length === 1 ? "" : "s"}`}>
              <ul className="action-list">
                {action.riskReasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </Fold>
          )}

          {action.checks.length > 0 && (
            <Fold title="Comprobaciones del compilador" icon="shield" peek={`${action.checks.length}`}>
              <Issues issues={action.checks.map((check) => ({ ...check, source: check.source ?? "comprobación" }))} limit={8} />
            </Fold>
          )}

          <Fold title="Verificación" icon="check" peek={verifyPeek}>
            {verify ? (
              <>
                <p className="hint" style={{ marginTop: 0 }}>
                  {verify.ok ? "Los valores releídos del disco coinciden con lo propuesto." : "La lectura de comprobación no coincidió con lo propuesto."} ·{" "}
                  {clock(verify.at)}
                  {verify.mismatches?.length ? ` · ${verify.mismatches.length} discrepancias` : ""}
                </p>
                {verify.checks.length > 0 && (
                  <ul className="check-list">
                    {verify.checks.slice(0, 12).map((check, i) => (
                      <li key={`${check.label}-${i}`} className={check.ok ? "is-ok" : "is-bad"}>
                        <Icon name={check.ok ? "check" : "close"} size={12} />
                        <span>
                          <code>{check.label}</code>
                          {check.detail ? ` — ${check.detail}` : ""}
                        </span>
                      </li>
                    ))}
                    {verify.checks.length > 12 && (
                      <li className="hint">y {verify.checks.length - 12} comprobaciones más…</li>
                    )}
                  </ul>
                )}
              </>
            ) : (
              <p className="hint" style={{ marginTop: 0 }}>
                {action.status === "proposed" ? "Todavía no se ha escrito nada; la relectura se hará al confirmar." : "Sin relectura registrada."}
              </p>
            )}
          </Fold>

          <Fold title="Evidencia" icon="info" peek={evidencePeek}>
            <p className="hint" style={{ marginTop: 0 }}>
              Consultada = el texto de la skill llegó al modelo o se leyó con read_skill. Relevante = el enrutado o la validación la eligió para esta tarea.
              Ninguna de las dos demuestra que el modelo la obedeciera; las capas que sí comprobaron algo se listan en cada skill y en las comprobaciones.
            </p>
            <div className="action-evidence">
              <b>Contexto leído</b>
              <ul className="action-list">
                {action.evidence.context.slice(0, 10).map((item, i) => (
                  <li key={`${item.label}-${i}`}>
                    {item.label}
                    {item.detail ? ` — ${item.detail}` : ""}
                  </li>
                ))}
                {action.evidence.context.length > 10 && <li>y {action.evidence.context.length - 10} lecturas más…</li>}
              </ul>
              <b>Conocimiento</b>
              {action.evidence.skills.length ? (
                <ul className="action-list action-list--plain">
                  {action.evidence.skills.map((skill) => (
                    <li key={skill.id}>
                      <SkillTags skill={skill} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="hint">No se cargó ninguna skill para esta acción.</p>
              )}
            </div>
          </Fold>

          <Fold title="Historial" icon="clock" peek={`${action.history.length} paso${action.history.length === 1 ? "" : "s"}`}>
            <ol className="action-history">
              {action.history.map((entry, i) => (
                <li key={`${entry.status}-${i}`}>
                  <span className={`badge ${STATUS[entry.status].cls}`}>
                    <Icon name={STATUS[entry.status].icon} size={10} /> {STATUS[entry.status].label}
                  </span>
                  <span className="hint">
                    {clock(entry.at)}
                    {entry.note ? ` — ${entry.note}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          </Fold>

          <Fold title="Detalles técnicos" icon="settings" peek={action.tool}>
            <p className="hint" style={{ marginTop: 0 }}>
              {action.id} · {action.tool} · {new Date(action.createdAt).toLocaleString("es", { dateStyle: "short", timeStyle: "short" })}
              {action.evidence.contextHash ? ` · contexto #${action.evidence.contextHash.slice(0, 8)}` : ""}
            </p>
            <ul className="tool-list">
              {action.tools.map((tool) => (
                <li key={tool.id}>
                  <Icon name={tool.ok ? "check" : "close"} size={12} />
                  <code>{tool.tool}</code>
                  <span className="hint">
                    {tool.ok ? "ok" : "error"}
                    {tool.simulated ? " · simulado" : ""}
                    {tool.durationMs !== undefined ? ` · ${tool.durationMs} ms` : ""}
                    {tool.error ? ` · ${tool.error}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </Fold>
        </div>
      )}
    </article>
  );
}

type ActivityFilter = "all" | "pending" | "verified" | "failed" | "closed";

const ACTIVITY_FILTERS: { id: ActivityFilter; label: string; icon: string; match: (action: AssistantAction) => boolean }[] = [
  { id: "all", label: "Todas", icon: "inbox", match: () => true },
  { id: "pending", label: "Pendientes", icon: "clock", match: (action) => action.status === "proposed" || action.status === "pending" || action.status === "executed" },
  { id: "verified", label: "Verificadas", icon: "shield", match: (action) => action.status === "verified" },
  { id: "failed", label: "Fallidas", icon: "alert", match: (action) => action.status === "failed" },
  { id: "closed", label: "Descartadas · caducadas", icon: "trash", match: (action) => action.status === "discarded" || action.status === "expired" },
];

function Activity() {
  const a = useAssistant();
  const [filter, setFilter] = useState<ActivityFilter>("all");
  if (!a.actions.length)
    return (
      <div className="chat__log">
        <div className="empty empty--compact">
          <Icon name="edit" size={20} />
          <b>Aún no hay cambios del asistente</b>
          <span>Cuando pidas una edición verás aquí su antes y después, el impacto y la comprobación de que quedó guardada.</span>
        </div>
      </div>
    );
  const active = ACTIVITY_FILTERS.find((item) => item.id === filter) ?? ACTIVITY_FILTERS[0];
  const shown = a.actions.filter(active.match);
  const counts = Object.fromEntries(ACTIVITY_FILTERS.map((item) => [item.id, a.actions.filter(item.match).length])) as Record<ActivityFilter, number>;
  return (
    <div className="chat__log">
      <div className="action-filters" role="group" aria-label="Filtrar acciones por estado">
        {ACTIVITY_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`filter-chip${filter === item.id ? " is-active" : ""}`}
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            <Icon name={item.icon} size={12} /> {item.label} <span className="filter-chip__count">{counts[item.id]}</span>
          </button>
        ))}
      </div>
      {shown.length ? (
        shown.map((action) => <ActionCard key={action.id} action={action} />)
      ) : (
        <div className="empty empty--compact">
          <Icon name="inbox" size={20} />
          <b>No hay acciones en este filtro</b>
          <span>Cambia de filtro para ver el resto del historial.</span>
        </div>
      )}
    </div>
  );
}

function RunCard({ run }: { run: AssistantRun }) {
  const [open, setOpen] = useState(false);
  const status = RUN_STATUS[run.status];
  return (
    <article className={`run-card run-card--${run.status}`} aria-label={`Turno ${status.label}: ${run.request.slice(0, 60)}`}>
      <div className="action-card__head">
        <span className={`badge ${status.cls}`}>
          <Icon name={status.icon} size={11} /> {status.label}
        </span>
        <span className="badge">
          <Icon name={ACTOR_ICON[run.actor] ?? "sparkle"} size={11} /> {ACTOR_LABEL[run.actor] ?? run.actor}
        </span>
        {(run.provider || run.model) && (
          <span className="badge badge--mono">
            {[run.provider, run.model].filter(Boolean).join(" · ")}
          </span>
        )}
        <span className="spacer" />
        <time className="hint" dateTime={run.createdAt}>
          {new Date(run.createdAt).toLocaleString("es", { dateStyle: "short", timeStyle: "short" })}
        </time>
      </div>
      <p className="run-card__request">{run.request}</p>
      {run.reply && (
        <div className="run-card__reply">
          <Markdown text={run.reply} />
        </div>
      )}
      {run.error && (
        <p className="action-card__error" role="alert">
          <Icon name="alert" size={13} />
          <span>{run.error}</span>
        </p>
      )}
      {run.guardApplied && (
        <p className="run-card__guard">
          <Icon name="shield" size={12} />
          <span>El servidor reemplazó una afirmación de éxito no respaldada por una verificación.</span>
        </p>
      )}
      <div className="run-card__meta">
        <span className="meta-chip">
          <Icon name="edit" size={11} /> {run.tools.length} herramienta{run.tools.length === 1 ? "" : "s"}
        </span>
        <span className="meta-chip">
          <Icon name="info" size={11} /> {run.context.length} lectura{run.context.length === 1 ? "" : "s"}
        </span>
        <span className="meta-chip">
          <Icon name="sparkle" size={11} /> {run.skills.length} skill{run.skills.length === 1 ? "" : "s"}
        </span>
        {run.actionIds.length > 0 && (
          <span className="meta-chip">
            <Icon name="check" size={11} /> {run.actionIds.length} acción{run.actionIds.length === 1 ? "" : "es"}
          </span>
        )}
        <span className="spacer" />
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? "Ocultar" : "Ver detalle"}
          <span className={`chev${open ? " is-open" : ""}`} aria-hidden="true">
            <Icon name="chevron" size={12} />
          </span>
        </button>
      </div>
      {open && (
        <div className="action-details run-detail">
          {run.actionIds.length > 0 && (
            <div className="action-section">
              <div className="action-section__head">
                <Icon name="check" size={13} />
                <h4>Acciones vinculadas</h4>
              </div>
              <ul className="action-list">
                {run.actionIds.map((id) => (
                  <li key={id}>
                    <code>{id}</code>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {run.guardApplied && run.modelReply && (
            <div className="action-section">
              <div className="action-section__head">
                <Icon name="alert" size={13} />
                <h4>Respuesta original del modelo</h4>
              </div>
              <pre className="action-value">{run.modelReply}</pre>
            </div>
          )}
          <div className="action-section">
            <div className="action-section__head">
              <Icon name="edit" size={13} />
              <h4>Ejecuciones de herramientas ({run.tools.length})</h4>
            </div>
            {run.tools.length ? (
              <ul className="tool-list">
                {run.tools.map((tool: RunToolExecution) => (
                  <li key={tool.id}>
                    <Icon name={tool.ok ? "check" : "close"} size={12} />
                    <code>{tool.tool}</code>
                    <span className="hint">
                      {TOOL_KIND[tool.kind] ?? tool.kind} · {tool.ok ? "correcta" : "fallida"}
                      {tool.simulated ? " · simulada" : ""}
                      {tool.durationMs !== undefined ? ` · ${tool.durationMs} ms` : ""}
                      {tool.actionStatus ? ` · acción ${tool.actionStatus}` : ""}
                      {tool.actionId ? ` · ${tool.actionId}` : ""}
                      {tool.error ? ` · ${tool.error}` : tool.resultSummary ? ` · ${tool.resultSummary}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">No se ejecutaron herramientas en este turno.</p>
            )}
          </div>
          <div className="action-section">
            <div className="action-section__head">
              <Icon name="info" size={13} />
              <h4>Contexto consultado</h4>
            </div>
            {run.context.length ? (
              <ul className="action-list">
                {run.context.map((item, i) => (
                  <li key={`${item.label}-${i}`}>
                    {item.label}
                    {item.detail ? ` — ${item.detail}` : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">No se leyó contexto adicional.</p>
            )}
          </div>
          <div className="action-section">
            <div className="action-section__head">
              <Icon name="sparkle" size={13} />
              <h4>Skills</h4>
            </div>
            {run.skills.length ? (
              <ul className="action-list action-list--plain">
                {run.skills.map((skill) => (
                  <li key={skill.id}>
                    <SkillTags skill={skill} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">No se cargó ninguna skill en este turno.</p>
            )}
          </div>
          <p className="hint" style={{ margin: 0 }}>
            {run.id} · {run.steps} paso{run.steps === 1 ? "" : "s"}
            {run.finishedAt ? ` · cerrado ${clock(run.finishedAt)}` : ""}
          </p>
        </div>
      )}
    </article>
  );
}

function Turns() {
  const a = useAssistant();
  if (!a.runs.length)
    return (
      <div className="chat__log">
        <div className="empty empty--compact">
          <Icon name="clock" size={20} />
          <b>Aún no hay turnos registrados</b>
          <span>Cada mensaje al asistente y cada llamada MCP quedan aquí, también los de solo lectura o los que fallaron, con su contexto y sus skills.</span>
        </div>
      </div>
    );
  return (
    <div className="chat__log">
      {a.runs.map((run) => (
        <RunCard key={run.id} run={run} />
      ))}
    </div>
  );
}

export function AssistantPanel() {
  const a = useAssistant();
  const { project, mentionables } = useProject();
  const { draft, clear } = useContext(DraftCtx);
  const [text, setText] = useState("");
  const [tab, setTab] = useState<"chat" | "activity" | "turns">("chat");
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const actionsById = useMemo(() => new Map(a.actions.map((action) => [action.id, action])), [a.actions]);
  const pending = a.actions.filter((action) => action.status === "proposed").length;

  useEffect(() => {
    if (draft) {
      setText(draft);
      clear();
      input.current?.focus();
    }
  }, [draft, clear]);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [a.entries.length, a.busy, tab]);

  const m = useMentions({ items: mentionables, ref: input, setValue: setText, placement: "above" });
  const noLlm = a.llm.length > 0 && !a.llm.some((l) => l.available);
  const submit = () => {
    const t = text;
    setText("");
    a.send(t);
  };
  const providers = a.llm
    .filter((l) => l.available)
    .map((l) => ({ value: l.id, label: l.label, hint: l.model || undefined }));

  return (
    <div className="chat">
      <div className="chat__tabs" role="tablist" aria-label="Asistente">
        <button role="tab" aria-selected={tab === "chat"} className={tab === "chat" ? "is-active" : ""} onClick={() => setTab("chat")}>
          <Icon name="chat" size={14} /> Conversación
        </button>
        <button role="tab" aria-selected={tab === "activity"} className={tab === "activity" ? "is-active" : ""} onClick={() => setTab("activity")}>
          <Icon name="edit" size={14} /> Actividad {pending > 0 && <span className="badge badge--warn">{pending}</span>}
        </button>
        <button role="tab" aria-selected={tab === "turns"} className={tab === "turns" ? "is-active" : ""} onClick={() => setTab("turns")}>
          <Icon name="clock" size={14} /> Turnos {a.runs.length > 0 && <span className="badge">{a.runs.length}</span>}
        </button>
      </div>
      {tab === "activity" ? (
        <Activity />
      ) : tab === "turns" ? (
        <Turns />
      ) : (
        <>
          <div className="chat__log" ref={log}>
            {a.entries.length === 0 && (
              <div className="chat__welcome">
                <div className="chat__welcome-head">
                  <span className="chat__welcome-icon" aria-hidden="true">
                    <Icon name="sparkle" size={16} />
                  </span>
                  <div>
                    <b>¿Qué quieres cambiar o revisar?</b>
                    <p className="muted">Preparo cambios con su antes y después y compruebo que quedaron guardados. Nada de pago se lanza sin tu confirmación.</p>
                  </div>
                </div>
                {noLlm && (
                  <div className="issue" role="status">
                    <span className="dot dot--warn" />
                    <div>
                      Conecta un modelo de lenguaje en <a className="help-link" href="/ajustes">Ajustes</a> para empezar.
                    </div>
                  </div>
                )}
                <div className="suggest" aria-label="Ejemplos">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} onClick={() => a.send(s)} disabled={a.busy || noLlm}>
                      <span>{s}</span>
                      <Icon name="chevron" size={13} />
                    </button>
                  ))}
                </div>
              </div>
            )}
            {a.entries.map((e, i) => (
              <div key={e.runId ?? `entry-${i}`} className={`msg msg--${e.role}`}>
                {e.role === "assistant" ? (
                  <>
                    <span className="msg__avatar" aria-hidden="true">
                      <Icon name="sparkle" size={12} />
                    </span>
                    <div className="msg__body">
                      <div className="msg__text">
                        <Markdown text={e.text} />
                      </div>
                      {e.guardApplied && (
                        <p className="msg__note">
                          <Icon name="shield" size={12} />
                          <span>Se reemplazó una afirmación de éxito que no tenía verificación. Puedes verlo en Turnos.</span>
                        </p>
                      )}
                      {e.actionIds?.map((id) => {
                        const action = actionsById.get(id);
                        return action ? <ActionCard key={id} action={action} /> : null;
                      })}
                    </div>
                  </>
                ) : (
                  e.text
                )}
              </div>
            ))}
            {a.busy && (
              <div className="chat__busy" role="status">
                <span className="spinner" /> Preparando y comprobando…
              </div>
            )}
          </div>
          <div className="chat__compose">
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
              <div className="composer__foot">
                {providers.length > 0 && (
                  <Picker
                    value={a.provider}
                    onChange={a.setProvider}
                    label="Modelo de lenguaje"
                    leading="sparkle"
                    size="sm"
                    placement="top"
                    className="composer__model"
                    options={providers}
                  />
                )}
                <span className="spacer" />
                <button className="btn btn--primary btn--sm composer__send" type="button" onClick={submit} disabled={!text.trim() || a.busy || noLlm}>
                  {a.busy ? <span className="spinner" /> : <Icon name="send" size={14} />} Enviar
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
