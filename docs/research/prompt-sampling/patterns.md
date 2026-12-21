# Patrones de prompting: lo aprendido del muestreo de 9 proyectos en Higgsfield

Fuente: 1507 generaciones de 9 proyectos (ver `projects.md`). Las citas `[Proyecto #n]` remiten al índice cronológico de cada proyecto en `projects.md`, y el texto literal está en `prompts/<proyecto>.md`.
Abreviaturas: RE = Rabbit Ears, IVY = Don't Poison Ivy, ZARA = Origins Ep. 01, SW = Swing and a Miss, UNH = Unhinged Opener, MV = CTRL HOLD MV, CND = Classics Never Die, MD = Mira and the Dragon, EN = Everything Nice.

Etiquetas de cada regla: **[LINT]** se puede comprobar por código · **[ASIST]** la aplica el asistente al reescribir · **[NUEVA]** RIUI no la tiene · **[CONTRADICE]** choca con una regla actual de RIUI · **[CONFIRMA]** coincide con RIUI.

---

## 0. Cifras que enmarcan todo

| Modelo | n | Mediana de caracteres | Rango | Uso |
|---|---|---|---|---|
| Seedance 2.5 (vídeo) | 963 | 15 000–21 500 según proyecto | 3 378–47 588 | escenas multiplano, hojas de voz, paneos de plate |
| Seedance 2.5 Extend | 24 | ~18 000 | 16 715–28 957 | continuar hacia delante o hacia atrás |
| Seedream 5.0 Pro (imagen) | 410 | 4 000–5 400 | 32–14 566 | plates de localización, edits de plate |
| Nano Banana Pro | 92 | 4 500–6 100 | 68–10 504 | hojas de personaje, prop y vehículo |
| GPT Image 2.5/2.6 | 11 | ~2 900 | 1 232–8 321 | edits quirúrgicos de cara en hojas, hoja de criatura |

