import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { renderSpatialMotionReference } from "@/lib/generation/spatial";

const Body = z.object({
  shotId: z.string().min(1),
  kind: z.enum(["depth", "rgb", "both"]).optional(),
  fps: z.number().int().min(4).max(30).optional(),
  width: z.number().int().min(320).max(1920).optional(),
  /** NDJSON progress events instead of waiting for the whole render. */
  stream: z.boolean().optional(),
});

/**
 * Free, local MP4 motion reference. With `stream` the response reports each
 * encoded frame and stops when the client aborts (the renderer checks a cancel
 * file, so Chrome and FFmpeg are closed instead of left running).
 */
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const body = Body.parse(await req.json());
    if (!body.stream) return renderSpatialMotionReference(id, body.shotId, body);
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: unknown) => {
          try {
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          } catch {
            /* The client closed the stream. */
          }
        };
        try {
          const result = await renderSpatialMotionReference(id, body.shotId, body, {
            onProgress: (frame, frames) => send({ type: "progress", frame, frames }),
            signal: req.signal,
          });
          send({ type: "done", result });
        } catch (error) {
          send({ type: "error", error: (error as Error).message });
        } finally {
          try {
            controller.close();
          } catch {
            /* Already closed by the client. */
          }
        }
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
  });
}
