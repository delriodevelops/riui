import "server-only";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import type { Resource } from "@/lib/domain/types";
import { uniqueSlug, takenSlugs } from "@/lib/domain/mentions";
import { SWEEP_ANGLES, secondForAngle } from "@/lib/prompting/sweep";
import { BadRequest, getLibrary, getMedia, mediaPath, newId, now, saveMedia, updateLibrary, updateProject } from "@/lib/store/store";

/**
 * Angle plates from a location's 360° sweep. The pan runs at constant speed,
 * so the frame at t = angle / 360 × duration faces that angle. Each frame
 * becomes a loose resource of the project with its own @slug
 * (@paseo-del-canal-90), so any shot can mention the exact axis it needs, and
 * any of them can replace the asset's reverse plate.
 */

const run = promisify(execFile);

async function duration(file: string): Promise<number> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file]);
  return parseFloat(stdout.trim()) || 0;
}

const ANGLE_NAME: Record<number, string> = { 0: "frente (plancha)", 45: "45°", 90: "derecha", 135: "135°", 180: "contraplano", 225: "225°", 270: "izquierda", 315: "315°" };

/** Where an angle really falls in the clip, measured by eye when the pan was not constant. */
export interface SweepMark {
  angle: number;
  second: number;
}

/**
 * `marks` overrides the constant-speed timing: models often turn unevenly or
 * stop short of 360° (HANAMI: ~180° then confused), so the angles that were
 * really filmed are taken at the seconds where they appear, and only those.
 */
export async function extractSweepAngles(projectId: string, assetId: string, angles: number[] = SWEEP_ANGLES, marks?: SweepMark[]): Promise<Resource[]> {
  const lib = await getLibrary();
  const asset = lib.assets.find((a) => a.id === assetId);
  if (!asset) throw new BadRequest("Asset no encontrado");
  const ref = asset.refs.find((r) => r.role === "sweep");
  if (!ref) throw new BadRequest("Esta localización aún no tiene barrido 360°");
  const media = await getMedia(ref.mediaId);
  if (!media) throw new BadRequest("No encuentro el vídeo del barrido");
  const file = mediaPath(media);
  let seconds = 0;
  try {
    seconds = await duration(file);
  } catch {
    throw new BadRequest("Hace falta ffmpeg instalado para sacar los ángulos");
  }
  if (!seconds) throw new BadRequest("El vídeo del barrido está vacío");

  const frames: { angle: number; mediaId: string }[] = [];
  const plan = marks?.length ? marks : angles.map((angle) => ({ angle, second: secondForAngle(angle, seconds) }));
  for (const { angle, second } of plan) {
    // The last frame of a full turn is the opening view again: stay just inside the clip.
    const t = Math.min(Math.max(0, second), Math.max(0, seconds - 0.05));
    const out = path.join(os.tmpdir(), `riui-sweep-${randomUUID()}.png`);
    await run("ffmpeg", ["-v", "error", "-y", "-ss", String(t), "-i", file, "-frames:v", "1", out]);
    const saved = await saveMedia(await fs.readFile(out), "image/png");
    await fs.rm(out, { force: true });
    frames.push({ angle, mediaId: saved.id });
  }

  const created: Resource[] = [];
  await updateProject(projectId, (p) => {
    // A new sweep replaces the angles taken from the previous one.
    p.resources = p.resources.filter((r) => r.sweep?.assetId !== assetId);
    const taken = takenSlugs(p, lib.assets);
    for (const f of frames) {
      const slug = uniqueSlug(`${asset.slug}-${f.angle}`, taken);
      taken.add(slug);
      const r: Resource = {
        id: newId("res"),
        slug,
        name: `${asset.name} · ${ANGLE_NAME[f.angle] ?? `${f.angle}°`}`,
        mediaId: f.mediaId,
        type: "image",
        note: `${asset.handle || "the location"}, facing ${f.angle}° clockwise from its master view`,
        sweep: { assetId, angle: f.angle },
        createdAt: now(),
      };
      p.resources.push(r);
      created.push(r);
    }
  });
  return created;
}

/** Use one angle of the sweep as the asset's reverse plate (180° is the natural one). */
export async function useAngleAsReverse(assetId: string, mediaId: string) {
  await updateLibrary((l) => {
    const a = l.assets.find((x) => x.id === assetId);
    if (!a) throw new BadRequest("Asset no encontrado");
    const master = a.refs.find((ref) => ref.role === "plate" && !ref.light)?.mediaId;
    a.refs = [{ role: "reverse", mediaId, view: "reverse", ...(master ? { derivedFrom: master } : {}) }, ...a.refs.filter((r) => r.role !== "reverse")];
    a.updatedAt = now();
  });
}
