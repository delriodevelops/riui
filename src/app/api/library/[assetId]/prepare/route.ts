import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { characterPreparation, confirmCharacterStep, quoteCharacterStep } from "@/lib/generation/character";

type Params = { assetId: string };
const Options = z.object({ projectId: z.string().optional(), preferred: z.string().optional(), model: z.string().optional(), aspect: z.string().optional() });

export async function GET(req: Request, { params }: Ctx<Params>) {
  return handle(async () => characterPreparation({ ...(Options.parse(Object.fromEntries(new URL(req.url).searchParams))), assetId: (await params).assetId }));
}

export async function POST(req: Request, { params }: Ctx<Params>) {
  return handle(async () => {
    const { assetId } = await params;
    const body = z.union([z.object({ quoteId: z.string() }), Options]).parse(await req.json());
    return "quoteId" in body ? confirmCharacterStep(assetId, body.quoteId) : quoteCharacterStep({ ...body, assetId });
  });
}
