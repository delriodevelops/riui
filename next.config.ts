import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the idle badge clear of playback and timeline controls.
  devIndicators: false,
  // Generated media lives on disk under data/ and is streamed by /api/media.
  // pdf-parse loads pdfjs-dist and a native canvas worker; leaving it external
  // prevents the server bundler from breaking its runtime module resolution.
  serverExternalPackages: ["pdf-parse", "pdfjs-dist", "@napi-rs/canvas"],
};

export default nextConfig;
