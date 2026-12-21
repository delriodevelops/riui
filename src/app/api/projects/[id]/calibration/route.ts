import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { getCalibration, recordCalibration } from "@/lib/generation/visual-audit";

const Body = z.object({
  observations: z.array(z.object({
    generationId: z.string(),
    model: z.string().trim().min(1).max(300),
    fact: z.enum(["identity", "wardrobe", "place", "light", "props", "position", "composition"]),
    predicted: z.enum(["pass", "fail", "unknown", "not-visible"]),
    human: z.enum(["pass", "fail", "unknown", "not-visible"]),
    note: z.string().max(600).optional(),
  })).min(1).max(28),
});

export async function GET(_: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    return getCalibration(id);
  });
}

export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const body = Body.parse(await req.json());
    return recordCalibration(id, body.observations);
  });
}
