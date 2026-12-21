import Link from "next/link";

export const metadata = { title: "Estación reconstruida en 3D · RIUI" };

export default function ExplorePage() {
  return (
    <main style={{ position: "fixed", inset: 0, background: "#06080b" }}>
      <iframe
        src="/recon360/index.html"
        title="Estación reconstruida en 3D con Pi3X"
        style={{ width: "100%", height: "100%", border: 0, display: "block" }}
        allow="fullscreen"
      />
      <Link
        href="/"
        style={{
          position: "fixed", top: 58, right: 14, zIndex: 20, padding: "6px 11px", borderRadius: 999,
          background: "rgba(15,19,26,.82)", border: "1px solid rgba(255,255,255,.16)", color: "#e8eaed",
          fontSize: 12, textDecoration: "none",
        }}
      >
        ← Volver a RIUI
      </Link>
    </main>
  );
}
