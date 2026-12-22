import Link from "next/link";

export const metadata = { title: "El Andén · recorrido 360° · RIUI" };

export default function ExploreAhaPage() {
  return (
    <main style={{ position: "fixed", inset: 0, background: "#0a1016" }}>
      <iframe
        src="/recon360/aha-tour.html"
        title="El Andén reconstruido con AHA-3D: recorrido inmersivo 360° con renders Cycles"
        style={{ width: "100%", height: "100%", border: 0, display: "block" }}
        allow="fullscreen"
      />
      <Link
        href="/"
        style={{
          position: "fixed", top: 18, right: 138, zIndex: 20, padding: "8px 13px", borderRadius: 999,
          background: "rgba(14,19,25,.72)", border: "1px solid rgba(255,255,255,.16)", color: "#f3f1ec",
          fontSize: 12.5, textDecoration: "none", backdropFilter: "blur(12px)",
        }}
      >
        ← Volver a RIUI
      </Link>
    </main>
  );
}
