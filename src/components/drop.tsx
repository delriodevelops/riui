"use client";
import { useRef, useState } from "react";
import { Icon } from "./icons";

/** True when a drag event carries files (not text or an internal timeline drag). */
export function hasDraggedFiles(event: React.DragEvent) {
  const transfer = event.dataTransfer;
  if (!transfer) return false;
  if ((transfer.files?.length ?? 0) > 0) return true;
  return Array.from(transfer.types ?? []).includes("Files");
}

/**
 * Shared file drop target. Nested targets stop propagation so dropping a photo
 * on one reference slot does not also trigger the page or gallery drop area.
 */
export function useFileDrop(options: {
  onFiles: (files: File[]) => void | Promise<void>;
  disabled?: boolean;
  accept?: (file: File) => boolean;
}) {
  const { onFiles, disabled = false, accept } = options;
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const reset = () => {
    depth.current = 0;
    setOver(false);
  };
  const handlers = {
    onDragEnter(event: React.DragEvent) {
      if (disabled || !hasDraggedFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      depth.current++;
      if (!over) setOver(true);
    },
    onDragOver(event: React.DragEvent) {
      if (disabled || !hasDraggedFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    },
    onDragLeave(event: React.DragEvent) {
      if (disabled) return;
      event.preventDefault();
      event.stopPropagation();
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    },
    onDrop(event: React.DragEvent) {
      if (disabled || !hasDraggedFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      reset();
      const all = [...(event.dataTransfer?.files ?? [])];
      const files = accept ? all.filter(accept) : all;
      if (files.length) void onFiles(files);
    },
  };
  return { over, handlers };
}

export const imageFile = (file: File) => file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|avif)$/i.test(file.name);
export const videoFile = (file: File) => file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/i.test(file.name);
export const audioFile = (file: File) => file.type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(file.name);

/** Full-page drop veil. Pointer events stay on the underlying target. */
export function DropVeil({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="drop-veil" aria-hidden="true">
      <div className="drop-veil__card">
        <Icon name="inbox" size={24} />
        <b>{title}</b>
        {hint && <span>{hint}</span>}
      </div>
    </div>
  );
}
