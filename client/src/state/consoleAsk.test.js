import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyConsoleMessage,
  reduceConsole,
  initialConsoleState,
  currentDialog,
  askPhrase,
  currentQuestion,
  chooseOption,
  confirmPicked,
  answerOther,
  answerSummary,
  memoryPercent,
  memoryLevel,
  questionMenu,
  planAnswerLabel,
  OTHER_OPTION,
  QUESTION_FALLBACK,
} from './consoleStore.js';

const apply = (state, ...msgs) => msgs.reduce((s, m) => applyConsoleMessage(s, m), state);

const QUESTIONS = [
  {
    question: '¿Qué revisamos?',
    header: 'Alcance',
    multiSelect: false,
    options: [{ label: 'App', description: 'Solo la app' }, { label: 'Todo', description: 'El cliente entero' }],
  },
  {
    question: '¿Qué comprobamos?',
    header: 'Pruebas',
    multiSelect: true,
    options: [{ label: 'test' }, { label: 'build' }, { label: 'lint' }],
  },
];

test('askPhrase: frase natural por herramienta', () => {
  assert.equal(askPhrase('Bash', 'npm test'), 'Quiero ejecutar `npm test`. ¿Me dejas?');
  assert.equal(askPhrase('Edit', 'src/App.jsx'), 'Quiero modificar src/App.jsx. ¿Te parece bien?');
  assert.equal(askPhrase('Write', 'a.md'), 'Quiero modificar a.md. ¿Te parece bien?');
  assert.equal(askPhrase('Read', 'README.md'), '¿Puedo leer README.md?');
  assert.equal(askPhrase('WebFetch', 'https://x.test'), '¿Puedo consultar https://x.test?');
  assert.equal(askPhrase('Agent', 'revisar el reducer'), 'Quiero pedirle ayuda a un compañero: revisar el reducer. ¿Me dejas?');
  assert.equal(askPhrase('Task', ''), 'Quiero pedirle ayuda a un compañero. ¿Me dejas?');
  assert.equal(askPhrase('Glob', '**/*.js'), 'Quiero usar la herramienta Glob. ¿Me dejas?');
});

test('askPhrase: detail va como segunda línea y nunca aparece JSON ni "¿Permitir?"', () => {
  assert.equal(askPhrase('Bash', 'npm test', 'en client/'), 'Quiero ejecutar `npm test`. ¿Me dejas?\nen client/');
  const phrase = askPhrase('Bash', 'npm test');
  assert.ok(!phrase.includes('¿Permitir?'));
  assert.ok(!phrase.includes('{'));
});

test('question: el diálogo muestra el encabezado como rótulo y la pregunta como texto', () => {
  const state = apply(initialConsoleState(), { type: 'question', id: 5, questions: QUESTIONS });
  assert.equal(state.pendingAsk.kind, 'question');
  const dialog = currentDialog(state);
  assert.equal(dialog.text, '¿Qué revisamos?');
  assert.equal(dialog.tag, 'Alcance · 1/2');
  assert.equal(dialog.interactive, 'question');
  const menu = questionMenu(currentQuestion(state.pendingAsk));
  assert.equal(menu.at(-1).value, OTHER_OPTION);
  assert.equal(menu.at(-1).label, 'Otro…');
  assert.equal(menu[0].hint, 'Solo la app');
});

test('question: opción única responde y pasa a la siguiente sin cerrar la petición', () => {
  let state = apply(initialConsoleState(), { type: 'question', id: 5, questions: QUESTIONS });
  const step = chooseOption(state.pendingAsk, 'App');
  assert.equal(step.answers, null);
  state = reduceConsole(state, { type: '@askUpdate', ask: step.ask });
  assert.equal(currentQuestion(state.pendingAsk).question, '¿Qué comprobamos?');
  assert.equal(currentDialog(state).tag, 'Pruebas · 2/2');
  assert.equal(state.pendingAsk.id, 5);
});

