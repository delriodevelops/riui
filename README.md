# RIUI

RIUI convierte un guion en un storyboard y un montaje de vídeo. Guarda las referencias de personajes, objetos y lugares para mantener la continuidad entre planos.

[Demo de la app · 85 s](demo/RIUI-demo.mp4) · [Storyboard · 6 planos](demo/storyboard-el-anden.pdf) · [El Andén · plano secuencia de 30 s](demo/el-anden/motion/el-anden.mp4)

## Probar en local

Con Node.js 22.6 o superior, FFmpeg y ffprobe instalados, ejecuta desde la raíz del repositorio

```sh
npm ci
npm run dev
```

Abre la [visita guiada](http://localhost:3210/guia). Los ejemplos se cargan sin claves ni coste.

[Cómo se hizo El Andén](demo/el-anden/motion/README.md) · [Continuidad y limitaciones](docs/GUIA.md#cómo-se-resuelve-la-coherencia-prueba-técnica) · [Guía técnica](docs/GUIA.md)
