# Pixel Corp

Oficina virtual en pixel art que muestra en tiempo real la actividad de los subagentes de Claude Code, agrupados por departamento.

Este README cubre el arranque del servidor y del cliente, el contrato de eventos y la consola de prompts. La documentación del sandbox está en `sandbox/task-cli/README.md`.

## Arranque

### Servidor de telemetría

```powershell
cd server
npm install
npm start
```

Escucha en `http://localhost:3001` (WebSocket en `/ws`). Variables opcionales: `PORT`, `AGENT_STALE_MS`, `AGENT_TTL_MS`.

### Cliente

```powershell
cd client
npm install
npm run dev
```

Abre `http://localhost:5173`. El botón de simulación de la cabecera reproduce un día de ejemplo con eventos locales, sin servidor ni tokens. La pestaña «Uso» muestra los límites del plan (ver «Plan (límites de uso)»).

### Verificación

```powershell
cd server; npm test
cd client; npm test; npm run build
```

Los hooks se prueban con `node --test .claude/hooks/` y el sandbox con `node --test sandbox/task-cli/`.

## Contrato de eventos

Todos los eventos enviados a `POST /event` y por WebSocket tienen este formato:

```json
{ "agentId": "dev-beta#be82", "department": "engineering", "status": "working", "task": "Refactor de parser", "timestamp": 1767312000000 }
```

- `agentId`: string no vacío (`<tipo>#<sufijo>` para subagentes).
- `department`: `pm` | `engineering` | `qa` | `docs`.
- `status`: `idle` | `working` | `reviewing` | `done` | `error`.
- `task`: string.
- `timestamp`: número finito; si falta, el servidor usa la hora actual.

`POST /event` responde `202` si el evento es válido y `400` con la lista de errores si no. El cuerpo admite como máximo 16 kB. Los eventos se envían desde los hooks de `.claude/settings.json`, no desde los prompts de los subagentes.

Ejemplo de prueba manual:

```powershell
curl.exe -X POST http://localhost:3001/event -H "Content-Type: application/json" -d "{\"agentId\":\"qa-1#a1\",\"department\":\"qa\",\"status\":\"working\",\"task\":\"Pruebas\"}"
```

## Uso de tokens

`POST /usage` recibe el consumo acumulado de un agente por modelo. Lo envían los hooks `SubagentStop` y `Stop` (`.claude/hooks/usage.js`), no los prompts de los subagentes. Es un canal aparte: el contrato de eventos no cambia.

Cuerpo JSON:

```json
{ "agentId": "dev-alpha#ab12", "department": "engineering", "sessionId": "s1", "model": "claude-sonnet-5-5", "input": 1200, "output": 3400, "cacheRead": 90000, "cacheWrite": 5000, "timestamp": 1767312000000 }
```

- `agentId`, `sessionId`, `model`: string no vacío.
- `department`: `pm` | `engineering` | `qa` | `docs`.
- `input`, `output`, `cacheRead`, `cacheWrite`: enteros >= 0 (tokens acumulados).
- `timestamp`: número finito; si falta, el servidor usa la hora actual.

**Idempotencia**: los valores son acumulados por `(sessionId, agentId, model)`. Un registro con la misma clave sustituye al anterior, no se suma. Reenviar el mismo dato no duplica el consumo.

**Respuestas**: `202 { ok: true }` si es válido (y se retransmite por WS). `400 { ok: false, errors }` si algún campo no es válido o el JSON está malformado. `413` si el cuerpo supera 16 kB (mismo límite que `/event`).

**Almacenamiento**: solo en memoria, con un máximo de 1000 registros. Al superarlo se expulsa el registro actualizado hace más tiempo. No se poda con los agentes y se pierde al reiniciar el servidor.

**WebSocket `/ws`**:
- Al conectar, el snapshot incluye `usage`: `{ "type": "snapshot", "agents": [...], "usage": [...] }`.
- Cada registro aceptado se envía como `{ "type": "usage", "record": { ... } }`.

Ejemplo de prueba manual:

```powershell
curl.exe -X POST http://localhost:3001/usage -H "Content-Type: application/json" -d "{\"agentId\":\"qa-1#a1\",\"department\":\"qa\",\"sessionId\":\"s1\",\"model\":\"claude-haiku-5-5\",\"input\":100,\"output\":50,\"cacheRead\":1000,\"cacheWrite\":200}"
```

**Hook**: `.claude/hooks/telemetry.js` envía los registros a `PIXEL_CORP_USAGE_URL` (opcional). Por defecto es la URL de `PIXEL_CORP_TELEMETRY_URL` con `/event` sustituido por `/usage` (`http://127.0.0.1:3001/usage`). `SubagentStop` lee `agent_transcript_path`; `Stop` lee `transcript_path` del PM, excluyendo las entradas de subagentes (que ya cuentan en su propio `SubagentStop`). El hook cuenta una vez cada `message.id` (gana la última entrada), genera un registro por modelo e ignora transcripts de más de 50 MB.

