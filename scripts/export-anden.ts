import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Asset, Project } from "@/lib/domain/types";
import { buildContext, compileShotImage, compileShotSetImage, compileShotVideo, compileVoiceSheet, blockingIssues } from "@/lib/prompting";
import { compileAssetRef } from "@/lib/prompting/assets";
import { compileSweep } from "@/lib/prompting/sweep";
import { videoModel } from "@/lib/providers/catalog";

const output = path.resolve(process.argv[2] ?? "seed/el-anden-nuevo/PROMPTS.md");
const { project, assets, media } = JSON.parse(execFileSync(process.execPath, ["scripts/seed.mjs", "--production", "--plan"], { encoding: "utf8" })) as {
  project: Project;
  assets: Asset[];
  media: Record<string, { file: string; exists: boolean }>;
};
const model = videoModel(project.settings.videoModel);
if (!model) throw new Error("Missing production video model");
const sections = [
  "# EL ANDÉN · Prompts de producción",
  "Generados por RIUI con `npm run prompts:anden`. Adjunta cada archivo en el orden indicado. Completa y aprueba las referencias pendientes antes de renderizar los clips.",
  `Vídeo con \`${model.id}\`, ${project.settings.videoResolution}, ${project.settings.aspect}. Duración total prevista ${project.shots.reduce((total, shot) => total + shot.duration, 0)} s.`,
];
const roleOrder = ["face", "outfit", "sheet", "plate", "reverse", "object"];

function fileLabel(id: string) {
  return `\`${id}\`${media[id]?.exists ? "" : " (pendiente)"}`;
}

function add(title: string, prompt: string, refs: string[]) {
  sections.push(`### ${title}`, ...refs.map((ref) => `- ${ref}`), `\`\`\`text\n${prompt}\n\`\`\``);
}

sections.push("## Referencias visuales");
for (const asset of assets) {
  const refs = [...asset.refs].sort((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role));
  for (const ref of refs) {
    const compiled = compileAssetRef(asset, ref.role, project.bible, undefined, undefined, assets.filter((other) => other.id !== asset.id));
    add(`${asset.name} · ${ref.role} · ${compiled.aspect}`, compiled.prompt, [
      `Salida ${fileLabel(ref.mediaId)}`,
      ...compiled.refs.map((id, i) => `Imagen ${i + 1} ${fileLabel(id)}`),
    ]);
  }
}

const place = assets.find((asset) => asset.kind === "location");
if (!place) throw new Error("Missing production location");
const sweep = compileSweep(place, model, project.bible);
sections.push("## Barrido de escenario");
add(`Giro de ${sweep.duration} s`, sweep.prompt, sweep.startFrame ? [`Primer fotograma ${fileLabel(sweep.startFrame)}`] : []);

sections.push("## Voces");
for (const asset of assets.filter((item) => item.voice)) {
  const voice = asset.voice!;
  const source = voice.clipMediaId!;
  const seconds = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join("seed/el-anden-nuevo", source)], { encoding: "utf8" }).trim());
  const duration = Math.max(5, Math.ceil(seconds));
  const sheet = asset.refs.find((ref) => ref.role === "sheet");
  const face = asset.refs.find((ref) => ref.role === "face");
  sections.push(`### ${asset.name} · Diseño vocal`, voice.design, voice.sample, `Muestra ${fileLabel(source)}. Duración del vídeo guía ${duration} s.`);
  add(`${asset.name} · Hoja de voz`, compileVoiceSheet(asset, duration), [
    ...(sheet ? [`@image1 ${fileLabel(sheet.mediaId)}`] : []),
    ...(face ? [`@image2 ${fileLabel(face.mediaId)}`] : []),
    `@video1 ${voice.videoMediaId ? fileLabel(voice.videoMediaId) : "Vídeo guía de la muestra (pendiente)"}`,
  ]);
}

sections.push("## Clips");
for (const [i, shot] of project.shots.entries()) {
  const ctx = buildContext(project, assets, shot);
  const video = compileShotVideo(ctx);
  const blocked = blockingIssues(video.issues);
  if (blocked.length) throw new Error(`${shot.title}: ${blocked.map((issue) => issue.message).join(", ")}`);
  sections.push(`## ${i + 1}. ${shot.title} · ${shot.duration} s`);
  add("Vídeo por referencias", video.prompt, [
    ...video.refs.map((ref, index) => `@image${index + 1} ${fileLabel(ref.mediaId)}`),
    ...video.refAudios.map((id, index) => `@audio${index + 1} ${fileLabel(id)}`),
    ...video.refVideos.map((id, index) => `@video${index + 1} ${fileLabel(id)}`),
  ]);
  if (video.issues.length) sections.push("Avisos de RIUI", ...video.issues.map((issue) => `- ${issue.message}`));
  for (const [label, compiled] of [
    ["Decorado de apoyo", compileShotSetImage(ctx)],
    ["Fotograma de apoyo", compileShotImage(ctx)],
  ] as const) {
    add(label, compiled.prompt, compiled.refs.map((ref, index) => `Imagen ${index + 1} ${fileLabel(ref.mediaId)}`));
  }
}

mkdirSync(path.dirname(output), { recursive: true });
writeFileSync(output, sections.join("\n\n").replace(/[ \t]+$/gm, "") + "\n");
console.log(output);
