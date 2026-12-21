import { handle, type Ctx } from "@/lib/http/handle";
import { analyzeTransitions } from "@/lib/generation/temporal-qc";

export async function POST(_: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    return analyzeTransitions(id);
  });
}
