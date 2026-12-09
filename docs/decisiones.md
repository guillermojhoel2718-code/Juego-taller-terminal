# Registro de decisiones técnicas (`docs/decisiones.md`)

## 2026-12-09 — Decisiones de arquitectura acordadas en `/grill-me`

1. **Modelo 3D principal (`centro_san_luis_complejo_v1.glb` vs `.fbx`):**
   - Se utiliza `centro_san_luis_complejo_v1.glb` (9.4 MB, comprimido con Meshopt + `EXT_mesh_gpu_instancing` + `KHR_mesh_quantization`) decodificado con `MeshoptDecoder` local.
   - `centro_san_luis_complejo_v1.fbx` (108 MB) permanece intacto en la raíz como respaldo y excluido de Git (`.gitignore`).

2. **Integración híbrida del escenario 3D:**
   - Escenario único integrado: `centro_san_luis_complejo_v1.glb` se monta a escala humana real como protagonista del mundo, con el circuito de 3 carriles recorriendo/rodeando sus explanadas.
   - Se conserva la plaza procedural como entorno base y **fallback seguro** si falla la carga del `.glb`.
   - Tratamiento visual: **maqueta arquitectónica cálida integrada al atardecer** (dado que el GLB original exporta un único material gris `DefaultMaterial`, se le aplica un acabado arquitectónico claro cálido optimizado para iluminación de atardecer, sombras y altos FPS).

3. **Visión por Computadora en navegador (MediaPipe Hand Landmarker offline):**
   - Se reemplaza el detector por color de piel de `src/vision.ts` por `@mediapipe/tasks-vision` con activos locales (`app/public/mediapipe/wasm` y `app/public/mediapipe/hand_landmarker.task`), siguiendo la lógica de `VC-para-modelos` (operador más cercano con `NUM_HANDS = 4`, filtro One Euro, prioridad de cámara física sobre virtual, overlay 2D de landmarks).
   - Mapeo de gestos: **control completo con 1 mano tipo swipe/scroll en 4 direcciones** (arriba = saltar, abajo = agacharse/rodar ~0.75 s, izquierda/derecha = cambiar de carril).
   - Estrategia anti-rebote: **swipe libre por impulso rápido + eje dominante + bloqueo anti-rebote** (~350 ms de cooldown + supresión de retorno al centro) para evitar disparos contrarios al devolver la mano. Teclado siempre activo como respaldo.

4. **Migración a `app/` Vite + TypeScript 100% offline:**
   - Se migra el código desde `plaza-escapada-virtual-da7518cd-781d-4d6d-8d73-56101f85c794/` (que queda intacto como respaldo) hacia `app/` con Vite + TypeScript, `base: "./"`, sin CDN ni scripts externos de Pillowfort.

5. **Asignación de agentes en Deska:**
   - `ORQ-01` orquesta y redacta la documentación de control.
   - `AG-01` (`Antigravity principal` · `gemini-4-neon-high`) asume scaffolding Vite/offline (`T-3`), integración 3D GLB/Meshopt (`T-4`), integración `main.ts`/UI y verificación en navegador (`T-6`).
   - `CX-01` (`Codex gjhoel`, ya que `Codex principal` agotó su cuota mensual) asume el subsistema de Visión por Computadora MediaPipe Swipe y sus pruebas unitarias (`T-5`).

## 2026-12-09 — Ajustes de ingeniería aplicados durante implementación

- **Poda de instancias interiores en `centro_san_luis_complejo_v1.glb` (`AG-01`):** al decodificar el GLB se eliminó el nodo de cámara ortográfica `3D_View_{3D}` y se podaron 44 `InstancedMesh` de mobiliario/vegetación interior invisibles desde el circuito exterior para mantener rendimiento fluido. El complejo quedó montado en `84.87 m × 7.82 m × 80.13 m` con `6.30 m` de holgura continua frente al murete interior de la pista.
- **Paleta cálida de maqueta arquitectónica (`AG-01`):** 5 `MeshStandardMaterial` compartidos compatibles con `THREE.InstancedMesh` (piedra caliza `#e9dccb`, arenisca `#dfd0bc`, terracota suave `#cfa686`, acero bronce `#4c443d` y vidrio reflejante `#7f9aa9`), con densidad de `FogExp2` ajustada de `0.0068` a `0.0044` y cámara de sombras ampliada (`d: 42`, `far: 145`).
- **Calibración de swipe anti-rebote (`CX-01`):** ventana `180 ms`, relación de eje dominante `1.35`, cooldown global `350 ms`, bloqueo de dirección opuesta `550 ms`, bloqueo al operador más cercano con `NUM_HANDS = 4`, `MIN_PALM_SIZE = 0.055` y gracia `1000 ms`, más agachado temporizado `0.75 s` en `main.ts`.

## 2026-12-09 — Fase 4: Escala monumental del GLB, menos obstáculos y CV anti-multitud (`T-7`, `T-8`, `T-9`)

