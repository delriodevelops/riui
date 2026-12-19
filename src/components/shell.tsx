"use client";
import { Rail } from "./rail";

/** Frame for pages outside a project. */
export function GlobalShell({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="app">
      <Rail />
      <main className="main">
        <header className="topbar">
          <h1>{title}</h1>
          <span className="spacer" />
          {actions}
        </header>
        {children}
      </main>
    </div>
  );
}
