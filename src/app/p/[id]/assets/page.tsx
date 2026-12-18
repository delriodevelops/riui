"use client";
import { useState } from "react";
import type { AssetKind } from "@/lib/domain/types";
import { useProject } from "@/components/project-context";
import { useAssistant } from "@/components/assistant";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/ui";
import { AssetCard, AssetEditor, KIND_LABEL, KIND_PLURAL } from "@/components/asset-editor";

const KINDS: AssetKind[] = ["character", "location", "prop", "style"];

/** The project's cast, places, props and styles. They live in the library and can be reused anywhere. */
export default function AssetsPage() {
  const ctx = useProject();
  const { project, projectAssets, assets, patchAsset, createAsset, patchProject, trackAssetGeneration, pendingAssetGens } = ctx;
  const a = useAssistant();
  const [selected, setSelected] = useState<string | null>(projectAssets[0]?.id ?? null);
  const [picker, setPicker] = useState(false);
  const current = projectAssets.find((x) => x.id === selected);
  const others = assets.filter((x) => !project.assetIds.includes(x.id));

  const add = async (kind: AssetKind) => {
    const created = await createAsset({ kind, name: `${KIND_LABEL[kind]} nuevo` });
    if (created) setSelected(created.id);
  };

  return (
    <>
      <Topbar title="Assets">
        <button className="btn btn--ghost btn--sm" onClick={() => a.ask("Analiza el guion y crea los personajes, el lugar y los objetos que falten, con descripción en inglés, apodo visual y medidas.")}>
          <Icon name="wand" size={14} /> Extraer del guion
        </button>
        <button className="btn btn--sm" onClick={() => setPicker(true)} disabled={!others.length}>
          <Icon name="library" size={14} /> Desde la biblioteca
        </button>
      </Topbar>
      <div className="page">
        <div className="page__inner split" style={{ maxWidth: 1320, gridTemplateColumns: "1fr 480px" }}>
          <div className="asset-groups">
            {KINDS.map((kind) => {
              const list = projectAssets.filter((x) => x.kind === kind);
              return (
                <section key={kind} className="stack-s">
                  <div className="row">
                    <h3 style={{ margin: 0, fontSize: "var(--fs-m)", fontWeight: 600 }}>{KIND_PLURAL[kind]}</h3>
                    <span className="hint mono">{list.length}</span>
                    <span className="spacer" />
                    <button className="btn btn--ghost btn--sm" onClick={() => add(kind)}>
                      <Icon name="plus" size={13} /> {KIND_LABEL[kind]}
                    </button>
                  </div>
                  {list.length ? (
                    <div className="asset-grid">
                      {list.map((x) => (
                        <AssetCard key={x.id} asset={x} selected={x.id === selected} onClick={() => setSelected(x.id)} />
                      ))}
                    </div>
                  ) : (
                    <div className="empty" style={{ padding: 16 }}>
                      {kind === "character" ? "Sin personajes." : kind === "location" ? "Sin localización: los planos reinventarán el lugar." : kind === "prop" ? "Sin objetos." : "Opcional: una imagen de look."}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
          <aside className="sticky">
            {current ? (
              <AssetEditor
                key={current.id}
                asset={current}
                projectId={project.id}
                defaultModel={project.settings.imageModel}
                onPatch={(p) => patchAsset(current.id, p)}
                onGenerated={trackAssetGeneration}
                pending={pendingAssetGens[current.id]}
                onRemove={() => {
                  patchProject({ assetIds: project.assetIds.filter((x) => x !== current.id) });
                  setSelected(null);
                }}
              />
            ) : (
              <div className="empty">
                <b>Elige un asset</b>
                Sus cambios llegan a todos los planos y proyectos que lo usan.
              </div>
            )}
          </aside>
        </div>
      </div>
      <Modal open={picker} title="Añadir desde la biblioteca" onClose={() => setPicker(false)}>
        <p className="muted" style={{ margin: 0 }}>Assets de otros proyectos. Se comparten: si los editas, cambian en todos.</p>
        <div className="asset-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", maxHeight: 420, overflow: "auto" }}>
          {others.map((x) => (
            <AssetCard
              key={x.id}
              asset={x}
              onClick={() => {
                patchProject({ assetIds: [...project.assetIds, x.id] });
                setSelected(x.id);
                setPicker(false);
              }}
            />
          ))}
        </div>
      </Modal>
    </>
  );
}
