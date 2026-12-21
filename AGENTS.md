# AGENTS.md: la constitución de RIUI

Este archivo lo lee cualquier agente o persona antes de tocar el repositorio. Si algo de lo que vas a hacer contradice este documento, para y pregunta.

**Orden de lectura:**
1. [`docs/VISION.md`](docs/VISION.md): qué es el producto, para quién y con qué principios.
2. [`docs/PRODUCTION_BIBLE.md`](docs/PRODUCTION_BIBLE.md): **lo que funciona** para que la IA genere planos coherentes. Es la base de todo; el código lo aplica.
3. [`skills/README.md`](skills/README.md): las skills de prompting y dónde las usa la app.
4. Este archivo: cómo se trabaja en el código.

---

## 1. Leyes del producto

RIUI es un harness: una forma curada de trabajar con los modelos. Recomienda con fuerza y explica por qué, pero no prohíbe lo que el usuario decide. Las leyes 1–5 son de arquitectura y de dinero y no se negocian en el código. Las 6 y 7 son el camino recomendado: la app avisa cuando alguien se sale de él y le deja hacerlo.

1. **La coherencia manda.** Ninguna función nueva puede empeorar la continuidad entre planos.
2. **El oficio está en el código.** Cada prompt sale de `src/lib/prompting/` y aplica la biblia de producción y las skills. Prohibido escribir prompts a mano dentro de componentes o rutas.
3. **Los datos son la verdad.** Se persisten personajes, lugares, planos, estados y generaciones. El prompt final se guarda en cada generación para poder reproducirla, pero se recompila desde los datos.
4. **Los modelos son intercambiables.**
   - Ningún componente ni ruta conoce un modelo concreto. Todo pasa por el catálogo (`src/lib/providers/catalog.ts`) y por las interfaces de `src/lib/providers/types.ts` y `src/lib/llm/types.ts`.
   - Un modelo nuevo = una entrada en el catálogo (y un adaptador si es de un proveedor nuevo).
5. **Nunca se gasta sin confirmación.** Toda generación de pago muestra antes su coste estimado y la lanza el usuario. El asistente prepara y propone; no genera. Un cliente MCP sí puede generar, pero solo en dos pasos: `quote_generation` (prompt + coste, sin gastar) y `generate` con ese código después del «sí» del usuario; el código caduca, sirve una vez y se rechaza si el plano cambió (`src/lib/mcp/generate.ts`).
6. **Un fotograma fijo por plano, por defecto.** Lo recomendado es animar cada plano desde su fotograma aprobado: así el espacio no cambia entre planos. Quien quiera saltárselo puede: animar sin fotograma (solo con referencias y texto) o escribir una secuencia multiplano en un solo prompt, como se documenta en el muestreo de prompts. La app avisa y explica el riesgo; no lo impide.
7. **Reglas de prompt** (las vigila el linter, `src/lib/prompting/lint.ts`). El linter aconseja; solo impide generar lo que el proveedor rechazaría igualmente (duración fuera de rango, prompt por encima del límite de caracteres):
   - sin nombres de personaje ni edades dentro del prompt;
   - direcciones ancladas al lugar;
   - escala con medidas;
   - recuentos de objetos únicos;
   - nada de gestos finos de dedos;
   - NO ON-SCREEN TEXT siempre;
   - las reglas propias de cada modelo (sin niebla ni bloque de negativos en Seedance; bloque «IF ANY…» y límite de 20.000 caracteres en HappyWan).
8. **Las skills no se editan.** Se adaptan en la biblia de producción y en el código (ver `skills/README.md`).

## 2. Arquitectura

