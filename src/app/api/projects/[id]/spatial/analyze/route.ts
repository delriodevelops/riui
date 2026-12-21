import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { analyzeLocationDepth } from "@/lib/generation/spatial";

const Body = z.object({ assetId: z.string().min(1), mediaId: z.string().optional() });

/** Optional, free, local relative-depth estimate of a location plate. Cached and clearly marked estimated. */
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => analyzeLocationDepth((await params).id, Body.parse(await req.json())));
}
