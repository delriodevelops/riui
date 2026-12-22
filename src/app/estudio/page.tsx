export const metadata = { title: "Estudio 3D · RIUI" };

/**
 * Full-screen live 3D studio. The heavy 3D work runs in a static module page
 * (`/recon360/studio.html`) so the AHA station and Three.js share one module
 * graph; this route only forwards the project and shot context.
 */
export default async function StudioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : Array.isArray(value) ? value[0] : "");
  const query = new URLSearchParams();
  if (one(params.project)) query.set("project", one(params.project));
  if (one(params.shot)) query.set("shot", one(params.shot));
  const src = `/recon360/studio.html${query.size ? `?${query.toString()}` : ""}`;
  return (
    <main style={{ position: "fixed", inset: 0, background: "#090c10" }}>
      <iframe
        src={src}
        title="Estudio 3D: dirige la escena por texto o voz"
        style={{ width: "100%", height: "100%", border: 0, display: "block" }}
        allow="microphone"
      />
    </main>
  );
}
