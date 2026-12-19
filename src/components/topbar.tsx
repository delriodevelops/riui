"use client";
import { Icon } from "./icons";
import { useAssistant } from "./assistant";

/** Page header inside a project: the page's name, at most one or two actions, and the assistant. */
export function Topbar({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) {
  const a = useAssistant();
  return (
    <header className="topbar">
      <h1>{title}</h1>
      <span className="spacer" />
      {children}
      <button className="btn btn--sm" onClick={() => a.setOpen(!a.open)} aria-pressed={a.open}>
        <Icon name="sparkle" size={14} /> Asistente
      </button>
    </header>
  );
}
