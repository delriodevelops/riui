# Biblia de producción de RIUI

**Qué es esto.** Es el conocimiento de oficio sobre el que se construye la app: qué funciona para que un storyboard o un vídeo generado con IA sea coherente de un plano a otro. Todo sale de pruebas reales: la escena «EL ANDÉN», generada con GPT Image, MiniMax H3, HappyWan y Seedance 2.5 en diciembre de 2026; las skills de Joey (en [`skills/`](../skills/README.md)) y cinco vídeos-guía (resumidos en el §9).

**Cómo se usa.**
- El código no inventa criterio: aplica lo que está aquí.
- Si una regla cambia, se cambia aquí primero y después en el código (`src/lib/prompting/`, `src/lib/prompting/lint.ts`).
- Cada regla lleva su origen entre corchetes:
  - **[skill]** viene de una skill;
  - **[vídeo]** viene de los vídeos-guía;
  - **[prueba]** la comprobamos nosotros generando.

---

## 1. El principio

**La coherencia no se pide, se construye.** Un modelo de imagen o de vídeo no recuerda nada entre una llamada y otra. Todo lo que tiene que mantenerse igual (caras, ropa, lugar, luz, estado de los objetos, posiciones) tiene que llegar en cada petición. Puede llegar de dos maneras:

1. **Como imagen de referencia.** Es lo que mejor se conserva: identidad, vestuario, diseño de un objeto, arquitectura.
2. **Como texto idéntico** repetido en cada prompt: luz, acabado, reglas.

Las relaciones espaciales (dónde está cada cosa respecto a otra) **no se conservan de forma fiable con texto**. Tienen que fijarse en una imagen: el fotograma de inicio de cada plano. **[prueba]**

---

## 2. El pipeline que funciona

```
GUION
  → BIBLIA         análisis: personajes, localización, atrezo, luz/hora, mapa del lugar, reglas
  → REFERENCIAS    castkit (personajes) · scenecraft (localización y atrezo)
  → FOTOGRAMAS     un fotograma fijo por plano, compuesto con las referencias (scenecraft)
  → QC             revisar cada fotograma contra la biblia antes de animar
  → VÍDEO          cada plano se anima desde SU fotograma (image-to-video), clip a clip
  → QC             fotogramas del clip con ffmpeg, contra la biblia
  → MONTAJE        etalonaje único + concat + sonido
```

**Por qué fotograma por plano y no un único prompt para toda la secuencia.** **[prueba]** El 18/12/2026 generamos la escena completa en un solo prompt multiplano, con HappyWan (26 s) y con Seedance 2.5, con prompts de unos 20.000 caracteres llenos de normas.
- **Lo que se mantuvo:** caras, ropa y cortes exactos.
- **Lo que falló:** el espacio. El tren tenía otro tamaño y otra posición en cada plano, la maleta cambiaba de lado y salía una segunda maleta. Tomás no aparecía en el plano general y luego salía «de la nada».

Reforzar el texto arregló unas cosas y estropeó otras. Con un fotograma por plano, el espacio queda fijado en la imagen y el modelo de vídeo solo tiene que mover lo que ya está.

---

## 3. Referencias: cada una aporta una sola cosa

| Rol | Qué aporta | Qué NO aporta | Modelo recomendado |
|---|---|---|---|
| `face` (face lock) | Identidad: huesos, piel, ojos, pelo | Ropa, luz, fondo | **Nano Banana Pro** [vídeo, skill] |
| `outfit` | Vestuario prenda a prenda | Cara (se corrige con la hoja), luz | **Seedream 5 Pro / 5.5** [vídeo, skill] |
| `sheet` (hoja de 3 paneles) | Cara + vestuario juntos: frente sin cabeza, espalda y cara | Panel ni fondo gris (no se copian a la escena) | **Nano Banana Pro** [skill] |
| `plate` (plancha maestra) | Arquitectura, materiales, paleta, dirección de la luz | Personas | **Seedream** (admite colores HEX) o Nano Banana Pro [skill] |
| `reverse` (contraplano) | El mismo lugar desde el otro lado | — | Edición de la plancha maestra adjuntándola [skill] |
| `object` (atrezo) | Diseño del objeto | **Tamaño**: va en texto, con medidas | Seedream sobre gris [skill] |

