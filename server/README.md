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

Abre `http://localhost:5173`. El botón de simulación de la cabecera reproduce un día de ejemplo con eventos locales, sin servidor ni tokens.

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

## Consola de prompts

Dock inferior con estilo de cuadro de diálogo retro para escribir prompts a Claude Code, cambiar el modo de permisos y aprobar o denegar herramientas (SÍ/NO). Está desactivada por defecto.

### Activarla

```powershell
cd server
npm run start:console
```

Equivale a `$env:CONSOLE_ENABLED="1"; npm start`. Variables opcionales:

- `CONSOLE_ORIGINS`: orígenes adicionales permitidos, separados por comas (p. ej. `http://localhost:5174`). Por defecto solo `localhost:5173` y `127.0.0.1:5173`.
- `CLAUDE_PATH`: ruta al ejecutable `claude` instalado, para reutilizar su login.

Con la consola activa el servidor escucha solo en `127.0.0.1`. Si no está activada, la consola muestra "desactivada" y no admite comandos. En modo simulación del cliente funciona un mock que no consume tokens.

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
- `Enter` envía; `Shift+Enter` añade una línea.
- `Shift+Tab` cambia el modo de permisos.
- `Esc` cierra el menú abierto; en una petición de permiso equivale a NO.
- `■ Parar` interrumpe el turno en curso (visible mientras CLAUDE trabaja).
- `Nueva` inicia una conversación nueva.

### Arquitectura

- El cliente se conecta a `ws://localhost:3001/console`. El servidor solo acepta el upgrade si el `Origin` está permitido (en otro caso, 403).
- Un único cliente controla la consola: el primero conectado. Los demás reciben los mensajes en modo solo lectura.
- `server/src/consoleSession.js` mantiene una sesión con `@anthropic-ai/claude-agent-sdk`, con `cwd` en la raíz del repositorio. Así se cargan los hooks del proyecto.
- La telemetría de la oficina sigue llegando por los hooks, igual que sin la consola.

### Seguridad y coste

- La consola ejecuta herramientas en tu máquina, con tus permisos de usuario.
- Solo acepta orígenes locales y escucha en `127.0.0.1`.
- Una petición de permiso sin respuesta se deniega a los 5 minutos.
- Cada prompt consume tokens de tu cuenta de Claude.
