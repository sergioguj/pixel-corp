# SPEC.md — Pixel Corp

## Contexto
Pixel Corp es una oficina virtual en pixel art que muestra en tiempo real la actividad de los subagentes de Claude Code, agrupados por departamento. El sistema se compone de cinco hitos entregados. El único acoplamiento entre ellos es el **contrato de eventos** de `CLAUDE.md`:

```json
{ "agentId": "string", "department": "pm|engineering|qa|docs",
  "status": "idle|working|reviewing|done|error", "task": "string", "timestamp": 1733000000000 }
```

El repo incluye además `sandbox/task-cli/`, una app de tareas independiente (ver el anexo). Este documento describe el estado actual del código y es la referencia viva del proyecto.

---

## Hito 1 — Servidor puente (`server/`)

**Dependencias:** `express` ^5.3.0, `ws` ^8.23.1. Tests con `node:test` + `fetch` nativo (Node ≥ 18), sin Jest ni supertest.

**Archivos**
- `server/package.json`: `"type": "module"`, scripts `start` (`node src/index.js`) y `test` (`node --test test/`).
- `server/src/contract.js`: `validateEvent(obj)` → `{ ok: false, errors[] }` o `{ ok: true, event }`. Comprueba `agentId` (string no vacío), los enums `DEPARTMENTS` y `STATUSES`, `task` (string) y que `timestamp` sea finito. Si falta, usa `Date.now()`.
- `server/src/usageContract.js`: `validateUsage(obj)` → `{ ok: false, errors[] }` o `{ ok: true, record }`. Comprueba `agentId`, `sessionId` y `model` (strings no vacíos), `department`, los enteros >= 0 de `input`, `output`, `cacheRead` y `cacheWrite`, y `timestamp` (si falta, usa `Date.now()`).
- `server/src/app.js`: `createServer({ port = 3001, agentTtlMs, agentStaleMs, maxUsageRecords = 1000 })` → `Promise<{ app, httpServer, wss, port, close() }>`. Con `port: 0` obtiene un puerto libre (tests). Exporta `DEFAULT_AGENT_TTL_MS` (10 min) y `DEFAULT_AGENT_STALE_MS` (30 min).
  - `POST /event` (JSON, límite 16 kb): valida; responde `202 { ok: true }` y hace broadcast del evento a los clientes WS abiertos. Si no es válido, `400 { ok: false, errors }`. JSON malformado o cuerpo demasiado grande devuelven error en JSON con su código (400/413).
  - `POST /usage` (mismo límite de cuerpo): valida con `validateUsage`; responde `202` y hace broadcast de `{ type: "usage", record }`, o `400` si no es válido. Idempotente: el acumulado se guarda por `sessionId|agentId|model` y sustituye al anterior. Se mantienen como máximo `maxUsageRecords` (1000) y se expulsa el menos reciente.
  - `GET /health` → `{ ok: true, clients: n }`.
  - WS en la ruta `/ws`. Al conectar envía `{ type: "snapshot", agents: [...], usage: [...] }` con el último evento de cada `agentId` y el uso acumulado (Maps en memoria). Después, los eventos se envían en crudo y el uso como `{ type: "usage", record }`.
  - CORS a mano (`Access-Control-Allow-Origin: *`, métodos `GET, POST, OPTIONS`), sin dependencia `cors`.
- `server/src/index.js`: escucha en `PORT` (por defecto 3001). Las variables `AGENT_TTL_MS` y `AGENT_STALE_MS` sustituyen los valores por defecto de la poda. Cierra el servidor con SIGINT/SIGTERM.
- `server/test/event-flow.test.js`: snapshot vacío inicial; `POST` válido → 202 y broadcast exacto; `timestamp` ausente → rellenado; evento inválido → 400 sin broadcast; JSON malformado → 400; un cliente nuevo recibe el snapshot con los agentes; `GET /health`; dos tests de poda.
- `server/test/usage-flow.test.js`: `POST /usage` → 202 y broadcast `{ type: "usage", record }`; sustitución por clave en el snapshot; payloads inválidos → 400; `timestamp` ausente → rellenado; límite `maxUsageRecords` con expulsión del más antiguo.

