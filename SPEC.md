# SPEC.md — Pixel Corp

## Contexto
Pixel Corp es una oficina virtual en pixel art que muestra en tiempo real la actividad de los subagentes de Claude Code, agrupados por departamento. El sistema se compone de seis hitos entregados. El acoplamiento principal entre ellos es el **contrato de eventos** de `CLAUDE.md`:

```json
{ "agentId": "string", "department": "pm|engineering|qa|docs",
  "status": "idle|working|reviewing|done|error", "task": "string", "timestamp": 1733000000000 }
```

Dos canales adicionales no cambian ese contrato: el uso de tokens (`POST /usage`) y la consola de prompts (WS `/console`, opt-in).

El repo incluye además `sandbox/task-cli/`, una app de tareas independiente (ver el anexo). Este documento describe el estado actual del código y es la referencia viva del proyecto.

---

## Hito 1 — Servidor puente (`server/`)

**Dependencias:** `express` ^5.3.0, `ws` ^8.23.1 y `@anthropic-ai/claude-agent-sdk` ^0.3.334 (este último solo se carga si la consola está activa). Tests con `node:test` + `fetch` nativo (Node ≥ 18), sin Jest ni supertest.

**Archivos**
- `server/package.json`: `"type": "module"`, scripts `start` (`node src/index.js`), `start:console` (`node src/console-entry.js`) y `test` (`node --test test/`).
- `server/src/contract.js`: `validateEvent(obj)` → `{ ok: false, errors[] }` o `{ ok: true, event }`. Comprueba `agentId` (string no vacío), los enums `DEPARTMENTS` y `STATUSES`, `task` (string) y que `timestamp` sea finito. Si falta, usa `Date.now()`.
- `server/src/usageContract.js`: `validateUsage(obj)` → `{ ok: false, errors[] }` o `{ ok: true, record }`. Comprueba `agentId`, `sessionId` y `model` (strings no vacíos), `department`, los enteros >= 0 de `input`, `output`, `cacheRead` y `cacheWrite`, y `timestamp` (si falta, usa `Date.now()`).
- `server/src/app.js`: `createServer({ port = 3001, host, agentTtlMs, agentStaleMs, maxUsageRecords = 1000, consoleEnabled = false, consoleOrigins, consoleFactory })` → `Promise<{ app, httpServer, wss, consoleWss, port, close() }>`. Con `port: 0` obtiene un puerto libre (tests). `host` lo pasa `index.js` solo con la consola activa. Si `consoleEnabled` es true sin `consoleFactory`, lanza `TypeError`. Exporta `DEFAULT_AGENT_TTL_MS` (10 min), `DEFAULT_AGENT_STALE_MS` (30 min) y `DEFAULT_CONSOLE_ORIGINS` (`http://localhost:5173`, `http://127.0.0.1:5173`).
  - `POST /event` (JSON, límite 16 kb): valida; responde `202 { ok: true }` y hace broadcast del evento a los clientes WS abiertos. Si no es válido, `400 { ok: false, errors }`. JSON malformado o cuerpo demasiado grande devuelven error en JSON con su código (400/413).
  - `POST /usage` (mismo límite de cuerpo): valida con `validateUsage`; responde `202` y hace broadcast de `{ type: "usage", record }`, o `400` si no es válido. Idempotente: el acumulado se guarda por `sessionId|agentId|model` y sustituye al anterior. Se mantienen como máximo `maxUsageRecords` (1000) y se expulsa el menos reciente.
  - `GET /health` → `{ ok: true, clients: n }`.
  - WS en la ruta `/ws`. Al conectar envía `{ type: "snapshot", agents: [...], usage: [...], plan }` con el último evento de cada `agentId`, el uso acumulado (Maps en memoria) y el último plan (o `null`). Después, los eventos se envían en crudo, el uso como `{ type: "usage", record }` y el plan como `{ type: "plan", plan }`.
  - `POST /plan` (JSON, límite 16 kb): valida con `validatePlan` (`server/src/planContract.js`) y responde `202 { ok: true }` o `400 { ok: false, errors }`. Guarda solo el último estado del plan (en memoria): un estado con `timestamp` anterior se ignora (202 igualmente) y los aceptados se difunden como `{ type: "plan", plan }`.
  - WS en la ruta `/console`: ver Hito 6.
  - Enrutado de upgrade manual por pathname. Cualquier otra ruta se cierra.
  - CORS a mano (`Access-Control-Allow-Origin: *`, métodos `GET, POST, OPTIONS`), sin dependencia `cors`.
- `server/src/index.js`: escucha en `PORT` (por defecto 3001). `AGENT_TTL_MS` y `AGENT_STALE_MS` sustituyen los valores por defecto de la poda. `CONSOLE_ENABLED=1` activa la consola (ver Hito 6). Cierra el servidor con SIGINT/SIGTERM.
- `server/src/console-entry.js`: fija `CONSOLE_ENABLED=1` y carga `index.js` (`npm run start:console`, sin `cross-env`).
- `server/test/event-flow.test.js`: snapshot vacío inicial; `POST` válido → 202 y broadcast exacto; `timestamp` ausente → rellenado; evento inválido → 400 sin broadcast; JSON malformado → 400; un cliente nuevo recibe el snapshot con los agentes; `GET /health`; dos tests de poda.
- `server/test/usage-flow.test.js`: `POST /usage` → 202 y broadcast `{ type: "usage", record }`; sustitución por clave en el snapshot; payloads inválidos → 400; `timestamp` ausente → rellenado; límite `maxUsageRecords` con expulsión del más antiguo.
- `server/test/plan-flow.test.js`: snapshot con `plan: null`; `POST /plan` válido → 202 y broadcast `{ type: "plan" }`; un estado más antiguo se ignora; una sola ventana y claves extra descartadas; el snapshot trae el último plan; `timestamp` ausente → rellenado; casos inválidos → 400.
- `server/test/console.test.js`: consola con `query` falso (sin red ni tokens). Ver Hito 6.

**Poda** (`pruneAgents`): se ejecuta cada 60 s (timer `unref`) y al conectar un cliente WS. Nunca elimina `pm`. Mide con `receivedAt` (hora de recepción en el servidor, no el `timestamp` del evento):
- `done` / `idle`: se eliminan tras `min(agentTtlMs, agentStaleMs)` sin eventos (10 min por defecto).
- Cualquier otro estado (`working`, `reviewing`, `error`): se eliminan tras `agentStaleMs` (30 min por defecto). Es la red de seguridad frente a fantasmas, por ejemplo tras un Ctrl+C sin `SubagentStop`.

---

## Hito 2 — Cliente: oficina pixel art (`client/`)

**Dependencias:** `react` ^19.3.1 y `react-dom`; dev: `vite` ^8.4.0 y `@vitejs/plugin-react` ^6.3.0. Sin librerías de sprites ni de estado: Canvas 2D nativo y reducers puros.

**Scripts** (`client/package.json`): `dev` (`vite`), `build` (`vite build`), `preview`, `test` (`node --test src/`).

