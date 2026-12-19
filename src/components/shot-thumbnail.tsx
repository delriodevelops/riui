"use client";
import { useState } from "react";
import { mediaUrl, posterUrl } from "./api";
import { Icon } from "./icons";

export function ShotThumbnail({ video, image, frame }: { video?: string; image?: string; frame?: number }) {
  const poster = posterUrl(video, frame);
  const still = mediaUrl(image);
  const [failed, setFailed] = useState<string[]>([]);
  const src = [poster, still].find((url) => url && !failed.includes(url));
  return src
    ? <img src={src} alt="" draggable={false} loading="lazy" onError={() => setFailed((urls) => [...urls, src])} />
    : <Icon name={video ? "video" : "image"} size={18} />;
}
