# Diario de HANAMI

Lo que se hace, en orden, con el porqué y lo que cuesta. Es la materia prima del vídeo demo (`GUION_DEMO.md`). Cada entrada dice qué captura la acompaña (`capturas/`).

---

## 18/12/2026 · Día 1: de cero a 12 planos, sin gastar

**14:00 · La idea.** Encargo: «un corto de 1 minuto, cinemático, de terror. Los malos son máquinas robóticas con formas de animales. En Japón, en mitad del festival de la sakura. Un grupo de 3 amigos.» No hay ninguna clave conectada: ni modelo de lenguaje en la app ni Krea.

**14:02 · Lo monta Claude por MCP.** En vez de la ingesta de la app (que necesita la clave de un modelo de lenguaje), el proyecto lo crea un cliente MCP con su propio modelo, usando las herramientas de RIUI. Así se enseña que RIUI funciona con el modelo de cada uno.
- Primero lee la biblia de producción (`read_bible`). Las reglas condicionan todo lo que viene después.
- `create_project` → `update_script` → `update_bible` → 7 × `create_asset` → 12 × `add_shot` → 2 × `set_voice`.

**Decisiones de oficio, y de dónde salen:**
| Decisión | Por qué (biblia) |
|---|---|
| Un solo lugar, recto, de 120 m, con el canal a la izquierda y los puestos a la derecha | §4: un mapa con distancias fijas, igual en todos los planos |
| Dos estados de luz: farolillos encendidos (planos 1–4) y solo luna (5–12), con el cambio dentro de un único plano (el 5) | Luz verbatim en todos los prompts; un solo plano carga con el cambio |
| Recuentos: un ciervo hasta el plano 9, siete desde ahí, un solo zorro y una sola cámara | §4 y §8: «dos maletas» en EL ANDÉN |
| Los amigos nunca cruzan sus lados del encuadre | §10: bloqueo de eje |
| Las máquinas se mueven a pasos, con un chasquido de servo, sin sonidos de animal | Solo lo visible y lo audible (shotcaller) |
| Medidas en todos los objetos: ciervo de 1,5 m, la cruz a la altura de la cintura; zorro tan largo como la viga del torii (7 m) | §3: «el tren de juguete» |
| El diálogo, en español y con destinatario: «dicho a sus amigos, nunca a cámara» | §10: habla o mira a cámara |
| Sin sangre, sin texto en los farolillos, sin niebla, sin música | Prohibiciones de la biblia y §10 |
| Planos de entre 3 y 7 s; 12 planos = 60 s | §8: menos de ~2,5 s por plano no funciona |

**14:08 · El linter pilla las edades.** Las fichas decían «late twenties» y «around thirty». La biblia prohíbe las edades en el prompt, así que se quitaron de la descripción.

**14:10 · La cotización destapa un fallo del motor, antes de gastar.** Al cotizar la cara de Lucía (Nano Banana 3, ~0,034 $), el prompt de la cara incluía el impermeable amarillo, los vaqueros y la cámara. Eso contradice su propia línea «a plain neutral top» y la regla de castkit: la cara primero y la ropa después.
- Arreglo en `src/lib/prompting/castkit.ts`: la cara se queda solo con las frases de rasgos y cuerpo; la ropa va al vestuario y a la hoja. Test añadido.
- **Para el vídeo:** es justo el valor de «cotizar antes de generar». El prompt se lee antes de pagar.

Prompt de la cara de Marta tras el arreglo:
> A chest-up character reference photograph of one person, head dead-on to camera… A Spanish woman, 170 cm, pale skin, light hazel eyes, long wavy auburn hair gathered in a loose low bun with a few strands free at the temples. / A plain neutral top with no logos…

**14:14 · Primera captura.** Recorrido por la app con el proyecto recién montado: Inicio (lo que falta, en orden), Guion, Recursos (la ficha de Lucía) y Planos (plano 6 «La reverencia» con `@ciervo` y `@paseo-del-canal` y el prompt compilado).
→ `capturas/01_proyecto-desde-cero_app.mp4` (87 s, 2400×1350)

