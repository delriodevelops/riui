import { readFile } from "node:fs/promises";
import path from "node:path";

// Read the archived production prompts, including their original reference order.
export async function GET() {
  const file = await readFile(path.join(process.cwd(),"demo","hanami","clips","prompts.md"),"utf8");
  const entries = file.split(/^## Clip /m).slice(1).flatMap(section => {
    const slug = section.match(/\(@([\w-]+)\)/)?.[1];
    return slug ? [[slug,section.slice(section.indexOf("**Inicio")).split("\n---")[0].replace(/^`{3}(?:text)?\s*$/gm,"").replace(/\*\*/g,"").trim()]] : [];
  });
  return Response.json(Object.fromEntries(entries));
}
