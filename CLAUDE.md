# CLAUDE.md — Plaza Escapada Virtual · Centro Comunitario San Luis (Runner 3D + Visión por Computadora)

## Estado actual (actualizado 2026-12-09)

- **Fase actual:** Fases 0 a 6 completadas y verificadas; paquete `portable/` Windows actualizado en `origin/main` y en GitHub Releases (`v1.0.1-portable`).
- **Qué funciona:**
  - Aplicación Vite + TypeScript 100% offline en `app/` (`three@0.186.1`, `@mediapipe/tasks-vision@0.10.35`, `base: "./"`, 0 URLs externas funcionales verificadas con `check:offline`).
  - Escenario híbrido 3D monumental con `centro_san_luis_complejo_v1.glb` decodificado con `MeshoptDecoder` local: `TRACK_RADIUS = 92 m` (plaza central de `173.6 m`), complejo escalado a radio `81.5 m` (~`163 m` de diámetro, altura visible >`10 m` con realce vertical arquitectónico `1.448×` y `5.30 m` de holgura al murete interior), cámara de título limpia frente a la fachada sin postes del arco, y fallback procedural automático si falla el GLB.
  - Recorrido despejado: densidad de obstáculos reducida en **-62%** (`25.1 → 9.5` obstáculos cada 100 m; espaciado `21.0 → 17.5 m` en vuelta 1 y mínimo `14.2 m` en vueltas 2+; sin obstáculos extra intermedios; `81%` de filas con 1–2 carriles abiertos).
  - Visión por Computadora en navegador con MediaPipe Hand Landmarker offline calibrada con **Zona Neutra Adaptativa ("Casa") + Ejes Independientes + Escala por Palma + Bloqueo estricto a 1 sola mano a cualquier distancia (~0.5–3 m)**:
    - 1 mano (derecha o izquierda indistintamente), `NUM_HANDS = 6`, `MIN_PALM_SIZE = 0.028`, captura `480×360` ideal y umbrales MediaPipe `0.45`, anclaje espacial por palma (`OPERATOR_MATCH_MAX_DIST = 0.28`, `OPERATOR_SWITCH_SIZE_RATIO = 1.40`, `OPERATOR_SWITCH_CONFIRM_FRAMES = 6`, deduplicación `< 0.08`, `MAX_PALM_JUMP = 0.18`, `REENTRY_SKIP_FRAMES = 2`).
    - Escala proporcional a la palma (`REF_PALM_SIZE = 0.11`, clamp `0.42–1.45`) para que la zona casa responda igual de rápido cerca o a 2.5–3 m.
    - Regreso silencioso garantizado: volver al centro tras moverse a izquierda/derecha o tras saltar/agacharse **nunca dispara la dirección contraria**, solo re-arma al entrar en `rearmRadius`; el eje vertical (saltar/agacharse) queda libre aunque el eje horizontal esté desplazado; deriva suave ergonómica en reposo y re-centrado silencioso anti-fatiga tras `>= 1200 ms` desplazado quieto.
    - Selector de rapidez **Normal | Rápido | Ultra** en el HUD (`Rápido` por defecto, `localStorage` bajo `sanluis.cvSpeedPreset`) y overlay 2D con elipse punteada de "zona casa" + línea elástica al desplazarse + insignia `"1P · +N ign."`.
  - Paquete portable Windows 100% autónomo generable con `npm run build:portable` / `npm run build:portable:win` (`app/tools/build-portable.mjs`): `portable/Iniciar_Juego.bat`, `serve.mjs`, `LEEME.txt`, `portable/app/` versionados en `main` y `portable/node/node.exe` incluido en el ZIP del Release `v1.0.1-portable`.
  - Teclado (`← / → / A / D`, `Espacio / ↑`, `↓ / S`, `R`, `P`) siempre operativo en paralelo.
  - Verificación completa: `npx tsc --noEmit`, `npm test` (`23/23`), `npm run build`, `npm run check:offline`, `npm run build:portable:win`.
