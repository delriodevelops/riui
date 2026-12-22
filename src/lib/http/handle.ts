import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { BadRequest, NotFound } from "@/lib/store/store";

/** Wraps a route body: JSON out, errors mapped to status codes with a readable message. */
export async function handle<T>(fn: () => Promise<T>): Promise<Response> {
  try {
    const result = await fn();
    // Routes may return a plain Response (streams, files) or JSON data.
    return result instanceof Response ? result : NextResponse.json(result ?? { ok: true });
  } catch (e) {
    const status = e instanceof NotFound ? 404 : e instanceof BadRequest || e instanceof ZodError ? 400 : 500;
    const message = e instanceof ZodError ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : (e as Error).message;
    if (status === 500) console.error(e);
    return NextResponse.json({ error: message }, { status });
  }
}

export type Ctx<P> = { params: Promise<P> };
