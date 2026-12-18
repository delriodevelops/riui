Vas a hacer las voces del corto HANAMI en ElevenLabs y luego los clips en Krea, desde mi navegador. Tengo la sesión abierta en las dos webs. El proyecto está en `C:\Users\Del Rio\.t3\projects\riui` y la app RIUI corre en http://localhost:3210 (no la reinicies).

**Regla de oro:**
- Antes de **cada** cosa que gaste créditos (voz, frase o vídeo), para, enséñame el coste que marca la web y espera mi «sí».
- No cambies modelos, textos ni ajustes por tu cuenta.
- Si algo falla, o la web pide mejorar el plan o comprar créditos, para y cópiame el mensaje exacto.

## Fase 1: las tres voces (elevenlabs.io → Voice Design)

Para cada personaje, crea una voz con Voice Design:
- **Descripción:** el texto de «Diseño», tal cual.
- **Texto de prueba:** el de «Muestra», tal cual.

Enséñame las opciones que salgan, yo elijo una y la guardas con el nombre `HANAMI Lucía`, `HANAMI Dani` o `HANAMI Marta`. Descarga la muestra de la elegida en `C:\Users\Del Rio\.t3\projects\riui\demo\hanami\voces\voz_<nombre>.mp3` (crea la carpeta si no existe).

- **Lucía** (assetId `ast_8d3a73f37662`)
  - Diseño: Female, young adult, native Castilian Spanish accent. Clear mid-range voice with a slightly husky edge, quick and decisive; when afraid she gets quieter and harder, never shrill. Close-mic, natural breath audible.
  - Muestra: [cheerful] ¡Quietos, que sale borrosa! El pingüino Wenceslao hizo kilómetros bajo exhaustiva lluvia y frío. [serious] Espera. [whispers] ¿Lo ves? Detrás de ti. [firm] No te muevas. Mírame a mí.
- **Dani** (assetId `ast_563c0e399487`)
  - Diseño: Male, young adult, native Castilian Spanish accent from Madrid. Warm medium-low baritone with a slight gravel, relaxed and jokey by default, the humour turning thin and nervous under pressure. Natural pace, close-mic intimacy, no radio polish.
  - Muestra: [laughs softly] Vale, vale, escuchad: el viejo juez fue a Cádiz con whisky y kiwis. [nervous] ¿Habéis oído eso? [whispers] No pasa nada… seguro que es un chiste del festival. [sighs] Venga, una foto más y nos vamos.
- **Marta** (assetId `ast_e3bfeac67afe`)
  - Diseño: Female, young adult, native Castilian Spanish accent. Soft, bright mid-high voice with an easy laugh that breaks through her words; warm and teasing, going breathy and small when scared, never shrill. Close-mic, natural breath audible.
  - Muestra: [laughs] ¡Ay, para, que me meo! Mira, mira cómo mueve la cabeza, qué mono. [whispers] Ahí no hay nada… ¿verdad? [scared] Lucía, vámonos ya.

## Fase 2: las frases (elevenlabs.io → Text to Speech, modelo Eleven v3 o el más nuevo con etiquetas de emoción)

Genera cada frase con la voz de su personaje:
- El texto es la frase **exacta**, en español, con una etiqueta de emoción delante que resuma la intención (p. ej. `[laughing]`, `[whispers]`, `[shouting]`).
- Si una toma suena falsa, dímelo antes de repetirla.
- Descarga cada frase en `C:\Users\Del Rio\.t3\projects\riui\demo\hanami\voces\linea_<clip>_<índice>.mp3`.

