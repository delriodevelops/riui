"use client";
import { Button } from "@/components/ui/button";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Asset, AssetKind, Generation, Project, RefRole, Resource, Shot, ShotReview, ShotRepair } from "@/lib/domain/types";
import { mentionables, type Mentionable } from "@/lib/domain/mentions";
import type { TimelineChange } from "@/lib/domain/timeline";
import type { ShotQuote } from "@/lib/generation/service";
import { api } from "./api";
import { useToast } from "./toast";

/**
 * Client state of an open project. Every edit is applied optimistically and
 * sent to the server; the server's answer replaces local state. Running
 * generations are polled here, in one place, whatever view is open.
 */

interface Ctx {
  project: Project;
  assets: Asset[];
  assetMap: Record<string, Asset>;
  projectAssets: Asset[];
  reload: () => Promise<void>;
  patchProject: (patch: Partial<Pick<Project, "name" | "script" | "assetIds">> & { bible?: Partial<Project["bible"]>; settings?: Partial<Project["settings"]> }) => Promise<void>;
  patchShot: (shotId: string, patch: Omit<Partial<Shot>, "editOf"> & { editOf?: string | null; review?: ShotReview }) => Promise<void>;
  addShot: (opts?: { afterId?: string; duplicateOf?: string; shot?: Partial<Shot> }) => Promise<string | undefined>;
  deleteShot: (shotId: string) => Promise<void>;
  reorder: (order: string[]) => Promise<void>;
  saveTimeline: (change: TimelineChange) => Promise<void>;
  patchAsset: (assetId: string, patch: Omit<Partial<Asset>, "voice"> & { voice?: Asset["voice"] | null }) => Promise<void>;
  createAsset: (asset: Partial<Asset> & Pick<Asset, "kind" | "name">) => Promise<Asset | undefined>;
  quoteShot: (shotId: string, slot: "set" | "keyframe" | "endframe" | "video", opts?: { model?: string; promptOverride?: string; repair?: ShotRepair; reuseExisting?: boolean; idempotencyKey?: string }) => Promise<ShotQuote>;
  generateShot: (quote: ShotQuote) => Promise<boolean>;
  trackAssetGeneration: (g: Generation) => void;
  pendingAssetGens: Record<string, Generation[]>;
  selectedShotId: string | null;
  selectShot: (id: string | null) => void;
  /** Everything that can be called with @slug in this project. */
  mentionables: Mentionable[];
  patchResource: (id: string, patch: Partial<Pick<Resource, "name" | "slug" | "note">>) => Promise<boolean>;
  deleteResource: (id: string) => Promise<boolean>;
  promoteResource: (id: string, body: { kind?: AssetKind; assetId?: string; role?: RefRole }) => Promise<Asset | undefined>;
}

const ProjectCtx = createContext<Ctx | null>(null);

export function useProject() {
  const c = useContext(ProjectCtx);
  if (!c) throw new Error("useProject outside ProjectProvider");
  return c;
}

const running = (g?: Generation) => !!g && (g.status === "queued" || g.status === "running");

