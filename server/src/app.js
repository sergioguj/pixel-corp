import http from 'node:http';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { validateEvent } from './contract.js';
import { validateUsage } from './usageContract.js';
import { validatePlan } from './planContract.js';

/**
 * Crea el puente de telemetría (HTTP + WebSocket en /ws).
 * Usa `port: 0` en tests para obtener un puerto libre.
 * @returns {Promise<{ app, httpServer, wss, port: number, close: () => Promise<void> }>}
 */
export const DEFAULT_AGENT_TTL_MS = 10 * 60 * 1000;
export const DEFAULT_AGENT_STALE_MS = 30 * 60 * 1000;
const PRUNE_INTERVAL_MS = 60_000;
const PRUNABLE_STATUS = new Set(['done', 'idle']);

export const DEFAULT_CONSOLE_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

export function createServer({
  port = 3001,
  host,
  agentTtlMs = DEFAULT_AGENT_TTL_MS,
  agentStaleMs = DEFAULT_AGENT_STALE_MS,
  maxUsageRecords = 1000,
  consoleEnabled = false,
  consoleOrigins = DEFAULT_CONSOLE_ORIGINS,
  // ({ onMessage }) => sesión { handle(cmd), snapshot(), close() }; ver consoleSession.js
  consoleFactory,
} = {}) {
  if (consoleEnabled && typeof consoleFactory !== 'function') {
    throw new TypeError('consoleEnabled requiere consoleFactory');
  }
  // agentId -> { event, receivedAt }; receivedAt = hora de recepción del servidor.
  const agents = new Map();
  // `${sessionId}|${agentId}|${model}` -> registro de uso (acumulado; se sustituye, no se suma).
  const usage = new Map();
  // Último estado de límites del plan (varias sesiones informan de la misma cuenta).
  let plan = null;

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

  app.post('/usage', (req, res) => {
    const result = validateUsage(req.body);
    if (!result.ok) {
      return res.status(400).json({ ok: false, errors: result.errors });
    }
    const r = result.record;
    const key = `${r.sessionId}|${r.agentId}|${r.model}`;
    usage.delete(key); // re-insertar para que quede como el más reciente
    usage.set(key, r);
    while (usage.size > maxUsageRecords) usage.delete(usage.keys().next().value);
    broadcast(JSON.stringify({ type: 'usage', record: r }));
    res.status(202).json({ ok: true });
  });

  app.post('/plan', (req, res) => {
    const result = validatePlan(req.body);
    if (!result.ok) {
      return res.status(400).json({ ok: false, errors: result.errors });
    }
    // Un estado más antiguo que el guardado se ignora (202 igualmente).
    if (!plan || result.plan.timestamp >= plan.timestamp) {
      plan = result.plan;
      broadcast(JSON.stringify({ type: 'plan', plan }));
    }
    res.status(202).json({ ok: true });
  });

  // JSON malformado o cuerpo demasiado grande -> 400/413 en JSON.
  app.use((err, _req, res, _next) => {
    const status = err.status ?? err.statusCode ?? 500;
    res.status(status).json({ ok: false, errors: [err.message] });
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const consoleWss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  // Enrutado manual de upgrade por pathname. /console exige un Origin permitido (defensa
  // frente a páginas web ajenas que intenten hablar con la consola local); sin Origin se rechaza.
  httpServer.on('upgrade', (req, socket, head) => {
    let pathname;
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch {
      pathname = '';
    }
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    } else if (pathname === '/console') {
      if (!consoleOrigins.includes(req.headers.origin)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        socket.destroy();
        return;
      }
      consoleWss.handleUpgrade(req, socket, head, (ws) => consoleWss.emit('connection', ws, req));
    } else {
      socket.destroy();
    }
  });

  // Consola. Deshabilitada: se acepta la conexión (origen válido), se envía hello con
  // enabled:false y se mantiene abierta (evita bucles de reconexión del cliente); cualquier
  // comando recibe `error`. Habilitada: el primer cliente conectado es el activo; el resto
  // recibe los mensajes pero sus comandos devuelven error "solo lectura". Si el activo se va,
  // el siguiente (por orden de conexión) pasa a activo.
  // role por cliente: 'active' (el primero) | 'readonly'. Los errores de solo lectura van solo
  // al cliente que los provoca. Al irse el activo, el siguiente recibe {type:'role',role:'active'}.
  const consoleClients = []; // orden de conexión
  const sendTo = (ws, msg) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };
  const session = consoleEnabled
    ? consoleFactory({
        onMessage: (msg) => {
          for (const c of consoleClients) sendTo(c, msg);
        },
      })
    : null;

  consoleWss.on('connection', (ws) => {
    // Sin listener, un error del socket (p. ej. maxPayload excedido) sería excepción no capturada.
    ws.on('error', () => {}); // ws cierra con 1009 por sí mismo
    if (!session) {
      sendTo(ws, { type: 'hello', enabled: false, role: 'readonly', mode: 'manual', busy: false, sessionId: null, context: null, history: [] });
      ws.on('message', () => sendTo(ws, { type: 'error', message: 'Consola deshabilitada' }));
      return;
    }
    consoleClients.push(ws);
    sendTo(ws, { type: 'hello', enabled: true, role: consoleClients[0] === ws ? 'active' : 'readonly', ...session.snapshot() });
    ws.on('message', (data) => {
      if (consoleClients[0] !== ws) return sendTo(ws, { type: 'error', message: 'Modo solo lectura: otro cliente controla la consola' });
      let cmd;
      try {
        cmd = JSON.parse(data.toString());
      } catch {
        return sendTo(ws, { type: 'error', message: 'JSON inválido' });
      }
      Promise.resolve(session.handle(cmd)).catch((err) => sendTo(ws, { type: 'error', message: String(err?.message ?? err) }));
    });
    ws.on('close', () => {
      const i = consoleClients.indexOf(ws);
      if (i < 0) return;
      consoleClients.splice(i, 1);
      if (i === 0 && consoleClients[0]) sendTo(consoleClients[0], { type: 'role', role: 'active' });
    });
  });

  wss.on('connection', (socket) => {
    pruneAgents();
    socket.send(JSON.stringify({ type: 'snapshot', agents: [...agents.values()].map((a) => a.event), usage: [...usage.values()], plan }));
  });

  function broadcast(message) {
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(message);
    }
  }

  function close() {
    clearInterval(pruneTimer);
    session?.close();
    for (const client of wss.clients) client.terminate();
    for (const client of consoleWss.clients) client.terminate();
    return new Promise((resolve, reject) => {
      wss.close(() => {
        consoleWss.close(() => {
          httpServer.close((err) => (err ? reject(err) : resolve()));
        });
      });
    });
  }

  return new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    const onListening = () => {
      httpServer.off('error', reject);
      resolve({ app, httpServer, wss, consoleWss, port: httpServer.address().port, close });
    };
    if (host) httpServer.listen(port, host, onListening);
    else httpServer.listen(port, onListening);
  });
}
