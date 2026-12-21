# Product design & UX — RIUI
Propuesta de evolución sobre la interfaz real, no rediseño ni implementación. Fecha 19/12/2026. UI en español, código, prompts y nuevas skills en inglés. Mantener la constitución AGENTS.md: navegación + lienzo + inspector + timeline, controls avanzados plegados, accesibilidad, tokens existentes y no gastar sin confirmación.

## Resultado de producto
Un director sabe qué plano necesita, qué debe permanecer y qué quiere cambiar. No debería aprender qué modelo genera una chaqueta, qué referencia lleva la cara o cómo serializar la voz. RIUI absorbe esa complejidad por defecto, sin retirar control profesional. Medir calidad audiovisual y acciones necesarias, no número de parámetros disponibles.

## Flujo 1: guion → storyboard oficial
**Pantallas actuales:** `src/components/intake.tsx`, `src/app/p/[id]/page.tsx`, `src/app/p/[id]/guion/page.tsx`, `src/components/pipeline.ts`, `src/components/budget-card.tsx`.
- Importar guion original. Mostrar «Lo que he entendido» existente con personajes, lugar, objetos y acciones. En una edición larga conservar el texto original y una propuesta de desglose por separado.
- Mostrar planificación 4–6 planos, una línea legible por plano, miniaturas si existe material, personajes y localización. Usuario revisa o modifica títulos, intención y tiempos. Si el desglose es ambiguo, preguntar sólo por lo que altera resultados.
- Acción principal: «Preparar storyboard». No lanza pago: calcula dependencias/ref slots que faltan, modelos recomendados y costes. Reutiliza `todos`, `pipeline` y `ProjectEstimate`. 
- Resumen «2 personajes · 1 lugar · 3 objetos · 6 planos», estado de cada etapa, coste máximo conocido + partidas desconocidas, pasos que requieren decisión. No mostrar un porcentaje inventado.
- Acción siguiente «Confirmar generación» para el paso o grupo cuyo alcance/presupuesto se ha aceptado explícitamente. Si una nueva generación/reintento no estaba incluido, nueva confirmación; si cambia la configuración, invalidar quote. Esto amplía la confirmación existente de fotogramas/vídeos en Inicio, no otra cola.
- La interfaz queda usable mientras se genera; progreso por etapa, resultado provisional, error y «Reintentar» con coste actualizado; recuperar trabajo tras recarga.
- Tras generar, navegar a Planos mostrando los resultados. El usuario revisa discrepancias y exporta storyboard, sin necesidad de vídeo. Extras/estrategia multiplano en separado para no alterar la evaluación.

## Flujo 2: crear un personaje con un botón
**Pantallas actuales:** `src/app/p/[id]/assets/page.tsx`, `src/components/asset-editor.tsx` (AssetEditor, Slot, GenerateRef, VoiceCard), `src/components/project-context.tsx`.
- Un formulario corto: nombre, descripción visual, vestuario y voz si habla. Extraer del guion, editable. Mostrar una foto de identidad y una ficha en cuanto estén disponibles. 
- CTA «Preparar personaje» (o «Completar referencias» cuando hay material). Estado visible de cara → vestuario → hoja; calcular DAG a partir de referencias existentes. Ejemplo: cara Nano Banana, outfit Seedream para material/estética si su endpoint/condicionamiento encaja, composición final Nano Banana con el face lock. Enviar al modelo sólo sus roles y requisitos.
- Confirmar presupuesto antes de pagar. Si se permite una autorización agregada, listar número exacto de pasos/intentos incluidos, modelos y tope, detener ante imprevistos o aprobación de referencia necesaria. En la primera versión, confirmaciones por etapa existentes. 
- La tarjeta puede resumir «Identidad fijada · vestuario pendiente». Debajo, previsualización visual por slot; usuario puede subir sus propias referencias, conservar una cara y rehacer sólo outfit. No sustituir automáticamente una referencia aprobada. 
- La ficha de personaje conserva frente sin cabeza, espalda y cara frontal grande, fondo gris neutro. Mostrar función de cada ref («Identidad», «Vestuario», «Hoja combinada»). No hace falta mostrar el texto del prompt hasta que se despliegue. 
- Política dental: «Mostrar dentadura en la referencia» en *Detalles avanzados*, con default conservador actual hasta validar A/B; si personaje habla/sonríe y se prevé ver dientes, sugerirlo automáticamente. Cuando esté validado por endpoint, el sistema puede activar la política según la necesidad sin obligar al usuario a saber el truco. No afectar a los planos en silencio.
- Voz: mantener VoiceCard existente; «Preparar voz» sólo si el guion tiene diálogo. Vista muestra clip y MP4 guía cuando existan; la normalización se hace detrás, con motivo visible avanzado. Mantener hoja animada y audio exacto de cada frase.
- Para cambiar ropa o condición: el usuario elige «Crear variante», describe diferencia («mojada», «chaqueta abierta», «rasguño») y confirma en qué momento ocurre. Crear variante project-local con preview de las partes protegidas. Nunca sobrescribir la identidad. Estado «requiere aprobación» mientras no se valide.
- Dependencias visibles: «Usado en 3 planos», «Cambiar aquí afecta a los planos 2–4». Ver lista antes de aplicar; mark stale, no regenerar sin aprobación.