El coste en USD no lo calcula el servidor: el cliente lo estima con `client/src/state/pricing.js`.

## Plan (límites de uso)

La pestaña «Uso» del panel muestra la ventana de 5 h y la semanal de la suscripción, con porcentaje y hora de reinicio, igual que `/usage` de Claude Code. Los datos llegan por `POST /plan` desde la statusline de Claude Code.

### POST /plan

```json
{ "fiveHour": { "usedPercentage": 86, "resetsAt": 1767312000 }, "sevenDay": { "usedPercentage": 47, "resetsAt": 1767700000 }, "timestamp": 1767312000000 }
```

- `fiveHour` y `sevenDay`: objeto o `null`. Al menos uno debe ser no nulo.
- `usedPercentage`: número finito >= 0.
- `resetsAt`: número finito > 0, epoch en **segundos**.
- `timestamp`: número finito en milisegundos. Si falta, el servidor usa la hora actual.
- Las claves extra se descartan.

Respuestas: `202 { "ok": true }` si el cuerpo es válido y `400 { "ok": false, "errors": [...] }` si no. El servidor guarda solo el último estado, en memoria. Un estado con `timestamp` anterior al guardado se ignora (también responde 202). Cada estado aceptado se difunde por `/ws` como `{ "type": "plan", "plan": {...} }`, y el `snapshot` inicial incluye `plan` (o `null`).

Ejemplo de prueba manual:

```powershell
curl.exe -X POST http://localhost:3001/plan -H "Content-Type: application/json" -d "{\"fiveHour\":{\"usedPercentage\":86,\"resetsAt\":1767312000},\"sevenDay\":null,\"timestamp\":1767312000000}"
```

### Statusline

`.claude/settings.json` define la clave `statusLine`, que ejecuta `.claude/hooks/statusline.js`. Al ejecutarse, imprime una línea corta (p. ej. `Opus · 5h 23% · 7d 41%`) y, si Claude Code envía `rate_limits`, hace `POST` del plan a `/plan` con timeout de 300 ms. Siempre sale con código 0 y no escribe en stderr, así que si el servidor no está en marcha Claude Code no se ve afectado.

URL de destino, por orden de prioridad:

1. `PIXEL_CORP_PLAN_URL`: URL completa de `/plan`.
2. `PIXEL_CORP_TELEMETRY_URL` con `/event` sustituido por `/plan`.
3. `http://127.0.0.1:3001/plan` (por defecto).

Limitaciones:

- Solo hay datos con suscripción (Pro, Max o Ultra) y tras la primera respuesta de una sesión.
- Si una ventana ya ha reiniciado (`resetsAt` pasado), la pestaña muestra «Reiniciado, esperando datos» hasta recibir el siguiente estado.
- El estado vive en memoria: se pierde al reiniciar el servidor.

## Consola de prompts

Dock inferior con estilo de cuadro de diálogo retro para escribir prompts a Claude Code. CLAUDE responde en el diálogo, pide permiso para usar herramientas, hace preguntas y propone planes, y se puede cambiar el modo de permisos. Está desactivada por defecto.

### Activarla

```powershell
cd server
npm run start:console
```

Equivale a `$env:CONSOLE_ENABLED="1"; npm start`. Variables opcionales:

- `CONSOLE_ORIGINS`: orígenes adicionales permitidos, separados por comas (p. ej. `http://localhost:5174`). Por defecto solo `localhost:5173` y `127.0.0.1:5173`.
- `CLAUDE_PATH`: ruta al ejecutable `claude` instalado, para reutilizar su login.

Con la consola activa el servidor escucha solo en `127.0.0.1`. Si no está activada, la consola muestra "desactivada" y no admite comandos. En modo simulación del cliente funciona un mock que no consume tokens.

### Diálogo

- **Texto en streaming**: la respuesta se escribe letra a letra mientras llega. El texto final sustituye al acumulado.
- **Cola de diálogo**: cada mensaje de CLAUDE o del sistema es un beat que se muestra en orden. Un prompt nuevo descarta los beats pendientes del turno anterior.
- **Avance**: `Enter` con el campo vacío pasa página o beat; fuera del campo también `Espacio` y `→`. Mantener `Enter` o `Espacio` acelera la escritura. `Esc` salta al último mensaje.
- **Avance automático**: con la página completa y algo detrás, pasa sola a los 10 s. Una barra bajo el texto muestra la cuenta atrás. Se pausa con el ratón encima o mientras hay una petición pendiente.
- **Markdown**: el diálogo muestra texto plano y resume los bloques de código (`[código: 12 líneas · ver historial]`). El historial (`▲ Ampliar`) muestra el markdown completo.
- **Herramientas**: cada herramienta se narra, p. ej. `▸ CLAUDE está pasando los tests…` en el historial y `Leyendo App.jsx…` en la línea de estado sobre el campo. Al terminar bien el turno aparece `✔ Turno completado` unos segundos.

