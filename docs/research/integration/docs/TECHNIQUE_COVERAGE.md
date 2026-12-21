# Traceability — conversación → implementación → evidencia

Esta matriz distingue «ya está en el código», «se describe en documentación» y «propuesta». Auditoría estática de main; no equivale a pruebas de producción. Las recomendaciones por modelo se verifican por endpoint y versión.

| Tema hablado | Existente | Propuesta concreta | Validación / prioridad |
|---|---|---|---|
| Calidad final > herramientas | VISION + UI actual | Diseño outcome-first, defaults opinados, controles avanzados y UX de revisión | test de tarea director; P0 |
| Selección especializada de cara/vestuario/hoja | castkit, assets.ts, catálogo, recomendaciones en biblia | política por tipo de recurso y conditioning real; workflow con DAG | A/B outfit/identidad; P1 |
| Cara de alta resolución y ficha sin cabeza | compileFaceLock, compileSheet (panel izquierdo sin cabeza, espalda y cara frontal) | conservar autoridad del face lock y separar refs en compilers, variantes derivadas | comprobar cara y pelo; P0 preservación |
| Outfit inicial sin cara conflictiva | compileOutfit genera cabeza a cuerpo; sheet tiene frontal sin cabeza | probar opción outfit reference sin rostro/recorte headless antes de compilar hoja si hay deriva. No eliminar pelo de espalda; no asumir que es superior siempre. | A/B en mismo modelo, controlar textura y escala; P1 |
| Boca ligeramente abierta/dientes | Bible §9, pero compileFaceLock y compileSheet dicen lips closed | política DentalReference explícita; implementar en ambos compiladores; ver sección detallada abajo | A/B y cada rama tiene test; P1 candidato (cambio pequeño) |
| Gris y bordes blancos | GREY_BACKDROP y roles | mantener gris neutro; no heredar iluminación de cast; check de halos/temperatura de luz/composición | QC; P0 |
| Composición rara al combinar varias refs | shotRefs con scopes; set vacío | resolver refs necesarias primero; set→cast o editOf; revisar anclas conflictivas y presupuesto de refs | comparar composición con baseline; P0 |
| Un botón para personaje | slots actuales, no confirmado DAG | preparar refs faltantes, costes, modelo por tarea, dependencias, pausa y confirmación | UX y coste; P1 |
| Descripción corta vs prompt | Inspector acción/notas y PromptDetail existente | Creative intent clara + datos + compiled prompt, CTA preparar local, avanzado plegado | PRODUCT_UX §3; P0 |
| Modelos intercambiables, específicos por modelo | catálogo/proveedores y compilers, video distinto, image común | capability-based router; fallback y override; no tratar style-only como identidad | tests catalog/router; P1 |
| Audio MP3 vs MP4 | voice.ts convierte a vídeo negro con FFmpeg; voicesheet y audio líneas | normalizador por modelo/endpoint, conservar original y metadata; no universalizar observación | A/B voz cuando presupuesto; P1 |
| Consistencia de voz / interpretación | VoiceCard, dialogue, videoRefs/speechRefs | mantener hoja de voz separada de vestuario; QC temporal y diálogo | sample de clip; P1/P2 |
| Personaje herido, mojado, outfit nuevo | AssetRef por rol y light; no versionado narrativo general | VisualVariant proyecto-local con stateId, parent, approval y scope | test antes/después y otros proyectos; P0 mínimo si guion requiere transición |
| Objeto roto, desaparece, cambia mano | propStates/endStates texto e inheritPlaces | reducer persistente por ID, evento explícito, variante de aspecto cuando procede | tests revert/transfer/occlusion; P0 |
| Posiciones y lógica de movimiento | Bible.geography, state strings, world-anchored lint | antes/después, anchorId, eje y transición justificada | stress test; P0 |
| Luz y hora | lightStates y relight, plateFor | selección estado exacto y warning fallback; QA de luz del cast | QC; P0 |
| Lugares fijos y contraplano | master/reverse, sweep manual e imágenes de set | spatial atlas verificado y relaciones, no asumir giro exacto; proxy 3D futuro | landmark manual; P0/P1/P2 |
| First frame defectuoso propaga errores | marked approved, set, lint | auditoría previa y repair plan, no animar por defecto sin review; respetar override creativo | QC; P0 |
| Alternativa video direct refs/multiplano | fromKeyframe y Cut[]; biblia HANAMI | dos modos de una app, comparar mismos contenidos sin sustituir prueba oficial; clip QC y cuts | compare con presupuesto; P1/P2 |
| Regeneración selectiva | versiones y editOf | huella + impacto, repair vs reroll; no gastar automáticamente | regressions; P1 |
| Reemplazar referencia en todos los planos | asset refs se reemplazan por rol/vista/luz | variantes, lista de impacto y stale por dependencias; regenerar sólo tras quote | test aislamiento; P1 |
| Detectar desviación de referencia | linter + aprobación humana | VLM checks con ref por rol, evidencia, unknown/not-visible, propuesta reparación | humano vs VLM; P1 |
| Export y costes | print, export, estimate, BudgetCard, quote MCP | conservar, mostrar coste por plano, incertidumbre y efectos de cambios | revisar entregables; P0 |
| Escalabilidad sin sobreingeniería | async provider polls, JSON y media local | idempotencia/concurrencia primero; infra más tarde si necesaria | mock poll concurrente; P2 |
| Investigaciones + técnicas de filmmakers | docs/production bible, muestreo de prompts, skills originales; papers aportados | evidencia trazable + runtime/development skills, use deterministic code for invariants | skill + tests+ bible; continuo |
| Cumplir requisitos/mostrar diferencial | guiones seeds y demos; original sin verificar | guion oficial exacto + 4–6 imágenes + vídeo demo, comparativa controlada opcional, stress test aparte | P0 |