- **Pendiente a cargo del usuario:** prueba interactiva en Windows con el Release `v1.0.1-portable`.
- **Origen del proyecto:**
  - Juego runner 3D tipo *Subway Surfers* en circuito circular de 3 carriles: `plaza-escapada-virtual-da7518cd-781d-4d6d-8d73-56101f85c794/` (respaldo original intacto).
  - Modelo arquitectónico del complejo: `centro_san_luis_complejo_v1.glb` (9.4 MB, Meshopt + `EXT_mesh_gpu_instancing` + `KHR_mesh_quantization`) y respaldo `centro_san_luis_complejo_v1.fbx` (108 MB, intacto en raíz y excluido de Git).
  - Lógica de visión por computadora y buenas prácticas offline reutilizadas del proyecto hermano `VC-para-modelos` (`https://github.com/guillermojhoel2718-code/VC-para-modelos`).

---

## Objetivo del proyecto

Convertir **Plaza Escapada Virtual** en una aplicación web 3D 100% offline que:

1. **Integra el modelo real del Centro Comunitario San Luis (`centro_san_luis_complejo_v1.glb`)** en un **escenario híbrido único**:
   - El complejo arquitectónico se monta a escala humana real como protagonista del mundo, usando `GLTFLoader` + `MeshoptDecoder` local.
   - Estética visual de **maqueta arquitectónica cálida integrada al atardecer** (material piedra/hormigón cálido con buena lectura bajo la luz dorada del atardecer, sombras suaves, alto contraste frente a la pista, obstáculos y fichas, y buen rendimiento en FPS).
   - El circuito de 3 carriles recorre/rodea las explanadas del complejo, manteniendo la plaza procedural como base/entorno y **fallback seguro** en caso de que el `.glb` falle al cargar.
2. **Conecta Visión por Computadora en el navegador (MediaPipe Hand Landmarker offline)** replicando la arquitectura de `VC-para-modelos`:
   - Reemplaza el detector de color de piel original por `@mediapipe/tasks-vision` (`FilesetResolver` + `HandLandmarker`) con WASM y `hand_landmarker.task` locales en `app/public/mediapipe/`.
   - **Control completo con 1 mano tipo swipe/scroll en el aire en las 4 direcciones:**
     - Swipe rápido **arriba** → **Saltar**
     - Swipe rápido **abajo** → **Agacharse / rodar** (duración temporizada ~0.75 s estilo *Subway Surfers*)
     - Swipe rápido **izquierda** → **Cambiar al carril izquierdo (←)**
     - Swipe rápido **derecha** → **Cambiar al carril derecho (→)**
   - **Mecánica anti-rebote:** swipe libre por impulso rápido, selección de eje dominante (horizontal vs vertical), filtro One Euro, bloqueo al operador más cercano (`NUM_HANDS = 4`, `MIN_PALM_SIZE`), cooldown breve (~350 ms) y supresión del movimiento de retorno al centro para no disparar la acción contraria.
   - **Overlay 2D de landmarks** (21 puntos + conexiones + feedback direccional del swipe) y prioridad automática de cámara física sobre cámaras virtuales.
   - **Teclado siempre activo como respaldo inmediato** (`← / → / A / D`, `Espacio / ↑`, `↓ / S`, `R`, `P`).
3. **Arquitectura `app/` con Vite + TypeScript 100% offline:**
   - Sin CDN ni scripts externos en producción (se eliminan `cdn.jsdelivr.net` y `gstatic.com/pillowfort`; el almacenamiento de récords usa `localStorage` local).
   - `base: "./"` en Vite para portabilidad.
   - Script `tools/setup-assets.mjs` para preparar MediaPipe WASM + `hand_landmarker.task` + copia de assets/GLB, y `tools/check-offline.mjs` para certificar 0 URLs externas en `app/dist/`.

---

## Arquitectura objetivo (`app/`)

