import { videoOf } from "@/lib/domain/timeline";
import { z } from "zod";
import { handle } from "@/lib/http/handle";
import { ensureDefaultProjects } from "@/lib/store/bootstrap";
import { createProject, listProjects } from "@/lib/store/store";

export async function GET() {
  return handle(async () => {
    await ensureDefaultProjects();
    return (await listProjects()).map((p) => ({
      id: p.id,
      name: p.name,
      shots: p.shots.length,
      cover: p.shots.find((s) => s.keyframe?.mediaId)?.keyframe?.mediaId ?? null,
      previewVideo: p.shots.map(videoOf).find(Boolean),
      updatedAt: p.updatedAt,
    }));
  });
}

export async function POST(req: Request) {
  return handle(async () => createProject(z.object({ name: z.string(), script: z.string().optional() }).parse(await req.json())));
}
