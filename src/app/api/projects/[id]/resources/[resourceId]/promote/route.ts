import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { promoteResource } from "@/lib/intake/resources";

/** Turn a loose resource into a new asset, or into a reference of an existing one. */
export async function POST(req: Request, { params }: Ctx<{ id: string; resourceId: string }>) {
  return handle(async () => {
    const { id, resourceId } = await params;
    const body = z
      .object({
        kind: z.enum(["character", "location", "prop", "style"]).optional(),
        assetId: z.string().optional(),
        role: z.enum(["face", "outfit", "sheet", "plate", "reverse", "object", "style"]).optional(),
      })
      .parse(await req.json());
    return promoteResource(id, resourceId, body);
  });
}
