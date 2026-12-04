'use strict';
/** POST JSON con timeout. Nunca rechaza ni lanza: resuelve siempre (errores silenciados). */
const http = require('node:http');

function post(url, body, timeoutMs) {
  return new Promise((resolve) => {
    try {
      const payload = JSON.stringify(body);
      const req = http.request(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
          timeout: timeoutMs,
        },
        (res) => {
          res.resume();
          res.on('end', resolve);
        },
      );
      req.on('timeout', () => req.destroy());
      req.on('error', resolve);
      req.end(payload);
    } catch {
      resolve();
    }
  });
}

module.exports = { post };
