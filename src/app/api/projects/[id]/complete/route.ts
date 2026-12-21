import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { applyCompleteProject, previewCompleteProject } from "@/lib/intake/complete-project";
import { BadRequest } from "@/lib/store/store";

const Body = z.object({
  apply: z.boolean().optional(),
  provider: z.string().optional(),
  useLLM: z.boolean().optional(),
  replaceGenerated: z.boolean().optional(),
  previewId: z.string().uuid().optional(),
});

export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const body = Body.parse(await req.json().catch(() => ({})));
    if (body.apply && !body.previewId) throw new BadRequest("Revisa la propuesta antes de guardarla.");
    return body.apply
      ? applyCompleteProject(id, { previewId: body.previewId, replaceGenerated: body.replaceGenerated })
      : previewCompleteProject(id, { provider: body.provider, useLLM: body.useLLM });
  });
}