export function ProjectProvider({ id, children }: { id: string; children: React.ReactNode }) {
  const toast = useToast();
  const [data, setData] = useState<{ project: Project; assets: Asset[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [selectedShotId, setSelected] = useState<string | null>(null);
  const [pendingAssetGens, setPendingAssetGens] = useState<Record<string, Generation[]>>({});
  const pendingRef = useRef(pendingAssetGens);
  const pollErrors = useRef(new Set<string>());
  pendingRef.current = pendingAssetGens;

  const reload = useCallback(async () => {
    setReloading(true);
    try {
      setData(await api<{ project: Project; assets: Asset[] }>(`/api/projects/${id}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReloading(false);
    }
  }, [id]);

  useEffect(() => {
    reload();
  }, [reload]);

  const fail = useCallback((e: unknown) => {
    toast((e as Error).message, "err");
    reload();
  }, [toast, reload]);

  const setProject = (project: Project) => setData((d) => (d ? { ...d, project } : d));

  /* ---- polling of running generations ---- */
  useEffect(() => {
    if (!data) return;
    const shotGens = data.project.shots.flatMap((s) => [s.set, s.setCandidate, s.keyframe, s.keyframeCandidate, s.endKeyframe, s.endKeyframeCandidate, s.video, s.videoCandidate].filter(running) as Generation[]);
    const assetGens = Object.values(pendingRef.current).flat();
    if (!shotGens.length && !assetGens.length) return;
    const t = setTimeout(async () => {
      let changed = false;
      for (const g of [...shotGens, ...assetGens]) {
        try {
          const next = await api<Generation>(`/api/generations/${g.id}`);
          pollErrors.current.delete(g.id);
          if (next.status !== g.status || next.progress !== g.progress) changed = true;
          if (next.status === "done") toast(next.kind === "video" ? "Vídeo listo" : "Imagen lista", "ok");
          if (next.status === "failed") toast(`Falló la generación: ${next.error ?? ""}`, "err");
          if (!running(next))
            setPendingAssetGens((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.filter((x) => x.id !== g.id)]).filter(([, v]) => v.length)));
        } catch (e) {
          if (!pollErrors.current.has(g.id)) {
            pollErrors.current.add(g.id);
            toast(`No pude consultar el estado de una generación. Seguiré intentándolo. ${(e as Error).message}`, "err");
          }
        }
      }
      if (changed) await reload();
      else setData((d) => (d ? { ...d } : d)); // re-arm the timer
    }, 3000);
    return () => clearTimeout(t);
  }, [data, reload, toast]);

  const value = useMemo<Ctx | null>(() => {
    if (!data) return null;
    const { project, assets } = data;
    const assetMap = Object.fromEntries(assets.map((a) => [a.id, a]));
    return {
      project,
      assets,
      assetMap,
      projectAssets: project.assetIds.map((a) => assetMap[a]).filter(Boolean),
      mentionables: mentionables(project, assetMap),
      reload,
      selectedShotId: selectedShotId && project.shots.some((s) => s.id === selectedShotId) ? selectedShotId : project.shots[0]?.id ?? null,
      selectShot: setSelected,
      pendingAssetGens,
      async patchProject(patch) {
        setProject({ ...project, ...patch, bible: { ...project.bible, ...patch.bible }, settings: { ...project.settings, ...patch.settings } } as Project);
        try {
          setProject(await api<Project>(`/api/projects/${project.id}`, { method: "PATCH", body: patch }));
        } catch (e) {
          fail(e);
        }
      },
      async patchShot(shotId, patch) {
        setProject({ ...project, shots: project.shots.map((s) => (s.id === shotId ? ({ ...s, ...patch, editOf: patch.editOf === null ? undefined : (patch.editOf ?? s.editOf) } as Shot) : s)) });
        try {
          setProject(await api<Project>(`/api/projects/${project.id}/shots/${shotId}`, { method: "PATCH", body: patch }));
        } catch (e) {
          fail(e);
        }
      },
      async addShot(opts = {}) {
        try {
          const r = await api<{ project: Project; shotId: string }>(`/api/projects/${project.id}/shots`, { body: opts });
          setProject(r.project);
          setSelected(r.shotId);
          return r.shotId;
        } catch (e) {
          fail(e);
        }
      },
      async deleteShot(shotId) {
        setProject({ ...project, shots: project.shots.filter((s) => s.id !== shotId) });
        try {
          setProject(await api<Project>(`/api/projects/${project.id}/shots/${shotId}`, { method: "DELETE" }));
        } catch (e) {
          fail(e);
        }
      },
      async reorder(order) {
        setProject({ ...project, shots: order.map((sid) => project.shots.find((s) => s.id === sid)!) });
        try {
          setProject(await api<Project>(`/api/projects/${project.id}/shots`, { method: "PUT", body: { order } }));
        } catch (e) {
          fail(e);
        }
      },
      async saveTimeline(change) {
        setProject(await api<Project>(`/api/projects/${project.id}/timeline`, { method: "PATCH", body: change }));
      },
      async patchAsset(assetId, patch) {
        setData({ project, assets: assets.map((a) => (a.id === assetId ? ({ ...a, ...patch, voice: patch.voice === null ? undefined : (patch.voice ?? a.voice) } as Asset) : a)) });
        try {
          const next = await api<Asset>(`/api/library/${assetId}`, { method: "PATCH", body: patch });
          setData((d) => (d ? { ...d, assets: d.assets.map((a) => (a.id === assetId ? next : a)) } : d));
        } catch (e) {
          fail(e);
        }
      },
      async createAsset(asset) {
        try {
          const created = await api<Asset>("/api/library", { body: { projectId: project.id, asset } });
          await reload();
          return created;
        } catch (e) {
          fail(e);
        }
      },
      quoteShot(shotId, slot, opts = {}) {
        return api<ShotQuote>("/api/projects/" + project.id + "/shots/" + shotId + "/generate", { body: { preview: true, slot, ...opts } });
      },
      async generateShot(quote) {
        try {
          await api("/api/projects/" + project.id + "/shots/" + quote.shotId + "/generate", { body: { quoteId: quote.quoteId } });
          toast("Generación en cola");
          await reload();
          return true;
        } catch (e) {
          fail(e);
          return false;
        }
      },
      async patchResource(rid, patch) {
        try {
          setProject(await api<Project>(`/api/projects/${project.id}/resources/${rid}`, { method: "PATCH", body: patch }));
          return true;
        } catch (e) {
          fail(e);
          return false;
        }
      },
      async deleteResource(rid) {
        setProject({ ...project, resources: project.resources.filter((r) => r.id !== rid) });
        try {
          setProject(await api<Project>(`/api/projects/${project.id}/resources/${rid}`, { method: "DELETE" }));
          return true;
        } catch (e) {
          fail(e);
          return false;
        }
      },
      async promoteResource(rid, body) {
        try {
          const asset = await api<Asset>(`/api/projects/${project.id}/resources/${rid}/promote`, { body });
          await reload();
          return asset;
        } catch (e) {
          fail(e);
        }
      },
      trackAssetGeneration(g) {
        const assetId = String((g.params as { assetId?: string }).assetId ?? "");
        setPendingAssetGens((p) => ({ ...p, [assetId]: [...(p[assetId] ?? []), g] }));
        setData((d) => (d ? { ...d } : d));
      },
    };
  }, [data, reload, fail, selectedShotId, pendingAssetGens, toast]);

  if (error && !data) return <div className="page"><div className="empty" role="alert"><b>No se pudo abrir el proyecto</b>{error}<Button variant="default" size="sm" onClick={() => void reload()} disabled={reloading}>{reloading ? "Reintentando…" : "Reintentar"}</Button></div></div>;
  if (!value) return <div className="page"><div className="row muted"><span className="spinner" /> Cargando proyecto…</div></div>;
  return (
    <ProjectCtx.Provider value={value}>
      {error && <div className="project-sync-warning" role="alert"><span>No se pudo actualizar el proyecto. Los cambios pueden no haberse guardado. {error}</span><Button variant="default" size="sm" onClick={() => void reload()} disabled={reloading}>{reloading ? "Reintentando…" : "Reintentar"}</Button></div>}
      {children}
    </ProjectCtx.Provider>
  );
}