**Poda** (`pruneAgents`): se ejecuta cada 60 s (timer `unref`) y al conectar un cliente WS. Nunca elimina `pm`. Mide con `receivedAt` (hora de recepción en el servidor, no el `timestamp` del evento):
- `done` / `idle`: se eliminan tras `min(agentTtlMs, agentStaleMs)` sin eventos (10 min por defecto).
- Cualquier otro estado (`working`, `reviewing`, `error`): se eliminan tras `agentStaleMs` (30 min por defecto). Es la red de seguridad frente a fantasmas, por ejemplo tras un Ctrl+C sin `SubagentStop`.

---

## Hito 2 — Cliente: oficina pixel art (`client/`)

**Dependencias:** `react` ^19.3.1 y `react-dom`; dev: `vite` ^8.4.0 y `@vitejs/plugin-react`. Sin librerías de sprites ni de estado: Canvas 2D nativo y reducers puros.

**Scripts** (`client/package.json`): `dev` (`vite`), `build` (`vite build`), `preview`, `test` (`node --test src/`).

**Archivos**
- `client/src/contract.js`: copia del validador del servidor (duplicada a propósito, para que los hitos sigan siendo independientes).
- `client/src/sources/wsSource.js`: `connectWs({ url, onEvent, onSnapshot, onUsage, onStatus })` → `close()`. Conecta a `ws://localhost:3001/ws` (`DEFAULT_WS_URL`, fija en código), distingue `snapshot` (con `usage`, si falta se entrega `[]`), `usage` y eventos, y reconecta con backoff: 500 ms, duplicando hasta 10 s.
- `client/src/sources/mockSource.js`: `simulateDay({ speed, onEvent, onUsage, onEnd })` → `cancel()`. Guion de 30 s (`DAY_DURATION_S`): PM `working` → dos devs `working` → QA `reviewing` → `dev-alpha` `error` y reintento → Docs → todos `done` → PM `idle`. Si hay `onUsage`, cada ~1,5 s emite el consumo acumulado simulado de los agentes activos (sesión `mock`, modelo por tipo).
- `client/src/state/usageStore.js`: reducers puros sobre `Map<sessionId|agentId|model, record>`: `applyUsage`, `applyUsageSnapshot` (sustituye el estado) y `aggregate(state, estimateCost)` → totales, `byDepartment` y `byAgent`, ordenados por tokens. `cost` es null si ningún modelo tiene precio; `costPartial` marca que algún modelo no lo tiene.
- `client/src/state/pricing.js`: tabla `PRICES` (USD por millón de tokens, editable) y `estimateCost(tokens, model)`. Coincide por prefijo de segmentos y gana la clave más larga. `cacheWrite` = 1,25 × input.
- `client/src/state/usageFormat.js`: formato de tokens y coste para la UI.
- `client/src/state/agentsStore.js`: reducers puros sobre `Map<agentId, { department, status, task, ts, since, lastSeen }>`:
  - `applyEvent(state, event, now)`: ignora eventos inválidos.
  - `applyEvents(state, events, now)`: fusiona (la usa el snapshot mientras hay simulación).
  - `applySnapshot(prev, events, now)`: sustituye el estado; conserva `since` si el estado no cambia.
  - `pruneStale(state, now, ttlMs, ghostMs)`: poda en el cliente (nunca `pm`).
