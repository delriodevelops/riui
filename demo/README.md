# Demo de RIUI

[Ver el vídeo de la demo](RIUI-demo.mp4)

[Descargar las notas de presentación](../public/guia/notas-riui.md) · [Guía de producción en RIUI](http://localhost:3210/guia#motor)

```sh
npm ci
npm run seed:demo
npm run dev
```

Abre [RIUI](http://localhost:3210). La carga crea dos proyectos de demo. Puedes volver a ejecutar el comando. Usa `npm run seed:demo -- --force` si quieres otra copia para editar.

1. **EL ANDÉN · Demo.** En Guion están la historia revisada y la biblia. El silbato pone a Elena en movimiento, el sobre pasa de una mano a otra y Tomás baja antes de que arranque el tren. En Planos puedes inspeccionar las posiciones, el diálogo y el prompt compilado. Galería contiene el montaje de la versión anterior como muestra de producción.
2. **Simular una generación.** En Planos, abre **Fotograma inicial**, selecciona **Simulado (sin coste)** en el inspector y genera y aprueba el fotograma. Abre **Clip**, selecciona de nuevo **Simulado (sin coste)** y anima. El proveedor local crea una imagen de prueba y sostiene el fotograma al animarlo. Las versiones aparecen en Planos y el archivo en la Galería.
3. **HANAMI · Demo.** Abre **Recursos → Lucía → Voz** para ver la hoja de personaje, el MP4 de voz y la hoja animada. En **Planos → El paseo**, abre **Planos del clip** y **Prompt** para ver los cortes y las referencias en orden. Los ocho clips se generaron en ElevenLabs y se adjuntaron en RIUI. En **Montaje** puedes reordenarlos, marcar los bordes del recorte desde el cabezal, deshacer cambios y exportar el MP4.

Para usar el asistente por API sin créditos, conecta un modelo con herramientas en **Ajustes → Ollama (local)** o en **LM Studio**. El resto del recorrido funciona sin clave. Si usas OpenCode, elige **OpenCode Console** o **OpenCode Go**, carga el catálogo con tu clave y selecciona un modelo compatible con Chat Completions. OpenCode reserva el nivel gratuito de Console para su propio cliente. [API de OpenCode](https://opencode.ai/docs/console/api/inference/).

Consulta el [diario de HANAMI](hanami/diario.md) para ver decisiones y costes, y su [guion de demo](hanami/GUION_DEMO.md) para el recorrido de producción completo.
