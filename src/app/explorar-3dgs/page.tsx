import Link from "next/link";

export const metadata = { title: "El Andén · 3D Gaussian Splatting · RIUI" };

export default function ExploreSplatPage() {
  return (
    <main style={{ position: "fixed", inset: 0, background: "#07090c" }}>
      <iframe
        src="/recon360/splat.html"
        title="El Andén reconstruido con 3D Gaussian Splatting"
        style={{ width: "100%", height: "100%", border: 0, display: "block" }}
        allow="fullscreen"
      />
      <Link
        href="/explorar"
        style={{
          position: "fixed", top: 56, right: 14, zIndex: 20, padding: "6px 11px", borderRadius: 999,
          background: "rgba(15,19,26,.82)", border: "1px solid rgba(255,255,255,.16)", color: "#e8eaed",
          fontSize: 12, textDecoration: "none",
        }}
      >
        Ver maqueta completada →
      </Link>
    </main>
  );
}