- `client/src/agentId.js`: ver Hito 5.
- `client/src/canvas/`:
  - `palette.js`: 16 colores fijos y `DEPARTMENT_THEME` (suelo, rótulo y camisa por departamento).
  - `sprites.js`: personaje, escritorio, monitor, planta e iconos (`zzz`, check, `!`) como matrices de caracteres, rasterizados una vez y cacheados. Incluye la fuente 3×5. Sin archivos de imagen.
  - `office.js`: layout lógico de 320×180 en 4 zonas en cuadrícula 2×2 (PM | Ingeniería / QA | Docs), con 4 puestos por zona (`SEATS_PER_ZONE`). Los puestos se asignan en orden de llegada. Los agentes que no caben se cuentan como `overflow` y se muestran como «+N» en la zona.
  - `renderer.js`: `startRenderer(canvas, getAgents, getScale, getSelected)` → `stop()`, con bucle `requestAnimationFrame`. Animación según estado: `idle` (sentado, `zzz` y cabeza que se mueve), `working` (teclea y enciende el monitor), `reviewing` (monitor encendido y bocadillo con la tarea), `done` (check durante 4 s, salto y confeti), `error` (`!` parpadeante, chispas y humo).
- `client/src/App.jsx`: estado React (agentes, uso de tokens, log de 200 eventos, WS online/offline, escala, selección, toasts, pestaña del panel), escalado entero con `ResizeObserver` (descuenta `--bezel-chrome`), botón «Simular jornada» / «Detener simulación» y la composición de componentes del Hito 5.

---

## Hito 3 — Subagentes y Hooks (`.claude/`)

**Subagentes** (`.claude/agents/*.md`, frontmatter `name`, `description`, `tools`, `model`):

| Archivo | Departamento | Modelo | Herramientas |
|---|---|---|---|
| `dev-alpha.md` | engineering (backend, `server/`) | `sonnet` | Read, Write, Edit, Bash, Glob, Grep |
| `dev-beta.md` | engineering (frontend y utilidades, `client/`) | `haiku` | Read, Write, Edit, Bash, Glob, Grep |
| `qa-1.md` | qa (revisa y ejecuta, no edita) | `haiku` | Read, Bash, Glob, Grep |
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

El detalle de `PreToolUse` es `file_path`, `command`, `pattern`, `path` o `description` de `tool_input`, en ese orden. Si no hay ninguno, solo se muestra el nombre de la herramienta. Todo el texto se normaliza y se trunca a 120 caracteres.

- `.claude/hooks/telemetry.js` (sin dependencias): lee el JSON del hook por stdin, lo traduce con `buildEvent(input, now)` y hace `POST` a `PIXEL_CORP_TELEMETRY_URL` (por defecto `http://localhost:3001/event`) con timeout de 500 ms. Siempre termina con `exit 0` y sin salida. Exporta `buildEvent` y `AGENT_DEPARTMENTS`. Si `hook_event_name` no es uno de los anteriores, no emite nada.
- Mapa `AGENT_DEPARTMENTS`: `dev-alpha` → engineering, `dev-beta` → engineering, `qa-1` → qa, `docs-1` → docs. Cualquier otro `agent_type` (p. ej. `Explore`) no emite nada.
- `agentId`: `<agent_type>#<últimos 4 alfanuméricos de agent_id>` (p. ej. `dev-beta#be82`). Sin `agent_id`, se usa solo `agent_type`. El PM usa `pm-main`.
- `.claude/hooks/telemetry.test.js` (`node --test .claude/hooks/`): servidor HTTP falso y comprobación de cada hook; instancias paralelas con ids distintos; payload sin `agent_id`; agentes ajenos sin emisión; JSON inválido; servidor apagado (exit 0 en menos de 1 s); servidor que no responde (corte por timeout). Además valida cada evento con `validateEvent` del servidor.
- `.claude/hooks/usage.js` (sin dependencias, usa `shared.js` con `AGENT_DEPARTMENTS` e `instanceId`): `buildUsageRecords(input, now)` suma los tokens del transcript JSONL y devuelve un registro por modelo. `SubagentStop` lee `agent_transcript_path` (agentId de la instancia). `Stop` lee `transcript_path` y solo cuenta `pm-main`, excluyendo sidechains (los subagentes ya cuentan en su `SubagentStop`). Solo cuenta entradas `assistant` con `message.usage`, deduplicadas por `message.id` (gana la última), e ignora modelos vacíos o `<synthetic>`. Transcripts de más de 50 MB o ilegibles no producen registros.
- `telemetry.js` envía esos registros a `PIXEL_CORP_USAGE_URL` (por defecto, la de `PIXEL_CORP_TELEMETRY_URL` con `/event` → `/usage`). La consola de prompts no tiene canal de uso propio: su consumo llega por estos mismos hooks.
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
  - Resto: «Todo tranquilo: el equipo espera nuevas tareas.»
