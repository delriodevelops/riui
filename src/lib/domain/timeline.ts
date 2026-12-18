import type { ClipTrim, Project, Shot } from "./types";

export const EDIT_FPS = 24;
export const videoOf = (shot: Shot) => shot.video?.status === "done" ? shot.video.mediaId : undefined;
export const keyframeOf = (shot: Shot) => shot.keyframe?.status === "done" ? shot.keyframe.mediaId : undefined;
export const setOf = (shot: Shot) => shot.set?.status === "done" ? shot.set.mediaId : undefined;

export type TimelineChange = { order: string[] } | {
  shotId: string;
  mediaId: string;
  range: Pick<ClipTrim, "in" | "out"> | null;
};

/** Deleted shots fall out of the cut and new shots join at the end. */
export function orderedShots(project: Pick<Project, "shots" | "edit">) {
  const remaining = new Map(project.shots.map((shot) => [shot.id, shot]));
  const ordered: Shot[] = [];
  for (const id of project.edit?.order ?? []) {
    const shot = remaining.get(id);
    if (shot) ordered.push(shot);
    remaining.delete(id);
  }
  return [...ordered, ...remaining.values()];
}

export function resolveTrim(trim: ClipTrim | undefined, mediaId: string | undefined, frames: number) {
  if (mediaId && trim?.mediaId === mediaId && trim.in >= 0 && trim.in < trim.out && trim.out <= frames) return trim;
  return { in: 0, out: frames };
}

export function buildTimeline(project: Pick<Project, "shots" | "edit">, videoFrames: Record<string, number>) {
  let start = 0;
  return orderedShots(project).map((shot) => {
    const mediaId = videoOf(shot);
    const frames = (mediaId && videoFrames[mediaId]) || Math.max(1, Math.round(shot.duration * EDIT_FPS));
    const range = resolveTrim(project.edit?.trims?.[shot.id], mediaId, frames);
    const duration = range.out - range.in;
    const entry = { shot, mediaId, frames, range, start, duration };
    start += duration;
    return entry;
  });
}

export type TimelineEntry = ReturnType<typeof buildTimeline>[number];

export function timecode(frame: number, precision = false) {
  const whole = Math.floor(Math.max(0, frame));
  const seconds = Math.floor(whole / EDIT_FPS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}${precision ? `:${pad(whole % EDIT_FPS)}` : ""}`;
}
