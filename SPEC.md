# SPEC.md — Pixel Corp

## Contexto
El repo solo contiene `CLAUDE.md` (proyecto nuevo). Hay que diseñar el sistema en 3 hitos **independientes**: cada uno se puede construir, probar y commitear sin depender de los otros. El único acoplamiento entre ellos es el **contrato de eventos** de `CLAUDE.md`:

```json
{ "agentId": "string", "department": "pm|engineering|qa|docs",
  "status": "idle|working|reviewing|done|error", "task": "string", "timestamp": 1733000000000 }
```

Este documento es la especificación de referencia; cada hito se entrega en un commit atómico.

---

## Hito 1 — Servidor puente (`server/`)

**Dependencias:** `express`, `ws`. Tests con `node:test` + `fetch` nativo (Node ≥ 18), sin Jest ni supertest.

**Archivos**
- `server/package.json`: `"type": "module"`, scripts `start` (`node src/index.js`) y `test` (`node --test`).
- `server/src/contract.js`: `validateEvent(obj)` → `{ ok, errors[] }`. Comprueba tipos, los enums y que `timestamp` sea un número finito. Si falta `timestamp`, el servidor lo rellena con `Date.now()`.
- `server/src/app.js`: `createServer({ port })` → `{ httpServer, wss, close() }`. Es una fábrica para poder usar el puerto `0` en los tests.
  - `POST /event` (JSON, límite 16kb): valida, responde `202 { ok: true }` y hace broadcast a todos los clientes WS abiertos. Si no es válido: `400 { ok:false, errors }`.
  - `GET /health` → `{ ok: true, clients: n }`.
  - WS en el mismo servidor HTTP (ruta `/ws`). Al conectar envía `{ type: "snapshot", agents: [...] }` con el último estado de cada `agentId` (un `Map` en memoria). Los eventos se envían en crudo, tal como dicta el contrato.
  - CORS mínimo a mano (sin la dependencia `cors`) para que el cliente Vite pueda hacer POST si hiciera falta.
- `server/src/index.js`: arranca en `PORT ?? 3001`.
- `server/test/event-flow.test.js`:
  1. Levanta el servidor en el puerto 0 y conecta un cliente `ws`.
  2. Recibe el `snapshot` inicial (vacío).
  3. Hace `POST /event` con un evento válido → 202, y el cliente WS recibe exactamente ese evento.
  4. Hace `POST` de un evento inválido (`department: "hr"`) → 400 y **no** llega nada por WS (espera corta).
  5. Un segundo cliente que conecta después recibe un snapshot que contiene el agente.
  6. Al final, `close()` lo cierra todo y el test no deja handles abiertos.

**Commit:** `feat(server): telemetry bridge with POST /event -> WebSocket broadcast`

---

## Hito 2 — Oficina pixel art (`client/`)

**Dependencias:** solo la plantilla `react` de Vite (React + Vite). Sin librerías de sprites ni de estado: Canvas 2D nativo.

**Arquitectura**
- `client/src/contract.js`: copia del validador (un archivo pequeño; se duplica a propósito para que los hitos sigan siendo independientes, sin crear un paquete compartido).
- `client/src/state/agentsStore.js`: reducer puro `applyEvent(state, event)` → `Map<agentId, {department, status, task, ts}>`. Lo usan tanto el WS como el mock.
- `client/src/sources/wsSource.js`: conecta a `ws://localhost:3001/ws`, procesa `snapshot` y eventos, y reconecta con backoff. Si no hay servidor, la UI muestra «offline» y sigue funcionando.
- `client/src/sources/mockSource.js`: `simulateDay({ speed })` es un guion temporizado de una jornada (~30 s) que emite eventos con el contrato real:
  PM `working` (planifica) → 2 devs `working` → QA `reviewing` → un dev `error` y luego `working` (reintento) → Docs `working` → todos `done` → PM `idle`. Devuelve `cancel()`.
