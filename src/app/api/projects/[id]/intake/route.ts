import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { runIntake } from "@/lib/intake/intake";
import { updateProject } from "@/lib/store/store";

/**
 * Drop-anything intake: uploaded files (already in /api/media), text documents
 * and free notes. The assistant sorts them into the project; nothing is generated.
 */
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const body = z
      .object({
        notes: z.string().max(60_000).default(""),
        files: z.array(z.object({ mediaId: z.string(), name: z.string() })).max(120).default([]),
        docs: z.array(z.object({ name: z.string(), text: z.string().max(400_000) })).max(30).default([]),
        provider: z.string().optional(),
        organize: z.boolean().optional(),
        complete: z.boolean().optional(),
      })
      .parse(await req.json());
    return runIntake(id, body);
  });
}

/** Dismiss the last intake report. */
export async function DELETE(_: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    return updateProject(id, (p) => void (p.lastIntake = undefined));
  });
}