```
src/
  app/                    Next.js (App Router). Páginas y rutas /api. Sin lógica de dominio.
    api/                  Rutas finas: validan con zod, llaman a lib/, devuelven JSON.
  components/             Interfaz. Solo presentación y estado de UI.
  lib/
    domain/types.ts       El modelo de datos (Project, Asset, Shot, Generation…).
    store/                Persistencia en JSON sobre disco (data/). Escrituras serializadas.
    providers/            Imagen, vídeo y voz: catálogo de modelos, interfaces y adaptadores
                          (krea, mock, elevenlabs). La voz también puede ir por Krea.
    llm/                  Modelos de lenguaje: interfaz, presets (presets.ts: un proveedor = una entrada) y
                          un adaptador por forma de API: Anthropic, OpenAI (y todo lo compatible:
                          OpenRouter, Groq, Mistral, DeepSeek, xAI, Ollama…) y Gemini.
    settings/             Claves y modelo elegido en Ajustes (data/settings.json). Ganan a .env.
    prompting/            EL MOTOR: un compilador por skill + bloques comunes + linter.
    assistant/            Asistente: conocimiento (skills + biblia), herramientas y bucle.
    mcp/                  Servidor MCP (/api/mcp, HTTP): las herramientas del asistente + proyectos,
                          menciones, lo que falta, add_files, skills y biblia como recursos, y
                          generar en dos pasos: quote_generation → generate (ley 5).
    intake/               Ingesta: lo que el usuario suelta (idea, notas, fotos, voces, vídeos) se
                          reparte con UNA llamada al LLM en assets, recursos, biblia, guion y planos.
    generation/           Orquestación: compilar → subir referencias → lanzar → sondear → guardar.
                          voice.ts: voz del personaje y frases de diálogo (voicesheet).
                          sweep.ts: barrido 360° de un lugar → 8 ángulos como recursos con su @.
                          estimate.ts + budget.ts: lo que falta por generar y su coste frente al saldo
                          de cada cuenta (en vivo si el proveedor lo da; si no, apuntado en Ajustes).
skills/                   Skills copiadas tal cual.
docs/                     Visión, biblia de producción, decisiones.
seed/                     Proyecto de ejemplo EL ANDÉN (datos + referencias).
data/                     Datos locales del usuario (no se versiona).
```

**Dirección de las dependencias:** `app` → `lib/*`; `components` → `lib/domain` y `lib/providers/catalog` (solo tipos y capacidades). `lib/prompting` no depende de proveedores concretos. `lib/providers` no sabe nada de prompts.

**Generaciones asíncronas:**
- La ruta lanza el trabajo y guarda la `Generation` con estado `queued`.
- El cliente sondea `/api/generations/:id`, que consulta al proveedor. Al terminar, descarga el resultado a `data/media` y actualiza el plano.
- Sin procesos en segundo plano ni colas: el estado vive en el proyecto.

**Voz y diálogo:**
- Un personaje puede tener `voice`: el diseño de la voz en texto, la frase de muestra, el id de ElevenLabs, el clip y el «vídeo de voz».
- El vídeo de voz es el clip sobre fondo negro, a 720p y en segundos enteros redondeados hacia arriba (etapa 4 de voicesheet). Lo hace ffmpeg.
- La hoja de voz animada (etapa 7) la compila `src/lib/prompting/voicesheet.ts` (`GET /api/library/:id/voice`, sin gasto). Se genera fuera y se adjunta con `POST {sheetMediaId}`. Desde entonces es el `@videoN` del personaje en los clips: manda en cara, voz e interpretación, nunca en el vestuario.
- Cada plano tiene `dialogue[]`. Sin diálogo, todos los compiladores escriben que nadie habla.
- Con diálogo, la frase va en su idioma original. Si la frase tiene audio generado, se adjunta como `@audioN` en los modelos que lo admiten (Seedance, HappyWan, MAGI-2, H3) y el prompt pide sincronía de labios.

**Menciones con @:**
- Cada asset, plano y recurso suelto tiene un `slug` único (`src/lib/domain/mentions.ts`). Los de assets son únicos en toda la biblioteca; los de planos y recursos comparten espacio dentro del proyecto.
- En los campos que van al prompt (acción, cámara, notas) `@slug` se resuelve en `src/lib/prompting/mentions.ts`: un asset entra con su apodo visual (nunca su nombre) y se suma al plano; otro plano o un recurso adjuntan su imagen como referencia extra. Un `@` que no existe pierde la arroba y el linter avisa. `@image1`, `@audio2`… quedan reservados para los modelos de vídeo.
- **Lo que falta** (`src/lib/domain/todo.ts`) se calcula desde los datos, sin LLM: cara sin vestuario → vestuario y hoja; habla sin voz → voicesheet; lugar sin plancha…