| Clip | shotId | índice | Quién | Frase | Intención |
|---|---|---|---|---|---|
| 01 | shot_a12915f74e4b | 0 | Dani | Os lo juro, el pulpo se ha movido en el plato. | medio en broma, contando una historia |
| 01 | shot_a12915f74e4b | 1 | Marta | ¡Qué asco, tío! | riéndose mientras lo dice |
| 01 | shot_a12915f74e4b | 2 | Lucía | ¡Esperad, esperad, que os hago una foto! | alegre, rápida |
| 02 | shot_ff54ea09151f | 0 | Lucía | Juntitos… tres, dos… | juguetona, detrás de la cámara |
| 02 | shot_ff54ea09151f | 1 | Dani | ¡Ay, joder, que me he quedado ciego! | riéndose, deslumbrado |
| 02 | shot_ff54ea09151f | 2 | Marta | ¡Avisa, tía! | riéndose |
| 03 | shot_051ef374f35e | 0 | Lucía | Espera, que sale… sale… | medio riendo |
| 03 | shot_051ef374f35e | 1 | Dani | ¿Qué es eso? | bajito, extrañado |
| 03 | shot_051ef374f35e | 2 | Marta | Ahí no hay nada. | casi un susurro, insegura |
| 04 | shot_43210f1f53b2 | 0 | Marta | ¡Ay, qué mono! | encantada, suave |
| 04 | shot_43210f1f53b2 | 1 | Dani | Es como en Nara. Hay que devolver el saludo. | medio riendo, grave, afirmando |
| 04 | shot_43210f1f53b2 | 2 | Lucía | Eh… no lo toques. | suave, medio sonriendo |
| 05 | shot_b42909ee1ce3 | 0 | Lucía | ¡Corred! | grito seco, sin aliento |
| 08 | shot_04b660ea7676 | 0 | Lucía | No mires. Dispara. | susurro duro, firme |

## Fase 3: meter los audios en RIUI (no gasta nada)

Desde la terminal, en `C:\Users\Del Rio\.t3\projects\riui`:

1. Sube cada mp3. La respuesta trae el `id` del archivo (empieza por `med_`):
   `curl -s -F "file=@demo/hanami/voces/voz_lucia.mp3;type=audio/mpeg" http://localhost:3210/api/media`
2. Asigna la muestra de cada voz a su personaje:
   `curl -s -X POST -H "content-type: application/json" -d "{\"mediaId\":\"med_...\"}" http://localhost:3210/api/library/<assetId>/voice`
3. Asigna cada frase a su plano:
   `curl -s -X POST -H "content-type: application/json" -d "{\"index\":<índice>,\"mediaId\":\"med_...\"}" http://localhost:3210/api/projects/prj_4790b67dbcdd/shots/<shotId>/line`
4. Vuelve a exportar los prompts. Ahora cada clip llevará sus audios como `@audio1`, `@audio2`… con sincronía de labios:
   `node --experimental-strip-types --no-warnings --import ./tests/register.mjs demo/hanami/_volcar_prompts.ts`
5. Abre `demo/hanami/clips/prompts.md` y comprueba que los clips 01–05 tienen la lista **@audioN** y que su prompt dice «Lip-sync exactly to @audio…». Si no, para y dímelo.

## Fase 4: los clips (krea.ai → vídeo, Seedance 2.6)

Lee `C:\Users\Del Rio\.t3\projects\riui\demo\hanami\clips\prompts.md`. Cada sección `## Clip NN` trae la duración, las referencias en orden y el prompt dentro de un bloque `text`. Para cada clip:

1. **Modelo:** Seedance 2.6 (`bytedance/seedance-2-6`).
2. **Ajustes:**
   - 16:9;
   - 720p;
   - la duración del clip;
   - audio generado activado;
   - sin imagen de inicio ni de final.
3. **Referencias:**
   - sube las imágenes **en el orden exacto** de la lista (la primera es @image1…);
   - sube los audios en el orden de su lista (@audio1…), desde `demo/hanami/clips/referencias/`;
   - si los audios no están ahí, súbelos desde `demo/hanami/voces/` siguiendo el orden de las frases del clip;
   - si algún vídeo de voz aparece como @videoN, súbelo igual.
4. **Prompt:** pega el prompt completo y tal cual, solo lo de dentro del bloque `text`. No lo resumas, no lo traduzcas, no lo recortes.
5. **Coste:** enséñame el que marca Krea y espera mi «sí».
6. **Descarga:** guarda el resultado en `demo/hanami/clips/videos/clip_NN.mp4`.

**Orden:**
- Primero **solo el Clip 01**, y espera a que lo revise.
- Luego, si te lo digo, del 02 al 05, uno a uno.
- **Del 06 al 08 todavía no:** falta la plancha del lugar con los farolillos apagados.
