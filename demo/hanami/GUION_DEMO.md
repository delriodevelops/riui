# Vídeo demo de RIUI: «Cómo se hizo HANAMI»

**Idea del vídeo.** Hacemos un corto de terror de 1 minuto (HANAMI) desde cero, con 8 € de Krea, y en cada paso enseñamos **qué problema tiene el vídeo con IA, por qué lo resolvemos así y con qué modelo**. Lo que se vende no es «genera vídeos»: es que **los 12 planos parecen del mismo corto**.

Cada capítulo sigue la misma forma, para que el espectador aprenda el patrón:

> **El problema** (lo enseñamos fallando, con material real de EL ANDÉN) → **la regla** (biblia de producción) → **qué hace RIUI** (captura de la app) → **qué modelo y por qué** → **el resultado en HANAMI**.

Duración objetivo: 2:30–3:00. Formato 16:9, voz en off en español y subtítulos.

Estado de cada toma: ✅ grabada · ⏳ pendiente · 💶 necesita la clave de Krea (gasta).

---

## 0. Gancho (0:00–0:08)

- Plano final de HANAMI: el zorro de nueve colas enciende los ojos y llega el flash. Corte a negro.
- Texto: «12 planos. 1 minuto. 8 €. Y la misma cara, la misma voz y el mismo lugar en todos.»

| Toma | Fuente | Estado |
|---|---|---|
| Plano 11–12 de HANAMI animados | Seedance 2.5 | 💶 |

## 1. El problema: la IA no recuerda nada (0:08–0:30)

**Voz en off:** «Un modelo de vídeo no recuerda nada entre una petición y la siguiente. Si le pides una escena entera de golpe, las caras aguantan… pero el espacio se reinventa en cada corte.»

**Lo enseñamos fallando**, con la prueba de EL ANDÉN (18/12, un solo prompt multiplano de 20.000 caracteres):
- El tren cambia de tamaño y de sitio en cada plano.
- Aparece una segunda maleta.
- La hebilla imposible (un gesto fino de dedos).
- Tomás «aparece de la nada».

| Toma | Fuente | Estado |
|---|---|---|
| Hoja de contactos del render A, B y C | Material de archivo local de EL ANDÉN | ⏳ recuperar del archivo |
| Fotogramas del fallo: tren, maleta y hebilla | Material de archivo local de EL ANDÉN | ⏳ recuperar del archivo |
| Clip del render multiplano | Material de archivo local de EL ANDÉN | ⏳ recuperar del archivo |

**Cierre del capítulo:** «La coherencia no se pide: se construye.» (biblia §1)

## 2. De una idea a un proyecto (0:30–0:50)

**Voz en off:** «Le damos a RIUI una idea de tres líneas. Sale un guion, una biblia visual, el reparto, el lugar con medidas y 12 planos que suman 60 segundos. Y una lista de lo que falta, en orden.»

- Se puede hacer de dos maneras: soltando la idea en la app (ingesta) o desde Claude, ChatGPT o Cursor por MCP, con el modelo de cada uno. **HANAMI lo montó Claude por MCP.**
- Detalle a enseñar: las @menciones. En el plano 6 se escribe `@ciervo` y en el prompt entra «the machine deer», nunca el nombre.

| Toma | Fuente | Estado |
|---|---|---|
| Recorrido Inicio → Guion → Recursos → Planos | `capturas/01_proyecto-desde-cero_app.mp4` | ✅ |
| La conversación por MCP (Claude creando el proyecto) | Captura de esta sesión | ⏳ recrear en limpio |
| Escribir `@cie…`, autocompletado con miniatura y prompt compilado | Grabación de la app | ⏳ |

## 3. Caras que no cambian (0:50–1:20)

**Problema:** cada generación inventa una cara un poco distinta, y en 12 planos el personaje deja de ser el mismo.

**Regla:** cada referencia aporta una sola cosa (biblia §3). Primero la cara, luego la ropa y después una hoja de 3 paneles con las dos cosas juntas, sobre gris al 18 %, para que la referencia no traiga luz propia.

