# Auditoría del flujo por proyecto

La revisión sigue la creación del proyecto, la lectura del guion, el guardado del storyboard y el control de continuidad antes de generar. Se probó la ingesta con el modelo configurado y se revisaron Inicio, la auditoría, Planos, la navegación y el asistente en navegador.

| Recorrido | Hallazgo y resultado |
|---|---|
| Proyectos | La creación conserva el proyecto cuando falla la ingesta. Al cambiar de proyecto se reinicia el estado del proveedor y del asistente, incluidas las selecciones y operaciones de la vista anterior. |
| Guion e ingesta | La reconstrucción desde un guion sin planos numerados podía guardar cero planos aunque el resumen anunciara un desglose. La solicitud exige planos y biblia, reserva más salida para guiones largos y rechaza el guardado si faltan los planos. |
| Inicio | Se eliminó el segundo enlace de cada tarea. Preparar storyboard muestra el recuento y la lista de planos primero, con el detalle del análisis plegado y una acción para reintentar. |
| Vista previa y guardado | Antes se consultaba el modelo dos veces. Ahora se guarda la propuesta revisada y se comprueba proyecto, caducidad y revisión del documento de proyecto. Si cambia el proyecto o se reinicia el servidor, hay que volver a preparar la propuesta. |
| Recursos | La ingesta crea fichas y enlaces por proyecto. Los guantes estables quedan en la ficha y los estados de plano. La carta guardada conserva un contenedor separado del portador. |
| Planos | El validador revisa los eventos registrados. Todavía no mide distancias descritas en prosa entre planos. El resultado de Hanami demuestra que cero conflictos de eventos no equivale a continuidad espacial verificada. |
| Montaje | Se revisó la integración con los planos del proyecto. El seguimiento de Inicio ya reconoce un storyboard corto si todos sus planos tienen acción. No se verificó la edición visual de clips en esta pasada. |
| Ajustes y generación | La prueba usó el modelo de texto configurado. Se revisó la integración con el selector y los pasos de presupuesto. No se ejecutó una generación audiovisual. |

## Resultados de las ingestas reales

**«tito».** La copia temporal partió solo del guion. Guardó cinco planos. Elena tiene la carta desde el primero y conserva los guantes sin color definido. En el cuarto se registra que deja de sostener la carta y que la maleta pasa a contenerla. El estado persiste en el quinto y el validador no encontró conflictos. La carta quedó enlazada al quinto plano aunque el estado la describe oculta.

**«Hanami».** El proyecto temporal se construyó desde el guion sin referencias ni estados previos como entrada de la solicitud. La ingesta guardó 24 planos de 95 segundos en total. El mapa sitúa el torii a 120 m y al ciervo a 8 m del grupo cuando aparece. Conserva la dirección de la huida hacia el torii y al zorro delante del grupo.

| Corte | Discrepancia |
|---|---|
| 4–5 | La acción del plano 4 habla de unos 3,5 m para la foto. Las coordenadas aproximadas dan 4 m. Es una diferencia menor, pero el guion técnico debería reutilizar la misma medida. |
| 14–15 | Dani termina en Y≈13 y el ciervo en Y≈7. La acción de extender la mano se lee como un intento de tocarlo, pero faltan unos 6 m de acercamiento. |
| 17–20 | Dani y Marta terminan el 18 en Y≈48 y reaparecen en Y≈60 en el 19. Pasan de Y≈70 al final del 19 a Y≈90 al inicio del 20. Falta indicar cuánto tiempo pasa en esos cortes o mostrar el desplazamiento. |
| 20 | La llegada del zorro y la detención del grupo cierran bien en Y≈105 y Y≈95. Los 10 m se cumplen al final del plano, no cuando el grupo entra en Y≈90. |

Tras esta primera lectura se corrigió la copia temporal. La foto se toma a 4 m. Dani se acerca durante la reverencia y termina a 0,7 m del ciervo. Las marcas de la carrera coinciden en los cortes y el grupo se detiene a 10 m del zorro. Los 24 clips suman 107 s para respetar el mínimo de 4 s por generación. El montaje final de 90 s requiere recortar 17 s.

La auditoría avisa de saltos superiores a 1 m entre marcas explícitas del mismo eje X o Y en planos consecutivos. Omite reinicios de continuidad y cambios conocidos de localización. Hace falta revisar a mano la prosa sin coordenadas y el alcance de los gestos.
