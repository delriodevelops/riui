import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { startAssetGeneration } from "@/lib/generation/service";
import { imageModel, isImageAspectSupported } from "@/lib/providers/catalog";
import { compileAssetRef } from "@/lib/prompting/assets";
import { BadRequest, getLibrary, getProject, NotFound } from "@/lib/store/store";

type P = { assetId: string };
const Body = z.object({
  role: z.enum(["face", "outfit", "sheet", "plate", "reverse", "object", "style"]),
  model: z.string(),
  aspect: z.string().optional(),
  projectId: z.string().optional(),
  prompt: z.string().optional(),
  preview: z.boolean().optional(),
  light: z.string().optional(),
  /** Relight the variant in this light instead of the base plate. */
  from: z.string().optional(),
});

/** Compile (preview: true) or generate a reference image for an asset with castkit / scenecraft. */
export async function POST(req: Request, { params }: Ctx<P>) {
  return handle(async () => {
    const { assetId } = await params;
    const body = Body.parse(await req.json());
    const lib = await getLibrary();
    const asset = lib.assets.find((a) => a.id === assetId);
    if (!asset) throw new NotFound("Asset no encontrado");
    const model = imageModel(body.model);
    if (!model) throw new BadRequest("Modelo desconocido: " + body.model);
    if (body.aspect && !isImageAspectSupported(model, body.aspect)) {
      throw new BadRequest(`«${model.label}» no admite la proporción ${body.aspect}.`);
    }
    const project = body.projectId ? await getProject(body.projectId) : null;
    const compiled = compileAssetRef(asset, body.role, project?.bible, body.light, body.from, lib.assets.filter((a) => a.id !== asset.id && (!project || project.assetIds.includes(a.id))), body.aspect);
    // The first light state is the base plate itself: a relight into it replaces the base.
    const first = project?.bible.lightStates?.[0]?.name.toLowerCase();
    const light = body.light && body.light.trim().toLowerCase() !== first ? body.light : undefined;
    if (body.preview) return compiled;
    return startAssetGeneration({
      assetId,
      role: body.role,
      model: body.model,
      prompt: body.prompt?.trim() || compiled.prompt,
      refMediaIds: compiled.refs,
      aspect: compiled.aspect,
      view: body.role === "reverse" ? "reverse" : body.role === "plate" ? "master" : undefined,
      light,
    });
  });
}
