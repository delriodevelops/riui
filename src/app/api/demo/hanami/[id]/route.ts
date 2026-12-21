import path from "node:path";
import manifest from "../../../../../../demo/hanami/project.demo.json" with { type: "json" };
import { streamMedia } from "@/lib/http/stream-media";
import type { Ctx } from "@/lib/http/handle";

// Only the bundled production media can be requested, even without a seeded workspace.
export async function GET(req: Request, { params }: Ctx<{ id: string }>) {
  const { id } = await params;
  if (!Object.hasOwn(manifest.media, id)) return new Response(null, { status: 404 });
  const media = manifest.media[id as keyof typeof manifest.media];
  const type = media.mime.startsWith("video/") ? "video" : media.mime.startsWith("audio/") ? "audio" : "image";
  return streamMedia(req, path.join(process.cwd(), "demo", "hanami", media.file), { type, mime: media.mime });
}
