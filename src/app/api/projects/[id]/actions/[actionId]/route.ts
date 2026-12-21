import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { applyAction, discardAction, undoAction } from "@/lib/assistant/actions";

const Body = z.object({ op: z.enum(["confirm", "discard", "undo"]) });

/** Confirm, discard or undo a prepared change and return its canonical state. */
export async function POST(req: Request, { params }: Ctx<{ id: string; actionId: string }>) {
  return handle(async () => {
    const { id, actionId } = await params;
    const { op } = Body.parse(await req.json());
    if (op === "confirm") return applyAction(id, actionId);
    if (op === "discard") return discardAction(id, actionId);
    return undoAction(id, actionId);
  });
}
