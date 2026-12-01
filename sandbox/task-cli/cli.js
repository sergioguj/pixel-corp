#!/usr/bin/env node
'use strict';

const store = require('./store');

const USAGE = `Uso:
  node cli.js add <título...>   Añade una tarea
  node cli.js list              Lista las tareas
  node cli.js done <id>         Marca una tarea como completada
  node cli.js help              Muestra esta ayuda`;

function printUsage(out) {
  out.log(USAGE);
}

function cmdAdd(args) {
  const title = args.join(' ');
  const task = store.addTask(title);
  console.log(`Añadida #${task.id}: ${task.title}`);
}

function cmdList() {
  const tasks = store.listTasks();
  if (!tasks || tasks.length === 0) {
    console.log('No hay tareas.');
    return;
  }
  for (const task of tasks) {
    console.log(`[${task.done ? 'x' : ' '}] #${task.id} ${task.title}`);
  }
}

function cmdDone(args) {
  if (args.length === 0) {
    throw new Error('Falta el id de la tarea. Uso: node cli.js done <id>');
  }
  const raw = args[0];
  const id = /^\d+$/.test(raw) ? Number(raw) : raw;
  const task = store.completeTask(id);
  console.log(`Completada #${task.id}: ${task.title}`);
}

const COMMANDS = {
  add: cmdAdd,
  list: cmdList,
  done: cmdDone,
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
