'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const store = require('./store');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 10 * 1024;

const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function hostAllowed(req) {
  const host = String(req.headers.host || '').toLowerCase();
  const m = /^(localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?$/.exec(host);
  if (!m) return false;
  const addr = req.socket.localPort;
  return m[2] === undefined ? addr === 80 : Number(m[2]) === addr;
}

function isJson(req) {
  const ct = String(req.headers['content-type'] || '');
  return /^application\/json\s*(;.*)?$/i.test(ct.trim());
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data, extra) {
  const body = JSON.stringify(data);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-cache',
  }, extra));
  res.end(body);
}

function sendError(res, status, message, extra) {
  sendJson(res, status, { error: message }, extra);
}

function statusFor(err) {
  switch (err && err.code) {
    case 'INVALID': return 400;
    case 'NOT_FOUND': return 404;
    default: return 500;
  }
}

function handleStoreError(res, err) {
  const status = statusFor(err);
  if (status === 500) {
    console.error(err && err.message ? err.message : err);
    return sendError(res, 500, err && err.code === 'CORRUPT' ? 'El archivo de tareas está corrupto' : 'Error interno');
  }
  sendError(res, status, err.message);
}

function readBody(req, res, cb) {
  const declared = Number(req.headers['content-length']);
  const tooBig = () => sendError(res, 413, 'Body demasiado grande (máx. 10 KB)', { Connection: 'close' });
  if (declared > MAX_BODY) {
    tooBig();
    req.resume();
    return;
  }
  const chunks = [];
  let size = 0;
  let aborted = false;
  req.on('data', (chunk) => {
    if (aborted) return;
    size += chunk.length;
    if (size > MAX_BODY) {
      aborted = true;
      tooBig();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (!aborted) cb(Buffer.concat(chunks).toString('utf8'));
  });
  req.on('error', () => { aborted = true; });
}

function handleApi(req, res, pathname, ctx) {
  const notify = ctx.notify;
  const method = req.method;
  if (pathname === '/api/tasks') {
    if (method === 'GET') {
      try {
        return sendJson(res, 200, store.listTasks());
      } catch (err) {
        return handleStoreError(res, err);
      }
    }
    if (method === 'POST') {
      if (!isJson(req)) {
        req.resume();
        return sendError(res, 415, 'Content-Type debe ser application/json');
      }
      return readBody(req, res, (raw) => {
        let data;
        try {
          data = JSON.parse(raw);
        } catch (err) {
          return sendError(res, 400, 'JSON inválido en el body');
        }
        if (typeof data !== 'object' || data === null || Array.isArray(data)) {
          return sendError(res, 400, 'El body debe ser un objeto JSON');
        }
        try {
          const task = store.addTask(data);
          sendJson(res, 201, task);
          notify();
        } catch (err) {
          handleStoreError(res, err);
        }
      });
    }
    return sendError(res, 405, 'Método no permitido', { Allow: 'GET, POST' });
  }

  if (pathname === '/api/events') {
    if (method !== 'GET') return sendError(res, 405, 'Método no permitido', { Allow: 'GET' });
    return ctx.subscribe(req, res);
  }

  const one = /^\/api\/tasks\/([^/]*)$/.exec(pathname);
  if (one) {
    if (method !== 'PATCH' && method !== 'DELETE') {
      return sendError(res, 405, 'Método no permitido', { Allow: 'PATCH, DELETE' });
    }
    let id;
    try {
      id = store.parseId(decodeURIComponent(one[1]));
    } catch (err) {
      req.resume();
      return sendError(res, 400, `Id inválido: ${one[1]}`);
    }
    if (method === 'DELETE') {
      req.resume();
      try {
        store.removeTask(id);
      } catch (err) {
        return handleStoreError(res, err);
      }
      res.writeHead(204, { 'Cache-Control': 'no-cache' });
      res.end();
      notify();
      return;
    }
    if (!isJson(req)) {
      req.resume();
      return sendError(res, 415, 'Content-Type debe ser application/json');
    }
    return readBody(req, res, (raw) => {
      let data;
      try {
        data = JSON.parse(raw);
      } catch (err) {
        return sendError(res, 400, 'JSON inválido en el body');
      }
      try {
        const task = store.updateTask(id, data);
        sendJson(res, 200, task);
        notify();
      } catch (err) {
        handleStoreError(res, err);
      }
    });
  }

  const m = /^\/api\/tasks\/([^/]*)\/done$/.exec(pathname);
  if (m) {
    if (method !== 'POST') return sendError(res, 405, 'Método no permitido', { Allow: 'POST' });
    let id;
    try {
      id = decodeURIComponent(m[1]);
    } catch (err) {
      return sendError(res, 400, `Id inválido: ${m[1]}`);
    }
    req.resume();
    if (!isJson(req)) return sendError(res, 415, 'Content-Type debe ser application/json');
    try {
      const task = store.completeTask(id);
      sendJson(res, 200, task);
      notify();
      return;
    } catch (err) {
      return handleStoreError(res, err);
    }
  }
  return sendError(res, 404, 'Ruta no encontrada');
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendError(res, 405, 'Método no permitido', { Allow: 'GET, HEAD' });
  }
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch (err) {
    return sendError(res, 400, 'URL inválida');
  }
  if (rel.includes('\0')) return sendError(res, 400, 'URL inválida');
  if (rel === '/') rel = '/index.html';
  const file = path.resolve(PUBLIC_DIR, '.' + rel);
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) {
    return sendError(res, 403, 'Acceso denegado');
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return sendError(res, 404, 'No encontrado');
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
      ...(type.startsWith('text/html') ? { 'Content-Security-Policy': CSP } : {}),
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(file);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  });
}

