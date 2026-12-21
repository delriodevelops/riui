"use client";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Icon } from "./icons";

interface Item {
  href: string;
  icon: string;
  label: string;
}

/**
 * Left rail. Inside a project: the five places of the work, in the order you
 * use them, plus library and settings at the foot. Outside: projects, library,
 * settings. Nothing else lives here.
 */
export function Rail({ project }: { project?: { id: string; name: string } }) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 1180px)");
    function sync() {
      let saved = null;
      try { saved = localStorage.getItem("riui.rail.collapsed"); } catch {}
      setCollapsed(saved === null ? narrow.matches : saved === "true");
    }
    sync();
    narrow.addEventListener("change", sync);
    return () => narrow.removeEventListener("change", sync);
  }, []);
  const toggleLabel = collapsed ? "Expandir navegación" : "Plegar navegación";
  const base = project ? `/p/${project.id}` : "";
  const main: Item[] = project
    ? [
        { href: base, icon: "home", label: "Inicio" },
        { href: `${base}/guion`, icon: "script", label: "Guion" },
        { href: `${base}/assets`, icon: "assets", label: "Recursos" },
        { href: `${base}/storyboard`, icon: "board", label: "Planos" },
        { href: `${base}/montaje`, icon: "cut", label: "Montaje" },
      ]
    : [
        { href: "/", icon: "home", label: "Proyectos" },
        { href: "/biblioteca", icon: "library", label: "Biblioteca" },
      ];
  const foot: Item[] = project
    ? [
        { href: "/biblioteca", icon: "library", label: "Biblioteca" },
        { href: `${base}/ajustes`, icon: "settings", label: "Ajustes" },
      ]
    : [{ href: "/ajustes", icon: "settings", label: "Ajustes" }];
  const link = (it: Item) => (
    <Link key={it.href} href={it.href} className="rail__item" aria-label={it.label} aria-current={path === it.href ? "page" : undefined}>
      <Icon name={it.icon} size={17} />
      <span>{it.label}</span>
    </Link>
  );
  return (
    <nav className={collapsed ? "rail is-collapsed" : "rail"} aria-label="Secciones">
      <div className="rail__head">
      <Link href="/" className="rail__brand" title="Todos los proyectos" aria-label="Todos los proyectos">
        <span className="rail__logo">R</span>
        <span className="rail__project">
          <b>{project ? project.name : "RIUI"}</b>
          <span>{project ? "← Proyectos" : "Del guion al plano"}</span>
        </span>
      </Link>
      <Button variant="ghost" size="sm" className="btn--icon" type="button" aria-expanded={!collapsed} title={toggleLabel} aria-label={toggleLabel} onClick={() => {
        setCollapsed(!collapsed);
        try { localStorage.setItem("riui.rail.collapsed", String(!collapsed)); } catch {}
      }}>
        <Icon name="sidebar" size={17} />
      </Button>
      </div>
      <div className="rail__nav">{main.map(link)}</div>
      <div className="rail__foot">{foot.map(link)}</div>
    </nav>
  );
}
