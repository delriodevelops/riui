import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { confirmVariant, createVisualVariant, quoteVariant, reviewVariant, variantJob } from "@/lib/generation/variants";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), assetId: z.string(), name: z.string().trim().min(1).max(80), change: z.string().trim().min(1).max(1000), role: z.enum(["outfit", "sheet", "object"]), parentId: z.string().optional() }),
  z.object({ action: z.literal("review"), variantId: z.string(), mediaId: z.string().optional(), approved: z.boolean().optional() }),
  z.object({ action: z.literal("quote"), variantId: z.string(), model: z.string().optional() }),
  z.object({ action: z.literal("confirm"), variantId: z.string(), quoteId: z.string() }),
]);

export async function GET(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => variantJob((await params).id, new URL(req.url).searchParams.get("variantId") || ""));
}

export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const body = Body.parse(await req.json());
    const { action, ...input } = body;
    switch (body.action) {
      case "create": return createVisualVariant(id, { assetId: body.assetId, name: body.name, change: body.change, role: body.role, parentId: body.parentId });
      case "review": return reviewVariant(id, body.variantId, body);
      case "quote": return quoteVariant({ projectId: id, variantId: body.variantId, model: body.model });
      case "confirm": return confirmVariant(id, body.variantId, body.quoteId);
    }
  });
}
