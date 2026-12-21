import { openAsBlob } from "node:fs";
import type { Media } from "@/lib/domain/types";

export async function streamMedia(req: Request, file: string, media: Pick<Media, "mime" | "type">) {
  // File-backed slices allow the browser to abort a seek without leaving a Node stream pumping.
  const source = await openAsBlob(file, {type:media.mime});
  const size = source.size;
  const headers: Record<string, string> = {
    "content-type": media.mime,
    "accept-ranges": "bytes",
    "cache-control": "private, max-age=31536000, immutable",
  };
  if (media.type === "document") {
    headers["content-disposition"] = "attachment";
    headers["x-content-type-options"] = "nosniff";
  }
  const range = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] || range[2])) {
    const start = range[1] ? parseInt(range[1], 10) : Math.max(0,size-Number(range[2]));
    const end = range[1] && range[2] ? Math.min(parseInt(range[2], 10), size - 1) : size - 1;
    if (start >= size || start > end)
      return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    return new Response(source.slice(start,end+1), {
      status: 206,
      headers: {
        ...headers,
        "content-range": `bytes ${start}-${end}/${size}`,
        "content-length": String(end - start + 1),
      },
    });
  }
  return new Response(source, { headers: { ...headers, "content-length": String(size) } });
}
