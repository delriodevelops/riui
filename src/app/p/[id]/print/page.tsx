"use client";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import Link from "next/link";
import { useState } from "react";
import { useProject } from "@/components/project-context";
import { mediaUrl } from "@/components/api";
import { SHOT_SIZES } from "@/lib/domain/types";

/** Printable storyboard sheet (A4 landscape): frame, size, duration, description and camera per shot. */
export default function PrintPage() {
  const { project, assetMap } = useProject();
  const [technical, setTechnical] = useState(false);
  const total = project.shots.reduce((s, x) => s + x.duration, 0);
  return (
    <div className="board" style={{ position: "fixed", inset: 0, overflow: "auto", zIndex: 10 }}>
      <header>
        <div>
          <Link className="no-print board-back" href={`/p/${project.id}/storyboard`}>← Volver a Planos</Link>
          <h1>{project.name}</h1>
          <div className="board-caption" style={{ marginTop: 4 }}>{project.bible.logline}</div>
        </div>
        <div className="board-caption" style={{ textAlign: "right" }}>
          {project.shots.length} planos · {total}s · {project.settings.aspect}
          <div className="no-print board__controls">
            <label><InputControl type="checkbox" checked={technical} onChange={(e) => setTechnical(e.target.checked)} /> Detalles técnicos</label>
            <Button variant="primary" onClick={() => window.print()}>
              Imprimir / guardar PDF
            </Button>
          </div>
        </div>
      </header>
      <div className="board__grid">
        {project.shots.map((s, i) => (
          <article key={s.id} className="board__shot">
            <div className="board__frame" style={{ aspectRatio: project.settings.aspect.replace(":", " / ") }}>
              {s.keyframe?.mediaId ? <img src={mediaUrl(s.keyframe.mediaId)} alt="" /> : "sin fotograma"}
            </div>
            <h4>
              <span>{String(i + 1).padStart(2, "0")}</span> {s.title}
            </h4>
            <small>
              {SHOT_SIZES.find((x) => x.id === s.size)?.label} · {s.duration}s{technical && s.lens ? ` · ${s.lens}` : ""}
            </small>
            <p>{s.description || s.action}</p>
            {technical && s.camera && <small>Cámara: {s.camera}</small>}
            {technical && s.dialogue.map((d, k) => (
              <p key={k}>
                <b>{assetMap[d.assetId]?.name}:</b> «{d.line}»
              </p>
            ))}
          </article>
        ))}
      </div>
    </div>
  );
}
