import { promises as fs, createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { getMedia, mediaPath } from "@/lib/store/store";
import type { Ctx } from "@/lib/http/handle";

/** Stream a media file, with Range support so videos can seek. */
export async function GET(req: Request, { params }: Ctx<{ id: string }>) {
  const media = await getMedia((await params).id);
  if (!media) return new Response("Not found", { status: 404 });
  const file = mediaPath(media);
  const { size } = await fs.stat(file);
  const headers: Record<string, string> = { "content-type": media.mime, "accept-ranges": "bytes", "cache-control": "private, max-age=31536000, immutable" };
  if (media.type === "document") {
    headers["content-disposition"] = "attachment";
    headers["x-content-type-options"] = "nosniff";
  }
  const range = req.headers.get("range")?.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const start = range[1] ? parseInt(range[1], 10) : 0;
    const end = range[2] ? Math.min(parseInt(range[2], 10), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
    return new Response(stream, { status: 206, headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) } });
  }
  const stream = Readable.toWeb(createReadStream(file)) as ReadableStream;
  return new Response(stream, { headers: { ...headers, "content-length": String(size) } });
}
