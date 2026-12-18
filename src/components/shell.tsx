"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./icons";

/** Frame for pages outside a project: the same rail, with global sections. */
export function GlobalShell({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname();
  const items = [
    { href: "/", icon: "home", label: "Proyectos" },
    { href: "/biblioteca", icon: "library", label: "Biblioteca" },
    { href: "/ajustes", icon: "settings", label: "Ajustes" },
  ];
  return (
    <div className="app">
      <nav className="rail" aria-label="Secciones">
        <Link href="/" className="rail__brand">
          <span className="rail__logo">R</span>
          <span className="rail__project">
            <b>RIUI</b>
            <span className="label">guion → storyboard</span>
          </span>
        </Link>
        <div className="rail__nav">
          {items.map((it) => (
            <Link key={it.href} href={it.href} className="rail__item" aria-current={path === it.href ? "page" : undefined}>
              <Icon name={it.icon} />
              <span>{it.label}</span>
            </Link>
          ))}
        </div>
      </nav>
      <main className="main">
        <header className="topbar">
          <h1>{title}</h1>
          <span className="spacer" />
          {actions}
        </header>
        {children}
      </main>
    </div>
  );
}
