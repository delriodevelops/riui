import Link from "next/link";

export const metadata = { title: "El Andén · AHA-3D caminable · RIUI" };

export default function ExploreAhaPage() {
  return (
    <main style={{ position: "fixed", inset: 0, background: "#101921" }}>
      <iframe
        src="/recon360/aha-walk.html"
        title="El Andén reconstruido con AHA-3D, escena caminable"
        style={{ width: "100%", height: "100%", border: 0, display: "block" }}
        allow="fullscreen; pointer-lock"
      />
      <Link
        href="/"
        style={{
          position: "fixed", top: 18, right: 132, zIndex: 20, padding: "8px 13px", borderRadius: 999,
          background: "rgba(18,24,31,.72)", border: "1px solid rgba(255,255,255,.16)", color: "#f2f0ec",
          fontSize: 12.5, textDecoration: "none", backdropFilter: "blur(12px)",
        }}
      >
        ← Volver a RIUI
      </Link>
    </main>
  );
}
