"use client";
import { Button } from "@/components/ui/button";
import { use, useState } from "react";
import { ProjectProvider, useProject } from "@/components/project-context";
import { AssistantPanel, AssistantProvider, useAssistant } from "@/components/assistant";
import { Rail } from "@/components/rail";
import { Drawer } from "@/components/ui";

function Frame({ children }: { children: React.ReactNode }) {
  const { project } = useProject();
  const a = useAssistant();
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="app">
      <Rail project={project} />
      <main className="main">{children}</main>
      {a.open && (
        <Drawer title={<><span>Asistente</span><span className="drawer__title-note">· Propone cambios; tú confirmas</span></>} onClose={() => a.setOpen(false)} wide expanded={expanded}
          actions={<Button variant="ghost" size="sm" className="assistant-size" aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Reducir" : "Ampliar"}
          </Button>}>
          <AssistantPanel />
        </Drawer>
      )}
    </div>
  );
}

export default function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProjectProvider key={id} id={id}>
      <AssistantProvider>
        <Frame>{children}</Frame>
      </AssistantProvider>
    </ProjectProvider>
  );
}
