# harness.md — Orquestación por fases de Plaza Escapada Virtual (San Luis 3D + MediaPipe Swipe)

## Equipo de agentes

| Agente | Motor / Cuenta Deska | Rol | Alcance principal |
|---|---|---|---|
| `ORQ-01` | Orquestador (sesión actual) | Orquestación y control de calidad | `CLAUDE.md`, `AGENTS.md`, `harness.md`, `docs/*`, revisión e integración |
| `AG-01` | Antigravity (`Antigravity principal` · Hydrogen) | Ingeniero 3D, build offline e integración | Scaffolding `app/` Vite+TS, `tools/*`, `modelLoader.ts` (Meshopt+GLB), `plazaWorld.ts`, `courseManager.ts`, `main.ts`, UI y verificación en navegador |
| `CX-01` | Codex (`Codex gjhoel`) | Ingeniero de Visión por Computadora | `swipeGestureState.ts`, `handOverlay.ts`, `vision.ts` (MediaPipe Hand Landmarker offline), pruebas unitarias CV |

## Regla general

- Cada agente edita únicamente sus archivos asignados en `AGENTS.md`.
- Ningún agente modifica archivos originales (`*.fbx`, `centro_san_luis_complejo_v1.glb` en raíz, ni la carpeta fuente `plaza-escapada-virtual-da7518cd-...`).
- `ORQ-01` valida criterios de aceptación de cada fase antes de iniciar la siguiente.

---

## Fase 0 — Especificación y documentos de orquestación (`ORQ-01`) ✅

- [x] Entrevista `/grill-me` completada con el usuario.
- [x] Redactar `CLAUDE.md`, `AGENTS.md`, `harness.md`, `docs/decisiones.md` y `docs/pruebas.md`.

---

## Fase 1 — Base `app/` Vite + TypeScript 100% offline (`AG-01`) ✅ (T-3)

### Tarea H1.1 — Scaffolding `app/`, `.gitignore`, migración de assets y scripts offline
**Responsable:** `AG-01` (`Antigravity principal`)

**Entregables:**
1. `.gitignore` en la raíz excluyendo `*.fbx`, `node_modules/`, `app/dist/`, archivos temporales y binarios pesados no versionables.
2. `app/package.json`, `app/tsconfig.json`, `app/vite.config.ts` (`base: "./"`).
3. Migrar archivos base desde `plaza-escapada-virtual-da7518cd-781d-4d6d-8d73-56101f85c794/` hacia `app/`:
   - `app/index.html` (sin CDN `jsdelivr` ni `gstatic.com/pillowfort`, cargando `/src/main.ts`).
   - `app/src/style.css`, `app/src/audio.ts`, `app/src/platform.ts` (solo `localStorage`), `app/src/types.ts` (actualizado con `GestureName`, `SwipeDirection`, `VisionStatus`).
   - `app/src/modelLoader.ts`, `app/src/plazaWorld.ts`, `app/src/courseManager.ts`, `app/src/main.ts`, `app/src/vision.ts` (base compilable antes de Fase 2).
4. `app/tools/setup-assets.mjs`:
   - Copia `plaza-escapada-virtual-.../assets/**` → `app/public/assets/`.
   - Copia `centro_san_luis_complejo_v1.glb` → `app/public/models/centro_san_luis_complejo_v1.glb`.
   - Copia `app/node_modules/@mediapipe/tasks-vision/wasm/*` → `app/public/mediapipe/wasm/`.
   - Descarga `hand_landmarker.task` → `app/public/mediapipe/hand_landmarker.task` si falta.
5. `app/tools/check-offline.mjs` y `app/tests/smoke-assets.test.mjs`.
6. Ejecutar `npm install`, `npm run setup`, `npx tsc --noEmit` y `npm run build`.

**Criterio de aceptación:**
- `app/public/models/centro_san_luis_complejo_v1.glb` y `app/public/mediapipe/hand_landmarker.task` existen y no están vacíos.
- `app/public/mediapipe/wasm/` contiene los binarios WASM de MediaPipe.
- `npm run build` y `npm run check:offline` pasan con código 0.

---

## Fase 2 — Implementación en paralelo: 3D GLB híbrido (`AG-01`) + MediaPipe Swipe (`CX-01`) ✅ (T-4, T-5)

### Tarea H2.1 — Escenario híbrido `centro_san_luis_complejo_v1.glb` con MeshoptDecoder (`AG-01`)
**Responsable:** `AG-01` (`Antigravity principal`)
**Archivos exclusivos:** `app/src/modelLoader.ts`, `app/src/plazaWorld.ts`, `app/src/courseManager.ts`

