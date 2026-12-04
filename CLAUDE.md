# Pixel Corp — Simulador de Empresa con Subagentes

Oficina virtual en estilo pixel art que monitoriza en tiempo real la actividad de subagentes de Claude Code divididos por departamentos.

## Stack y Estructura
- `server/`: Puente de telemetría en Node.js (Express + `ws`) en el puerto `3001`. Recibe eventos vía `POST /event` y los retransmite por WebSocket.
- `client/`: Interfaz web en React + Vite + HTML5 Canvas (`image-rendering: pixelated`). Incluye un modo de simulación (*mock*) para probar animaciones sin gastar tokens.
- `.claude/agents/`: Definición de subagentes por departamento (`dev-alpha`, `dev-beta`, `qa-1`, `docs-1`); `pm-main` es el orquestador principal.
- `.claude/settings.json`: Hooks que ejecutan `.claude/hooks/telemetry.js`, que envía eventos HTTP al servidor de telemetría de forma determinista (test: `node --test .claude/hooks/`).

## Contrato de Eventos (JSON)
Todos los eventos enviados a `POST /event` y por WebSocket deben seguir este formato:
`{ "agentId": string, "department": "pm" | "engineering" | "qa" | "docs", "status": "idle" | "working" | "reviewing" | "done" | "error", "task": string, "timestamp": number }`

## Convenciones
- Código modular y sin dependencias innecesarias (evitar librerías pesadas si HTML5 Canvas nativo resuelve el problema).
- La telemetría hacia el servidor **siempre** se gestiona mediante Hooks en `.claude/settings.json`, nunca pidiéndole al subagente en su prompt que haga peticiones HTTP.
- Cada cambio debe quedar listo para commits atómicos y limpios.

## Verificación Obligatoria
Antes de dar por terminada cualquier tarea, ejecuta y valida:
- **Servidor:** `cd server && npm test` (o script de prueba que valide `POST /event` -> recepción en WebSocket).
- **Cliente:** `cd client && npm run build` sin errores de compilación ni warnings críticos.

## Reglas de Orquestación
- Al recibir una tarea de desarrollo de producto, divide el trabajo y delega en los subagentes de `.claude/agents/` según su departamento.
- Mantén las respuestas concisas y reporta qué comandos de verificación pasaron.