import { handle, type Ctx } from "@/lib/http/handle";
import { spatialProviderSummaries } from "@/lib/generation/spatial";

/** Spatial provider capabilities, license and availability. Never triggers inference or spending. */
export async function GET(_req: Request, _ctx: Ctx<{ id: string }>) {
  return handle(async () => ({ providers: await spatialProviderSummaries() }));
}
