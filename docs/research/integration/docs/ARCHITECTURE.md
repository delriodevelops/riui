# Arquitectura unificada propuesta

## Flujo y responsabilidades

```mermaid
flowchart TD
    A["Guion original + intake existente"] --> B["Project, Bible, Asset, Shot"]
    B --> C["Continuity planner: eventos y snapshot"]
    C --> D["Deterministic preflight: constraints + issues"]
    D --> E["Asset memory + spatial atlas"]
    E --> F["Reference plan + política de modelo"]
    F --> G["buildContext + compiladores actuales"]
    G --> H["Preview de prompt + quote + confirmación"]
    H --> I["generation/service + provider actual"]
    I --> J["Set / keyframe / candidato versionado"]
    J --> K["QC visual opcional + revisión humana"]
    K --> L["Aprobación + ancla derivada y trazabilidad"]
    K --> M["Propuesta de reparar: Target/Change/Protected"]
    M --> D
    L --> N["Vídeo desde keyframe o refs + montaje"]
```

El estado narrativo lo decide el guion/usuario. El modelo visual solo comprueba si la imagen lo representa. No actualizar historia porque una generación haya inventado algo. El plan puede ejecutarse secuencialmente si depende de un ancla anterior; shots independientes con refs aprobadas podrían ejecutarse en paralelo después, con autorización de coste.

### Contratos orientativos (TypeScript, no código de producción)
Mantener los tipos base; añadir campos opcionales, no crear una segunda aplicación. Usar IDs existentes y enumeraciones pequeñas. Introducir complejidad cuando se necesite.

```ts
type EntityId = string;
type StateId = string;
type AnchorId = string;
type LocationId = string;
type Value = string | number | boolean | null;

// Declaración explícita de cambios al mundo: sólo ocurren en un beat del guion.
type StateField = "appearance" | "condition" | "holder" | "location" |
  "position" | "orientation" | "presence" | "light" | "custom";
interface StateEvent {
  id: string;
  shotId: string;
  beat: "before" | "during" | "after";
  entityId: EntityId;
  field: StateField;
  key?: string; // para atributos custom
  expected?: Value; // precondición si se conoce
  next: Value;
  evidence: string; // cita corta o rango del guion
}
interface EntityState {
  entityId: EntityId;
  appearanceStateId?: StateId;
  condition?: string;
  holderId?: EntityId | null; // null = explícitamente no lo porta nadie
  locationId?: LocationId;
  anchorId?: AnchorId;
  orientation?: string;
  presence?: "present" | "absent" | "unknown";
  attributes?: Record<string, Value>;
}
interface ShotContinuity {
  shotId: string;
  before: Record<EntityId, EntityState>;
  after: Record<EntityId, EntityState>;
  visible: EntityId[]; // NO define presence, sólo visibilidad de cámara
  transitions: string[]; // Event.id
  requiredFacts: string[]; // derivadas de snapshot y regla
}
interface VisualVariant {
  id: string;
  assetId: EntityId;
  stateId: StateId;
  role: AssetRef["role"];
  mediaId: string;
  parentVariantId?: string;
  view?: string;
  light?: string;
  status: "candidate" | "approved" | "rejected";
  sourceGenerationId?: string;
  createdAt: string;
}
interface SpatialAnchor {
  id: AnchorId;
  label: string;
  positionM?: [number, number, number];
  description: string;
}
interface SpatialView {
  id: string;
  locationId: LocationId;
  mediaId: string;
  azimuthDeg?: number; // calibrado/confirmado; undefined cuando se desconoce
  source: "master" | "reverse" | "sweep" | "virtual";
  light?: string;
  setStateId?: StateId;
  status: "candidate" | "approved" | "rejected";
  confidence?: "estimated" | "verified";
}
interface CameraIntent {
  viewId?: string;
  positionAnchor?: AnchorId;
  targetAnchor?: AnchorId;
  focalLengthMm?: number;
  axisSide?: "A" | "B" | "on-axis";
  axisCrossingReason?: string;
}
interface ResolvedRef {
  mediaId: string;
  assetId?: EntityId;
  stateId?: StateId;
  role: AssetRef["role"] | "edit-base" | "set" | "extra";
  scope: string;
  priority: "required" | "optional";
  source: "canonical" | "variant" | "view" | "previous-approved" | "manual";
}
interface VisualCheck {
  factId: string;
  status: "pass" | "fail" | "unknown" | "not-visible";
  evidence: string;
  confidence?: number; // no es probabilidad calibrada
  proposedFix?: string;
}
```

