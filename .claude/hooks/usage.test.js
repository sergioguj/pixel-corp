'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sumTranscript, readTranscript, buildUsageRecords } = require('./usage');

const line = (o) => JSON.stringify(o);
const asst = (id, model, usage, extra = {}) =>
  line({ type: 'assistant', ...extra, message: { id, model, usage } });

test('sumTranscript: dedupe por message.id (gana la última) y agrupa por modelo', () => {
  const text = [
    asst('m1', 'opus', { input_tokens: 1, output_tokens: 1 }),
    asst('m1', 'opus', { input_tokens: 5, output_tokens: 7, cache_read_input_tokens: 2, cache_creation_input_tokens: 3 }),
    asst('m2', 'haiku', { input_tokens: 4, output_tokens: 6 }),
    asst('m3', 'opus', { input_tokens: 10, output_tokens: 0 }),
  ].join('\n');
  assert.deepEqual(sumTranscript(text), {
    opus: { input: 15, output: 7, cacheRead: 2, cacheWrite: 3 },
    haiku: { input: 4, output: 6, cacheRead: 0, cacheWrite: 0 },
  });
});

test('sumTranscript: ignora <synthetic>, líneas corruptas y entradas no assistant', () => {
  const text = [
    'no es json',
    '',
    line({ type: 'user', message: { usage: { input_tokens: 9 } } }),
    asst('s', '<synthetic>', { input_tokens: 9 }),
    asst('x', 'opus', { input_tokens: 1 }),
  ].join('\n');
  assert.deepEqual(sumTranscript(text), { opus: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 } });
});

test('sumTranscript: skipSidechain y entradas sin id', () => {
  const text = [
    asst('a', 'opus', { input_tokens: 1 }, { isSidechain: true }),
    asst(undefined, 'opus', { input_tokens: 2 }),
    asst(undefined, 'opus', { input_tokens: 3 }),
  ].join('\n');
  assert.equal(sumTranscript(text, { skipSidechain: true }).opus.input, 5);
  assert.equal(sumTranscript(text).opus.input, 6);
});

test('readTranscript: devuelve "" si falta o excede maxBytes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-'));
  const file = path.join(dir, 't.jsonl');
  fs.writeFileSync(file, 'hola');
  try {
    assert.equal(readTranscript(file), 'hola');
    assert.equal(readTranscript(file, 2), '');
    assert.equal(readTranscript(path.join(dir, 'nada')), '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildUsageRecords: SubagentStop y Stop', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-'));
  const sub = path.join(dir, 'sub.jsonl');
  const main = path.join(dir, 'main.jsonl');
  fs.writeFileSync(sub, asst('a', 'haiku', { input_tokens: 3, output_tokens: 4 }));
  fs.writeFileSync(
    main,
    [asst('b', 'opus', { input_tokens: 1 }), asst('c', 'opus', { input_tokens: 50 }, { isSidechain: true })].join('\n'),
  );
  try {
    const subRecs = buildUsageRecords(
      { hook_event_name: 'SubagentStop', session_id: 's1', agent_type: 'dev-beta', agent_id: 'abc-be82', agent_transcript_path: sub },
      42,
    );
    assert.deepEqual(subRecs, [
      { agentId: 'dev-beta#be82', department: 'engineering', sessionId: 's1', model: 'haiku', input: 3, output: 4, cacheRead: 0, cacheWrite: 0, timestamp: 42 },
    ]);
    const pmRecs = buildUsageRecords({ hook_event_name: 'Stop', session_id: 's1', transcript_path: main }, 7);
    assert.equal(pmRecs.length, 1);
    assert.equal(pmRecs[0].agentId, 'pm-main');
    assert.equal(pmRecs[0].department, 'pm');
    assert.equal(pmRecs[0].input, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildUsageRecords: [] sin session_id, ruta, agente conocido o hook relevante', () => {
  assert.deepEqual(buildUsageRecords(null), []);
  assert.deepEqual(buildUsageRecords({ hook_event_name: 'Stop', transcript_path: 'x' }), []);
  assert.deepEqual(buildUsageRecords({ hook_event_name: 'Stop', session_id: 's' }), []);
  assert.deepEqual(
    buildUsageRecords({ hook_event_name: 'SubagentStop', session_id: 's', agent_type: 'otro', agent_transcript_path: 'x' }),
    [],
  );
  assert.deepEqual(buildUsageRecords({ hook_event_name: 'PreToolUse', session_id: 's', transcript_path: 'x' }), []);
  assert.deepEqual(buildUsageRecords({ hook_event_name: 'Stop', session_id: 's', transcript_path: '/no/existe' }), []);
});
