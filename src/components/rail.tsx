"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./icons";
import { useProject } from "./project-context";
import { pipeline } from "./pipeline";

/** Left rail: the project's sections, always in the same place, each with its progress. */
export function Rail() {
  const ctx = useProject();
  const { project } = ctx;
  const path = usePathname();
  const base = `/p/${project.id}`;
  const steps = pipeline(ctx);
  const meta = (key: string) => steps.find((s) => s.key === key);
  const items = [
    { href: base, icon: "flow", label: "Flujo", meta: `${steps.filter((s) => s.done).length}/${steps.length}` },
    { href: `${base}/guion`, icon: "script", label: "Guion y biblia", step: "script" },
    { href: `${base}/assets`, icon: "assets", label: "Assets", step: "assets", meta: String(ctx.projectAssets.length) },
    { href: `${base}/storyboard`, icon: "board", label: "Storyboard", step: "frames", meta: String(project.shots.length) },
    { href: `${base}/montaje`, icon: "cut", label: "Montaje", step: "videos" },
  ];
  return (
    <nav className="rail" aria-label="Secciones del proyecto">
      <Link href="/" className="rail__brand" title="Todos los proyectos">
        <span className="rail__logo">R</span>
        <span className="rail__project">
          <span className="label">Proyecto</span>
          <b>{project.name}</b>
        </span>
      </Link>
      <div className="rail__nav">
        {items.map((it) => {
          const st = it.step ? meta(it.step) : undefined;
          return (
            <Link key={it.href} href={it.href} className="rail__item" aria-current={path === it.href ? "page" : undefined}>
              <Icon name={it.icon} />
              <span>{it.label}</span>
              {it.meta ? <span className="rail__meta">{it.meta}</span> : st ? <span className={`dot ${st.done ? "dot--ok" : ""}`} style={{ marginLeft: "auto" }} /> : null}
            </Link>
          );
        })}
      </div>
      <div className="rail__foot">
        <Link href={`${base}/ajustes`} className="rail__item" aria-current={path === `${base}/ajustes` ? "page" : undefined}>
          <Icon name="settings" />
          <span>Ajustes del proyecto</span>
        </Link>
        <Link href="/biblioteca" className="rail__item">
          <Icon name="library" />
          <span>Biblioteca</span>
        </Link>
        <Link href="/" className="rail__item">
          <Icon name="home" />
          <span>Proyectos</span>
        </Link>
      </div>
    </nav>
  );
}
