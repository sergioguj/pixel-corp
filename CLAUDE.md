# Pixel Corp — Simulador de Empresa con Subagentes

Oficina virtual en estilo pixel art que monitoriza en tiempo real la actividad de subagentes de Claude Code divididos por departamentos.

## Stack y Estructura
- `server/`: Puente de telemetría en Node.js (Express + `ws`) en el puerto `3001`. Recibe eventos vía `POST /event`, uso de tokens vía `POST /usage` y límites del plan vía `POST /plan` (desde la statusline), y los retransmite por WebSocket. Consola de prompts opcional (`npm run start:console`, WS `/console`, Agent SDK; ver `server/README.md`).
- `client/`: Interfaz web en React + Vite + HTML5 Canvas (`image-rendering: pixelated`). Oficina con zoom y paneo (1–4×), sala de descanso para los agentes en idle y nombres fijos por tipo (CLAUDE, ALBA, BRUNO…). Panel con pestañas «Oficina», «Tokens» (consumo y coste estimado) y «Uso» (límites del plan). Incluye un modo de simulación (*mock*) para probar animaciones sin gastar tokens, y el dock de la consola de prompts (con mock propio en simulación). Tests puros con `npm test`.
- `.claude/agents/`: Definición de subagentes por departamento: `dev-alpha` (sonnet), `dev-beta` (haiku), `qa-1` (haiku), `review-1` (opus, revisión de código en busca de fallos, solo lectura), `docs-1` (haiku); `pm-main` es el orquestador principal. Cada instancia de subagente tiene su agentId `<tipo>#<sufijo>` (p. ej. `dev-beta#be82`).
- `.claude/settings.json`: Hooks que ejecutan `.claude/hooks/telemetry.js`, que envía eventos HTTP al servidor de telemetría de forma determinista (test: `node --test .claude/hooks/`). La clave `statusLine` ejecuta `.claude/hooks/statusline.js`, que envía `POST /plan` (no es un hook).
- `sandbox/task-cli/`: App de tareas independiente (Node sin dependencias, con CLI, API y GUI). Ver su `README.md`.

## Contrato de Eventos (JSON)
Todos los eventos enviados a `POST /event` y por WebSocket deben seguir este formato:
`{ "agentId": string, "department": "pm" | "engineering" | "qa" | "docs", "status": "idle" | "working" | "reviewing" | "done" | "error", "task": string, "timestamp": number }`

El uso de tokens va por `POST /usage` y los límites del plan por `POST /plan` (`{ fiveHour, sevenDay, timestamp }`): son canales aparte y el contrato de eventos no cambia. Ver `server/README.md`.

## Convenciones
- Código modular y sin dependencias innecesarias (evitar librerías pesadas si HTML5 Canvas nativo resuelve el problema).
- La telemetría hacia el servidor **siempre** se gestiona mediante Hooks (o la `statusLine`, para el plan) en `.claude/settings.json`, nunca pidiéndole al subagente en su prompt que haga peticiones HTTP.
- Cada cambio debe quedar listo para commits atómicos y limpios.

## Verificación Obligatoria
Antes de dar por terminada cualquier tarea, ejecuta y valida:
- **Servidor:** `cd server && npm test` (o script de prueba que valide `POST /event` -> recepción en WebSocket).
- **Cliente:** `cd client && npm test` y `cd client && npm run build` sin errores de compilación ni warnings críticos.
- **Hooks** (si se toca `.claude/hooks/`): `node --test .claude/hooks/` (incluye `statusline.test.js`).
- **Sandbox** (si se toca `sandbox/task-cli/`): `node --test sandbox/task-cli/`.

## Reglas de Orquestación
- Al recibir una tarea de desarrollo de producto, divide el trabajo y delega en los subagentes de `.claude/agents/` según su departamento.
- Al delegar en paralelo, fija primero el contrato (APIs y firmas) y asigna archivos disjuntos a cada subagente.
- QA nunca escribe en datos reales: usa `TASKS_FILE` o directorios temporales, y no mata procesos ajenos.
- La rama principal es `master`: cada feature va en su propia rama y PR.
- Mantén las respuestas concisas y reporta qué comandos de verificación pasaron.
