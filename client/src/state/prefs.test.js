import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCrtPref, writeCrtPref, CRT_KEY } from './prefs.js';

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
