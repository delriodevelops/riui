# Plan de integración de RIUI

La [matriz completa de técnicas](research/integration/docs/TECHNIQUE_COVERAGE.md) y el [protocolo de evaluación](research/integration/docs/BENCHMARKS.md) forman el registro de alcance. El paquete documenta la auditoría inicial de main. Esta página fija su orden de implementación tras la aprobación de P0.

## P0 · Flujo de evaluación de Pryxon

- [x] Probar una secuencia provisional de cinco imágenes del handoff sin modificar los demás proyectos. [Registro de validación](../seed/pryxon/VALIDACION.md).
- [x] Continuidad determinista, referencias ajustadas antes de compilar y cotización de plano vinculada a los datos que se envían.
- [x] Intención breve, controles avanzados, recomendación de modelo por capacidad, revisión manual por toma y exportación limpia con detalles opcionales.
- [x] Política dental de referencia configurable, desactivada por defecto. Conservar referencias y silencio. Pruebas de compilación separadas de la eficacia visual.
- [x] Incorporar las ocho skills en sus capas y conservar las importadas.
- [ ] Cotejar con el guion original del reclutador. Las imágenes históricas son material provisional.
- [ ] Confirmar QC final y presupuesto de cualquier generación audiovisual adicional. Documentar intentos, evidencias y limitaciones.
- [ ] A/B dental por endpoint. Controlar cara, referencias, modelo, resolución, semilla cuando exista y presupuesto. Revisar identidad, dientes visibles, naturalidad y bocas en silencio.

## P1 · Preparación y control de producción

| Orden | Implementación | Verificación |
|---|---|---|
| 1 | **Preparar personaje** reutiliza la cara, el vestuario o la hoja y cotiza un paso cada vez. Si el guion incluye diálogo, ofrece el flujo de voz existente. | Contratos de dependencias en tests. Hoja preparada y generada con el proveedor simulado desde el navegador. |
| 2 | Variantes de personajes y atrezo con estado en el proyecto, origen aprobado, revisión y selección por plano. El aspecto se mantiene durante la ausencia de cámara. | Tests de aislamiento, precedencia y vuelta al aspecto base. Edición simulada y aprobación probadas en un proyecto aislado. |
| 3 | Insumos por versión, aviso de desactualización y retoques desde el fotograma actual. Las tomas en uso se mantienen durante la regeneración. Comparación previa a la selección. | Test de invalidación selectiva y regeneración simulada desde el navegador. El material antiguo sin registro de insumos tiene frescura indeterminada. |
| 4 | Registro de vistas verificadas por lugar y luz, selección en Planos, referencia asociada y avisos de eje y fallback. Los barridos existentes siguen disponibles. | Tests de luz, vistas no verificadas y cruces de eje. Vista registrada, verificada y usada en una cotización de prueba. |
| 5 | Revisión visual estructurada por fotograma y retoque propuesto, con confirmaciones aparte. La revisión manual permanece disponible. | Juez simulado probado por API y navegador, con resultado guardado y retoque cotizado. La precisión de un modelo real frente a revisión humana requiere ensayo con presupuesto. |

Los experimentos de dentadura, outfit sin cara competitiva, audio MP3/MP4 por endpoint, composición set→cast y clips cortos desde referencias siguen en la [matriz de técnicas](research/integration/docs/TECHNIQUE_COVERAGE.md). La validación simulada demuestra el flujo y sus contratos. Los resultados visuales y cualquier cambio de default requieren los ensayos del [protocolo](research/integration/docs/BENCHMARKS.md).

## P1.5 · Fiabilidad, observabilidad y transparencia del asistente

