# Investigación aplicada + oficio de RIUI

## Fuentes únicas
- **R1 — CANVAS**, Mondal et al., arXiv:2604.13452v1 (15 abril 2026), §§3–5, tablas 2/4/5, Limitations, algoritmos del apéndice.
- **R2 — VideoMemory**, Zhou et al., arXiv:2601.03655v1 (7 enero 2026), §§3.3–3.4, 4 y tablas 1/3. Los dos archivos adjuntos son idénticos por SHA256.
- **R3 — Cinematic Compiler**, Sagi et al., AACL 2026 demo, pp.17–24, §§3–5, 7: 2026.aacl-demo.3.pdf.
- **R4 — StoryBlender**, Li et al., arXiv:2604.03315v2 (7 octubre 2026), §§3–4 y tabla 1.
- **R5 — MineStudio**, Wang, Smith y Demir, IET Communications 2025, DOI 10.1049/cmu2.12877, §§3–5, 7.1.
- **E1 — oficio existente:** RIUI docs/PRODUCTION_BIBLE.md, §§3–10; skills/README.md; docs/research/prompt-sampling/patterns.md; demo/README.md y seed/el-anden-nuevo/README.md. Evidencia de producción documentada por el proyecto, no reevaluada de forma independiente.
- **E2 — observaciones de Christian:** Nano Banana para cara y síntesis final; Seedream para textura de vestuario; eliminar cabeza de la ref de ropa evita competencia; dientes, gris y vídeo de referencia de voz. Tratar como hipótesis por endpoint, no ley de todo modelo.

## Qué aporta cada paper
| Fuente | Hallazgo | Evidencia reportada | Adaptación incremental |
|---|---|---|---|
| R1 | Planificar apariencia de personajes, temporalidad de objetos y agrupación por lugar antes de renderizar. Recuperar ancla previa o del lugar según continuidad, seleccionar candidatos vía QA, actualizar memoria. | Tabla 4: media de personaje 4,24 vs 2,59 sin ancla canónica. Tabla 5: fondo consecutivo 4,94 vs 2,12 sin reutilización; props 4,73 vs 3,76 sin actualización de estado. Evaluación VLM, no garantía geométrica. | ContinuityPlan + anclas inmutables + resolver por estado, set vacío, QA y elección manual. No generar múltiples candidatos por defecto. |
| R2 | Bancos entidad/atributos/referencia; recuperar estado compatible o generar un nuevo estado con historia previa. | Tabla 3 (8 planos), DINOv2: personaje 0,51→0,65; props 0,43→0,50; fondo 0,28→0,72. No es métrica de exactitud física. | Versiones visuales bajo un Asset.id; búsqueda exacta por estado antes que similitud semántica; reusar estado reentrante; crear variante por edición anclada. |
| R3 | Representación intermedia tipada, propagación de restricciones y detección de conflictos antes del gasto. Editar y regenerar usando ancla cuando falla auditoría. | Propagación textual 100% vs 2,2% directo, 22,8% expansión LLM y 36,5% sin checker. Identidad 0,605→0,714 en comparación con cambio de backbone; control mismo backbone 0,623→0,646, no significativo. El caso externo inicial falló 4/7 antes de corregir. | Usar tipos de RIUI, validar transiciones/refs y detectar incoherencias con evidencia; juzgar píxeles aparte. No prometer que el checker asegura identidad real. |
| R4 | Memoria semántico-espacial, assets canónicos y un motor 3D para posiciones, óptica y validación física. Iteración con VLM o constraints de motor. | Tabla 1: CIDS cross 0,803, recuento 78,16%, rango humano 1,84; prompt alignment de acción 2,629 menor que Qwen-Edit 3,613. Pipeline Blender + MCP, Gemini, Nano Banana, Hunyuan 3D; hasta cinco reflexiones. | Añadir topología y cámaras como datos; futuro proxy 3D/Blender que exporte plates/pose/depth opcionales. No igualar imagen fotorealista con render de previsualización. |
| R5 | Mundo digital separado de actuación, VFX y composición; cámara virtual, reconstrucción y control editorial. | Ejemplos cualitativos de películas y pipeline híbrido; no benchmark controlado comparable a R1–R4. §7.1 describe 8 A100 para entrenamiento inicial y GPU de consumo para inferencia. | Conservar separación entre set y cast; posponer captura/LoRA y reconstrucción, añadir interfaz espacial cuando se valide. |

