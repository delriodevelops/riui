# P2 · Implementación y registro de evidencia

Fecha: 19/12/2026. Estado: integrado sobre P0, P1 y P1.5 sin sustituir el flujo existente.

**Qué demuestra esta fase.** Los contratos, el álgebra espacial, la compilación de prompts, el análisis local con ffmpeg, el multijuez, la máscara de retoque y la idempotencia están implementados y cubiertos por tests automáticos (`npm run typecheck`, `npm test`: 140 tests; `npm run build` correcto).

**Qué no demuestra.** No se ha ejecutado ninguna generación de pago ni una validación audiovisual real de los resultados. Un esquema cenital, un test de ffmpeg con vídeo sintético o un juez simulado prueban el contrato y el flujo, no la calidad cinematográfica ni la precisión de un modelo real. Las cifras de los papers (R1–R5) no son resultados de RIUI y no se copian como objetivos.

---

## Subfases, dependencias y aceptación

| Subfase | Depende de | Implementación | Aceptación verificada | Estado |
|---|---|---|---|---|
| **P2.0 Espacio persistente y cámara virtual** | P0 continuidad, P1 vistas verificadas | `domain/types.ts` (`SpatialScene`, `SpatialAnchor`, `VirtualCamera`, `ShotBlocking`), `domain/spatial-scene.ts` (proyección, FOV, capas, SVG de planta), `generation/spatial.ts` (`saveSpatialScene`, `renderSpatialProxy`), API `POST /api/projects/:id/spatial` (`action: scene | render`), `components/spatial-plan.tsx`, `SpatialSceneEditor` en Recursos | Proyección y FOV deterministas, plan SVG, guardado/validación de anclas y cámaras, exportación de planta esquemática como recurso; selección por azimut solo dentro de ±60° (si no, fallback visible) | **Hecho** |
| **P2.1 Blocking, escala, ejes y restricciones físicas** | P2.0 | `spatial-scene.ts` (`resolveShotSpatial`, `validateBlocking`, `spatialPromptLine`), integración en `buildContext` y compiladores de imagen/vídeo solo cuando existe plano espacial, `compositionStrategy` | Avisos de solape, desplazamiento >2,5 m/s, altura de cámara, escala vs tamaño de plano, distancia portador–objeto y eje inferido; el prompt de bloqueo usa apodos visuales, nunca nombres; `compositionStrategy` recomienda edit-existing / set-first / refs-only sin gastar | **Hecho** |
| **P2.2 Composición por capas e integración controlada** | P2.0–P2.1, P1 set-first | `spatialPromptLine` agrupa primer plano / plano medio / fondo y estados finales; `compositionStrategy`; flujo set→cast existente se mantiene como camino recomendado | Capas derivadas de la cámara virtual y pruebas de prompt; no se duplica el pipeline de set/cast de P0/P1 | **Hecho (núcleo)** |
| **P2.3 Proveedores espaciales opcionales y proxy** | P2.0 | `providers/spatial.ts` (`SpatialProvider`, `SpatialCapabilities`, `proxySpatialProvider`), registro `SPATIAL_PROVIDERS` | El proxy devuelve SVG esquemático y declara `depth:false`, `pose:false`, `reconstruction:false` y limitaciones; el contrato permite un proveedor 3D futuro sin tocar planos ni compilers | **Hecho (interfaz + proxy)**; reconstrucción 3D/Splat/Blender **diferida** |
| **P2.4 Actuación y transferencia de movimiento** | P1 vídeo/voz | `PerformanceDirection`, `PerformanceBeat`, `PerformanceTransfer` en Shot/Cut; `prompting/performance.ts`; adjunto de `@videoN` solo si el modelo tiene hueco (`maxRefVideos`) | Dirección por beats, pose de entrada/salida, estilo y transferencia limitada a movimiento/expresión, nunca identidad/vestuario; aviso y no adjunto cuando no hay hueco; tests con Seedance y Kling | **Hecho (compilador y contrato)**; fuerza de movimiento/LoRA/captura de actuación **diferida** |
| **P2.5 QC temporal y transiciones** | P1 vídeos, P0 montaje | `domain/temporal.ts` (`evaluateTemporal`, `evaluateTransition`), `generation/temporal-qc.ts` (ffprobe/ffmpeg: duración, cortes por escena, loudness, muestras JPEG y luma), APIs `POST /shots/:shotId/temporal` y `POST /projects/:id/temporal`, `components/temporal-audit.tsx` | Clip sintético con corte real a 1 s: duración/cortes/diálogo/audio en pass, 3 muestras guardadas; desviación de corte y fallos de duración/audio/diálogo/desconocido probados; comparación de transiciones por luma/color con avisos, sin fingir métrica estética | **Hecho (local)**; lipsync/actuación automáticos **no medidos** |
| **P2.6 Multijuez y calibración humana** | P1 VLM audit | `VisualAudit.judges/agreement/disagreementFacts`, `domain/visual-calibration.ts` (`combineJudgements`, `agreementFor`, `calibrationReport`), `generation/visual-audit.ts` (hasta 3 jueces), API `/projects/:id/calibration`, UI en `visual-audit.tsx` | Consenso estricto; desacuerdos → `unknown` y sin reparación automática; kappa/accuracy por modelo y hecho; muestra <10 marcada como exploratoria; tests de consenso, desacuerdo y calibración | **Hecho**; etiquetas humanas reales **no recogidas** |
| **P2.7 Corrección localizada con máscara** | P1 retoque, catálogo | `RepairMask` en `ShotRepair`, `ImageModel.supportsMask`, `ImageRequest.mask`, prompt `LOCALIZED MASK`, validación en `service.ts`, UI de rectángulo en Inspector, provider mock con soporte | Rectángulo normalizado en prompt, protección del resto, rechazo antes de gastar si el modelo no admite máscara, máscara adjunta llega al proveedor; test con mock y rechazo con Nano Banana Pro (sin `supportsMask`) | **Hecho**; endpoint real con máscara **pendiente de catálogo/validación** |
| **P2.8 Fiabilidad, concurrencia, idempotencia y coste** | P1.5 quotes, store JSON | `providers/limits.ts` (`KeyedLimiter`), `providers/errors.ts`, `generation/idempotency.ts`, `generation/lease.ts`, cambios en `service.ts` (`finalizedAt`, ledger por quote y por clave de cliente, reintento de la misma cotización, `reuseExisting`, lock de polling) | Límite de concurrencia y backoff 429; reintento seguro solo GET/429; ledger durable: dos envíos concurrentes = 1 submit, reintento de la misma cotización devuelve el trabajo existente, fallo 400 libera clave, fallo incierto bloquea reintento; lease de job excluye finalizador concurrente; reutilización exacta por huella con coste 0 y confirmación | **Hecho**; rate limit **en proceso**, reconciliación incierta requiere acción explícita (sin UI) |

