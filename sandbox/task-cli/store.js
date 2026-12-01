'use strict';

const fs = require('fs');
const path = require('path');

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
  return data;
}

function save(tasks) {
  const file = getFile();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(tasks, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function addTask(title) {
  if (typeof title !== 'string' || title.trim() === '') {
    throw fail('INVALID', 'El título debe ser un string no vacío');
  }
  const tasks = load();
  const id = tasks.reduce((max, t) => (t.id > max ? t.id : max), 0) + 1;
  const task = { id, title: title.trim(), done: false, createdAt: new Date().toISOString() };
  tasks.push(task);
  save(tasks);
  return task;
}

function listTasks() {
  return load();
}

function completeTask(id) {
  let n;
  if (typeof id === 'number') n = id;
  else if (typeof id === 'string' && /^\s*\d+\s*$/.test(id)) n = Number(id);
  else n = NaN;
  if (!Number.isInteger(n) || n < 1) {
    throw fail('INVALID', `Id inválido: ${String(id)}`);
  }
  const tasks = load();
  const task = tasks.find((t) => t.id === n);
  if (!task) throw fail('NOT_FOUND', `No existe la tarea con id ${n}`);
  task.done = true;
  save(tasks);
  return task;
}

module.exports = { addTask, listTasks, completeTask };