### Peticiones

- **Permiso**: se pregunta en lenguaje natural ("Quiero ejecutar `npm test`. ¿Me dejas?") con un menú SÍ/NO. El cursor cae en NO.
- **Preguntas**: se muestran como menú. Selección única: `Enter` elige. Selección múltiple: `Espacio` marca y `Enter` confirma. "Otro…" permite escribir una respuesta libre. Con varias preguntas se responden en orden (1/3, 2/3…). `Esc` pide confirmar la cancelación, que deniega la pregunta.
- **Plan**: CLAUDE pregunta si lo ejecuta y muestra el plan. Puedes aprobarlo eligiendo el modo de ejecución (EDITAR, MANUAL o AUTO, que pasa a ser el modo actual) o pedir cambios con un comentario opcional.
- **Caducidad**: sin respuesta en 5 minutos, la petición se deniega.

### Memoria y conversación

- **MEMORIA**: barra con el contexto usado frente al máximo de la ventana del modelo. Verde por debajo del 50 %, amarilla entre el 50 y el 70 %, roja por encima del 70 %. Solo aparece si el servidor conoce el máximo.
- Al pasar del 70 %, CLAUDE propone compactar con un menú SÍ/NO. Lo propone una vez por cada cruce del umbral.
- **Compactar**: envía `/compact` para resumir lo hablado y liberar memoria sin perder el hilo de la tarea. Si la sesión no lo admite, el servidor responde con un error. No está disponible mientras CLAUDE trabaja.
- **Nueva misión**: empieza una conversación limpia, sin historial ni memoria previa. Úsalo para una feature nueva.

### Oficina

CLAUDE (agente `pm` llamado CLAUDE) muestra un bocadillo con la primera frase de lo que dice o con la herramienta en curso. Al terminar cada turno correcto da un salto, suelta confeti y muestra un ✔ durante unos 2 s.

### Modos de permisos

| Modo | Comportamiento |
|------|----------------|
| MANUAL | Pregunta antes de usar cada herramienta (por defecto). |
| EDITAR | Acepta ediciones de archivos y pregunta por lo demás. |
| PLAN | Solo analiza y propone, sin tocar nada. |
| AUTO | Usa las herramientas sin preguntar. |

Los modos `bypassPermissions` y `dontAsk` no se exponen. La preferencia de modo se guarda en el navegador.

### Atajos

- `` ` `` muestra u oculta el dock (si el foco no está en un campo de texto).
- `Enter` envía; `Shift+Enter` añade una línea. Con el campo vacío, pasa el diálogo.
- `Espacio` y `→` pasan el diálogo (fuera de campos y menús).
- `Shift+Tab` cambia el modo de permisos.
- `Esc` cierra el menú abierto; con el menú de permiso enfocado equivale a NO; en una pregunta pide confirmar la cancelación; fuera de menús salta al último mensaje.
- `■ Parar` interrumpe el turno en curso (visible mientras CLAUDE trabaja).
- `Compactar` y `Nueva misión` están en la barra de la consola (ver "Memoria y conversación").

### Arquitectura

- El cliente se conecta a `ws://localhost:3001/console`. El servidor solo acepta el upgrade si el `Origin` está permitido (en otro caso, 403).
- Un único cliente controla la consola: el primero conectado. Los demás reciben los mensajes en modo solo lectura.
- `server/src/consoleSession.js` mantiene una sesión con `@anthropic-ai/claude-agent-sdk`, con `cwd` en la raíz del repositorio. Así se cargan los hooks del proyecto.
- Mensajes del servidor: `hello` (incluye `role: 'active' | 'readonly'`), `role` (al promover este cliente a activo), `busy`, `context`, `sayStart`/`sayDelta`/`say` (texto), `tool`, `ask`, `question`, `planReview`, `askResolved`, `mode`, `turnEnd` y `error`. Los de cliente: `prompt`, `mode`, `interrupt`, `permission`, `answer`, `planDecision`, `compact` y `reset`.
- El cambio de modo se confirma con el eco `{ "type": "mode", "mode": ... }` del servidor. Si el cambio falla, el servidor responde `error` y a continuación `mode` con el modo vigente, para que el cliente se resincronice. Si falla al aprobar un plan con modo, el plan no se ejecuta: se deniega y Claude vuelve a pedir aprobación. El cliente solo guarda la preferencia al recibir ese eco.
- La telemetría de la oficina sigue llegando por los hooks, igual que sin la consola.

### Seguridad y coste

- La consola ejecuta herramientas en tu máquina, con tus permisos de usuario.
- Solo acepta orígenes locales y escucha en `127.0.0.1`.
- Una petición de permiso, pregunta o plan sin respuesta se deniega a los 5 minutos.
- Cada prompt consume tokens de tu cuenta de Claude.
