import { createServer } from './app.js';

const port = Number(process.env.PORT ?? 3001);
const server = await createServer({
  port,
  ...(process.env.AGENT_STALE_MS ? { agentStaleMs: Number(process.env.AGENT_STALE_MS) } : {}),
  ...(process.env.AGENT_TTL_MS ? { agentTtlMs: Number(process.env.AGENT_TTL_MS) } : {}),
});

console.log(`[pixel-corp] telemetría en http://localhost:${server.port} (WS: /ws)`);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await server.close();
    process.exit(0);
  });
}