**Qué modelo y por qué:**
| Paso | Modelo | Por qué |
|---|---|---|
| Cara (face lock) | Nano Banana Pro, o Nano Banana 3 por presupuesto | Identidad nítida; castkit lo usa por defecto |
| Vestuario | Seedream 5 Pro | Telas y texturas mejores. Deforma dedos y desvía la cara, y por eso va después |
| Hoja de 3 paneles | Nano Banana Pro / 3 | Junta cara y ropa en una sola referencia: frente sin cabeza, espalda y cara |

**Historia real para contar:** al montar HANAMI, el prompt de la cara arrastraba el impermeable y la cámara de Lucía. Eso choca con la regla «la cara primero, sin ropa». Lo vimos en la cotización, antes de gastar, y se corrigió en el motor.

| Toma | Fuente | Estado |
|---|---|---|
| Las 3 caras, los 3 vestuarios y las 3 hojas apareciendo en Recursos | Nano Banana 3 + Seedream | 💶 ~0,40 € |
| Prompt de la cara antes y después del arreglo (sin la ropa) | Cotización por MCP | ✅ (texto en el diario) |
| `@lucia` en un plano: solo entra la hoja como referencia | Panel de referencias del plano | ⏳ |

## 4. Un lugar que no se mueve (1:20–1:50)

**Problema:** el texto no guarda relaciones espaciales. «El canal a la izquierda» se pierde en cuanto la cámara gira (EL ANDÉN: la maleta cambió de lado).

**Regla:** el lugar vacío (plancha) fija la geografía, con un mapa de distancias fijas que se repite en todos los planos (biblia §4). Para el contraplano se edita la plancha, no se genera desde cero.

**Recrear el espacio en 360°:** con un único barrido de cámara alrededor del lugar vacío en Seedance se obtiene el mismo sitio desde todos los ángulos. De ese vídeo se sacan fotogramas como planchas para cada eje (biblia §9). Así el plano 2 (contraplano) y el 7 (frontal) comparten canal, árboles y torii.

**Qué modelo y por qué:**
| Paso | Modelo | Por qué |
|---|---|---|
| Plancha maestra | Seedream 5 Pro | Materiales y paleta; admite colores HEX |
| Contraplano | Edición de la plancha (Target / Change / Protected) | El lugar queda idéntico al píxel |
| Barrido 360° | Seedance 2.5 (plancha como primer fotograma, 5 s) | Un solo vídeo, un solo espacio; los ángulos salen de ahí |

| Toma | Fuente | Estado |
|---|---|---|
| Plancha del paseo y contraplano | Seedream | 💶 ~0,10 € |
| Barrido 360° del paseo vacío y fotogramas extraídos | Seedance 2.5, 5 s | 💶 ~0,51 $ · ficha del lugar → «Barrido 360°» → «Sacar 8 ángulos» |
| El mapa de la biblia (120 m, canal a la izquierda) superpuesto | Montaje | ⏳ |

## 5. Un fotograma por plano (1:50–2:05)

**Problema:** animar sin imagen de partida deja al modelo de vídeo decidir dónde está cada cosa.

**Regla (ley 6):** cada plano parte de su fotograma aprobado. El modelo de vídeo solo mueve lo que ya está.

| Toma | Fuente | Estado |
|---|---|---|
| La timeline llenándose con los 12 fotogramas | Nano Banana 3 | 💶 ~0,40 € |
| Aprobar un fotograma y ver cómo el linter avisa (puerta sin especificar, recuento…) | App | ⏳ |

## 6. Voces que no cambian (2:05–2:25)

**Problema:** Seedance inventa una voz distinta en cada plano. El mismo personaje suena como dos personas.

