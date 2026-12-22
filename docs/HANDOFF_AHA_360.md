# El Andén · paseo libre y referencia Cycles

Actualización del 22/12/2026. La ruta /explorar-aha abre el paseo en primera persona. La decisión posterior de caminar e interactuar sustituye la limitación a ocho paradas del handoff histórico.

- El archivo aha-walk.js controla el movimiento, las colisiones aproximadas en el andén y las acciones. La escala estimada es 1,65 m por unidad y la cámara está a 1,64 m. La vista inicial mira al norte desde el lado de la vía junto al reloj.
- aha-station.js dibuja la geometría, los reflejos, la niebla, el vapor y las luces. Los materiales se aproximan con shaders. El silbato es sintético. No hay simulación de tren ni acceso a interiores.
- Para reproducir la malla, ejecutar desde la raíz en WSL el mismo Blender y scene.blend del apartado 3 con -P scripts/export_aha_walk.py. El script subdivide los perfiles circulares y aplica biseles y normales ponderadas sobre una copia en memoria. Escribe station.bin.gz (AHA2 con diferencias por atributo) y normals.bin.gz. No guarda cambios en Blender.
- El botón 360° Cycles abre la parada más próxima por longitud. Las panorámicas originales conservan la altura de cámara anterior. Pasear vuelve al mismo tramo. El cambio de modo reinicia los faroles y la orientación.
- Comprobado en Chrome a 1280 × 720, con controles de escritorio y emulación táctil. Verificados los bancos, los faroles, la activación del silbato, el cambio de modo y las ocho paradas. Pendiente probar en teléfono físico.

## Iluminación del paseo

El control Luz mueve el sol del amanecer al mediodía. El visor recalcula el mapa de sombras al mover el sol. Los cristales, la madera y los metales interpolan capturas HDR locales con corrección de paralaje. El pase final añade oclusión de contacto y halos. El vapor y las piezas adicionales de la locomotora solo se muestran en el paseo.

Para reproducir la iluminación, abrir el Blender indicado en el apartado 3 con la escena original y `-P scripts/bake_aha_cycles.py`. Renderiza ocho capturas lineales en `~/.cache/riui-aha` y calcula en Cycles dos mapas de luz difusa con 64 muestras y diez rebotes. Se puede seleccionar `AHA_PASS=hdr` o `AHA_PASS=bake`. Después ejecutar `python scripts/filter_aha_probes.py` con numpy y opencv-python en la misma máquina o pasar el directorio de las capturas como argumento. Cada archivo probe contiene diez niveles de rugosidad filtrados con GGX. Los mapas day y gas se proyectan sobre cuatro franjas que aproximan suelo, fachada, tren y techo. Los detalles añadidos en el exportador web no forman parte de la captura de Blender. Cada farol modula la franja más cercana del mapa compartido. El sombreado local complementa la luz precalculada.

La captura de origen es `seed/showcase/refs/video360.mp4`, un barrido horizontal de 120 fotogramas. Ejecutar `python scripts/bake_aha_radiance.py /home/del_rio/aha-data/video360/pi3x64/cameras.json` con numpy y opencv-python para regenerar `sweep.bin.gz`. Se integran 64 vistas calibradas en una banda direccional SDR para los reflejos. El cielo y la niebla usan los tonos del percentil 95 hacia ambos extremos. Las superficies ocultas mantienen materiales aproximados.

Tras exportar la malla, ejecutar `python scripts/bake_aha_light.py` con numpy y embreex para actualizar `visibility.bin.gz`. El volumen de visibilidad usa 48 rayos por muestra. Aproxima la oclusión ambiental sin calcular el rebote de color de cada luz.

