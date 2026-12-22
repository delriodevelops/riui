"use client";
import Link from "next/link";
import { Studio } from "@/components/storyboard";
import { useProject } from "@/components/project-context";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icons";

export default function StoryboardPage() {
  const { project, selectedShotId } = useProject();
  const total = project.shots.reduce((s, x) => s + x.duration, 0);
  return (
    <>
      <Topbar
        title={
          <>
            Planos <span className="faint mono" style={{ fontWeight: 400, fontSize: "var(--fs-s)", marginLeft: 8 }}>{project.shots.length} · {total}s</span>
          </>
        }
      >
        {selectedShotId && <Link className="btn btn--sm" href={`/estudio?project=${project.id}&shot=${selectedShotId}`} target="_blank" rel="noreferrer">
          <Icon name="cube" size={16}/> Estudio 3D ↗
        </Link>}
        <Link aria-label="Imprimir" title="Imprimir" className="btn btn--ghost btn--sm" href={`/p/${project.id}/print`} target="_blank">
          <Icon name="print" size={14} /> Imprimir
        </Link>
      </Topbar>
      <Studio />
    </>
  );
}