- `client/src/canvas/`
  - `palette.js`: paleta fija de unos 16 colores.
  - `sprites.js`: sprites definidos como matrices de caracteres (por ejemplo, 16×16), rasterizados una vez a `OffscreenCanvas`. Incluye personaje (2 frames tecleando y 1 sentado), escritorio con monitor, planta, iconos de estado (`!` rojo, ✓ verde, lupa, `zzz`). Sin archivos de imagen.
  - `office.js`: layout lógico de 320×180 px, escalado ×N entero con `image-rendering: pixelated`. Son **4 zonas en cuadrícula 2×2** (PM, Ingeniería, QA, Docs), cada una con un suelo de color distinto, un rótulo y de 3 a 4 puestos. Cada `agentId` nuevo ocupa el siguiente puesto libre de su departamento.
  - `renderer.js`: bucle `requestAnimationFrame`. La animación depende del `status`: idle (sentado + `zzz`), working (alterna los frames de teclear y enciende el monitor), reviewing (lupa), done (✓ durante unos segundos), error (`!` parpadeando).
- `client/src/App.jsx`: canvas + barra con el botón **«Simular jornada»**, un indicador WS online/offline y un panel lateral con la lista de agentes (id, estado, tarea). En el canvas, el tooltip con la tarea es opcional.

**Commit:** `feat(client): pixel-art office with 4 zones and mock day simulation`

---

## Hito 3 — Subagentes y Hooks (`.claude/`)

**Subagentes** (`.claude/agents/*.md`, con frontmatter `name`, `description`, `tools`, `model`):

| Archivo | Departamento | Modelo | Herramientas |
|---|---|---|---|
| `dev-agent.md` | engineering | `sonnet` | Read, Edit, Write, Bash, Grep, Glob |
| `qa-agent.md` | qa | `haiku` | Read, Bash, Grep, Glob (ejecuta tests, no edita) |
| `docs-agent.md` | docs | `haiku` | Read, Edit, Write, Grep, Glob |

Los prompts **no** mencionan telemetría ni HTTP (regla de `CLAUDE.md`). El departamento `pm` es el propio agente orquestador principal.

**Hooks** (`.claude/settings.json`). Todos llaman a un único script Node multiplataforma: `node .claude/hooks/emit.js <evento>`.
- `.claude/hooks/emit.js`: lee el JSON del hook por stdin, lo traduce al contrato y hace `POST http://localhost:3001/event` con un timeout de unos 500 ms. **Siempre termina con `exit 0`** y sin salida, para no bloquear ni ensuciar la sesión si el servidor está apagado. Sin dependencias.
- Mapeo:

| Hook | Matcher | Evento emitido |
|---|---|---|
| `UserPromptSubmit` | — | `pm` / `working` / el prompt truncado |
| `PreToolUse` | `Task\|Agent` | departamento según `subagent_type` / `working` (para qa: `reviewing`) / `description` |
| `PostToolUse` | `Task\|Agent` | mismo agente / `done` |
| `SubagentStop` | — | respaldo: `done` si no llegó el PostToolUse |
| `Stop` | — | `pm` / `idle` |

- `agentId`: `${subagent_type}-${tool_use_id corto}`, para que dos devs en paralelo se vean como dos personajes. El PM usa `pm-${session_id corto}`.
- Mapa `subagent_type → department`: `dev-agent→engineering`, `qa-agent→qa`, `docs-agent→docs`, y cualquier otro → `engineering`.
- Al empezar este hito, confirmo con la documentación de Claude Code los nombres exactos de los campos del payload (`tool_input.subagent_type`, `tool_use_id`, si existe `SubagentStart`) y si hay un evento de fallo (`error`) disponible en esta versión.
- `.claude/hooks/emit.test.js` (`node --test`): le pasa payloads de ejemplo por stdin contra un servidor HTTP falso y comprueba el JSON que recibe. También comprueba que con el servidor caído termina con 0 en menos de 1 s.

**Commit:** `feat(agents): department subagents and telemetry hooks`

---

## Verificación
- **Hito 1:** `cd server && npm test` en verde.
- **Hito 2:** `cd client && npm run build` sin errores ni warnings. Prueba manual con `npm run dev` → «Simular jornada» anima las 4 zonas.
- **Hito 3:** `node --test .claude/hooks`. Después, de extremo a extremo: `npm start` en `server/` + `npm run dev` en `client/` + una tarea real en Claude Code que delegue en `dev-agent`. El personaje tiene que aparecer en Ingeniería.
- Un commit atómico por hito (más el de `SPEC.md`), en una rama de feature desde `master`.