**Archivos**
- `client/src/contract.js`: copia del validador del servidor (duplicada a propósito, para que los hitos sigan siendo independientes).
- `client/src/sources/wsSource.js`: `connectWs({ url, onEvent, onSnapshot, onUsage, onPlan, onStatus })` → `close()`. Conecta a `ws://localhost:3001/ws` (`DEFAULT_WS_URL`, fija en código), distingue `snapshot` (`onSnapshot(agents, usage, plan)`; si falta `usage` se entrega `[]` y si falta `plan`, `null`), `usage`, `plan` y eventos, y reconecta con backoff: 500 ms, duplicando hasta 10 s.
- `client/src/sources/mockSource.js`: `simulateDay({ speed, onEvent, onUsage, onPlan, onEnd })` → `cancel()`. Guion de 30 s (`DAY_DURATION_S`): PM `working` → dos devs `working` (y una instancia extra, `dev-beta#a1b2`, que entra a mitad de jornada) → QA `reviewing` → `dev-alpha` `error` y reintento → Docs → todos `done` → todos `idle`. Si hay `onUsage`, cada ~1,5 s emite el consumo acumulado simulado de los agentes activos (sesión `mock`, modelo por tipo: `claude-sonnet-5-5` para `pm-main` y `dev-alpha`, `claude-haiku-5-5` para el resto). Con `onPlan` emite también un guion de plan: la sesión sube del 12 % al 86 %, cruzando el 80 %.
- `client/src/sources/consoleSource.js`: `connectConsole({ url, onMessage, onStatus })` → `{ send(msg) → boolean, close() }`. Por defecto `ws://localhost:3001/console`. Reconecta con el mismo backoff que `wsSource`. `send` devuelve `false` si no hay socket abierto.
- `client/src/sources/consoleMock.js`: `createConsoleMock({ onMessage, onStatus, mode })` con la misma interfaz. Lo usa App durante «Simular jornada». Ver Hito 6.
- `client/src/state/usageStore.js`: reducers puros sobre `Map<sessionId|agentId|model, record>`: `applyUsage`, `applyUsageSnapshot` (sustituye el estado) y `aggregate(state, estimateCost)` → totales, `byDepartment` y `byAgent`, ordenados por tokens. `cost` es null si ningún modelo tiene precio; `costPartial` marca que algún modelo no lo tiene.
- `client/src/state/pricing.js`: tabla `PRICES` (USD por millón de tokens, editable) y `estimateCost(tokens, model)`. Coincide por prefijo de segmentos y gana la clave más larga. `cacheWrite` = 1,25 × input.
- `client/src/state/usageFormat.js`: formato de tokens y coste para la UI.
- `client/src/state/agentsStore.js`: reducers puros sobre `Map<agentId, { department, status, task, ts, since, lastSeen }>` (`ts` = timestamp del evento; `since` = hora local de entrada en el estado actual; `lastSeen` = hora local del último evento):
  - `applyEvent(state, event, now)`: ignora eventos inválidos.
  - `applyEvents(state, events, now)`: fusiona (la usa el snapshot mientras hay simulación).
  - `applySnapshot(prev, events, now)`: sustituye el estado; conserva `since` si el estado no cambia.
  - `pruneStale(state, now, ttlMs, ghostMs)`: poda en el cliente (nunca `pm`).
- `client/src/state/prefs.js`: preferencias en `localStorage`, sin lanzar si no hay storage. Claves: `pixelcorp.crt` (`'1'`/`'0'`, por defecto apagado), `pixelcorp.panel.tab` (`office` | `tokens` | `plan`, por defecto `office`), `pixelcorp.console.mode` (por defecto `manual`) y `pixelcorp.console.open` (por defecto plegada).
- `client/src/state/planStore.js`: estado puro del plan. `applyPlan(prev, plan)` ignora los más antiguos; `describeWindow(win, now)` devuelve porcentaje y nivel (`ok` < 80, `warn` 80–99, `over` ≥ 100), y si `resetsAt` ya pasó, porcentaje `null`; `crossings(prev, next)` devuelve los avisos de subida (un aviso por subida dentro del mismo periodo); `formatDuration(ms)`.
- `client/src/canvas/`: ver los apartados siguientes.
- `client/src/components/`: `Stage.jsx` y `useCamera.js` (cámara), `NamesContext.js` y `AgentName.jsx` (Hito 5), y los componentes de DOM del Hito 5 y la consola del Hito 6.
- `client/src/App.jsx`: estado React (agentes, uso de tokens, plan, log de 200 eventos, WS online/offline, escala, selección, toasts, pestaña del panel, estado de la consola y cámara), escalado entero con `ResizeObserver` (descuenta `--bezel-chrome`), botón «Simular jornada» / «Detener simulación», y la composición de componentes de los hitos 4 a 6. Guarda el último plan y avisa al subir a `warn` (80 %, «Plan al 80 %») o a `over` (100 %, «Límite alcanzado»); los avisos salen solo en cambios en vivo o con el mock, no al cargar el snapshot, y al terminar la simulación se restaura el plan real. Pasa a `startRenderer` funciones que leen refs, no estado de React, para no re-renderizar en cada frame.

### Layout de la oficina (`canvas/office.js`)

Coordenadas lógicas de 320×240; todo se dibuja a esta resolución y se escala por un entero.

```
+--------+---------------------------+  y=0
|  PM    |       INGENIERIA          |
|(desp.) |   6 puestos               |
+--[ ]---+--------+-----[ ]----------+  y=90   [ ] = puerta (16 px)
|   QA   |  DOCS                     |
+--[ ]---+--------+-----[ ]----------+  y=180
|  SALA DE DESCANSO                  |
+------------------------------------+  y=240
```

| Zona | Caja (x, y, w×h) | Puestos | Notas |
|---|---|---|---|
| PM | 0, 0, 96×90 | 1 | Despacho: ventana, reloj, pizarra |
| Ingeniería | 96, 0, 224×90 | 6 | Ventana, rack de LEDs; pasillo en x=204 |
| QA | 0, 90, 160×90 | 4 | Interior sin ventana; tablero de bugs |
| Docs | 160, 90, 160×90 | 4 | Interior sin ventana; estantería |
| Sala | 0, 180, 320×60 | 10 puntos | Sofás, mesa, barra y sillones (`LOUNGE`) |

- Tabiques (`WALLS`): verticales en x=95 y x=159; horizontales en y=89 y y=179 (con huecos de puerta).
- Puertas (`DOORS`, 16 px): PM–QA en x=44; Ingeniería–Docs en x=204; QA–sala en x=44; Docs–sala en x=204. Los pasillos verticales (`CORRIDOR`) son x=44 (PM, QA) y x=204 (Ingeniería, Docs).
- `SEATS_PER_ZONE` = 6 (máximo de puestos de una zona). `seatsFor`, `seatCount`, `seatPosition` leen la definición fija de cada zona.
- **Asignación de puestos** (`createSeatRegistry`, compartido vía `assignSeatsMemo`): un agente conserva su índice mientras siga en el Map; un nuevo toma el hueco libre más bajo de su departamento. Si sale un compañero, los demás no cambian de puesto. Si no caben, quedan en `overflow` y se reintentan en cada sincronización. Un agente cuyo departamento cambia pierde su puesto.

