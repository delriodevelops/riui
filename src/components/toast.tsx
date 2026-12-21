"use client";
import { createContext, useCallback, useContext, useState } from "react";

type Tone = "ok" | "err" | "info";
interface Toast { id: number; text: string; tone: Tone }
const Ctx = createContext<(text: string, tone?: Tone) => void>(() => {});

export function Toaster({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Tone = "info") => {
    const id = Date.now() + Math.random();
    setItems((t) => [...t, { id, text, tone }]);
    setTimeout(() => setItems((t) => t.filter((x) => x.id !== id)), tone === "err" ? 9000 : 4500);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="toasts">
        {items.map((t) => (
          <div key={t.id} className="toast" role={t.tone === "err" ? "alert" : "status"} aria-live={t.tone === "err" ? "assertive" : "polite"} aria-atomic="true">
            <span className={`dot ${t.tone === "ok" ? "dot--ok" : t.tone === "err" ? "dot--err" : "dot--run"}`} />
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
