import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  readCrtPref, writeCrtPref, CRT_KEY,
  readConsoleMode, writeConsoleMode, CONSOLE_MODE_KEY,
  readConsoleOpen, writeConsoleOpen,
  readPanelTab, writePanelTab, PANEL_TAB_KEY,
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

test('pestaña del panel: por defecto oficina, solo acepta pestañas válidas', () => {
  const storage = fakeStorage();
  assert.equal(readPanelTab(storage), 'office');
  writePanelTab('tokens', storage);
  assert.equal(storage.map.get(PANEL_TAB_KEY), 'tokens');
  assert.equal(readPanelTab(storage), 'tokens');
  writePanelTab('plan', storage);
  assert.equal(readPanelTab(storage), 'plan');
  writePanelTab('chat', storage);
  assert.equal(readPanelTab(storage), 'plan');
  storage.setItem(PANEL_TAB_KEY, 'otra');
  assert.equal(readPanelTab(storage), 'office');
  assert.equal(readPanelTab(null), 'office');
  assert.doesNotThrow(() => writePanelTab('tokens', null));
  const broken = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
  };
  assert.equal(readPanelTab(broken), 'office');
  assert.doesNotThrow(() => writePanelTab('tokens', broken));
});