**Reglas de las referencias:**
- **Fondo gris plano al 18 %, sin sombras ni luz incrustada.** Las referencias no deben traer su propia luz: la luz la pone siempre el plano. El fondo blanco rebota luz y marca bordes. **[skill, vídeo]**
- **Cada prompt dice qué se toma de cada referencia y qué no.** Por ejemplo: «only her face… its coat and lighting are not used». Sin esa frase, una referencia arrastra la luz o el fondo de otra. **[prueba]**
- **Las referencias se adjuntan en un orden fijo y el prompt las nombra por su posición** (@image1, «the first attached…»). **[skill, prueba]**
- **Una sola cara grande en la hoja.** Varias caras pequeñas se promedian. **[vídeo]**
- **Nada de referencias casi duplicadas.** También promedian las caras. **[skill: shotcaller]**
- **Las propuestas de vestuario se aprueban en texto antes de generar.** **[skill: castkit]**
- **Seedream deforma dedos y desvía la cara.** Se corrige con castkit estación 3 en Nano Banana Pro. **[vídeo]**
- **La referencia de un objeto no lleva escala.** Hay que dar el tamaño en texto y en relación con el cuerpo, por ejemplo «las ruedas son tan altas como ella». En las pruebas, el tren salió de juguete hasta que lo medimos. **[prueba]**

---

## 4. Prompts: reglas comunes a todos los modelos

- **Ni nombres ni edades.** Se usa un apodo visual («the woman in the garnet coat»). El nombre no aporta nada y a veces hace que el modelo invente. **[skill, prueba]**
- **Todo en inglés dentro del prompt.** **[skill]**
- **Se escribe solo lo visible y lo audible.** «She looks stressed» no produce píxeles; «jaw locks, eyes fix on the door» sí. **[skill: shotcaller]**
- **Medidas en vez de adjetivos:** cm, m, km/h, toneladas, grados de campo de visión. **[skill]**
- **Bloques verbatim e idénticos en todos los planos:** luz, acabado de película (FINISH) y la línea NO ON-SCREEN TEXT. Esa repetición sostiene el look. **[prueba]**
- **La línea NO ON-SCREEN TEXT va siempre y sin excepciones.** El texto que existe en el mundo (un cartel) se describe como objeto físico. **[skill]**
- **Las direcciones se anclan al lugar, no al personaje.** «Beside her right boot» cambió de lado en cuanto ella se giró. Escribir «between her and the platform edge» o, como mínimo, la posición en el encuadre (frame-left) para cada vista. **[prueba]**
- **El mapa con distancias fijas es el mismo en todos los planos:** «she at 0 m under the clock, his door 12 m beyond…». **[prueba]**
- **Un recuento para cada objeto único** («exactly one suitcase»), repetido en el primer fotograma del plano donde aparece. **[prueba]**
- **El estado de cada objeto en cada plano** («the envelope is inside the closed pocket from 17 s»). **[prueba]**
- **Nada de gestos finos de dedos:** abrochar hebillas, atar, escribir, enhebrar. Salen irreales. Se simplifican (un clic de presión con el pulgar) y se les da más tiempo. **[prueba]**
- **Los personajes que no deben coincidir se fijan por plano:** quién sale en qué plano y dónde está el que no sale («inside his coach, unseen»). Si no, el modelo lo borra o lo inventa. **[prueba]**
- **Una persona que entra en escena necesita una procedencia física** (sale de un coche, cruza una puerta) para no «aparecer por arte de magia». **[prueba]**
- **Las bocas cerradas y «nobody speaks»** si no hay diálogo. Los modelos de vídeo inventan frases. **[skill, prueba]**

---

## 5. Reglas por modelo (las aplica `src/lib/prompting/`)

### Imagen: scenecraft (planos y planchas)
- **Prosa en 5 párrafos:** escena y encuadre · NO ON-SCREEN TEXT · qué viene de cada referencia · luz · acabado.
- **Sin niebla, rayos ni partículas decorativas.** La atmósfera es densidad del aire que aumenta con la distancia. El vapor solo existe si sale de una fuente visible.
- **El plano de cierre o un retoque se hace como edición de otro plano**, con el formato *Target / Change / Protected*, y no como una generación nueva. Así el lugar queda idéntico al píxel. Es lo que permite «regenerar un plano sin romper la coherencia».

### Vídeo: Seedance 2.x (shotcaller-v2)
- **Espina fija de 16 apartados, en orden:** cabecera, estilo, NO ON-SCREEN TEXT, CRITICAL (máximo 4), assets, mapa geométrico, primer fotograma, óptica, cámara, luz y color, atmósfera, acción cronometrada, física, actuación, audio y locks.
- **Ningún bloque de negativos.** Cada negación va dentro de su apartado.
- **Sin niebla.**
- **Lentes en grados de campo de visión,** con los mm entre paréntesis.
- **Primero los handles de Elements, si los hay.** Nunca se inventan; @imageN solo para subidas sueltas.
- **De 16 a 30 s:** una referencia ancla nombrada en cada tramo y la lente repetida en cada tramo.