**Referencias hacia el proveedor:** los archivos locales se suben una vez al proveedor (Krea `POST /assets`) y la URL remota se guarda en `Media.remote[provider]`.

## 3. Interfaz

- **Tres zonas fijas** (navegación · lienzo · inspector) **y una timeline abajo.** La navegación tiene cinco sitios: Inicio, Guion, Recursos (reparto y lugares + galería de todo el material con su @), Planos y Montaje. El asistente es un cajón lateral en todas las pantallas. El usuario siempre sabe dónde está: la sección activa se ve en la navegación y el plano activo, en la timeline.
- **Sin sobrecarga.**
  - Cada pantalla tiene una acción principal.
  - Lo avanzado (cámara, posiciones, diálogo, notas, prompt compilado) va plegado, con una línea de resumen visible.
  - Nada de modales anidados.
- **Tokens en `src/app/globals.css`.**
  - Claro y silencioso, con referencia en ElevenLabs: blanco, bordes finos y un escenario gris neutro bajo las imágenes para juzgar bien su color. La acción principal va en negro; el rosa de RIUI marca solo la marca y la selección.
  - Hanken Grotesk para el texto, IBM Plex Mono para timecodes y datos.
  - Como mucho tres tamaños de letra por pantalla.
- **Animación sobria:** 150–350 ms, `cubic-bezier(.22,1,.36,1)`. Sin WebGL ni scroll coreografiado: es una herramienta.
- **Estados siempre:** vacío, cargando, error, desactivado, hover, foco visible.
- **Accesible:** teclado, foco visible, contraste de 4,5:1 como mínimo y textos reales.
- **Idioma de la interfaz: español.** Código, identificadores y comentarios en inglés. Prompts para los modelos en inglés.

## 4. Cómo se trabaja

- **Comandos:**
  - `npm run dev` (puerto 3210);
  - `npm run typecheck`;
  - `npm test`;
  - `npm run seed` (carga EL ANDÉN en `data/`).
- **Claves:** cada uno trae las suyas y las mete en Ajustes (se guardan en `data/settings.json`) o en `.env` (ver `.env.example`). Nunca se versionan ni se escriben en el código ni en los logs, y la API nunca las devuelve al navegador (solo si hay una y sus 4 últimos caracteres).
- **Antes de dar algo por hecho:**
  1. `npm run typecheck` sin errores.
  2. `npm test` en verde. El motor de prompts y el linter tienen tests: si cambias una regla, cambia o añade su test.
  3. Abrir la app y comprobar el flujo tocado en el navegador. Para la interfaz, mirar una captura.
- **Si aprendes algo nuevo generando** (un fallo y su arreglo):
  1. Añádelo a la tabla del §8 de la biblia de producción.
  2. Si es comprobable, conviértelo en regla del linter con su test.
- **Commits pequeños, en inglés, en presente** («add shot timeline»). Nada de secretos, `data/` ni `.env`.

## 5. Añadir un modelo o un proveedor

1. **Entrada en `src/lib/providers/catalog.ts`:** capacidades (referencias máximas, duración, resoluciones, último fotograma, borrador), precio publicado (o `null`) y la skill que compila su prompt.
2. **Si el proveedor es nuevo,** un adaptador que implemente `ImageProvider` / `VideoProvider` (`src/lib/providers/types.ts`), registrado en `src/lib/providers/registry.ts`.
3. **Si el modelo tiene reglas propias de prompt,** su compilador en `src/lib/prompting/` y sus reglas en el linter, con origen anotado en la biblia de producción.

## 6. Definición de hecho

Una tarea está hecha cuando:
- cumple las leyes del §1;
- compila, pasa los tests y se ha visto funcionar en la app;
- la biblia de producción o la visión reflejan cualquier decisión nueva.

Lo que quede sin verificar se dice explícitamente.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
