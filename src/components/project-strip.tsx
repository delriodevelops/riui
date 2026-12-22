import Link from "next/link";
import { keyframeOf, videoOf } from "@/lib/domain/timeline";
import { useProject } from "./project-context";
import { ShotThumbnail } from "./shot-thumbnail";

export function ProjectStrip() {
  const { project, selectedShotId, selectShot } = useProject();
  const shots = project.shots;
  if (!shots.length) return null;
  return (
    <section className="project-strip" aria-label="Secuencia de planos">
      <div className="row">
        <h3>Secuencia</h3>
        <span className="hint">{shots.length} {shots.length === 1 ? "plano" : "planos"} · {shots.reduce((sum, s) => sum + s.duration, 0)} s</span>
      </div>
      <div className="project-strip__track">
        {shots.map((shot, i) => (
          <Link key={shot.id} href={`/p/${project.id}/storyboard`} onClick={() => selectShot(shot.id)}
            aria-current={shot.id === selectedShotId ? "true" : undefined} title={shot.title}>
            <span className="project-strip__image"><ShotThumbnail video={videoOf(shot)} image={keyframeOf(shot)} /></span>
            <span className="project-strip__title">{String(i + 1).padStart(2, "0")} · {shot.title}</span>
            <span className="hint">{shot.duration} s</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
