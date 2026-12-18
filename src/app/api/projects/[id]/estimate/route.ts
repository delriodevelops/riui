import { handle, type Ctx } from "@/lib/http/handle";
import { projectEstimate } from "@/lib/generation/project-estimate";

/** What is left to generate, what it costs and what fits in each account. Reads balances; spends nothing. */
export async function GET(_req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => projectEstimate((await params).id));
}
