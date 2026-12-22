export const metadata = { title: "El Andén · paseo libre · RIUI" };

export default function ExploreAhaPage() {
  return (
    <main style={{ position: "fixed", inset: 0, background: "#0a1016" }}>
      <iframe
        src="/recon360/aha-walk.html"
        title="El Andén reconstruido con AHA-3D: paseo libre y recorrido 360°"
        style={{ width: "100%", height: "100%", border: 0, display: "block" }}
        allow="fullscreen"
      />
    </main>
  );
}