- `story`: frase con los agentes activos o con error (`<nombre> <predicado>.`) y el balance de la jornada (p. ej. «Ya hay 2 tareas terminadas y todo va bien, sin errores.»).
- `departments`: una entrada `{ dept, label, text }` por departamento con agentes, en orden PM, Ingeniería, QA, Documentación (`DEPT_LABEL`). Cada agente aparece como «<nombre> <predicado>», separados por «; ».
- `highlights`: errores, tareas terminadas y reintentos (un `working` tras un `error` del mismo agente). Máximo 4, los más recientes primero, con tiempo relativo natural (p. ej. «Hace un momento, el dev frontend terminó (...).»).
- `SummaryPanel`: ventana «Resumen» con titular, historia y una línea por departamento. La sección «Lo último» (`h3`) aparece solo si hay `highlights`. Tick de 1 s (`useNow`) para que los tiempos avancen.
- `summary.js` también exporta `relativeTime` («hace 5 s», formato corto), que `summarize` no usa.

**Helpers de lenguaje natural** (`client/src/state/narrate.js`, puro, sin DOM ni dependencias)
- `friendlyName(agentId, countByType)`: nombres amigables (`pm-main` → «el PM», `dev-alpha` → «el dev backend», `dev-beta` → «el dev frontend», `qa-1` → «QA», `docs-1` → «Docs»). Los tipos desconocidos usan su propio nombre. Si hay varias instancias del mismo tipo, añade el sufijo: «el dev frontend (be82)». Usa `splitAgentId`.
- `humanizeTask(task)`: traduce `"<Herramienta>: <detalle>"` del hook a gerundio.
  - `Edit`, `MultiEdit`, `Write` → «editando <archivo>»; `Read` → «leyendo <archivo>»; `Grep` → «buscando «…»»; `Glob` → «buscando archivos»; `Agent`/`Task` → «delegando: …»; `WebFetch`/`WebSearch` → «consultando la web»; `TodoWrite` → «organizando tareas».
  - `Bash` se clasifica por segmentos (separados por `&&`, `||`, `;` o `|`): tests → «pasando los tests»; build → «compilando»; `git commit` → «guardando cambios»; otro `git` → «revisando el historial»; `curl` → «probando la API»; `npm install`/`ci` → «instalando dependencias»; resto → «ejecutando un comando».
  - Herramientas no listadas o texto libre: se devuelve el texto con inicial en minúscula, recortado a 60 caracteres, sin el prefijo `reintento:`.
  - Las tareas genéricas («Iniciando tarea», «Tarea completada») se descartan con `isGenericTask`.
- `joinList(items)`: «A», «A y B», «A, B y C». Ignora elementos vacíos.
- `relativeTimeNatural(timestamp, now)`: «hace un momento» (< 10 s), «hace N segundos», «hace 1 minuto», «hace N minutos», «hace 1 hora», «hace N horas».
- Exporta también `capitalize`.

