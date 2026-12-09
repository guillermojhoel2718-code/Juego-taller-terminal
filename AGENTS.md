# AGENTS.md — Reglas y mapa de propiedad para agentes de desarrollo

## Estado actual (actualizado 2026-12-09)

- **Qué funciona:**
  - `app/` migrado a Vite + TypeScript 100% offline (`three@0.186.1`, `@mediapipe/tasks-vision@0.10.35`, `howler`, `base: "./"`).
  - `centro_san_luis_complejo_v1.glb` montado a escala monumental (`TRACK_RADIUS = 92 m`, `COMPLEX_TARGET_RADIUS = 81.5 m`, altura visible >`10 m`, `5.30 m` de holgura respecto al murete, cámara de título libre de postes, fallback procedural automático) y densidad de obstáculos reducida en **-62%** (`25.1 → 9.5 / 100 m`).
  - Visión por Computadora MediaPipe Hand Landmarker 100% offline con **Zona Neutra Adaptativa ("Casa") + ejes independientes + escala por palma** (`NUM_HANDS = 6`, `MIN_PALM_SIZE = 0.028` para 0.5–3 m, bloqueo estricto a 1 mano izq/der, regreso al centro 100% silencioso sin falsos disparos, salto/agachado libre en eje vertical, deriva suave ergonómica, re-centrado silencioso `>= 1200 ms`, selector HUD **Normal | Rápido | Ultra**, overlay con elipse de zona casa + línea elástica + insignia `"1P · +N ign."`).
  - Generador portable Windows autónomo (`app/tools/build-portable.mjs`, `npm run build:portable:win`) con `portable/Iniciar_Juego.bat`, `serve.mjs`, `LEEME.txt` y `portable/app/` versionados en `main` (y `portable/node/node.exe` excluido en `.gitignore` por pesar 80 MB, disponible en el Release `v1.0.1-portable`).
  - Pruebas unitarias y de humo: **`23/23`** aprobadas; `npx tsc --noEmit`, `npm run build`, `npm run check:offline`, `npm run build:portable:win` completados.
