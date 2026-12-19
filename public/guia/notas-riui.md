# RIUI · Notas para presentar la prueba técnica

## Preparación

Instala Node 22 o superior y deja `ffmpeg` y `ffprobe` en el PATH. Desde el repositorio:

```sh
npm ci
npm run seed:demo
npm run dev
```

Abre [la guía de RIUI](http://localhost:3210/guia). **HANAMI · Demo** contiene los ocho clips y las referencias de producción. **EL ANDÉN · Demo** contiene un guion revisado, referencias y el montaje de la versión anterior en Galería. Para repetir una generación local de prueba, elige **Simulado (sin coste)** en Planos. Puedes consultar el prompt y reproducir los clips cargados sin claves.

## Recorrido para enseñarlo en tres minutos

1. **Recursos → Lucía.** Abre la hoja de personaje y luego Voz. Enseña la diferencia entre la muestra de audio, el MP4 negro que prepara RIUI y la hoja de voz de dos paneles. Explica qué parte del resultado controla cada archivo.
2. **Planos → El paseo.** Abre **Planos del clip**. Hay tres cortes en 12 s (5 + 4 + 3). Enseña las referencias, la cámara, la lente y la acción de cada tramo. Abre **Prompt** para ver el orden de los adjuntos, el diálogo y los avisos del linter.
3. **Planos → La foto.** Para el clip sobre los 6,5 s: se reconoce el ciervo dentro de la foto, cerca de las dos figuras. Luego retrocede al plano de grupo y comprueba el orden de los personajes con el mapa. Esa toma conserva un fallo de lados que el compilador aborda ahora con reglas de pantalla y estados heredados.
4. **Montaje.** Comprueba un corte, ajusta la entrada o la salida y exporta la secuencia. Si quieres enseñar la API, usa el MCP para leer el proyecto o pedir una cotización.

## Hoja de personaje (Castkit)

- **Cara → vestuario → hoja.** Aísla primero los rasgos y el pelo. Después viste esa identidad con prendas y calzado definidos. Usa un gris neutro sin sombras marcadas para que la luz venga de la escena.
- **Tres paneles.** Frontal de cuerpo entero sin cabeza ni pelo, espalda de cuerpo entero con el pelo a la vista y un primer plano frontal grande de la cara. Conserva el espacio superior y la escala en el panel sin cabeza. El frontal aporta silueta y ropa. La espalda aporta caída, corte de pelo y prendas por detrás. El primer plano concentra el detalle facial.
- **Una sola cara grande.** Las caras pequeñas o casi duplicadas pueden competir y arrastrar rasgos menos definidos. Mantén una referencia clara por función y el calzado completo. Si se ve al personaje de espaldas, usa la vista trasera para el corte de pelo.
- **Papel de la referencia.** La hoja aporta identidad y vestuario. En la escena se generan personas completas dentro de su decorado. La cuadrícula de la hoja es solo material de referencia.

## De la muestra de voz a la hoja animada (Voicesheet)

1. **Prepara una muestra de 5–15 s en el idioma del personaje.** Una frase fonéticamente variada permite probar consonantes, vocales y registro. Usa etiquetas breves en la muestra sintética si tu motor de voz las admite, como una risa, un susurro o un cambio firme de intención. Guarda en RIUI la frase que realmente se oye. [Etiquetas de voz de ElevenLabs](https://elevenlabs.io/docs/help-center/product/core-capabilities/text-to-speech/how-do-audio-tags-work-with-eleven-v3-and-v4)
2. **Recursos → personaje → Voz → Subir clip.** Sube la muestra como MP3, WAV o WebM de audio. RIUI usa `ffprobe` para medirla y `ffmpeg` para envolverla en un MP4 negro de 1280 × 720 a 24 fps. Redondea al segundo entero superior, con un mínimo de dos segundos, y completa la cola con silencio. El original y el MP4 quedan vinculados al personaje. [Filtro de relleno de audio de FFmpeg](https://www.ffmpeg.org/ffmpeg-filters.html#apad)
3. **Copia el prompt de Hoja de voz.** Adjunta la hoja de personaje como `@image1`, la cara como `@image2` si la tienes y el MP4 negro como `@video1`. Usa la duración que indica RIUI. En la hoja animada, el panel izquierdo alterna ángulos y detalles en silencio. El derecho es un primer plano continuo que habla con la grabación. Mantén la boca visible y comprueba los cierres de labios en *p*, *b* y *m*. Genera la hoja en el proveedor y adjunta el MP4 con **Subir hoja**.
4. **En un clip de la historia, asigna cada frase a su hablante.** El audio exacto de una frase se adjunta como `@audioN` en los modelos compatibles. Con las hojas de voz habilitadas, `@videoN` aporta voz, cara e interpretación y la hoja de personaje conserva el vestuario. RIUI usa como respaldo el MP4 negro si todavía falta la hoja animada. Cuando cambies la voz de origen, revisa y vuelve a adjuntar la hoja que corresponde.

**Lo que ocurrió en HANAMI.** La web de ElevenLabs rechazó una combinación de vídeos de referencia de más de 30 s y una pista de diálogo de 1,57 s. Se rellenó la pista corta con silencio hasta 2 s. El proyecto de los ocho clips usa las hojas de personaje y los `@audio` de diálogo con la opción **Usar hojas de voz en los clips** desactivada. Las hojas animadas siguen disponibles para enseñar el flujo. Comprueba los límites del modelo y del proveedor que estés usando. [Referencias y compatibilidad en ElevenLabs](https://elevenlabs.io/docs/eleven-api/guides/how-to/image-and-video/references)

## Multiplano con referencias (Shotcaller)

- **Corta por unidad de acción.** En HANAMI dio mejor actuación y ritmo pedir a Seedance 2–4 planos cortos dentro del mismo clip, con referencias, que animar cada plano aislado. Reserva unos 2,5 s o más por corte como punto de partida y deja tiempo real para cada frase y reacción. Usa el fotograma aprobado cuando el plano dependa especialmente de una composición, escala o posición exacta. La prueba larga de EL ANDÉN mostró el riesgo de dejar el espacio a un solo prompt multiplano. [Entradas y salida multiplano de Seedance](https://seed.bytedance.com/en/blog/official-launch-of-seedance-2-0/)
- **Prepara el paquete de referencias.** Usa las hojas de reparto, la plancha o contraplano en su estado de luz, el atrezo que interviene y las pistas de diálogo. RIUI construye `@imageN`, `@videoN` y `@audioN` en el orden que muestra **Prompt**. Para reproducir la vía de HANAMI, usa **Animar sin fotograma, solo con referencias** cuando haya un fotograma cargado. Si el plano carece de él, RIUI ya compila con referencias y texto.
- **Divide el clip en Planos del clip.** Configura el tamaño, duración, cámara, lente y acción de cada tramo. Da una acción visible a cada persona que sale. Fija el segundo de cada reacción, a quién mira cada personaje y cuándo cambia de estado un objeto. Mantén el corte entre frases y las manos lejos de los labios durante el diálogo.
- **Ancla la continuidad al mundo.** Sitúa a cada persona junto al canal, los puestos o una columna concreta y usa medidas cuando importen. Indica el orden en pantalla por vista. Dentro de un corte conserva los lados. Al invertir la cámara, sigue la geografía. En **Dónde está cada cosa**, registra los estados y posiciones iniciales y finales. RIUI hereda el final del plano anterior cuando el inicio queda sin especificar.
- **Ajusta los datos y vuelve a compilar.** El diálogo va en su idioma y se asigna a un hablante. La acción, la cámara y la descripción técnica van en inglés con apodos visuales. Simplifica los gestos de dedos, cuenta los objetos únicos, mide los grandes y revisa que el texto en pantalla y los límites técnicos estén controlados. La cotización de MCP enseña el resultado antes de confirmar cualquier gasto.

## Chequeo rápido de raccord

### Corta en mitad de una acción

Elige una acción fácil de seguir, como la grabadora viajando entre dos manos. Corta mientras todavía se mueve. El plano de salida termina con la grabadora en tránsito y el de entrada continúa desde esa fase, en la misma dirección y a la misma altura. Mantén el eje y la trayectoria. Si una frase cruza un corte, conserva una única pista continua para toda la frase. [Corte sobre la acción](https://www.adobe.com/creativecloud/video/post-production/cuts-in-film/match-cut.html)

### Fija el fotograma del empalme

En **Montaje**, pausa y avanza fotograma a fotograma hasta el punto de contacto. Si vas a reutilizarlo como referencia, guarda el fotograma del archivo fuente en PNG y súbelo a **Recursos**. Si va a abrir el siguiente clip, adjúntalo como fotograma inicial y describe cómo se reanuda el movimiento. Para sostenerlo en el montaje final, duplica ese fotograma durante los fotogramas que quieras mantener y deja que siga el ambiente. [Congelar un fotograma en Premiere](https://helpx.adobe.com/uk/premiere/desktop/organize-media/file-organization/freeze-a-frame-for-a-portion-of-a-clip-using-time-remapping.html)

### Construye las referencias de un lugar a partir de una imagen

Aprueba la plancha maestra. En **Recursos → Lugar → Barrido 360°**, pide un giro desde un único punto con horizonte y altura fijos. Revisa el vídeo antes de extraer referencias. Localiza cada vista por los hitos reales y anota su segundo. En HANAMI el giro se quedó en media vuelta aproximada y la velocidad cambió. Usa `take_sweep_angles` con `marks` para guardar solo las vistas comprobadas. Menciona cada ángulo con su `@slug` para fijar la geografía y describe el encuadre en **Cámara**.

| Si ves esto | Mira primero aquí |
|---|---|
| Una cara cambia al dar la vuelta | Hoja de tres paneles y pelo de espaldas. |
| Cambian de lado tras un corte | Vista, eje, orden en pantalla y posiciones junto a hitos. |
| El zorro parece más grande al aterrizar | Altura de pie y distancia a las personas en cada plano. |
| Cambia el diseño de un objeto al abrirse | Referencia visual de ese estado. En HANAMI quedó pendiente la del ciervo abierto. |
| La frase suena distinta o los labios no coinciden | Hablante, audio exacto de la frase, duración y boca visible. |
| La luz vuelve al estado anterior | Variante de plancha y estado de luz del plano. |

Compara el primer y el último fotograma de cada clip y revisa también los fotogramas a ambos lados de los cortes internos. Un buen prompt reduce la ambigüedad y hace localizable el fallo. La validación final sigue siendo visual y auditiva.

## Fuentes de la prueba

La [biblia de producción, §8](https://github.com/delriodevelops/riui/blob/feat/app-mvp/docs/PRODUCTION_BIBLE.md#8-fallos-reales-y-su-arreglo) documenta los fallos observados. El [diario de HANAMI](https://github.com/delriodevelops/riui/blob/feat/app-mvp/demo/hanami/diario.md) conserva el recorrido de producción. En el repositorio, `skills/castkit-v1`, `skills/voicesheet-v1` y `skills/shotcaller-v2` detallan los tres métodos.
