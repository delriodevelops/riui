import { handle, type Ctx } from "@/lib/http/handle";
import { exportCut } from "@/lib/generation/export";

/** Render the current edit into one MP4. */
export async function POST(_: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => exportCut((await params).id));
}