**Requisitos:**
- Configurar `MeshoptDecoder` en `GLTFLoader` para decodificar `models/centro_san_luis_complejo_v1.glb` (`EXT_meshopt_compression` + `EXT_mesh_gpu_instancing` + `KHR_mesh_quantization`).
- Aplicar tratamiento visual de **maqueta arquitectónica cálida integrada al atardecer** (material cálido piedra/hormigón, sombras limpias, buena legibilidad de la pista y obstáculos, rendimiento fluido).
- Escenario híbrido único integrado: montar el complejo a escala humana real como núcleo/entorno protagonista con el circuito de 3 carriles recorriendo/rodeando sus explanadas sin colisiones con muros del complejo, y conservar el patio/monumento procedural como fallback seguro cuando `complexModel === null`.
- Exponer estado de carga del complejo (`complexLoaded: boolean`) para el HUD/diagnóstico.

### Tarea H2.2 — Visión por Computadora MediaPipe Swipe 4 direcciones (`CX-01`)
**Responsable:** `CX-01` (`Codex gjhoel`)
**Archivos exclusivos:** `app/src/swipeGestureState.ts`, `app/src/handOverlay.ts`, `app/src/vision.ts`, `app/tests/swipe-gesture.test.mjs`, `app/tests/hand-overlay.test.mjs`

**Requisitos:**
- Reutilizar la lógica probada de `VC-para-modelos`:
  - `FilesetResolver` + `HandLandmarker` 100% offline desde `public/mediapipe/wasm` y `public/mediapipe/hand_landmarker.task` (fallback `GPU` → `CPU`).
  - Bloqueo al operador más cercano (`NUM_HANDS = 4`, `MIN_PALM_SIZE = 0.055`, gracia ~1.0 s).
  - Filtro One Euro + protección contra `NaN`/`Infinity`.
  - Priorización de cámara física frente a cámaras virtuales (`isLikelyVirtualCamera`, `sortVideoDevicesForAuto`).
- Implementar **swipe libre en 4 direcciones tipo scroll**:
  - Impulso rápido arriba → `onJump` (`'saltar'`), abajo → `onDuck` (`'agacharse'`), izquierda → `onLaneLeft` (`'izquierda'`), derecha → `onLaneRight` (`'derecha'`).
  - Bloqueo de eje dominante + cooldown breve (~350 ms) + supresión anti-rebote para que regresar la mano al centro no dispare el gesto opuesto.
- Implementar `handOverlay.ts` (21 landmarks + conexiones + indicador direccional del swipe sobre el video espejado).
- Crear y ejecutar `app/tests/swipe-gesture.test.mjs` y `app/tests/hand-overlay.test.mjs` cubriendo: 4 direcciones, anti-rebote al regresar la mano, eje dominante, multi-mano (operador más cercano) y entradas NaN/vacías.

---

## Fase 3 — Integración final, UI/HUD y verificación en navegador (`AG-01` + `ORQ-01`) ✅ (T-6)

### Tarea H3.1 — Integración en `main.ts`, `index.html`, `style.css` y pruebas E2E (`AG-01`)
**Responsable:** `AG-01` (`Antigravity principal`)
**Archivos:** `app/src/main.ts`, `app/index.html`, `app/src/style.css`

**Requisitos:**
- Conectar `VisionController` (`onJump`, `onDuck`, `onLaneLeft`, `onLaneRight`) en `main.ts`:
  - `onDuck` dispara un agachado/rodado temporizado (~0.75 s estilo *Subway Surfers*, extensible si se repite o mantiene tecla `↓/S`).
  - Teclado (`←/→/A/D`, `Espacio/↑`, `↓/S`, `R`, `P`) siempre operativo en paralelo.
- Conectar `loadComplexModel()` con `PlazaWorld` y mostrar indicador discreto del modelo cargado en el menú/HUD.
- Actualizar textos del menú y HUD para explicar claramente el control por swipe en 4 direcciones (arriba/abajo/izq/der) + teclado.
- Ejecutar:
  - `npx tsc --noEmit`
  - `npm test` (todas las pruebas unitarias + humo)
  - `npm run build`
  - `npm run check:offline`
  - Verificación real en navegador headless/preview confirmando: 0 errores en consola, `centro_san_luis_complejo_v1.glb` cargado en escena, avatar corriendo, respondiendo a `jump`/`duck`/`left`/`right` y captura de estado.

### Tarea H3.2 — Revisión final y cierre (`ORQ-01`)
**Responsable:** `ORQ-01`
- Revisar entregables, actualizar `CLAUDE.md`, `AGENTS.md`, `harness.md`, `docs/decisiones.md` y `docs/pruebas.md`, y presentar resumen final al usuario.

---

