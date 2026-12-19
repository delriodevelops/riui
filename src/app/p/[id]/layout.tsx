"use client";
import { use } from "react";
import { ProjectProvider, useProject } from "@/components/project-context";
import { AssistantPanel, AssistantProvider, useAssistant } from "@/components/assistant";
import { Rail } from "@/components/rail";
import { Drawer } from "@/components/ui";

function Frame({ children }: { children: React.ReactNode }) {
  const { project } = useProject();
  const a = useAssistant();
  return (
    <div className="app">
      <Rail project={project} />
      <main className="main">{children}</main>
      {a.open && (
        <Drawer title="Asistente" onClose={() => a.setOpen(false)} wide>
          <AssistantPanel />
        </Drawer>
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