### Sala de descanso y caminatas (`canvas/lounge.js`)

Módulo puro (sin DOM):
- **Puntos de descanso** (`LOUNGE_SPOTS`, 10): `sleep` ×2 (tumbado con `zzz`), `chat` ×4 (sentado con taza), `coffee` ×2 (de pie con taza y vapor), `read` ×2 (sentado con libro). `kind` decide el sprite.
- **Muebles** (`LOUNGE_FURNITURE`): sofás, mesa, barra y sillones, con tamaños en `FURNITURE_SIZE`. Todo empieza en y ≥ 216.
- **Allocator** (`createLoungeAllocator(n)`): `acquire(agentId)` devuelve el índice libre más bajo, o el que ya tiene ese agente; `null` si la sala está llena. Además, `release`, `indexOf` y `free`.
- **Rutas** (`buildPath(from, to)`): exactamente uno de los extremos es un puesto `{ dept, x, y }` y el otro un punto de la sala. La ruta es ortogonal: puesto → carril libre de la zona (y = zona + 40, sin escritorios) → pasillo → puertas de salida → carril de la sala (`LANE_Y` = 192) → punto. Las puertas de salida son `[89, 179]` para PM e Ingeniería, `[179]` para QA y Docs.
- **Caminante** (`createWalker(points, speed = 60, dir)`, `stepWalker(w, dt)`): avanza por la polilínea sin asignaciones por paso; actualiza `x`, `y`, `dir` y `done`. `reverseWalker(w)` vuelve por el tramo ya recorrido desde la posición actual (sin teletransporte).
- `solidRects()` e `inDoor(x, y)`: rectángulos sólidos (muros, puestos, decoración, plantas, muebles) y hueco de puerta, para validar rutas.

### Máquina de estados de posición (`renderer.js`)

Cada agente tiene `place`: `desk` (sentado en su puesto), `lounge` (en un punto de la sala), `walking` (caminando) o `null` (no se dibuja).

- **Objetivo** (`goalFor`): `idle` → sala. `working`, `reviewing` y `error` → puesto. `done` → puesto durante 4 s desde `since` (`DONE_ICON_MS`) y después sala.
- **Agente nuevo** (`placeNew`):
  - Objetivo puesto, evento reciente (`ts` a ≤ 5 s, `FRESH_MS`) y no `done`: aparece en un punto libre de la sala y camina a su puesto. Sin punto libre, se coloca en el puesto.
  - Objetivo sala: aparece directamente en su punto. Si la sala está llena, se queda en su puesto.
  - Un snapshot antiguo (evento con más de 5 s) no provoca caminata: se coloca directamente.
- **Transiciones** (`tick`):
  - Puesto → sala: reserva un punto. Si no hay ninguno, el agente se queda en su puesto y cuenta como «+N» en la sala.
  - Sala → puesto: camina. Al llegar libera su punto.
  - Cambio de objetivo a mitad de camino: `reverseWalker` (vuelve por el mismo tramo).
  - Llegada a sala: `place = lounge`. Sentarse en un puesto reinicia el pop-in del bocadillo.
- **Agentes sin puesto** (overflow) o que desaparecen: se eliminan del renderer y liberan su punto de la sala.
- **Reduced-motion**: sin caminatas; la colocación es directa (puesto o sala).

### Renderer (`canvas/renderer.js`)

`startRenderer(canvas, getAgents, getScale = () => 1, getSelected = () => null, options = {})` → `stop()`, con bucle `requestAnimationFrame`.
- `getAgents()` devuelve el Map de agentes; `getScale()` la escala entera vigente (los cambios se aplican en el siguiente frame); `getSelected()` el agentId seleccionado o null.
- `options.season`: `'christmas'` o `null` fuerza la temporada (pruebas). Sin él, `currentSeason(date)` (diciembre o `?season=`), reevaluada como mucho una vez por minuto; si cambia, regenera el fondo.
- `options.positions` (Map): se rellena cada frame con `agentId → { x, y, place, speech }`, donde `speech` es la caja del bocadillo de CLAUDE o null. Borra las entradas de agentes que ya no se dibujan. Lo usa el picking.
- `options.getSpeech()` → `{ text, turnEndAt }` (App pasa `speechOf(consoleState)`). Si `text` no es null, el agente `pm` llamado CLAUDE muestra ese bocadillo en cualquier sitio (puesto, sala o caminando). Un `turnEndAt` nuevo y reciente (< 1,5 s) hace que CLAUDE salte, suelte confeti y muestre un ✔ unos 2 s (sin salto ni confeti con reduced-motion).
- Backing store de `WIDTH·scale × HEIGHT·scale` con `setTransform(scale)` y sin suavizado. El zoom de la cámara no pasa por el renderer.
- Orden de dibujo: fondo cacheado (suelos, paredes, decoración, muebles, tabiques y puertas) → paredes vivas (ventanas, reloj, alarmas, LEDs, decoración navideña) → puestos vacíos y «+N» de overflow → puestos ocupados → caminantes y agentes en sala ordenados por `y` → «+N» de la sala → tinte nocturno y halos → partículas → bocadillos de tarea (solo en puesto, working/reviewing) y el de CLAUDE → selección.
- Bucle en pausa cuando `document.hidden`. Con `prefers-reduced-motion` se desactivan saltos y bobs, se ralentizan parpadeos, y los códigos de pantalla y los iconos de error quedan fijos.

### Picking (`canvas/picking.js`)

`pickAgent(agents, x, y, scale = 1, positions = null)` → `agentId | null`. Coordenadas lógicas 320×240. Módulo puro. Recorre los elementos en orden inverso al de dibujo (gana el que se ve encima):
0. Bocadillo de CLAUDE (`positions[id].speech`).
1. Bocadillos de tarea de agentes en puesto working/reviewing (sin speech).
2. Personajes fuera del puesto (sala o caminando), por `y` descendente, con su etiqueta de nombre.
3. Puestos ocupados: personaje, escritorio, monitor y nombre.

Sin `positions`, todos se consideran en su puesto. Un agente con `place` distinto de `desk` se busca solo en su posición real.

### Cámara: zoom y paneo (`canvas/camera.js`, `components/useCamera.js`, `components/Stage.jsx`)

- **Qué hace**: amplía la oficina a 1×, 2×, 3× o 4× (`ZOOM_STOPS`) y permite moverla. Es presentación: el canvas recibe un transform CSS `translate(tx, ty) scale(zoom)` con origen `0 0`. El renderer no cambia.
- **Controles**:
  - Rueda sobre la oficina: zoom por paradas, anclado al cursor.
  - Botones `−`, `+` y `⌂` (vista completa) de `Stage.jsx`, con la etiqueta de nivel `N×`.
  - Teclas `+` / `=`, `-` y `0` (fuera de campos de texto).
  - Arrastrar con zoom > 1 para mover la vista (umbral de 4 px). Tras un arrastre, el clic no selecciona.
  - Doble clic en un agente: enfoca a 3× centrado en él.
  - Con zoom 1× no hay paneo posible (`clampPan`).