test('question: multiselección marca/desmarca y confirmar une las etiquetas en orden de opciones', () => {
  let ask = { ...apply(initialConsoleState(), { type: 'question', id: 6, questions: QUESTIONS }).pendingAsk, step: 1 };
  assert.equal(confirmPicked(ask).answers, null, 'sin marcar no confirma');
  ask = chooseOption(ask, 'lint').ask;
  ask = chooseOption(ask, 'test').ask;
  ask = chooseOption(ask, 'lint').ask;
  assert.deepEqual(ask.picked, ['test']);
  ask = chooseOption(ask, 'build').ask;
  assert.deepEqual(confirmPicked(ask).answers, { '¿Qué comprobamos?': 'test, build' });
  ask = chooseOption({ ...ask, picked: ['lint', 'test'] }, 'build').ask;
  assert.deepEqual(confirmPicked(ask).answers, { '¿Qué comprobamos?': 'test, build, lint' });
});

test('question: con varias preguntas solo la última produce las respuestas completas', () => {
  const state = apply(initialConsoleState(), { type: 'question', id: 7, questions: QUESTIONS });
  const first = chooseOption(state.pendingAsk, 'Todo');
  assert.equal(first.answers, null);
  const second = confirmPicked(chooseOption({ ...first.ask, picked: [] }, 'test').ask);
  assert.deepEqual(second.answers, { '¿Qué revisamos?': 'Todo', '¿Qué comprobamos?': 'test' });
});

test('question: "Otro…" pasa a texto libre; un texto vacío no responde', () => {
  const state = apply(initialConsoleState(), { type: 'question', id: 8, questions: QUESTIONS });
  const other = chooseOption(state.pendingAsk, OTHER_OPTION).ask;
  assert.equal(other.other, true);
  assert.equal(answerOther(other, '   ').answers, null);
  const answered = answerOther(other, '  mi respuesta  ');
  assert.equal(answered.ask.step, 1);
  assert.equal(answered.ask.other, false);
  assert.equal(answered.ask.answers['¿Qué revisamos?'], 'mi respuesta');
});

test('answerSummary une las respuestas con " · "', () => {
  assert.equal(answerSummary({ a: 'x', b: 'y' }), 'x · y');
});

test('askResolved resuelve una pregunta y no sobrescribe la respuesta local', () => {
  let state = apply(initialConsoleState(), { type: 'question', id: 9, questions: QUESTIONS });
  state = reduceConsole(state, { type: '@askDone', id: 9, answer: 'App' });
  assert.equal(state.pendingAsk, null);
  assert.equal(state.messages.at(-1).answer, 'App');
  state = applyConsoleMessage(state, { type: 'askResolved', id: 9 });
  assert.equal(state.messages.at(-1).answer, 'App');
});

test('askResolved de una pregunta sin allow queda como resuelta', () => {
  const state = apply(initialConsoleState(), { type: 'question', id: 10, questions: QUESTIONS }, { type: 'askResolved', id: 10 });
  assert.equal(state.pendingAsk, null);
  assert.equal(state.messages.at(-1).answer, 'resuelta');
});

test('question sin preguntas válidas no deja petición pendiente', () => {
  const state = applyConsoleMessage(initialConsoleState(), { type: 'question', id: 11, questions: [null, 'x', 3] });
  assert.equal(state.pendingAsk, null);
  assert.equal(state.messages[0].role, 'system');
});

test('question: una pregunta sin texto no se descarta: se muestra con texto por defecto', () => {
  const state = apply(initialConsoleState(), { type: 'question', id: 13, questions: [{ header: 'x', options: [{ label: 'Sí' }] }] });
  assert.equal(state.pendingAsk.kind, 'question');
  assert.equal(currentDialog(state).text, QUESTION_FALLBACK);
  assert.equal(currentDialog(state).interactive, 'question');
});

test('question: la clave de answers es el texto original (sin recortar); el diálogo muestra el recortado', () => {
  const state = apply(initialConsoleState(), {
    type: 'question',
    id: 14,
    questions: [{ question: '  ¿Qué revisamos?  ', options: [{ label: 'App' }] }],
  });
  assert.equal(currentDialog(state).text, '¿Qué revisamos?');
  const step = chooseOption(state.pendingAsk, 'App');
  assert.deepEqual(step.answers, { '  ¿Qué revisamos?  ': 'App' });
});

