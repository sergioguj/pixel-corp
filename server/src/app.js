import http from 'node:http';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { validateEvent } from './contract.js';

/**
 * Crea el puente de telemetría (HTTP + WebSocket en /ws).
 * Usa `port: 0` en tests para obtener un puerto libre.
 * @returns {Promise<{ app, httpServer, wss, port: number, close: () => Promise<void> }>}
 */
export function createServer({ port = 3001 } = {}) {
  const agents = new Map(); // agentId -> último evento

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
    agents.set(result.event.agentId, result.event);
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
    socket.send(JSON.stringify({ type: 'snapshot', agents: [...agents.values()] }));
  });

  function broadcast(message) {
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(message);
    }
  }

  function close() {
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
