# Roadmap incremental — entrega 24/12/2026

No hay que gastar cinco días construyendo investigación: el enunciado espera 8–10 horas de trabajo, y RIUI ya excede el mínimo. Estas son estimaciones propuestas de esfuerzo adicional (no incluyen esperar APIs, ni sabemos qué está sin commit). No prometen terminar en ese tiempo. Congelar extras si la calidad de las imágenes oficiales no alcanza el objetivo.

## P0: entrega defendible (bloque de 5–7 h orientativas + generación)
| Orden | Tarea y dependencias | Archivos objetivo | Aceptación | Est. |
|---|---|---|---|---|
| 0 | Recuperar guion exacto; fijar baseline main y comprobar seed contra original | README/demo/seed según decisión | 4–6 planos, sin reescribir argumento, al menos un storyboard generado real + registro de refs | 0,5 h |
| 1 | Continuity reducer mínimo: persistir últimos estados de entidades, no sólo previous shot; campos/eventos tipados para cambios visibles críticos | domain/types.ts, domain/continuity.ts, prompting/index.ts, intake schema; tests/continuity.test.ts | Transferencia/ausencia por 2 planos/regreso no pierde estado; posición y luz no se heredan tras cambio explícito de lugar sin transferencia | 1,5–2 h |
| 2 | Preflight y refs: validar estado, ancla y límites; reutilizar sets/vistas actuales. Si el guion exige apariencia cambiante, añadir variante explícita mínima vinculada a estado | prompting/context.ts, index.ts, lint.ts, assets.ts, service.ts, types | No refs contradictorias, slots coherentes en preview y envío, transición demostrable; fallbacks visibles | 1–1,5 h |
| 3 | Generar los 4–6 frames y hacer QC manual documentado; corregir planos deficientes con presupuesto aprobado | sistema actual, checklist BENCHMARKS | caras/ropa/ubicación/luz/props/posición verificadas y excepciones identificadas. No mostrar mock como éxito audiovisual | 1–2 h activas |
| 4 | Entrega: README breve, storyboard, vídeo guiado, tests | README, demo, export/print | npm run typecheck y npm test, recorrido real/simulado claramente diferenciado, usuario puede ejecutar local | 1 h |

La UI mínima debe mostrar intención breve, prompt avanzado, estados QC y coste (ver PRODUCT_UX). El desglose exacto de técnicas y la implementación dental están en TECHNIQUE_COVERAGE.

Si el modelo de datos requiere migración extensa, usar primero un reducer compatible de propStates/endStates y mantener eventos estructurados sólo para los cambios explícitos de prueba. Documentar la limitación; no parsear texto libre como verdad. Prioridad absoluta al material entregado.

## P1: extensión sólo si P0 cerrado
- VLM audit (2–3 h prototipo): usar LLMProvider.chat con imágenes, schema toolChoice y validación zod, comprobar support vision, ahorrar llamadas con checklist por plano. Persistir por generationId; no auto-generar. Test mock no-visible/unknown/fail.
- Estado versionado completo (2–4 h): project-local VisualVariant; UI permite activar estado en plano, deriva referencias por edición, conserva referencia anterior. Probar cambiar chaqueta de un estado sin afectar otro ni otro proyecto.
- Reference planner + model policy (2–3 h): selección por capacidad, scope sólo tras seleccionar, quote/estimación coherente. Probar Seedream style-only, límite de refs y override.
- Stale hashes + dependencias (2–4 h): cambio de variante, plancha o frame marca dependientes; sin borrar historial; quote antiguo rechazado.
- Atlas de vistas (2–3 h): sweep manual marcado, vértices/anchors y light/condition. Por defecto usar set existente, no producir sweep si no aporta.
- A/B dental (30–60 min activos más generación): ficha labios cerrados vs leve separación, misma cara/modelo/config y comparar dentadura en frames visibles. No alterar video no-dialogue.
- Un botón que prepara el DAG (2–4 h): lista de pasos, coste estimado y revisión por etapa; conservar confirmación de gasto cada paso mientras no se apruebe semántica de autorización agregada.

## P2: producto posterior
- SpatialProvider + proxy 3D, exportar placas por cámara; validar geometría antes de introducir splats, depth conditioning o Blender MCP.
- VLM multi-judge y muestreo temporal; scores calibrados con humanos y diferencias por modelo.
- Corrección localizada con máscaras cuando proveedor admita la capacidad; modo edit, coste y auditoría.
- Biblioteca de continuidad de clips y actuación; per-cut state, montaje profesional y sonido.
- Robustez operacional: job lock/idempotencia real, límites de concurrencia, storage adapter y migración a DB sólo cuando el volumen lo justifique.
- Extraer conocimiento nuevo de vídeos de filmmakers con ejemplos y consentimiento/licencias; medir técnicas en experimentos pareados.

## Definición de terminado de cada tarea
AGENTS.md: typecheck, tests, flujo visto en navegador, evidencia en production bible y fuente de regla. Añadir fixtures reproducibles, incluidos fallos. Ningún gasto sin confirmación. Los prompts de cada modelo deben coincidir con la lista exacta de referencias enviada.

## Vídeo de entrega (3–4 minutos)
0:00–0:25: storyboard oficial de 4–6 imágenes y zoom de detalles que preservan continuidad. 0:25–1:15: importar guion y assets, interfaz y referencias. 1:15–2:10: mostrar un estado narrativo, ubicación/cámara y cambio de modelo sin perder intención. 2:10–3:00: explicar checks, antes/después si hay comparación válida, coste. 3:00–3:30: limitaciones reales y futuros pasos. Extras como clips de HANAMI separados y claramente identificados. Entrega por hilo de email con el repo, README breve, vídeo y storyboard; la investigación es documentación adicional, no reemplaza entregables.
