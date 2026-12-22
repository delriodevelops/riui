"use client";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";

export type ThemeChoice = "system" | "light" | "dark";

const KEY = "riui-theme";
function readTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === "system" || v === "dark" ? v : "light";
  } catch {
    return "light";
  }
}

/** Appearance selector. The default is light; an explicit choice is remembered in this browser. */
export function ThemeSelect() {
  const [choice, setChoice] = useState<ThemeChoice>("light");
  useEffect(() => {
    setChoice(readTheme());
    const sync = () => setChoice(readTheme());
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const pick = (next: ThemeChoice) => {
    setChoice(next);
    try {
      localStorage.setItem(KEY, next);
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
