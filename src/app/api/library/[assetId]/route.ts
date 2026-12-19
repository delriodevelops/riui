import { handle, type Ctx } from "@/lib/http/handle";
import { AssetPatch } from "@/lib/http/schemas";
import { assertSlugFree, listProjects, NotFound, now, updateLibrary, updateProject } from "@/lib/store/store";

type P = { assetId: string };

export async function PATCH(req: Request, { params }: Ctx<P>) {
  return handle(async () => {
    const { assetId } = await params;
    const patch = AssetPatch.parse(await req.json());
    if (patch.slug !== undefined) await assertSlugFree(patch.slug, { assetId });
    const lib = await updateLibrary((l) => {
      const a = l.assets.find((x) => x.id === assetId);
      if (!a) throw new NotFound("Asset no encontrado");
      const { voice, ...rest } = patch;
      Object.assign(a, rest, { updatedAt: now() });
      if (voice !== undefined) a.voice = voice ?? undefined;
    });
    return lib.assets.find((a) => a.id === assetId);
  });
}

/** Removes the asset from the library and from every project and shot that used it. */
export async function DELETE(_: Request, { params }: Ctx<P>) {
  return handle(async () => {
    const { assetId } = await params;
    await updateLibrary((l) => void (l.assets = l.assets.filter((a) => a.id !== assetId)));
    for (const p of await listProjects())
      if (p.assetIds.includes(assetId))
        await updateProject(p.id, (proj) => {
          proj.assetIds = proj.assetIds.filter((x) => x !== assetId);
          for (const s of proj.shots) {
            s.assetIds = s.assetIds.filter((x) => x !== assetId);
            delete s.propStates[assetId];
            s.dialogue = s.dialogue.filter((d) => d.assetId !== assetId);
          }
        });
  });
}
