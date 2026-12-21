import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { api } from "../src/components/api.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("API reports a useful Spanish message when the server cannot be reached", async () => {
  globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(api("/api/example"), /No se pudo conectar con RIUI/);
});

test("API preserves structured server validation messages", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "El nombre es obligatorio." }), { status: 400, headers: { "content-type": "application/json" } });
  await assert.rejects(api("/api/example"), /El nombre es obligatorio/);
});