**Estado al final del bloque:**
- Guion, biblia, 7 assets, 12 planos (60 s) y la voz diseñada de Dani y Lucía.
- Gastado: 0 €.
- Siguiente: conectar Krea → referencias → plancha y barrido 360° → fotogramas → voces → los 5 planos clave.

**Pendiente en el motor** (sale de esta prueba):
- El prompt del fotograma (imagen fija) incluye la acción cronometrada del vídeo («from 3 s to 5.5 s…») y la luz de los dos estados de la biblia a la vez. Funciona, porque la nota del plano dice cuál toca, pero sería más limpio que el motor escribiera solo el estado del plano y el instante inicial.
- ~~La app no tiene todavía el «barrido 360°» de una localización.~~ Hecho: ficha del lugar → «Barrido 360°» (Seedance desde la plancha) → «Sacar 8 ángulos» (gratis, ffmpeg). Cada ángulo queda con su @ (`@paseo-del-canal-180`) y cualquiera puede pasar a contraplano con un clic. También por MCP: `quote_generation` con target `sweep` → `generate` → `take_sweep_angles`.

## Día 1, bloque 2: barrido 360°, generar fuera y presupuesto

- **Barrido 360°** terminado y probado con el proveedor de prueba en EL ANDÉN (0 €).
- **Generar fuera sin API:** se puede subir el clip de voz, el audio de cada frase y el vídeo del barrido. Las referencias de cada prompt se descargan con un clic y llevan su etiqueta (`@image1`, `@audio1`…).
- **ElevenLabs:** clave puesta. Plan Creator con 217.518 créditos. La voz funciona por API. La imagen y el vídeo por API piden plan Pro (respuesta de la API: *paid_plan_required*).
- **Krea:** clave puesta. No da el saldo por API, así que se apunta en Ajustes y RIUI resta lo que genera.
- **Presupuesto de HANAMI** con el catálogo: $7,20 conocidos (barrido $1,03 y 60 s de vídeo $6,17) + 25 imágenes con Nano Banana Pro, que no tiene precio publicado (con Nano Banana 3 serían ~$0,84) + 470 créditos de voz.
- Gastado: 0 €.
- Capturas: `02_ajustes-saldos.png`, `03_presupuesto-y-saldos.mp4`, `04_presupuesto-inicio.png`.

## Día 1, bloque 3: referencias, luz por plano y que nadie se quede quieto

**Caras (Nano Banana Pro).** Lucía, Dani y Marta, a la primera. → `05_tres-caras-generando.mp4`, `06_tres-caras.png`

**Dos fallos del motor, pillados al leer los prompts antes de pagar:**
- El vestuario volvía a describir la cara. Ahora el prompt de vestuario solo lleva la ropa (`wardrobeOnly`).
- La plancha mezclaba farolillos encendidos y apagados. Nacen los **estados de luz**: una luz común y, por separado, «lanterns on», «lanterns off» y «lanterns going out» (este último cambia durante el plano 5). Cada plano elige el suyo. → `07_estados-de-luz.png`, `08_luz-del-plano.png`

**Plancha, vestuarios y atrezo (Seedream 5 Pro).** Siete imágenes. → `09_lote-referencias-generando.mp4`, `10_recursos-con-referencias.png`
- La plancha respeta el mapa: canal y farolillos a la izquierda, puestos a la derecha, torii al fondo.
- Los vestuarios mantienen la cara de cada uno.
- El kitsune salió sobre un torii de juguete. La descripción decía dónde estaba. Se quitó y se repitió: el torii desapareció, pero los ojos siguen encendidos. Se queda así, porque el plano 11 controla cuándo se encienden.

**Hojas (Nano Banana Pro).** Las tres, bien: cara y vestuario coinciden y el reloj de Dani está en la muñeca correcta en las dos vistas.