Persistir un plan con versión, eventos, estados iniciales y anchors; calcular snapshots por reducer puro, guardar una copia de revisión junto a cada generación. Estado desconocido no es null explícito. Para MVP, validar holderId, presence y condition primero; orientation y atributos pueden ser texto hasta que haya geometría. Resolver still de apertura desde before y la acción del beat de apertura; no anticipar cambios que corresponden al vídeo. Para un storyboard que elija un instante posterior, registrar explícitamente beat dentro de la acción. Cut[] no se convierte implícitamente en shots de la prueba.

## 1. Continuity core: eventos, no cadenas de prompts
Archivo nuevo propuesto src/lib/domain/continuity.ts, tests/continuity.test.ts. Migración propuesta en domain/mentions.ts ensureProjectShape (o store: una única vía), intake/intake.ts Plan + HTTP schemas + assistant tool schemas. 
1. Importación LLM propone estado inicial y eventos según el guion, con IDs y evidencia. Los IDs se resuelven desde slugs existentes. No obligar a inventar datos.
2. Reducer ordenado recorre shots en orden narrativo (no orden de montaje); before = último after conocido. El estado persiste aunque la entidad no salga. Un corte/flashback explícito requiere otra timeline o reset declarado; no inventar.
3. Aplicar transiciones una vez. Validar precondiciones (vaso intacto→roto), propietario único, localización coherente, entityId válido; detectar referencias a evento futuro; emitir conflictos y unknowns por separado. 
4. Adaptador de compatibilidad transforma snapshot a propStates/endStates y scope de referencias para compiladores actuales. Los textos legacy conservan significado y no se convierten por heurística a hechos comprobados: pedir confirmación cuando no se puedan parsear.
5. Preflight emite Issue con IDs y evidence. Los conflictos graves solicitan revisión; respetar ley 7: permitir el override creativo explícito cuando no viola un contrato proveedor. No convertir warning en bloqueo silencioso.

Ejemplo: grabadora (del seed revisado, no guion oficial). Estado inicial holder=Vera, condition=off. Evento durante "El traspaso": holder=Nora y condition=recording. En el siguiente plano, incluso si no se ve la grabadora, conserva Nora/recording. Si se ve bajo la mesa sin transición, issue; si estaba oculta, not-visible no equivale a perdida. El modelo no crea la transición por hallar una imagen equivocada.

