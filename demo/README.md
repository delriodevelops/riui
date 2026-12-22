# Demo de RIUI

[Ver el vídeo de la demo](RIUI-demo.mp4)

[El Andén en una toma de 30 segundos](el-anden/motion/README.md) · Vídeo final, guía de movimiento, referencias y prompt.

[Descargar las notas de presentación](../public/guia/notas-riui.md) · [Guía de producción en RIUI](http://localhost:3210/guia#motor)

```sh
npm ci
npm run dev
```

Abre [RIUI](http://localhost:3210). Los proyectos de demo se cargan solos al abrir la app. Si quieres empezar de cero, borra `data/` o arranca con `RIUI_AUTO_SEED=off`.

1. **HANAMI.** En la guía, reproduce [el montaje final](hanami/hanami-final.mp4), explora los ocho clips originales y compara rostro, vestuario, ficha y voz. Salta a las reacciones en el segundo cinco. En Clips, cada miniatura da acceso a un prompt de producción.
2. **EL ANDÉN.** En Referencias, voz y continuidad, sigue el tren respecto a las columnas. En Recursos encontrarás la ingesta y los vídeos de 25 y 26 segundos. El montaje usa el de 26.
3. **Planos y Montaje.** Abre el clip desde la visita, revisa las referencias, cambia el encuadre o recorta el vídeo. Puedes exportar el montaje a MP4.


Para usar el asistente por API sin créditos, conecta un modelo con herramientas en **Ajustes → Ollama (local)** o en **LM Studio**. El resto del recorrido funciona sin clave. Si usas OpenCode, elige **OpenCode Console** o **OpenCode Go**, carga el catálogo con tu clave y selecciona un modelo compatible con Chat Completions. OpenCode reserva el nivel gratuito de Console para su propio cliente. [API de OpenCode](https://opencode.ai/docs/console/api/inference/).

Consulta el [diario de HANAMI](hanami/diario.md) para ver decisiones y costes, y su [guion de demo](hanami/GUION_DEMO.md) para el recorrido de producción completo.
