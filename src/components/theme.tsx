"use client";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";

export type ThemeChoice = "system" | "light" | "dark";

const KEY = "riui-theme";
function readTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

/** Appearance selector. The default is the system theme; an explicit choice is remembered in this browser. */
export function ThemeSelect() {
  const [choice, setChoice] = useState<ThemeChoice>("system");
  useEffect(() => {
    setChoice(readTheme());
    const sync = () => setChoice(readTheme());
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const pick = (next: ThemeChoice) => {
    setChoice(next);
    try {
      if (next === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch {}
    document.documentElement.dataset.theme = next === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
      : next;
  };
  return (
    <div className="seg" role="group" aria-label="Apariencia">
      {(["system", "light", "dark"] as const).map((v) => (
        <Button variant="custom" key={v} type="button" aria-pressed={choice === v} onClick={() => pick(v)}>
          {v === "system" ? "Sistema" : v === "light" ? "Claro" : "Oscuro"}
        </Button>
      ))}
    </div>
  );
}
