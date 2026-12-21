# Skills

Las skills son guías de prompting originales, más una de dirección para Nano Banana Pro. Son la base del oficio de RIUI y se usan de dos maneras:

1. **El motor de prompts** (`src/lib/prompting/`) implementa sus reglas como código: compone los prompts con la estructura, el orden y los bloques que dicta cada skill.
2. **El asistente** las carga como conocimiento (`src/lib/assistant/knowledge.ts`) para analizar guiones, proponer planos y explicar sus decisiones con el mismo criterio.

**Las skills se copian tal cual, sin editarlas.** Si hace falta adaptar una regla a la app, la adaptación se escribe en [`docs/PRODUCTION_BIBLE.md`](../docs/PRODUCTION_BIBLE.md) y en el código, nunca en la skill. Así se puede actualizar una skill sustituyendo su carpeta.

| Skill | Para qué | Dónde la usa la app |
|---|---|---|
| [castkit-v1](castkit-v1/SKILL.md) | Personajes: face lock, añadidos, vestuario y hoja de 3 paneles sobre gris al 18 % | `prompting/castkit.ts`: referencias de los assets de tipo personaje |
| [scenecraft-v1](scenecraft-v1/SKILL.md) | Localizaciones (planchas A/B/C/D), planos con referencias y ediciones *Target / Change / Protected* | `prompting/scenecraft.ts`: planchas, atrezo y **fotogramas de plano** |
| [banana-pro-director-30](banana-pro-director-30/SKILL.md) | Dirección para Nano Banana Pro | Matices del prompt de imagen cuando el modelo es de la familia Nano Banana |
| [shotcaller-v2](shotcaller-v2/SKILL.md) | Prompts para Seedance 2.0 / 2.5: espina de 16 apartados, CRITICAL, handles de Elements | `prompting/shotcaller.ts`: vídeo con Seedance |
| [happydirector-v1](happydirector-v1/SKILL.md) | Prompts para HappyWan: ocho pasadas, LOCKS, bloque «IF ANY…», límite de 20.000 caracteres | `prompting/happydirector.ts`: vídeo con HappyWan |
| [voicesheet-v1](voicesheet-v1/SKILL.md) | Referencia de vídeo con voz (pangrama + ElevenLabs + vídeo negro) | `src/lib/generation/voice.ts` (clip, vídeo de voz y frases) + `src/lib/prompting/voicesheet.ts` (hoja de voz animada, etapa 7) + compiladores de vídeo (diálogo) |
| [magicut-v1](magicut-v1/SKILL.md) | Prompts para MAGI-2 | `src/lib/prompting/video.ts` → `compileMagicut` (MAGI-2) |
| [motiondojo-v1](motiondojo-v1/SKILL.md) | Coreografía de movimiento (Genjutsu) | Conocimiento del asistente |
| [story-bible-builder](story-bible-builder/SKILL.md) | Biblia de historia y entrevista de personajes | Conocimiento del asistente al analizar el guion |

## Investigación aplicada

El asistente puede consultar las cinco guías originales de RIUI en inglés. La planificación de continuidad y la resolución de referencias tienen sus comprobaciones en dominio y prompting.

- [Continuity planning](riui-continuity-planning/SKILL.md) y [spatial continuity](riui-spatial-continuity/SKILL.md).
- [Asset memory](riui-asset-memory/SKILL.md) y [reference routing](riui-reference-routing/SKILL.md).
- [Visual QC](riui-visual-qc/SKILL.md).

Las guías de integración, experiencia de producto y evaluación viven en [las skills de desarrollo](../.agents/skills). El [plan de fases](../docs/RIUI_ROADMAP.md) documenta cuándo se aplica cada técnica.

## Añadir o actualizar una skill

1. **Copiar la carpeta aquí,** con su `SKILL.md` y los archivos que la acompañen.
2. **Registrarla** en `src/lib/assistant/knowledge.ts` para que la use el asistente.
3. **Si gobierna un modelo,** crear o ajustar su compilador en `src/lib/prompting/` y enlazarlo desde el catálogo de modelos (`src/lib/providers/catalog.ts`, campo `skill`).
4. **Pasar sus reglas comprobables al linter** (`src/lib/prompting/lint.ts`) y anotar su origen en la biblia de producción.
