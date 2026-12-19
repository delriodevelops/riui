import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const SRC = path.resolve(fileURLToPath(new URL("../src/", import.meta.url)));

export async function resolve(specifier, context, next) {
  if (specifier === "server-only") return next(specifier, { ...context, conditions: [...context.conditions, "react-server"] });
  let target = null;
  if (specifier.startsWith("@/")) target = path.join(SRC, specifier.slice(2));
  else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:"))
    target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
  if (target && !path.extname(target)) {
    for (const cand of [`${target}.ts`, path.join(target, "index.ts")]) if (existsSync(cand)) return next(pathToFileURL(cand).href, context);
  }
  if (target && specifier.startsWith("@/")) return next(pathToFileURL(target).href, context);
  return next(specifier, context);
}
