import "server-only";
import { proxySpatialProvider, type SpatialProvider } from "./spatial";
import { depthAnythingV2Provider } from "./spatial-depth";
import { aha3dProvider } from "./spatial-aha3d";
import { aha3dMockProvider } from "./spatial-aha3d-mock";

/** Server-side registry: optional providers are imported here, never by domain or UI code. */
export function allSpatialProviders(): SpatialProvider[] {
  return [proxySpatialProvider, depthAnythingV2Provider, aha3dProvider, aha3dMockProvider];
}

export function findSpatialProvider(id: string): SpatialProvider | undefined {
  return allSpatialProviders().find((entry) => entry.id === id);
}

export async function listSpatialProviderSummaries() {
  const out = [];
  for (const provider of allSpatialProviders()) {
    let available = false;
    try {
      available = provider.probe ? await provider.probe() : provider.available();
    } catch {
      available = false;
    }
    out.push({
      id: provider.id,
      label: provider.label,
      available,
      info: provider.info,
      capabilities: provider.capabilities,
    });
  }
  return out;
}
