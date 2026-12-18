"use client";
import Link from "next/link";
import { Studio } from "@/components/storyboard";
import { useProject } from "@/components/project-context";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icons";

export default function StoryboardPage() {
  const { project } = useProject();
  return (
    <>
      <Topbar title="Storyboard" hideAssistant>
        <Link className="btn btn--ghost btn--sm" href={`/p/${project.id}/print`} target="_blank">
          <Icon name="print" size={14} /> Hoja de storyboard
        </Link>
      </Topbar>
      <Studio />
    </>
  );
}
