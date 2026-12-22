# Visión de producto de RIUI

## En una frase

**RIUI convierte un guion en un storyboard y un vídeo coherentes.** Lo hace guiando al usuario por el oficio que funciona: referencias, fotogramas opcionales, QC y montaje. Los modelos de imagen, vídeo y lenguaje son intercambiables.

## El problema

Generar una imagen bonita con IA es fácil. Generar cinco planos seguidos donde la misma persona lleva la misma ropa en el mismo sitio, con la misma luz y con los objetos en el estado correcto es difícil. Hoy se consigue a base de oficio disperso: prompts larguísimos, skills, carpetas de referencias, hojas de cálculo y revisión a ojo. Cada modelo nuevo obliga a reaprenderlo todo.

## Para quién

- **Directores y directoras de animática, guionistas y creativos de agencia** que necesitan un storyboard creíble hoy y un vídeo de prueba mañana.
- **Equipos de producción** que reutilizan personajes y escenarios entre piezas.
- No hace falta saber escribir prompts. Hace falta saber qué plano se quiere.

## Principios

Ordenados: si chocan, gana el de arriba.

1. **La coherencia antes que la espectacularidad.** Un plano precioso que rompe la continuidad es un plano malo. La app frena a quien vaya a romperla.
2. **El oficio va dentro del producto.** Las buenas prácticas de [la biblia de producción](PRODUCTION_BIBLE.md) y las [skills](../skills/README.md) no son documentación aparte: son el motor que compone cada prompt y la lista que revisa cada resultado.
3. **Los datos son la verdad; el prompt, un derivado.** Lo que el usuario edita son personajes, lugares, planos y estados. El prompt se compila a partir de eso para el modelo elegido y se puede ver y retocar, pero no es la fuente de verdad.
4. **Los modelos son intercambiables.** Cambiar de Seedance a Kling, o de Krea a otro proveedor, no cambia el proyecto. Cada modelo declara qué sabe hacer y la app se adapta.
5. **Elegir cómo rodar cada escena.** En una escena continua, proponer un clip con cortes si caben los tiempos y las referencias. Para varios clips, ofrecer fotogramas iniciales y finales independientes cuando el empalme requiera precisión. El usuario decide.
6. **Nunca se gasta sin que el usuario lo sepa.** Cada generación enseña su coste estimado antes de lanzarse. El asistente prepara, pero no genera por su cuenta.
7. **Siempre se sabe dónde se está.** Tres zonas fijas (navegación, lienzo, inspector) y una timeline. Sin modales anidados ni paneles que se mueven.

La guía de producción de RIUI (`/guia`) explica cómo conectar el cliente MCP o las claves propias y lleva las prácticas de la biblia a las pantallas donde se aplican.

## Conceptos del producto

