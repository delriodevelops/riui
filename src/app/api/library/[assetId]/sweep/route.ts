import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { startSweepGeneration } from "@/lib/generation/service";
import { compileSweep } from "@/lib/prompting/sweep";
import { estimateVideoCost, videoModel } from "@/lib/providers/catalog";
import { BadRequest, getLibrary, getProject, NotFound } from "@/lib/store/store";

const Body = z.object({ projectId: z.string().optional(), model: z.string().optional(), prompt: z.string().optional(), preview: z.boolean().optional() });

/** Compile (preview: true, spends nothing) or launch the 360° sweep of a location. Spends only from an explicit click showing the cost. */
export async function POST(req: Request, { params }: Ctx<{ assetId: string }>) {
  return handle(async () => {
    const { assetId } = await params;
    const body = Body.parse(await req.json());
    if (!body.preview) return startSweepGeneration({ assetId, ...body });
    const asset = (await getLibrary()).assets.find((a) => a.id === assetId);
    if (!asset) throw new NotFound("Asset no encontrado");
    const project = body.projectId ? await getProject(body.projectId) : null;
    const vm = videoModel(body.model ?? project?.settings.videoModel ?? "");
    if (!vm) throw new BadRequest("Modelo de vídeo desconocido");
    const compiled = compileSweep(asset, vm, project?.bible);
    return { ...compiled, cost: estimateVideoCost(vm, compiled.duration) };
  });
}
