# Showcase 3D · Las cuatro puertas

Proyecto independiente para enseñar el flujo completo en RIUI: **descripción → escena 3D con objetos reales → guía visual del 3D → vídeo**, con un único plano continuo de 10 s que atraviesa cuatro localizaciones distintas a través de puertas abiertas.

## Cargar el proyecto

```bash
npm run seed:showcase            # crea el proyecto si no existe
npm run seed:showcase -- --force # lo recrea desde cero
```

El script es local y gratuito: no llama a ningún modelo de pago. Usa el mismo constructor determinista (`src/lib/domain/scene-recipe.ts`) que la herramienta del asistente.

Proyecto creado en este equipo: **SHOWCASE 3D · Las cuatro puertas** → `/p/prj_072e6146b8fa/storyboard?shot=shot_886e63065744` (los ids cambian si se recrea con `--force`).

## Qué contiene

- **4 lugares** (`asset.kind = location`), cada uno con su propio plano espacial lleno de geometría 3D diseñada:
  1. **Estación** — andén, columnas de hierro, bancos, maletas, reloj colgado, lámpara y puerta abierta.
  2. **Invernadero** — árboles con copa, jardineras, flores, banco, regadera y puerta abierta.
  3. **Cine** — pantalla, filas de butacas, cortinas, proyector, palomitas y puerta abierta.
  4. **Azotea** — parapetos, barandillas, depósito de agua, antena con baliza, banco y puerta de salida.
- **Objetos 3D de verdad**, no solo pines: primitivas `box`, `plane`, `cylinder`, `sphere` y `cone` con color, etiqueta y procedencia `manual / unverified` (set diseñado, nunca presentado como reconstrucción fotogramétrica). Se ven en el visor Three.js de cada lugar y en la **Escena 3D del plano**.
- **8 props** como assets (`bench`, `suitcase`, `tree`, `watering can`, `screen`, `chair`, `water tank`, `lamp`), un personaje protagonista (`La viajera`, handle `the traveller`) y la biblia/guion listos para compilar prompts.
- **Un solo plano continuo de 10 s** (`Las cuatro puertas`) con:
  - `locationJourney` con las 4 localizaciones y sus offsets en metros;
  - recorrido de cámara por las 4 puertas (claves en segundos de 0 a 10, 30 mm);
  - bloqueo inicial y final del protagonista y estados de cada lugar;
  - `fromKeyframe: false` para que el vídeo se apoye en las referencias y en la guía 3D, no en un fotograma fijo.
- **Recurso de guía espacial 3D al día** (`Guía espacial · Las cuatro puertas · encuadre`), renderizado en el servidor desde la escena (PNG 1280 × ancho, sin navegador ni WebGL) y guardado con el mismo fingerprint que usa la app: se adjunta automáticamente a los modelos de imagen/vídeo que admiten referencias de contenido mientras siga fresco, y caduca solo si cambian escena, cámara, bloqueo o luz.
- **Fotos reales adjuntas** en `seed/showcase/refs/`: planchas de Estación, Invernadero, Cine y Azotea; referencias de objeto de Bench, Suitcase, Tree, Watering can, Screen, Chair, Water tank y Lamp; y hoja/cara/vestuario de la viajera. El seed las copia como recursos del proyecto y las enlaza a cada asset; el fotograma del plano solo se adjunta si se deja `seed/showcase/keyframe.*`.
- **Recorrido fotorrealista de 10 s** (`seed/showcase/media/walkthrough-color.mp4`) y **mapa de profundidad real** (`walkthrough-depth.mp4`), renderizados en Blender a partir de las fotos reales y sus nubes de puntos Pi3X: cuatro salas con materiales y luz de la foto, cámara que entra, gira para enseñar cada sala y cruza una puerta temática inesperada; la viajera es un recorte humano real con alfa, no un bloque. Se adjuntan al proyecto como clip del plano y recurso de referencia de movimiento; el fotograma (`keyframe.png`) se extrae del vídeo. Script: `scripts/aha_photo_walkthrough.py` (sin Codex ni modelos de pago).

## Pipeline que demuestra

1. **Asistente → escena 3D sin tecnicismos.** El usuario pide en lenguaje natural un recorrido por estancias/puertas. El asistente llama a `create_walkthrough_scene` con el brief (estancias, tema, props, personaje, duración). El constructor calcula metros, geometría, puertas, paleta, cámara, bloqueo, `locationJourney`, biblia, guion y recursos; la acción es rutina y se aplica y verifica en el mismo turno.
2. **Guía visual del 3D.** El asistente llama a `render_spatial_guide` para el plano recién creado; el servidor proyecta la escena 3D (faces con recorte cercano, orden por profundidad y figura del bloqueo) a SVG y lo guarda como PNG con `spatialGuidance`. La app lo adjunta al compilar imagen o vídeo con modelos compatibles.
3. **Imagen/vídeo → 3D opcional (AHA-3D).** Para pasar una imagen o vídeo real de un lugar a 3D está `reconstruct_location_3d` (AHA-3D real por puente HTTP o su simulación) y la sección correspondiente en la ficha del lugar (`docs/AHA3D_INTEGRATION.md`).
4. **Vídeo desde el 3D.** En el plano, `fromKeyframe: false` y la guía 3D fresca entran como `spatial-guide` en el prompt de vídeo; el usuario decide cuándo gastar. No se ha ejecutado ninguna generación de pago para este showcase.

## Código nuevo o ampliado

- `src/lib/domain/scene-recipe.ts`: constructor determinista del recorrido y materialización en assets/escena/plano.
- `src/lib/domain/spatial-guide-render.ts`: render perspectiva SVG puro (sin WebGL).
- `src/lib/domain/spatial-scene.ts`: `journeySceneForShot` combina varias escenas con offset/rotación; `resolveShotSpatial` y `resolveEffectiveSpatial` lo usan.
- Primitivas nuevas `cylinder`, `sphere`, `cone` y campo `color` en tipos, schemas, validación, SVG de planta y visor Three.js.
- `Shot.locationJourney` en tipos, esquemas HTTP, `ShotInput` del asistente y resumen de `get_project`.
- Generación: `renderSpatialGuideResource` (guía 3D en servidor) y `reconstructLocation` (AHA-3D/mock ya existente).
- Asistente: herramientas `create_walkthrough_scene`, `render_spatial_guide` y `reconstruct_location_3d`, con instrucciones en el prompt de sistema.
- Script: `scripts/seed-showcase.ts` y `npm run seed:showcase`.

## Límites

- La geometría del showcase es un **set diseñado** (procedencia `manual`, confianza `unverified`), no una reconstrucción real; los objetos son formas esquemáticas con color, no mallas fotorrealistas.
- La guía 3D renderizada en servidor es un diagrama de bloqueo esquemático (cajas, cilindros, esferas y conos), no un render fotorrealista; la guía interactiva Three.js sigue disponible en el visor.
- AHA-3D real no se ha ejecutado (requiere Linux/WSL2 + GPU + Blender); su simulación de contrato está integrada y probada.
- No se ha generado vídeo de pago; el plano está listo para generar con el modelo y el "sí" del usuario.
