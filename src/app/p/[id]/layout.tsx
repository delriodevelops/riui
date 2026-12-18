"use client";
import { use } from "react";
import { usePathname } from "next/navigation";
import { ProjectProvider } from "@/components/project-context";
import { AssistantPanel, AssistantProvider, useAssistant } from "@/components/assistant";
import { Rail } from "@/components/rail";

function Frame({ children }: { children: React.ReactNode }) {
  const a = useAssistant();
  const path = usePathname();
  // The storyboard has the assistant as a tab of its side column; elsewhere it is a drawer.
  const drawer = a.open && !path.endsWith("/storyboard");
  return (
    <div className="app" style={drawer ? { gridTemplateColumns: "var(--rail-w) 1fr var(--inspector-w)" } : undefined}>
      <Rail />
      <main className="main">{children}</main>
      {drawer && (
        <aside className="side" style={{ gridColumn: 3, gridRow: 1 }} aria-label="Asistente">
          <div className="tabs">
            <button aria-selected="true">Asistente</button>
          </div>
          <AssistantPanel onClose={() => a.setOpen(false)} />
        </aside>
      )}
    </div>
  );
}

export default function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProjectProvider id={id}>
      <AssistantProvider>
        <Frame>{children}</Frame>
      </AssistantProvider>
    </ProjectProvider>
  );
}