test('question: una pregunta con texto vacío responde con la clave original (cadena vacía)', () => {
  const state = apply(initialConsoleState(), { type: 'question', id: 15, questions: [{ question: '  ', options: [{ label: 'Sí' }] }] });
  assert.deepEqual(chooseOption(state.pendingAsk, 'Sí').answers, { '  ': 'Sí' });
});

test('cancelar una pregunta pide confirmación en el diálogo y "no" vuelve a la pregunta', () => {
  let state = apply(initialConsoleState(), { type: 'question', id: 12, questions: QUESTIONS });
  state = reduceConsole(state, { type: '@askUpdate', ask: { ...state.pendingAsk, confirmCancel: true } });
  const dialog = currentDialog(state);
  assert.equal(dialog.interactive, 'cancel');
  assert.match(dialog.text, /¿Cancelo la pregunta\?/);
  state = reduceConsole(state, { type: '@askUpdate', ask: { ...state.pendingAsk, confirmCancel: false } });
  assert.equal(currentDialog(state).interactive, 'question');
});

test('planReview: intro "Tengo un plan", luego el plan limpio; el historial guarda el plan completo', () => {
  const plan = '## Paso uno\n\nHaz **esto**.\n\n```js\nconst a = 1;\n```';
  let state = apply(initialConsoleState(), { type: 'planReview', id: 20, plan });
  let dialog = currentDialog(state);
  assert.equal(dialog.text, 'Tengo un plan. ¿Lo ejecuto?');
  assert.equal(dialog.hasNext, true);
  assert.equal(dialog.interactive, 'intro');
  assert.equal(state.messages.at(-1).kind, 'plan');
  assert.equal(state.messages.at(-1).text, plan);

  state = reduceConsole(state, { type: '@advanceBeat' });
  dialog = currentDialog(state);
  assert.equal(dialog.interactive, 'plan');
  assert.match(dialog.text, /^Paso uno/m);
  assert.doesNotMatch(dialog.text, /\*\*|`/);
  assert.match(dialog.text, /\[código: 1 línea/);
});

test('planReview: pasar a comentario no cambia la clave del diálogo (no vuelve a escribirse)', () => {
  let state = apply(initialConsoleState(), { type: 'planReview', id: 21, plan: 'Hola' });
  state = reduceConsole(state, { type: '@advanceBeat' });
  const key = currentDialog(state).key;
  state = reduceConsole(state, { type: '@askUpdate', ask: { ...state.pendingAsk, stage: 'feedback' } });
  assert.equal(currentDialog(state).key, key);
});

test('planReview: la decisión resuelve la petición y la etiqueta describe la elección', () => {
  const state = apply(initialConsoleState(), { type: 'planReview', id: 22, plan: 'x' });
  const done = reduceConsole(state, { type: '@askDone', id: 22, answer: planAnswerLabel(true, 'auto') });
  assert.equal(done.pendingAsk, null);
  assert.equal(done.messages.at(-1).answer, 'aprobado · AUTO');
  assert.equal(planAnswerLabel(false, undefined, 'añade tests'), 'sigue planificando (con comentario)');
});

test('memoria: sin máximo no hay porcentaje; los niveles son verde <50, amarillo 50–70, rojo >70', () => {
  assert.equal(memoryPercent({ usedTokens: 10, maxTokens: null }), null);
  assert.equal(memoryPercent({ usedTokens: 50, maxTokens: 200 }), 25);
  assert.equal(memoryLevel(49), 'ok');
  assert.equal(memoryLevel(50), 'warn');
  assert.equal(memoryLevel(70), 'warn');
  assert.equal(memoryLevel(70.5), 'danger');
  assert.equal(memoryLevel(null), null);
});

test('context: se guarda; sin cruce del 70 % no propone nada', () => {
  const state = applyConsoleMessage(initialConsoleState(), { type: 'context', usedTokens: 100, maxTokens: 200 });
  assert.deepEqual(state.context, { usedTokens: 100, maxTokens: 200 });
  assert.equal(state.messages.length, 0);
  assert.equal(state.offer, null);
});

test('context: cruzar el 70 % propone compactar una sola vez; bajar y volver a cruzar lo repite', () => {
  const max = 200000;
  let state = apply(initialConsoleState(), { type: 'context', usedTokens: 100000, maxTokens: max });
  state = applyConsoleMessage(state, { type: 'context', usedTokens: 144000, maxTokens: max });
  assert.equal(state.offer.text, 'Mi memoria está casi llena (72 %). ¿Compacto la conversación para seguir con fluidez?');
  assert.equal(state.messages.filter((m) => m.text === state.offer.text).length, 1);
  state = applyConsoleMessage(state, { type: 'context', usedTokens: 150000, maxTokens: max });
  assert.equal(state.messages.filter((m) => m.text.startsWith('Mi memoria')).length, 1);
  state = reduceConsole(state, { type: '@offerDone' });
  assert.equal(state.offer, null);
  state = applyConsoleMessage(state, { type: 'context', usedTokens: 60000, maxTokens: max });
  assert.equal(state.memoryHigh, false);
  state = applyConsoleMessage(state, { type: 'context', usedTokens: 160000, maxTokens: max });
  assert.ok(state.offer);
});

test('context: la propuesta aparece cuando no hay turno ni beats pendientes', () => {
  let state = apply(initialConsoleState(), { type: 'busy', busy: true }, { type: 'context', usedTokens: 180000, maxTokens: 200000 });
  assert.equal(currentDialog(state).thinking, true);
  state = apply(state, { type: 'turnEnd', ok: true });
  const dialog = currentDialog(state);
  assert.equal(dialog.interactive, 'compact');
  assert.equal(dialog.key, `offer-${state.offer.id}`);
});

test('context: en solo lectura no se propone compactar', () => {
  const state = apply(initialConsoleState(), { type: 'role', role: 'readonly' }, { type: 'context', usedTokens: 180000, maxTokens: 200000 });
  assert.equal(state.offer, null);
  assert.equal(state.context.usedTokens, 180000);
});

test('hello con memoria ya alta no vuelve a proponer compactar', () => {
  const state = apply(initialConsoleState(), { type: 'hello', enabled: true, history: [], context: { usedTokens: 180000, maxTokens: 200000 } });
  assert.equal(state.memoryHigh, true);
  assert.equal(state.offer, null);
  const next = applyConsoleMessage(state, { type: 'context', usedTokens: 185000, maxTokens: 200000 });
  assert.equal(next.offer, null);
});

test('@clear (nueva misión) limpia la memoria y la propuesta', () => {
  let state = apply(initialConsoleState(), { type: 'hello', enabled: true, history: [], context: { usedTokens: 10, maxTokens: 200 } });
  state = apply(state, { type: 'context', usedTokens: 180, maxTokens: 200 });
  const cleared = reduceConsole(state, { type: '@clear' });
  assert.equal(cleared.context, null);
  assert.equal(cleared.memoryHigh, false);
  assert.equal(cleared.offer, null);
});

test('@compactSent deja la consola ocupada y un error de /compact la libera', () => {
  let state = reduceConsole(apply(initialConsoleState(), { type: 'hello', enabled: true, history: [] }), { type: '@compactSent' });
  assert.equal(state.busy, true);
  assert.equal(state.compacting, true);
  state = applyConsoleMessage(state, { type: 'error', message: 'El comando /compact no está disponible en esta sesión' });
  assert.equal(state.busy, false);
  assert.equal(state.compacting, false);
  assert.equal(state.messages.at(-1).role, 'system');
});

test('tool con detail usa el resumen humano', () => {
  const state = applyConsoleMessage(initialConsoleState(), { type: 'tool', name: 'Read', input: 'x', detail: 'src/App.jsx' });
  assert.equal(state.activeTool.phrase, 'Leyendo App.jsx…');
});

test('ask con detail: el texto incluye el detalle como segunda línea', () => {
  const state = apply(initialConsoleState(), { type: 'ask', id: 30, tool: 'Bash', input: 'npm test', detail: 'en client/' });
  assert.equal(state.pendingAsk.text, 'Quiero ejecutar `npm test`. ¿Me dejas?\nen client/');
});