const KEEPALIVE_MS = 25000;
const DEBOUNCE_MS = 100;

/** Hub de Server-Sent Events: difunde la lista de tareas cuando cambia (API o archivo externo). */
function createHub() {
  const clients = new Set();
  let watcher = null;
  let timer = null;

  function snapshot() {
    return JSON.stringify(store.listTasks());
  }

  function frame(json) {
    return `event: tasks\ndata: ${json}\n\n`;
  }

  function broadcast() {
    if (clients.size === 0) return;
    let json;
    try {
      json = snapshot();
    } catch (err) {
      return; // archivo a medias o corrupto: se reintenta en el siguiente cambio
    }
    for (const c of clients) {
      if (c.last === json) continue;
      c.last = json;
      c.res.write(frame(json));
    }
  }

  function startWatch() {
    if (watcher) return;
    const file = path.resolve(store.getFile());
    const base = path.basename(file);
    try {
      watcher = fs.watch(path.dirname(file), { persistent: false }, (evt, name) => {
        if (name && name.toString() !== base) return;
        clearTimeout(timer);
        timer = setTimeout(broadcast, DEBOUNCE_MS);
      });
      watcher.on('error', stopWatch);
    } catch (err) {
      watcher = null;
    }
  }

  function stopWatch() {
    clearTimeout(timer);
    if (watcher) watcher.close();
    watcher = null;
  }

  function remove(c) {
    clearInterval(c.ka);
    clients.delete(c);
    if (clients.size === 0) stopWatch();
  }

  function subscribe(req, res) {
    let json;
    try {
      json = snapshot();
    } catch (err) {
      return handleStoreError(res, err);
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(frame(json));
    const c = { res, last: json, ka: setInterval(() => res.write(': keep-alive\n\n'), KEEPALIVE_MS) };
    c.ka.unref();
    clients.add(c);
    startWatch();
    res.on('close', () => remove(c));
  }

  function closeAll() {
    for (const c of [...clients]) {
      remove(c);
      c.res.end();
    }
    stopWatch();
  }

  return { subscribe, notify: broadcast, closeAll };
}

function createServer() {
  const hub = createHub();
  const server = http.createServer((req, res) => {
    try {
      securityHeaders(res);
      if (!hostAllowed(req)) return sendError(res, 403, 'Host no permitido');
      const pathname = (req.url || '/').split('?')[0].split('#')[0];
      if (pathname === '/api' || pathname.startsWith('/api/')) return handleApi(req, res, pathname, hub);
      return serveStatic(req, res, pathname);
    } catch (err) {
      if (!res.headersSent) sendError(res, 500, 'Error interno');
      else res.destroy();
    }
  });
  const origClose = server.close;
  server.close = function close(...args) {
    hub.closeAll();
    return origClose.apply(this, args);
  };
  return server;
}

if (require.main === module) {
  const raw = process.env.PORT === undefined || process.env.PORT === '' ? '3002' : process.env.PORT;
  const port = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`PORT inválido: "${raw}". Debe ser un entero entre 0 y 65535.`);
    process.exit(1);
  }
  const server = createServer();
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`El puerto ${port} está en uso. Usa PORT=<otro puerto>.`);
    } else {
      console.error(`Error del servidor: ${err.message}`);
    }
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Task GUI en http://localhost:${server.address().port}`);
  });
}

module.exports = { createServer };
