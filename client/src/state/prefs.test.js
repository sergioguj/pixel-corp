import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  readCrtPref, writeCrtPref, CRT_KEY,
  readConsoleMode, writeConsoleMode, CONSOLE_MODE_KEY,
  readConsoleOpen, writeConsoleOpen,
} from './prefs.js';

const fakeStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    map,
  };
};

test('CRT por defecto apagado y persistente tras escribir', () => {
  const storage = fakeStorage();
  assert.equal(readCrtPref(storage), false);
  writeCrtPref(true, storage);
  assert.equal(storage.map.get(CRT_KEY), '1');
  assert.equal(readCrtPref(storage), true);
  writeCrtPref(false, storage);
  assert.equal(readCrtPref(storage), false);
});

test('sin storage o con storage que lanza no rompe', () => {
  assert.equal(readCrtPref(null), false);
  assert.doesNotThrow(() => writeCrtPref(true, null));
  const broken = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
  };
  assert.equal(readCrtPref(broken), false);
  assert.doesNotThrow(() => writeCrtPref(true, broken));
});

test('modo de la consola: por defecto manual, solo acepta modos válidos', () => {
  const storage = fakeStorage();
  assert.equal(readConsoleMode(storage), 'manual');
  writeConsoleMode('plan', storage);
  assert.equal(readConsoleMode(storage), 'plan');
  writeConsoleMode('bypassPermissions', storage);
  assert.equal(readConsoleMode(storage), 'plan');
  storage.setItem(CONSOLE_MODE_KEY, 'dontAsk');
  assert.equal(readConsoleMode(storage), 'manual');
});

test('plegado/ampliado de la consola: por defecto plegada', () => {
  const storage = fakeStorage();
  assert.equal(readConsoleOpen(storage), false);
  writeConsoleOpen(true, storage);
  assert.equal(readConsoleOpen(storage), true);
  assert.equal(readConsoleOpen(null), false);
  assert.doesNotThrow(() => writeConsoleOpen(true, null));
  assert.equal(readConsoleMode(null), 'manual');
});
