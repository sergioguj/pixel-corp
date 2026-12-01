#!/usr/bin/env node
'use strict';

const store = require('./store');

const USAGE = `Uso:
  node cli.js add <título...>   Añade una tarea (entiende fechas, #etiquetas y !prioridad)
                                Ej: add "Llamar a Ana mañana a las 10 #trabajo !alta"
  node cli.js list [--json]     Lista las tareas
  node cli.js today [--json]    Tareas pendientes vencidas o de hoy
  node cli.js done <id>         Marca una tarea como completada
  node cli.js undo <id>         Reabre una tarea completada
  node cli.js rm <id>           Elimina una tarea
  node cli.js tag <etiqueta>    Lista las tareas con esa etiqueta
  node cli.js help              Muestra esta ayuda

Sintaxis del título:
  #etiqueta  !alta / !!  !baja
  hoy, mañana, pasado mañana, lunes..domingo, en N días/semanas, dd/mm[/aaaa]
  HH:mm, a las H`;

function printUsage(out) {
  out.log(USAGE);
}

const pad = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function formatDue(dueAt, now) {
  const [date, time] = dueAt.split('T');
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  let label;
  if (date === dateKey(now)) label = 'hoy';
  else if (date === dateKey(tomorrow)) label = 'mañana';
  else {
    const [y, m, d] = date.split('-');
    label = Number(y) === now.getFullYear() ? `${d}/${m}` : `${d}/${m}/${y}`;
  }
  return time ? `${label} ${time}` : label;
}

/** Partes descriptivas de una tarea: vencimiento, etiquetas, prioridad. */
function details(task, now = new Date()) {
  const parts = [];
  if (task.dueAt) parts.push(formatDue(task.dueAt, now));
  for (const t of task.tags) parts.push(`#${t}`);
  if (task.priority === 'high') parts.push('alta');
  else if (task.priority === 'low') parts.push('baja');
  return parts;
}

function line(task) {
  const base = `[${task.done ? 'x' : ' '}] #${task.id} ${task.title}`;
  const parts = details(task);
  return parts.length ? `${base} · ${parts.join(' · ')}` : base;
}

function printTasks(tasks, emptyMsg, json) {
  if (json) {
    console.log(JSON.stringify(tasks, null, 2));
    return;
  }
  if (tasks.length === 0) {
    console.log(emptyMsg);
    return;
  }
  for (const task of tasks) console.log(line(task));
}

function splitFlags(args) {
  const json = args.includes('--json');
  return { json, rest: args.filter((a) => a !== '--json') };
}

function requireId(args, cmd) {
  if (args.length === 0) {
    throw new Error(`Falta el id de la tarea. Uso: node cli.js ${cmd} <id>`);
  }
  const raw = args[0];
  return /^\d+$/.test(raw) ? Number(raw) : raw;
}

function cmdAdd(args) {
  const task = store.addTask(args.join(' '));
  const parts = details(task);
  console.log(`Añadida #${task.id}: ${[task.title, ...parts].join(' · ')}`);
}

function cmdList(args) {
  const { json } = splitFlags(args);
  printTasks(store.listTasks() || [], 'No hay tareas.', json);
}

function cmdToday(args) {
  const { json } = splitFlags(args);
  const today = dateKey(new Date());
  const tasks = store.listTasks().filter((t) => !t.done && t.dueAt && t.dueAt.slice(0, 10) <= today);
  printTasks(tasks, 'No hay tareas para hoy.', json);
}

function cmdDone(args) {
  const task = store.completeTask(requireId(args, 'done'));
  console.log(`Completada #${task.id}: ${task.title}`);
}

function cmdUndo(args) {
  const task = store.reopenTask(requireId(args, 'undo'));
  console.log(`Reabierta #${task.id}: ${task.title}`);
}

function cmdRm(args) {
  const task = store.removeTask(requireId(args, 'rm'));
  console.log(`Eliminada #${task.id}: ${task.title}`);
}

function cmdTag(args) {
  if (args.length === 0) throw new Error('Falta la etiqueta. Uso: node cli.js tag <etiqueta>');
  const tag = args[0].replace(/^#/, '').toLowerCase();
  printTasks(store.listTasks().filter((t) => t.tags.includes(tag)), `No hay tareas con la etiqueta #${tag}.`, false);
}

const COMMANDS = {
  add: cmdAdd,
  list: cmdList,
  today: cmdToday,
  done: cmdDone,
  undo: cmdUndo,
  rm: cmdRm,
  tag: cmdTag,
};

/**
 * Punto de entrada de la CLI.
 * @param {string[]} argv Argumentos sin `node` ni la ruta del script.
 * @returns {Promise<number>} Código de salida.
 */
async function main(argv) {
  const [command, ...args] = argv;

  if (command === undefined || command === 'help') {
    printUsage(console);
    return 0;
  }

  const handler = Object.prototype.hasOwnProperty.call(COMMANDS, command)
    ? COMMANDS[command]
    : null;

  if (!handler) {
    console.error(`Comando desconocido: ${command}`);
    printUsage(console);
    return 1;
  }

  try {
    await handler(args);
    return 0;
  } catch (err) {
    console.error(`Error: ${err && err.message ? err.message : err}`);
    return 1;
  }
}

module.exports = { main };

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
