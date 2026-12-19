import { handle } from "@/lib/http/handle";
import { BadRequest, saveUpload } from "@/lib/store/store";

/** Upload a file (multipart field "file"). */
export async function POST(req: Request) {
  return handle(async () => {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new BadRequest("Falta el archivo");
    if (file.size > 200 * 1024 * 1024) throw new BadRequest("El archivo supera 200 MB");
    return saveUpload(Buffer.from(await file.arrayBuffer()), file.name, file.type);
  });
}