### Archivos de test P2
- `tests/p2-spatial.test.ts`: proyección/capas, constraints, proxy, azimut, composición, performance/transferencia.
- `tests/p2-temporal.test.ts`: evaluador puro + auditoría ffmpeg con corte real y muestras.
- `tests/p2-visual-calibration.test.ts`: consenso multijuez, desacuerdo, kappa/accuracy.
- `tests/p2-repair-mask.test.ts`: prompt con máscara, capacidad de modelo y envío de máscara.
- `tests/p2-reliability.test.ts`: limiter, idempotencia durable, lease de polling, reutilización sin segundo pago.

---

## Trazabilidad de investigación y oficio

| Fuente | Mecanismo adaptado | Implementación P2 | Nivel de evidencia | Límite explícito |
|---|---|---|---|---|
| **R1 CANVAS** (Mondal et al., arXiv:2604.13452v1) | Planificar apariencia, temporalidad y lugar antes de renderizar; ancla y set reutilizados; QA como selector | `compositionStrategy`, `SpatialScene`/anclas, capas, auditoría y multijuez con evidencia | B (paper, otro protocolo) + A (contratos deterministas) | Las cifras del paper no se trasladan a RIUI; el plan no garantiza píxeles |
| **R2 VideoMemory** (Zhou et al., arXiv:2601.03655v1) | Estado compatible y reutilización de anclas por entidad | Variantes P1 + `ShotBlocking` before/after; `reuseExisting` por huella exacta; continuidad P0 | B + A | Similitud/estado visual real no medido; reutilización solo con huella idéntica |
| **R3 Cinematic Compiler** (Sagi et al., AACL 2026 demo) | Representación intermedia tipada, propagación de restricciones y detección de conflictos antes del gasto | `SpatialScene`, `ShotBlocking`, `PerformanceDirection`, validaciones antes de generar, linter existente + avisos espaciales/temporales | A/B | No promete identidad real; los umbrales físicos (velocidad, escala, luma) son heurísticas declaradas |
| **R4 StoryBlender** (Li et al., arXiv:2604.03315v2) | Memoria semántico-espacial, cámaras y validación física | Plan persistente, cámara virtual, ejes, escala, constraints y proxy | A/B | Sin motor 3D ni Blender/MCP todavía; una planta 2D no prueba oclusión ni parallax |
| **R5 MineStudio** (Wang et al., IET Communications 2025) | Separación set/actuación/VFX/composición, cámara virtual | Set-first existente + blocking/capas; `PerformanceDirection`/transferencia de vídeo; proveedor espacial desacoplado | C/B | Sin captura de actuación ni reconstrucción; transferencia solo como referencia de vídeo del endpoint |
| **E1 oficio RIUI** (Production Bible, skills, muestreo de prompts) | Anclas al lugar, medidas, primero set luego reparto, voz separada del vestuario, revisar clips con ffmpeg | Prompts espaciales sin nombres, `@videoN` de actuación con scope, QC temporal con ffmpeg, scopes existentes | C (práctica documentada) | Requiere A/B por endpoint; el mock no valida estética |
| **E2 observaciones de Christian** | Hipótesis por endpoint | Se mantienen como hipótesis; no se convierten en defaults globales | D | Sin ensayo de pago confirmado |

