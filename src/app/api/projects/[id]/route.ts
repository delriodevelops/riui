import { handle, type Ctx } from "@/lib/http/handle";
import { ProjectPatch } from "@/lib/http/schemas";
import { deleteProject, getLibrary, getProject, NotFound, updateProject } from "@/lib/store/store";

/** The project plus the library assets it uses, so the client has everything to compile prompts. */
export async function GET(_: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const [project, lib] = await Promise.all([getProject(id), getLibrary()]);
    if (!project) throw new NotFound("Proyecto no encontrado");
    return { project, assets: lib.assets };
  });
}

export async function PATCH(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const patch = ProjectPatch.parse(await req.json());
    return updateProject(id, (p) => {
      if (patch.name !== undefined) p.name = patch.name;
      if (patch.script !== undefined) p.script = patch.script;
      if (patch.assetIds) p.assetIds = patch.assetIds;
      if (patch.bible) Object.assign(p.bible, patch.bible);
      if (patch.settings) Object.assign(p.settings, patch.settings);
    });
  });
}

export async function DELETE(_: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => deleteProject((await params).id));
}