**Barrido 360° (Seedance 2.5, ~0,51 $).** Gira unos 180° hacia la izquierda, a velocidad irregular, y luego se confunde y vuelve a la vista principal.
- RIUI ahora acepta el segundo real de cada ángulo, y se guardan solo los 5 filmados: 0°, 315°, 270°, 225° y 180°.
- → `11_hojas-y-barrido-generando.mp4`, `12_barrido-fallido-cada-0-25s.jpg`, `13_barrido-con-sus-angulos.png`

**Nadie quieto mientras otro actúa** (petición del usuario):
- Con dos o más personas, el prompt de vídeo pide que todos respiren, se muevan y reaccionen a su ritmo.
- El linter avisa, con el nombre, de quien sale sin acción propia.
- Se reescribieron 8 planos con la acción, la microacción y la microexpresión de cada uno, con segundos.

**Gastado en Krea:** 3 caras + 8 imágenes de Seedream + 3 hojas, todas sin precio publicado, y el barrido (~0,51 $).

**Siguiente:** los fotogramas de los 12 planos.

## Día 1, bloque 4: el primer lote de fotogramas y por qué salió mal

- **Lote 1:** 9 fotogramas con Nano Banana Pro y el contraplano con Seedream 5 Pro (captura 14, la grabación del storyboard generándose; captura 15, la hoja de contactos del lote).
- **Lo que falló** (lo vio el usuario: «los personajes no son consistentes», «el escenario a veces tampoco», «la composición también es horrible»):
  - Todos los planos de grupo salieron como un póster: los tres en fila, centrados y de frente.
  - El plano 10 («desde detrás») salió de frente; el 9 (picado) salió a la altura de los ojos.
  - De espaldas, Lucía perdió la melena a lo garçon.
  - El plano 6 tiene aspecto de CGI, el ciervo con cara de máscara humana y un puente inventado.
- **Lo que estaba bien:** las referencias llegaban (Krea, `image_urls`, comprobado contra el esquema del modelo). De frente, las caras se respetan (planos 9 y 10). El contraplano salió correcto: canal a la derecha, puestos a la izquierda y sin torii.
- **Por qué:** la cámara iba al final de 7.000–8.000 caracteres de acción; «izquierda, centro, derecha» se repetía en cada plano y en la biblia; todas las cámaras estaban en el eje del paseo.
- **Arreglo en el motor:** el fotograma abre con la cámara, después la composición y luego la acción. De espaldas manda el panel trasero de la hoja. Fuera las reglas de sonido.
- **Arreglo en los datos:** cámaras fuera del eje y con algo en primer término (planos 1, 5, 9, 11); el orden en pantalla escrito como «más cerca del canal / de los puestos»; la regla de la biblia dice «grupo suelto a distintas profundidades, nunca en fila».
- **Seedream 5.5:** existe en Krea (`bytedance/seedream-5-5`) y ya está en el catálogo. Ojo: en Krea, Seedream (5 Pro y 5.5) solo acepta referencias de estilo (`style_images`), no de contenido.

## Día 1, bloque 5: la revisión del usuario y el decorado

- **La revisión, plano a plano:**
  - **Plano 1:** la ropa y el pelo no son los de las referencias, y el escenario «parecido, pero no el mismo».
  - **Plano 3:** las de la foto no se parecen en nada.
  - **Plano 4:** el mejor; solo falta el torii al fondo.
  - **Plano 5:** el que más respeta todo, pero con una composición «vaga, no parece de película».
  - **Plano 8:** correcto, pero «como si no hubiese un director de fotografía».
  - **Planos 9, 10 y 11:** «sintéticos, horribles, sin alma». El lugar, la luz y la atmósfera se van perdiendo de un plano a otro.
