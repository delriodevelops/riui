import "server-only";
import { BadRequest, getLibrary, getProject } from "@/lib/store/store";
import { activeVoiceProvider, getBalances } from "./budget";
import { estimateProject, planBudget, type ProjectEstimate } from "./estimate";

/** The whole project's remaining cost set against what is left in each account. */
export async function projectEstimate(projectId: string): Promise<ProjectEstimate & { balances: Awaited<ReturnType<typeof getBalances>> }> {
  const project = await getProject(projectId);
  if (!project) throw new BadRequest("Proyecto no encontrado");
  const lib = await getLibrary();
  const assets = Object.fromEntries(lib.assets.map((a) => [a.id, a]));
  const est = estimateProject(project, assets, { voiceProvider: activeVoiceProvider() });
  const balances = await getBalances();
  return { ...est, plans: planBudget(est, balances, project), balances };
}
