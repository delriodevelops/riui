import { handle, type Ctx } from "@/lib/http/handle";
import { listActions } from "@/lib/assistant/actions";

/** Durable, project-scoped history of assistant and MCP edits. */
export async function GET(_: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    return { actions: await listActions(id) };
  });
}
