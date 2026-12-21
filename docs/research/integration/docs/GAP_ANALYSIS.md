# Gap analysis y prioridades

Priorizar según orden de Pryxon: coherencia > uso > decisiones técnicas > código > extras. P0 bloquea entrega u ofrece impacto directo en continuidad; P1 solo si P0 está cerrado; P2 producto posterior. Estimaciones orientativas, no tiempos medidos.

| Gap | Estado real y punto de extensión | Propuesta | Prioridad | Impacto/Esfuerzo |
|---|---|---|---|---|
| Guion oficial | Seeds contienen historias revisadas; original no aportado | Importar literal, producir 4–6 planos, separar stress tests | P0 | alto/bajo |
| Persistencia de estado | propStates/endStates + inheritPlaces del inmediato anterior | Reducer determinista con eventos, ausencia ≠ desconocido; snapshots por plano | P0 | alto/medio |
| Variantes de recursos | AssetRef light/view, sin stateId | Guardar variante por estado y progenitor, vinculada al proyecto y al asset | P0 mínimo si guion cambia estado; P1 UI completa | alto/medio |
| Validación previa | lintShot + lintPrompt, no reconciliación global | Añadir validateContinuity al contexto, emitir Issue con evidencia y reparación | P0 | alto/bajo |
| Referencias por rol | shotRefs + videoRefs, scopes; límites | resolver plan de refs primero, exact state + vista + priorizar dentro del límite | P0 | alto/medio |
| Geometría | texto + master/reverse, set vacío y sweep | mejorar atlas verificado y anclas de posiciones. Usar set existente. | P0 placas/QC, P1 atlas | alto/bajo–medio |
| QC | aprobación manual y linter | checklist sistemática, auditor VLM estructurado opcional | P0 manual, P1 VLM | alto/medio |
| Router imagen | modelo seleccionable; compilador de plano scenecraft; refsField | política por tarea/semántica, selección editable y presupuesto. Revisar defaults reales. | P1 | medio/bajo |
| Ficha dental | código cierra labios; biblia recomienda boca abierta si dientes importan | toggle de referencia dental; prueba A/B | P1 | medio/bajo |
| Regeneración selectiva | historial plano; editOf; attach reemplaza ref | fingerprint semántico, detectar stale por dependencia, nueva generación tras aprobación | P1 | alto/medio |
| Workflow un clic | generación por slot, estimación, asistente y quote | plan de pasos con coste, usuario confirma cada nueva generación o lote aprobado explícitamente según regla acordada | P1 | alto/medio |
| Escala | JSON y polling | evitar cola/DB hoy. Añadir locking por job/idempotencia si hay doble polling, después interfaz repositorio si se escala | P2, salvo bug real | medio/medio |
| 3D | no hay geometría determinista | proxy 3D persistente y export de placas por cámara; opcional Blender/MCP | P2 | alto/alto |
| Continuidad temporal | clips y cortes, voz y first frame | QC por corte y transición, muestreo ffmpeg; plan de cortes tipado | P2 excepto demo 1–2 clips | alto/medio |

## Decisiones arquitectónicas propuestas (no aprobadas)
ADR-01: no reescribir Proyecto/Asset/Shot ni añadir otro store. Extender IDs y referencias, migrar hacia snapshots derivados. ADR-02: priorizar anclas aprobadas originales, mantener variantes; jamás sobrescribir el master automáticamente con un recorte generado. ADR-03: escoger proveedor por capacidad, no tratar conditioning de estilo como edición de identidad. ADR-04: no hacer que un juez visual decida verdad narrativa ni gaste por su cuenta. ADR-05: plugins son adaptadores de capacidades (providers, SpatialProvider opcional), no contenedores obligatorios de cada paper. ADR-06: skills originales read-only; nuevos borradores se registran como conocimiento complementario, no reemplazan la lógica determinista. ADR-07: una fuente de verdad: Project+Asset+eventos, snapshots y prompts son derivados trazables.

## Qué NO construir antes del 24/12
Motor 3D completo, Gaussian splatting como requisito, agentes autónomos por departamento, vector DB, microservicios, colas distribuidas, fine-tuning, generación de vídeo largo, plugin marketplace ni UI nueva. 