- **La causa de fondo:** cada fotograma se generaba desde cero y tenía que resolver a la vez el lugar, el encuadre, la luz y tres identidades.
- **El arreglo, un paso nuevo, el decorado:**
  - Es el lugar vacío desde la cámara del plano, hecho desde la plancha. Se aprueba el encuadre y luego el fotograma mete al reparto como edición de ese decorado.
  - En la app es una vista nueva, «Decorado», junto a Fotograma y Vídeo (captura 16). En el MCP es `target: "set"`.
- **La luz:** «solo luz de luna azul» daba el azul eléctrico de CGI. Se añaden prácticos: farolas de sodio lejanas, el resplandor de la ciudad y reflejos en la piedra húmeda.
- **Precios reales de Krea** (panel de gasto): Nano Banana Pro 2,25 $ por 15 imágenes (0,15 $ cada una), Seedream 5 Pro 0,54 $ por 9 (0,06 $) y el barrido 0,514 $. Ya están en el catálogo y los presupuestos dan cifra.
- **Gastado hasta ahora:** 3,30 $.

## Día 1, bloque 6: clips sin fotograma

- **Decisión del usuario:** probar a generar los clips directamente, sin fotograma de inicio, solo con referencias y texto. La ley 6 lo permite con aviso.
- **En la app:** un selector por plano en la vista Vídeo, «Animar desde el fotograma / sin fotograma, solo con referencias» (captura 17). Antes, un plano con fotograma lo usaba siempre como inicio.
- **En el motor:** el prompt de Seedance llevaba el mapa del lugar dos veces; ahora va una.

## Día 1, bloque 7: el découpage, de nuevo

- **La crítica del usuario a los clips de prueba:** no había découpage ni actuación. Los amigos no hablaban ni se reían. El flash no tenía reacción. Marta miraba hacia arriba en vez de hacia atrás. El ciervo aparecía «de forma horrible». Las luces se volvían a encender. Salían trípodes y cámaras fijas. Y el zorro aparecía de la nada sobre un torii que ya se veía.
- **El modelo:** Seedance 2.6. Admite de 4 a 30 s, hasta 30 imágenes de referencia, y no tiene 480p, así que el proyecto pasa a 720p.
- **Ocho clips multiplano, 88 s, sin fotograma** (solo referencias):
  1. **El paseo:** charlan y se ríen. «¡Esperad, que os hago una foto!».
  2. **El flash:** posan; el flash los ciega. «¡Ay, joder, que me he quedado ciego!» / «¡Avisa, tía!».
  3. **La foto:** Lucía la agita para revelarla. Inserto con el ciervo. Marta mira hacia atrás: no hay nada.
  4. **Como en Nara:** el ciervo ya está en el paseo, torpe e inofensivo. «¡Ay, qué mono!». Reverencia y mano tendida.
  5. **Las cuchillas:** la cara se abre (doce cuchillas curvas de cromo) y todos los farolillos se apagan a la vez. «¡Corred!».
  6. **Corred:** en contraplano salen más ciervos de detrás de los puestos, entre los troncos y desde el canal. Siete.
  7. **El zorro:** salta del bosque de cedros junto al torii, plano detalle del aterrizaje, nueve colas, ojos rojos.
  8. **Dispara:** «No mires. Dispara.». Blanco.
- **En la biblia:** cámara en mano en todo el corto, un bosque de cedros en la geografía, farolillos «todos o ninguno», reglas que ya no dependen del número de plano, y nada de trípodes ni de equipo de rodaje.
- **En el motor**, al leer los prompts compilados:
  - el look de la biblia no llegaba a Seedance;
  - la regla de posiciones chocaba con los cortes;
  - la luz que se apaga se trataba como fija.
  Ya están arreglados y el arreglo tiene test.
- **Exportado** en `demo/hanami/clips/` (prompts y referencias). El editor de planos del clip, en la captura 18.
- **Pendiente:** la plancha con los farolillos apagados (principal y contraplano), las voces de los tres y un primer clip de prueba. Todo con presupuesto antes.
