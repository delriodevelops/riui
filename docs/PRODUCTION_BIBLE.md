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
  → DECORADO       el lugar vacío desde la cámara del plano, hecho desde la plancha (scenecraft)
  → FOTOGRAMAS     un fotograma fijo por plano: el reparto metido en su decorado aprobado (scenecraft)
  → QC             revisar cada fotograma contra la biblia antes de animar
  → VÍDEO          cada plano se anima desde SU fotograma (image-to-video), clip a clip
  → QC             fotogramas del clip con ffmpeg, contra la biblia
  → MONTAJE        etalonaje único + concat + sonido
```

**Por qué fotograma por plano y no un único prompt para toda la secuencia.** **[prueba]** El 18/12/2026 generamos la escena completa en un solo prompt multiplano, con HappyWan (26 s) y con Seedance 2.5, con prompts de unos 20.000 caracteres llenos de normas.
- **Lo que se mantuvo:** caras, ropa y cortes exactos.
- **Lo que falló:** el espacio. El tren tenía otro tamaño y otra posición en cada plano, la maleta cambiaba de lado y salía una segunda maleta. Tomás no aparecía en el plano general y luego salía «de la nada».

Reforzar el texto arregló unas cosas y estropeó otras. Con un fotograma por plano, el espacio queda fijado en la imagen y el modelo de vídeo solo tiene que mover lo que ya está.

**Multiplano corto por referencias.** En HANAMI, generar 2–4 planos por clip desde las hojas de reparto, el lugar, el atrezo y el diálogo dio más actuación y ritmo que animar plano por plano. La unidad de trabajo es una acción corta con cortes cronometrados. El fotograma aprobado sigue siendo útil cuando el encuadre, la escala o la posición exacta del reparto mandan. En RIUI, el decorado encuadrado sirve para fabricar ese fotograma. Al compilar vídeo por referencias, se adjunta la plancha o el contraplano para aportar geografía sin fijar la cámara de los cortes.

---

## 3. Referencias: cada una aporta una sola cosa

| Rol | Qué aporta | Qué NO aporta | Modelo recomendado |
|---|---|---|---|
| `face` (face lock) | Identidad: huesos, piel, ojos, pelo | Ropa, luz, fondo | **Nano Banana 3** (3:4 vertical) [vídeo, skill] |
| `outfit` | Vestuario prenda a prenda | Cara (se corrige con la hoja), luz | **Seedream 5.5** (2:3 vertical) [vídeo, skill] |
| `sheet` (hoja de 3 paneles) | Cara + vestuario juntos: frente sin cabeza, espalda y cara | Panel ni fondo gris (no se copian a la escena) | **Nano Banana 3** (16:9 horizontal) [skill] |
| `plate` (plancha maestra) | Arquitectura, materiales, paleta, dirección de la luz | Personas | **Seedream** (admite colores HEX) o Nano Banana Pro [skill] |
| `reverse` (contraplano) | El mismo lugar desde el otro lado | — | Edición de la plancha maestra adjuntándola [skill], o un ángulo del barrido |
| `sweep` (barrido 360°) | El lugar entero: qué hay a cada lado del eje | Su encuadre y su vacío (cada ángulo solo aporta geografía, materiales y luz) | **Seedance 2.5** desde la plancha como primer fotograma: un solo giro de 360° en **5 s** a velocidad constante (72° por segundo), cámara fija a 160 cm, sin personas [vídeo]. RIUI saca 8 fotogramas (cada 45°) y cada uno queda como recurso con su @ (`@lugar-180`) |
| `object` (atrezo) | Diseño del objeto | **Tamaño**: va en texto, con medidas | Seedream sobre gris [skill] |

**Reglas de las referencias:**
- **La proporción de cada referencia es distinta y se elige en la herramienta, nunca en el prompt:** cara 3:4 vertical, vestuario 2:3 vertical de cuerpo entero y hoja 16:9 horizontal de tres paneles. La app propone ese valor por rol y deja cambiarlo según lo que admita el modelo. **[skill: castkit]**
- **Fondo gris plano al 18 %, sin sombras ni luz incrustada.** Las referencias no deben traer su propia luz: la luz la pone siempre el plano. El fondo blanco rebota luz y marca bordes. **[skill, vídeo]**
- **Cada prompt dice qué se toma de cada referencia y qué no.** Por ejemplo: «only her face… its coat and lighting are not used». Sin esa frase, una referencia arrastra la luz o el fondo de otra. **[prueba]**
- **Las referencias se adjuntan en un orden fijo y el prompt las nombra por su posición** (@image1, «the first attached…»). **[skill, prueba]**
- **Una sola cara grande en la hoja.** Varias caras pequeñas se promedian. **[vídeo]**
- **Nada de referencias casi duplicadas.** También promedian las caras. **[skill: shotcaller]**
- **Las propuestas de vestuario se aprueban en texto antes de generar.** **[skill: castkit]**
- **Seedream deforma dedos y desvía la cara.** Se corrige con castkit estación 3 en Nano Banana Pro. **[vídeo]**
- **La referencia de un objeto no lleva escala.** Hay que dar el tamaño en texto y en relación con el cuerpo, por ejemplo «las ruedas son tan altas como ella». En las pruebas, el tren salió de juguete hasta que lo medimos. **[prueba]**
- **La descripción de un objeto dice cómo es, no lo que hace ni dónde está.** Si dice «sobre el torii» o nombra otro elemento del lugar, el modelo lo dibuja junto al objeto y a escala equivocada. Si menciona un estado posterior («sus ojos se encienden en rojo»), la referencia sale en ese estado. La posición y los cambios van en la acción de cada plano. **[prueba: HANAMI, kitsune]**
- **La vestimenta solo sale de la descripción de ropa.** El prompt de vestuario no vuelve a describir la cara: la cara la pone la referencia `face`, y si el texto la repite, la desvía. **[prueba: HANAMI]**

**Estados de luz.** Si la luz cambia durante la película (farolillos encendidos y luego apagados), la biblia guarda una luz común y una lista de estados. Cada plano elige el suyo; las referencias, la plancha y el barrido usan el primero. Un estado marcado como «cambia durante el plano» dice cómo empieza y cómo acaba, y el prompt de vídeo deja de afirmar que la luz no cambia. Mezclar dos estados en un solo texto de luz hacía que la plancha saliera con las dos luces a la vez. **[prueba: HANAMI]**

**El mapa del lugar es geografía, no puesta en escena.** Dónde aparece un personaje o una criatura va en la acción del plano. Si va en el mapa, entra también en el barrido del lugar vacío y puede hacer aparecer lo que no debe. **[prueba: HANAMI]**

**Elementos inmóviles del lugar.** Si la plancha aprobada incluye un vehículo estacionado que sirve de ancla espacial, el barrido conserva su posición y sus detalles. El barrido evita personas y tráfico. Comprueba los ángulos por hitos antes de incorporarlos al mapa.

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
- **Todos los que salen en el plano actúan, no solo el que lo lleva.** Cada personaje tiene en la acción su acción, su microacción (respira, cambia el peso, se ajusta una correa, mira a otro) y su microexpresión, con segundos, y reacciona a lo que pasa. «The three friends stand still» deja tres estatuas mientras el ciervo se mueve. RIUI añade a los prompts de vídeo con dos o más personas que nadie espera congelado, y el linter avisa con el nombre de quien no tiene acción propia (`everyone-acts`). **[usuario, HANAMI]**

---

## 5. Reglas por modelo (las aplica `src/lib/prompting/`)

### Imagen: scenecraft (planos y planchas)
- **Prosa en 5 párrafos:** escena y encuadre · NO ON-SCREEN TEXT · qué viene de cada referencia · luz · acabado.
- **Sin niebla, rayos ni partículas decorativas.** La atmósfera es densidad del aire que aumenta con la distancia. El vapor solo existe si sale de una fuente visible.
- **Primero el decorado, luego el reparto.** **[prueba: HANAMI]** Un fotograma generado desde cero tiene que resolver a la vez el lugar, el encuadre, la luz y tres identidades, y el modelo cede en todo: el lugar se reinventaba en cada plano, el encuadre salía centrado y de frente, y la ropa y el pelo derivaban. Ahora va en dos pasos:
  1. **El decorado:** la plancha del lugar, refotografiada desde la cámara del plano y vacía (`compileShotSet`). Aquí se aprueban el lugar y la composición, con 1 referencia y sin personas que distraigan.
  2. **El fotograma:** una edición de ese decorado que mete al reparto (*PROTECTED*: el lugar, la cámara, la luz y el grano no se tocan). Las referencias son solo las de las personas y los objetos.
  Si una identidad sigue derivando, se corrige con una edición de ese plano (`editOf`) que cambie solo a esa persona, con su referencia.
- **La noche no es un azul uniforme.** **[prueba: HANAMI]** Con solo «luz de luna azul», los planos salieron sintéticos, de un azul eléctrico parejo. La luz de noche lleva fuentes prácticas pequeñas (farolas lejanas de sodio, el resplandor de la ciudad en el cielo, reflejos en la piedra húmeda) y una exposición en clave baja que deja leer las caras.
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
- **Hoja de voz animada** (etapa 7): un clip de Seedance de dos paneles sobre gris. A la izquierda, un montaje del vestuario de n = min(7, ⌊T/2⌋) planos; a la derecha, un primer plano continuo que dice el pangrama con el vídeo de voz como única fuente de audio, girando la cabeza 15–20°. El estilo del giro sale del diseño de la voz. Compilador: `src/lib/prompting/voicesheet.ts`. Cuando existe, sustituye al vídeo negro como @video del personaje en los clips. **[skill]**
- **La hoja de voz manda en cara, pelo, voz, expresión y forma de interpretar; nunca en el vestuario,** que sale solo de la hoja del personaje. El prompt del clip lo dice con esas palabras. **[Joey RE #27→#28]**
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
| Cara / hoja de personaje | Nano Banana 3 | Identidad fiel y respeta las referencias en orden; castkit lo usa por defecto |
| Vestuario, texturas, localización | Seedream 5.5 | Materiales; admite HEX y la referencia de cara como guía de estilo |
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
| Copia el vestuario de la referencia de voz o cara | La referencia no dice qué controla | Cada referencia gobierna una cosa: «governs face, hair, voice… never her outfit» (Joey, RE #27→#28) |
| Reproduce el encuadre de la plancha | La plancha se toma como fotograma | «controls geography only; its framing is never reproduced» (Joey, ZARA #8) |
| La luz de la plancha contamina la escena | La referencia gana al texto | Bloque «… — CRITICAL, THIS OVERRIDES THE PLATE COMPLETELY» con el estado nuevo (Joey, IVY) |
| Objeto de tamaño erróneo | Medida sin comparación | Medida en cm + un objeto común conocido («4 cm, the size of a large walnut») (Joey, RE #46→#47) |
| Objeto sustituido (lata → botella) | El modelo cambia por lo habitual | Afirmar y negar en línea: «a can, never a bottle, never a glass» (Joey, ZARA #26→#33) |
| Habla o mira a cámara | El diálogo no tiene destinatario | Destinatario visible en la escena: «talking to the man on the floor, never to the camera» (Joey, SW #27→#28) |
| Personajes que cambian de lado | Sin bloqueo de eje | «They keep their screen sides and never swap» (Joey, RE #553→#557) |
| Puerta doble o que abre mal | Puerta sin especificar | Número, bisagra y sentido de apertura (Joey, RE #412→#416) |
| Frase leída como pregunta | Sin prosodia | «a statement, never a rising inflection» + un gesto que la acompañe (Joey, ZARA #62→#63) |
| Acción resumida o saltada | Demasiados planos para la duración | Menos de ~2,5 s por plano no funciona: 11 planos en 30 s → 3 planos en 10 s (Joey, IVY #52→#53) |
| Objetos que se mueven solos | Sin causalidad | «No object moves before a hand or a body has touched it» (Joey, IVY) |
| La plancha salía con farolillos encendidos y apagados a la vez | Un solo texto de luz con dos estados | Estados de luz: cada plano lleva solo el suyo; la plancha, el primero (HANAMI) |
| El vestuario redescribía la cara | La descripción del personaje mezclaba cara y ropa | El prompt de vestuario usa solo la parte de ropa (`wardrobeOnly`) (HANAMI) |
| El zorro gigante salió sobre un torii de juguete | La descripción del objeto decía dónde estaba | El objeto se describe solo; su sitio va en la acción del plano (HANAMI) |
| El barrido de 360° giró solo unos 180° a la izquierda, a velocidad irregular, y después se confundió y volvió a la vista principal (Seedance 2.5, 5 s) | El modelo no sostiene un giro completo ni una velocidad constante | Revisar el barrido fotograma a fotograma y sacar solo los ángulos filmados, en el segundo en que aparecen (`marks` en `take_sweep_angles`). En HANAMI: 0° en 0 s, 315° en 1,2 s, 270° en 1,75 s, 225° en 2,85 s y 180° en 3,1 s. Pendiente: probar el barrido en dos medios giros |
| Fotogramas de grupo como un póster: tres personas en fila, centradas, de frente al objetivo, con perspectiva simétrica; un plano «desde detrás» salió de frente y un picado salió a la altura de los ojos (Nano Banana Pro, HANAMI lote 1) | La cámara iba al final de una acción larga; la acción y la biblia repetían «izquierda, centro, derecha» en cada plano y todas las cámaras estaban en el eje del paseo | El fotograma abre con la cámara (`CAMERA:`), después el bloque `COMPOSITION` (2 o más personas: profundidades distintas, se solapan, nadie mira a cámara, equilibrio asimétrico) y luego `IN THE FRAME:`. En los datos: cámaras fuera del eje, con algo en primer término, y el orden en pantalla escrito como «más cerca del canal / de los puestos», no como una fila |
| De espaldas, el personaje perdió el pelo (la melena negra a lo garçon salió castaña y larga); de frente, la cara se respetó | Sin cara a la vista, el modelo no sacaba la identidad de la hoja | La referencia de la hoja dice que, de espaldas, manda el panel trasero: mismo color, largo y corte de pelo |
| Reglas de sonido («audio diegético, sin música») dentro de un prompt de imagen | La biblia entra entera en cada prompt | Los fotogramas quitan las reglas de sonido: una imagen no suena |
| La referencia del objeto salió con los ojos ya encendidos | La descripción contaba un estado posterior | Pendiente: no describir el cambio en el objeto; aceptado en HANAMI porque el plano lo controla |
| Clips de un solo plano, sin actuación ni découpage: nadie habla, nadie reacciona y la cámara no se mueve (Seedance, HANAMI) | Cada plano era un clip aislado desde su fotograma | Clips multiplano (`shot.cuts`, shotcaller): de 2 a 4 planos por clip con corte seco, cada uno con su tamaño, lente, cámara y acción, diálogo natural y la reacción de todos. Con las referencias del reparto y del lugar funciona mejor que un clip por plano desde su fotograma |
| Trípodes en el plano y cámaras fijas en todo el corto | El look decía «still and patient» y la cámara estática se escribía «on a tripod»; el look de la biblia no llegaba al prompt de Seedance | El bloque `LOOK:` entra en shotcaller; el look de HANAMI pide cámara en mano. Las cámaras se describen por lo que hace el encuadre, nunca con «tripod» |
| «Cada persona mantiene su lado del encuadre» en un clip con contraplano | La regla de posiciones era de un solo plano | Con cortes, el lado se mantiene dentro de cada plano; entre cortes manda la geografía del lugar |
| Los farolillos volvían a encenderse en los planos de después del apagón | Solo había una plancha, con los farolillos encendidos | Una variante de la plancha por estado de luz (`AssetRef.light`), hecha como edición de la plancha base; los planos de «lanterns off» la usan |
| La plancha con los farolillos apagados añadió un zorro en el paseo, y la inversa un torii al fondo | La luz del estado hablaba de caras, de los amigos y de «los ojos del zorro cuando sale en cuadro», y nombraba el torii, que en la inversa queda detrás de cámara | La edición de luz quita las frases de personas o «en cuadro» (`placeOnly`); PROTECTED prohíbe animales, figuras o edificios nuevos, y una fuente de luz que la imagen no enseña queda fuera de cuadro |
| La inversa con los farolillos apagados volvió a poner una puerta al fondo | La luz de la biblia sitúa la luna y las farolas «detrás del torii» y «más allá del torii»: eso describe la vista master | En la inversa, la edición de luz quita las frases ancladas a un hito (`reverseOnly`) y dice que lo que está delante en la master queda detrás de cámara |
| La cámara de atrezo y la que lleva Lucía en su hoja eran dos cámaras distintas | El vestuario se generó solo con la cara y el texto: nunca vio la imagen del objeto | Si un personaje nombra un objeto del proyecto (@slug o su apodo), el vestuario y la hoja adjuntan la imagen del objeto; y si el objeto se genera después, copia el que lleva el personaje (`carries`) |
| ElevenLabs rechazó la tercera hoja de voz del Clip 01: «Combined video duration must not exceed 30 seconds» | Seedance admite como mucho 30 s de vídeo de referencia en total, y las tres hojas sumaban 36 s | Recortar cada hoja a 30 s / número de hojas (10 s con tres); el diálogo va entero en los @audio. Pendiente: que el catálogo y el linter lo vean antes |
| El editor de ElevenLabs cortó sin avisar el prompt del Clip 01 (13.939 caracteres) en 12.038, a mitad del diálogo y sin LOCKS | Seedance en ElevenLabs no admite más de unos 12.000 caracteres, y shotcaller repetía el alcance de cada referencia, la talla de cada objeto, los bloqueos de cada personaje (en ASSETS y en LOCKS) y media cola de estilo | Seedance tiene `promptLimit: 12000` en el catálogo y el linter bloquea si se pasa. Shotcaller escribe cada alcance, cada bloqueo y cada regla una sola vez, deja fuera las reglas de objetos que no salen en el plano y, si aún no cabe, quita por orden EYELINES, ATMOSPHERE, ENSEMBLE y PHYSICS (`fitPrompt`). Los datos del plano no se recortan nunca |
| Las hojas de voz como @video encarecen cada clip y suman contra el tope de 30 s de vídeo | El usuario prefiere generar más clips | Ajuste de proyecto `voiceSheets: false`: sin @video; la voz y los labios van solo por los @audio |
| Seedance rechaza el clip: «audio duration … must be greater than or equal to 1.8» (HANAMI 05; una frase de 1,57 s) | Cada @audio de Seedance 2.6 tiene que durar al menos 1,8 s | Rellenar con silencio hasta 2 s la frase más corta. Pendiente: que lo haga la app al adjuntar el @audio y que el linter lo avise |
| HANAMI 07: el zorro cambia de tamaño y de distancia entre planos | Sus datos dan largo (7 m), cabeza (2 m) y colas (6 m), pero no la altura de pie ni a cuántos metros de los amigos está en cada plano | Pendiente: escribir la altura del zorro de pie y, en cada plano, la distancia en metros entre él y los amigos |
| HANAMI 04→06: el chico acaricia al ciervo a la izquierda y en el plano siguiente, corriendo, va en el centro; entre planos los tres no avanzan por el paseo, vuelven al mismo sitio | Ningún plano dice dónde está cada uno en metros del paseo ni hereda dónde acabó el anterior; cada clip coloca a los personajes de nuevo | Cada plano guarda dónde está cada persona y objeto al empezar (`propStates`) y dónde acaba (`endStates`); si no dice dónde empieza, parte de donde lo dejó el plano anterior. Los compiladores de vídeo escriben «WHERE EACH ONE ENDS» y el linter avisa (`cast-placed`) si hay dos personas o más sin sitio |
| HANAMI 05 y otros: las cuchillas del ciervo salen distintas en cada plano en que se abre | Solo hay referencia del ciervo con la cara cerrada; las cuchillas solo existen en texto | Pendiente: una imagen de referencia del ciervo abierto, como estado del objeto, que se adjunte cuando el plano lo pide abierto |
| HANAMI 07: la del yukata corre junto al canal y al llegar al zorro aparece a la derecha | shotcaller solo pasa al prompt las reglas de la biblia que cuentan algo («one», «exactly», «only»), así que el orden de los tres de izquierda a derecha nunca llegaba a Seedance | shotcaller añade a SCREEN POSITIONS las reglas de la biblia que hablan de izquierda y derecha (`isSideRule`), con su test |
| Al añadir las reglas de lados, «La foto» volvió a superar los 12.000 caracteres | Las instrucciones fijas de estilo, piel, sonido y cortes repetían indicaciones | Se abrevian los bloques comunes y se deja una sola instrucción de cortes entre frases. El material de producción de HANAMI comprueba el límite en los ocho clips |
| Una frase escrita en el diálogo de un plano que solo se genera como fotograma | El fotograma no lleva voz ni audio; la frase se ignora sin avisar | El linter lo avisa con `dialogue-in-still` y la procedencia marca la frase como `advisory`/`unused`; el diálogo solo se genera en el plano de vídeo |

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
- **Generar fuera sin API** (por ejemplo, con créditos de la web de ElevenLabs): RIUI sigue compilando el prompt. Se copia, se adjuntan las referencias en el orden que marca RIUI (se descargan con un clic: @image1, @audio1…) y el resultado se sube a su sitio: referencia, fotograma, vídeo, barrido, clip de voz o audio de la frase. Lo que se sube pasa por el mismo camino que lo generado (el clip de voz también se convierte en vídeo de voz).

**Geometría y continuidad:**
- Se puede sacar un contraplano con un barrido de 360° de la localización en Seedance. **En RIUI:** ficha del lugar → «Barrido 360°» (`src/lib/prompting/sweep.ts`). El giro a velocidad constante permite saber en qué segundo está cada ángulo: t = ángulo / 360 × duración.
- Para continuar un plano: captura del último fotograma + extend.

**Voz** (solo si hay diálogo, skill voicesheet):
- Un MP4 negro con el audio funciona mejor que un MP3.
- Añadir la transcripción con marcas de tiempo.
- El pangrama fonético + ElevenLabs v4 forman la referencia de voz.

**Postproducción:** la música que se cuela en el render se quita separando pistas (por ejemplo, con moises.ai).

**Reparto de los modelos de vídeo:**
- HappyWan es el mejor en VFX y cámara; Seedance 2.5, en diálogo.
- HappyWan sale a 24 fps y a veces va a saltos.

---

## 10. Lo aprendido de 1.507 generaciones de Joey

Revisión completa de sus 9 proyectos públicos en Higgsfield, generación por generación ([`docs/research/joey-higgsfield/`](research/joey-higgsfield/README.md)). Lo que confirma lo que ya hacíamos y lo que cambia.

**Confirma:**
- NO ON-SCREEN TEXT en casi todos los prompts.
- Escala medida y recuentos exactos («exactly two rings»).
- Nada de gestos finos de dedos: cuando hay manos, la acción sale del encuadre.
- Diálogo en su idioma original; «nadie habla» reforzado con la boca («the mouth never forms a word»).
- Borradores baratos antes del final (282 borradores frente a 116 finales en Rabbit Ears).

**Nivel de detalle.** Sus prompts de Seedance tienen de 15.000 a 47.000 caracteres. Cada riesgo detectado recibe su propio bloque; nada queda implícito. El personaje se describe completo en cada prompt aunque tenga referencia: altura en cm, piel, pelo, prenda a prenda, joyas contadas, voz y lo que nunca le pasa.

**Reglas que RIUI aplica desde ahora** (compiladores y linter):
1. **Cada referencia dice qué gobierna y qué no.** Una hoja de personaje gobierna cara, pelo, piel y vestuario, nunca su fondo gris ni su luz. Un objeto, su diseño y material; el tamaño va en el texto.
2. **La plancha da la geografía, nunca el encuadre.** Si el plano contradice la plancha (luz, estado), se declara con prioridad: «THIS OVERRIDES THE PLATE COMPLETELY».
3. **Posiciones en pantalla:** con dos o más personas, cada una conserva su lado del encuadre y nunca se cruzan. Es un bloqueo de eje que se suma al mapa del mundo, no lo sustituye.
4. **Puertas:** cuántas hay, de qué lado está la bisagra y hacia dónde abren.
5. **Causalidad:** ningún objeto se mueve antes de que lo toque una mano o un cuerpo.
6. **Audio:** nunca música en el clip. Todo diegético.
7. **Diálogo:** las frases tal cual, «nothing improvised, added, paraphrased, reordered or skipped», y siempre dirigidas a alguien dentro de la escena, nunca a cámara (salvo cuarta pared declarada).
8. **Negaciones en línea, atadas a una afirmación.** Nunca un bloque genérico de negativos en Seedance, pero sí «a can, never a bottle».
9. **Atmósfera:** el aire limpio por defecto. Si el humo o la niebla son parte de la historia, se describen como objeto físico con volumen («the smoke is real, heavy, never thin»); entonces el linter no lo marca como error.

**Ajustes sobre las skills** (las skills no se editan; se adaptan aquí):
- **CRITICAL en Seedance:** shotcaller pide un máximo de 4. Joey usa una mediana de 5 y llega a 13 con buenos resultados. El compilador sigue emitiendo 4; el linter avisa a partir de 5 y solo marca problema a partir de 9.
- **Longitud:** el techo lo pone cada plataforma y modelo, no la skill. Vive en el catálogo.

**Multiplano: permitido, no recomendado por defecto.** Casi todo el vídeo final de Joey son secuencias de 3 a 14 planos en una sola generación de Seedance, sin fotograma inicial, sostenidas por referencias, una cabecera de tiempos («shot 1 runs 0–2 s…») y bloqueos de raccord. En nuestras pruebas de EL ANDÉN el espacio se reinventaba en cada corte, así que el camino por defecto sigue siendo un fotograma por plano. Decisión (18/12): la ley 6 es una recomendación, no una prohibición. Se puede animar sin fotograma o escribir un multiplano editando el prompt; el linter avisa y comprueba que los tiempos sumen la duración, que no haya menos de 2,5 s por plano ni más de 10 planos.

**El asistente de mejora de prompts** sigue [`improver-checklist.md`](research/joey-higgsfield/improver-checklist.md): clasifica la pieza, ordena los bloques según el modelo, aplica la tabla síntoma → arreglo y, en vez de dejar un prompt editado a mano, lleva cada arreglo a los datos del plano o de la biblia, para que el prompt se siga compilando desde ellos (ley 3).


## 11. Continuidad y comprobación de la entrega

- **[investigación R1–R3]** El último cambio declarado de una entidad se conserva fuera de cuadro. El guion o el usuario aporta el cambio y su evidencia. Los estados de antes, durante y después alimentan el fotograma y el clip según el instante seleccionado. Si el guion no confirma un valor, se conserva la incertidumbre.
- **[investigación R3 + prueba HANAMI]** Antes de numerar referencias se reserva sitio para las imprescindibles. Revisar cualquier pérdida de referencias o sustitución de vista o luz. Una referencia de estilo orienta paleta, textura y acabado. Para conservar identidad o geometría se recomienda un endpoint que admita imágenes de contenido.
- **[investigación R1–R5 + oficio]** Revisar por separado estructura, resultado visible y continuidad temporal. Usar estados correcto, discrepancia, indeterminado y fuera de cuadro. Mantener el gris, la autoridad del face lock, la geografía de la plancha y las reparaciones Target / Change / Protected. La aprobación y las versiones se conservan al preparar otra toma.
- **[vídeo §9, hipótesis]** Cuando interese ver dientes, se puede seleccionar labios relajados, apenas separados, para nuevas referencias de cara y hoja. Por defecto siguen cerrados. Verificar identidad, dentadura visible, naturalidad y comportamiento en silencio mediante A/B por endpoint antes de cambiar el valor por defecto.
- **[prueba HANAMI]** Revisar hitos reales para seleccionar un ángulo de barrido. El cálculo a velocidad constante es una estimación inicial. El mapa y el set aprobado siguen proporcionando las anclas de rodaje.

Ver la [síntesis](research/integration/docs/RESEARCH_SYNTHESIS.md), el [protocolo](research/integration/docs/BENCHMARKS.md) y el [plan de fases](RIUI_ROADMAP.md).


## 12. Preparación y control de producción

- **[castkit + R1/R2]** Preparar personaje reutiliza las referencias disponibles y propone cara, vestuario y hoja en orden. Una hoja existente cubre la combinación. Cada paso enseña su modelo y coste y espera confirmación. Si una referencia aparece mientras un trabajo está en curso, la preparación no la sobrescribe. La voz usa el flujo de voces si el guion incluye diálogo.
- **[R1/R2]** Las variantes son propias del proyecto. El cambio de aspecto se registra en la continuidad y persiste fuera de cuadro. Un cambio de vestuario vuelve a usar la cara canónica, incluso si hay que limitar una hoja anterior a su panel de cara. Las candidatas no gobiernan el prompt hasta que se aprueban. Los cambios de aspecto a mitad de clip requieren separar la puesta en escena o preparar una transición expresa.
- **[R3]** El decorado, el fotograma y el clip guardan sus insumos por versión. Cuando cambia un insumo se marca el resultado desactualizado y se conserva la toma. Comparar y elegir versión son operaciones separadas. Un retoque parte del fotograma seleccionado, protege el resto y recibe una nueva cotización.
- **[R4/R5 + HANAMI]** Registrar una vista no la verifica. Se comprueban hitos y luz a partir de la imagen, y la selección respeta el lugar y el estado de luz. Un plano que cambia de lado sin motivo recibe un aviso. Un ángulo estimado de barrido no se convierte en geometría calibrada.
- **[R1/R3 + BENCHMARKS]** Un modelo de visión puede proponer comprobaciones y un retoque localizado sobre imágenes concretas. Se conservan evidencia, discrepancias frente a la revisión humana, incertidumbre y fuera de cuadro. Revisar la propuesta no modifica el estado narrativo ni inicia una generación. Es necesaria una confirmación específica del coste de la revisión y otra para generar el retoque.
