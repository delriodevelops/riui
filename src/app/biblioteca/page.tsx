"use client";
import { useCallback, useEffect, useState } from "react";
import type { Asset, AssetKind, Generation } from "@/lib/domain/types";
import { GlobalShell } from "@/components/shell";
import { AssetCard, AssetEditor, KIND_LABEL, KIND_PLURAL } from "@/components/asset-editor";
import { Icon } from "@/components/icons";
import { api } from "@/components/api";
import { useToast } from "@/components/toast";

const KINDS: AssetKind[] = ["character", "location", "prop", "style"];

/** Every reusable asset, across projects. Editing here changes it everywhere it is used. */
export default function LibraryPage() {
  const toast = useToast();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [kind, setKind] = useState<AssetKind | "all">("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [pending, setPending] = useState<Generation[]>([]);
  const load = useCallback(() => api<Asset[]>("/api/library").then(setAssets), []);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (!pending.length) return;
    const t = setTimeout(async () => {
      const next: Generation[] = [];
      for (const g of pending) {
        const r = await api<Generation>(`/api/generations/${g.id}`).catch(() => g);
        if (r.status === "queued" || r.status === "running") next.push(r);
        else if (r.status === "failed") toast(`Falló: ${r.error}`, "err");
      }
      if (next.length !== pending.length) await load();
      setPending(next);
    }, 3000);
    return () => clearTimeout(t);
  }, [pending, load, toast]);

  const list = assets.filter((a) => kind === "all" || a.kind === kind);
  const current = assets.find((a) => a.id === selected);
  const patch = async (p: Omit<Partial<Asset>, "voice"> & { voice?: Asset["voice"] | null }) => {
    if (!current) return;
    try {
      const next = await api<Asset>(`/api/library/${current.id}`, { method: "PATCH", body: p });
      setAssets((all) => all.map((a) => (a.id === next.id ? next : a)));
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };
  const create = async (k: AssetKind) => {
    const a = await api<Asset>("/api/library", { body: { asset: { kind: k, name: `${KIND_LABEL[k]} nuevo` } } });
    await load();
    setSelected(a.id);
  };

  return (
    <GlobalShell
      title="Biblioteca"
      actions={
        <div className="row">
          {KINDS.map((k) => (
            <button key={k} className="btn btn--ghost btn--sm" onClick={() => create(k)}>
              <Icon name="plus" size={13} /> {KIND_LABEL[k]}
            </button>
          ))}
        </div>
      }
    >
      <div className="page">
        <div className="page__inner split" style={{ maxWidth: 1320, gridTemplateColumns: "1fr 480px" }}>
          <div className="stack">
            <div className="seg" style={{ justifySelf: "start" }}>
              <button aria-pressed={kind === "all"} onClick={() => setKind("all")}>Todo · {assets.length}</button>
              {KINDS.map((k) => (
                <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
                  {KIND_PLURAL[k]} · {assets.filter((a) => a.kind === k).length}
                </button>
              ))}
            </div>
            {list.length ? (
              <div className="asset-grid">
                {list.map((a) => (
                  <AssetCard key={a.id} asset={a} selected={a.id === selected} onClick={() => setSelected(a.id)} />
                ))}
              </div>
            ) : (
              <div className="empty">
                <b>Biblioteca vacía</b>Los personajes, lugares y objetos que crees en cualquier proyecto aparecen aquí para reutilizarlos.
              </div>
            )}
          </div>
          <aside className="sticky">
            {current ? (
              <AssetEditor
                key={current.id}
                asset={current}
                defaultModel="google/nano-banana-pro"
                onPatch={patch}
                onGenerated={(g) => setPending((p) => [...p, g])}
                pending={pending.filter((g) => (g.params as { assetId?: string }).assetId === current.id)}
                removeLabel="Borrar de la biblioteca"
                onRemove={async () => {
                  if (!confirm(`¿Borrar «${current.name}» de la biblioteca y de todos los proyectos?`)) return;
                  await api(`/api/library/${current.id}`, { method: "DELETE" });
                  setSelected(null);
                  load();
                }}
              />
            ) : (
              <div className="empty"><b>Elige un asset</b>Los cambios llegan a todos los proyectos que lo usan.</div>
            )}
          </aside>
        </div>
      </div>
    </GlobalShell>
  );
}
