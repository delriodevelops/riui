import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { buildShotPackage } from "@/lib/generation/package";

const Body = z.object({ shotId: z.string().min(1), direction: z.unknown().optional() });

/** Free, local: ZIP with the prompt, the direction, the references and the motion reference. */
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const body = Body.parse(await req.json());
    const { bytes, filename } = await buildShotPackage(id, body.shotId, body.direction);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "no-store",
      },
    });
  });
}