- **Animación**: interpolación exponencial hacia el objetivo (`stepToward`, 14 s⁻¹). Con `prefers-reduced-motion` el cambio es directo.
- **Picking**: App convierte cada clic y cada hover con `toLogical` (`screenToLogical`, con la cámara actual) antes de `pickAgent`. Por eso el picking es correcto con zoom y paneo.
- El overlay CRT no captura el puntero.

---

## Hito 3 — Subagentes y Hooks (`.claude/`)

**Subagentes** (`.claude/agents/*.md`, frontmatter `name`, `description`, `tools`, `model`):

| Archivo | Departamento | Modelo | Herramientas |
|---|---|---|---|
| `dev-alpha.md` | engineering (backend, `server/`) | `sonnet` | Read, Write, Edit, Bash, Glob, Grep |
| `dev-beta.md` | engineering (frontend y utilidades, `client/`) | `haiku` | Read, Write, Edit, Bash, Glob, Grep |
| `qa-1.md` | qa (revisa y ejecuta, no edita) | `haiku` | Read, Bash, Glob, Grep |
| `review-1.md` | qa (revisión de código: busca fallos reales y los verifica, no edita) | `opus` | Read, Bash, Glob, Grep |
| `docs-1.md` | docs | `haiku` | Read, Write, Edit, Glob |

`pm-main` es el orquestador principal y no tiene fichero en `.claude/agents/`. Los prompts no mencionan telemetría ni HTTP.

**Hooks** (`.claude/settings.json`). Los cinco hooks ejecutan `node "$CLAUDE_PROJECT_DIR/.claude/hooks/telemetry.js"` con `timeout: 5`. No hay hook `PostToolUse`.

| Hook | Matcher | Evento emitido |
|---|---|---|
| `UserPromptSubmit` | — | `pm-main` / `pm` / `working` / prompt truncado a 120 caracteres (o «Planificando» si está vacío) |
| `SubagentStart` | — | `<agentId>` / departamento / `working` / «Iniciando tarea» (solo tipos conocidos) |
| `PreToolUse` | `*` | Solo dentro de subagentes conocidos: `working` (`reviewing` en qa) / `"<herramienta>: <detalle>"` |
| `SubagentStop` | — | `<agentId>` / `done` / «Tarea completada» (solo tipos conocidos) |
| `Stop` | — | `pm-main` / `pm` / `idle` / «Esperando instrucciones» |

- El detalle de `PreToolUse` es `file_path`, `command`, `pattern`, `path` o `description` de `tool_input`, en ese orden. Si no hay ninguno, solo se muestra el nombre de la herramienta. Todo el texto se normaliza y se trunca a 120 caracteres.

**Statusline** (clave `statusLine` de `.claude/settings.json`; no es un hook). Ejecuta `.claude/hooks/statusline.js` (sin dependencias): lee `rate_limits` del JSON de Claude Code, imprime una línea corta y hace `POST` del plan a `/plan`. La URL sale de `PIXEL_CORP_PLAN_URL`, o de `PIXEL_CORP_TELEMETRY_URL` con `/event` → `/plan`, o es `http://127.0.0.1:3001/plan`. Timeout de 300 ms y `exit 0` siempre. Tests en `.claude/hooks/statusline.test.js`. Es la única excepción a la telemetría por Hooks, y no emite eventos de agente.

- `.claude/hooks/telemetry.js` (sin dependencias): lee el JSON del hook por stdin, lo traduce con `buildEvent(input, now)` y hace `POST` a `PIXEL_CORP_TELEMETRY_URL` (por defecto `http://127.0.0.1:3001/event`) con timeout de 500 ms (vía `.claude/hooks/http.js`, compartido con la statusline). Siempre termina con `exit 0` y sin salida. Exporta `buildEvent`, `AGENT_DEPARTMENTS` e `instanceId`. Si `hook_event_name` no es uno de los anteriores, no emite nada.
- Mapa `AGENT_DEPARTMENTS` (`.claude/hooks/shared.js`): `dev-alpha` → engineering, `dev-beta` → engineering, `qa-1` → qa, `review-1` → qa, `docs-1` → docs. Cualquier otro `agent_type` (p. ej. `Explore`) no emite nada.
- `agentId`: `<agent_type>#<últimos 4 alfanuméricos de agent_id>` (p. ej. `dev-beta#be82`). Sin `agent_id`, se usa solo `agent_type`. El PM usa `pm-main`.
- `.claude/hooks/telemetry.test.js` (`node --test .claude/hooks/`): servidor HTTP falso y comprobación de cada hook; instancias paralelas con ids distintos; payload sin `agent_id`; agentes ajenos sin emisión; JSON inválido; servidor apagado (exit 0 en menos de 1 s); servidor que no responde (corte por timeout). Además valida cada evento con `validateEvent` del servidor.
- `.claude/hooks/usage.js` (sin dependencias, usa `shared.js`): `buildUsageRecords(input, now)` suma los tokens del transcript JSONL y devuelve un registro por modelo. `SubagentStop` lee `agent_transcript_path` (agentId de la instancia). `Stop` lee `transcript_path` y solo cuenta `pm-main`, excluyendo sidechains (los subagentes ya cuentan en su `SubagentStop`). Solo cuenta entradas `assistant` con `message.usage`, deduplicadas por `message.id` (gana la última), e ignora modelos vacíos o `<synthetic>`. Transcripts de más de 50 MB o ilegibles no producen registros.
- `telemetry.js` envía esos registros a `PIXEL_CORP_USAGE_URL` (por defecto, la de `PIXEL_CORP_TELEMETRY_URL` con `/event` → `/usage`, es decir, `http://127.0.0.1:3001/usage`). Según el comentario de `consoleSession.js`, el consumo de la consola llega por estos mismos hooks, porque el SDK carga la configuración del proyecto; no tiene canal propio.
- `.claude/hooks/usage.test.js` (`node --test .claude/hooks/`): dedupe, sidechains, transcripts corruptos y límite de tamaño.

---

## Hito 4 — Resumen y bocadillos

**Resumen** (`client/src/state/summary.js`, `client/src/state/narrate.js`, `client/src/components/SummaryPanel.jsx`)
- `summarize(agents, log, now)` → `{ headline, story, counts, departments, highlights }`. Función pura, sin DOM. Es determinista y sin LLM: mismo estado y mismo `now` dan el mismo texto.
- `counts`: `{ idle, working, reviewing, done, error, total }` (`countStatuses`). Excluye `pm`.
- `headline` por escenario, en este orden:
  - Hay errores: «Atención: <agente> <predicado>.» con uno, o «Atención: A y B tienen problemas.» con varios.
  - Sin agentes de trabajo y el PM activo: «<PM> <predicado>.»; la historia indica que aún no ha arrancado ningún agente.
  - Sin agentes de trabajo y el PM en reposo: «Todo tranquilo: el PM espera nuevas tareas.»
  - Sin ningún agente: «La oficina está vacía: todavía no hay nadie trabajando.»
  - Hay agentes `working` o `reviewing`: «El equipo está en marcha: X y Y están activos.»
  - Todos los agentes de trabajo en `done`: «¡Sprint cerrado! Todo el trabajo está terminado.»
  - El PM en `working` o `reviewing` sin agentes activos: su predicado (p. ej. «El PM está planificando el trabajo.»).
  - Resto: «Todo tranquilo: el equipo espera nuevas tareas.»