- [x] Cada edición del asistente o de MCP se prepara como una acción con antes/después, impacto y evidencia; no escribe hasta confirmarla o hasta que el clasificador de riesgo la considere rutinaria y reversible.
- [x] El estado se lee de vuelta tras escribir. Solo entonces pasa a `verified`; un fallo o una precondición incumplida se muestra como `failed` y nunca como éxito.
- [x] Historial persistente por proyecto con estados distinguibles, ejecuciones de herramientas correctas y fallidas, y deshacer sin sobrescribir cambios posteriores.
- [x] Contexto canónico completo, skills enrutadas por tarea y evidencia separada entre conocimiento consultado y reglas realmente comprobadas con el compilador y el linter.
- [x] Impacto real por compilación antes/después, incluidos otros proyectos que comparten un asset, y sin regenerar ni aprobar material automáticamente.
- [x] Trazabilidad de las entradas del prompt y de las referencias adjuntas, visible desde el inspector del prompt.
- [x] El cliente MCP usa el mismo protocolo de propuesta, confirmación y verificación para cambios significativos; la cotización de generación no cambia.
- [x] Pruebas de regresión de ejecución, conflicto, deshacer, relectura, conocimiento de producción, impacto y trazabilidad.

## P2 · Producción audiovisual avanzada

Detalle, dependencias, aceptación y límites en [P2_IMPLEMENTATION.md](P2_IMPLEMENTATION.md).

- [x] **P2.0 Espacio persistente y cámara virtual:** `SpatialScene`, anclas en metros, cámaras virtuales, proyección/FOV deterministas, planta SVG y API de guardado/exportación. Visor 3D local explorable en la ficha del lugar (diorama esquemático desde descripción, plancha y plano; sin coste ni proveedor 3D) y **Escena 3D del plano** en Planos: cámara, personajes/objetos sobre anclas, recorrido inicio→final, mapa de profundidad PNG y petición de animación al asistente sin fotograma inicial.
- [x] **P2.1 Blocking y restricciones físicas:** posiciones antes/después, capas por profundidad, avisos de solape, velocidad, altura de cámara, escala vs tamaño de plano, distancia a objeto y eje inferido; prompts solo cuando hay plano espacial.
- [x] **P2.2 Vistas de lugar por azimut:** selección de vista verificada cercana a la orientación de cámara dentro de ±60°; si no, fallback visible. Composición recomendada (edit-existing / set-first / refs-only).
- [x] **P2.3 Proveedor espacial opcional:** contrato `SpatialProvider` con capacidades y proxy esquemático que declara no tener depth/pose/reconstrucción. Reconstrucción 3D/Splat/Blender y captura de actuación siguen diferidas hasta justificar el límite del proxy.
- [x] **P2.4 Actuación y transferencia:** dirección por beats, poses, estilo y vídeo de transferencia limitado a movimiento/expresión, nunca identidad/vestuario; solo se adjunta si el modelo tiene hueco.
- [x] **P2.5 QC temporal local:** ffmpeg mide duración, cortes reales, loudness, muestras y luma; informe con evidencia y transiciones entre clips. Lipsync/actuación automáticos no medidos.
- [x] **P2.6 Multijuez y calibración:** hasta 3 jueces, consenso estricto, desacuerdos como unknown, reparación solo por consenso; API de etiquetas humanas y kappa/accuracy por modelo/hecho con aviso de muestra pequeña. Falta recoger etiquetas humanas reales.
- [x] **P2.7 Corrección localizada:** máscara rectangular normalizada en prompt y provider, validación de capacidad antes de gastar, UI de rectángulo; soporte real de endpoints pendiente de confirmar.
- [x] **P2.8 Fiabilidad y coste:** rate limiter en proceso con backoff 429, ledger idempotente durable, lease de polling, finalización sin duplicar medios, reutilización exacta por huella a coste 0 y UI para reutilizar.
- [ ] Validación audiovisual real con presupuesto autorizado: A/B de blocking/capas, performance transfer, máscara por endpoint, calibración de jueces vs humanos y umbrales temporales. Ver [BENCHMARKS.md](research/integration/docs/BENCHMARKS.md).
- [ ] Reemplazo generativo por corte dentro de un clip (requiere endpoint compatible), reconstrucción 3D y almacenamiento/cola distribuida solo si el volumen medido lo justifica.
- [ ] Más corpus de realizadores únicamente con origen y permisos.

Para cada técnica que cambie el producto, registrar resultados y límites en la [biblia](PRODUCTION_BIBLE.md). La comparación de planes detecta contradicciones. La comparación audiovisual mide las imágenes, el movimiento y el sonido producidos.