- **Escala monumental del edificio (`T-7`):** el predio Revit completo mide `344.53 m × 325.30 m`, por lo que al comprimirse en `r = 44.5 m` quedaba de solo `3.87 m` de alto. Se amplió `TRACK_RADIUS` de `56 m` a `92 m` (`LAP_LENGTH = 578.05 m`), `COMPLEX_TARGET_RADIUS` a `81.5 m` (~`163 m` de diámetro) con realce arquitectónico Y `1.448×` (altura visible >`10 m`, `5.30 m` de holgura al murete interior), niebla suavizada a `0.0026`, `camera.far = 480` y nueva cámara de título despejada delante del arco de salida mirando a la fachada del complejo.
- **Reducción de obstáculos (`T-7`):** se eliminó el obstáculo extra intermedio, se amplió el espaciado (`21.0 → 17.5 m` vuelta 1; mínimo `14.2 m` vueltas 2+) y se dejó el `81%` de filas con 1–2 carriles abiertos (**-62%** de densidad: `25.1 → 9.5` obstáculos por cada 100 m), con calentamiento en `28 m`, `52 m` y `76 m`.
- **Calibración CV anti-multitud (`T-8`):** se reemplazó el seguimiento por índice crudo de arreglo (vulnerable al reordenamiento de MediaPipe cuando entran/salen personas) por anclaje espacial `(x, y, size, handedness)` con `NUM_HANDS = 6`, `MIN_PALM_SIZE = 0.068`, `MIN_HANDEDNESS_SCORE = 0.60`, deduplicación `< 0.08`, coincidencia espacial `<= 0.30`, relevo solo si otra mano es `>= 1.35×` más grande durante `5` frames consecutivos, guarda `MAX_PALM_JUMP = 0.18` y `REENTRY_SKIP_FRAMES = 2`. El overlay 2D atenúa manos ignoradas y muestra `"1P · +N ign."`.

## 2026-12-09 — Fase 5: CV ágil sin residuos, portable Windows autónomo y Git (`T-10`, `T-11`)

- **Máquina de estados ágil con fin de trazo al frenar (`T-10`):** se subió la respuesta del filtro One Euro (`beta = 24`), se añadió detección explícita de reposo (`restSpeed` / `restConfirmMs = 55–75 ms`) que cierra el trazo anterior, ancla el punto de reposo y limpia residuos + `blockedDirection` para detectar el siguiente gesto (ej. saltar) como 100% nuevo. Además se separó `sameAxisCooldownMs` de `crossAxisCooldownMs` (`75–135 ms`) para encadenar cambios de carril y saltos sin lag, con soporte idéntico para mano izquierda o derecha y selector de presets **Normal | Rápido | Ultra** en el HUD (`Rápido` por defecto, persistido en `localStorage`).
- **Paquete portable Windows 100% autónomo (`T-11`):** `app/tools/build-portable.mjs` genera `portable/` con `Iniciar_Juego.bat` (CRLF), `serve.mjs` (puerto automático desde `5173`, MIME completos para `.glb`/`.wasm`/`.task`), `LEEME.txt`, `app/` compilado offline y `portable/node/node.exe` (Node.js v22.14.0 win-x64 vía `--with-node`).
- **Política GitHub (`origin/main` + Release):** `.gitignore` excluye `*.fbx`, `node_modules/`, `app/dist/`, `portable/node/` (`node.exe` ~80 MB > 50 MB) y la carpeta original de respaldo `plaza-escapada-virtual-da7518cd-.../`. La carpeta `portable/` (`Iniciar_Juego.bat`, `serve.mjs`, `LEEME.txt`, `portable/app/`) se publica directamente en `main`, y el paquete ZIP 100% autónomo con `node.exe` incluido se publica en GitHub Releases (`v1.0.1-portable`).

## 2026-12-09 — Fase 6: Zona Neutra Adaptativa ("Casa") y detección a distancia con 1 sola mano (`T-12`)

- **Eliminación definitiva de disparos al regresar la mano (`T-12`):** se sustituyó el bloqueo temporal de dirección opuesta (que se borraba al pausar brevemente en el extremo antes de regresar) por una **Zona Neutra Adaptativa ("Casa")** con estados independientes por eje (`armed` vs `displaced`). Al salir rápido del centro se dispara la acción; regresar hacia `homeCenter` jamás dispara la dirección contraria (ni en horizontal ni al bajar/subir tras saltar/agacharse) y re-arma en silencio al reingresar en `rearmRadius`.
- **Salto/agachado libre y ergonomía anti-fatiga (`T-12`):** el eje vertical puede disparar aunque el eje horizontal siga desplazado; cuando un eje está armado y en reposo, `homeCenter` deriva suavemente (`tau = 1.4 s`) para adaptarse a la postura cómoda sin falsos disparos, y si se mantiene desplazado quieto `>= 1200 ms` se re-centra en silencio.
- **Cualquier distancia (~0.5–3 m) + 1 sola mano estricta (`T-12`):** `MIN_PALM_SIZE = 0.028`, captura `480×360`, confianza MediaPipe `0.45`, escala proporcional al tamaño de palma (`REF_PALM_SIZE = 0.11`, clamp `0.42–1.45`) y bloqueo estricto espacial a 1 única mano (`NUM_HANDS = 6`, `OPERATOR_SWITCH_CONFIRM_FRAMES = 6` a `>= 1.40×`). El overlay 2D dibuja la elipse de zona casa y la línea elástica al desplazarse.

## 2026-12-09 — Fase 7: Óvalo fijo centrado en cámara (`(0.5, 0.5)`) con guías `↑ ↓ ← →` (`T-13`)

- **Óvalo fijo siempre centrado (`T-13`):** tras la prueba visual del usuario, se fijó `FIXED_HOME_CENTER = { x: 0.5, y: 0.5 }` para que el óvalo nunca derive hacia las esquinas y sea visible en todo momento (incluso antes de mostrar la mano). Los presets **Normal | Rápido | Ultra** definen directamente su tamaño claro en pantalla (`0.19×0.22`, `0.155×0.185`, `0.12×0.145`), con guías direccionales `↑ ↓ ← →` por fuera del borde.
- **Disparo inmediato por cruce + entrada segura (`T-13`):** salir del óvalo en cualquiera de las 4 direcciones dispara al instante (sin exigir velocidad extrema), volver al interior re-arma en silencio (0 disparos contrarios), el eje vertical sigue siendo independiente y entrar con la mano desde fuera del óvalo no genera disparos falsos. Publicado en `main` y Release `v1.0.2-portable`.