**Bocadillos** (`client/src/canvas/bubble.js`). Solo se muestran en `working` y `reviewing`.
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
- `decor.js`: decoración estática por zona: pizarra (PM), rack (Ingeniería), tablero de bugs (QA) y estantería (Docs).
- `particles.js`: `createParticles(capacity)` con typed arrays y sin asignaciones por frame. Confeti al recibir `done` poco después de la transición; chispas y humo en `error`. `MAX_PARTICLES = 240`.
- `anchors.js`: geometría (`STATION`, `ZONE_ANCHORS`, `DECOR`).
- Selección: clic en el canvas o en la tarjeta de la lista. Corchetes amarillos parpadeantes y una flecha sobre el bocadillo. Esc deselecciona, y la selección se limpia si el agente desaparece.
- Pausa del bucle cuando `document.hidden`. Con `prefers-reduced-motion` se desactivan saltos y bobs, se ralentizan parpadeos y nubes, y los códigos de pantalla y los iconos de error quedan fijos.

**Contrato canvas ↔ App**
- `pickAgent(agents, x, y, scale = 1)` → `agentId | null`. Coordenadas lógicas 320×180. Son pickables el personaje, el escritorio, el monitor, la etiqueta y el bocadillo. Si hay solapamiento, gana el último dibujado.
- `startRenderer(canvas, getAgents, getScale, getSelected)` → `stop()`. App pasa funciones que leen refs, no estado de React, para no re-renderizar en cada frame.

**Identidad y etiquetas**
- `client/src/agentId.js`: `splitAgentId(id)` → `{ type, suffix }`, partiendo por el **último** `#`. Es la regla única de parseo.
- `client/src/canvas/label.js`: `shortLabel(agentId, maxChars = 8)` la usa (`dev-beta#be82` → `bet be82`).
- `client/src/components/AgentName.jsx`: la usa para mostrar el tipo y el sufijo en tono tenue.

**DOM** (`client/src/components/`)
- `Header.jsx`: marca, KPIs (Activos, Completadas, Errores), reloj (`Clock`), indicador WS online/offline, botón «CRT on/off» y botón de simulación.
- `DayProgress.jsx`: barra de jornada con hasta 20 segmentos según `done/total`. Solo cuenta agentes no-pm.
- `Stage.jsx`: canvas dentro de un marco CRT. El overlay de scanlines no captura el puntero.
- `AgentList.jsx` / `AgentCard.jsx`: tarjetas con avatar (iniciales), nombre, `StatusBadge`, tarea y `StateTimer` (tiempo en estado con barra de tope 5 min).
- `AgentDetail.jsx`: departamento, estado, tarea, tiempo en estado y las últimas 5 tareas distintas del log (`recentTasks`).
- `ActivityLog.jsx`: log con chips de filtro por departamento. Agrupa eventos consecutivos del mismo agente, resalta errores y muestra el origen (`ws` o `mock`).
- `Toasts.jsx`: avisos de error (`role="alert"`) y «¡Sprint cerrado!» al pasar todos los agentes no-pm a `done`. Se cierran a los 5 s y se muestran como máximo 4.
- `PanelWindow.jsx`: contenedor de ventana estilo pixel.
- `PanelTabs.jsx`: pestañas WAI-ARIA del panel lateral, «Oficina» y «Tokens». Ambos paneles siguen montados (el inactivo va con `hidden`). Teclado: ←/→ con vuelta, Home/End. La pestaña se guarda en `localStorage`, clave `pixelcorp.panel.tab` (`office` | `tokens`, por defecto `office`), en `client/src/state/prefs.js`.
- `TokensPanel.jsx`: total de tokens y coste estimado (KPIs), desglose entrada/salida/caché, barras por departamento y lista por agente con sus modelos. Los costes parciales (algún modelo sin precio) se marcan con `*`. Muestra siempre la nota de que el coste es estimado y no refleja planes de suscripción.
- CRT: preferencia en `localStorage`, clave `pixelcorp.crt` (`'1'` / `'0'`, por defecto apagado). Lo gestiona `client/src/state/prefs.js`.
- `client/src/state/history.js`: utilidades puras (`initials`, `formatElapsed`, `elapsedFraction`, `formatClock`, `recentTasks`, `filterLog`, `markContinuations`, `isSprintDone`, `progressSegments`).
- App poda el store cada 30 s con `pruneStale`.

