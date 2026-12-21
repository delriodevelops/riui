import type {
  ActionContextRead,
  ActionSkillEvidence,
  AssistantActionActor,
  AssistantActionStatus,
  AssistantAction,
} from "./assistant-actions";

/** Project the decision made after the original reply without rewriting the audit log. */
export function currentRun(run: AssistantRun, actions: Map<string, AssistantAction>): AssistantRun {
  if (run.status !== "awaiting-confirmation" || !run.actionIds.length) return run;
  const linked = run.actionIds.map(id => actions.get(id));
  if (linked.some(action => !action || ["proposed", "pending", "executed"].includes(action.status))) return run;
  const labels = linked.map(action => {
    if (action?.undoneBy) return "Cambio deshecho";
    switch (action?.status) {
      case "verified": return "Cambio aplicado y verificado";
      case "discarded": return "Propuesta descartada";
      case "expired": return "Propuesta caducada";
      default: return "Cambio fallido";
    }
  });
  return {
    ...run,
    status: linked.some(action => action?.status === "failed") ? "failed" : "completed",
    reply: [...new Set(labels)].join(" · "),
    tools: run.tools.map(tool => {
      const action = tool.actionId && actions.get(tool.actionId);
      return action ? { ...tool, actionStatus: action.status } : tool;
    }),
  };
}

/**
 * Durable record of one assistant or MCP turn. Unlike an action (which only
 * exists when something is edited), a run records read-only work too: which
 * tools ran, which context was retrieved, which skills were actually loaded
 * and what the model originally said. A run never proves that a change was
 * applied; the linked action's verification does.
 */

export type AssistantRunStatus =
  | "running"
  | "completed"
  | "awaiting-confirmation"
  | "failed"
  | "limit";

export type RunToolKind = "read" | "mutation" | "blocked";

export interface RunToolExecution {
  id: string;
  tool: string;
  kind: RunToolKind;
  ok: boolean;
  at: string;
  durationMs?: number;
  /** SHA-256 of the canonical arguments, safe to compare across turns. */
  argsDigest?: string;
  /** Bounded excerpt of the arguments (never secrets). */
  argsExcerpt?: string;
  resultDigest?: string;
  resultSummary?: string;
  error?: string;
  actionId?: string;
  actionStatus?: AssistantActionStatus;
  simulated?: boolean;
}

export interface RunSkillUse extends ActionSkillEvidence {
  /** Characters actually placed in the prompt (or returned by read_skill). */
  loadedChars?: number;
}

export interface AssistantRun {
  id: string;
  projectId: string;
  createdAt: string;
  finishedAt?: string;
  actor: AssistantActionActor;
  /** The user's last message (or MCP tool name/request), bounded. */
  request: string;
  provider?: string;
  model?: string;
  status: AssistantRunStatus;
  steps: number;
  tools: RunToolExecution[];
  /** Context actually retrieved successfully during this turn. */
  context: ActionContextRead[];
  /** Skills loaded into the assistant prompt or returned by read_skill. */
  skills: RunSkillUse[];
  actionIds: string[];
  /** Raw final model reply, retained for audit even when replaced. */
  modelReply?: string;
  /** Reply actually shown to the user (canonical or guarded). */
  reply?: string;
  /** True when the server replaced an unsupported success claim. */
  guardApplied?: boolean;
  error?: string;
}

/** Maximum runs retained per project on disk. */
export const MAX_RUNS_PER_PROJECT = 100;
