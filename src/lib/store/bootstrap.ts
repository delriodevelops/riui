import "server-only";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { listProjects } from "./store";

/**
 * First-run bootstrap: the demo workspaces are provisioned automatically when
 * the app starts against an empty data/ folder, so `npm ci && npm run dev` is
 * enough. Set RIUI_AUTO_SEED=off to start with an empty workspace.
 */
const execFileAsync = promisify(execFile);
let pending: Promise<void> | null = null;

async function runSeed(args: string[]) {
  const script = path.join(process.cwd(), "scripts", "seed.mjs");
  await execFileAsync(process.execPath, [script, ...args], { cwd: process.cwd(), env: process.env, timeout: 180_000, maxBuffer: 16 * 1024 * 1024 });
}

async function runShowcase() {
  const script = path.join(process.cwd(), "scripts", "seed-showcase.ts");
  const register = pathToFileURL(path.join(process.cwd(), "tests", "register.mjs")).href;
  await execFileAsync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--import", register, script], {
    cwd: process.cwd(), env: process.env, timeout: 180_000, maxBuffer: 16 * 1024 * 1024,
  });
}

export function ensureDefaultProjects(): Promise<void> {
  if (process.env.RIUI_AUTO_SEED?.trim().toLowerCase() === "off") return Promise.resolve();
  if (pending) return pending;
  pending = (async () => {
    const names = new Set((await listProjects()).map((project) => project.name));
    if (!names.has("EL ANDÉN")) await runSeed([]);
    if (!names.has("HANAMI")) await runSeed(["--demo"]);
    if (!names.has("SHOWCASE 3D · Las cuatro puertas")) {
      await runShowcase().catch((error) => {
        // The 3D showcase is an extra; never block the two main demo projects if it fails.
        console.error("No se pudo cargar el showcase 3D por defecto:", (error as Error).message);
      });
    }
  })().catch((error) => {
    pending = null;
    throw error;
  });
  return pending;
}
