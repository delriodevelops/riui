# Revisión provisional del storyboard de Pryxon

Material inspeccionado en RIUI y en la página impresa. Los cinco resultados proceden del handoff histórico. No se usaron resultados del proveedor simulado para evaluar calidad audiovisual.

| Plano | Evidencia observable | Pendiente |
|---|---|---|
| 1 · La espera | Elena, maleta única, reloj sin números, tren detenido. El techo, la fila de columnas, el pavimento húmedo y la vía anclan la composición. | El rostro y el sobre no se pueden puntuar a esta distancia. |
| 2 · El sobre | Abrigo granate, guantes oscuros y sobre crema sin texto. La mirada sale hacia el andén. Persiste la luz fría. | La maleta queda fuera de campo. |
| 3 · La mirada | Tomás de gris mira atrás. Las vías y la pared invierten su lado en el contraplano, y Elena queda bajo el reloj al fondo. | La cara de Elena queda fuera de resolución. Verificar el ángulo de la mirada contra el original. |
| 4 · El bolsillo | Abrigo, guantes y sobre reconocibles. La imagen muestra el instante de inserción y un solo bolsillo. | El inserto no muestra cuánto o cómo se orientó la maleta desde el general. Confirmar si el original prescribe ese movimiento. |
| 5 · La partida | Conserva las anclas del general inicial y el tren queda al fondo. Elena permanece sola junto a la maleta. | El sobre ya no se ve. El estado guardado lo sitúa en el bolsillo, pero los píxeles no permiten confirmarlo. |

El conjunto mantiene el amanecer frío y ofrece cobertura diferenciada de lugar, miradas, acción de detalle y cierre. Esta revisión es cualitativa y de un solo observador. El PDF provisional contiene cinco imágenes y sus descripciones, en una página horizontal.

Para reproducir el recorrido, cargar el fixture con **node scripts/seed.mjs --pryxon**. Abrir **Planos**, revisar la intención y el momento del inserto, abrir **Prompt** para ver el orden de las referencias y **Revisión de continuidad** para registrar evidencia. **Preparar fotograma** permite revisar una cotización sin enviar una generación. **Imprimir** abre el storyboard en orden narrativo. Usar un directorio de datos separado para probar el proveedor simulado.

Pendiente de cotejo con el original del reclutador. Las referencias históricas no cubren todos los objetos del fixture y no se conocen el coste observado ni todos los ajustes y semillas de los intentos originales. No hay comparación causal con nuevos renders. El ensayo dental A/B y cualquier render de evaluación real requieren autorización y presupuesto.

## Cotejo con la muestra de ingesta recibida

El PDF recibido coincide byte a byte con `demo/el-anden/ingesta.pdf` (SHA-256 `9cd9958b76750f9190aef60b56e1d4092a700add97202ed081f4bcd64bf2e3e6`). Se identifica como una secuencia original de muestra creada para probar la ingesta. Sus cinco planos coinciden en orden y acción con el storyboard histórico: espera, sobre contra el pecho, mirada de Tomás, sobre en la maleta y partida del tren. El documento pide una locomotora oscura y vapor retroiluminado. En el primer fotograma se ve un vagón y vapor, pero la locomotora no se distingue. El quinto muestra el tren muy lejos, por lo que su forma y el vapor asociado quedan indeterminados. La muestra no prescribe el movimiento intermedio de la maleta.

La muestra no acredita por sí sola que sea el guion original entregado por el reclutador. La aceptación de Pryxon sigue pendiente de verificar esa procedencia. La comparación visual es cualitativa y no sustituye un ensayo de generación desde el documento con registro de costes y referencias.
