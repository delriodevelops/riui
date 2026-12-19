import { stillFrame, videoPoster } from "@/lib/generation/cut-media";
import type { Ctx } from "@/lib/http/handle";
import { getMedia } from "@/lib/store/store";

export async function GET(req: Request, { params }: Ctx<{ id: string }>) {
  const frame = Number(new URL(req.url).searchParams.get("frame") ?? 0);
  if (!Number.isSafeInteger(frame) || frame < 0) return new Response(null, { status: 400 });
  const media = await getMedia((await params).id);
  if (!media || (media.type !== "image" && media.type !== "video")) return new Response(null, { status: 404 });
  try {
    const bytes = media.type === "video" ? await videoPoster(media, frame) : await stillFrame(media).toBuffer();
    if (bytes.length) {
      return new Response(new Uint8Array(bytes), {
        headers: { "content-type": media.type === "video" ? "image/jpeg" : "image/png", "cache-control": "private, max-age=31536000, immutable" },
      });
    }
  } catch {
    return new Response(null, { status: 422 });
  }
  return new Response(null, { status: 404 });
}
