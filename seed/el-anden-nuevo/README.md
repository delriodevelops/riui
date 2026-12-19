# EL ANDÉN · Nueva producción

Vera quiere que su hermana le grabe los sonidos de la ciudad a la que se muda. Nora enciende la grabadora en el andén y empieza por guardar la despedida. La escena transcurre al amanecer en Portomar y dura 40 s en seis bloques.

## Abrir la producción

Desde el repositorio, ejecuta `npm run seed:anden` y abre el enlace que imprime. El proyecto tiene su propio nombre y biblioteca de referencias. Puedes consultar el guion, la biblia, el reparto, los seis bloques y las cuatro frases con sus audios sin configurar un proveedor.

- [Proyecto y guion](project.json)
- [Prompts de RIUI y orden de adjuntos](PROMPTS.md)
- [Referencias nuevas disponibles](refs/)
- [Muestras y audios de las cuatro frases](voices/)

## Orden de producción

1. **Reparto.** Revisa la cara, el vestuario y la hoja de Vera. Nora tiene cara aprobable por separado. Sus prompts de vestuario y hoja están preparados. Mantén una sola cara grande en cada hoja.
2. **Espacio y atrezo.** Completa la plancha maestra, el contraplano, la grabadora, la bolsa y el tren con los prompts de recursos. La grabadora pasa una vez de Vera a Nora. El tren permanece inmóvil durante la subida. Aprueba el máster antes de usarlo en el barrido 360°. Si el giro parcial es lo único válido, usa solo las vistas comprobadas.
3. **Voces.** Las cuatro líneas duran al menos 2 s. Usa las pistas exactas para los clips y los vídeos negros guía para preparar las hojas animadas de las dos hermanas. Exporta la voz de cada frase por separado y guarda el sonido del mar, el silbato y las ruedas como continuidad sonora.
4. **Clips.** En el bloque **El traspaso**, comprueba la grabadora a ambos lados del corte antes de tomar por válido el gesto entero. Si hace falta un empalme preciso entre dos generaciones, elige el fotograma fuente y úsalo para abrir el clip nuevo. En **Hasta luego**, confirma que la dirección del tren y la posición de Vera coinciden con la vista y que la voz viene de la portezuela.
5. **Montaje.** Comprueba las uniones con el sonido. Conserva la última pausa de Vera y deja caer el ruido de ruedas hasta que solo quede el mar. El proyecto está configurado a 1920 × 1080 y el montaje a 24 fps.

Los archivos marcados como pendientes en los prompts están por generar. El paquete contiene materiales de producción y todavía carece de los clips finales, el barrido y las hojas de voz animadas. Las referencias de Elena y Tomás pertenecen al ejemplo anterior.

Para regenerar los prompts desde los datos usa `npm run prompts:anden` con `ffprobe` en el PATH.
