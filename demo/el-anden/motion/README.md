# El Andén · Una toma de 30 segundos

[Ver el resultado](el-anden.mp4) · [Ver la guía 3D](video1.mp4) · [Mapa de referencias](mapa.png) · [Prompt actual](prompt.txt)

Elena corre hacia el tren para entregar una carta. Tomás la guarda y baja al andén. Cuando el tren arranca, la cámara gira y vemos la maleta bajo el reloj. El [storyboard original](../../storyboard-el-anden.pdf) cuenta la escena en seis planos. Esta versión reúne la acción en una sola toma.

## Cómo se dirigió el movimiento

En el [andén interactivo](http://localhost:3210/explorar-aha) se preparó una trayectoria de cámara y se animaron el tren, la carta y dos cápsulas. La roja marca la posición de Elena y la azul la de Tomás. La puerta queda integrada en el vagón y el estribo viaja con él.

La primera guía tenía figuras articuladas. El vídeo generado reprodujo también sus errores al caminar. Las cápsulas dejan que el modelo resuelva las pisadas y las poses. Para comprobar la continuidad, compara la entrega del sobre en el segundo 16, la salida del tren en el 21 y la posición de la maleta al volver la cámara.

## Referencias

Seedance recibió una guía en color y siete imágenes de identidad, lugar y atrezo. La profundidad se guardó para revisión. El vídeo final se generó fuera de RIUI. El prompt enlazado corresponde a la versión actual del proyecto.

En **Planos → Clip → Prompt**, RIUI muestra las referencias numeradas. Pasa el ratón o usa Tab para reproducir el vídeo. El [barrido de 360°](../../../docs/PRODUCTION_BIBLE.md#9-lo-que-enseñan-los-vídeos-guía) sirve para preparar vistas del lugar vacío.

## Recrear la guía en local

Esta variante se instala aparte. Abre RIUI una vez para cargar el ejemplo de seis planos y deja el servidor en el puerto 3210. Necesitas Python con NumPy, OpenCV y ModernGL, una GPU compatible con OpenGL y WebGL 2, Chrome, Playwright Core y FFmpeg. Desde la raíz, en otra terminal, ejecuta

```sh
python -m pip install numpy opencv-python moderngl
npm install --no-save --package-lock=false playwright-core
python scripts/anden-motion/render.py data/anden-motion --rig
node scripts/anden-motion/capture.cjs
node --experimental-strip-types --import ./tests/register.mjs scripts/anden-motion/install.mjs --aha
```

El último paso crea **EL ANDÉN 3D · Motion Transfer** con la guía y el mapa de profundidad. La captura usa la malla concreta de esta estación. Si se sustituye, hay que volver a localizar los vértices del tren.
