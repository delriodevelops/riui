# Auditoría actual — RIUI

Fuente: main, árbol Git 9d02f5633ebac448bbb9f60b11b32a75523217d4. Evidencia por rutas y símbolos, no una certificación de funcionamiento. Los enlaces se pueden consultar en [el repositorio](https://github.com/delriodevelops/riui/tree/main).

## Arquitectura comprobada
| Capa | Evidencia | Estado |
|---|---|---|
| Producto | AGENTS.md §§1–3, docs/VISION.md | Harness con recomendaciones, control avanzado plegado, BYOK, transparencia de coste. |
| Dominio | src/lib/domain/types.ts, Project, Asset, AssetRef, Shot, Generation | IDs, biblioteca global reutilizable, estados textuales, referencias por rol, mapas libres, luz por estado, versiones de planos y clips. |
| Persistencia | src/lib/store/store.ts | JSON por proyecto y biblioteca, media en disco e índice; escrituras serializadas. No base SQL. |
| Intake | src/lib/intake/intake.ts (Plan, ingestión estructurada) | LLM con herramientas y esquema Zod; extrae/reparte historia, assets, recursos y planos. El esquema inspeccionado no es aún un grafo de continuidad temporal. |
| Compilación | src/lib/prompting/index.ts, buildContext, compileShotImage, compileShotSetImage, compileShotVideo | Funciones puras con preview y generación compartidos; resuelve menciones, estado anterior y referencias. |
| Referencias | src/lib/prompting/context.ts, shotRefs | Base de edición o set primero; personajes sheet o face+outfit, plancha adecuada, props, estilo y extras. Scope explicita qué controla cada imagen. |
| Personajes | src/lib/prompting/castkit.ts, assets.ts, src/components/asset-editor.tsx | Cara → outfit → sheet de tres paneles, frente sin cabeza, espalda y cara frontal grande, gris neutro. El vestido inicial sí tiene cabeza; el panel del sheet no. |
| Localizaciones | src/lib/prompting/scenecraft.ts, light.ts, sweep.ts; src/lib/generation/sweep.ts | Master/reverse, relight de estado, set vacío por cámara, vídeo de barrido, extracción de vistas y marcas manuales. |
| Raccord | Shot.propStates, Shot.endStates; prompting/index.ts inheritPlaces | Herencia del plano inmediatamente anterior si no hay override textual. No conserva por sí sola el último estado conocido anterior a ese plano. |
| QC | Shot.approved, keyframeVersions; prompting/lint.ts; docs/PRODUCTION_BIBLE.md §7 | Aprobación humana, reglas de texto/contrato; no se encontró un auditor visual automatizado sistemático en el flujo revisado. |
| Modelos | providers/catalog.ts, types.ts, registry.ts, krea.ts; llm/providers.ts | Adaptadores Krea/mock y voz; LLM desacoplado. Los catálogos expresan límites y semánticas distintas. |
| Coste | generation/estimate.ts, budget.ts, mcp/generate.ts | Estimaciones por recurso, balances, quote_generation → generate con autorización; no lanzar cobros ocultos. |
| Generación | generation/service.ts (startShotGeneration, startAssetGeneration, pollGeneration, attach, useVersion) | Async con polling del cliente, jobs persistidos. Historial de imágenes/vídeos. Al adjuntar una ref, reemplaza la entrada de igual rol/vista/luz. |
| Voz/vídeo | generation/voice.ts, prompting/video.ts, voicesheet.ts; Cut[] | FFmpeg vídeo negro + audio y voz animada; compiladores específicos, clips con cortes opcionales, first frame opcional. |
| Entrega | src/app/p/[id]/print/page.tsx, generation/export.ts, demo/README.md | Storyboard imprimible y export MP4, demo precargada. |
| Conocimiento | skills/README.md, assistant/knowledge.ts, docs/PRODUCTION_BIBLE.md, docs/research/prompt-sampling/patterns.md | Skills originales intactas, compiladores, asistente y linter. Investigación documenta 1.507 generaciones de nueve proyectos; fuente primaria de esa investigación no está incluida íntegra en árbol. |

## Brechas concretas observadas
1. **Estado textual y efímero.** inheritPlaces copia endStates del plano anterior. Si el prop no sale durante dos planos, omitirlo no debe restaurarlo. La ausencia de información no equivale a desaparición ni a restauración.
2. **Identidad vs. estado.** AssetRef tiene propiedades view/light, pero no versión, parent, appearanceId, estado narrativo ni aprobación propia. La biblioteca compartida puede contaminar otros proyectos si se reemplaza una chaqueta globalmente. Asset.description y handle pueden incluir vestuario viejo; no concatenarlo con el nuevo sin resolver conflicto.
3. **Espacio.** Bible.geography es texto; Shot.camera y lens también. plateFor reduce a master/reverse, con fallback a master si falta reverse. Las vistas del sweep son recursos @ con angle; no hay una selección general de vista por cámara calibrada. compileShotSet usa master/reverse. El barrido no es geometría 3D.
4. **Presupuesto de refs.** shotRefs ordena; lint avisa exceso. El adaptador/catálogo limita los inputs. Elegir y podar antes de numerar los scopes, nunca dejar texto que refiera una imagen no enviada. Verificar los comportamientos de videoRefs por modelo.
5. **Capacidades.** Krea Seedream 5 Pro/5.5 usa style_images según catálogo/adaptador, no necesariamente conditioning fuerte de identidad. Elegir por semántica real del endpoint. Imagen usa scenecraft para planos incluso cambiando modelId; vídeo ya cambia compilador por skill. No afirmar que todos los modelos de imagen tienen un compilador dedicado. 
6. **Truco dental pendiente.** compileFaceLock y compileSheet dicen literalmente lips closed. Biblia §9 sí documenta boca un poco abierta si importan los dientes. Introducir opción explícita para la referencia facial/hoja, no cambiar reglas de boca cerrada en vídeo sin diálogo.
7. **Validez vs. frescura.** El flag approved por sí solo no prueba que el frame siga usando el estado/refs vigentes tras un cambio. PATCH de plano hace Object.assign y syncCutsDuration; proponer huella y estado stale en lugar de destruir versiones.
8. **Set y versiones.** El set fija cámara/espacio visual, pero puede introducir objetos que reaparecen incorrectamente o no tener luz/posición correctas. Separar atrezo estructural de objetos móviles; auditar el set antes de reutilizarlo. 
9. **Orquestación por un clic.** Hay generación por slot, estimación de faltantes y herramientas. No se verificó un DAG transaccional cara→vestuario→sheet con una aprobación agregada. No rehacer el stack, ampliar el flujo existente.
10. **Asistente no equivale a agente autónomo de pago.** Mantener ley 5 también en QC/reintentos. Un sistema de varias funciones no necesita docenas de agentes LLM ni un servicio separado.

## Prueba Pryxon
Los cinco mínimos tienen código relacionado: extracción (intake), refs (assets), planificación (Shot), imágenes condicionadas (compilers/service), storyboard (Studio). La equivalencia con el guion oficial y la calidad de las seis imágenes reales quedan abiertas. 
seed/el-anden/project.json contiene seis planos y un guion Elena/Tomás; seed/el-anden-nuevo/project.json contiene seis bloques, Vera/Nora, uno tiene 3 cortes. Ambos describen estados; la nueva producción declara clips y barrido pendientes en su README. HANAMI es otra demo. No presentar seis bloques de vídeo con subcortes como sustituto del storyboard solicitado. El original del reclutador falta.
