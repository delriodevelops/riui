"use client";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { Button } from "@/components/ui/button";
import { TextControl, InputControl } from "@/components/ui/input";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { currentRun } from "@/lib/domain/assistant-runs";
import type { ChatMessage } from "@/lib/llm/types";
import type { ActionSkillEvidence, AssistantAction, AssistantActionStatus, PromptSlot } from "@/lib/domain/assistant-actions";
import type { AssistantRun, AssistantRunStatus, RunToolExecution } from "@/lib/domain/assistant-runs";
import type { Resource } from "@/lib/domain/types";
import { diffText, parseDiff, singleSideText, type DiffLine } from "@/lib/domain/text-diff";
import { api, uploadFile } from "./api";
import { useFileDrop } from "./drop";
import { DiffCounts, DiffLines, PromptDiff, printableValue } from "./diff";
import { Icon } from "./icons";
import { ProviderIcon } from "./provider-icon";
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
  send: (text: string, images?: { mime: string; data: string }[]) => Promise<boolean>;
  llm: { id: string; label: string; available: boolean; model: string }[];
  provider: string;
  setProvider: (v: string) => void;
  model: string;
  setModel: (v: string) => void;
  models: { id: string; label?: string; tools?: boolean | null }[];
  modelsLoading: boolean;
  modelStatus: "idle" | "checking" | "ok" | "error";
  modelError: string;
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
  const busyRef = useRef(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [llm, setLlm] = useState<Ctx["llm"]>([]);
  const [provider, setProvider] = useState("");
  const [modelChoice, setModelChoice] = useState("");
  const [models, setModels] = useState<Ctx["models"]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelStatus, setModelStatus] = useState<Ctx["modelStatus"]>("idle");
  const [modelError, setModelError] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [composerText, setComposerText] = useState("");
  const [recordedRuns, setRuns] = useState<AssistantRun[]>([]);
  const runs = useMemo(() => {
    const index = new Map(project.assistantActions?.map(action => [action.id, action]));
    return recordedRuns.map(run => currentRun(run, index));
  }, [recordedRuns, project.assistantActions]);
  const actions = useMemo(
    () => [...(project.assistantActions ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [project.assistantActions],
  );

  useEffect(() => {
    api<{ llms: Ctx["llm"]; activeLlm?: string }>("/api/settings").then((s) => {
      setLlm(s.llms);
      const ready = s.llms.filter((l) => l.available);
      const preferred = ready.find((l) => l.id === s.activeLlm)?.id || ready[0]?.id || "";
      setProvider((p) => p || preferred);
      setModelChoice((current) => current || s.llms.find((l) => l.id === preferred)?.model || "");
    });
  }, []);

  useEffect(() => {
    if (!provider) return;
    const info = llm.find((entry) => entry.id === provider);
    if (!info?.available) return;
    let cancelled = false;
    setModelsLoading(true);
    api<{ models: { id: string; label?: string; tools?: boolean | null }[] }>("/api/settings/models", { body: { id: provider } })
      .then((result) => {
        if (cancelled) return;
        const compatible = result.models.filter((entry) => entry.tools !== false);
        setModels(compatible);
        setModelChoice((current) => {
          if (current && compatible.some((entry) => entry.id === current)) return current;
          return compatible.find((entry) => entry.id === info.model)?.id || compatible[0]?.id || info.model || current;
        });
      })
      .catch(() => { if (!cancelled) setModels([]); })
      .finally(() => { if (!cancelled) setModelsLoading(false); });
    return () => { cancelled = true; };
  }, [provider, llm]);

  // A model is usable by the assistant only after a successful real tool-calling check (cached per model).
  useEffect(() => {
    if (!provider || !modelChoice.trim()) { setModelStatus("idle"); setModelError(""); return; }
    let cancelled = false;
    setModelStatus("checking");
    setModelError("");
    api<{ tools: boolean; error?: string }>("/api/settings/models/verify", { body: { id: provider, model: modelChoice.trim() } })
      .then((result) => {
        if (cancelled) return;
        if (result.tools) setModelStatus("ok");
        else { setModelStatus("error"); setModelError(result.error ?? "Este modelo no admite tool calling."); }
      })
      .catch((error) => {
        if (cancelled) return;
        setModelStatus("error");
        setModelError((error as Error).message);
      });
    return () => { cancelled = true; };
  }, [provider, modelChoice]);

  const selectProvider = useCallback((value: string) => {
    setProvider(value);
    setModels([]);
    setModelChoice(llm.find((entry) => entry.id === value)?.model ?? "");
  }, [llm]);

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
    async (text: string, images?: { mime: string; data: string }[]): Promise<boolean> => {
      // State updates are async: a ref blocks a second fast Enter/click before React re-renders.
      if (!text.trim() || busyRef.current || modelStatus !== "ok") return false;
      busyRef.current = true;
      const latest: ChatMessage = { role: "user", content: text, ...(images?.length ? { images } : {}) };
      const next: ChatMessage[] = [...history, latest];
      setEntries((e) => [...e, { role: "user", text }]);
      setBusy(true);
      try {
        const r = await api<{ reply: string; changes: string[]; actionIds?: string[]; runId?: string; guardApplied?: boolean }>("/api/assistant", {
          body: { projectId: project.id, messages: next, provider: provider || undefined, model: modelChoice.trim() || undefined },
        });
        // Keep history lean: images are sent with their turn, not re-sent on every later turn.
        setHistory([...history, { role: "user", content: text }, { role: "assistant", content: r.reply }]);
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
        busyRef.current = false;
        setBusy(false);
        void refreshRuns();
      }
      return true;
    },
    [history, modelChoice, modelStatus, project.id, provider, reload, refreshRuns],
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
        setProvider: selectProvider,
        model: modelChoice,
        setModel: setModelChoice,
        models,
        modelsLoading,
        modelStatus,
        modelError,
        actions,
        busyAction,
        confirmAction,
        discardAction,
        undoAction,
      }}
    >
      <DraftCtx.Provider value={{ draft, clear: () => setDraft(null), text: composerText, setText: setComposerText }}>{children}</DraftCtx.Provider>
    </AssistantCtx.Provider>
  );
}

