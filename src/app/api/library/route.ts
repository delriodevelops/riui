import { z } from "zod";
import { handle } from "@/lib/http/handle";
import { AssetPatch } from "@/lib/http/schemas";
import { assertSlugFree, getLibrary, newAsset, updateLibrary, updateProject } from "@/lib/store/store";

export async function GET() {
  return handle(async () => (await getLibrary()).assets);
}

/** Create an asset; with projectId it is also added to that project. */
export async function POST(req: Request) {
  return handle(async () => {
    const body = z.object({ projectId: z.string().optional(), asset: AssetPatch.required({ kind: true, name: true }) }).parse(await req.json());
    const { voice, ...rest } = body.asset;
    if (rest.slug) await assertSlugFree(rest.slug, { projectId: body.projectId });
    const asset = newAsset({ ...rest, ...(voice ? { voice } : {}) });
    await updateLibrary((l) => void l.assets.push(asset));
    if (body.projectId) await updateProject(body.projectId, (p) => void p.assetIds.push(asset.id));
    return asset;
  });
}
