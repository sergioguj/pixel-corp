// Arranque multiplataforma con la consola activada (sin cross-env).
process.env.CONSOLE_ENABLED = '1';
await import('./index.js');
