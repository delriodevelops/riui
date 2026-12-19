import { handle, type Ctx } from "@/lib/http/handle";
import { ResourcePatch } from "@/lib/http/schemas";
import { assertSlugFree, NotFound, updateProject } from "@/lib/store/store";

type P = { id: string; resourceId: string };

export async function PATCH(req: Request, { params }: Ctx<P>) {
  return handle(async () => {
    const { id, resourceId } = await params;
    const patch = ResourcePatch.parse(await req.json());
    if (patch.slug !== undefined) await assertSlugFree(patch.slug, { projectId: id, itemId: resourceId });
    return updateProject(id, (p) => {
      const r = p.resources.find((x) => x.id === resourceId);
      if (!r) throw new NotFound("Recurso no encontrado");
      Object.assign(r, patch);
    });
  });
}

export async function DELETE(_: Request, { params }: Ctx<P>) {
  return handle(async () => {
    const { id, resourceId } = await params;
    return updateProject(id, (p) => void (p.resources = p.resources.filter((r) => r.id !== resourceId)));
  });
}
