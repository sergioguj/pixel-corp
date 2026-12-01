'use strict';

const fs = require('fs');
const path = require('path');
const { parseTask } = require('./public/parse.js');

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function getFile() {
  return process.env.TASKS_FILE || path.join(__dirname, 'tasks.json');
}

function load() {
  const file = getFile();
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
  if (raw.trim() === '') return [];
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw fail('CORRUPT', `El archivo de tareas está corrupto (JSON inválido): ${file}`);
  }
  if (!Array.isArray(data)) {
    throw fail('CORRUPT', `El archivo de tareas está corrupto (se esperaba un array): ${file}`);
  }
  data.forEach((t, i) => {
    const valid =
      typeof t === 'object' && t !== null &&
      Number.isInteger(t.id) && t.id > 0 &&
      typeof t.title === 'string' &&
      typeof t.done === 'boolean';
    if (!valid) {
      throw fail('CORRUPT', `El archivo de tareas está corrupto (tarea inválida en la posición ${i}): ${file}`);
    }
  });
  return data.map(normalize);
}

function save(tasks) {
  const file = getFile();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(tasks, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

const MAX_TITLE = 200;
const PRIORITIES = ['low', 'normal', 'high'];
const DUE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;
const TAG_RE = /^[\p{L}\p{N}_-]+$/u;

function isValidDue(v) {
  const m = typeof v === 'string' ? DUE_RE.exec(v) : null;
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return false;
  return m[4] === undefined || (Number(m[4]) < 24 && Number(m[5]) < 60);
}

function cleanTags(tags, strict) {
  if (!Array.isArray(tags)) {
    if (strict) throw fail('INVALID', 'tags debe ser un array de strings');
    return [];
  }
  const out = [];
  for (const raw of tags) {
    const t = typeof raw === 'string' ? raw.trim().replace(/^#/, '').toLowerCase() : '';
    if (!TAG_RE.test(t)) {
      if (strict) throw fail('INVALID', `Etiqueta inválida: ${JSON.stringify(raw)}`);
      continue;
    }
    if (!out.includes(t)) out.push(t);
  }
  return out;
}

/** Rellena los campos nuevos de tareas antiguas (compatibilidad hacia atrás). */
function normalize(t) {
  return {
    id: t.id,
    title: t.title,
    done: t.done,
    createdAt: t.createdAt,
    completedAt: t.done && typeof t.completedAt === 'string' ? t.completedAt : null,
    dueAt: isValidDue(t.dueAt) ? t.dueAt : null,
    tags: cleanTags(t.tags, false),
    priority: PRIORITIES.includes(t.priority) ? t.priority : 'normal',
  };
}

function parseId(id) {
  let n;
  if (typeof id === 'number') n = id;
  else if (typeof id === 'string' && /^\s*\d+\s*$/.test(id)) n = Number(id);
  else n = NaN;
  if (!Number.isInteger(n) || n < 1) {
    throw fail('INVALID', `Id inválido: ${String(id)}`);
  }
  return n;
}

function checkDue(v) {
  if (v !== null && !isValidDue(v)) {
    throw fail('INVALID', 'dueAt debe ser null, "YYYY-MM-DD" o "YYYY-MM-DDTHH:mm"');
  }
  return v;
}

function checkPriority(v) {
  if (!PRIORITIES.includes(v)) throw fail('INVALID', 'priority debe ser low, normal o high');
  return v;
}

function checkTitle(v) {
  if (typeof v !== 'string' || v.trim() === '') {
    throw fail('INVALID', 'El título debe ser un string no vacío');
  }
  const t = v.trim();
  if (t.length > MAX_TITLE) {
    throw fail('INVALID', `El título no puede superar ${MAX_TITLE} caracteres`);
  }
  return t;
}

/**
 * Crea una tarea. `input` es un string o { title, dueAt?, tags?, priority? }.
 * El título se parsea; los campos explícitos tienen prioridad sobre lo parseado.
 */
function addTask(input) {
  const spec = typeof input === 'string' ? { title: input } : input;
  if (typeof spec !== 'object' || spec === null || typeof spec.title !== 'string') {
    throw fail('INVALID', 'El título debe ser un string no vacío');
  }
  if (spec.parse !== undefined && typeof spec.parse !== 'boolean') {
    throw fail('INVALID', 'parse debe ser booleano');
  }
  const parsed = spec.parse === false
    ? { title: spec.title, dueAt: null, tags: [], priority: 'normal' }
    : parseTask(spec.title, spec.now instanceof Date ? spec.now : new Date());
  const title = checkTitle(parsed.title);
  const dueAt = spec.dueAt !== undefined ? checkDue(spec.dueAt) : parsed.dueAt;
  const tags = spec.tags !== undefined ? cleanTags(spec.tags, true) : parsed.tags;
  const priority = spec.priority !== undefined ? checkPriority(spec.priority) : parsed.priority;
  const tasks = load();
  const id = tasks.reduce((max, t) => (t.id > max ? t.id : max), 0) + 1;
  const task = {
    id, title, done: false, createdAt: new Date().toISOString(),
    completedAt: null, dueAt, tags, priority,
  };
  tasks.push(task);
  save(tasks);
  return task;
}

function listTasks() {
  return load();
}

/** PATCH parcial: valida todo antes de tocar el archivo. */
function updateTask(id, patch) {
  const n = parseId(id);
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
    throw fail('INVALID', 'El body debe ser un objeto JSON');
  }
  const changes = {};
  if (patch.title !== undefined) changes.title = checkTitle(patch.title);
  if (patch.done !== undefined) {
    if (typeof patch.done !== 'boolean') throw fail('INVALID', 'done debe ser booleano');
    changes.done = patch.done;
  }
  if (patch.dueAt !== undefined) changes.dueAt = checkDue(patch.dueAt);
  if (patch.tags !== undefined) changes.tags = cleanTags(patch.tags, true);
  if (patch.priority !== undefined) changes.priority = checkPriority(patch.priority);
  if (Object.keys(changes).length === 0) throw fail('INVALID', 'No hay campos que actualizar');

  const tasks = load();
  const task = tasks.find((t) => t.id === n);
  if (!task) throw fail('NOT_FOUND', `No existe la tarea con id ${n}`);
  if (changes.done === true && !task.done) task.completedAt = new Date().toISOString();
  if (changes.done === false) task.completedAt = null;
  Object.assign(task, changes);
  save(tasks);
  return task;
}

function completeTask(id) {
  return updateTask(id, { done: true });
}

function reopenTask(id) {
  return updateTask(id, { done: false });
}

function removeTask(id) {
  const n = parseId(id);
  const tasks = load();
  const idx = tasks.findIndex((t) => t.id === n);
  if (idx === -1) throw fail('NOT_FOUND', `No existe la tarea con id ${n}`);
  const [removed] = tasks.splice(idx, 1);
  save(tasks);
  return removed;
}

module.exports = {
  addTask, listTasks, completeTask, reopenTask, updateTask, removeTask, parseId, getFile,
};
