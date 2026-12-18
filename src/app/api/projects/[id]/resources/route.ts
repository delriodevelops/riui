import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { addResource } from "@/lib/intake/resources";

/** Add an uploaded file to the project's loose material. */
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const body = z.object({ mediaId: z.string(), name: z.string().optional(), note: z.string().optional(), file: z.string().optional() }).parse(await req.json());
    return addResource(id, body);
  });
}
