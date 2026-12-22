# Gu?a de RIUI

[Volver al resumen](../README.md)

## Prueba técnica · Arranque

Con Node 22.6 o posterior, ffmpeg y ffprobe disponibles, ejecuta en una instalación limpia

```sh
npm ci
npm run dev
```

No hace falta ningún seed: al abrir la app se cargan solos por defecto **EL ANDÉN** (6 planos, 7 assets con referencias), **HANAMI** (vídeo final, voces y 25 planos con prompts) y el **SHOWCASE 3D** (recorrido fotorrealista de 4 salas + mapa de profundidad). Para empezar de cero, borra `data/` o arranca con `RIUI_AUTO_SEED=off`.

Abre http://localhost:3210. Entregables directos:

- **Repositorio:** https://github.com/delriodevelops/riui
- **Vídeo demostración:** [`demo/RIUI-demo.mp4`](../demo/RIUI-demo.mp4) (85 s)
- **Storyboard de 6 planos (PDF):** [`demo/storyboard-el-anden.pdf`](../demo/storyboard-el-anden.pdf)
- **Recorrido por la app:** [`demo/README.md`](../demo/README.md) · http://localhost:3210/guia
- **[Paseo libre en El Andén](http://localhost:3210/explorar-aha)**. Camina con WASD, corre con Mayús, arrastra para mirar y usa E cerca de un banco, un farol o la locomotora. En móvil usa el control izquierdo y arrastra con el otro dedo. La rueda cambia el campo de visión y R reinicia. El botón 360° Cycles abre la panorámica más cercana de las ocho vistas originales. Pasear vuelve al tramo correspondiente.
- **El Andén en 3DGS (reconstrucción real):** http://localhost:3210/explorar-3dgs — 3D Gaussian Splatting entrenado con Brush sobre 64 frames de `video360.mp4` y poses Pi3X; órbita con ratón y movimiento con WASD. Solo existe lo que barrió la cámara.
- **Explorar 3D (maqueta El Andén caminable):** http://localhost:3210/explorar — plataforma completa (GLB en `public/recon360/station-hall.glb`) con el tren de vapor, vías, columnas de hierro, marquesina acristalada, reloj, bancos y edificio de ladrillo del barrido `video360.mp4`; modo caminar/WASD, órbita y vista general. Código en `public/recon360/` y `scripts/build_station_platform_glb.py`.

## En un minuto

1. **Pulsa Reproducir o Visita guiada.** Durante la risa y el revelado puedes saltar al análisis y volver al corto con **Continuar**. Usa las flechas para saltar 10 s, K para pausar, M para silenciar y F para ver a pantalla completa. La guía reproduce [el montaje final de HANAMI](../demo/hanami/hanami-final.mp4) de 73,67 s a 24 fps. En Montaje se conserva la línea de tiempo editable de los ocho clips originales, con sus recortes previos. Las miniaturas permiten recorrer los 25 planos agrupados por clip. En **Clips → Ver prompt** puedes leer los [ocho prompts de producción](../demo/hanami/clips/prompts.md) con sus referencias en orden.
2. **Elige a Lucía, Dani o Marta.** En **Reparto**, pasa del rostro al vestuario y a la ficha. Reproduce la hoja de voz junto al retrato y reconoce al personaje en el paseo. En **Voces** identifica una frase a ciegas y compárala con la muestra. El reparto tiene 14 réplicas con audio propio.
3. **Arrastra el tiempo en Gestos.** Dani se encoge de hombros. Marta se tapa la boca al reír. La cámara se coloca a su lado con una lente de 40 mm. El prompt dirige también a quien escucha.
4. **Cambia de escenario.** En HANAMI persisten saltos de posición entre cortes. EL ANDÉN resuelve un caso concreto de dirección espacial. La locomotora sale hacia la derecha respecto a las columnas y arrastra los vagones. Compara los [25 s](../public/examples/anden-25.mp4) y los [26 s](../public/examples/anden-26.mp4). Cinco planos en una generación sin fotogramas de inicio ni final. El desglose de Opus suma 25 s y el montaje usa la versión de 26 s. En Planos puedes consultar el prompt recompilado.
5. **Entra en Planos.** Inspecciona la cámara, los tiempos, los objetos y las referencias. En Montaje puedes recortar y reordenar. Las generaciones de pago siempre exigen confirmación previa.

## Por qué cambiamos de motor

| Decisión | Qué aporta |
| --- | --- |
| Nano Banana 3 para rostro y ficha | Primero se fija la identidad. Al final se combinan retrato, ropa de frente y espalda para reutilizarlos en distintos encuadres. |
| Seedream 5.5 para ropa y escenarios | Trabajamos tejidos y silueta con la cabeza fuera de la referencia. Para el lugar preparamos una vista principal, contraplano y ángulos de apoyo. |
| ElevenLabs para voz | Una muestra fija el timbre. El audio de cada frase lleva pausa, énfasis y ritmo. Se puede envolver la muestra en un MP4 negro y preparar una hoja animada para modelos que aceptan vídeo de referencia. |
| Seedance para interpretación | Los [prompts de HANAMI](../demo/hanami/clips/prompts.md) se prepararon para Seedance 2.6 a 720p. Usan imágenes y audios por frase. Las hojas de voz se pueden consultar por separado. Los clips se generaron fuera de RIUI y se adjuntaron al proyecto. |

Es la receta recomendada para reproducir el flujo. El [diario de rodaje](../demo/hanami/diario.md) recoge las variantes ensayadas.

## Qué recuerda RIUI

Quién sostiene un objeto, qué cambia durante la acción, dónde acaba cada personaje y desde qué lado mira la cámara. Al cortar, RIUI propaga el estado de las entidades y avisa si encuentra contradicciones. El control visual se hace sobre el material generado.

La [síntesis de investigación](../docs/research/integration/docs/RESEARCH_SYNTHESIS.md) relaciona la memoria de entidades con CANVAS y VideoMemory, la validación del desglose con Cinematic Compiler y el mapa de cámara con StoryBlender. Los [patrones del muestreo de prompts](../docs/research/prompt-sampling/patterns.md) sirven de biblioteca para el asistente. Los resultados de esos trabajos pertenecen a sus propios experimentos.

[Guía de producción](http://localhost:3210/guia) · [Recorrido de la demo](../demo/README.md) · [Decisiones y fallos reales](../docs/PRODUCTION_BIBLE.md#8-fallos-reales-y-su-arreglo)

## Cómo funciona

1. **Guion y biblia.** El guion, más la luz, el look, el mapa del lugar con distancias fijas, las reglas de continuidad y lo que nunca debe pasar.
2. **Assets reutilizables.** Personajes, localizaciones, atrezo y estilos, en una biblioteca compartida entre proyectos.
   - Cada asset lleva su descripción, su escala real, sus bloqueos de continuidad y sus referencias:
     - personajes: cara, vestuario y hoja de 3 paneles (castkit);
     - localizaciones: plancha y contraplano (scenecraft);
     - atrezo: el objeto sobre gris.
   - Si un personaje habla, también lleva su voz (voicesheet, con ElevenLabs).
3. **Storyboard.** Una timeline de planos con lienzo e inspector.
   - Cada plano tiene acción visible, cámara, lente, assets, estado y posición de cada objeto, diálogo y la opción de construirse como edición de otro plano (*Target / Change / Protected*).
4. **Referencias o fotograma de inicio.** Fija el reparto, la plancha y el estado de cada objeto. Aprueba un fotograma inicial cuando el encuadre o la escala exijan más control.
5. **Vídeo.** Anima desde ese fotograma o genera con las referencias. La demo HANAMI usa 2–4 planos por clip en Seedance, con tiempos, cámara, lente, actuación y diálogo definidos.
6. **Montaje.** Localiza cada clip por su fotograma inicial, recorta, reordena, cambia el zoom y exporta el corte a MP4 con ffmpeg. Incluye una hoja de storyboard imprimible (PDF).

En la prueba larga de EL ANDÉN cambiaban la escala, la posición del tren y el lado de la maleta. Un fotograma de inicio ayudó a fijarlos. En HANAMI, un clip corto con varios cortes y buenas referencias dio más ritmo y actuación que animar cada plano por separado. [Biblia de producción](../docs/PRODUCTION_BIBLE.md).

### Dirigir una toma en 3D por conversación

El asistente crea y edita la puesta en escena 3D sin pedir coordenadas. Se le puede decir «coloca a Elena bajo el reloj, que espere dos segundos y camine hasta la puerta; Tomás baja del tren cuando ella llega».

- **Cualquier material de Recursos sirve de base:** una foto o un fotograma (`plate`), una panorámica equirectangular (`panorama`), un barrido de 360° (`sweep`), una escena con geometría (`scene`) o el andén detallado de AHA (`station`).
- **Personajes y objetos** son cápsulas y cajas con tiempos propios. Cada cápsula se referencia en el prompt con su `@imageN`, y un cambio en un personaje conserva el recorrido de los demás y la cámara.
- **Un plano continuo o varios:** se dirige una toma por plano; para una secuencia se encadenan las posiciones finales de la anterior.
- **«Sácame el MP4»** renderiza en local el bloqueo en color y el mapa de profundidad, los guarda en **Recursos** y deja el color adjunto como `@video1` del plano. No gasta créditos.

**Estudio en directo.** En Planos → Puesta en escena espacial → Vídeo de referencia 3D, «Abrir estudio en directo» abre `/estudio?project=…&shot=…`: el andén en 3D con las cápsulas del reparto, una timeline y una consola de texto o voz. Arrastra para mirar, toca una cápsula para seleccionarla y haz clic en el suelo para colocarla. Hay deshacer/rehacer y un borrador local por plano que sobrevive a la recarga. Si la orden no encaja en la gramática rápida, el estudio se la pide al asistente del proyecto y relee el plano. «Haz la animación» guarda la dirección en el plano y renderiza el MP4, que queda en Recursos y se adjunta como `@video1`. El render enseña su progreso y se puede cancelar. Desde el MP4 se descarga el paquete (prompt compilado, dirección, referencias y vídeo) o se pide el vídeo final: RIUI muestra la cotización y solo genera después de confirmarla.

El render es honesto: una panorámica o una placa son fondos sin paralaje real; la profundidad cubre solo la geometría modelada; y una reconstrucción geométrica de verdad requiere AHA-3D conectado ([`docs/AHA3D_INTEGRATION.md`](AHA3D_INTEGRATION.md)). El andén de EL ANDÉN sí usa la malla detallada de AHA.

### El motor de prompts

`src/lib/prompting/` tiene un compilador por skill. Cada modelo recibe el prompt con la estructura que le funciona:

| Para | Skill | Qué impone |
|---|---|---|
| Fotogramas y planchas | scenecraft | Referencias en orden con su alcance, línea NO ON-SCREEN TEXT, luz y mapa iguales en todos los planos |
| Personajes | castkit | Cara → vestuario → hoja con frontal sin cabeza, espalda y una cara grande, sobre gris al 18 % |
| Voz | voicesheet | Muestra de voz → MP4 negro con FFmpeg → hoja animada en dos paneles. Audio exacto de cada frase por separado |
| Seedance | shotcaller-v2 | Referencias con función, encuadre, cortes cronometrados, posiciones, actuación y diálogo |
| HappyWan | happydirector-v1 | LOCKS + bloque final «IF ANY OF THE BELOW HAPPENS…», límite de 20.000 caracteres |
| MAGI-2 | magicut-v1 | Espina de 15 apartados, menos de 15.000 caracteres, sin grano, recuentos en vez de prohibiciones |
| Kling, MiniMax H3… | genérico | Cámara → acción → lo que no se mueve → lo que nunca pasa → audio |

**El linter** revisa cada prompt mientras escribes, con reglas que salen de las skills y de fallos reales. Por ejemplo:
- nombres o edades en el prompt;
- direcciones relativas al personaje («a su derecha»), que cambian de lado al girarse;
- gestos finos de dedos;
- objetos grandes sin medidas, que salen de juguete;
- cámaras que se alejan o panean;
- límites de caracteres y de duración, y referencias que sobran;
- voces sin referencia;
- vídeo sin fotograma aprobado.

### Todo es intercambiable

- **Imagen y vídeo:** Krea (Nano Banana, Seedream, GPT Image, Kling, Seedance, HappyWan, MAGI-2, MiniMax H3), más un proveedor **simulado** gratuito para probar el flujo entero sin gastar.
- **Voz:** ElevenLabs con tu clave, o el ElevenLabs de Krea con la clave de Krea.
- **Asistente:** Claude, OpenAI o cualquier endpoint compatible con OpenAI (OpenCode Console, OpenRouter, Ollama, LM Studio…).

**El asistente** lee y edita el proyecto con herramientas: crea assets, escribe la biblia y propone y ordena planos. Nunca genera: **nada que cueste dinero se lanza sin un clic tuyo con el coste estimado a la vista.**

## Puesta en marcha

Necesitas Node 22 o superior y `ffmpeg` y `ffprobe` en el PATH para el proveedor simulado, la voz y el montaje.

```powershell
npm install
```

```powershell
Copy-Item .env.example .env
```

Rellena en `.env` las claves que tengas (todas son opcionales; sin ninguna funciona el modo simulado).

```powershell
npm run dev
```

Abre http://localhost:3210. **No hay que ejecutar ningún seed:** al primer arranque la app carga sola **EL ANDÉN** (7 assets con referencias y 6 planos), **HANAMI** (vídeo final, voces y 25 planos con prompts) y el **SHOWCASE 3D**. Para empezar de cero, borra `data/` o arranca con `RIUI_AUTO_SEED=off`. En **HANAMI → Recursos → Lucía → Voz** están las referencias y la hoja de voz. En **Planos → El paseo** están sus tres cortes y el prompt compilado. [Guía de la demo](../demo/README.md).

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo en el puerto 3210 |
| `npm test` | Tests del motor de prompts y del linter |
| `npm run typecheck` | Comprobación de tipos |
| `npm run seed` | (Opcional) recarga EL ANDÉN en `data/` |
| `npm run seed:demo` | (Opcional) recarga HANAMI y EL ANDÉN |
| `npm run seed:anden` | Carga [EL ANDÉN · Nueva producción](../seed/el-anden-nuevo/README.md), con guion, diálogo y referencias disponibles |
| `npm run prompts:anden` | Recompila el paquete de prompts de la nueva producción con el motor de RIUI |

Los datos se guardan en `data/` (JSON y archivos), fuera del control de versiones.

## Cómo se resuelve la coherencia (prueba técnica)

La coherencia no se deja al prompt: se guarda en datos y se comprueba antes de gastar.

- **Quién es quién:** cada personaje tiene `description`, `locks` y referencias separadas por función (cara / vestuario / hoja). Las hojas de 3 paneles se generan una vez y se reutilizan en todos los planos; el compilador no vuelve a describir lo que ya viaja en la imagen.
- **El lugar:** localización con plancha, contraplano y barrido 360°; la biblia fija el mapa y las distancias. La vista de cada plano se elige por luz y azimut, y las direcciones se anclan al lugar, no a la cámara.
- **Objetos y estado:** `propStates`, `endStates` y `stateEvents` propagan quién sostiene qué, dónde está y cómo acaba; el corte siguiente hereda el estado y avisa de saltos o contradicciones.
- **Espacio y lógica:** bloqueo espacial en metros (`blocking`, cámaras virtuales, `spatialScenes`), validadores de solape, escala, oclusión, eje de cámara y desplazamiento; guías de encuadre 3D opcionales que caducan si cambia escena/cámara/bloqueo/luz.
- **Luz y hora:** estados de luz en la biblia y variantes de plancha por luz; los planos eligen su estado.
- **Referencias y variantes:** las variantes visuales (p. ej. cambiar una chaqueta) son del proyecto y se propagan a los planos afectados; `dependencies` marca resultados obsoletos sin borrar la toma vigente.
- **Revisión:** linter de prompts, auditoría de proyecto, revisión visual por hechos (incluido multijuez con desacuerdo → `unknown`) y QC temporal local con ffmpeg.

**Extras ya incluidos:** regenerar un plano como candidato sin tocar el aprobado, auditar si un resultado se parece a sus referencias, generar vídeo (Seedance, HappyWan, MAGI-2, Kling, H3 o simulado), exportar montaje a MP4 y storyboard a PDF/impresión, coste estimado por plano antes de gastar y catálogo de modelos intercambiable (imagen, vídeo, voz y LLM; también MCP).

**Limitaciones y qué haría con más tiempo:** los umbrales físicos y de QC temporal son heurísticos y no sustituyen una revisión humana; el juez visual no está calibrado con etiquetas humanas; la voz y la actuación fina siguen necesitando revisión; la reconstrucción 3D real (AHA-3D/Pi3X) está integrada como contrato/mock y como showcase local, no como servicio automático en la app. Con más tiempo: cerrar la integración de AHA-3D por puente HTTP, añadir reconstrucción 3D de personajes desde turntable, calibrar el juez visual con muestras reales y añadir una vista de comparación A/B de candidatos en la timeline.

## Para quien toque el código

Lee primero [`AGENTS.md`](../AGENTS.md): es la constitución del proyecto (leyes, arquitectura y forma de trabajar). Después:
- [`docs/VISION.md`](../docs/VISION.md): qué es el producto y qué no;
- [`docs/PRODUCTION_BIBLE.md`](../docs/PRODUCTION_BIBLE.md): lo que funciona y por qué, con su origen;
- [`skills/`](../skills/README.md): las skills de prompting en las que se apoya todo.
