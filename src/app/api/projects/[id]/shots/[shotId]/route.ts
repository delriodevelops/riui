import { handle, type Ctx } from "@/lib/http/handle";
import { ShotPatch } from "@/lib/http/schemas";
import { assertSlugFree, BadRequest, NotFound, updateProject } from "@/lib/store/store";
import { setKeyframeApproval, syncCutsDuration } from "@/lib/domain/types";

type P = { id: string; shotId: string };

export async function PATCH(req: Request, { params }: Ctx<P>) {
  return handle(async () => {
    const { id, shotId } = await params;
    const patch = ShotPatch.parse(await req.json());
    if (patch.slug !== undefined) await assertSlugFree(patch.slug, { projectId: id, itemId: shotId });
    return updateProject(id, (p) => {
      const s = p.shots.find((x) => x.id === shotId);
      if (!s) throw new NotFound("Plano no encontrado");
      const { editOf, review, approved, setApproved, ...rest } = patch;
      if (review) {
        if (s.keyframe?.id !== review.generationId || s.keyframe.status !== "done") throw new BadRequest("El fotograma cambió. Vuelve a abrir la revisión.");
        s.reviews = { ...s.reviews, [review.generationId]: review };
      }
      if (approved !== undefined) setKeyframeApproval(s, approved);
      if (setApproved !== undefined && s.set?.status === "done") {
        s.setApproved = setApproved;
        const id = s.set.id;
        const approved = (s.approvedSets ?? []).filter((entry) => entry !== id);
        s.approvedSets = setApproved ? [...approved, id] : approved;
      }
      Object.assign(s, rest);
      syncCutsDuration(s);
      if (editOf !== undefined) s.editOf = editOf ?? undefined;
    });
  });
}

export async function DELETE(_: Request, { params }: Ctx<P>) {
  return handle(async () => {
    const { id, shotId } = await params;
    return updateProject(id, (p) => {
      p.shots = p.shots.filter((s) => s.id !== shotId);
      for (const s of p.shots) if (s.editOf === shotId) s.editOf = undefined;
    });
  });
}
