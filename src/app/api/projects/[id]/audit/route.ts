import { handle, type Ctx } from "@/lib/http/handle";
import { auditProject } from "@/lib/intake/complete-project";

export async function POST(_: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    return auditProject(id);
  });
}
