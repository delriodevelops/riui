import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { ShotPatch } from "@/lib/http/schemas";
import { BadRequest, newShot, updateProject } from "@/lib/store/store";

/** Add a shot (after `afterId`, or at the end); `duplicateOf` copies another shot's text. */
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const body = z.object({ afterId: z.string().optional(), duplicateOf: z.string().optional(), shot: ShotPatch.optional() }).parse(await req.json());
    let created = newShot();
    const project = await updateProject(id, (p) => {
      const src = body.duplicateOf ? p.shots.find((s) => s.id === body.duplicateOf) : undefined;
      const { editOf, review: _review, ...rest } = body.shot ?? {};
      created = newShot({
        ...(src ? { ...src, keyframe: undefined, keyframeCandidate: undefined, approvedKeyframes: undefined, reviews: undefined, video: undefined, videoCandidate: undefined, setCandidate: undefined, keyframeVersions: [], videoVersions: [], approved: false, title: `${src.title} (copia)` } : {}),
        ...rest,
        slug: "", // a copy gets its own @slug on save
        ...(editOf ? { editOf } : {}),
        id: created.id,
      });
      const i = body.afterId ? p.shots.findIndex((s) => s.id === body.afterId) : -1;
      if (i >= 0) p.shots.splice(i + 1, 0, created);
      else p.shots.push(created);
    });
    return { project, shotId: created.id };
  });
}

/** Reorder: the full list of shot ids in the new order. */
export async function PUT(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const { order } = z.object({ order: z.array(z.string()) }).parse(await req.json());
    return updateProject(id, (p) => {
      const ids = new Set(order);
      if (order.length !== p.shots.length || ids.size !== order.length || !p.shots.every((s) => ids.has(s.id))) throw new BadRequest("El orden no coincide con los planos");
      p.shots = order.map((sid) => p.shots.find((s) => s.id === sid)!);
    });
  });
}
