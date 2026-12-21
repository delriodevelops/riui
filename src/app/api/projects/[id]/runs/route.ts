import { handle, type Ctx } from "@/lib/http/handle";
import { getProject, NotFound } from "@/lib/store/store";
import { listRuns } from "@/lib/assistant/runs";

/** Durable, project-scoped history of assistant turns and MCP calls (newest first). */
export async function GET(_: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const project = await getProject(id);
    if (!project) throw new NotFound("Proyecto no encontrado");
    return { runs: await listRuns(id) };
  });
}