Texturas locales 1K de Poly Haven bajo [CC0](https://polyhaven.com/license) — [Concrete Floor 02](https://polyhaven.com/a/concrete_floor_02), [Fine Grained Wood](https://polyhaven.com/a/fine_grained_wood) y [Green Metal Rust](https://polyhaven.com/a/green_metal_rust).

## Archivo histórico del recorrido 360°

# Handoff · El Andén AHA-3D en recorrido 360° (Cycles)

Fecha: 22/12/2026. Estado: **funcionando en local y subido a `main` (commit `eb598ff`); pendiente revisión visual del usuario y pulido opcional**.

## 1. Qué se decidió y por qué

- Objetivo: que `/explorar-aha` se vea **como los renders de AHA-3D** (`public/aha-progress/video360_astra/test1.png`, `test47.png`): marquesina acristalada, fachada de ladrillo, reloj, bancos, farolas, tren, niebla y amanecer.
- Se probó antes un visor WebGL en tiempo real con la geometría de AHA-3D exportada a GLB (albedo 4096 px + luces en Three.js). El usuario lo rechazó: “no se parece en nada a las imágenes”. Motivo real: los renders son **Cycles path-traced**; el exportador web de AHA no lleva cristales transparentes, niebla volumétrica, vapor, reflejos ni luz física, y el atlas único queda escaso.
- Decisión del usuario: **recorrido 360° con panorámicas renderizadas en Cycles** (“la que se vea como las imágenes”). Es un tour por paradas, no movimiento libre continuo: se mira alrededor arrastrando y se avanza/retrocede entre 8 puntos del andén con fundido.

## 2. Estado actual (hecho)

| Pieza | Ruta | Estado |
|---|---|---|
| 8 panorámicas equirectangulares 4096×2048 (Cycles, 40 samples, denoise, JPEG q93) | `public/recon360/aha-tour/pano-*.jpg` | Hechas (8/8, ~8,2 MB en total) |
| Visor 360° (Three.js + importmap local) | `public/recon360/aha-tour.html` | Funcionando |
| Página RIUI que lo embebe | `src/app/explorar-aha/page.tsx` | Iframe a `aha-tour.html` + botón «Volver a RIUI» |
| Botón en Inicio | `src/app/page.tsx` | «AHA-3D 360°» → `/explorar-aha` |
| Script de render reproducible | `scripts/render_aha_panoramas.py` | Nuevo, sin ejecutar desde `scripts/` todavía (se usó una copia en Temp; mismo contenido) |
| README | `README.md` (línea ~26) | Actualizado a recorrido 360° |
| Visor WebGL anterior | `public/recon360/aha-walk.html`, `public/recon360/aha-demo/` | **Eliminados** (el segundo estaba ignorado en git; ya no existe en disco) |
| Renders de referencia | `public/aha-progress/video360_astra/{test1,test31,test47,test77}.png` | Versionados |

Paradas (orden sur → norte; coordenadas Blender `(x, y)` a altura de ojo 1,68 m; centro de la panorámica mirando al norte):

| # | id | etiqueta | x | y (Blender) | z glTF |
|---|---|---|---|---|---|
| 0 | `00-sur` | Extremo sur | 0,0 | -18,0 | +18,0 |
| 1 | `01-anden-sur` | Andén sur | 0,5 | -12,5 | +12,5 |
| 2 | `02-anden` | Andén | 0,8 | -7,5 | +7,5 |
| 3 | `03-reloj` | El reloj | 1,5 | -2,5 | +2,5 |
| 4 | `04-marquesina` | Marquesina | 1,1 | +2,5 | -2,5 |
| 5 | `05-tren` | El tren | 0,6 | +7,5 | -7,5 |
| 6 | `06-locomotora` | La locomotora | 2,5 | +12,5 | -12,5 |
| 7 | `07-norte` | Extremo norte | 1,2 | +17,5 | -17,5 |

Controles del visor: arrastrar para mirar; `W`/`↑` avanza, `S`/`↓` retrocede; `A`/`D` o `←`/`→` giran; rueda = zoom (46–94°); botones Anterior/Siguiente y barra de 8 paradas clicable; `R` o «Reiniciar vista» reencuadra; `Home`/`End` van a los extremos. En la parada 6 la vista inicial mira a la izquierda (`look: 0.95`) para enseñar la locomotora.

### Bug de “puedo girar pero no desplazarme” (ya corregido)

Durante el render solo estaban copiadas las panorámicas 00–05. Al pulsar Siguiente desde la 5 se pedía `pano-06-locomotora.jpg` (404); el callback de error no liberaba `state.navigating`, así que **la navegación quedaba bloqueada para siempre** aunque girar/zoom seguían funcionando. Solución aplicada en `aha-tour.html`:

- Las 8 panorámicas están ya en `public/recon360/aha-tour/`.
- `abortNavigation()` libera `state.navigating`, quita el fundido y avisa con un toast.
- Token de navegación (`navToken`) para ignorar callbacks tardíos.
- Timeout de seguridad de 9 s: si una imagen se cuelga, se libera el bloqueo.
- Si falla la carga inicial se muestra el error; si falla una intermedia, se vuelve al estado navegable.

Verificado con CDP/Playwright sobre `http://localhost:3210/explorar-aha` (viewport 768×432): carga en parada 0, `W` recorre 0→7 con `navigating=false` en cada salto, `W` en 7 muestra aviso de extremo, `S` vuelve a 6 mirando al sur (`yaw=3.14`), clic en punto de la barra salta a la parada 1, arrastrar cambia yaw/pitch, `D` gira, rueda baja FOV a 72, sin excepciones de consola.

## 3. Entorno y comandos

- RIUI en `C:\Users\Del Rio\.t3\projects\riui`; dev server en `http://localhost:3210` (`npm run dev`, ya corriendo durante la sesión).
- Chrome de pruebas con CDP en `http://127.0.0.1:9224/json` (pestaña única); si no está, abrir Chrome con `--remote-debugging-port=9224` o usar Playwright.
- WSL Ubuntu (`/home/del_rio`), RTX 4080 SUPER 16 GB. Blender 5.2.6: `~/blender-5.2.6-linux-x64/blender`.
- Escena AHA real: `~/aha-3d/runs/video360_astra/minimum/work/scene.blend` (¡no tocar!; ~110 mallas, luces, mar, costa, vapor, cristales, cámara animada de 120 frames).
- **OptiX no funciona** en esta máquina (error 7804); usar `prefs.compute_device_type = 'CUDA'` y `scene.cycles.device = 'GPU'`.
- Render de una panorámica: ~65 s a 4096×2048, 40 samples con denoise. Las 8 tardan ~8,5 min.
- **Cuidado con `/tmp` en WSL:** en esta sesión `/tmp/aha_pano` desapareció de golpe (posible reinicio de WSL) y se perdió la panorámica 07 ya renderizada; hubo que rehacerla. Renderizar siempre directamente a `public/recon360/aha-tour/` o copiar en cuanto termine cada una.

Comando de render (desde WSL, con el repo en `/mnt/c/Users/Del Rio/.t3/projects/riui`):

```bash
cd '/mnt/c/Users/Del Rio/.t3/projects/riui'
AHA_PANO_OUT="$PWD/public/recon360/aha-tour" \
  ~/blender-5.2.6-linux-x64/blender -b \
  ~/aha-3d/runs/video360_astra/minimum/work/scene.blend \
  -P scripts/render_aha_panoramas.py
```

Solo una parada (ejemplo, la 07): añadir `AHA_PANO_NODES=07-norte`. Otras variables: `AHA_PANO_W`, `AHA_PANO_H`, `AHA_PANO_SAMPLES`, `AHA_PANO_EYE`, `AHA_PANO_PREFIX`.

Convención crítica: cámara `type='PANO'`, `panorama_type='EQUIRECTANGULAR'`, rotación Euler `(90°, 0, 0)` (mira al norte +Y con el horizonte centrado). El visor coloca la textura en una esfera con `geometry.scale(-1,1,1)` y `dome.rotation.y = -π/2`, de modo que el centro de la imagen cae en `-Z` con `yaw=0`. Si se cambia la orientación de la cámara, hay que cambiarla también en el visor.

## 4. Qué queda por hacer (para Astra)

1. **Revisión visual final** de las 8 paradas (capturas 1440×900 y móvil 390×844): la 00 y la 01 son las más “brumosas/oscuras”; valorar si merece la pena reencuadrar (`look`) o re-renderizar alguna. La 06 ya lleva `look: 0.95`; comprobar que al llegar desde la 5 se ve la locomotora y que «Reiniciar vista» vuelve a ese encuadre.
2. **Probar otra vez el flujo completo tras el último cambio** (`look` de la 06 y `resetView`): `W` 0→7, `S` 7→0, clic en cada punto, botones Anterior/Siguiente (deshabilitados en extremos), arrastrar, `A/D`, rueda, `R`, `Home/End`. Confirmar `navigating=false`, sin errores de consola y sin 404 en Network.
3. **Móvil/táctil y viewport bajo:** la barra inferior ocupa ~95 px; en pantallas de poca altura (432 px) tapa bastante panorama. Opcional: media query `@media (max-height: 560px)` compactando la barra (ocultar etiquetas de puntos, reducir padding) y probar swipe táctil.
4. **Opcional (valor añadido):** hotspots clicables dentro de la panorámica (flecha “Siguiente” proyectada en la dirección de la siguiente parada) o miniatura/plano del andén. No es imprescindible: la barra de paradas ya funciona.
5. **`npm run typecheck`** (los últimos cambios de TS son `src/app/explorar-aha/page.tsx` y la etiqueta de `src/app/page.tsx`) y `npm test` si se toca algo más.
6. **Si haces cambios, commit y push** (ver §5). Los 8 JPG (~8,2 MB) ya están versionados; no hay GLB grande que subir.
7. **Cerrar el handoff**: actualizar este archivo con el estado final y borrar capturas temporales si se creó alguna.

## 5. Git (estado al escribir esto)

Último commit en `main`: `eb598ff replace AHA walk viewer with Cycles 360 tour` (ya en GitHub `delriodevelops/riui`). Working tree limpio.

Ese commit contiene:

- `public/recon360/aha-tour.html`, `public/recon360/aha-tour/pano-*.jpg` (8), `scripts/render_aha_panoramas.py`, `docs/HANDOFF_AHA_360.md`.
- `src/app/explorar-aha/page.tsx` (iframe a `aha-tour.html`), `src/app/page.tsx` (botón «AHA-3D 360°»), `README.md`, `.gitignore`.
- Borrado de `public/recon360/aha-walk.html` (visor WebGL anterior) y de la regla `aha-demo/` del `.gitignore`.

Si Astra añade pulido, mensaje sugerido: `polish AHA 360 tour hotspots and mobile layout`.

## 6. Límites que hay que decir con claridad

- Esto **no es movimiento libre continuo**: son 8 paradas con fundido; `W/S` salta de una a otra. Se parece a los renders porque cada parada es un render Cycles real.
- No hay cristales/transparencias interactivas, vapor animado ni física en tiempo real: todo está “cocinado” en cada panorámica.
- Si el usuario exige caminar libremente en cualquier dirección con calidad Cycles, en navegador no es posible con esta escena; harían falta muchas más paradas (o vídeo/NeRF/3DGS) o volver al WebGL en tiempo real, que el usuario ya rechazó por feo. No presentar el visor WebGL antiguo como equivalente.
- Las panorámicas se generaron con `scene.blend` completo (mar, costa, niebla, vapor, cristales, luces, cámara animada). No usar `scene_viewer.blend` (es la copia sin fondos que se hizo para el visor WebGL).
- Si se re-renderiza una parada, mantener el mismo nombre de archivo o actualizar `NODES` en `aha-tour.html` y `ALL_NODES` en `scripts/render_aha_panoramas.py`.

## 7. Criterio de “terminado”

- [ ] `public/recon360/aha-tour/` contiene exactamente las 8 panorámicas de la tabla y `aha-tour.html` carga la parada 0 sin errores.
- [ ] `W/S`, flechas, botones, puntos, arrastrar, `A/D`, rueda y `R` funcionan en escritorio; en móvil se puede mirar y navegar.
- [ ] No se puede quedar bloqueada la navegación si una imagen falla o tarda (timeout + abort).
- [ ] `npm run typecheck` en verde.
- [ ] README y handoff reflejan el estado final; cambios commiteados y pusheados a `main`.
- [ ] En la respuesta final al usuario: explicar que ahora ve las mismas panorámicas que los renders y que el movimiento es entre 8 paradas, no paseo libre continuo.
