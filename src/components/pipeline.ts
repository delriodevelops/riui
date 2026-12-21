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
  const requested = shots.filter(s => s.fromKeyframe !== false && !s.chainFromPrevious);
  const framed = requested.filter((s) => s.keyframe?.status === "done" && s.approved).length;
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
    { key: "shots", title: "Planos", why: "Cada plano necesita una acción visible.", section: "storyboard", done: shots.length > 0 && shots.every((s) => s.action.trim()) },
    {
      key: "frames",
      title: "Fotogramas opcionales",
      why: "Aprueba solo los fotogramas que quieras usar para fijar el encuadre.",
      section: "storyboard",
      done: shots.length > 0 && framed === requested.length,
      progress: [framed, requested.length],
    },
    {
      key: "videos",
      title: "Vídeos y montaje",
      why: "Genera cada clip con las referencias elegidas y únelos en orden.",
      section: "montaje",
      done: shots.length > 0 && filmed === shots.length,
      progress: [filmed, shots.length],
    },
  ];
}
