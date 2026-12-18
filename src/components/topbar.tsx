"use client";
import { Icon } from "./icons";
import { useAssistant } from "./assistant";

/** Page header inside a project: where you are, the page's actions, and the assistant toggle. */
export function Topbar({ title, children, hideAssistant }: { title: string; children?: React.ReactNode; hideAssistant?: boolean }) {
  const a = useAssistant();
  return (
    <header className="topbar">
      <h1>{title}</h1>
      <span className="spacer" />
      {children}
      {!hideAssistant && (
        <button className={`btn btn--sm${a.open ? "" : " btn--ghost"}`} onClick={() => a.setOpen(!a.open)} aria-pressed={a.open}>
          <Icon name="sparkle" size={14} /> Asistente
        </button>
      )}
    </header>
  );
}
