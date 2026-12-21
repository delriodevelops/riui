# Protocolo de evaluación de RIUI (no ejecutado)

## Objetivo
Probar si el sistema produce mejor continuidad y calidad cinematográfica, no más llamadas, prompts más largos o mayor parecido entre fotogramas idénticos. Comparar planes y píxeles por separado.

## Material
A) Guion oficial de Pryxon, inalterado; 4–6 stills.  
B) EL ANDÉN revisado del repo: traspaso de objeto, persona que se mueve, tren, luz y localización. 
C) Stress test inventado separado: una habitación con dos puertas, dos personajes y vaso único; cambia de dueño, se rompe fuera de cámara, corte a otro lugar, vuelve a habitación desde ángulo distinto, sigue roto; uno lleva ropa mojada tras evento. 
D) Stress test negativo puramente de datos: objeto aparece intacto sin reparación, portador duplicado, entidad desconocida, estado futuro recuperado, contraplano inexistente, luz incompatible, ref budget insuficiente, cambio narrativo durante quote.

## Diseño experimental
A: baseline de RIUI actual congelada con refs y settings registradas. B: mismo modelo/backbone, aspect, resolución, guion, planes y semillas cuando API las admita; sólo activar el módulo que se evalúa. Si se cambia modelo, tratarlo como comparación de pipelines, no evidencia causal de una técnica. Mantener el número de intentos y el presupuesto comparable. 
1) Baseline existente (no crear un competidor artificialmente malo) vs estado+refs. 2) Sobre el resultado anterior, set primero vs generación conjunta donde aplique. 3) Con/sin VLM selección si hay presupuesto. 4) Ficha dental o refs separadas vs alternativa, misma escena y referencias. 
Para prueba, 1 intento por plano y variante es una demostración, no significancia estadística; si hay tiempo, 2–3 repeticiones por condición y registrar todas, incluso fallidas. No cherry-pick. Contabilizar coste de refs, sets, QA y fallos, amortización si reutilizables, tiempo de usuario y número de acciones. Congelar a priori las preguntas/checks.

## Métricas y reglas
| Métrica | Cálculo / interpretación |
|---|---|
| Plan correctness | constraints verificadas / constraints aplicables; unknown separado; casos críticos deben ser resueltos o señalados antes de gastar |
| Identidad | cara, pelo y cuerpo comparados con ancla canónica sólo si visibles; 1–5 por juez, identificar fallo más grave |
| Vestuario | diseño/color/material/accesorios vs variante vigente; 1–5 o checks de atributos |
| Lugar | landmark/puerta/ventana/mobiliario/estructura y dirección de cámara; evaluación de cada visible. No penalizar la ausencia por recorte |
| Luz | hora y dirección/temperatura de iluminación congruentes; no confundir look artístico con exposición |
| Props | recuento, identidad, condición/portador/localización cuando visibles |
| Raccord | transiciones antes/después, blocking, mirada/eje, acción causal; excepción de eje motivada no es fallo |
| Realismo/composición | 1–5 humano: integración persona/set, anatomía, bordes, focalización y encuadre |
| Variedad y guion | tipos de plano, acción y semántica del guion, diversidad útil sin premiar monotonía |
| Vídeo | frames inicial/final y alrededor de cortes, identidad/voz/estado/movimiento y consistencia temporal vs plan |
| Eficiencia | coste total conocido + costes desconocidos, tiempo, intentos, intervenciones, coste por frame aprobado |

Status: pass/fail/unknown/not-visible; denominator = pass+fail para checks observables, mostrar coverage=(pass+fail)/todos relevantes excluyendo not-visible y tasa de unknown. No tratar unknown como éxito. Exigir todas las restricciones críticas observables revisadas por humano y ninguna falla crítica sin resolver; no inventar un umbral de similitud mágico. 
Para humanos: ideal dos revisores con orden aleatorio, sin pipeline visible; si sólo Christian revisa, declararlo. VLM opcional con output JSON y evidencia, auditor separado de generación si disponible. Si se usan embeddings, hacerlo por recortes de entidad anclados al master con máscara/pose apropiadas y comparar con humanos, no repetir imágenes casi estáticas para subir el score. CANVAS y VideoMemory tienen métricas distintas; no usar sus cifras como objetivo de RIUI.

## Formato del registro (una fila por intento)
project, scriptVersion, shotId, method, model, provider, config, seed(if supported), beforeStateHash, referencePlan, promptHash, generationId, duration, costEstimate, costObserved, qcByFact, approvals, repairReason, imagePath.

## Tests de dominio/compilador
- Traspaso de grabadora de A→B; ocultarla por dos planos; volver a mostrar con B.
- Prop roto no reaparece intacto sin evento explícito; estado viceversa en flashback sólo si declarado.
- Cambio de estado de ropa no cambia identidad ni otras escenas; correcto parent y scope.
- Luz alternativa selecciona ref de luz correcta; fallback advierte, no miente.
- Master/reverse cambia dirección en pantalla pero no coordenadas del mundo; angle sweep no verificado no se autoselecciona.
- Límite de ref: ninguna mención a slots inexistentes, todas requeridas o issue explícito.
- Cambiar una variante deja otros estados/proyectos intactos; generaciones afectadas stale, historial conservado.
- QC no-visible y unknown no se convierten en pass; no promover copia degradada.
- Dos polling concurrentes no anexan dos archivos (P2); quote no válido si cambió el plan.
- Mock para continuidad/contratos, modelos externos sólo en validación audiovisual de pago confirmada.

## Tabla de entrega (rellenar tras generar)
| Plano | Identidad/vestuario | Lugar/luz | Objetos/posición | Calidad | Intentos/coste | Aprobación |
|---|---|---|---|---|---|---|
| 1 | pendiente | pendiente | pendiente | pendiente | pendiente | pendiente |
| 2 | pendiente | pendiente | pendiente | pendiente | pendiente | pendiente |
| 3 | pendiente | pendiente | pendiente | pendiente | pendiente | pendiente |
| 4 | pendiente | pendiente | pendiente | pendiente | pendiente | pendiente |
| 5 (si aplica) | pendiente | pendiente | pendiente | pendiente | pendiente | pendiente |
| 6 (si aplica) | pendiente | pendiente | pendiente | pendiente | pendiente | pendiente |