| Concepto | Qué es |
|---|---|
| **Proyecto** | Una pieza: su guion, su biblia, sus planos y la timeline. |
| **Biblia** | Lo que no cambia entre planos: logline, look, luz y hora, mapa del lugar con distancias y reglas de continuidad. |
| **Biblioteca de assets** | Personajes, localizaciones, atrezo y estilos **reutilizables entre proyectos**. Cada asset tiene su descripción canónica, sus locks, su escala y sus imágenes de referencia por rol (cara, vestuario, hoja, plancha, contraplano, objeto). |
| **Plano** | Una unidad de la timeline: tamaño, descripción, acción visible, cámara, lente, duración, qué assets salen, en qué estado está cada objeto, notas. Tiene un fotograma y un vídeo, cada uno con su historial de versiones. |
| **Timeline** | En Planos sitúa cada toma en el orden de producción y enseña el primer fotograma del clip cuando existe. En Montaje sitúa los clips en el tiempo del corte, con recorte, reordenación, cabezal y zoom. El MP4 sigue el orden y los recortes de Montaje. |
| **Workflow** | El recorrido guiado: guion → biblia → referencias → fotogramas opcionales → QC → vídeo → montaje. Enseña qué está hecho, qué falta y cuál es el siguiente paso. |
| **Asistente** | Un copiloto que conoce la biblia de producción y las skills. Analiza el guion, propone planos, redacta descripciones, revisa continuidad y explica por qué. Funciona con cualquier modelo de lenguaje y con la clave de cada uno: Claude, OpenAI, Gemini, OpenRouter, Ollama o cualquier endpoint compatible, eligiendo el modelo de la lista del propio proveedor. Y al revés: un cliente MCP (Claude, ChatGPT, Cursor…) puede manejar RIUI desde fuera con su propio modelo y las skills de RIUI. |
| **Recurso** | Material suelto del proyecto (moodboard, vídeo de referencia, sonido, boceto) que aún no es referencia de un asset. Se puede convertir en asset. |
| **Mención (@slug)** | Cada asset, plano y recurso tiene un identificador único. Escribir `@elena` en cualquier campo lo usa sin seleccionarlo; el motor lo traduce al apodo visual o a una referencia. |
| **Ingesta** | Soltar lo que se tenga, ordenado o no. Una sola llamada al modelo de lenguaje lo reparte en personajes, lugares, objetos, material, biblia, borrador de guion y planos, y la app enseña lo que falta. No genera nada. |
| **Revisión** | La ingesta adapta las duraciones inferidas al modelo y usa apodos visuales en los campos del prompt. La auditoría distingue bloqueos de generación, recomendaciones y tareas de producción. Cada arreglo se comprueba repitiendo la revisión. |
| **Generación** | Una llamada a un modelo: proveedor, modelo, prompt final, referencias en orden, semilla, coste y resultado. Se guarda todo para poder repetirla. |

## Recorrido principal

1. **Crear un proyecto** y soltar lo que haya: una idea, el guion, fotos, voces, vídeos. La IA lo ordena y la app lista lo que falta.
2. **Analizar:** el asistente extrae personajes, localización, atrezo, luz y planos. El usuario corrige.
3. **Referencias:** para cada asset, la app propone las referencias que dicta la biblia de producción (cara → vestuario → hoja; plancha → contraplano; objetos sobre gris). Se generan o se suben. Los assets ya existentes en la biblioteca se reutilizan.
4. **Fotogramas:** el visor identifica el plano y el material seleccionado. Debajo se elige entre el decorado vacío, el fotograma inicial y el clip. Cada plano compone su prompt con las referencias en orden. El linter avisa antes de generar (nombres, direcciones relativas, gestos finos, escala sin medir…). Se genera, se compara con las versiones anteriores y se aprueba.
5. **Vídeo:** cada plano aprobado se anima desde su fotograma con el modelo elegido y el prompt de la skill que corresponde a ese modelo.
6. **Montaje y exportación:** recorta la entrada o salida de cada clip y ordena el corte. Estas decisiones se guardan en el proyecto con el recorte ligado a la toma de vídeo. La secuencia de producción conserva el orden de raccord y las duraciones de generación. Como animática, el montaje puede sostener fotogramas fijos o reservar en negro el tiempo de planos pendientes. Exporta el corte a MP4 y el storyboard a PDF.

## Qué no es

- No es un generador de un clic: el usuario decide cada plano y la app le ayuda a decidir bien.
- No es una web de escaparate: es una herramienta de trabajo, con interfaz sobria y sin WebGL.

## Cómo sabremos que funciona

Son los criterios de la prueba de Pryxon, que son también los del producto:

- **Coherencia** entre planos: identidad, vestuario, lugar, luz, objetos y lógica espacial. Es lo que más pesa.
- **El usuario final** entiende qué hacer en cada momento sin manual.
- **Las decisiones técnicas** están explicadas (README y biblia).
- **Código legible.**
- **Extras:**
  - vídeo de planos;
  - regenerar un plano sin romper la coherencia;
  - cambiar una referencia y propagar el cambio;
  - detectar fallos de continuidad;
  - exportar a PDF o vídeo;
  - coste por plano;
  - modelos intercambiables.

