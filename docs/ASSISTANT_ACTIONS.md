# Acciones verificadas del asistente

El asistente y el servidor MCP editan el proyecto mediante **acciones**. Una acción es algo más que una llamada a una herramienta: es el registro auditable de qué se propuso, qué se escribió, cómo se comprobó y qué quedó afectado.

## Ciclo

1. **Preparar (`proposed`).** La herramienta se ejecuta sobre una copia del proyecto y de la biblioteca. El servidor calcula el antes/después por campo, compila los prompts afectados, busca resultados que quedarían desactualizados y clasifica el riesgo. No se escribe nada del proyecto.
2. **Confirmar (`pending`).** Si el cambio es significativo, solo el usuario puede confirmarlo desde el panel; el modelo no puede darlo por hecho. Un cambio rutinario, de un solo uso y reversible se aplica tras las mismas comprobaciones, pero también deja acción, verificación y deshacer.
3. **Escribir y releer (`executed`).** Antes de escribir se vuelven a comprobar las versiones de las entidades tocadas. Si el usuario u otro cliente cambió esos datos desde la propuesta, la acción falla y no sobrescribe nada.
4. **Verificar (`verified` o `failed`).** El estado se lee del disco y se compara campo a campo con lo prometido. Solo entonces se marca `verified`. Una relectura que no coincide se revierte si es seguro; si no, se informa como cambio parcial, nunca como éxito.

`discarded` y `expired` cierran propuestas que no se aplican. Una propuesta pasa a `expired` si los datos que iba a cambiar cambiaron antes de confirmarla. El historial de estados queda guardado.

Al listar acciones se reconcilian los estados interrumpidos: una acción `pending` o `executed` se relee del disco y pasa a `verified` o `failed`; una propuesta cuyas precondiciones ya no se cumplen caduca. Una edición que no cambia nada se registra como `verified` con `noop: true`: no se escribió nada y no se presenta como un cambio aplicado.

## Historial de turnos

Cada turno del asistente y cada llamada MCP con proyecto se guarda en `data/runs/<projectId>.json` (los 100 más recientes), separado del proyecto y de su `updatedAt`. Un turno conserva la petición, proveedor y modelo, estado (`completed`, `awaiting-confirmation`, `failed`, `limit`), respuesta final, pasos, ejecuciones de herramientas (lectura, mutación, bloqueada o fallida, con resumen y error), contexto consultado, evidencia de skills y acciones vinculadas.

La respuesta de cada turno se contrasta con el estado real de sus acciones. Si el modelo afirma un éxito que ninguna verificación respalda, el servidor sustituye la respuesta y guarda la original en `modelReply`. Un turno sin cambios verificados nunca se presenta como aplicado; uno con trabajo parcial indica qué se verificó, qué queda propuesto y qué falló.

## Evidencia de skills

La evidencia separa tres cosas que no deben confundirse:

- **consultada**: el texto de la skill llegó al modelo (enrutado automático o `read_skill`);
- **relevante**: el enrutado o la validación la eligió para esta tarea, aunque el modelo no la haya leído;
- **enforcedBy**: capas que de verdad comprobaron algo (compilador, linter, validadores del servidor, avisos de edición).

El contexto automático se limita a las skills pertinentes (7.000 caracteres por skill) y `read_skill` devuelve como máximo 40.000; cuando se recorta se indica en la evidencia con caracteres cargados, totales y hash.

## Qué guarda una acción

Cada proyecto guarda sus acciones en `assistantActions` (campo opcional; los proyectos anteriores siguen siendo válidos). Una acción incluye:

- entidad y campo modificados, con valor anterior y nuevo;
- diferencias de los prompts afectados, calculadas compilando antes y después, con extractos acotados, cambios de referencias y cambios en la traza de origen;
- riesgo y motivos concretos (varias entidades, biblioteca compartida, resultados existentes afectados, etc.);
- impacto calculado compilando antes y después, no estimado por el modelo;
- contexto consultado y skills con evidencia separada: consultada, relevante y capas que la aplicaron;
- comprobaciones del compilador y del linter, con su fuente;
- ejecuciones de herramientas correctas y fallidas;
- historial de estados y resultado de la relectura;
- datos suficientes para deshacer solo los campos que tocó la acción.

## Límites deliberados

- `verified` significa que lo escrito persiste y coincide con lo propuesto. No significa que la decisión creativa sea buena ni que un prompt vaya a producir la imagen deseada.
- Las reglas de oficio del linter siguen siendo consejos, no bloqueos, salvo los límites que el proveedor rechazaría. Una regla marcada obliga a confirmar el cambio si es grave, pero no impide que el usuario decida.
- Las skills son contexto. Cargarlas no demuestra que el modelo las haya obedecido; las reglas comprobables viven en el compilador, el linter y los validadores del servidor.
- Una acción nunca lanza una generación de pago. El impacto puede señalar material existente que quedará desactualizado; no lo regenera ni lo aprueba.
- Deshacer es una acción nueva y verificada. Se niega si los mismos campos cambiaron después; nunca pisa ediciones posteriores.
- Las generaciones anteriores sin dependencias registradas tienen procedencia desconocida. El impacto las marca como desconocidas, no como actuales.
- MCP expone el mismo protocolo. Igual que la confirmación de gasto, un cliente externo debe mostrar la propuesta y pedir un «sí» explícito antes de llamar a `apply_action`; el servidor no puede observar esa conversación fuera de RIUI. Las respuestas MCP incluyen `noop`, la relectura con sus comprobaciones y si la acción se puede deshacer.
