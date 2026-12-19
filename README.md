<img src="assets/icon.svg" width="64" height="64" alt="">

# RIUI

**Del guion al storyboard, y del storyboard al vídeo, sin que el mundo cambie entre planos.**

Abre la **Guía de producción** desde Proyectos o en [`/guia`](http://localhost:3210/guia) para conectar por MCP, usar tus propias claves (BYOK) y seguir las buenas prácticas del flujo.

Para enseñar o revisar la prueba técnica, descarga las [notas de presentación](public/guia/notas-riui.md). Incluyen una demostración guiada con la hoja de personaje, el MP4 de voz y un clip multiplano.

Le das un guion y RIUI te ayuda a convertirlo en 4–6 planos coherentes:
- mismos personajes, mismo lugar, misma escala, mismos objetos;
- cada plano animado con el modelo que elijas;
- un montaje final.

Las buenas prácticas de las skills y de las pruebas reales van dentro del motor de prompts, no en la cabeza del usuario.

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
5. **Vídeo.** Anima desde ese fotograma o genera con las referencias. La demo HANAMI usa 2–4 cortes por clip en Seedance, con tiempos, cámara, lente, actuación y diálogo definidos.
6. **Montaje.** Localiza cada clip por su fotograma inicial, recorta, reordena, cambia el zoom y exporta el corte a MP4 con ffmpeg. Incluye una hoja de storyboard imprimible (PDF).

En la prueba larga de EL ANDÉN cambiaban la escala, la posición del tren y el lado de la maleta. Un fotograma de inicio ayudó a fijarlos. En HANAMI, un clip corto con varios cortes y buenas referencias dio más ritmo y actuación que animar cada plano por separado. [Biblia de producción](docs/PRODUCTION_BIBLE.md).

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
npm run seed
```

```powershell
npm run dev
```

Abre http://localhost:3210. `npm run seed` carga el guion revisado de **EL ANDÉN** con sus 7 assets y 6 planos. Para evaluar la prueba con material precargado, usa `npm run seed:demo`. En **HANAMI · Demo → Recursos → Lucía → Voz** están las referencias y la hoja de voz. En **Planos → El paseo** están sus tres cortes y el prompt compilado. [Guía de la demo](demo/README.md).

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo en el puerto 3210 |
| `npm test` | Tests del motor de prompts y del linter |
| `npm run typecheck` | Comprobación de tipos |
| `npm run seed` | Carga EL ANDÉN en `data/` |
| `npm run seed:demo` | Carga copias de EL ANDÉN y HANAMI con material de producción |
| `npm run seed:anden` | Carga [EL ANDÉN · Nueva producción](seed/el-anden-nuevo/README.md), con guion, diálogo y referencias disponibles |
| `npm run prompts:anden` | Recompila el paquete de prompts de la nueva producción con el motor de RIUI |

Los datos se guardan en `data/` (JSON y archivos), fuera del control de versiones.

## Para quien toque el código

Lee primero [`AGENTS.md`](AGENTS.md): es la constitución del proyecto (leyes, arquitectura y forma de trabajar). Después:
- [`docs/VISION.md`](docs/VISION.md): qué es el producto y qué no;
- [`docs/PRODUCTION_BIBLE.md`](docs/PRODUCTION_BIBLE.md): lo que funciona y por qué, con su origen;
- [`skills/`](skills/README.md): las skills de prompting en las que se apoya todo.