```text
Juego-taller-terminal/
├── CLAUDE.md
├── AGENTS.md
├── harness.md
├── .gitignore
├── centro_san_luis_complejo_v1.glb          # Original intacto (copiado a app/public/models/)
├── centro_san_luis_complejo_v1.fbx          # Original intacto (EXCLUIDO de Git, >100 MB)
├── plaza-escapada-virtual-da7518cd-.../     # Juego fuente original intacto como respaldo
├── docs/
│   ├── decisiones.md
│   └── pruebas.md
└── app/
    ├── index.html
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── public/
    │   ├── assets/                          # audio/, fonts/, models/ (props+avatar), textures/
    │   ├── mediapipe/
    │   │   ├── wasm/                        # Copiado desde @mediapipe/tasks-vision/wasm
    │   │   └── hand_landmarker.task         # Descargado por tools/setup-assets.mjs
    │   └── models/
    │       └── centro_san_luis_complejo_v1.glb
    ├── src/
    │   ├── main.ts                          # Loop de juego, física del corredor, cámara, UI/HUD e integración
    │   ├── types.ts                         # Tipos compartidos (GameScreen, GestureName, SwipeDirection, etc.)
    │   ├── platform.ts                      # Persistencia localStorage (sin dependencia externa Pillowfort)
    │   ├── audio.ts                         # Audio sintetizado + SFX
    │   ├── modelLoader.ts                   # GLTFLoader + MeshoptDecoder + carga del complejo GLB y props
    │   ├── plazaWorld.ts                    # Escenario híbrido: complejo GLB a escala + pista 3 carriles + fallback
    │   ├── courseManager.ts                 # Obstáculos, tokens y fases de circuito
    │   ├── swipeGestureState.ts             # Máquina de estados pura de swipe 4 direcciones + One Euro + anti-rebote
    │   ├── handOverlay.ts                   # Overlay 2D de 21 landmarks, esqueleto y feedback de swipe
    │   ├── vision.ts                        # Controlador MediaPipe Hand Landmarker offline (cámara física/virtual)
    │   └── style.css                        # Estilos de HUD, pantallas y widget CV
    ├── tools/
    │   ├── setup-assets.mjs                 # Prepara WASM/modelo MediaPipe y copia assets locales
    │   └── check-offline.mjs                # Verifica 0 dependencias CDN en app/dist/
    └── tests/
        ├── swipe-gesture.test.mjs           # Pruebas unitarias de swipe 4 direcciones, anti-rebote y NaN
        ├── hand-overlay.test.mjs            # Pruebas unitarias de utilidades de overlay
        └── smoke-assets.test.mjs            # Verifica existencia de GLB, props y activos locales de MediaPipe
```

---

## Contratos de API entre módulos

### 1. `app/src/types.ts`
- `GestureName`: `'ninguno' | 'saltar' | 'agacharse' | 'izquierda' | 'derecha'`
- `SwipeDirection`: `'up' | 'down' | 'left' | 'right'`
- `VisionStatus`: `'off' | 'loading' | 'active' | 'error'`

### 2. `app/src/swipeGestureState.ts`
- `createSwipeGestureState(config?)`:
  - Retorna `{ update(landmarksList, handednessList, timestampMs), reset(), getSnapshot() }`.
  - Entrada: listas de landmarks (21 puntos normalizados `[0..1]`) y handedness tal como entrega `HandLandmarker.detectForVideo`.
  - Salida de `update(...)`:
    ```ts
    {
      handDetected: boolean;
      operatorHandIndex: number; // -1 si no hay mano válida
      swipe: SwipeDirection | null; // evento discreto de un solo disparo
      activeGesture: GestureName;
      cursor: { x: number; y: number } | null; // posición filtrada (espejada en X)
      velocity: { vx: number; vy: number };
      inCooldown: boolean;
    }
    ```
  - Debe operar en Node.js puro (sin `window`/`document`) para permitir pruebas unitarias deterministas.