- Los bloques `— CRITICAL` por prompt de vídeo tienen una mediana de 4–5 y un máximo de 13 (IVY, MD).
- El proyecto más antiguo (EN, agosto) empezó con prompts de ~1 000 caracteres en «Cinema Studio Video». A los 20 minutos pasó a Seedance con prompts de 18–20 k caracteres y no volvió atrás [EN #6–#9].
- En agosto había un tope de 20 000 caracteres (hay prompts de exactamente 19 998 y 20 000). En noviembre ya hay prompts de 30–47 k.

---

## 1. Estructura de prompt por modelo

### 1.1 Seedance 2.5: columna vertebral observada (orden real)
1. **Cabecera de tiempos:** `N shots. Total X seconds — shot 1 runs 0–2s, shot 2 runs 2–4.5s …` [en todos los multiplano de RE, IVY, ZARA y SW]. **[LINT][NUEVA]** La suma de los tramos tiene que coincidir con la duración pedida.
2. **Bloques CRITICAL específicos de la escena**, cada uno con título en MAYÚSCULAS que *afirma* el resultado: «THE CALL IS INSIDE HER HEAD», «SHE IS TALKING TO THE MAN ON THE FLOOR, NEVER TO THE CAMERA», «THE AIR IS COMPLETELY CLEAR». El título es la regla; el cuerpo la desarrolla con negaciones concretas.
3. **Style / Operating style / Texture / Skin / Technical:** un bloque de look fijo por proyecto, repetido casi literal en cada prompt (el «STYLE» de IVY, el «Technical: 24fps … hand-keyed at 20 drawings per second» de RE).
4. **NO ON-SCREEN TEXT** (aparece en 524 de 770 prompts de RE) **[CONFIRMA]**.
5. **ASSETS / THE REFERENCES:** `@handle = descripción completa + THIS SCENE: estado en esta escena + 100% match to the reference`. Para lugares: «controls geography, materials, set dressing, and light colour only; its camera position and framing are never reproduced» [ZARA #8, UNH]. **Ajuste RIUI (usuario):** si el asset viaja como imagen adjunta, no se repite su descripción detallada; el prompt usa el apodo visual + estado/colocación/acción + escala si es objeto + «100% match to the attached reference». La descripción completa solo se escribe cuando no hay referencia adjunta, para no redibujar y transformar la referencia.
6. **GEOMETRY MAP / GEOGRAPHY MAP:** el mapa del espacio (sección 4).
7. **FIRST FRAME / START:** el primer fotograma ya está en mitad de la acción, sin pausa de establecimiento.
8. **LENS LOCK / OPTICS** por plano, en mm y grados: «16mm ultra-wide lens with a 107° field of view» [RE #686→#689].
9. **CAMERA, LIGHT, COLOUR** (reparto en porcentajes), **ATMOSPHERE**.
10. **SHOT 1 … SHOT n / ACTION TIMING:** un párrafo por plano con lo que pasa, la cámara y el tiempo.
11. **PHYSICS, ACTING** (microexpresiones, a quién mira cada uno), **HANDS**.
12. **THE SCRIPT** (diálogo literal) y **AUDIO** (diegético, sin música).
13. **LOCKS:** el resumen final de lo que no puede cambiar (438 de 770 en RE).

### 1.2 Seedream 5.0 Pro: plate de localización
- Abre con «A cinematic still photograph of …» y la **composición primero** (dónde está la cámara, qué hay en primer término, medio y fondo).
- Después: NO ON-SCREEN TEXT, materiales con textura, luz motivada por fuentes del decorado y, al final, captura y película (lente anamórfica, grano, emulsión).
- Plates sin personas. 2720x1536 (16:9), 1536x2720 en vertical, 3120x1328 en scope [RE].
- **Edit de plate:** `An edit of the attached photograph.` → `TARGET:` → una línea `CHANGE — …` por cada cambio → `PROTECTED:` todo lo demás → «match the capture» (misma óptica, grano y color) [ZARA #9, #16]. **[NUEVA]**

### 1.3 Nano Banana Pro / GPT Image: hojas de referencia
- **Hoja de personaje de 3 paneles** sobre un campo plano gris al 18 %, sin suelo ni pared, con relighting sin sombras («Relight from scratch overriding any reference lighting») [RE, MD, EN].
  - IZQUIERDA: cuerpo de frente **sin cabeza** (solo vestuario: «no head, no neck, and no hair … No stump, no skin, no cut edge» [MD #1]).
  - CENTRO: espalda.
  - DERECHA: primer plano de cara.
- **Gobierno por referencia:** «The attached reference governs the car only … the street … and the plate in that image are not used» [CND]. La referencia de cara «overrides the face shown in the outfit image entirely» [MD].
- **Reparar una hoja sin rehacerla:** un edit dirigido en GPT Image: «Edit the first attached three-panel character sheet. Change only the face in the right panel … becomes exactly the face of the second attached image» [RE, nov-17]. **[NUEVA]**
- Hojas de **prop** («A prop reference of a single … standing alone in frame» [EN]) y de **vehículo** en 4 paneles 2×2 con la matrícula entre comillas [CND].

### 1.4 Seedance como generador de hojas de VOZ (vídeo de personaje)
- Doble panel: IZQUIERDA un montaje (gestos, objetos, ángulos); DERECHA una toma continua hablando sobre un audio adjunto `@Video 1` [ZARA #10–#12, RE].
- El resultado se reutiliza como referencia (`@re-mira-voice-ref-animated`) que gobierna **cara, pelo, voz, expresión y actuación, nunca el vestuario** [RE #27→#28].
- **[NUEVA]** Esto se parece a la etapa 4 de voicesheet de RIUI («vídeo de voz»), pero va más allá: es un vídeo del personaje *actuando* la voz, no un clip sobre fondo negro.

---

## 2. Nivel de detalle

- **[CONTRADICE] Límite de longitud.** RIUI limita HappyWan a 20 k y MAGI-2 a 15 k. El muestreo usa Seedance a 15–47 k sin pérdida aparente. El techo real lo pone la plataforma, no el modelo: conviene que el límite viva en el catálogo por proveedor y modelo, no en una regla fija.
- **Densidad ≈ número de planos × riesgos.** Cada riesgo detectado (un objeto que cambia, una mirada a cámara, una puerta) recibe su propio bloque; nada se deja implícito.
- **Descripción del personaje en cada prompt**, completa, aunque haya referencia: altura en cm («173cm before heels»), piel («never cool-shifted, never pale, never tan»), peinado, vestuario prenda a prenda, joyas contadas, uñas, **voz** («cool clean mezzo … never raised, a faint downward drawl») y prohibiciones propias («No fur on her at any point. No teeth-showing smile at any point») [SW #9]. **[ASIST][NUEVA]** **Ajuste RIUI (usuario):** esa descripción completa es la que hace que el modelo redibuje y transforme una referencia adjunta. En RIUI solo se escribe cuando el personaje no tiene referencia adjunta; con hoja, cara o vestuario adjuntos se usa el apodo visual, el estado/acción y los locks cortos, y la identidad se delega en la imagen.
- **Medidas siempre con un objeto conocido:** «about the size of a coin, about 2.5 centimetres across» [ZARA #45→#51]; «large walnut, 4 cm» [RE #46→#47]. **[CONFIRMA]** la escala medida de RIUI y la amplía a los objetos.
- **Recuentos explícitos:** «exactly two rings» [RE #712→#718]; «exactly four names, each on exactly ONE panel, ONCE» [RE #460→#462]; «EXACTLY ONE OBJECT» bajo la cama [IVY]. **[CONFIRMA]**

---

## 3. Bloqueo de identidad y referencias

1. **Cada referencia gobierna una cosa, y se dice cuál.** **[LINT][NUEVA]** Todo `@handle` debe llevar una frase de gobierno («governs X only», «never for her outfit»). Si no la lleva, el modelo copia también el encuadre o el vestuario [RE #27→#28, ZARA #8].
2. **Plates = geografía, nunca encuadre:** «its framing is never reproduced»; «THE VANTAGE IS NEW AND THE REFERENCE FRAMING IS DISCARDED» [UNH]. **[NUEVA]**
3. **Cuando la escena contradice al plate, se dice con prioridad explícita:** «THIS OVERRIDES THE PLATE COMPLETELY» (el plate tenía la lámpara encendida y la escena es a oscuras) [IVY]. **[NUEVA][LINT parcial]** Si el plano tiene luz o estado distinto del plate, hace falta un bloque OVERRIDE.
4. **Dos personajes parecidos:** el bloque «TWO DISTINCT WOMEN / never merge» lista diferencias contrastadas (ojos, capucha, mechón, labios) [RE #472→#475]. **[NUEVA]**
5. **Para que no salgan copias del personaje:** «NO DUPLICATE CHILDREN», «ONE AT A TIME, NEVER A GROUP» [IVY #51→#52]; «THE DOUBLE NEVER WALKS» [RE #522→#528].
6. **Cosas que nunca brillan:** los efectos contagian a los ojos, así que se fija «eyes stay her natural brown in every frame — they never glow» [RE #62→#65]. Si se *quieren* ojos brillantes, se fijan «in every single frame … never dim» [RE #731→#732].
7. **El «problema Memoji»** en 3D estilizado (caras lisas y simétricas por defecto) se arregló con UN rasgo exagerado por personaje y llevando el detalle a la tela [brief de IVY]. **[NUEVA][ASIST]**

---

## 4. Geografía, continuidad y posiciones en pantalla

- **[CONFIRMA + AMPLÍA] Direcciones ancladas al mundo.** El muestreo usa tres capas a la vez:
  1. Mapa con puntos cardinales y metros: «MAIN AISLE … running due SOUTH … for 30 m», «racks 6 m tall», «SHOT 8 = 16mm wide, low on the floor against the east wall at 18 metres, looking north-west» [RE].
  2. Posición en encuadre: «SCREEN POSITIONS — CRITICAL: the two women never swap sides … braided woman … frame-LEFT» [RE #553→#557]; «This arrangement never mirrors, never flips, never reverses» [SW].
  3. En interiores pequeños, un mapa relativo a cámara: «GEOMETRY MAP — camera-relative … THE LEFT-HAND ONE IS HERS» [IVY].
  - **Diferencia con RIUI:** RIUI prohíbe la izquierda/derecha de cámara a favor del mundo. El muestreo las usa **además** del mapa del mundo, como regla de raccord entre planos. Propuesta: permitir frame-LEFT/RIGHT solo dentro de un bloque SCREEN POSITIONS, como bloqueo de eje.
- **Puertas:** cuántas hay, de qué lado tienen la bisagra y hacia dónde abren. «ONE single narrow door … hinged along its LEFT edge only, never a double door» [RE #412→#416]; «THE DOORS ALWAYS OPEN INWARD, AWAY FROM THE CAMERA» [IVY]; «there is exactly one door in this scene that opens and closes» [RE #550→#553]. **[LINT][NUEVA]** Si el plano menciona una puerta, hay que fijar el número, la bisagra y el sentido de apertura.
- **Lo que no se ve se declara:** «WE NEVER SEE INSIDE HER BEDROOM», «THE PACK-UP HAPPENS BELOW FRAME» [IVY, ZARA #23→#24].
- **Objetos sólidos:** «SHE WALKS AROUND THE SCREEN, NEVER THROUGH IT» [SW #10→#13]; «NOTHING PASSES THROUGH SOLID ROCK» [MD].
- **Causalidad:** «NO OBJECT MOVES BEFORE A HAND OR A BODY HAS TOUCHED IT» [IVY]. **[NUEVA]** Es una buena regla fija para cualquier plano con props.
- **Estado de los props entre planos:** «THE PAINT IS WET» → «THE PAINT IS DRY NOW»; «THE POT STARTS BARE AND THE MARKS ACCUMULATE ON SCREEN» [IVY]. **[NUEVA]** RIUI ya guarda estados: el compilador debería emitir un bloque «estado del prop» cuando cambia respecto al plano anterior.

---

## 5. Cámara y óptica

- La óptica va en **mm + grados de campo de visión**, y se bloquea por plano (`LENS LOCK SHOT n`). Fisheye: «180 (8mm)» [UNH].
- **Punto de vista subjetivo:** «exactly what a real person sees through her own two eyes … never a tight frame» + altura de ojos + distancia en metros [RE #689→#706].
- **La cámara como persona:** «THE CAMERA IS A HUMAN BEING WITH A CAMERA ON THEIR SHOULDER» [IVY]; «THE CAMERA IS A CHASE OPERATOR» [MD]; «the camera is inside the action … inches from bodies» [RE #297→#300].
- **Movimientos puros declarados como excluyentes:** «panning only … no tilt, no roll, no push, no pull» [ZARA #8]; «only the camera moves … smooth circular track at face height» [RE #740→#742].
- **Transiciones dentro de un solo clip:** «THE WHIPS ARE THE ONLY TRANSITIONS … all four go to the RIGHT … The change of location happens inside the smear» [UNH]. **[NUEVA]**
- **Paneo de 360° de plate** para tener cobertura de todas las paredes antes de rodar [ZARA #8]. **[NUEVA]** Es útil como paso de «lugar» en RIUI.

---

## 6. Plano fijo, multiplano y extend

- **[CONTRADICE] «Un fotograma fijo por plano».** Casi todo el vídeo final del muestreo son **secuencias multiplano en una sola generación** (3–14 planos, 8–30 s), con las referencias de personaje y de plate en lugar de un fotograma inicial. Funcionan porque llevan la cabecera de tiempos, un párrafo por plano y bloques de raccord.
- **Límite práctico:** 11 planos en 30 s no salió; se rehízo en 3 planos y 10 s [IVY #52→#53]. **[LINT][NUEVA]** Aviso a partir de ~1 plano cada 2,5 s o más de 10 planos.
- Propuesta para RIUI: mantener la ley 6 como modo por defecto, pero hacer del multiplano un **modo de primera clase para Seedance**, no un «experimento», con estas reglas de linter.
- **Extend hacia delante:** «EXTENSION of @Video 1 … the first frame of this clip is the last frame of @Video 1 … Nothing from @Video 1 is replayed» y una descripción literal del último fotograma [RE #232→#233, ZARA].
- **Extend hacia atrás:** «This clip ends exactly where the attached video begins: …» [ZARA #37, RE #201→#206]. **[NUEVA]**
- **Borrador → final:** Seedance «480p Draft» (896x384) para iterar con el mismo prompt y después 4K/2K. En RE: 282 borradores frente a 116 finales. **[CONFIRMA]** el borrador del catálogo de RIUI.

---

## 7. Interpretación y movimiento

- **ACTING en microacciones observables:** «a held breath, a slight tightening around the eyes, a swallow, a jaw setting, a single slow blink» [RE #471→#473]; «THE FEELING IS FELT AND NEVER PERFORMED», «THE TEARS ARE ALMOST NOTHING» [IVY].
- **Vida constante:** «natural, uneven blinking; small eye movements and refocusing» [RE #678→#684]; «EVERY BODY IS ALIVE AT ALL TIMES» [IVY].
- **Contradicciones físicas explícitas** cuando el modelo simplifica: «HER HEAD GOES ONE WAY AND HER EYES GO THE OTHER» [SW #9→#11].
- **Ritmo:** «Nobody ever walks or strolls» [RE #582→#585]; «THE WALK IS CASUAL … weight rolling heel to toe» [EN #7→#9]; «every stage is played in full … never compressed into one flowing move» [IVY #124→#125].
- **Animación estilizada:** «hand-keyed at 20 drawings per second … smear frames»; efectos «at 14 to 18 drawings per second, each drawing held»; «ANIMATION STYLE OVERRIDE … not live action, not motion capture and not smooth CG» [RE #206→#209]. En 3D de largometraje: anticipación, asentamiento con un poco de overshoot, slow-in/slow-out [IVY].
- **Gestos no pedidos se prohíben por su nombre** cuando aparecen: «SHE NEVER PUFFS OR BLOWS … HER CHEEKS NEVER INFLATE» [IVY #134→#137].
- **[CONFIRMA]** sin gestos finos de dedos: El muestreo evita la manipulación fina y, cuando hay acción de manos, la saca del encuadre [ZARA #23→#24].

---

## 8. Negaciones: cómo las usa

- **[CONTRADICE] «Sin bloque de negativos en Seedance».** El muestreo no usa un bloque genérico de negativos, pero sí **muchísimas negaciones en línea, siempre atadas a una afirmación concreta**: «It is a can, never a bottle, never a glass» [ZARA #26→#33]. El patrón es: AFIRMAR → «never X, never Y» con las sustituciones concretas que el modelo tiende a hacer.
- **El título del bloque es positivo** y la lista de negaciones va dentro.
- **[CONTRADICE parcialmente] «Sin niebla en Seedance».** El muestreo prohíbe la atmósfera *decorativa* («No plumes, no banks, no wisps, no beams, no rays»; «THE AIR IS COMPLETELY CLEAR» [IVY #92→#95]), pero cuando el humo es argumental lo pide con fuerza: «THE SMOKE IS REAL … never thin … far more smoke than air» [RE #547→#549, #586→#589]. La regla útil es «atmósfera = cero salvo que sea argumental, y entonces se declara como objeto físico con volumen», no «nunca niebla».
- **Contención de sangre o daño:** «VERY LITTLE BLOOD: no flowing … no dripping …» [SW #26→#27]; «Clean, unmarked skin … debris never leaves anything» [RE].

---

## 9. Audio y diálogo

- **Música: nunca en el clip.** «NO MUSIC — CRITICAL» / «NO BGM», con la lista de lo que no puede sonar [ZARA, IVY]. Audio «fully diegetic», listado sonido a sonido, con el espacio acústico descrito («very large hard-surfaced room with a long cool reverb off glass, stone and plaster» [SW #9]). **[NUEVA][LINT]**
- **THE SCRIPT:** «the only words spoken in this take, spoken exactly as written, in this order, each by its assigned speaker. Nothing improvised, added, paraphrased, reordered, or skipped» [SW, RE]. **[CONFIRMA]** el diálogo en idioma original de RIUI y le añade la fórmula anti-improvisación.
- **Idioma y acento explícitos:** «in Korean with natural native pronunciation» [RE #417→#421]; «in ENGLISH, spoken with a natural BRITISH accent, each voice pitched a touch lower than its reference» [RE #153→#156].
- **Prosodia por línea:** «'Peaches.' … a statement … never a rising inflection», con un gesto de cabeza que acompaña la entonación [ZARA #62→#63].
- **Cortes y frases:** «Cuts fall between lines and never inside a word».
- **Destinatario del diálogo:** «talking to the man on the floor, NEVER TO THE CAMERA … always a visible second person in the frame» [SW #27→#28]; «EYELINES: nobody ever looks into the lens … Every look has a target inside the room» [ZARA #25→#34]. **[LINT][NUEVA]** Todo diálogo debe tener un destinatario dentro del encuadre o de la geografía. La excepción explícita es «THE FOURTH WALL» [RE #696→#698] y el videoclip [MV].
- **Lip-sync con audio adjunto:** «The attached clip @Video 1 is the sole and complete audio source»; «every closed consonant lands as a complete visible lip seal»; «THE MOUTH IS ALWAYS VISIBLE AND ALWAYS READABLE … hands below the collarbone» [MV, RE]. **[CONFIRMA]** el @audioN de RIUI y añade la visibilidad de la boca.
- **Sin diálogo:** «ABSOLUTELY NO DIALOGUE» + «THE MOUTH NEVER FORMS A WORD» [IVY]; sonidos vocales no verbales contados («only two sounds come from a voice … neither is a word» [RE #392→#393]). **[CONFIRMA]** «nadie habla» y lo refuerza con la boca.
- **Llamadas y voces internas:** «THE CALL IS INSIDE HER HEAD: NO earpiece … ears are bare» [ZARA #24→#30].

---

## 10. Tabla síntoma → arreglo (para el asistente y el §8 de la biblia)

| Síntoma | Arreglo observado | Origen |
|---|---|---|
| Copia el vestuario de la referencia de voz o cara | «governs face, hair, voice … never for her outfit. Outfit comes only from her sheet» | RE #27→#28 |
| Reproduce el encuadre del plate | «controls geography … only; its framing is never reproduced» / «THE VANTAGE IS NEW» | ZARA #8, UNH |
| La luz del plate contamina la escena | Bloque «… — CRITICAL, THIS OVERRIDES THE PLATE COMPLETELY» + exposición en stops | IVY |
| Objeto de tamaño erróneo | Tamaño en cm + comparación con un objeto común | RE #46→#47, ZARA #45→#51, IVY #87→#88 |
| Objeto sustituido (lata → botella) | Afirmación + «never a bottle, never a glass» | ZARA #26→#33 |
| Mira o habla a cámara | Bloque EYELINES / destinatario visible en el encuadre | ZARA #25→#34, SW #27→#28 |
| Personajes que cambian de lado | SCREEN POSITIONS «never swap sides» + mapa | RE #553→#557 |
| Puerta doble o que abre mal | Número, bisagra y sentido de apertura | RE #412→#416, IVY |
| Personaje duplicado | «ONE AT A TIME», «NO DUPLICATE …», «THE DOUBLE NEVER WALKS» | IVY #51→#52, RE #522→#528 |
| Ojos que brillan por el efecto | «eyes … never glow» en cada fotograma | RE #62→#65 |
| Heridas o suciedad que van y vienen | Quitar la herida y fijar «clean unmarked skin» | RE #128→#145 |
| Movimiento realista en una peli animada | «ANIMATION STYLE OVERRIDE» + dibujos por segundo | RE #206→#209, #302→#304 |
| Acción resumida en un solo gesto | «every stage is played in full» | IVY #124→#125 |
| Gesto espontáneo no deseado | Prohibirlo por su nombre y sinónimos | IVY #134→#137 |
| Demasiados planos para la duración | Partir en 3 planos y 10 s | IVY #52→#53 |
| Partículas o niebla decorativas | «THE AIR IS COMPLETELY CLEAR» | IVY #92→#95 |
| Humo argumental demasiado fino | «real, heavy, volumetric … never thin» | RE #547→#549 |
| Aparece un auricular | «NO earpiece … ears are bare» | ZARA #24→#30 |
| Frase leída como pregunta | Prosodia: «a statement, never a rising inflection» + gesto | ZARA #62→#63 |
| Caras en pantallas que hablan | «THE SCREEN FACES ARE NOT ALIVE» | RE #437→#443 |
| Un golpe afecta a dos | «Each strike hits ONE … only that one reacts» | ZARA #39→#40 |
| Personaje pequeño respecto a los demás | «TRUE ADULT SCALE: eyes level with …» | ZARA #35→#36 |
| Texto ilegible en el decorado | «abstract mark-making with no legible characters» | IVY #121→#124 |
| Objetos que se mueven solos | «NO OBJECT MOVES BEFORE A HAND OR A BODY HAS TOUCHED IT» | IVY |
| Paso teatral | «THE WALK IS CASUAL … heel to toe» | EN #7→#9 |
| Acento o tono de voz erróneo | Idioma + acento + «pitched lower than reference» | RE #153→#156 |
| Recuento que cambia (anillos, nombres) | «exactly N … never duplicated» | RE #712→#718, #460→#462 |
| La referencia adjunta se transforma (cara, vestuario, lugar u objeto redibujados) | No repetir su descripción detallada en el texto: apodo visual + qué gobierna la referencia + colocación, estado, acción y escala; la descripción completa solo si no hay imagen adjunta | usuario + skills (scenecraft, banana-pro-director) |

---

## 11. Propuestas concretas para el linter de RIUI

1. **Seedance, CRITICAL ≤ 4 → aviso, no error.** El muestreo usa una mediana de 5 y un máximo de 13 con buenos resultados. Que sea un aviso a partir de 8.
2. **Seedance, sin bloque de negativos → permitir negaciones en línea** si van en la misma frase que una afirmación (heurística: «never/no X» tras una oración afirmativa del mismo bloque).
3. **Seedance, niebla → solo si el plano no declara la atmósfera como argumental.**
4. **Nuevo:** cada `@ref` necesita una frase de gobierno (governs/controls/only/never for).
5. **Nuevo:** si el plano usa un plate y el estado de luz difiere → exigir OVERRIDE.
6. **Nuevo:** multiplano → cabecera de tiempos que sume la duración, y aviso si hay más de 1 plano cada 2,5 s o más de 10 planos.
7. **Nuevo:** NO MUSIC / NO BGM en todo vídeo con audio.
8. **Nuevo:** diálogo → THE SCRIPT con la fórmula anti-improvisación, el idioma y el destinatario (o «FOURTH WALL» explícito).
9. **Nuevo:** si se menciona una puerta → número, bisagra y sentido de apertura.
10. **Nuevo:** si hay dos o más personajes en el encuadre → SCREEN POSITIONS.
11. **Límite de caracteres por modelo y plataforma desde el catálogo** (Krea puede no tener el mismo techo que Higgsfield: hay que medirlo).
