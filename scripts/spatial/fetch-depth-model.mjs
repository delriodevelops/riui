#!/usr/bin/env node
/**
 * Downloads the pinned Depth Anything V2 Small ONNX checkpoint (Apache-2.0)
 * into data/models/ with checksum verification. Optional: RIUI runs without it
 * and the depth provider simply reports unavailable.
 *
 * Usage: node scripts/spatial/fetch-depth-model.mjs [--force]
 */
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

export const DEPTH_MODEL = {
  id: "depth-anything-v2-small",
  repo: "onnx-community/depth-anything-v2-small",
  revision: "4472b7362082ad9968fee890ca0f1e5aca36b93d",
  file: "onnx/model.onnx",
  sha256: "afb6a5c28f3b6bf1618c6e43f02073ef9dfdc70e937502d51603e57b0a1df10c",
  bytes: 99060839,
  license: "Apache-2.0",
  baseModel: "depth-anything/Depth-Anything-V2-Small",
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const outDir = path.join(root, "data", "models");
const target = path.join(outDir, `${DEPTH_MODEL.id}.onnx`);
const metaPath = path.join(outDir, `${DEPTH_MODEL.id}.json`);
const force = process.argv.includes("--force");

async function sha256(file) {
  const hash = createHash("sha256");
  hash.update(await readFile(file));
  return hash.digest("hex");
}

async function main() {
  await mkdir(outDir, { recursive: true });
  if (!force && (await stat(target).catch(() => null))) {
    const existing = await sha256(target);
    if (existing === DEPTH_MODEL.sha256) {
      console.log(`Already present and verified: ${target}`);
      return;
    }
    console.warn("Existing file checksum differs; downloading again.");
  }
  const url = `https://huggingface.co/${DEPTH_MODEL.repo}/resolve/${DEPTH_MODEL.revision}/${DEPTH_MODEL.file}`;
  console.log(`Downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
  const tmp = `${target}.download`;
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  const size = (await stat(tmp)).size;
  const digest = await sha256(tmp);
  if (size !== DEPTH_MODEL.bytes || digest !== DEPTH_MODEL.sha256) {
    await rm(tmp, { force: true });
    throw new Error(`Checksum mismatch for ${DEPTH_MODEL.id}: got ${size} bytes / ${digest}`);
  }
  await rename(tmp, target);
  await writeFile(metaPath, JSON.stringify({ ...DEPTH_MODEL, downloadedAt: new Date().toISOString() }, null, 2));
  console.log(`Saved ${target} (${(size / 1024 / 1024).toFixed(1)} MB).`);
  console.log(`License: ${DEPTH_MODEL.license}. Base model: ${DEPTH_MODEL.baseModel}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
