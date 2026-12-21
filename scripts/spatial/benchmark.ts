/**
 * Local, free spatial benchmark harness.
 * Default candidates: deterministic proxy + optional Depth Anything V2 Small.
 * Research-only models (MoGe-2, Fast3R, SHARP, TripoSR) are NOT installed or run
 * by this script.
 *
 * Usage: npm run spatial:benchmark -- [image ...] [--out path]
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { estimateDepthLocal, DEPTH_MODEL_META, depthAnythingV2Provider, depthModelInstalled } from "@/lib/providers/spatial-depth";
import { proxySpatialProvider } from "@/lib/providers/spatial";
import { suggestProxyScene, sceneBoundsSummary } from "@/lib/domain/spatial-proxy";
import type { Asset, Project } from "@/lib/domain/types";

const root = process.cwd();
const defaultImages = [
  "seed/el-anden/refs/anden_master-01.webp",
  "seed/el-anden/refs/anden_reverse-01.webp",
  "seed/pryxon/refs/ANDEN.png",
].filter(Boolean);

async function exists(file: string) {
  try { await readFile(file); return true; } catch { return false; }
}

function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

async function main() {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf("--out");
  const outPath = outIndex >= 0 ? args[outIndex + 1] : "docs/research/spatial/benchmark-results.json";
  const explicitImages = args.filter((arg, i) => !arg.startsWith("--") && i !== outIndex + 1);
  const candidates = explicitImages.length ? explicitImages : defaultImages;
  const images: string[] = [];
  for (const candidate of candidates) if (await exists(candidate)) images.push(candidate);
  if (!images.length) throw new Error("No benchmark images found.");

  const frozen = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  const bible = { logline: "", look: "", light: "", geography: "Master view: track and rails frame-left; wall and columns frame-right.", rules: [], forbidden: [] };
  const project = frozen({ bible, spatialScenes: [], updatedAt: "" }) as unknown as Pick<Project, "bible" | "spatialScenes" | "updatedAt">;
  const sampleAsset = (id: string, description: string): Asset => ({
    id, kind: "location", name: id, slug: id, handle: "the place", description, locks: [], refs: [], tags: [], createdAt: "", updatedAt: "",
  });
  const proxyScenes = [
    { label: "room", asset: sampleAsset("room", "A small bedroom with a bed, a table and one door on the wall, 4 m wide and 5 m long.") },
    { label: "station-like", asset: sampleAsset("station", "Old station platform 120 m long and 6 m wide with iron columns every 8 m under a canopy 6 m high, a bench, a station clock and a wall; the sea beyond the railing.") },
  ].map(({ label, asset }) => {
    const started = performance.now();
    const scene = suggestProxyScene(project, asset);
    const buildMs = performance.now() - started;
    return { label, buildMs: Math.round(buildMs * 100) / 100, primitives: scene.geometry?.length ?? 0, bounds: sceneBoundsSummary(scene), estimated: scene.geometry?.every((entry) => entry.provenance === "estimated") ?? false };
  });
  const proxyRenderStart = performance.now();
  const proxyRender = await proxySpatialProvider.renderView({ scene: suggestProxyScene(project, sampleAsset("bench", "A room with a table and a door.")) });
  const proxyRenderMs = performance.now() - proxyRenderStart;

  const results: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    hardware: { platform: process.platform, arch: process.arch, cpus: (await import("node:os")).cpus().length, node: process.version },
    proxy: { scenes: proxyScenes, renderMs: Math.round(proxyRenderMs * 100) / 100, format: proxyRender.format, confidence: proxyRender.confidence },
    depth: { provider: "depth-anything-v2-small", model: DEPTH_MODEL_META, available: depthAnythingV2Provider.available(), installed: depthModelInstalled(), runs: [] as unknown[] },
  };
  if (depthAnythingV2Provider.available()) {
    const runs: unknown[] = [];
    for (const image of images) {
      const bytes = await readFile(path.join(root, image));
      const rssBefore = process.memoryUsage().rss;
      const times: number[] = [];
      let last: Awaited<ReturnType<typeof estimateDepthLocal>> | undefined;
      for (let i = 0; i < 3; i++) {
        const started = performance.now();
        last = await estimateDepthLocal(new Uint8Array(bytes));
        times.push(performance.now() - started);
      }
      const rssPeak = process.memoryUsage().rss;
      runs.push({
        image,
        bytes: bytes.length,
        coldMs: Math.round(times[0]),
        warmMs: times.slice(1).map((t) => Math.round(t)),
        p50WarmMs: Math.round(percentile(times.slice(1), 50)),
        rssDeltaMb: Math.round((rssPeak - rssBefore) / 1024 / 1024),
        input: last ? `${last.inputWidth}x${last.inputHeight}` : undefined,
        output: last ? `${last.width}x${last.height}` : undefined,
        depthKind: last?.depthKind,
        stats: last?.stats,
        pngBytes: last?.data.length,
        provenance: last?.provenance,
      });
    }
    (results.depth as { runs: unknown[] }).runs = runs;
  }
  const fullPath = path.join(root, outPath);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
  console.log(`\nSaved to ${fullPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