**Regla (voicesheet):**
1. La voz se diseña una vez, en texto: sexo, edad visible, acento, timbre y actitud.
2. Se graba un clip de referencia con un pangrama fonético y etiquetas de emoción (`[whispers]`), leído con ElevenLabs v4, que es el que entiende las etiquetas.
3. Ese clip se convierte en un «vídeo de voz»: el audio sobre fondo negro, a 720p y en segundos enteros, porque así lo acepta Seedance como referencia.
4. Cada frase del personaje se genera con esa misma voz y entra en el plano como `@audio1`.

**Prueba A/B** (lo que más convence): la frase de Dani («Es como en Nara…») animada **sin** referencia de voz y **con** ella. 3 s cada una.

| Toma | Fuente | Estado |
|---|---|---|
| Diseño de voz y pangrama de Dani y Lucía en la app | App | ✅ datos listos · ⏳ grabar |
| El clip de voz y el vídeo de voz sobre negro | ElevenLabs vía Krea + ffmpeg | 💶 precio no publicado |
| A/B: frase sin referencia frente a frase con `@audio1` | Seedance 2.5, 2 × 3 s | 💶 ~0,60 € |

## 7. Cada modelo para lo que hace mejor (2:25–2:40)

Una pantalla resumen: la tabla del §6 de la biblia aplicada a HANAMI.

| En HANAMI | Modelo | Por qué ese |
|---|---|---|
| Caras y hojas | Nano Banana | Identidad |
| Ropa, lugar y objetos | Seedream | Materiales |
| Fotogramas | Nano Banana 3 | Respeta varias referencias en orden |
| Diálogo (planos 7 y 12) | Seedance 2.5 | Lo mejor en voz y actuación |
| El zorro desplegando las colas (plano 11) | HappyWan (ideal) / Seedance (presupuesto) | HappyWan es el mejor en VFX y cámara |
| Voz | ElevenLabs v4 | Lee las etiquetas de emoción |

Y la idea fuerte: **los modelos se cambian, la coherencia se queda**. RIUI compila el prompt de cada modelo desde los mismos datos (ley 2): shotcaller para Seedance, happydirector para HappyWan.

## 8. Nunca se gasta sin saberlo (2:40–2:50)

- El botón «Generar» con el precio al lado.
- Por MCP: `quote_generation` enseña el prompt y el coste, y solo con el «sí» se llama a `generate`.
- **Presupuesto de todo el proyecto** (Inicio): lo que falta, cuánto cuesta y si alcanza con lo que queda en cada cuenta. El saldo de ElevenLabs se lee en vivo; el de Krea se apunta una vez y la app le va restando lo que genera. Si no alcanza, dice hasta dónde llega en orden de producción y qué cambiar (un modelo con precio, animar solo los planos clave). Por MCP: `estimate_project`.

| Toma | Fuente | Estado |
|---|---|---|
| Botón con precio y cotización por MCP | App y sesión MCP | ⏳ |
| Saldos en Ajustes (ElevenLabs en vivo, Krea apuntado) | `capturas/02_ajustes-saldos.png` | ✅ |
| Presupuesto de HANAMI en Inicio, desplegado | `capturas/03_presupuesto-y-saldos.mp4`, `capturas/04_presupuesto-inicio.png` | ✅ |

## 9. Cierre (2:50–3:00)

El corto entero (o el montaje de los planos animados) y el logo.

---

## Presupuesto (8 € ≈ 8,6 $)

| Partida | Aprox. |
|---|---|
| Referencias: 3 caras, 3 vestuarios, 3 hojas, plancha, contraplano y 3 objetos, contando repetir alguna | 1,0 $ |
| 12 fotogramas, contando repeticiones | 0,8 $ |
| Barrido 360° (5 s Seedance) | 0,51 $ |
| A/B de voz (2 × 3 s) | 0,6 $ |
| Animar 5 planos clave (24 s: 6, 8, 9, 11, 12) | 2,5 $ |
| Margen para repetir | ~2,9 $ |

Las voces por Krea y Nano Banana Pro no tienen precio publicado: se cotizan antes.
