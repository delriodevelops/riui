# Mejorador de prompts: checklist y procedimiento

Basado en las 1507 generaciones revisadas (ver `patterns.md` para las reglas y sus citas). Pensado para el asistente de RIUI: recibe un prompt (o un plano) y lo devuelve reescrito, con una lista de cambios y su motivo.

## A. Entradas que necesita (si falta alguna, preguntarla o marcarla como supuesto)

1. **Modelo de destino** (Seedance / HappyWan / MAGI-2 / Kling / Seedream / NBP / GPT Image) y su límite de caracteres en el catálogo.
2. **Tipo de pieza:** plate de lugar · hoja de personaje, prop o vehículo · hoja de voz · plano a partir de un fotograma · secuencia multiplano · extend (hacia delante o hacia atrás) · edit.
3. **Duración, resolución y modo** (borrador o final).
4. **Referencias adjuntas,** con su handle y qué debe gobernar cada una.
5. **Personajes en el plano:** apodo visual, altura en cm, vestuario del estado actual y voz. Si el personaje ya viaja como referencia adjunta, anota qué imagen lo representa y no copies su descripción.
6. **Lugar:** mapa (puntos cardinales y metros), puertas y fuentes de luz; estado de luz si difiere del plate.
7. **Diálogo** (frases literales, idioma, acento, destinatario) o «sin diálogo».
8. **Qué falló en la generación anterior** (síntoma observado), si es una iteración.

## B. Procedimiento de reescritura (en orden)