## Fase 4 — Calibración anti-multitud CV, escala monumental del GLB y reducción de obstáculos ✅ (`T-7`, `T-8`, `T-9`)

- [x] **H4.1 (`T-7`, Antigravity Hydrogen):** `TRACK_RADIUS` ampliado `56 → 92 m`, complejo GLB ampliado a radio `81.5 m` (altura visible >`10 m` con realce Y `1.448×`), cámara de título frente a la fachada sin postes del arco, y densidad de obstáculos reducida en **-62%** (`25.1 → 9.5` por cada 100 m).
- [x] **H4.2 (`T-8`, Antigravity Hydrogen):** Seguimiento espacial multi-persona (`NUM_HANDS = 6`, anclaje por palma en lugar de índice crudo, `MIN_PALM_SIZE = 0.068`, deduplicación `< 0.08`, histéresis de relevo `5` frames, `MAX_PALM_JUMP = 0.18`, `REENTRY_SKIP_FRAMES = 2`), overlay con insignia `"1P · +N ign."` y `17/17` pruebas CV.
- [x] **H4.3 (`T-9`, Antigravity Hydrogen):** Verificación integrada completa (`21/21` tests, `build`, `check:offline` y capturas visuales en Chromium en título y carrera).

---

## Fase 5 — Motor CV rápido sin residuos (1 mano izq/der), paquete portable Windows `.bat` y publicación Git ✅ (`T-10`, `T-11`)

- [x] **H5.1 (`T-10`, Antigravity Hydrogen):** Máquina de estados ágil con fin de trazo al frenar (`~55–75 ms`), One Euro de baja latencia (`beta = 24`), encadenamiento rápido entre ejes distintos (`carril → saltar`), soporte idéntico mano izquierda/derecha, selector **Normal | Rápido | Ultra** en el HUD (`localStorage`), anillo visual `armed` y `23/23` pruebas CV.
- [x] **H5.2 (`T-11`, Codex gjhoel):** `app/tools/build-portable.mjs` (`--with-node`, `--skip-build`, `--out`), `Iniciar_Juego.bat` (CRLF con prioridad `portable\node\node.exe` → `node` → `python`), `serve.mjs`, `LEEME.txt`, `app/tests/portable-builder.test.mjs`, scripts `build:portable` / `build:portable:win` y `.gitignore` limpio.
- [x] **H5.3 (`ORQ-01`):** Suite completa (`28/28`), generación de `portable/` con Node.js v22.14.0 win-x64 (`node.exe`, `80 MB`), actualización de docs y push a `origin/main`.

---

## Fase 6 — Zona Neutra Adaptativa ("Casa") sin falsos disparos al regresar y detección a distancia (1 mano) ✅ (`T-12`)

- [x] **H6.1 (`T-12`, Antigravity Hydrogen):** Zona casa adaptativa con máquinas de estado independientes por eje (`horizontalState`, `verticalState`), regreso al centro 100% silencioso en los 4 sentidos, salto/agachado libre en eje vertical, escala proporcional a la palma (`REF_PALM_SIZE = 0.11`, clamp `0.42–1.45`), `MIN_PALM_SIZE = 0.028` + captura `480×360` + umbrales MediaPipe `0.45` para jugadores hasta ~2.5–3 m manteniendo bloqueo estricto a 1 sola mano (`OPERATOR_SWITCH_CONFIRM_FRAMES = 6`, `1.40×`), deriva suave ergonómica, re-centrado silencioso `>= 1200 ms` y elipse visual de zona casa en el overlay 2D.
- [x] **H6.2 (`ORQ-01`):** Recompilación `npm run build:portable:win`, verificación `23/23` pruebas + `check:offline`, commit + push a `origin/main` y publicación de GitHub Release `v1.0.1-portable`.

---

## Fase 7 — Óvalo fijo central en cámara (`(0.5, 0.5)`) con guías `↑ ↓ ← →` y disparo limpio al cruzar el borde ✅ (`T-13`)

- [x] **H7.1 (`T-13`, Antigravity Hydrogen):** `FIXED_HOME_CENTER = { x: 0.5, y: 0.5 }` siempre centrado y visible (incluso sin mano detectada), radios claros por preset (`normal: 0.19×0.22`, `rapido: 0.155×0.185`, `ultra: 0.12×0.145`), disparo inmediato al cruzar el borde, regreso 100% silencioso, entrada segura sin falsos, guías `↑ ↓ ← →` en `handOverlay.ts` y `25/25` pruebas aprobadas.
- [x] **H7.2 (`ORQ-01`):** Recompilación `npm run build:portable:win`, verificación `25/25` pruebas + `check:offline`, commit + push a `origin/main` y publicación de GitHub Release `v1.0.2-portable`.
