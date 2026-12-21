"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import styles from "./guide.module.css";

export function Chapter({ label, anchors, children }: { label: string; anchors: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let frame = 0;
    function reveal() {
      const id = location.hash.slice(1);
      if (!anchors.split(" ").includes(id)) return;
      setOpen(true);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        (document.getElementById(id) ?? trigger.current)?.scrollIntoView({ block: "start" });
      });
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => {
      window.removeEventListener("hashchange", reveal);
      cancelAnimationFrame(frame);
    };
  }, [anchors]);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={styles.chapter}>
      <CollapsibleTrigger ref={trigger} className={styles.chapterButton}>
        {label}
        <ChevronDown size={20} aria-hidden />
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}