## 2. Asset memory y gobernanza de imágenes
- Usar Asset.id global para identidad; variantes narrativas proyecto-locales (campo opcional Project.visualVariants). Referencia global canónica no cambia al cambiar ropa para una escena. Cada variante conserva stateId, role y parent. Los assets existentes se pueden leer como anclas base implícitas.
- Resolver exacto (asset + estado + role + contexto). Coincidencia semántica sólo para sugerir, no sustituir un vaso roto por intacto.
- Si falta, proponer edición desde referencia canónica (o variante anterior compatible), con scope de identidad y cambio específico. Guardar candidato, después aprobar; no promover outputs de QC fallida.
- Prioridad: base edit/set válido según modo, entidad principal visible en estado correcto, resto de entidades/props relevantes, localización, extras de estilo. El orden final debe mantener los requisitos de cada compilador (scenecraft/shotcaller). Resolver lista definitiva antes de numerar Image N/@imageN y linter. Si no caben las refs requeridas, advertir y sugerir modelo/encuadre o dividir trabajo; no truncar a ciegas.
- Para personajes: preservar face lock original. Si cambia un outfit, crear outfit variant + sheet variant con cara original. Describir sólo atributos vigentes, evitar dos rostros compitiendo; usar lógica de faceOnly/wardrobeOnly existente. El frontal sin cabeza del sheet es una técnica existente, no crear otro sistema. Referencia dental opcional, con A/B.
- Los recortes de frames aprobados son anclas derivadas con confianza/alcance; no reemplazar la identidad base. Persistir media IDs, padres y aprobaciones. 
- Cambios sugeridos: domain/types.ts, prompting/context.ts shotRefs, prompting/assets.ts compileAssetRef, generation/service.ts startAssetGeneration/attach, intake/resources.ts si se promueve una variante.
- Las fichas de estado no siempre son necesarias: una ubicación/pose o estado textual de un objeto sin cambio visible puede resolverse desde los datos; si el aspecto cambia de forma significativa, sí crear variante.

## 3. Espacio primero, no Blender por obligación
### Nivel 0 (prueba técnica)
Reusar master/reverse, mapa de lugar, referencia de luz y set vacío. El lugar contiene estructura fija (muebles, ventanas, puertas) y anclas nombradas; el estado temporal de props móviles queda fuera de una placa base vacía. Construir el set del encuadre desde la mejor vista, luego añadir gente usando Target/Change/Protected. Si un plano fuerte ya aprobado continúa la misma acción/cámara, editarlo desde ancla previa cuando convenga; si es contraplano, usar vista aprobada, no anterior a ciegas. No generar automáticamente cada set si no hace falta: cotizar.
### Nivel 1 (atlas 2.5D)
Añadir SpatialView[] y CameraIntent opcionales. Importar Resource.sweep; validar manualmente marcas en ffmpeg y no confiar en t=ángulo/360×duración. El repo documenta un giro irregular real, sólo 180° útiles. Preferir vista cercana verificada + mismo light/setStateId. Si no existe ángulo válido, ofrecer edición/reencuadre y marcar riesgo. Comparar posición de landmarks, evitar que una puerta cambie de lado. Un mapa de coordenadas local puede aproximar posición, pero una imagen 2D no prueba geometría.
### Nivel 2 (posterior)
Interfaz SpatialProvider.renderView({sceneId,camera,lightState}) → {plateMediaId, depth?, pose?, segmentation?, confidence}. Blender proxy con cámara y objetos simples antes de reconstrucción fotorealista, o escena 3D importada/reconstruida. Usar render/placa como referencia en pipeline actual, no reescribir provider de vídeo. Evaluar si el endpoint acepta depth/pose antes de enviar. MineStudio añade actuación capturada y composición más adelante. Un splat por sí solo no garantiza colisiones ni permite toda edición semántica.
- Archivos actuales: prompting/scenecraft.ts compileShotSet y compileLocationPlate; domain/types.ts plateFor; generation/sweep.ts; prompting/sweep.ts; asset-editor.tsx. Extenderlos sin duplicarlos.

## 4. Model router y compilación
Mantener registry/catalogue y compiled. Incorporar política pura resolveModel(task, requirements, preference, settings) que devuelve recomendado + razón + fallback compatible. Prioridades: tipo de conditioning (content/identity/edit vs style only), capacidad de refs, coste conocido, evidencia de calidad y override manual. No tratar precios unknown como cero.
| Tarea | Política inicial basada en evidencia del repo |
|---|---|
| Cara/hoja | Nano Banana Pro como recomendación de partida, editable |
| Outfit/material | Seedream si sólo textura/diseño o endpoint soporta conditioning requerido; Krea style_images no basta para exigir identidad. Si el mismo actor importa, edición Nano Banana u opción compatible |
| Variación narrativa | edición anclada, capacidad real de preservar contenido; mantener parent |
| Set/relight | modelo que preserve contenido y layout, no estilo únicamente |
| Keyframe | edición cuando exista set/base confiable; refs-only como alternativa |
| Vídeo | Seedance y otros con compilador/capacidades existentes; clips con o sin keyframe según necesidad |