### Vídeo: HappyWan (happydirector-v1)
- **Ocho pasadas de director, LOCKS en mayúsculas y un bloque final** que empieza literalmente por «IF ANY OF THE BELOW HAPPENS, THE SCENE IS WRONG:».
- **Límite de 20.000 caracteres,** más unos 12 por cada tag @imageN. Se cuenta con un script, nunca a ojo.
- **Admite humo y niebla.** Se lo toma todo al pie de la letra.
- **Fuerte en VFX y cámara, flojo en diálogo.** **[vídeo]**

### Vídeo: MAGI-2 (magicut-v1)
- **Espina fija de 15 apartados:** sinopsis, cabecera, estilo, NO ON-SCREEN TEXT, CRITICAL (máximo 4), assets, mapa geométrico, primer fotograma, acción cronometrada, luz y color, atmósfera, física, actuación, audio y locks. **[skill]**
- **Límite de 15.000 caracteres.** Duraciones y cortes solo en segundos enteros. **[skill]**
- **Sin grano, halation, bloom, aberración ni destellos.** Es lo contrario que en Seedance, así que el «look» de la biblia no entra en este prompt. **[skill]**
- **Sin niebla y sin bloque de negativos.** Los recuentos («Spoken lines: zero») funcionan mejor que las listas de prohibiciones. **[skill]**
- **Una acción por plano.** Cada cambio de plano cambia a la vez la lente, la altura y el lado. Las lentes salen de la escalera de campos de visión. **[skill]**
- **Tarda más que Seedance:** se afina el prompt antes de lanzar. **[skill]**

### Voz y diálogo (voicesheet-v1, ElevenLabs)
- **Voz diseñada una vez por personaje,** en texto: sexo, rango de edad visible, acento, timbre y actitud. Nunca la edad en números dentro del prompt de imagen. **[skill]**
- **Clip de referencia** con un pangrama fonético etiquetado con emociones, leído con ElevenLabs v4, que es el que entiende las etiquetas. Duración de 5 a 15 s. **[skill] [vídeo]**
- **Vídeo de voz:** el clip sobre un fondo negro, a 720p y en segundos enteros (si redondear corta una sílaba, se redondea hacia arriba). Es como Seedance acepta una voz como referencia. **[skill]**
- **Cada frase de un plano se genera con la misma voz** y se adjunta como audio de referencia. Así la voz no cambia de un plano a otro. **[vídeo]**
- **La frase va en su idioma,** entre comillas, una vez y en orden. Quien no habla tiene la boca cerrada. **[skill]**

### Vídeo: genérico (Kling, MiniMax H3 y los demás)
- **Orden:** cámara → acción concreta con su ritmo → lo que NO se mueve → lo que NO debe aparecer → audio → bloque de estilo fijo. **[prueba: H3]**
- **Primer fotograma + último fotograma** para controlar dónde acaba un plano. **[prueba]**
- **La dirección del movimiento respecto a cámara** («away from camera into the depth»), prohibiendo la contraria. **[prueba]**
- **Movimientos de cámara seguros:** acercamiento, dolly-in, cambio de foco, descenso cenital, seguimiento por detrás. **Arriesgados:** alejamiento y paneo, porque descubren zonas nuevas y el modelo inventa decorado. **[prueba]**
- **Marcas de tiempo** (`[0s-3s] …`) en los clips largos. **[prueba]**

---

## 6. Elegir modelo

| Tarea | Primera opción | Por qué |
|---|---|---|
| Cara / hoja de personaje | Nano Banana Pro | Recomendación de Joey; castkit lo usa por defecto |
| Vestuario, texturas, localización | Seedream 5 Pro / 5.5 | Materiales; admite HEX |
| Fotograma de plano con varias referencias | Nano Banana Pro / 3 | Respeta varias referencias en orden |
| Vídeo con diálogo o actuación | Seedance 2.5 | Lo mejor en diálogo según los vídeos |
| Vídeo con VFX, vapor o cámara | HappyWan | Lo mejor en VFX y cámara; hasta 45 s |
| Controlar inicio y final del plano | Kling 4.x / H3 | Primer + último fotograma |
| Secuencia multiplano larga con cortes limpios | MAGI-2 | Hasta 30 s, 10 imágenes + 5 audios + 5 vídeos de referencia |
| Voz de personaje y frases | ElevenLabs v4 (directo o vía Krea) | Lee etiquetas de emoción; voces propias solo con cuenta directa |