- `story`: frase con los agentes activos o con error (`<nombre> <predicado>.`) y el balance de la jornada (p. ej. «Ya hay 2 tareas terminadas y todo va bien, sin errores.»).
- `departments`: una entrada `{ dept, label, text }` por departamento con agentes, en orden PM, Ingeniería, QA, Documentación (`DEPT_LABEL`). Cada agente aparece como «<nombre> <predicado>», separados por «; ».
- `highlights`: errores, tareas terminadas y reintentos (un `working` tras un `error` del mismo agente). Máximo 4, los más recientes primero, con tiempo relativo natural (p. ej. «Hace un momento, el dev frontend terminó (...).»).
- Los nombres del resumen son los de rol (`friendlyName`), no los nombres fijos de la oficina (ver Hito 5).
- `SummaryPanel`: ventana «Resumen» con titular, historia y una línea por departamento. La sección «Lo último» (`h3`) aparece solo si hay `highlights`. Tick de 1 s (`useNow`) para que los tiempos avancen.
- `summary.js` también exporta `relativeTime` («hace 5 s», formato corto), que `summarize` no usa.

**Helpers de lenguaje natural** (`client/src/state/narrate.js`, puro, sin DOM ni dependencias)
- `friendlyName(agentId, countByType)`: nombres de rol (`pm-main` → «el PM», `dev-alpha` → «el dev backend», `dev-beta` → «el dev frontend», `qa-1` → «QA», `review-1` → «el revisor», `docs-1` → «Docs»). Los tipos desconocidos usan su propio nombre. Si hay varias instancias del mismo tipo, añade el sufijo: «el dev frontend (be82)». Usa `splitAgentId`.
- `humanizeTask(task)`: traduce `"<Herramienta>: <detalle>"` del hook a gerundio. Quita el prefijo `reintento:` y traduce el resto.
  - `Edit`, `MultiEdit`, `Write` → «editando <archivo>» (solo el nombre del archivo); `Read` → «leyendo <archivo>»; `NotebookEdit` → «editando un notebook»; `LS` → «revisando una carpeta»; `Grep` → «buscando «…»»; `Glob` → «buscando archivos»; `Agent`/`Task` → «delegando: …»; `WebFetch`/`WebSearch` → «consultando la web»; `TodoWrite`, `ToolSearch`, `ExitPlanMode`, `EnterPlanMode` → «organizando el trabajo»; `mcp__*` → «usando una integración».
  - `Bash` se clasifica por segmentos (separados por `&&`, `||`, `;` o `|`, ignorando `cd …`): tests → «pasando los tests»; build → «compilando»; `git commit` → «guardando cambios»; otro `git` → «revisando el historial»; `curl` → «probando la API»; `npm install`/`i`/`ci` → «instalando dependencias»; resto → «ejecutando un comando».
  - Herramienta desconocida con detalle: «usando una herramienta» (nunca se muestran su nombre ni su entrada). Texto libre o identificador suelto (p. ej. «Docs»): inicial en minúscula, recortado a 60 caracteres.
  - Las tareas genéricas («Iniciando tarea», «Tarea completada») se descartan con `isGenericTask`.
- `joinList(items)`: «A», «A y B», «A, B y C». Ignora elementos vacíos.
- `relativeTimeNatural(timestamp, now)`: «hace un momento» (< 10 s), «hace N segundos», «hace 1 minuto», «hace N minutos», «hace 1 hora», «hace N horas».
- Exporta también `capitalize`, `startsWithInfinitive` y `isGenericTask`.

**Bocadillos de tarea** (`client/src/canvas/bubble.js`). Solo se muestran en `working` y `reviewing`, y solo cuando el agente está en su puesto. El de CLAUDE (Hito 6) sustituye al de tarea.
- `normalizeText`: NFD, quita diacríticos y colapsa espacios.
- `truncateText(text, maxW = 60, scale)`: recorta en píxeles lógicos y termina en `..`.
- `bubbleText(task, status, ...)`: usa la tarea normalizada o, si no hay tarea, el estado.
- `layoutBubble({ text, headX, headY, canvasW = 320, scale })`: centrado sobre la cabeza, con límites horizontales en [0, canvasW] y vertical en y ≥ 0. La colita queda acotada al cuerpo.
- `popScale(ageMs)` y `POP_MS` (90 ms): aparición en tres pasos.
- `glyphPixel(scale)`: tamaño de píxel de fuente = `max(1, floor(scale · 2 / 3))`.

**Canvas a resolución de pantalla**
- `renderer.js` ajusta el backing store a `WIDTH·scale × HEIGHT·scale`, aplica `setTransform(scale)` y desactiva el suavizado.
- `drawTextPx(ctx, text, x, y, px, color)` (en `sprites.js`) dibuja la fuente 3×5 con píxeles de tamaño `px`. `textCanvas(text, px, color)` la rasteriza y la cachea (300 entradas como máximo). Los bocadillos usan `glyphPixel(scale)` y se dibujan en coordenadas de pantalla enteras.

---

## Hito 5 — Pulido visual

**Canvas** (`client/src/canvas/`)
- `sky.js`: `makeSky(date)` → `{ hour, mode: day | dusk | night, night (0–1), hours, minutes }`. El renderer lo refresca cada 1 s.
- `ambient.js`: ventana con cielo, sol o luna y nubes (`drawWindow`); reloj de pared en PM (`drawWallClock`); luz de alarma roja en la zona con errores (`drawAlarm`); LEDs del rack de Ingeniería (`paintRackLeds`); tinte nocturno (`drawNightTint`) y halos de pantalla (`drawGlow`).
- `decor.js`: decoración estática por zona: pizarra (PM), rack (Ingeniería), tablero de bugs (QA) y estantería (Docs). También tabiques, puertas y muebles de la sala (`paintWalls`, `paintDoors`, `paintLoungeFurniture`).
- `particles.js`: `createParticles(capacity)` con typed arrays y sin asignaciones por frame. Confeti al recibir `done` poco después de la transición, y al terminar un turno de CLAUDE; chispas y humo en `error`. `MAX_PARTICLES = 240`.
- `anchors.js`: geometría. `STATION` (desplazamientos del puesto y del personaje, con `FREE_NAME_DY` para el nombre fuera del puesto), `DECOR_SIZE`, `ZONE_ANCHORS` (ventana, reloj, alarma, decoración, planta y guirnalda por zona), `GIFT_OFFSET` y `XMAS`.
- `label.js`: `shortLabel(agentId, maxChars = 8)` (`dev-beta#be82` → `bet be82`). Ya solo es el fallback de nombres para tipos desconocidos (ver «Identidad»).
- Selección: clic en el canvas o en la tarjeta de la lista (ver Hito 2 para el picking). Corchetes amarillos parpadeantes y una flecha sobre el bocadillo o la cabeza. Esc deselecciona, y la selección se limpia si el agente desaparece.
- Pausa del bucle cuando `document.hidden`. Con `prefers-reduced-motion` se desactivan saltos y bobs, se ralentizan parpadeos y nubes, y los códigos de pantalla y los iconos de error quedan fijos.