La selección se hace antes de compilar el plan de refs. Usar modelo elegido en quote, generación y registro. Mantener el prompt técnico en inglés y UI en español; vista breve de acción legible, desplegar prompt y referencias con scopes. No disparar un LLM para cada bloque de texto que ya resuelve el compilador puro.
Propuesta ubicaciones: providers/catalog.ts (metadatos capability), prompting/index.ts y context.ts (plan de refs), generation/estimate.ts (misma selección en coste) y UI. No crear un plugin loader remoto en MVP.

## 5. QC de tres capas
A) Preflight determinista: estructura, IDs, estados, restricciones, refs requeridas, límites y fact propagation (ver R3). B) QA visual de set y keyframe: usuario inicialmente; extensión VLM usando contrato ChatImage/toolChoice existente si proveedor admite visión, output zod tipado. C) Validación temporal: muestreo por cortes y extremos con ffmpeg, manual primero.
Checks exactos por entidad y condición, cámara y composición, contaje, ubicación/landmarks, luz, continuidad; no-visible/unknown distintos de pass. Comparar master, variante vigente y ancla de lugar, no sólo frame vecino. No pedir reconocimiento de identidad cuando sólo se ve espalda. El VLM puede alucinar y comparar mal: conservar evidencia, medir desacuerdo y permitir revisión humana.
Si falla: detectar causa (plan erróneo, ref errónea, conditioning, model, frame) y proponer reparación mínima. Evitar pedir un prompt parche que contradice estado. Si el set está mal, arreglarlo antes del cast; si la identidad está mal, reanclar a la cara; si cambia composición, retocar en modo edit. Nueva versión, no borrar resultado anterior. No autorizar gasto automáticamente. La persona aprueba los resultados, o mantiene un override etiquetado.

## 6. Reproducibilidad / invalidación
Huella estable del contenido de shot/bible relevante, snapshot evaluado, modelo + config, plan final de refs, revisión de compilador/knowledge. Guardar en Generation.params (o campos explícitos) y checklist con generationId; no necesidad de incluir timestamps/UI irrelevantes. Distintos cambios deben invalidar sólo sus dependientes: variantes de outfit → character sheet y planos que usan ese stateId; plancha → sets y frames que la usan; keyframe → vídeo dependiente; QC → nuevas propuestas. El orden de export no cambia historia. Poner estado stale, conservar versiones, nunca regenerar automáticamente. Guardar job token antes/tras submit consistentemente y en P2 asegurar polling idempotente por generación. 
Entrypoints: generation/service.ts; mcp/generate.ts quote hash; store/store.ts; components/storyboard.tsx y asset-editor.tsx. Asegurar quote y ejecución usan la misma huella, no gastar si cambió.

## 7. UX
Un usuario ve acción corta, personajes/lugar, miniaturas y un estado "listo", "falta referencia", "revisar continuidad" o "desactualizado". Con un botón prepara plan de pasos y cotización, avanza confirmando según ley 5. Controles avanzados de referencia, modelo, cámara, checks y prompt son desplegables. QC muestra el defecto concreto y opción de regenerar/editar/aceptar bajo override. No exponer IDs técnicos ni obligar a elegir entre 20 modelos. El storyboard siempre se muestra en 4–6 imágenes del guion oficial; el vídeo adicional es un extra separado.

## Documentos complementarios
Ver PRODUCT_UX.md para flujos concretos sobre Studio, AssetEditor, Inicio, Guion y storyboard export; TECHNIQUE_COVERAGE.md para trazabilidad de todas las técnicas, política dental y tests.
