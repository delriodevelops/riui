import { promises as fs } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "@/lib/store/store";

/** Cross-process file lease so two pollers/processes do not finalize the same job twice. */
export class LeaseBusy extends Error {
  constructor() { super("Job lease busy"); this.name = "LeaseBusy"; }
}

const LOCK_DIR = () => path.join(DATA_DIR, "locks");
const safe = (key: string) => key.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);

export async function withJobLease<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const dir = LOCK_DIR();
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${safe(key)}.lock`);
  let handle: Awaited<ReturnType<typeof fs.open>> | undefined;
  try {
    handle = await fs.open(file, "wx");
    await handle.writeFile(JSON.stringify({ pid: process.pid, expires: Date.now() + ttlMs }));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    try {
      const info = JSON.parse(await fs.readFile(file, "utf8")) as { expires?: number };
      if ((info.expires ?? 0) > Date.now()) throw new LeaseBusy();
      await fs.rm(file, { force: true });
      handle = await fs.open(file, "wx");
      await handle.writeFile(JSON.stringify({ pid: process.pid, expires: Date.now() + ttlMs }));
    } catch (retryError) {
      if (retryError instanceof LeaseBusy) throw retryError;
      // A concurrent stealer may have created the file first.
      if ((retryError as NodeJS.ErrnoException).code === "EEXIST") throw new LeaseBusy();
      throw retryError;
    }
  }
  try {
    return await fn();
  } finally {
    try { await handle?.close(); } catch {}
    await fs.rm(file, { force: true }).catch(() => undefined);
  }
}
