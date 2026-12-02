import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, DEFAULT_CONSOLE_ORIGINS } from './app.js';

const port = Number(process.env.PORT ?? 3001);
const consoleEnabled = process.env.CONSOLE_ENABLED === '1';
const extraOrigins = (process.env.CONSOLE_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);

let consoleFactory;
if (consoleEnabled) {
  const [{ query }, { createConsoleSession }] = await Promise.all([
    import('@anthropic-ai/claude-agent-sdk'),
    import('./consoleSession.js'),
  ]);
  // cwd de la sesión = raíz del repo (padre de server/), para cargar los hooks del proyecto.
  const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  consoleFactory = ({ onMessage }) =>
    createConsoleSession({
      query,
      cwd,
      onMessage,
      // Opcional: ruta al ejecutable `claude` instalado para reutilizar su login.
      pathToClaudeCodeExecutable: process.env.CLAUDE_PATH || undefined,
    });
}

const server = await createServer({
  port,
  // Con la consola activa solo se escucha en loopback.
  ...(consoleEnabled ? { host: '127.0.0.1' } : {}),
  consoleEnabled,
  consoleOrigins: [...DEFAULT_CONSOLE_ORIGINS, ...extraOrigins],
  consoleFactory,
  ...(process.env.AGENT_STALE_MS ? { agentStaleMs: Number(process.env.AGENT_STALE_MS) } : {}),
  ...(process.env.AGENT_TTL_MS ? { agentTtlMs: Number(process.env.AGENT_TTL_MS) } : {}),
});

console.log(`[pixel-corp] telemetría en http://localhost:${server.port} (WS: /ws)`);
if (consoleEnabled) console.log('[pixel-corp] CONSOLA ACTIVA en ws://127.0.0.1:' + server.port + '/console (ejecuta herramientas en esta máquina)');

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await server.close();
    process.exit(0);
  });
}
