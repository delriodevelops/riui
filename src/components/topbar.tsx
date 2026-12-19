"use client";
import { Icon } from "./icons";
import { useAssistant } from "./assistant";

/** Page header inside a project: the page's name, at most one or two actions, and the assistant. */
export function Topbar({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) {
  const a = useAssistant();
  const pending = a.actions.filter((action) => action.status === "proposed").length;
  return (
    <header className="topbar">
      <h1>{title}</h1>
      <span className="spacer" />
      {children}
      <button className="btn btn--sm" onClick={() => a.setOpen(!a.open)} aria-pressed={a.open} aria-label={pending ? `Asistente, ${pending} propuesta${pending === 1 ? "" : "s"} pendiente${pending === 1 ? "" : "s"}` : "Asistente"}>
        <Icon name="sparkle" size={14} /> Asistente
        {pending > 0 && <span className="badge badge--warn">{pending}</span>}
      </button>
    </header>
  );
}
