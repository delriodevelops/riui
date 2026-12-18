import { handle, type Ctx } from "@/lib/http/handle";
import { pollGeneration } from "@/lib/generation/service";

export async function GET(_: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => pollGeneration((await params).id));
}
