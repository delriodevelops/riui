import { handle, type Ctx } from "@/lib/http/handle";
import { saveStudioDirection, StudioDirectionInput } from "@/lib/generation/direction";

/** Save a direction made in the live 3D studio; rendering is a separate free call. */
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => saveStudioDirection((await params).id, StudioDirectionInput.parse(await req.json())));
}
