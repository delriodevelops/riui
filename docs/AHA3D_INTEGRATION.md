# AHA-3D en RIUI (contrato, puente y simulación)

Fecha: 21/12/2026. Estado: **contrato, adaptador, ruta API, escena 3D y mock implementados**; la ejecución real de AHA-3D queda fuera de RIUI y **no se ha probado todavía contra una máquina con GPU**.

## Qué aporta AHA-3D

[`KevinXu02/aha-3d`](https://github.com/KevinXu02/aha-3d) (Apache-2.0) convierte un vídeo o un conjunto de fotos de una habitación en una **escena de Blender editable**: geometría de muebles y habitación, materiales foto-texturizados, luz ajustada y, opcionalmente, un visor WebGL autónomo. Usa Pi3X/escaneos para cámaras y nube de puntos, y tiene dos modos:

- **Minimum Mode** (~30 min): parte de fotos calibradas y puntos opcionales; modo `minimum`.
- **Pipeline completo** (~1–1,5 h): geometría y apariencia con agentes; modo `full`.

Requisitos reales: Linux o WSL2, Python 3.11+, Blender 5.x, GPU NVIDIA CUDA, SAM3, CLI de Codex y Node.js 20+ solo para exportar el visor. Por eso RIUI **no lo ejecuta en proceso**: lo trata como un proveedor espacial opcional externo, igual que ya hace con profundidad monocular.

## Piezas en el código

| Pieza | Archivo |
|---|---|
| Contrato del proveedor (`reconstructRoom`, `SpatialRoomRequest`, `SpatialRoomReconstructionResult`, artefactos) | `src/lib/providers/spatial.ts` |
| Adaptador HTTP real (`aha-3d`, Apache-2.0, `available()` solo con URL configurada) | `src/lib/providers/spatial-aha3d.ts` |
| Simulación determinista del contrato (`aha-3d-mock`, siempre disponible, todo `estimated`) | `src/lib/providers/spatial-aha3d-mock.ts` |
| Registro del servidor | `src/lib/providers/spatial-registry.ts` |
| Fusión pura de la reconstrucción en el plano del lugar (conserva anclas manuales, sustituye geometría, añade cámaras) | `src/lib/domain/spatial-reconstruction.ts` |
| Orquestación: valida fuentes, lee bytes, llama al proveedor, guarda artefactos, persiste el plano y el recurso | `src/lib/generation/spatial.ts` → `reconstructLocation` |
| Ruta API | `POST /api/projects/:id/spatial/reconstruct` |
| Interfaz | `src/components/spatial-plan.tsx` → «Reconstrucción 3D del lugar (AHA-3D)» en la ficha de cada localización |
| Persistencia | `SpatialScene.reconstruction` y `Resource.spatialReconstruction` (`src/lib/domain/types.ts`) |

El resultado se integra en lo que ya existía: la planta, la **Escena 3D del lugar** y la **Escena 3D del plano** leen `SpatialScene.geometry`, `anchors`, `cameras` y `lightingStates`; los planos pueden asignar las cámaras importadas y generar guías de encuadre como antes. Todo lo reconstructivo es **no canónico**: nunca sustituye plancha, decorado, cara, vestuario o atrezo, y los recursos derivados no se pueden promover a asset.

## Configurar el proveedor real

Variables (en `.env` o en el entorno del servidor; nunca en el código):

```env
RIUI_AHA3D_ENABLED=on          # off desactiva el proveedor real
RIUI_AHA3D_URL=http://localhost:8765
RIUI_AHA3D_TOKEN=              # opcional; se envía como Bearer
```

Sin `RIUI_AHA3D_URL`, `aha-3d` aparece como «No configurado» y la interfaz ofrece la simulación `aha-3d-mock`. El puente puede vivir en WSL2/Linux y RIUI en Windows: `localhost` funciona con el reenvío de puertos de WSL2; si no, usa la IP de la máquina.

## Contrato del puente HTTP

El puente es la única pieza que conoce AHA-3D, Blender y su sistema de coordenadas. Debe implementar:

### `GET /health`

Devuelve `200` si el puente y AHA-3D están listos. RIUI lo usa en `probe()`; no es obligatorio para el botón, que solo comprueba `available()`.

### `POST /v1/reconstruct`

Cabecera opcional `Authorization: Bearer <RIUI_AHA3D_TOKEN>`.

Petición (`riui-aha3d-request/1`):

```json
{
  "schema": "riui-aha3d-request/1",
  "assetId": "ast_room",
  "mode": "minimum",
  "rounds": 2,
  "shellStage": true,
  "coordinateSystem": "riui-v1",
  "sources": [
    {
      "mediaId": "med_abc",
      "kind": "video",
      "mime": "video/mp4",
      "filename": "room.mp4",
      "dataBase64": "…"
    }
  ]
}
```

`rounds` y `shellStage` son opcionales (`--rounds`, `shellStage.enabled` de AHA-3D). Los vídeos/fotos van en base64 porque el puente puede estar en otra máquina; RIUI limita las fuentes a 60 archivos y 500 MB en total.

Respuesta (`riui-aha3d-response/1`):

```json
{
  "schema": "riui-aha3d-response/1",
  "model": "aha-3d-1.1",
  "coordinateSystem": "riui-v1",
  "scene": {
    "anchors": [{ "id": "door", "label": "the door", "positionM": [-1, 0, -2.5], "provenance": "reconstructed", "confidence": "estimated" }],
    "geometry": [{ "id": "wall-front", "label": "front wall", "kind": "box", "role": "architecture", "centerM": [0, 1.35, 2.8], "sizeM": [4.4, 2.7, 0.1], "provenance": "reconstructed", "confidence": "estimated" }],
    "cameras": [{ "id": "cam-01", "name": "master", "positionM": [0, 1.6, 2.4], "targetM": [0, 1.2, -1], "focalLengthMm": 24, "sensorWidthMm": 36 }],
    "lightingStates": [{ "name": "daylight", "sunAzimuthDeg": 135, "sunElevationDeg": 28, "keyColorK": 5600, "ambient": 1.1, "provenance": "estimated", "confidence": "estimated" }],
    "unobserved": [{ "id": "behind-sofa", "label": "area behind the sofa", "reason": "never shown in the source video" }],
    "notes": "room rebuilt from a 12 s video"
  },
  "artifacts": [
    { "kind": "blend", "filename": "room.blend", "mime": "application/octet-stream", "dataBase64": "…" },
    { "kind": "viewer-html", "filename": "viewer.html", "mime": "text/html", "dataBase64": "…" },
    { "kind": "cameras-json", "filename": "cameras.json", "mime": "application/json", "dataBase64": "…" }
  ],
  "provenance": "reconstructed",
  "confidence": "estimated",
  "limitations": ["areas outside the recorded views are estimated"],
  "license": "Apache-2.0"
}
```

Reglas:

- **`coordinateSystem: "riui-v1"`**: el puente convierte la salida de AHA-3D a la convención de RIUI: metros, mano derecha, `+X` derecha, `+Y` arriba, `+Z` hacia la cámara principal (que mira a `-Z`), acimut 0 mirando a `-Z`, sentido horario positivo. Si el puente omite el campo, RIUI lo acepta igualmente; si AHA-3D entrega otro origen o ejes, la conversión (traslación, escala y giro) es responsabilidad del puente.
- Formatos admitidos en `scene`: los mismos que el plano espacial (`box`, `plane`, `landmark`, `mesh-ref`; anclas; cámaras virtuales; estados de luz). Los `mesh-ref` pueden traer `pointsM` (máx. 200) y `mediaId` para una malla importada (GLB/OBJ) guardada como artefacto.
- **Procedencia honesta**: solo se marca `provenance: "reconstructed"` lo que el pipeline haya producido y verificado como geometría; lo estimado va como `estimated`. La UI y la Biblia trataban ya `estimated`/`unverified` como aviso, y `reconstructed` no se declara por defecto en ningún sitio.
- **Artefactos**: máx. 24, 400 MB cada uno. Se guardan como documentos del proyecto (descargables desde el recurso) y el `.blend`/visor quedan referenciados en `SpatialScene.reconstruction`. Los artefactos son auxiliares: RIUI no los ejecuta ni los manda a los modelos de imagen/vídeo.
- Errores: `4xx`/`5xx` con texto breve; RIUI muestra el código y hasta 300 caracteres sin exponer el token.

El adaptador valida la respuesta con zod (`Aha3dBridgeResponseSchema`) y guarda el resultado con las mismas reglas que el resto de proveedores.

## Flujo en RIUI

1. En **Recursos → localización → Planta y geometría espacial**, el usuario elige `AHA-3D` o la simulación y pulsa reconstruir. Fuentes por defecto: referencias de la localización (plancha, contraplano, barrido) y vídeos del proyecto; también se pueden pasar `sourceMediaIds` concretos por API.
2. `reconstructLocation` comprueba pertenencia y tamaños, llama al proveedor, guarda artefactos y fusiona la escena:
   - conserva las **anclas manuales** del usuario y sustituye las estimadas por las del proveedor;
   - sustituye la geometría anterior por la reconstruida (hasta 200 primitivas);
   - añade o reemplaza cámaras por id (hasta 30 en total);
   - actualiza luz y zonas no observadas;
   - anota `provider`, `reconstruction` y el recurso con `spatialReconstruction`.
3. La escena 3D del lugar y la del plano muestran ya esa geometría y cámaras; las guías de encuadre existentes se invalidan solas si cambia la escena (`sceneHash`).
4. Resultado cacheado por proveedor + ids de fuentes + modo: repetir la misma petición no vuelve a reconstruir.

## Simulación de contrato (`aha-3d-mock`)

Siempre disponible, sin red, Python, GPU ni archivos externos. Devuelve una habitación determinista de 4,4 × 5,6 × 2,75 m, dos cámaras, cuatro anclas y tres artefactos de ejemplo (`.blend`, visor HTML y `cameras.json` con texto de marcador). Todo va marcado `estimated`/`estimated`, con limitaciones explícitas, y la interfaz lo llama «Simulación»; sirve para probar API, persistencia, escena 3D, etiquetas y descargas antes de montar el puente real. **No es una reconstrucción real.**

## Puesta en marcha real en este equipo (21/12/2026)

Entorno preparado en **WSL Ubuntu** (`~/aha-3d`, rama 1.1) con la RTX 4080 Super:

- Blender **5.2.6 LTS** en `~/blender-5.2.6-linux-x64/blender`.
- Entorno del pipeline `~/aha3d-env` con `pip install -e ".[pipeline]"` y `aha3d check-config` en **OK**.
- **Pi3X**: repo `~/Pi3`, entorno `~/pi3x-env` (PyTorch 2.5.1+cu121 con CUDA), checkpoint `~/.cache/hf/pi3x.safetensors` (5,1 GB, licencia **CC BY-NC 4.0**, solo no comercial).
- **Codex CLI 0.179.0** en `~/.npm-global/bin/codex`, con la sesión de `~/.codex` copiada del Windows del usuario.
- **Bundles Pi3X** generados desde las fotos reales de las cuatro estancias: `~/aha-data/{estacion,invernadero,cine,azotea}/pi3x` (una foto frontal por sala; `cameras.json` + `reference_samples.npz` + `predictions.npz`).
- `~/aha-3d/configs/runtime.local.json` y `~/aha-3d/runs/<sala>/run.json` (Minimum Mode, modelo `gpt-6.3-astra`, `geometry`/`appearance` desactivados, `task_instructions` pidiendo la sala vacía, puerta abierta transitable y materiales fieles a la foto).
- `aha3d check-config --runtime configs/runtime.local.json` y `aha3d run --config runs/<sala>/run.json --dry-run` pasan en las cuatro salas.
- **Sin Codex: reconstrucción propia con cualquier modelo (o ninguno).** Las etapas agente de AHA-3D (`minimum`, geometry, appearance) dependen de `codex exec`; al agotarse la cuota de Codex se sustituyó esa parte por un script determinista propio, `scripts/aha_photo_walkthrough.py`, que se ejecuta dentro del Blender de AHA-3D y no llama a ningún modelo:
  1. parte de los bundles Pi3X reales ya generados por `aha3d prep` (foto + `cameras.json` + `predictions.npz`);
  2. construye la malla densa de la sala con la nube de puntos Pi3X en el mundo calibrado y usa la **foto original como textura de emisión** (materiales y luz reales de la foto);
  3. añade un parche de suelo con la textura de suelo de la propia foto, un **recorte humano real** con alfa (`seed/showcase/refs/human-back.png`, sacado de la hoja de la viajera) y una **puerta temática inesperada** por sala (cabina roja de estación, arco de hojas de invernadero, cortina de cine, puerta neón de azotea);
  4. renderiza 4 clips de 64 fotogramas (24 fps) con cámara que entra, gira para enseñar la sala y cruza la puerta; se unen con `xfade` de 0,25 s en un único recorrido de ~10 s;
  5. renderiza también el **mapa de profundidad real** por pase de shader (más claro = más cerca, figura en cian) con el mismo movimiento de cámara;
  6. salida: `seed/showcase/media/walkthrough-color.mp4`, `walkthrough-depth.mp4` y `keyframe.png`.
- El seed `npm run seed:showcase -- --force` adjunta esos vídeos, el fotograma y las fotos reales al proyecto showcase; ya no hace falta Codex ni Krea para verlo.
- SAM3 no se instaló porque Minimum Mode lo usa solo para máscaras opcionales; los `run.json` no lo requieren.
- El puente HTTP de RIUI (`spatial-aha3d.ts`) sigue pendiente de exponer `POST /v1/reconstruct`; mientras tanto el showcase consume los MP4/fotograma directamente como recursos y como clip del plano.

## Límites y siguiente paso

- No se ejecuta AHA-3D real en RIUI ni se incluye su código (licencia y dependencias pesadas aparte); el puente es responsabilidad del usuario/instalación.
- No se ha validado con una GPU ni con un vídeo real; la precisión geométrica y la fidelidad de los materiales son las de AHA-3D y sus límites.
- No hay todavía **referencia de movimiento** (renderizar el recorrido de cámara/bloqueo a vídeo y adjuntarlo como `@videoN` a los clips): es la siguiente fase natural sobre esta escena reconstruida, con su propio scope de prompt, huella de frescura y control de huecos `maxRefVideos`.