1. **Clasifica y elige la columna vertebral** del modelo (`patterns.md` §1). Reordena los bloques existentes en ese orden sin perder contenido.
2. **Cabecera de tiempos** (multiplano): `N shots. Total X s — shot 1 runs a–b s …`. Comprueba que suma la duración. Si hay más de 1 plano cada 2,5 s o más de 10 planos, propón partirlo (IVY #52→#53).
3. **Referencias:** a cada `@handle` le añades qué gobierna y qué no («governs face, hair, voice … never her outfit»; «controls geography … its framing is never reproduced»). **No re-describas lo que ya está en la imagen adjunta:** repite solo el apodo visual, el estado/colocación/acción, la escala que la imagen no lleva y los locks cortos; si repites la descripción detallada de la cara, el vestuario, el lugar o el objeto, el modelo redibuja la referencia y la transforma.
4. **Conflicto plate ↔ escena:** si la luz o el estado difiere del plate, escribe un bloque «… — CRITICAL, THIS OVERRIDES THE PLATE COMPLETELY» con exposición o estado concretos.
5. **Personajes:** si el personaje NO tiene referencia adjunta, descripción completa en el prompt (altura en cm, piel, pelo, prendas, joyas contadas, voz). Si SÍ tiene referencia adjunta (hoja, cara o vestuario), NO repitas su descripción: usa el apodo visual + «identity, hair and outfit come unchanged from the attached reference» + «THIS SCENE:» con su estado y acción + prohibiciones propias. Si hay dos parecidos, añade un bloque de diferencias «never merge».
6. **Geografía:** mapa del mundo (cardinales + metros) + SCREEN POSITIONS si hay dos o más personajes + puertas (número, bisagra y sentido de apertura) + lo que nunca se ve. Con plancha adjunta, describe cámara y colocación, no vuelvas a describir la arquitectura.
7. **Objetos:** tamaño en cm + comparación con un objeto común (aunque haya referencia: la imagen no lleva escala); recuentos «exactly N»; estado (mojado o seco, abierto o cerrado) respecto al plano anterior; «no object moves before a hand or body touches it». Si el objeto tiene referencia adjunta, no repitas su diseño ni su descripción.
8. **Cámara:** LENS LOCK por plano (mm + grados); movimiento único declarado como excluyente («panning only — no tilt, no push…»); el primer fotograma ya está en acción.
9. **Interpretación:** microacciones observables; destinatario de cada mirada; vida constante (parpadeo irregular); ritmo (camina o corre; «every stage played in full»).
10. **Atmósfera:** por defecto «the air is completely clear». Si el humo, la lluvia o la niebla son argumentales, descríbelos como un objeto físico con volumen y continuidad.
11. **Audio:** NO MUSIC / NO BGM; sonidos diegéticos listados; espacio acústico. Con diálogo: THE SCRIPT (fórmula anti-improvisación + idioma + acento + prosodia por línea + destinatario + «cuts between lines»). Con audio adjunto: «sole and complete audio source», sellos de labios y boca siempre visible.
12. **Negaciones:** convierte cualquier bloque genérico de negativos en negaciones en línea atadas a una afirmación («It is a can, never a bottle, never a glass»). Los títulos de bloque, en positivo.
13. **Síntoma previo:** si viene de una iteración fallida, aplica la fila de la tabla síntoma → arreglo (`patterns.md` §10) como un bloque CRITICAL nuevo con título afirmativo.
14. **CRITICAL:** prioriza. Lo específico de este plano va arriba; si hay más de 8, fusiona los afines.
15. **LOCKS** al final: un resumen de una línea por bloqueo.
16. **Reglas propias del modelo** (linter de RIUI): longitud, «IF ANY…» de HappyWan, sin grano en MAGI-2, NO ON-SCREEN TEXT, sin nombres ni edades, y sin repetir la descripción de un asset que viaja como referencia adjunta (`reference-redescription`).
17. **Salida:** el prompt reescrito + una lista «cambio → motivo» + los supuestos hechos + el aviso de coste si se va a generar (lo lanza el usuario).

## C. Checklist rápido (sí/no)

- [ ] Columna vertebral del modelo en orden
- [ ] Tiempos que suman la duración (multiplano)
- [ ] Cada referencia con su frase de gobierno
- [ ] Cada referencia adjunta SIN re-describir: apodo + estado/acción + escala; descripción completa solo si no hay imagen adjunta
- [ ] OVERRIDE si la escena contradice al plate
- [ ] Personajes completos + altura + voz + «THIS SCENE» (o apodo + referencia si ya están adjuntos)
- [ ] Mapa del mundo + posiciones en pantalla + puertas
- [ ] Tamaños en cm y recuentos exactos
- [ ] Óptica en mm y grados; movimiento único
- [ ] Destinatario de miradas y diálogo; nada a cámara (salvo cuarta pared explícita)
- [ ] Atmósfera limpia o argumental declarada
- [ ] NO MUSIC; audio diegético; THE SCRIPT literal
- [ ] Negaciones en línea, no en bloque
- [ ] NO ON-SCREEN TEXT
- [ ] LOCKS al final
- [ ] Longitud dentro del límite del modelo

## D. Ejemplos antes → después (iteraciones reales)

**1. Escala de objeto (RE #46→#47, Seedance)**
- Antes: «a small cube about the size of a small clementine, roughly 6 cm across, sitting nicely in her palm with her fingers able to close around it.»
- Después: «a tiny cube about 4 cm across — the size of a large walnut — small enough that her fingers close easily all the way around it, sitting small in the middle of her palm.»
- Por qué: en pantalla salía más grande de lo pedido. Se bajó la medida, se cambió la comparación por un objeto más pequeño y se describió la relación física con la mano.

**2. La referencia arrastra el vestuario (RE #27→#28, Seedance)**
- Antes: «the attached video character references are the single source of truth for each woman's face, hair, outfit, voice and emotional performance. Each outfit matches its reference garment for garment.»
- Después: «… for each woman's face, hair, voice, facial expressions and emotional performance — never for her outfit. Each woman's outfit comes only from her lounge sheet — @re-daye-lounge …»
- Por qué: las hojas de voz llevaban otro vestuario. Cada referencia gobierna solo lo suyo.

**3. Hablar a cámara (SW #27→#28, Seedance)**
- Antes: las frases sin destinatario explícito; la actriz las decía al objetivo.
- Después: un bloque nuevo «SHE IS TALKING TO THE MAN ON THE FLOOR, NEVER TO THE CAMERA — CRITICAL: both lines are spoken DOWN at the man lying on the floor at her feet, and he is physically in frame below her … chin lowered».
- Por qué: un diálogo sin destinatario dentro de la escena se va al objetivo.

**4. Prosodia (ZARA #62→#63, Seedance)**
- Antes: la línea «Peaches.» solo como texto del guion.
- Después: un bloque «THE WORD PEACHES — CRITICAL»: se dice como afirmación, nunca con entonación ascendente, con la barbilla bajando sobre la palabra.
- Por qué: salía como pregunta. La entonación se fija con palabras y con un gesto corporal que la acompaña.

**5. El plate contradice la escena (IVY, Seedance)**
- Antes: la escena nocturna usaba el plate del dormitorio (lámpara y guirnalda encendidas) y heredaba esa luz.
- Después: «THERE IS NO LIGHT IN THE ROOM — CRITICAL, THIS OVERRIDES THE PLATE COMPLETELY: the supplied bedroom plate shows the desk lamp on … THAT IS ENTIRELY GONE … THE EXPOSURE SITS FOUR STOPS UNDER DAYLIGHT».
- Por qué: la referencia gana a la descripción salvo que el prompt declare la prioridad de forma explícita.

**6. Demasiados planos (IVY #52→#53, Seedance)**
- Antes: 11 planos en 30 s en una sola generación.
- Después: 3 planos en 10 s; el resto, en generaciones separadas.
- Por qué: con menos de ~2,5 s por plano el modelo comprime o salta acciones.
