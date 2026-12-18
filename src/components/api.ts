export const MCP_URL = "http://localhost:3210/api/mcp";

/** Client-side fetch helper: JSON in and out, server error messages surfaced as Error. */
export async function api<T = unknown>(url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(url, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: init.body === undefined || init.body instanceof FormData ? undefined : { "content-type": "application/json" },
    body: init.body === undefined ? undefined : init.body instanceof FormData ? init.body : JSON.stringify(init.body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Error ${res.status}`);
  return data as T;
}

export const mediaUrl = (id?: string | null) => (id ? `/api/media/${id}` : undefined);
export const posterUrl = (id?: string, frame = 0) => id ? `/api/media/${id}/poster${frame ? `?frame=${frame}` : ""}` : undefined;

export async function uploadFile(file: File): Promise<{ id: string; mime: string }> {
  const form = new FormData();
  form.append("file", file);
  return api("/api/media", { body: form });
}

export const money = (usd: number | null | undefined) =>
  usd === null || usd === undefined ? "sin precio publicado" : usd === 0 ? "gratis" : `~${usd.toLocaleString("es", { style: "currency", currency: "USD", maximumFractionDigits: usd < 1 ? 3 : 2 })}`;
