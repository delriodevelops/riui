import { z } from "zod";
import { ShotRepairInput } from "@/lib/http/schemas";
import { handle, type Ctx } from "@/lib/http/handle";
import { confirmShotQuote, quoteShot } from "@/lib/generation/service";

const GenerationRequest = z.union([
  z.object({
    preview: z.literal(true), slot: z.enum(["set", "keyframe", "endframe", "video"]), model: z.string().optional(),
    promptOverride: z.string().optional(), repair: ShotRepairInput.optional(),
    idempotencyKey: z.string().min(8).max(200).optional(), reuseExisting: z.boolean().optional(),
  }),
  z.object({ quoteId: z.string() }),
]);

export async function POST(req: Request, { params }: Ctx<{ id: string; shotId: string }>) {
  return handle(async () => {
    const { id: projectId, shotId } = await params;
    const body = GenerationRequest.parse(await req.json());
    const scope = { projectId, shotId };
    return "quoteId" in body ? confirmShotQuote(body.quoteId, scope) : quoteShot({ ...scope, ...body });
  });
}