const DraftCtx = createContext<{ draft: string | null; clear: () => void; text: string; setText: (text: string) => void }>({
  draft: null, clear: () => {}, text: "", setText: () => {},
});

const SUGGESTION_GROUPS: { id: string; title: string; icon: string; items: string[] }[] = [
  { id: "review", title: "Revisar", icon: "shield", items: ["Revisa la continuidad entre planos", "¿Qué falta para terminar? Ve por orden"] },
  { id: "create", title: "Crear", icon: "sparkle", items: ["Analiza el guion y crea personajes, lugar y objetos", "Propón entre 4 y 6 planos con acción y cámara"] },
  { id: "learn", title: "Entender", icon: "info", items: ["¿Qué puedes hacer en este proyecto?", "Explícame cómo se prepara y genera un plano"] },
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
const SLOT_LABEL: Record<PromptSlot, string> = { set: "decorado", keyframe: "fotograma", endframe: "fotograma final", video: "vídeo" };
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
    <Collapsible className="fold" defaultOpen={open}>
      <CollapsibleTrigger className="fold__trigger">
        <span className="fold__lead">
          {icon && <Icon name={icon} size={13} />}
          <span className="fold__title">{title}</span>
        </span>
        {peek ? <span className="fold__peek">{peek}</span> : <span className="spacer" />}
        <span className="fold__chev" aria-hidden="true">
          <Icon name="chevron" size={13} />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="fold__body">{children}</CollapsibleContent>
    </Collapsible>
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
  const asset = action.changes.find((change) => change.scope === "asset" || change.scope === "spatial");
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

const SPATIAL_STATUS_LABEL: Record<string, string> = {
  fresh: "al día",
  stale: "desactualizada",
  missing: "sin guía",
  "no-camera": "sin cámara",
  "no-location": "sin lugar",
  off: "desactivada",
};
const SPATIAL_PROVENANCE_LABEL: Record<string, string> = {
  none: "sin geometría",
  estimated: "estimada",
  declared: "definida",
  mixed: "mixta",
};
const SPATIAL_CONFIDENCE_LABEL: Record<string, string> = {
  unknown: "desconocida",
  unverified: "sin verificar",
  estimated: "estimada",
  verified: "verificada",
  mixed: "mixta",
};
const SPATIAL_REASON_LABEL: Record<string, string> = {
  off: "guía desactivada en este plano",
  "no-location": "el plano no tiene un lugar con escena",
  "no-camera": "sin cámara virtual",
  missing: "no hay guía generada para este estado",
  stale: "la escena, cámara, bloqueo o luz cambió",
};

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
  const spatial = action.impact.spatial;
  const spatialGuidance = spatial?.guidance ?? [];
  const spatialGuidanceChanges = spatialGuidance.filter((entry) => entry.previousStatus !== entry.status).length;
  const affected = action.impact.affectedShotIds.length;
  const stale = action.impact.staleGenerations.length;
  const moreProjects = action.impact.affectedProjects.length > 1;
  const impactPeek =
    [
      affected ? `${affected} plano${affected === 1 ? "" : "s"}` : null,
      stale ? `${stale} resultado${stale === 1 ? "" : "s"} sin vigencia` : null,
      spatial ? "dependencias espaciales" : null,
    ]
      .filter(Boolean)
      .join(" · ") || "Sin efectos colaterales";
  const spatialPeek = spatial
    ? [
        spatial.scenes.length ? `${spatial.scenes.length} plano${spatial.scenes.length === 1 ? "" : "es"} espacial${spatial.scenes.length === 1 ? "" : "es"}` : null,
        spatialGuidanceChanges ? `${spatialGuidanceChanges} guía${spatialGuidanceChanges === 1 ? "" : "s"} espacial${spatialGuidanceChanges === 1 ? "" : "es"} cambia${spatialGuidanceChanges === 1 ? "" : "n"} de estado` : null,
      ]
        .filter(Boolean)
        .join(" · ") || "Dependencias espaciales"
    : "";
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
      <Button className="action-card__title" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="action-card__title-text">{action.title}</span>
        <span className="action-card__toggle-hint">{open ? "Ocultar" : action.changes.length || promptChanges.length ? "Ver cambios" : "Ver detalles"}</span>
        <span className="chev">
          <Icon name="chevron" size={14} />
        </span>
      </Button>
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
            <Button variant="primary" size="sm" disabled={disabled} onClick={() => a.confirmAction(action.id)} aria-label={`Confirmar ${action.title}`}>
              {busy ? <span className="spinner" /> : <Icon name="check" size={13} />} Confirmar
            </Button>
            <Button variant="ghost" size="sm" disabled={disabled} onClick={() => a.discardAction(action.id)}>
              <Icon name="trash" size={13} /> Descartar
            </Button>
          </>
        )}
        {undo && (
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => a.undoAction(action.id)} aria-label={`Deshacer ${action.title}`}>
            <Icon name="refresh" size={12} /> Deshacer
          </Button>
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

          {spatial && (spatial.scenes.length > 0 || spatialGuidance.length > 0) && (
            <Fold title="Inteligencia espacial" icon="cube" peek={spatialPeek}>
              <p className="hint" style={{ margin: 0 }}>
                Geometría y proxies estimados no son verdad física verificada. Las guías espaciales son auxiliares opcionales: nunca sustituyen plancha, decorado, cara, vestuario o atrezo.
              </p>
              {spatial.scenes.map((scene) => (
                <div className="action-change" key={scene.assetId}>
                  <div className="action-change__head">
                    <b>{scene.label}</b>
                    <span className={`badge ${scene.provenance === "estimated" || scene.provenance === "mixed" ? "badge--warn" : ""}`}>
                      {SPATIAL_PROVENANCE_LABEL[scene.provenance] ?? scene.provenance} · {SPATIAL_CONFIDENCE_LABEL[scene.confidence] ?? scene.confidence}
                    </span>
                  </div>
                  <p className="hint" style={{ margin: 0 }}>
                    {scene.declaredPrimitives} primitiva{scene.declaredPrimitives === 1 ? "" : "s"} definida{scene.declaredPrimitives === 1 ? "" : "s"} · {scene.estimatedPrimitives} estimada{scene.estimatedPrimitives === 1 ? "" : "s"} · {scene.unobserved} no observada{scene.unobserved === 1 ? "" : "s"}
                  </p>
                  {scene.warnings.map((warning) => (
                    <p className="hint" key={warning} style={{ margin: 0 }}>
                      <span className="badge badge--warn">Aviso</span> {warning}
                    </p>
                  ))}
                </div>
              ))}
              {spatialGuidance.length > 0 && (
                <>
                  <div className="action-field__label">Guías espaciales dependientes</div>
                  <ul className="action-list">
                    {spatialGuidance.slice(0, 8).map((entry) => (
                      <li key={`${entry.projectId}-${entry.shotId}`}>
                        {projectName(entry.projectId)} · {shotName(entry.shotId)}: {entry.previousStatus ? `${SPATIAL_STATUS_LABEL[entry.previousStatus] ?? entry.previousStatus} → ` : ""}
                        <b>{SPATIAL_STATUS_LABEL[entry.status] ?? entry.status}</b>
                        {entry.reason ? ` (${SPATIAL_REASON_LABEL[entry.reason] ?? entry.reason})` : ""}
                        {entry.resourceId ? ` · recurso ${entry.resourceId}` : ""}
                      </li>
                    ))}
                    {spatialGuidance.length > 8 && <li>y {spatialGuidance.length - 8} más…</li>}
                  </ul>
                </>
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
          <Button
            key={item.id}
            type="button"
            className={`filter-chip${filter === item.id ? " is-active" : ""}`}
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            <Icon name={item.icon} size={12} /> {item.label} <span className="filter-chip__count">{counts[item.id]}</span>
          </Button>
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
  const { actions } = useAssistant();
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
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? "Ocultar" : "Ver detalle"}
          <span className={`chev${open ? " is-open" : ""}`} aria-hidden="true">
            <Icon name="chevron" size={12} />
          </span>
        </Button>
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
                  <li key={id}>{actions.find(action => action.id === id)?.title ?? "Cambio anterior"}</li>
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
                      {tool.actionStatus ? ` · ${STATUS[tool.actionStatus].label}` : ""}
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
          <b>Aún no hay consultas</b>
          <span>Aquí podrás consultar tus peticiones y las respuestas del asistente.</span>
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

async function attachmentImage(file: File): Promise<{ mime: string; data: string } | null> {
  if (!file.type.startsWith("image/")) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const max = 1024;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) return null;
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    return data ? { mime: "image/jpeg", data } : null;
  } catch {
    return null;
  }
}

export function AssistantPanel() {
  const a = useAssistant();
  const { project, mentionables, reload, selectedShotId } = useProject();
  const pathname = usePathname();
  const activeShot = pathname.endsWith("/storyboard") ? project.shots.find(shot => shot.id === selectedShotId) : undefined;
  const activeIndex = activeShot ? project.shots.findIndex(shot => shot.id === activeShot.id) + 1 : 0;
  const section = pathname.endsWith("/storyboard") ? "Planos"
    : pathname.endsWith("/assets") ? "Recursos"
    : pathname.endsWith("/guion") ? "Guion"
    : pathname.endsWith("/montaje") ? "Montaje"
    : pathname.includes("/ajustes") ? "Ajustes"
    : pathname.endsWith("/biblioteca") ? "Biblioteca"
    : "Inicio";
  const suggestionGroups = project.shots.length ? [
    { id: "review", title: "Revisar", icon: "shield", items: [
      activeShot ? `Revisa la continuidad de @${activeShot.slug} con los planos contiguos` : "Revisa la continuidad entre planos",
      "¿Qué falta para terminar? Ve por orden",
    ] },
    { id: "create", title: "Crear", icon: "sparkle", items: [
      "Propón el siguiente plano con acción y cámara",
      "Saca ideas nuevas del guion y la biblia visual",
    ] },
    { id: "learn", title: "Entender", icon: "info", items: [
      "¿Qué puedes hacer en este proyecto?",
      "Explícame qué cambia si edito la biblia visual",
    ] },
  ] : SUGGESTION_GROUPS;
  const toast = useToast();
  const { draft, clear, text, setText } = useContext(DraftCtx);
  const [tab, setTab] = useState<"chat" | "activity" | "turns">("chat");
  const [attaching, setAttaching] = useState(false);
  const uploadingRef = useRef(false);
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
  }, [draft, clear, setText]);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [a.entries.length, a.busy, tab]);

  const m = useMentions({ items: mentionables, ref: input, setValue: setText, placement: "above" });
  const noLlm = a.llm.length > 0 && !a.llm.some((l) => l.available);
  const locked = a.busy || attaching;
  const modelReady = a.modelStatus === "ok";
  const submit = () => {
    if (!text.trim() || locked || noLlm || !modelReady) return;
    const t = text;
    setText("");
    void a.send(t);
  };
  const attachFiles = async (files: File[]) => {
    if (a.busy || attaching || uploadingRef.current || !modelReady) return;
    uploadingRef.current = true;
    setAttaching(true);
    setTab("chat");
    try {
      const added: Resource[] = [];
      const images: { mime: string; data: string }[] = [];
      const skipped: string[] = [];
      for (const file of files) {
        try {
          const media = await uploadFile(file);
          const resource = await api<Resource>(`/api/projects/${project.id}/resources`, {
            body: { mediaId: media.id, name: file.name.replace(/\.[^.]+$/, ""), file: file.name },
          });
          added.push(resource);
          if (images.length < 4) {
            const image = await attachmentImage(file);
            if (image) images.push(image);
          }
        } catch {
          skipped.push(file.name);
        }
      }
      await reload();
      if (skipped.length) toast(`No pude subir: ${skipped.join(", ")}`, "err");
      if (!added.length) return;
      const list = added.map((resource) => `@${resource.slug} (${resource.type}${resource.file ? `, ${resource.file}` : ""})`).join(", ");
      const typed = text.trim();
      setText("");
      const prompt = typed
        ? `${typed}\n\nArchivos que acabo de añadir al proyecto: ${list}`
        : `He añadido estos archivos al proyecto como material: ${list}. ${images.length ? "Mira las imágenes adjuntas y " : ""}dime qué son y cómo integrarlos; si hay documentos, léelos con read_document.`;
      toast(`${added.length} archivo${added.length === 1 ? "" : "s"} añadido${added.length === 1 ? "" : "s"} al proyecto`, "ok");
      await a.send(prompt, images);
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      uploadingRef.current = false;
      setAttaching(false);
    }
  };
  const chatDrop = useFileDrop({ onFiles: attachFiles, disabled: a.busy || attaching });
  const providers = a.llm
    .filter((l) => l.available)
    .map((l) => ({ value: l.id, label: l.label, hint: l.model || undefined, icon: <ProviderIcon id={l.id} size={15} /> }));
  const modelOptions = useMemo(() => {
    const list = a.models.map((entry) => ({
      value: entry.id,
      label: entry.id,
      ...(entry.tools === true
        ? { badge: <span className="tool-badge" title="Tool calling verificado" aria-label="Tool calling verificado"><Icon name="tool" size={11} /></span>, ...(entry.label && entry.label !== entry.id ? { hint: entry.label } : {}) }
        : entry.label && entry.label !== entry.id ? { hint: entry.label } : {}),
    }));
    if (a.model && !list.some((entry) => entry.value === a.model)) {
      list.unshift({ value: a.model, label: a.model, hint: "modelo actual de la conexión" });
    }
    return list;
  }, [a.models, a.model]);

  return (
    <div className={`chat${chatDrop.over ? " is-over" : ""}`} {...chatDrop.handlers}>
      {chatDrop.over && (
        <div className="chat__drop" aria-hidden="true">
          <div>
            <b>Suelta para añadir al proyecto y pasarle los archivos al asistente</b>
            <span>Se suben, quedan en Recursos con su @ y el asistente los recibe en este mensaje.</span>
          </div>
        </div>
      )}
      <div className="chat__tabs" role="tablist" aria-label="Asistente">
        <Button role="tab" aria-selected={tab === "chat"} className={tab === "chat" ? "is-active" : ""} onClick={() => setTab("chat")}>
          <Icon name="chat" size={14} /> Conversación
        </Button>
        <Button role="tab" aria-selected={tab === "activity"} className={tab === "activity" ? "is-active" : ""} onClick={() => setTab("activity")}>
          <Icon name="edit" size={14} /> Cambios {pending > 0 && <span className="badge badge--warn">{pending}</span>}
        </Button>
        <Button role="tab" aria-selected={tab === "turns"} className={tab === "turns" ? "is-active" : ""} onClick={() => setTab("turns")}>
          <Icon name="clock" size={14} /> Historial
        </Button>
      </div>
      {tab === "activity" ? (
        <Activity />
      ) : tab === "turns" ? (
        <Turns />
      ) : (
        <>
          <div className="chat__context" role="note">
            <Icon name="pin" size={12} />
            <span>{section}{activeShot ? " · " : ""}</span>
            {activeShot && <b>Plano {String(activeIndex).padStart(2, "0")} · {activeShot.title}</b>}
            <span className="spacer" />
            <span className="chat__context-hint">Contexto del proyecto</span>
          </div>
          <div className="chat__log" ref={log}>
            {a.entries.length === 0 && (
              <div className="chat__welcome">
                <div className="chat__welcome-head">
                  <span className="chat__welcome-icon" aria-hidden="true">
                    <Icon name="sparkle" size={16} />
                  </span>
                  <div>
                    <b>¿Qué quieres cambiar o revisar?</b>
                    <p className="muted">{project.name}{project.shots.length ? ` · ${project.shots.length} planos` : ""}</p>
                  </div>
                </div>
                <p className="chat__welcome-note">
                  Puedo leer el proyecto, proponer cambios en los datos y preparar prompts.
                  <b> Nunca genero ni gasto sin que lo confirmes.</b>
                </p>
                {noLlm && (
                  <div className="issue" role="status">
                    <span className="dot dot--warn" />
                    <div>
                      Conecta un modelo de lenguaje en <a className="help-link" href="/ajustes">Ajustes</a> para empezar.
                    </div>
                  </div>
                )}
                <div className="suggest" aria-label="Ejemplos">
                  {suggestionGroups.map((group) => (
                    <div className="suggest__group" key={group.id}>
                      <span className="suggest__title"><Icon name={group.icon} size={12} /> {group.title}</span>
                      {group.items.map((s) => (
                        <Button variant="custom" key={s} onClick={() => {
                          setText(text.trim() ? `${text}\n${s}` : s);
                          input.current?.focus();
                        }} disabled={locked}>
                          <span>{s}</span>
                          <Icon name="chevron" size={13} />
                        </Button>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {a.entries.map((e, i) => (
              <div key={e.runId ?? `entry-${i}`} className={`msg msg--${e.role}`}>
                {e.role === "assistant" ? (
                  <>
                    <span className="msg__avatar" aria-hidden="true">
                      <Icon name={e.text.startsWith("⚠") ? "alert" : "sparkle"} size={12} />
                    </span>
                    <div className="msg__body">
                      {e.text.startsWith("⚠") ? (
                        <>
                          <p className="msg__error" role="alert">{e.text.replace(/^⚠\s*/, "")}</p>
                          <Button variant="default" size="sm" disabled={locked} onClick={() => {
                            const last = [...a.entries].reverse().find((entry) => entry.role === "user");
                            if (last) void a.send(last.text);
                          }}>
                            <Icon name="refresh" size={13} /> Reintentar
                          </Button>
                        </>
                      ) : (
                        <div className="msg__text">
                          <Markdown text={(e.runId && a.runs.find(run => run.id === e.runId)?.reply) || e.text} />
                        </div>
                      )}
                      {e.guardApplied && (
                        <p className="msg__note">
                          <Icon name="shield" size={12} />
                          <span>El asistente corrigió una respuesta sin verificar. Puedes verla en Historial.</span>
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
            {locked && (
              <div className="chat__busy" role="status">
                <span className="spinner" /> {attaching ? "Subiendo archivos y añadiéndolos al proyecto…" : "Preparando y comprobando…"}
              </div>
            )}
          </div>
          <div className="chat__compose">
            {a.entries.length > 0 && !locked && (
              <div className="chat__quick" aria-label="Tareas frecuentes">
                {(activeShot
                  ? [`Revisa @${activeShot.slug}`, "¿Qué falta para terminar?", "Propón el siguiente paso"]
                  : ["Revisa la continuidad", "¿Qué falta para terminar?", "Propón el siguiente paso"]).map((task) => (
                  <Button variant="custom" key={task} onClick={() => {
                    setText(text.trim() ? `${text}\n${task}` : task);
                    input.current?.focus();
                  }}>{task}</Button>
                ))}
              </div>
            )}
            {locked ? (
              <p className="composer__locked hint" role="status">
                El asistente está trabajando. Puedes escribir, pero espera a que termine para enviar.
              </p>
            ) : a.modelStatus === "checking" ? (
              <p className="composer__locked hint" role="status">
                Comprobando que el modelo admite tool calling…
              </p>
            ) : a.modelStatus === "error" ? (
              <p className="composer__locked hint" role="alert">
                Este modelo no sirve para el asistente: {a.modelError} Elige otro modelo.
              </p>
            ) : null}
            <div className="composer">
              <div className="m-wrap">
                <TextControl
                  ref={input}
                  placeholder="Escribe un mensaje… Usa @ para mencionar un plano o recurso."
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
                    label="Proveedor de lenguaje"
                    disabled={locked}
                    size="sm"
                    placement="top"
                    className="composer__model"
                    options={providers}
                  />
                )}
                {providers.length > 0 && (
                  <Picker
                    value={a.model}
                    onChange={a.setModel}
                    label="Modelo"
                    leading={<ProviderIcon id={a.provider} size={15} />}
                    disabled={locked || (!a.model && !modelOptions.length)}
                    size="sm"
                    placement="top"
                    className="composer__model"
                    searchable
                    searchPlaceholder="Buscar modelo…"
                    options={modelOptions}
                    placeholder={a.modelsLoading ? "Cargando modelos…" : "Elegir modelo"}
                  />
                )}
                {providers.length > 0 && !a.modelsLoading && !modelOptions.length && (
                  <InputControl
                    className="input composer__model"
                    value={a.model}
                    onChange={(e) => a.setModel(e.target.value)}
                    placeholder="Id del modelo"
                    aria-label="Id del modelo"
                    spellCheck={false}
                  />
                )}
                <span className="spacer" />
                <Button variant="primary" size="sm" className="composer__send" type="button" onClick={submit} disabled={!text.trim() || locked || noLlm || !modelReady} aria-busy={locked || a.modelStatus === "checking"}>
                  {locked || a.modelStatus === "checking" ? <span className="spinner" /> : <Icon name="send" size={14} />} {locked ? "Esperando…" : a.modelStatus === "checking" ? "Comprobando…" : "Enviar"}
                </Button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