Los porcentajes del abstract de CANVAS (+21,6% fondo, +9,6% personajes, +7,6% props) son resultados de su protocolo, no una mejora esperada para RIUI. La investigación es en parte preprint y los protocolos/backbones difieren; usar sus mecanismos, no sumar las cifras. La similitud pairwise puede premiar planos casi idénticos; R3 demuestra este problema. 

## Convergencia operativa

| Problema | Regla de sistema (R) | Técnica de producción (E) | Implementación conjunta | Validación |
|---|---|---|---|---|
| Cara y ropa | R1/R2 ancla canónica + appearance states | Face de alta resolución, sheet con frontal sin cabeza, gris, scope por rol, Nano Banana/Seedream | Identidad inmutable + outfit versionado; compilar hoja con ambas refs; no reusar rostro pequeño como autoridad | Cara visible comparada con master, pelo y ropa evaluados separadamente; no contar espalda como fallo de cara |
| Dientes | R1 preservación de atributos | boca ligeramente abierta si interesa dentadura (E1 §9, E2) | Opción dental para referencias, no para personaje silencioso en escena | A/B por modelo, dientes visibles cuando se puedan evaluar; descartar excesos de expresión |
| Estado irreversible | R1/R2 transición y banco | edición Target/Change/Protected de ficha original | ID estable, estado derivado roto/mojado/herido; mantener canonical y parentesco; si no visible no adjuntar | No restauración espontánea, cambios solo cuando el guion lo autoriza |
| Lugar y luz | R1 agrupación/reutilización, R4 espacio | master/reverse, plancha vacía, gris y scopes, relight por edición, sweep | atlas de vistas verificadas, versión de set, luz; selección por cámara y estado, preservar ancla maestra | muebles, puertas, ventanas, orientación y luz; no confundir cambio de cámara con cambio de mundo |
| Colocación y raccord | R3/R4 restricciones y blocking | E1 ejes anclados al lugar, medidas reales, contar props, puertas con bisagras, continuidad de mirada | snapshot antes/después, poses vinculadas a anclas, eje y acciones explícitas | transferencia única de propiedad, posiciones físicamente alcanzables, eje coherente salvo motivación |
| Composición | R1 QA de contenido, R4 staging | set primero, framing/cámara, scopes sin heredar iluminación | selección de modo edit-existing vs empty-set vs refs-only; no enviar extras innecesarios | realismo, integración lumínica, composición, diversidad de planos |
| Vídeo | R2 keyframe→I2V, R5 performance | E1 first frame aprobado por defecto, alternativo multiplano desde refs, MP4 voz, cortes cronometrados | elegir estrategia según riesgo; módulo de estados por shot/cut cuando se requiera; no cambiar specs del vídeo en base a un still malo | revisar cortes y fotogramas, posición final, voz, ritmo |
| Reparación | R3 audit→anchor repair | editar localmente preservando resto; no texto a ciegas | propuesta de cambio estructurado y refs protegidas; nueva versión sin borrar la anterior | coste, mejora del defecto y no regresión |

## Regla de evidencia
Conservar origen, alcance y fecha de cada heurística. Nivel A: constraint lógico o límite proveedor comprobado; B: resultado de paper en su protocolo; C: práctica documentada en RIUI o filmmaker; D: hipótesis a probar. Ningún B/C/D se transforma en garantía global. Un cambio de modelo/versión o endpoint puede invalidar una técnica. El grafo de entidades no necesita un vector DB para 4–6 planos.
