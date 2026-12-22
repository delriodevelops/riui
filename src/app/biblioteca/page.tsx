"use client";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import { useCallback, useEffect, useState } from "react";
import type { Asset, AssetKind, Generation } from "@/lib/domain/types";
import { GlobalShell } from "@/components/shell";
import { AssetCard, AssetEditor, KIND_LABEL, KIND_PLURAL } from "@/components/asset-editor";
import { Icon } from "@/components/icons";
import { api } from "@/components/api";
import { useToast } from "@/components/toast";
import { Drawer } from "@/components/ui";
import { normalizeSearchText } from "@/lib/search";

const KINDS: AssetKind[] = ["character", "location", "prop", "style"];

/** Every reusable asset, across projects. Editing here changes it everywhere it is used. */
export default function LibraryPage() {
  const toast = useToast();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState<AssetKind | "all">("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [pending, setPending] = useState<Generation[]>([]);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setAssets(await api<Asset[]>("/api/library"));
      setLoadError("");
    } catch (e) {
      setLoadError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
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

  const normalizedQuery = normalizeSearchText(query);
  const list = assets.filter((a) => (kind === "all" || a.kind === kind) && (!normalizedQuery || [a.name, a.slug, a.handle, a.description, ...a.tags].some((value) => normalizeSearchText(value).includes(normalizedQuery))));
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
    if (creating) return;
    setCreating(true);
    try {
      const a = await api<Asset>("/api/library", { body: { asset: { kind: k, name: `${KIND_LABEL[k]} nuevo` } } });
      setAssets((current) => [...current, a]);
      setSelected(a.id);
      await load();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setCreating(false);
    }
  };

  const newKind: AssetKind = kind === "all" ? "character" : kind;
  return (
    <GlobalShell title="Biblioteca">
      <div className="page">
        <div className="page__inner stack collections" style={{ gap: 28 }}>
          <div className="page__head" style={{ marginBottom: 0 }}>
            <div>
              <h2>Biblioteca</h2>
              <p>Reparto, lugares y objetos que puedes reutilizar en cualquier proyecto.</p>
            </div>
          </div>
          <div className="seg" style={{ justifySelf: "start" }}>
            <Button variant="custom" aria-pressed={kind === "all"} onClick={() => setKind("all")}>Todo</Button>
            {KINDS.map((k) => (
              <Button variant="custom" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
                {KIND_PLURAL[k]}
              </Button>
            ))}
          </div>
          <div className="collection-tools">
            <label className="collection-search">
              <Icon name="search" size={15} />
              <InputControl type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por nombre, @ o descripción…" aria-label="Buscar en la biblioteca" />
              {query && <Button type="button" className="collection-search__clear" onClick={() => setQuery("")} aria-label="Borrar búsqueda"><Icon name="close" size={15}/></Button>}
            </label>
            <span className="hint" aria-live="polite">{query || kind !== "all" ? `${list.length} de ${assets.length} recursos` : `${assets.length} recursos`}</span>
          </div>
          {loadError && <div className="empty" role="alert"><b>No se pudo actualizar la biblioteca</b>{loadError}<Button variant="default" size="sm" onClick={() => void load()} disabled={loading}>{loading ? "Reintentando…" : "Reintentar"}</Button></div>}
          {loading && assets.length === 0 ? <div className="row muted"><span className="spinner" /> Cargando biblioteca…</div> : <div className="asset-grid">
            {list.map((a) => (
              <AssetCard key={a.id} asset={a} selected={a.id === selected} onClick={() => setSelected(a.id)} />
            ))}
            <Button className="asset-card asset-card--add" onClick={() => create(newKind)} disabled={creating} aria-busy={creating}>
              <div className="asset-card__img">
                {creating ? <span className="spinner" /> : <Icon name="plus" size={20} />}
              </div>
              <div className="asset-card__meta">
                <b>{creating ? "Creando…" : "Nuevo"}</b>
                <span>{KIND_LABEL[newKind].toLowerCase()}</span>
              </div>
            </Button>
          </div>}
          {!loading && list.length === 0 && <div className="empty"><b>No hay resultados</b>Prueba con otro término o cambia el filtro.</div>}
        </div>
      </div>
      {current && (
        <Drawer title={current.name} onClose={() => setSelected(null)}>
          <AssetEditor
            key={current.id}
            asset={current}
            defaultModel="google/nano-banana-pro"
            onPatch={patch}
            onReload={load}
            onGenerated={(g) => setPending((p) => [...p, g])}
            pending={pending.filter((g) => (g.params as { assetId?: string }).assetId === current.id)}
            removeLabel="Borrar"
            onRemove={async () => {
              if (!confirm(`¿Borrar «${current.name}» de la biblioteca y de todos los proyectos?`)) return;
              try {
                await api(`/api/library/${current.id}`, { method: "DELETE" });
                setSelected(null);
                await load();
              } catch (e) {
                toast((e as Error).message, "err");
              }
            }}
          />
        </Drawer>
      )}
    </GlobalShell>
  );
}