**Identidad y nombres**
- `client/src/agentId.js`: `splitAgentId(id)` → `{ type, suffix }`, partiendo por el **último** `#`. Es la regla única de parseo.
- `client/src/agentNames.js`: roster fijo por tipo (≤ 8 caracteres, sin tildes, por la fuente 3×5):
  - `pm-main` → CLAUDE.
  - `dev-alpha` → ALBA, ANDRES, ADA.
  - `dev-beta` → BRUNO, BERTA, BLAS.
  - `qa-1` → QUINO, QUELA, KIKO.
  - `review-1` → ROSA, RAUL, RITA.
  - `docs-1` → DIANA, DARIO, DORA.
- Registro persistente (`createNameRegistry`, memoizado por identidad del Map): cada instancia conserva su nombre mientras esté en el Map; una nueva recibe el primer nombre libre de su tipo. Al desaparecer, el nombre queda libre. Si el roster se agota: «BRUNO2», «BRUNO3»… Tipos desconocidos → `shortLabel` en mayúsculas.
- `agentNames(agents)` devuelve el Map de nombres. `nameOf(agents, agentId)` devuelve el nombre de un agente concreto; si no está en el Map, el que tendría él solo (sin liberar los nombres de los demás).
- `client/src/components/NamesContext.js`: contexto con el Map de agentes (App lo provee). Valor por defecto: Map vacío.
- `client/src/components/AgentName.jsx`: nombre humano («Bruno») como texto principal y el `agentId` («dev-beta#be82») en tono tenue, con `title`. Lo usan `AgentCard`, `AgentDetail` y `ActivityLog`.
- El canvas dibuja el nombre en mayúsculas sobre el puesto y, fuera de él, sobre la cabeza.

**Contrato canvas ↔ App**
- `pickAgent(agents, x, y, scale = 1, positions)` y `startRenderer(canvas, getAgents, getScale, getSelected, options)`: ver Hito 2.

**DOM** (`client/src/components/`)
- `Header.jsx`: marca, KPIs (Activos, Completadas, Errores), reloj (`Clock`), indicador WS online/offline, botón «CRT on/off» y botón de simulación.
- `DayProgress.jsx`: barra de jornada con hasta 20 segmentos según `done/total`. Solo cuenta agentes no-pm.
- `Stage.jsx`: canvas dentro de un marco CRT, con los controles de zoom (ver Hito 2). El overlay de scanlines no captura el puntero.
- `AgentList.jsx` / `AgentCard.jsx`: tarjetas con avatar (iniciales), nombre (`AgentName`), `StatusBadge`, tarea y `StateTimer` (tiempo en estado con barra de tope 5 min).
- `AgentDetail.jsx`: departamento, estado, tarea, tiempo en estado y las últimas 5 tareas distintas del log (`recentTasks`).
- `ActivityLog.jsx`: log con chips de filtro por departamento. Agrupa eventos consecutivos del mismo agente, resalta errores y muestra el origen (`ws` o `mock`).
- `Toasts.jsx`: avisos de error (`role="alert"`) y «¡Sprint cerrado!» al pasar todos los agentes no-pm a `done`. Se cierran a los 5 s y se muestran como máximo 4.
- `PanelTabs.jsx`: pestañas del panel lateral «Oficina» y «Uso» (patrón WAI-ARIA, ←/→, Home/End). Los paneles siguen montados (`hidden`). La pestaña elegida se guarda en `state/prefs.js`.
- `PlanUsagePanel.jsx`: ventanas «Sesión (5 h)» y «Semanal» con porcentaje, barra (`role="meter"`), nivel `ok`/`warn`/`over` y «Se reinicia en …» con la hora. Tick de 1 s. Sin datos, muestra un mensaje de espera.
- `PanelWindow.jsx`: contenedor de ventana estilo pixel.
- `PanelTabs.jsx`: pestañas WAI-ARIA del panel lateral, «Oficina» y «Tokens». Ambos paneles siguen montados (el inactivo va con `hidden`). Teclado: ←/→ con vuelta, Home/End. La pestaña se guarda en `localStorage` (`pixelcorp.panel.tab`).
- `TokensPanel.jsx`: total de tokens y coste estimado (KPIs), desglose entrada/salida/caché, barras por departamento y lista por agente con sus modelos. Los costes parciales (algún modelo sin precio) se marcan con `*`. Muestra siempre la nota de que el coste es estimado y no refleja planes de suscripción.
- CRT: preferencia en `localStorage` (`pixelcorp.crt`), por defecto apagado.
- `client/src/state/history.js`: utilidades puras (`initials`, `formatElapsed`, `elapsedFraction`, `formatClock`, `recentTasks`, `filterLog`, `markContinuations`, `isSprintDone`, `progressSegments`).
- App poda el store cada 30 s con `pruneStale`.

### Temporada navideña
- `client/src/canvas/season.js`: `getSeason(date)` devuelve `'christmas'` en diciembre (mes local) y `null` el resto del año. `resolveSeason(date, search)` admite los overrides `?season=christmas` y `?season=none`. `currentSeason(date)` lee `location.search`.
- `client/src/canvas/christmas.js` + sprites `TREE`, `GIFT_A`, `GIFT_B` y `SANTA_HAT`: el árbol con luces en secuencia y estrella sustituye a la planta en `ZONE_ANCHORS[dept].plant` (en todas las zonas). Regalos en todas las zonas. Guirnalda y cable en el borde superior de la pared de PM e Ingeniería. Nieve tras las ventanas de PM e Ingeniería, con nieve en el alféizar. Gorro de Papá Noel en los personajes (sigue el movimiento de la cabeza; no altera bocadillo, selección ni `pickAgent`).
- `buildBackground(season)` regenera el fondo si cambia la temporada, comprobándolo como mucho una vez por minuto. Con reduced-motion, luces fijas y nieve estática. Fuera de temporada, la oficina no cambia.

---

## Hito 6 — Consola de prompts

Chat con Claude Code desde la oficina. **Opt-in**: desactivada por defecto. Ejecuta herramientas en la máquina local con los permisos del usuario y consume tokens de la cuenta de Claude en cada prompt. Detalle, ejemplos y arranque: `server/README.md`.

**Servidor**
- `server/src/consoleSession.js`: `createConsoleSession({ query, cwd, onMessage, permissionTimeoutMs = 5 min, pathToClaudeCodeExecutable })` → `{ handle(cmd), snapshot(), close() }`. Una única conversación viva con `@anthropic-ai/claude-agent-sdk`; `query` es inyectable (en tests, uno falso). `cwd` es la raíz del repo, para cargar sus hooks.
- Historial en memoria de hasta 200 mensajes (sin los efímeros), que se entrega en el `hello` de cada conexión.
- Modos → `PermissionMode` del SDK: `manual` → `default`, `acceptEdits`, `plan` y `auto` se mantienen. `bypassPermissions` y `dontAsk` no se exponen y se rechazan.
- Peticiones (permiso, pregunta, plan) sin respuesta en 5 min se deniegan: permiso con «Sin respuesta en la consola (caducó)»; pregunta con «El usuario no respondió»; plan con «Sigue planificando». Un `reset` o el cierre de la sesión deniegan las pendientes.
- Límites: prompt y instrucciones de `/compact` ≤ 20 000 caracteres; resúmenes de herramienta ≤ 120 caracteres (detalle ≤ 200), sin JSON. Los mensajes de subagentes (`parent_tool_use_id`) no se muestran y los bloques `thinking` se ignoran.
- `server/src/index.js` (con `CONSOLE_ENABLED=1`, o `npm run start:console`): carga el SDK y `consoleSession.js` de forma dinámica y escucha solo en `127.0.0.1`. Variables:
  - `CONSOLE_ORIGINS`: orígenes adicionales permitidos, separados por comas.
  - `CLAUDE_PATH`: ejecutable `claude` a usar (reutiliza su login).
- Sin `CONSOLE_ENABLED`, `/console` acepta la conexión con `Origin` válido, responde `hello` con `enabled: false` y cada comando recibe `error`.
- `server/src/app.js`, WS `/console`:
  - Solo acepta el upgrade si el `Origin` está en la lista (por defecto `localhost:5173` y `127.0.0.1:5173`). Sin `Origin` o ajeno → 403.
  - `maxPayload` de 64 KB; un mensaje mayor cierra la conexión con 1009.
  - Roles: el primer cliente conectado es `active`; el resto `readonly` (recibe los mensajes y sus comandos devuelven `error` «Modo solo lectura…»). Si el activo se va, el siguiente pasa a `active` (`{ type: "role", role: "active" }`).
  - Los mensajes de la sesión se difunden a todos los clientes conectados.
- Telemetría: la oficina sigue recibiendo sus eventos y uso por los hooks del proyecto, igual que sin consola.

**Protocolo** (JSON, un mensaje por frame)

Servidor → cliente:

| Tipo | Campos | Notas |
|---|---|---|
| `hello` | `enabled`, `role`, `mode`, `busy`, `sessionId`, `context`, `history` | Al conectar. `history` sin los efímeros |
| `role` | `role` | Solo al cliente que pasa a `active` |
| `busy` | `busy` | Efímero |
| `mode` | `mode` | Efímero |
| `context` | `usedTokens`, `maxTokens` | Memoria; tras cada turno. `maxTokens` puede ser null |
| `sayStart` | `id` | Inicio de texto en streaming. Efímero |
| `sayDelta` | `id`, `text` | Fragmentos agrupados cada ~50 ms. Efímero |
| `say` | `role` (`claude`, `user`, `system`), `text`, `id?` | Texto final. Con `id` cierra el streaming de ese bloque |
| `tool` | `name`, `input`, `detail?` | Herramienta en curso (resumen humano) |
| `ask` | `id`, `tool`, `input`, `detail?` | Petición de permiso |
| `question` | `id`, `questions[]` | Cada pregunta: `question`, `header`, `multiSelect`, `options[{label, description}]` |
| `planReview` | `id`, `plan` | Plan para revisar (`ExitPlanMode`) |
| `askResolved` | `id`, `allow` | Petición resuelta |
| `turnEnd` | `ok`, `costUsd?` | Fin de turno |
| `error` | `message` | Efímero (no entra en el historial) |

Cliente → servidor:

| Tipo | Campos | Notas |
|---|---|---|
| `prompt` | `text` | Solo el cliente `active` y sin turno en curso |
| `mode` | `mode` | `manual`, `acceptEdits`, `plan` o `auto` |
| `interrupt` | — | Solo con turno en curso |
| `permission` | `id`, `allow` | Sí/No a `ask`. Sobre una `question`, `allow: false` la cancela |
| `answer` | `id`, `answers` | Respuestas `{ pregunta: respuesta }` a una `question` |
| `planDecision` | `id`, `approve`, `mode?`, `feedback?` | Aprobar con `mode` cambia el modo; rechazar con `feedback` vuelve a planificar |
| `compact` | `instructions?` | Envía `/compact` si la sesión lo soporta |
| `reset` | — | Nueva conversación: cierra la query y deniega las peticiones pendientes |

**Cliente**
- `client/src/state/consoleStore.js`: `reduceConsole(state, action)`, puro. Mezcla mensajes del protocolo y acciones locales con prefijo `@` (`@prompt` optimista, `@promptFailed`, `@answer`, `@askUpdate`, `@askDone`, `@advanceBeat`, `@skipToLast`, `@mode`, `@offerDone`, `@compactSent`, `@clear`, `@reset`, `@status`).
  - Cola de diálogo (beats): cada `say` de CLAUDE o del sistema es un beat que se muestra en orden. Un prompt nuevo descarta los beats pendientes del turno anterior.
  - Streaming: `sayStart` abre un beat, `sayDelta` lo amplía y el `say` final con el mismo `id` lo cierra.
  - Memoria: `MEMORY_ALERT_PCT` = 70. Al cruzarlo, CLAUDE propone compactar una vez por cruce (`offer`).
  - `speechOf(state)` → `{ text, turnEndAt }` para el bocadillo de la oficina: la herramienta en curso o la primera frase del beat visible de CLAUDE (máx. 60 caracteres).
- `client/src/sources/consoleSource.js` (en vivo) o `consoleMock.js` (durante «Simular jornada»). App elige uno según el modo de simulación y reinicia el estado al cambiar. `consoleMock` no usa red ni tokens: respuestas con markdown en streaming, permiso para `npm test` si el prompt menciona tests, ejecutar o comando, preguntas si el prompt contiene «pregunta», plan si contiene «plan», `/compact` simulado y memoria simulada (60 000 tokens iniciales, +30 000 por turno, máximo 200 000).
- `client/src/components/console/`:
  - `ConsoleDock`: dock bajo la oficina con barra (estado, MEMORIA, modo, Compactar, Nueva misión y Ampliar/Plegar). Muestra los menús de permiso (SÍ/NO, con el cursor en NO), de preguntas, de plan y de compactar.
  - `DialogBox`: máquina de escribir (12 ms por carácter, ×4 mientras se mantiene Enter o Espacio), paginación y auto-avance a los 10 s con barra de cuenta atrás.
  - `PromptInput`, `ChoiceMenu`, `ConsoleLog` (historial con markdown, al ampliar), `ToolTicker`, `MemoryGauge`, `Portrait` y `motion.js` (constantes).
- Markdown: el diálogo muestra texto plano y resume los bloques de código; el historial muestra el markdown completo.
- **MEMORIA**: barra con el contexto usado frente al máximo de la ventana. Verde < 50 %, amarilla 50–70 %, roja > 70 %. Solo aparece si el servidor conoce el máximo.
- **Modo de permisos**: se guarda en `localStorage` (`pixelcorp.console.mode`). Al conectar, si el servidor no está en ese modo y el cliente tiene el control, envía `mode`.
- **Atajos**: `` ` `` muestra u oculta el dock (fuera de campos de texto). `Enter` envía y, con el campo vacío, avanza el diálogo. `Shift+Enter` añade una línea. `Espacio` y `→` avanzan (fuera de campos y menús). `Shift+Tab` cambia el modo. `Esc` salta al último mensaje (o pide confirmar la cancelación de una pregunta). `■ Parar` interrumpe el turno.
- **Oficina**: el agente `pm` llamado CLAUDE muestra el bocadillo de `speechOf`. Al terminar un turno correcto, salta, suelta confeti y muestra un ✔ unos 2 s (ver Hito 2).

---

## Anexo — Sandbox `task-cli` (`sandbox/task-cli/`)

App de tareas independiente, sin dependencias externas, con tres interfaces: CLI (`node cli.js`), API HTTP con SSE (`node server.js`, puerto 3002) y GUI web (`public/`).

- Parser de captura en lenguaje natural en español (`public/parse.js`, compartido por Node y navegador): etiquetas, prioridad, fechas y horas que se quitan del título.
- Modelo: array JSON en `tasks.json` (o en la ruta de `TASKS_FILE`), con escritura atómica por renombrado.
- API: `POST /api/tasks` (con `"parse": false` guarda el título literal), `PATCH` y `DELETE /api/tasks/<id>`, y `GET /api/events` (SSE).
- Tests: `node --test sandbox/task-cli/`.

Detalle completo (sintaxis de captura, comandos, API, códigos de error y limitaciones): `sandbox/task-cli/README.md`.

---

## Limitaciones conocidas

- **Servidor**: el estado de los agentes, el uso de tokens y el historial de la consola viven en memoria; al reiniciar se pierden. El uso se limita a 1000 registros.
- **Consola**: cada prompt consume tokens de la cuenta de Claude. Solo local: escucha en `127.0.0.1` y solo acepta orígenes listados. El cliente se conecta a `ws://localhost:3001/console`; con la consola activa, `localhost` debe llegar a la IPv4 de loopback (comprobado en Windows con Node 20 y el navegador, que prueban ::1 y 127.0.0.1; con Node 18 puede fallar, por eso el hook usa `127.0.0.1`). Si el consumo llega por los hooks, no está verificado de extremo a extremo (ver Hito 3).
- **Uso de tokens**: el coste en USD es una estimación con la tabla de `client/src/state/pricing.js` (precios de API de referencia, revisables a mano). No refleja planes de suscripción. Solo se registra el uso de sesiones con los hooks activos; un transcript de más de 50 MB no se cuenta. Un modelo sin precio no suma coste; si otros modelos sí lo tienen, el total se marca como parcial.
- **Plan**: solo hay datos con suscripción Pro, Max o Ultra y tras la primera respuesta de una sesión. El último estado vive en memoria (se pierde al reiniciar el servidor y no caduca). La única vía documentada es la statusline. Tras reiniciarse una ventana (`resetsAt` pasado), se muestra «Reiniciado, esperando datos» hasta el siguiente estado.
- **Hook**: nunca emite `error`. Los eventos `error` solo llegan desde el mock o desde un `POST` manual.
- **Sufijo de 4 caracteres**: dos instancias del mismo tipo con los mismos últimos 4 alfanuméricos se fusionan en un único agente.
- **Nombres**: el roster tiene 3 nombres por tipo de subagente y 1 para `pm-main` (CLAUDE). Cuando se agotan, se generan «BRUNO2», «BRUNO3»… (poco legibles). El resumen (Hito 4) usa los nombres de rol de `friendlyName`, no los nombres fijos; el log, las tarjetas y el detalle usan `AgentName`.
- **Oficina, capacidad**: puestos por zona: PM 1, Ingeniería 6, QA 4, Docs 4. Los agentes que no caben se cuentan como «+N» en la zona. La sala tiene 10 puntos: si está llena, el agente que debería ir allí se queda en su puesto y se muestra «+N» en la sala.
- **Zoom**: es un transform CSS sobre el canvas; no añade detalle a la resolución lógica. El paneo solo está disponible con zoom > 1.
- **Escalado**: el escalado entero se calcula en px CSS. Con un DPR no entero (125–150 %) los píxeles pueden verse desiguales.
- **Reconexión**: al recibir un snapshot, el cliente reinicia `lastSeen` de todos los agentes, así que la poda del cliente cuenta desde ese momento.
- **URL del WS**: fija en código (`ws://localhost:3001/ws` y `ws://localhost:3001/console`); el cliente no tiene variable de entorno para cambiarlas.
- **Resumen**: «N tareas terminadas» cuenta agentes en `done` (`counts.done`), no tareas reales. Un mismo agente cuenta una vez.
- **Canvas**: `pm-main` (CLAUDE) ocupa el único puesto de PM. Su bocadillo de consola se dibuja donde esté (puesto, sala o caminando).
- **task-cli**: CLI y servidor no usan bloqueo de archivo. Dos escrituras simultáneas pueden perder un cambio.

---

## Verificación

Comandos actuales (desde la raíz del repo):

```bash
cd server && npm test                # node --test test/ (event-flow, usage-flow, plan-flow, console)
cd server && npm start               # puente en PORT (3001 por defecto)
cd server && npm run start:console   # igual, con la consola activa (127.0.0.1; ejecuta herramientas locales)
cd client && npm test                # node --test src/ (tests puros: canvas, lounge, office, agentNames, cámara, consoleStore, consoleAsk, mock...)
cd client && npm run build           # vite build
cd client && npm run dev             # servidor de desarrollo de Vite
cd client && npm run preview         # sirve el build
node --test .claude/hooks/           # telemetry.test.js, usage.test.js, statusline.test.js
node --test sandbox/task-cli/        # parse, cli y server de task-cli
```

Prueba manual de extremo a extremo: `npm start` en `server/` + `npm run dev` en `client/`. «Simular jornada» anima las zonas y la sala de descanso, y la consola usa su mock. Con una tarea real en Claude Code que delegue en `dev-alpha`, el personaje aparece en la sala y camina a Ingeniería; al terminar, vuelve a la sala. Para la consola en vivo, usa `npm run start:console` y abre `http://localhost:5173`.

Para enviar un evento a mano (en PowerShell usa `curl.exe`):

```bash
curl -s -X POST http://localhost:3001/event -H "Content-Type: application/json" -d '{"agentId":"dev-alpha#test","department":"engineering","status":"working","task":"prueba"}'
```