## Alcance

**Primera versión (entrega del 24/12):**
- proyectos;
- biblioteca de assets;
- biblia;
- planos y timeline;
- motor de prompts con las skills;
- linter de buenas prácticas;
- generación de imagen y vídeo con Krea (más un proveedor simulado sin coste);
- asistente con LLM intercambiable;
- exportación del storyboard;
- voz por personaje y diálogo por plano con ElevenLabs (directo o vía Krea), siguiendo voicesheet;
- proyecto de ejemplo «EL ANDÉN»;
- servidor MCP (`/api/mcp`): un cliente externo lee y edita proyectos, busca @menciones, consulta lo que falta, suelta archivos, lee las skills y la biblia de producción y genera en dos pasos (cotizar → confirmar);
- claves propias de cualquier proveedor en Ajustes, con elección de modelo.

**Después:**
- detector de continuidad con modelo de visión;
- propagación automática de cambios de referencia;
- ComfyUI local como proveedor;
- colaboración.

### Visita interactiva de HANAMI

La guía permite pasar de rostro, vestuario y ficha a la hoja de voz animada y a la escena. El material original funciona sin claves ni proyectos locales. Al cargar la demo aparecen accesos al editor. Proyectos se reserva para el trabajo diario.

La guía presenta el corto sobre fondo oscuro y conserva la posición de reproducción durante la visita. Los accesos a la risa y al revelado llevan del instante de la película al control por fotogramas. El espacio de trabajo conserva su tema. Los controles compartidos adaptan los componentes de shadcn/ui a los tokens de RIUI y usan Lucide para los iconos de interfaz.

### Exploración de El Andén

El visor independiente de AHA-3D permite comprobar distancias y encuadres caminando por la escena local. Conserva las ocho vistas de Cycles como referencia de iluminación. El control de luz permite estudiar el mismo encuadre desde el amanecer hasta el mediodía. El paseo estima la escala a partir del mobiliario y combina la luz difusa de Cycles con reflejos HDR y materiales de rugosidad variable en tiempo real. No modifica la escena de producción ni inicia generaciones.

### Estudio 3D dirigido por conversación (idea de demo)

Una capa de demostración sobre el explorador, no un sustituto del editor de tres zonas. El usuario entra en el Andén o en una escena generada, se mueve por el mapa y dirige por texto o voz: «Elena empieza aquí, espera dos segundos, camina hasta la puerta y le da un puñetazo a Tomás». El asistente coloca las cápsulas, ajusta posiciones, tiempos y cámara, y el visor enseña el resultado al instante. Cuando la dirección está lista, «haz la animación» renderiza la referencia de movimiento en MP4 (color y profundidad), se adjunta como `@video1` y Seedance genera el vídeo fotorrealista con el prompt compilado. La generación final sigue el principio de siempre: coste a la vista y confirmación explícita antes de gastar.

Ya funciona: el mapa 3D de AHA, la dirección en vivo por texto o voz (dictado del navegador), las cápsulas referenciadas a `@imageN`, la selección y colocación en el propio visor, la timeline con deshacer/rehacer y borrador local, `direct_motion` con trayectorias independientes, el fallback al asistente para órdenes abiertas, el render local de la referencia con progreso y cancelación, el paquete de salida, la transferencia de movimiento a Seedance y la generación del vídeo final con cotización y confirmación. Lo que falta para la demo completa: gestos y poses articuladas.

## Claridad visual

RIUI inicia en modo claro. Ajustes permite elegir también Oscuro o Sistema. La navegación usa superficies neutras y controles redondeados. En las fichas, las referencias preceden a la descripción técnica. En personajes, el rostro identifica la ficha y la hoja sigue siendo la referencia de producción.

Inicio y Guion comparten una tira de planos para abrir una toma directamente. Guion alterna entre escritura y biblia visual. En Ajustes, la conexión externa y el catálogo se despliegan bajo demanda. La navegación del estudio se adapta al espacio disponible y respeta la preferencia de movimiento reducido.
