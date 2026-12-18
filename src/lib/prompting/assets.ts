import type { Asset, Bible, RefRole } from "@/lib/domain/types";
import { EMPTY_BIBLE } from "@/lib/domain/types";
import { compileFaceLock, compileOutfit, compileSheet } from "./castkit";
import { compileLocationPlate, compilePropPlate } from "./scenecraft";
import { lintPrompt, type Issue } from "./lint";

/**
 * Reference images for assets, in the order the skills build them:
 * character face → outfit (with the face) → sheet (with both);
 * location master plate → reverse (with the master); prop on grey.
 */
export interface AssetCompiled {
  prompt: string;
  /** Media ids attached, in order. */
  refs: string[];
  aspect: string;
  skill: "castkit" | "scenecraft";
  issues: Issue[];
}

const refOf = (a: Asset, role: RefRole) => a.refs.find((r) => r.role === role)?.mediaId;

export function compileAssetRef(asset: Asset, role: RefRole, bible: Bible = EMPTY_BIBLE): AssetCompiled {
  let prompt: string;
  let refs: (string | undefined)[] = [];
  let aspect = "16:9";
  let skill: AssetCompiled["skill"] = "castkit";
  switch (role) {
    case "face":
      prompt = compileFaceLock(asset);
      aspect = "3:4";
      break;
    case "outfit":
      prompt = compileOutfit(asset);
      refs = [refOf(asset, "face")];
      aspect = "3:4";
      break;
    case "sheet":
      prompt = compileSheet(asset);
      refs = [refOf(asset, "face"), refOf(asset, "outfit")];
      break;
    case "plate":
      prompt = compileLocationPlate(asset, bible, "master");
      skill = "scenecraft";
      break;
    case "reverse":
      prompt = compileLocationPlate(asset, bible, "reverse");
      refs = [refOf(asset, "plate")];
      skill = "scenecraft";
      break;
    case "object":
      prompt = compilePropPlate(asset);
      skill = "scenecraft";
      break;
    default:
      throw new Error("Las referencias de estilo se suben, no se generan");
  }
  const attached = refs.filter((r): r is string => !!r);
  const issues = lintPrompt({ prompt, kind: "image", skill, names: [asset.name], refCount: attached.length });
  if (attached.length < refs.length)
    issues.unshift({
      rule: "asset-ref-order",
      severity: "warning",
      message: role === "reverse" ? "Genera o sube antes la plancha principal: el contraplano se construye a partir de ella." : "Genera o sube antes la cara (y el vestuario para la hoja): castkit va en ese orden.",
      source: role === "reverse" ? "skill scenecraft" : "skill castkit",
    });
  return { prompt, refs: attached, aspect, skill, issues };
}