```text
PERSONAJE  · Nora
[Imagen cara]     [Hoja de personaje]
Identidad fijada   Pendiente
Vestuario: chaqueta ocre, botas negras
[Completar referencias]  [Subir material]
▸ Estado y variantes (original / mojada)
▸ Voz (si habla)
▸ Referencias y modelos   ▸ Detalles avanzados
```
El botón prepara trabajo/cotización, no equivale a prometer generación automática ilimitada.

## Flujo 3: descripción breve → estructura → prompt
**Pantalla:** `src/components/storyboard.tsx`, Inspector, PromptDetail, Canvas, Timeline; `src/lib/prompting/index.ts`, `project-context.tsx`.
La interfaz ya posee campos de acción, cámara, tamaños, posiciones, diálogo, prompt e inspección de refs. El cambio principal es priorizar lectura.
- **Intención**: descripción corta escrita en el idioma del usuario (no LLM necesario si existe descripción útil). Editable sin abrir prompt. Ejemplo «Nora le arranca una sonrisa a su hermana mientras recibe la grabadora».
- **Interpretación estructurada**: quién, dónde, acción visible, tamaño, cámara, ángulo, estado antes/después, luz y objetos; derivar desde los datos existentes. Mostrar valores compactos, editar sólo cuando se necesita.
- **Prompt compilado**: generado/recompilado por el motor existente en inglés; sección avanzada con modelo, lista real de refs ordenada y su función, linter y prompt exacto copiable. El texto creativo no es el prompt final.
- CTA «Preparar plano» o «Preparar prompt» para completar información y recompilar sin generación de imagen/vídeo. Si un LLM interpreta lenguaje libre, validar propuesta y avisar de su posible coste según política; compilación determinista local no llama al modelo. Mantener «Generar»/«Animar» para la acción de pago separada.
- Si se edita el prompt manualmente, mostrar «Override manual — no modifica la intención», ofrecer volver a compilado o trasladar cambios al dominio con propuesta y confirmación; conservar trace de override. No deducir automáticamente que un cambio libre de prompt cambia el guion.
- Si se regenera, no sobrescribir la versión aprobada sin elección humana; mostrar versiones en Canvas.

```text
NAVEGACIÓN       LIENZO (plano seleccionado)                  INSPECTOR
Inicio          ┌─────────────────────────────────────┐     Plano 03 · El traspaso
Guion           │           KEYFRAME                  │     [Descripción breve editable]
Recursos        │   imagen real, sin overlays invasivos│     Nora recibe la grabadora.
Planos          └─────────────────────────────────────┘     PM · Nora + Vera · Amanecer
Montaje          Set | Fotograma | Clip                      [Preparar plano]
                  [Anterior] [Aprobar] [Siguiente]          Continuidad: revisar 1
                                                                ▸ Puesta en escena
TIMELINE       [01 ✓] [02 ✓] [03 !] [04 pendiente]           ▸ Estado y referencias
                                                                ▸ Prompt técnico
                                                           [Generar · coste]
```
Conservar tipografía, colores y componentes actuales; no copiar la interfaz propietaria de otra aplicación. En pantalla pequeña, inspector como panel plegable y timeline horizontal; sin hacer una segunda navegación.

## Flujo 4: localización y continuidad espacial
**Pantallas:** AssetEditor/SweepCard, recursos, storyboard Inspector.
- Vista de lugar: plancha base, reverso y ángulos verificados con orientación sencilla respecto a anclas del lugar. Ej. «Desde la puerta hacia la ventana». No presentar una vista generativa como mapa métrico 3D.
- Miniaturas de vistas; cada una tiene luz/estado, origen y estado pendiente/verificada. Si el barrido tiene ángulos dudosos, pedir elegir frame real; no vender 360° cuando el vídeo sólo giró 180°.
- Al preparar un plano, el usuario ve recomendación «Usar contraplano aprobado» o «Falta vista desde la ventana» y puede elegir otro ángulo. Set vacío recomendado si escala/posición/composición importan, no obligado para todos.
- Un mapa 2D opcional posterior con muebles/puertas fijos y anclas de posiciones. Drag en world-space sólo cuando haya datos; preservar coordenadas y eje al cambiar cámara. No pedir al usuario editar coordenadas en lenguaje técnico. 
- Cambio de luz o disposición: crear variante desde base, mantener geometría y condición. Diferenciar posiciones de objetos móviles de estructura fija de habitación.
- En Inspector, «Dónde está cada cosa» existente evoluciona hacia una vista Antes → Acción → Después; validar silenciosamente persistencia; si hay conflicto, explicar en lenguaje creativo: «La grabadora seguía con Nora; aquí aparece de pronto con Vera». Ofrecer revisar o justificar el cambio, no generar una nueva historia.

