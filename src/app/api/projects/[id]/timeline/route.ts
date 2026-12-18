import { z } from "zod";
import { cutVideoFrames, updateCut } from "@/lib/generation/cut-edit";
import { handle, type Ctx } from "@/lib/http/handle";

export async function GET(_: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => cutVideoFrames((await params).id));
}

const change = z.union([
  z.strictObject({ order: z.array(z.string()) }),
  z.strictObject({
    shotId: z.string(),
    mediaId: z.string(),
    range: z.object({ in: z.number().int().nonnegative(), out: z.number().int().positive() }).nullable(),
  }),
]);

export async function PATCH(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => updateCut((await params).id, change.parse(await req.json())));
}