---

## Limites y capacidades diferidas

1. **3D/reconstrucción:** se añade un **visor 3D local y gratuito** en la ficha de cada localización (`src/components/scene-3d.tsx` + `src/lib/domain/scene-3d.ts`): un diorama esquemático generado de la descripción, el mapa, la plancha/contraplano y el plano espacial guardado, explorable con órbita, zoom, paneo y WASD; las dimensiones siguen la escala y el mapa con topes compactos de rendimiento. En **Planos** se abre la **Escena 3D del plano** con la cámara del plano, personajes/objetos colocados en anclas, recorrido inicio→final, exportación de **mapa de profundidad PNG** y botón **«Pedir animación al asistente»** (prepara edición/compilación de vídeo sin fotograma inicial; no gasta). No es una reconstrucción fotorrealista ni usa proveedor 3D/splat/profundidad/pose ni Blender MCP; un proveedor 3D real sigue diferido hasta medir un fallo concreto.
2. **Geometría:** las anclas son declaradas por el usuario en metros; no hay reconstrucción fotogramétrica. `blocking-framing-scale`, `blocking-unreachable` y `blocking-overlap` son comprobaciones geométricas, no verdad visual.
3. **Temporal:** umbral de escena ffmpeg 0.30, tolerancia de corte ±0,35 s, luma/color de transición y volumen <-50 dB son heurísticas configurables en código, no calibradas con una muestra audiovisual. No miden lipsync, naturalidad de actuación ni narrativa. La sincronía labial sigue siendo revisión humana/asistida.
4. **Multijuez:** el acuerdo entre jueces no es precisión. La calibración por kappa necesita etiquetas humanas; hoy la muestra está vacía y se marca `lowSupport` con n<10. No se ha validado ningún modelo de visión real.
5. **Máscara:** solo `mock/placeholder` declara `supportsMask`. Ningún modelo de Krea lo declara; el servicio rechaza la máscara antes de gastar. Falta confirmar el campo real de cada endpoint y validar recorte/feather.
6. **Edición por corte / regeneración generativa de un segmento:** no se implementa reemplazo generativo por corte dentro de un clip; el montaje/trim/cortes existentes se conservan y el retoque localizado actúa sobre el fotograma. Se difiere hasta que un proveedor admita edición de vídeo por máscara/segmento.
7. **Performance:** no hay captura de movimiento/LoRA ni control de intensidad específico por modelo; la transferencia es un vídeo de referencia con scope y depende de `maxRefVideos`.
8. **Operación:** ledger, locks y límites viven en JSON/archivo y en memoria del proceso. Suficiente para el volumen actual de un proyecto local; migrar a DB/cola distribuida solo si el volumen medido lo justifica. Un fallo `uncertain` requiere reconciliación explícita (`releaseUncertain`) y no se reintenta solo.
9. **Validación en navegador:** se verificó `npm run build`, el flujo de tests y respuesta HTTP 200 de `/`, `/biblioteca`, `/p/:id/storyboard` y `/p/:id/assets` contra el servidor de desarrollo existente; la inspección visual con captura en navegador de los nuevos paneles queda pendiente en un entorno con navegador/observador. No se declara validación de UX con directores.
10. **Gasto:** ninguna generación de pago fue autorizada ni ejecutada en esta fase.

## Registro de cambios de alcance
- No se modificaron skills (`skills/` intacto).
- No se cambiaron los hashes de prompts de fixture sin plano espacial/actuación/máscara: los tests de regresión existentes siguen en verde.
- P0/P1/P1.5 conservan sus contratos; los campos nuevos son opcionales.