## DentalReference: decisión técnica concreta (no implementada)
No es una recomendación genérica ni un nuevo modelo: el objetivo es proporcionar información visible sobre la dentadura del mismo personaje para evitar que el modelo invente detalles al hablar o sonreír. Clasificar como práctica empírica E1/E2, no resultado de paper.

- **Dominio:** opción opcional de identidad (p. ej. `Asset.identityReference?.mouthPose: "closed" | "slightly-parted"`), mantener default compatible `closed` hasta validar. Se puede sugerir slightly-parted si el guion lleva diálogo o sonrisa. No usarlo para mandar abrir boca en escena. Persistir la opción; no esconderla como override suelto.
- **Compilador:** `src/lib/prompting/castkit.ts`, funciones `compileFaceLock` y `compileSheet`: reemplazar literal de labios según policy. Ejemplo en inglés: "Neutral, relaxed expression; lips very slightly parted, just enough to reveal a natural sliver of upper teeth. No smile or exaggerated expression." En rama cerrada mantener texto actual. Hoja final debe conservar dentadura de face lock y no inventar segunda identidad. No pedir dientes perfectamente blancos ni rediseñar la dentadura.
- **UI:** `src/components/asset-editor.tsx` Details → «Mostrar dentadura en referencia», sugerencia automática si habla. Si ya hay refs aprobadas, mostrar qué face/sheet quedarían afectados; no regenerar por tocar un switch.
- **Compatibilidad:** `src/lib/http/schemas.ts` y rutas/assistant que modifican Asset (inspeccionar contrato real), store migration opcional, estimator y fingerprint si aplica. La skill original permanece sin editar; producción bible §8/9 registra nueva evidencia y alcance.
- **Test unitario:** ambos compilers en ramas closed y slightly-parted; ni compileShotVideo ni rules de silencio cambian; cambios invalidan sólo las referencias afectadas. 
- **A/B visual:** mismísimo personaje, modelo, configuración y presupuesto. Comparar fichas y 2–3 planos de habla/sonrisa donde se vea dentición; consistencia de forma/color relativos, identidad, naturalidad y expresiones; no puntuar dientes invisibles. En silencio, comprobar que no se abre la boca involuntariamente. No adoptar como default global hasta validar por endpoint.
- **Opción adicional posterior:** una ref dental/expresión independiente sólo si el endpoint/slots lo tolera y aporta más que el face lock. Demasiadas refs pueden reducir composición o competir con la identidad.
 
## Pendientes de información
- Guion original de Pryxon todavía no adjuntado; no sabemos si las historias versionadas coinciden.
- Las prácticas de filmmakers adicionales al material ya documentado en el muestreo de prompts son líneas de investigación, no técnicas auditadas con datos. No inventar resultados; agregar corpus y experimentos desde fuentes verificadas cuando se aporten.
- No se ha generado material, ejecutado tests del repo o probado UX con usuarios en esta tarea.
