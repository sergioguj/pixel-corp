import http from 'node:http';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { validateEvent } from './contract.js';

/**
 * Crea el puente de telemetría (HTTP + WebSocket en /ws).
 * Usa `port: 0` en tests para obtener un puerto libre.
 * @returns {Promise<{ app, httpServer, wss, port: number, close: () => Promise<void> }>}
 */
export const DEFAULT_AGENT_TTL_MS = 10 * 60 * 1000;
export const DEFAULT_AGENT_STALE_MS = 30 * 60 * 1000;
const PRUNE_INTERVAL_MS = 60_000;
const PRUNABLE_STATUS = new Set(['done', 'idle']);

export function createServer({ port = 3001, agentTtlMs = DEFAULT_AGENT_TTL_MS, agentStaleMs = DEFAULT_AGENT_STALE_MS } = {}) {
  // agentId -> { event, receivedAt }; receivedAt = hora de recepción del servidor.
  const agents = new Map();

  /**
   * Nunca poda pm. Elimina done/idle con más de agentTtlMs sin eventos y, como red de
   * seguridad ante fantasmas (p. ej. Ctrl+C sin SubagentStop), cualquier estado con más
   * de agentStaleMs sin eventos. Se mide con receivedAt (hora del servidor).
   */
  function pruneAgents(now = Date.now()) {
    for (const [id, { event, receivedAt }] of agents) {
      if (event.department === 'pm') continue;
      const limit = PRUNABLE_STATUS.has(event.status) ? Math.min(agentTtlMs, agentStaleMs) : agentStaleMs;
      if (now - receivedAt > limit) agents.delete(id);
    }
  }

  const pruneTimer = setInterval(pruneAgents, PRUNE_INTERVAL_MS);
  pruneTimer.unref();

  const app = express();

  // CORS mínimo para que el cliente Vite pueda hacer POST en desarrollo.
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.use(express.json({ limit: '16kb' }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, clients: wss.clients.size });
  });

  app.post('/event', (req, res) => {
    const result = validateEvent(req.body);
    if (!result.ok) {
      return res.status(400).json({ ok: false, errors: result.errors });
    }
    agents.set(result.event.agentId, { event: result.event, receivedAt: Date.now() });
    broadcast(JSON.stringify(result.event));
    res.status(202).json({ ok: true });
  });

  // JSON malformado o cuerpo demasiado grande -> 400/413 en JSON.
  app.use((err, _req, res, _next) => {
    const status = err.status ?? err.statusCode ?? 500;
    res.status(status).json({ ok: false, errors: [err.message] });
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (socket) => {
    pruneAgents();
    socket.send(JSON.stringify({ type: 'snapshot', agents: [...agents.values()].map((a) => a.event) }));
  });

  function broadcast(message) {
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(message);
    }
  }

  function close() {
    clearInterval(pruneTimer);
    for (const client of wss.clients) client.terminate();
    return new Promise((resolve, reject) => {
      wss.close(() => {
        httpServer.close((err) => (err ? reject(err) : resolve()));
      });
    });
  }

  return new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, () => {
      httpServer.off('error', reject);
      resolve({ app, httpServer, wss, port: httpServer.address().port, close });
    });
  });
}