### Temporada navideña
- `client/src/canvas/season.js`: `getSeason(date)` devuelve `'christmas'` en diciembre (mes local) y `null` el resto del año. `resolveSeason(date, search)` admite los overrides `?season=christmas` y `?season=none`.
- `client/src/canvas/christmas.js` + sprites `TREE`, `GIFT_A`, `GIFT_B` y `SANTA_HAT` en `sprites.js`. Dibuja un árbol con luces en secuencia y estrella (sustituye a la planta en `PLANT_OFFSET`), regalos, una guirnalda en el borde superior de cada pared, nieve tras las ventanas con nieve en el alféizar y gorro de Papá Noel en los personajes (sigue el movimiento de la cabeza; no altera bocadillo, selección ni `pickAgent`).
- `buildBackground(season)` regenera el fondo si cambia la temporada, comprobándolo como mucho una vez por minuto. Con reduced-motion, luces fijas y nieve estática. Fuera de temporada, la oficina no cambia.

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

- **Servidor**: el estado de los agentes y el uso de tokens viven en memoria; al reiniciar se pierden. El uso se limita a 1000 registros.
- **Uso de tokens**: el coste en USD es una estimación con la tabla de `client/src/state/pricing.js` (precios de API de referencia, revisables a mano). No refleja planes de suscripción. Solo se registra el uso de sesiones con los hooks activos; un transcript de más de 50 MB no se cuenta. Un modelo sin precio no suma coste; si otros modelos sí lo tienen, el total se marca como parcial.
- **Hook**: nunca emite `error`. Los eventos `error` solo llegan desde el mock o desde un `POST` manual.
- **Sufijo de 4 caracteres**: dos instancias del mismo tipo con los mismos últimos 4 alfanuméricos se fusionan en un único agente.
- **Escalado**: el escalado entero se calcula en px CSS. Con un DPR no entero (125–150 %) los píxeles pueden verse desiguales.
- **Reconexión**: al recibir un snapshot, el cliente reinicia `lastSeen` de todos los agentes, así que la poda del cliente cuenta desde ese momento.
- **URL del WS**: fija en código (`ws://localhost:3001/ws`); el cliente no tiene variable de entorno para cambiarla.
- **Resumen**: «N tareas terminadas» cuenta agentes en `done` (`counts.done`), no tareas reales. Un mismo agente cuenta una vez.
- **Canvas**: con más de 4 agentes en un departamento, los extra no tienen puesto; la zona muestra «+N».
- **task-cli**: CLI y servidor no usan bloqueo de archivo. Dos escrituras simultáneas pueden perder un cambio.

---

## Verificación

Comandos actuales (desde la raíz del repo):

```bash
cd server && npm test          # node --test test/ (event-flow.test.js, usage-flow.test.js)
cd server && npm start         # puente en PORT (3001 por defecto)
cd client && npm test          # node --test src/ (tests puros)
cd client && npm run build     # vite build
cd client && npm run dev       # servidor de desarrollo de Vite
cd client && npm run preview   # sirve el build
node --test .claude/hooks/     # telemetry.test.js, usage.test.js
node --test sandbox/task-cli/  # parse, cli y server de task-cli
```

Prueba manual de extremo a extremo: `npm start` en `server/` + `npm run dev` en `client/`. «Simular jornada» anima las cuatro zonas. Con una tarea real en Claude Code que delegue en `dev-alpha`, el personaje aparece en Ingeniería.

Para enviar un evento a mano (en PowerShell usa `curl.exe`):

```bash
curl -s -X POST http://localhost:3001/event -H "Content-Type: application/json" -d '{"agentId":"dev-alpha#test","department":"engineering","status":"working","task":"prueba"}'
```
