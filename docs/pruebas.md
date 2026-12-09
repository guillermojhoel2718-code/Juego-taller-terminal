# Registro de pruebas y verificaciones (`docs/pruebas.md`)

## Matriz de verificación

| ID | Prueba | Responsable | Estado | Notas |
|---|---|---|---|---|
| P1 | `npm run setup` (WASM MediaPipe + `hand_landmarker.task` + copia assets/GLB) | `AG-01` (`T-3`) | ✅ Aprobada | `centro_san_luis_complejo_v1.glb` (8.99 MB), `hand_landmarker.task` (7.46 MB), 6 archivos WASM/JS en `public/mediapipe/wasm/` |
| P2 | `npm run build` + `npx tsc --noEmit` | `AG-01` (`T-3`, `T-4`, `T-6`) / `ORQ-01` | ✅ Aprobada | 0 errores TypeScript; bundle Vite limpio en `app/dist/` |
| P3 | `npm run check:offline` (0 CDN en `app/dist/`) | `AG-01` (`T-3`, `T-6`) / `ORQ-01` | ✅ Aprobada | `6 archivos revisados en dist/, 0 URLs externas funcionales` |
| P4 | `node tests/smoke-assets.test.mjs` | `AG-01` (`T-3`, `T-6`) / `ORQ-01` | ✅ Aprobada | `4/4` pruebas aprobadas |
| P5 | `node tests/swipe-gesture.test.mjs` | `CX-01` (`T-5`) / `AG-01` (`T-8`, `T-10`) | ✅ Aprobada | `16/16` pruebas aprobadas (4 direcciones izq/der, anti-rebote, fin de trazo al frenar sin residuos, encadenamiento entre ejes, mano quieta >1 s, presets Normal/Rápido/Ultra y suite anti-multitud) |
| P6 | `node tests/hand-overlay.test.mjs` | `CX-01` (`T-5`) / `AG-01` (`T-8`, `T-10`) | ✅ Aprobada | `7/7` pruebas aprobadas (proyección espejada, 21 conexiones, etiquetas/vectores, insignia `"1P · +N ign."`, render diferenciado y anillo `armed`/cooldown) |
| P7 | `node tests/portable-builder.test.mjs` + `npm run build:portable:win` | `CX-01` (`T-11`) / `ORQ-01` | ✅ Aprobada | `1/1` prueba aprobada (generación portable, BAT CRLF, HTTP 200 + MIME `.glb`/`.task`) + `portable/node/node.exe` (80 MB) generado |
| P8 | Verificación en navegador Chromium (`vite preview` local) | `AG-01` (`T-6`, `T-9`) | ✅ Aprobada | `complexLoaded === true`, 27/27 recursos locales HTTP 200, 0 errores consola, edificio GLB monumental y pista despejada confirmados visualmente en título y carrera |
| P9 | Prueba con webcam física y `portable\Iniciar_Juego.bat` en Windows | Usuario | ⏳ Pendiente | Probar presets Normal/Rápido/Ultra y ejecución en otro equipo |

## Historial de ejecuciones

### 2026-12-09 — Verificación Fase 5 consolidada (`T-10`, `T-11`, `ORQ-01`)
- `cd app && npx tsc --noEmit` → **OK (código 0)**.
- `cd app && npm test` → **28/28 aprobadas** (`hand-overlay` 7/7, `portable-builder` 1/1, `smoke-assets` 4/4, `swipe-gesture` 16/16).
- `cd app && npm run build:portable:win` → **OK** (`vite build` + `check:offline` 0 URLs externas funcionales + `portable/node/node.exe` Node.js v22.14.0 win-x64 `80 MB` + `Iniciar_Juego.bat` + `serve.mjs` + `LEEME.txt`).

### 2026-12-09 — Verificación Fase 4 consolidada (`T-7`, `T-8`, `T-9`)
- `cd app && npx tsc --noEmit` → **OK (código 0)**.
- `cd app && npm test` → **21/21 aprobadas en 104.5 ms** (`smoke-assets` 4/4, `swipe-gesture` 11/11, `hand-overlay` 6/6).
- `cd app && npm run build` → **OK** (`dist/index.html` 9.41 kB, `dist/assets/*.css` 13.30 kB, `dist/assets/*.js` 897.27 kB).
- `cd app && npm run check:offline` → **OK (0 URLs externas funcionales)**.
- Navegador Chromium (`http://127.0.0.1:4174/`, `preview_evaluate` + `preview_snapshot` en título y carrera):
  - `window.game.state.complexLoaded === true`, `player.x === 92`, 27/27 recursos locales HTTP 200, 0 peticiones externas, 0 errores ni advertencias en consola.
  - Capturas visuales confirmadas: edificio Centro San Luis GLB claramente monumental y sin poste del arco bloqueando la vista en título; pista mucho más despejada en carrera con acciones `left`, `right`, `jump` y `duck` verificadas.

### 2026-12-09 — Verificación final consolidada (`ORQ-01` + `T-3`..`T-6`)
- `cd app && npx tsc --noEmit` → **OK (código 0)**.
- `cd app && npm test` → **11/11 aprobadas en 80 ms** (`smoke-assets` 4/4, `swipe-gesture` 4/4, `hand-overlay` 3/3).
- `cd app && npm run build` → **OK** (`dist/index.html`, `dist/assets/*.css`, `dist/assets/*.js`).
- `cd app && npm run check:offline` → **OK (0 URLs externas funcionales)**.
- Navegador Chromium (`http://127.0.0.1:4173/`, `preview_evaluate` con `Promise.race` 5 s + `preview_snapshot`):
  - `window.game.state.complexLoaded === true` (`centro_san_luis_complejo_v1.glb`, 9203 KB, HTTP 200, `MeshoptDecoder` OK).
  - 27/27 recursos locales HTTP 200, 0 peticiones externas, 0 errores ni advertencias en consola.
  - Acciones verificadas: `left` (`lane: -1`), `right` (`lane: 1`), `jump` (`isJumping: true`, `y: 1.56` y aterrizaje a `0`), `duck` (`isDucking: true`, expiración automática tras `0.75 s`), y controles de teclado en paralelo (`ArrowLeft`, `ArrowRight`, `ArrowDown`, `Space`, `KeyP`).
