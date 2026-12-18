import type { Asset, Project } from "@/lib/domain/types";

/**
 * The workflow every project follows (PRODUCTION_BIBLE §2). Each step knows
 * whether it is done and where it is done, so the app can always say what
 * comes next.
 */
export interface Step {
  key: "script" | "bible" | "assets" | "refs" | "shots" | "frames" | "videos";
  title: string;
  why: string;
  section: string;
  done: boolean;
  progress?: [number, number];
}

export function pipeline({ project, projectAssets }: { project: Project; projectAssets: Asset[] }): Step[] {
  const b = project.bible;
  const withRefs = projectAssets.filter((a) => a.refs.length > 0).length;
  const shots = project.shots;
  const framed = shots.filter((s) => s.keyframe?.status === "done" && s.approved).length;
  const filmed = shots.filter((s) => s.video?.status === "done").length;
  return [
    { key: "script", title: "Guion", why: "El texto del que sale todo. Pégalo o escríbelo.", section: "guion", done: project.script.trim().length > 40 },
    {
      key: "bible",
      title: "Biblia visual",
      why: "Luz, look y mapa del lugar con distancias fijas. Se repite igual en cada prompt.",
      section: "guion",
      done: !!b.light.trim() && !!b.geography.trim(),
    },
    {
      key: "assets",
      title: "Personajes, lugar y objetos",
      why: "Una descripción en inglés por asset, con medidas para lo grande.",
      section: "assets",
      done: projectAssets.some((a) => a.kind === "character") && projectAssets.some((a) => a.kind === "location"),
    },
    {
      key: "refs",
      title: "Referencias aprobadas",
      why: "Cara, vestuario u hoja por personaje; plancha del lugar; objeto sobre gris.",
      section: "assets",
      done: projectAssets.length > 0 && withRefs === projectAssets.length,
      progress: [withRefs, projectAssets.length],
    },
    { key: "shots", title: "Planos", why: "De 4 a 6 planos con acción visible, cámara y estado de cada objeto.", section: "storyboard", done: shots.length >= 4 && shots.every((s) => s.action.trim()) },
    {
      key: "frames",
      title: "Fotogramas aprobados",
      why: "Un fotograma por plano: es lo que fija el espacio. Aprueba cada uno antes de animarlo.",
      section: "storyboard",
      done: shots.length > 0 && framed === shots.length,
      progress: [framed, shots.length],
    },
    {
      key: "videos",
      title: "Vídeos y montaje",
      why: "Cada fotograma aprobado se anima en su clip; el montaje los une en orden.",
      section: "montaje",
      done: shots.length > 0 && filmed === shots.length,
      progress: [filmed, shots.length],
    },
  ];
}