- **Borradores baratos** (480p o el modo borrador) y finales a 1080p. **[vídeo]**
- **Las referencias siempre en alta resolución.** **[vídeo]**
- **Para comparar modelos, todos parten de los mismos fotogramas y referencias.** Si no, la comparación no es justa. **[prueba]**

---

## 7. Control de calidad (QC)

- **Revisar cada fotograma contra la biblia antes de animarlo.** Animar un fotograma con un fallo cuesta más que repetirlo.
- **Revisar los vídeos fotograma a fotograma con ffmpeg** (hoja de contactos a 2 fps) y medir dónde caen los cortes (detección de escena), nunca a ojo. **[skill: happydirector]**

**Checklist de continuidad** (la base del detector automático):

| Comprobación | Qué mirar |
|---|---|
| Identidad | ¿Misma cara, pelo y vestuario? ¿Cuántos botones, guantes, abrigo abierto o cerrado? |
| Lugar | ¿El eje está bien (qué hay a la izquierda y qué a la derecha)? ¿Las posiciones son las del mapa? ¿La escala del tren o los edificios es real? |
| Luz | ¿Misma hora, misma dirección y misma temperatura? |
| Objetos | ¿El recuento (una sola maleta) y el estado (sobre en las manos o en el bolsillo) son correctos? ¿El reloj y el sobre salen sin texto? |
| Personas | ¿Está quien debe y nadie más? ¿Hay procedencia cuando alguien entra? |
| Audio | ¿Hay voces o música no pedidas? |

---

## 8. Fallos reales y su arreglo

Sirven de casos de prueba del linter y del detector de continuidad.

| Fallo visto | Causa | Arreglo |
|---|---|---|
| Piel de plástico, contraste HDR, «AI slop» (v1) | Faltaba el acabado de película | Bloque FINISH de negativo, negros levantados, grano, poro real |
| Elena cambiaba de sitio entre planos | Sin ancla espacial | «Siempre bajo el reloj»; plano 2 como edición del 1 |
| Tomás caminaba hacia ella en vez de alejarse | Dirección sin escribir | Eje explícito: pared a la izquierda, tren a la derecha, locomotora al fondo |
| Un segundo tren llegaba hacia cámara | Dirección del movimiento sin fijar | «Away from camera… nothing moves toward the camera» + último fotograma |
| Reloj con números al cambiar el foco | El modelo rellena lo que no ve | Repetir «no numerals» en el prompt de vídeo; evitar cambios de foco hacia objetos con texto |
| Decorado inventado al alejar la cámara | Alejarse descubre zonas nuevas | Solo acercamientos; o un último fotograma |
| Tren de juguete | La referencia del objeto no lleva escala | Medidas respecto al cuerpo |
| Maleta que cambia de lado | Dirección relativa al personaje | Anclar al lugar |
| Dos maletas | El recuento solo estaba en las normas | Recuento en el primer fotograma del plano |
| Tomás «aparece de la nada» | Prompt contradictorio: él debía estar, pero no salir | Procedencia física (está dentro del coche, sale al estribo) |
| Hebilla irreal | Gesto fino en 1 s | Cierre de presión con el pulgar, 2 s |
| El tren cambia de tamaño y de sitio en cada plano | Un solo prompt multiplano | Un fotograma de inicio por plano |

---

## 9. Lo que enseñan los vídeos-guía

Son cinco vídeos: tres de JOEY (Voicesheet, guía de flujo cinemático, HappyWan) y dos de ElevenLabs (hojas de personaje; Eleven v4 + Seedance 2.5).

**Hojas de personaje y referencias:**
- Fondo gris, nunca blanco.
- Una sola cara a alta resolución.
- La boca un poco abierta si los dientes importan.

**Flujo de trabajo:**
- Borradores a 480p, finales a 1080p (o 720p y reescalado).
- Tener capturas de los Elements para conocer sus handles exactos.

**Geometría y continuidad:**
- Se puede sacar un contraplano con un barrido de 360° de la localización en Seedance.
- Para continuar un plano: captura del último fotograma + extend.

**Voz** (solo si hay diálogo, skill voicesheet):
- Un MP4 negro con el audio funciona mejor que un MP3.
- Añadir la transcripción con marcas de tiempo.
- El pangrama fonético + ElevenLabs v4 forman la referencia de voz.

**Postproducción:** la música que se cuela en el render se quita separando pistas (por ejemplo, con moises.ai).

**Reparto de los modelos de vídeo:**
- HappyWan es el mejor en VFX y cámara; Seedance 2.5, en diálogo.
- HappyWan sale a 24 fps y a veces va a saltos.
