import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DATA_DIR } from "@/lib/store/store";
import { submitOutcomeUncertain } from "@/lib/providers/errors";

/**
 * Durable idempotency ledger for paid submissions. A retried request with the
 * same key returns the existing job instead of submitting a second paid one.
 * If a request failed after the provider may have received it, the key is left
 * `uncertain` and requires explicit reconciliation instead of silently retrying.
 */
export type IdempotencyState = "pending" | "submitted" | "done" | "uncertain";

interface Entry {
  generationId: string;
  state: IdempotencyState;
  createdAt: string;
  updatedAt: string;
  error?: string;
}

const FILE = () => path.join(DATA_DIR, "idempotency.json");
const inflight = new Map<string, Promise<unknown>>();
let ledgerChain: Promise<unknown> = Promise.resolve();

function ledger<T>(fn: () => Promise<T>): Promise<T> {
  const next = ledgerChain.then(fn, fn);
  ledgerChain = next.catch(() => undefined);
  return next;
}

async function readAll(): Promise<Record<string, Entry>> {
  try { return JSON.parse(await fs.readFile(FILE(), "utf8")) as Record<string, Entry>; }
  catch { return {}; }
}

async function writeAll(all: Record<string, Entry>) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${FILE()}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(all, null, 2));
  await fs.rename(tmp, FILE());
}

function mutate(fn: (all: Record<string, Entry>) => void | Promise<void>) {
  return ledger(async () => {
    const all = await readAll();
    await fn(all);
    await writeAll(all);
  });
}

export async function readIdempotency(key: string): Promise<Entry | undefined> {
  return ledger(async () => (await readAll())[key]);
}

export async function submitIdempotent<T extends { id: string; status?: string; reconcileRequired?: boolean }>(
  key: string,
  create: (generationId: string) => Promise<T>,
  findExisting: (generationId: string) => Promise<T | null>,
): Promise<T> {
  const running = inflight.get(key) as Promise<T> | undefined;
  if (running) return running;
  const task = (async () => {
    const existing = await readIdempotency(key);
    if (existing) {
      if (existing.state === "uncertain" || existing.state === "pending") {
        throw new Error(existing.state === "uncertain"
          ? "El envío anterior con esta clave quedó en estado incierto: el proveedor pudo recibirlo. Revísalo antes de reintentar para no pagar dos veces."
          : "Hay un envío en curso o interrumpido con esta clave. Espera o revísalo antes de reintentar.");
      }
      const found = await findExisting(existing.generationId);
      if (found && found.reconcileRequired) throw new Error("El envío anterior requiere reconciliación antes de reintentar.");
      if (found && found.status !== "failed" && found.status !== "cancelled") return found;
      // A confirmed safe rejection (4xx/429) can be retried with the same key.
    }
    const generationId = existing?.generationId ?? `gen_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const createdAt = existing?.createdAt ?? new Date().toISOString();
    await mutate((all) => {
      all[key] = { generationId, state: "pending", createdAt, updatedAt: new Date().toISOString() };
    });
    try {
      const result = await create(generationId);
      await mutate((all) => {
        all[key] = { generationId: result.id, state: "submitted", createdAt, updatedAt: new Date().toISOString() };
      });
      return result;
    } catch (error) {
      const uncertain = submitOutcomeUncertain(error);
      await mutate((all) => {
        if (uncertain) {
          all[key] = { generationId, state: "uncertain", createdAt, updatedAt: new Date().toISOString(), error: (error as Error).message.slice(0, 300) };
        } else {
          delete all[key];
        }
      });
      if (uncertain) {
        throw Object.assign(new Error(`El envío quedó en estado incierto: el proveedor pudo recibirlo (${(error as Error).message}). No se reintentará automáticamente para no pagar dos veces.`), { reconcileRequired: true });
      }
      throw error;
    }
  })();
  inflight.set(key, task);
  task.finally(() => inflight.delete(key)).catch(() => undefined);
  return task;
}

/** Mark a finished job in the ledger so the same key also reuses its result. */
export async function markIdempotentDone(key: string, generationId: string) {
  await mutate((all) => {
    const now = new Date().toISOString();
    const entry = all[key];
    all[key] = { generationId, state: "done", createdAt: entry?.createdAt ?? now, updatedAt: now };
  });
}

/** Explicit operator action for an uncertain key: release it for a new confirmed submit. */
export async function releaseUncertain(key: string) {
  await mutate((all) => {
    if (all[key]?.state === "uncertain") delete all[key];
  });
}
