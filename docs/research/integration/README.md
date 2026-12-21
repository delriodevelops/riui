# RIUI — plan de integración de investigación y oficio
**19/12/2026 · revisión de solo lectura de delriodevelops/riui, main (árbol Git 9d02f5633ebac448bbb9f60b11b32a75523217d4).**

## Decisión
Conservar el monolito modular de RIUI. No sustituir su compilador ni sus skills originales. Añadir un núcleo pequeño de continuidad determinista, memoria de referencias versionada y evaluación visual. El 3D es una vía de mejora posterior, no un prerrequisito de la entrega.

## Orden de lectura
1. [CURRENT_STATE](docs/CURRENT_STATE.md): inventario y evidencia del código.
2. [RESEARCH_SYNTHESIS](docs/RESEARCH_SYNTHESIS.md): cinco estudios y las prácticas de producción de RIUI.
3. [GAP_ANALYSIS](docs/GAP_ANALYSIS.md): prioridades y decisiones.
4. [ARCHITECTURE](docs/ARCHITECTURE.md): contratos, flujos, migración y UX.
5. [ROADMAP](docs/ROADMAP.md): orden de trabajo, pruebas y definición de terminado.
6. [BENCHMARKS](docs/BENCHMARKS.md): comparación controlada y stress test.
7. [PRODUCT_UX](docs/PRODUCT_UX.md): diseño de interacción por pantalla y flujos sobre UI existente.
8. [TECHNIQUE_COVERAGE](docs/TECHNIQUE_COVERAGE.md): trazabilidad de lo hablado y plan concreto para dental reference.

Las carpetas proposed-runtime-skills (5) y proposed-dev-skills (3, incluida UX) contienen borradores originales, no instalaciones ni cambios en GitHub. Todos los SKILL.md nuevos están en inglés; la documentación y la UI propuesta permanecen en español. Las primeras son guías del asistente de RIUI; las segundas son instrucciones para agentes de desarrollo en el proyecto. Tras aprobación, registrar las primeras en knowledge.ts y las segundas en el mecanismo que use el agente de desarrollo. No editar las skills originales. Las reglas verificables se convierten en código y tests, con su origen en PRODUCTION_BIBLE.md. No se propone un plugin dinámico general.

## Antes de implementar
- Comprobar si el guion recibido de Pryxon coincide literalmente con el guion versionado: no se ha adjuntado el original. EL ANDÉN y HANAMI sirven como ejemplos, no como prueba de cumplimiento.
- Revisar cualquier diferencia entre main y tu working tree local.
- Aprobar el alcance de ROADMAP y el presupuesto de generación. No pasar a producción ni a commits sin autorización.
- Verificar las capacidades reales de cada endpoint, no solo el nombre del modelo.

## Alcance de la auditoría
Se inspeccionó el árbol completo, documentación de arquitectura y los principales archivos de dominio, prompting, generación, providers, intake, UI, tests y seeds. No se ejecutó el proyecto, no se verificó el material audiovisual binario ni se generaron imágenes pagadas. Se leyeron los métodos y resultados de las cinco fuentes únicas de investigación (VideoMemory estaba duplicado). Los benchmarks de los papers no son resultados de RIUI.