- **Pendiente:** prueba con webcam física y paquete `portable\` en equipo Windows a cargo del usuario.

---

## Equipo de agentes y cuentas en Deska

| Agente | Motor / Cuenta Deska | Rol | Propiedad exclusiva de archivos |
|---|---|---|---|
| **ORQ-01** | Orquestador (esta sesión) | Orquestación, arquitectura, revisión e integración | `CLAUDE.md`, `AGENTS.md`, `harness.md`, `docs/decisiones.md`, `docs/pruebas.md` |
| **AG-01** | Antigravity (`Antigravity principal` · Hydrogen) | Ingeniero 3D, arquitectura Vite/offline e integración | `.gitignore`, `app/package.json`, `app/tsconfig.json`, `app/vite.config.ts`, `app/tools/*`, `app/public/*`, `app/src/types.ts`, `app/src/platform.ts`, `app/src/audio.ts`, `app/src/modelLoader.ts`, `app/src/plazaWorld.ts`, `app/src/courseManager.ts`, `app/src/main.ts`, `app/index.html`, `app/src/style.css`, `app/tests/smoke-assets.test.mjs` |
| **CX-01** | Codex (`Codex gjhoel`) | Ingeniero de Visión por Computadora (MediaPipe swipe) y pruebas CV | `app/src/swipeGestureState.ts`, `app/src/handOverlay.ts`, `app/src/vision.ts`, `app/tests/swipe-gesture.test.mjs`, `app/tests/hand-overlay.test.mjs` |

> **Nota sobre cuentas Codex:** `Codex principal` tiene el límite mensual agotado (0% restante el 2026-12-09). Todas las tareas de Codex deben lanzarse en la cuenta **`Codex gjhoel`**.
> **Nota sobre ejecución de tareas hijas:** En Deska, todas las delegaciones deben abrirse con `task_start` y sincronizarse con `task_wait`; nunca invocar CLIs externos (`codex`, `claude`, `agy`) desde bash.

---

## Reglas obligatorias para todos los agentes

1. **Leer `CLAUDE.md`, `AGENTS.md` y `harness.md`** antes de editar cualquier archivo.
2. **Respetar la propiedad exclusiva de archivos:** ningún agente edita archivos de otro agente al mismo tiempo. Si necesitas un cambio en un contrato compartido (ej. `app/src/types.ts`), repórtalo al orquestador.
3. **Nunca modificar archivos originales:**
   - `centro_san_luis_complejo_v1.fbx` (108 MB) → solo lectura / excluido en `.gitignore`.
   - `centro_san_luis_complejo_v1.glb` (9.4 MB) → solo copiar hacia `app/public/models/`.
   - `plaza-escapada-virtual-da7518cd-781d-4d6d-8d73-56101f85c794/` → mantener intacto como referencia.
4. **Cero CDN en producción:** `app/index.html` y `app/dist/` no deben cargar Three.js, Rapier, Pillowfort ni MediaPipe desde internet.
5. **Idioma y estilo:**
   - Nombres de archivos, tipos y variables en inglés.
   - Textos de interfaz (HUD, botones, mensajes de estado/gesto) y comentarios relevantes en español.
   - Código modular, limpio y tipado estrictamente en TypeScript (`npx tsc --noEmit` sin errores).
6. **Pruebas obligatorias antes de dar una tarea por terminada:**
   - `CX-01`: ejecutar `node tests/swipe-gesture.test.mjs` y `node tests/hand-overlay.test.mjs` y validar `npx tsc --noEmit`.
   - `AG-01`: ejecutar `npm run build`, `npm run check:offline`, `node tests/smoke-assets.test.mjs` y verificar en navegador real sin errores de consola.

---

## Contratos de módulo detallados

### Contrato CV (`CX-01` → consumido por `AG-01` en `app/src/main.ts`)

1. **`app/src/swipeGestureState.ts`:**
   - Reutiliza las técnicas clave de `VC-para-modelos`:
     - Selección de operador más cercano cuando MediaPipe reporta múltiples manos (`NUM_HANDS = 4`, tamaño mínimo de palma `MIN_PALM_SIZE = 0.055`, gracia de retención de operador ~1.0 s).
     - Filtro One Euro sobre el punto de control (punta de dedo índice o centro de palma ponderado) para eliminar jitter sin añadir lag al swipe.
     - Protección estricta contra `NaN`/`Infinity`.
   - **Detección de swipe libre en 4 direcciones (estilo scroll / Subway Surfers):**
     - Mide velocidad instantánea y desplazamiento acumulado en una ventana corta (~120–220 ms) con espejo horizontal (`xMirrored = 1 - x`) para que mover la mano a la derecha del usuario sea `right`.
     - Selecciona el eje dominante (`|dx|` vs `|dy|`) con margen de separación para evitar diagonales ambiguas.
     - Emite un evento discreto `swipe: 'up' | 'down' | 'left' | 'right'` al superar umbrales de velocidad + distancia.
     - **Bloqueo anti-rebote:** tras disparar un swipe (ej. `'right'`), activa un cooldown breve (~320–380 ms) y además exige que la velocidad baje a reposo o se re-arme antes de aceptar la dirección opuesta (`'left'`), evitando que el movimiento natural de retorno de la mano dispare la acción contraria.
2. **`app/src/handOverlay.ts`:**
   - Renderiza en canvas 2D los 21 landmarks, conexiones óseas (`HAND_CONNECTIONS`), punto activo de tracking, flecha/destello direccional del último swipe y badge del gesto.
   - Soporta vídeo espejado (`scale(-1, 1)`) sin desalinear landmarks.
3. **`app/src/vision.ts`:**
   - Exporta `VisionController` con constructor `(video: HTMLVideoElement, previewCanvas: HTMLCanvasElement, cb: VisionCallbacks)`.
   - Carga `FilesetResolver.forVisionTasks(wasmUrl)` y `HandLandmarker.createFromOptions(...)` usando rutas locales relativas a `import.meta.env.BASE_URL` (`mediapipe/wasm` y `mediapipe/hand_landmarker.task`), con fallback automático de delegado `GPU` → `CPU`.
   - Prioriza cámaras físicas sobre cámaras virtuales (patrón de `VC-para-modelos`).
   - Invoca `cb.onJump()` en swipe `'up'`, `cb.onDuck()` en swipe `'down'`, `cb.onLaneLeft()` en swipe `'left'`, `cb.onLaneRight()` en swipe `'right'`.
   - Ciclo `start()` / `stop()` / `toggle()` / `calibrate()` / `dispose()` completamente resiliente (cancela `requestAnimationFrame`, detiene tracks, limpia recursos).

### Contrato 3D (`AG-01`)

1. **`app/src/modelLoader.ts`:**
   - Registra `MeshoptDecoder` en `GLTFLoader` (`import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'`).
   - Carga `models/centro_san_luis_complejo_v1.glb` sin bloquear con error fatal el arranque del juego (`loadComplexModel(): Promise<THREE.Group | null>`).
   - Aplica acabado de **maqueta arquitectónica cálida integrada al atardecer** (material cálido piedra/hormigón con tonos neutros claros, `roughness` arquitectónico ~0.78–0.85, recepción de sombras y emisión selectiva para mantener >50 FPS).
2. **`app/src/plazaWorld.ts`:**
   - Monta `centro_san_luis_complejo_v1.glb` a escala humana en el mundo híbrido integrado con el circuito de 3 carriles (`TRACK_RADIUS`, `LANE_WIDTH`), asegurando que el corredor tenga visibilidad despejada, sin atravesar muros ni flotar, y manteniendo la plaza procedural como contexto/suelo y fallback seguro si el GLB no está disponible.
3. **`app/src/main.ts`:**
   - Conecta los 4 callbacks de `VisionController` (`onJump`, `onDuck`, `onLaneLeft`, `onLaneRight`) con `triggerJump()`, agachado temporizado (`duckTimer = 0.75` s estilo *Subway Surfers*) y `changeLane(-1)` / `changeLane(1)`.
   - Mantiene teclado (`←/→/A/D`, `Espacio/↑`, `↓/S`, `R`, `P`) funcionando simultáneamente en todo momento.
   - Mantiene `window.game` (`state`, `sim`, `triggerAction`, `startGame`, `resetRun`, `pause`, `resume`) para verificación automatizada.
