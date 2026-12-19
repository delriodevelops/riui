import fs from "node:fs";
import path from "node:path";
import { buildContext, compileShotVideo } from "@/lib/prompting";

const P = "prj_4790b67dbcdd";
const project = JSON.parse(fs.readFileSync(`data/projects/${P}.json`, "utf8"));
const lib = JSON.parse(fs.readFileSync("data/library.json", "utf8"));
const files: Record<string, string> = Object.fromEntries(fs.readdirSync("data/media").map((f) => [f.replace(/\.[^.]+$/, ""), f]));
const out = "demo/hanami/clips";
fs.rmSync(`${out}/referencias`, { recursive: true, force: true });
fs.mkdirSync(`${out}/referencias`, { recursive: true });
const assets = Object.fromEntries(lib.assets.map((a: any) => [a.id, a]));
const copied = new Map<string, string>();
const name = (r: { mediaId: string; role: string; assetId?: string; label?: string }) => {
  if (copied.has(r.mediaId)) return copied.get(r.mediaId)!;
  const a = r.assetId ? assets[r.assetId] : null;
  const src = files[r.mediaId];
  if (!src) return `(falta ${r.mediaId})`;
  const light = a?.refs?.find((x: any) => x.mediaId === r.mediaId)?.light;
  const fname = `${a ? a.slug : r.label ?? "extra"}_${r.role}${light ? "_" + String(light).replace(/\s+/g, "-") : ""}${path.extname(src)}`;
  fs.copyFileSync(`data/media/${src}`, `${out}/referencias/${fname}`);
  copied.set(r.mediaId, fname);
  return fname;
};
let md = `# HANAMI: prompts de los clips (Seedance 2.6, 720p, clips multiplano sin fotograma)\n\nCada clip se genera solo con referencias y texto. Las referencias se adjuntan en el orden indicado (la primera es @image1, la segunda @image2…). Los archivos están en \`referencias/\`. Los prompts los compila RIUI desde los datos del proyecto: para cambiarlos, se cambian los datos del plano o de la biblia.\n\n`;
let total = 0;
project.shots.forEach((s: any, i: number) => {
  const c = compileShotVideo(buildContext(project, lib.assets, s));
  total += s.duration;
  md += `---\n\n## Clip ${String(i + 1).padStart(2, "0")}: ${s.title} (@${s.slug}), ${s.duration} s\n\n`;
  md += `**Inicio:** ${c.startFrame ? name({ mediaId: c.startFrame, role: "keyframe", label: s.slug }) : "sin fotograma"}\n\n**Referencias:**\n`;
  c.refs.forEach((r, j) => (md += `- @image${j + 1}: \`${name(r)}\`\n`));
  c.refAudios.forEach((id, j) => (md += `- @audio${j + 1}: \`${name({ mediaId: id, role: `audio${j + 1}`, label: s.slug })}\`\n`));
  c.refVideos.forEach((id, j) => {
    const owner = lib.assets.find((a: any) => a.voice?.sheetVideoMediaId === id || a.voice?.videoMediaId === id);
    const role = owner?.voice?.sheetVideoMediaId === id ? "voicesheet" : "voice";
    md += `- @video${j + 1}: \`${name({ mediaId: id, role, assetId: owner?.id, label: s.slug })}\`\n`;
  });
  const warn = c.issues.filter((x) => x.severity !== "info" && x.rule !== "video-needs-keyframe").map((x) => `- ${x.message}`).join("\n");
  if (warn) md += `\n**Avisos del linter:**\n${warn}\n`;
  md += `\n**Prompt** (${c.chars} caracteres):\n\n\`\`\`text\n${c.prompt}\n\`\`\`\n\n`;
});
md += `---\n\nTotal: ${total} s. Todos llevan el aviso de la ley 6: sin fotograma, el lugar, la escala y las posiciones pueden cambiar de un plano a otro.\n`;
fs.writeFileSync(`${out}/prompts.md`, md);
console.log(total, [...copied.values()].join(" "));