## Flujo 5: QC y reparación
**Pantallas:** Canvas/Inspector/Timeline, versions, print. 
No mostrar un único score opaco de IA.
- Timeline muestra estado consistente: pendiente, generando, revisar, aprobado o desactualizado. Icono + texto accesible, no depender sólo del color.
- En Canvas: imagen principal, selector opcional «Comparar con referencia» (cara/vestuario/lugar/estado) y comparación de dos versiones mediante lado a lado o toggle; mostrar el detalle afectado, no reducir todas las imágenes a thumbnails.
- Inspector: «Continuidad: 1 por revisar», lista de checks (identidad, vestuario, lugar, luz, objeto/estado, posición). No-visible y unknown se diferencian de aprobado. Una revisión automática no sustituye al director.
- Acciones: «Ver problema» → «Proponer corrección» → previsualizar cambio en datos/referencias y presupuesto → «Regenerar plano» tras aceptación. Mantener el resto protegido; marcar dependientes desactualizados. Permitir aceptar con observación si requisito creativo voluntario.
- La aprobación queda asociada al generationId y snapshot. Al cambiar una referencia relevante, mostrar «Versiones conservadas · 2 planos desactualizados», no borrar archivos. 
- Exportar storyboard en orden con título, descripción corta y número de plano. Opción de mostrar estado/coste en export técnico; cliente recibe limpio. QC no debe llenar la lámina final de avisos sin petición.

## Flujo 6: generación de vídeo y estrategias
**Pantallas:** Studio/Inspector/PromptDetail, Inicio y Montaje.
- Mantener «desde fotograma aprobado» como recomendación para control exacto (ley 6). Alternativa «Secuencia desde referencias» para actuación/ritmo y multicorte; explicar riesgo en una línea y conservar ambas opciones dentro del mismo producto, no dos demos completas.
- Si el keyframe está defectuoso, proponer corregir primero. En modo refs-only, revisar continuidad de cámara, posición final, diálogo y vestuario; no prometer que el vídeo mantiene todo.
- Un resumen de clip dice qué movimientos y cortes incluye; detalle cronometrado desplegado. Respetar límites del proveedor. 
- Voz y audio se adjuntan con el formato y orden de referencia que corresponda a ese endpoint; no pedir al usuario que convierta manualmente MP3 a MP4. 
- Montaje recibe clips aprobados, permite recortes, reordenación editorial y export. El orden de montaje no reescribe el mundo narrativo.

## Modelos y accesibilidad
Recomendación de modelo visible con explicación corta sólo cuando ayuda («mejor preservación de identidad», «mayor detalle de tejidos», «no admite la referencia necesaria»); selector avanzado con coste y capacidades, no tabla gigante en cada plano. No afirmar prestaciones no validadas. Mantener proveedores intercambiables por debajo.
Sigue AGENTS.md: UI española, contraste ≥4,5:1, focus visible, navegación teclado, títulos y labels reales, sin modales anidados. Usar estados existentes de loading/error; si el precio es desconocido, decirlo y requerir revisión. No ocultar la confirmación para aparentar one-click.

## Plan de UX incremental
| Prioridad | Cambio | Archivos objetivo | Acceptance criteria |
|---|---|---|---|
| P0 | Intención legible + preview local + prompt avanzado | storyboard.tsx: Inspector/PromptDetail | El usuario puede leer y editar qué sucede sin ver el prompt; preview/quote/generate coinciden. |
| P0 | QC mínimo y estados claros | storyboard.tsx: Canvas/Timeline/Inspector | 6 planos inspeccionables; checks críticos y aprobación humana visibles; sin puntuación engañosa. |
| P0 | Entrega limpia del guion oficial | print/page.tsx, Inicio | 4–6 stills en orden con acción breve; sin mezclar HANAMI ni mock con resultados reales. |
| P1 | Completar personaje con plan + quote | asset-editor.tsx, generation/estimate.ts | Reusa slots válidos; deps cara→outfit→sheet; pausa segura en fallo y no borra aprobados. |
| P1 | Variantes y panel de impacto | asset-editor.tsx, resources, storyboard.tsx | Cambia sólo estado narrativo elegido; planos afectados marcados, sin gastar ni borrar. |
| P1 | Antes/Después + vista validada de lugar | storyboard.tsx Inspector, SweepCard | Al transferir prop, el usuario entiende quién lo tiene sin ver JSON; vuelve a lugar con la vista correcta o warning. |
| P1 | Router auto y comparación de versiones | Inspector/GenerateRef, Canvas | Recomendación con motivo y posibilidad de override; comparación del resultado sin salir del proyecto. |
| P2 | Mapa de planta, cámara espacial, VLM QC refinado | nuevo componente y SpatialProvider | Control de blocking y vistas sin prometer precisión de mapas 2D; audit reproducible. |

## Validación de UX
Probar con 2 perfiles: director/creativo sin experiencia IA y usuario experto. Tareas: importar guion original, generar personaje, entender/editar descripción, corregir referencia y rehacer un plano, exportar. Medir acciones, tiempo activo (separado de espera API), errores, prompts avanzados abiertos, comprensión del coste, y calidad final (ver BENCHMARKS). Con uno o dos evaluadores sólo son observaciones cualitativas; no inventar resultados.
