import { streamMedia } from "@/lib/http/stream-media";
import { getMedia, mediaPath } from "@/lib/store/store";
import type { Ctx } from "@/lib/http/handle";

/** Stream a media file, with Range support so videos can seek. */
export async function GET(req: Request, { params }: Ctx<{ id: string }>) {
  const media = await getMedia((await params).id);
  if (!media) return new Response("Not found", { status: 404 });
  const file = mediaPath(media);
  return streamMedia(req, file, media);
}