### 3. `app/src/vision.ts`
- `VisionCallbacks`:
  ```ts
  export interface VisionCallbacks {
    onJump: () => void;
    onDuck: () => void;
    onLaneLeft: () => void;
    onLaneRight: () => void;
    onStatusChange: (status: VisionStatus, label: string) => void;
    onGestureChange: (gesture: GestureName) => void;
  }
  ```
- `VisionController`:
  - Métodos públicos: `start()`, `stop()`, `toggle()`, `calibrate()`, `isActive()`, `getGesture()`, `dispose()`.
  - Resuelve activos de MediaPipe relativos a `import.meta.env.BASE_URL` (`mediapipe/wasm` y `mediapipe/hand_landmarker.task`).
  - Prioriza cámaras físicas sobre cámaras virtuales (lógica importada de `VC-para-modelos`).

### 4. `app/src/modelLoader.ts`
- `loadAllModels()`: carga los 7 props/avatar (`assets/models/*.glb`) y además intenta cargar el complejo arquitectónico (`models/centro_san_luis_complejo_v1.glb`) mediante `loadComplexModel()` usando `MeshoptDecoder`.
- `loadComplexModel()`: retorna `Promise<THREE.Group | null>` (si falla, registra advertencia y devuelve `null` para activar el fallback procedural sin romper el juego).
- Aplica el tratamiento visual de **maqueta arquitectónica cálida integrada al atardecer** (material cálido piedra/hormigón `MeshStandardMaterial` o `MeshLambertMaterial` bien optimizado para FPS, conservando instancing GPU si existe y habilitando recepción/emisión controlada de sombras).

### 5. `app/src/plazaWorld.ts`
- `new PlazaWorld(scene, models, complexModel)`:
  - Si `complexModel` está presente, calcula su `Box3`, lo escala/centra a escala humana coherente con el circuito (`TRACK_RADIUS` y explanada central), lo apoya en `y = 0` y configura la pista de 3 carriles integrada alrededor/sobre sus explanadas despejando cualquier obstáculo estructural del corredor.
  - Si `complexModel` es `null`, conserva el monumento central procedural como fallback seguro.

---

## Comandos de trabajo (desde `app/`)

```bash
cd app
npm install                     # Instala dependencias (three, meshoptimizer, @mediapipe/tasks-vision, vite, typescript)
npm run setup                   # Copia WASM de MediaPipe, descarga hand_landmarker.task y sincroniza assets/GLB
npm run dev                     # Servidor Vite de desarrollo en http://localhost:5173/
npm run build                   # Compila producción en app/dist/
npm run check:offline           # Verifica 0 CDNs o dominios externos funcionales en app/dist/
npm test                        # Ejecuta todas las pruebas unitarias (swipe-gesture, hand-overlay, smoke-assets)
```

---

## Reglas operativas obligatorias

1. **Orquestación estricta:** El orquestador planifica, redacta/actualiza documentación de control (`CLAUDE.md`, `AGENTS.md`, `harness.md`, `docs/`), revisa entregas e integra; los agentes de implementación ejecutan código respetando su propiedad exclusiva de archivos.
2. **Originales protegidos:** Nunca modificar ni mover `centro_san_luis_complejo_v1.fbx`, `centro_san_luis_complejo_v1.glb` ni `plaza-escapada-virtual-da7518cd-781d-4d6d-8d73-56101f85c794/` (solo leer o copiar hacia `app/public/`).
3. **Límites de Git:** Excluir en `.gitignore` todo archivo `*.fbx`, `node_modules/`, `app/dist/` y cualquier archivo >50 MB.
4. **100% offline en producción:** Cero CDNs en `app/index.html` y `app/dist/` (`odml.pa.googleapis.com/v1/log` solo puede aparecer como cadena interna de telemetría pasiva de MediaPipe, igual que en `VC-para-modelos`).
5. **Pruebas en navegador:** Cualquier evaluación en `preview_evaluate` debe envolverse en `Promise.race` con timeout máximo de 5 s.
6. **Documentación viva:** Registrar decisiones clave en `docs/decisiones.md` y pruebas/verificaciones en `docs/pruebas.md`.
