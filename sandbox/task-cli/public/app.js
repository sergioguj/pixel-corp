// Tareas: cliente vanilla. Un único estado; render() reconstruye la vista.

const API = '/api/tasks';
const TOAST_MS = 4000;
const MINUTE = 60;
const HOUR = 3600;
const DAY = 86400;

const EMPTY_TEXT = {
  all: ['Todavía no tienes tareas', 'Escribe la primera arriba y empieza.'],
  pending: ['No tienes tareas pendientes', '¡Todo al día! Buen trabajo.'],
  done: ['Aún no has completado ninguna', 'Las tareas que completes aparecerán aquí.'],
};

const state = {
  tasks: [],
  loading: true,
  loadError: false,
  filter: 'all',
  adding: false,
  busy: new Set(), // ids con una petición de completar en curso
  fresh: null, // { id, cls } para animar solo en el siguiente render
  toast: null,
};

const $ = (id) => document.getElementById(id);
const els = {
  today: $('today'),
  summary: $('summary'),
  progress: $('progress'),
  progressBar: $('progress-bar'),
  form: $('add-form'),
  input: $('new-task'),
  addBtn: $('add-btn'),
  filters: $('filters'),
  filterBtns: Array.from($('filters').querySelectorAll('[data-filter]')),
  listArea: $('list-area'),
  skeleton: $('skeleton'),
  loadError: $('load-error'),
  retryBtn: $('retry-btn'),
  list: $('task-list'),
  empty: $('empty'),
  emptyTitle: $('empty-title'),
  emptyText: $('empty-text'),
  toastRegion: $('toast-region'),
  toastTpl: $('toast-tpl'),
};

const dateLong = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dateShort = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' });
const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto', style: 'short' });

/* ---------- API ---------- */

async function apiRequest(url, options = {}) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error('No se pudo conectar con el servidor');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = data && typeof data.error === 'string' && data.error;
    throw new Error(msg || `Error del servidor (${res.status})`);
  }
  return data;
}

function apiListTasks() {
  return apiRequest(API);
}

function apiAddTask(title) {
  return apiRequest(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
}

function apiCompleteTask(id) {
  return apiRequest(`${API}/${encodeURIComponent(id)}/done`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
}

/* ---------- Acciones ---------- */

async function loadTasks() {
  state.loading = true;
  state.loadError = false;
  render();
  try {
    const data = await apiListTasks();
    state.tasks = Array.isArray(data) ? data : [];
  } catch (err) {
    state.loadError = true;
    showToast(err.message);
  } finally {
    state.loading = false;
    render();
  }
}

async function addTask(title) {
  // Valor del input en el momento del envío: solo se limpia si no cambió mientras esperábamos.
  const sent = els.input.value;
  state.adding = true;
  renderForm();
  try {
    const task = await apiAddTask(title);
    state.tasks.push(task);
    state.fresh = { id: task.id, cls: 'is-new' };
    if (els.input.value === sent) els.input.value = '';
    render();
  } catch (err) {
    showToast(err.message);
  } finally {
    state.adding = false;
    renderForm();
    els.input.focus();
  }
}

async function completeTask(id) {
  const task = state.tasks.find((t) => t.id === id);
  if (!task || task.done || state.busy.has(id)) return;

  const index = visibleTasks().findIndex((t) => t.id === id);
  const hadFocus = els.list.contains(document.activeElement);

  // Optimista: se marca ya y se revierte si la API falla.
  task.done = true;
  state.busy.add(id);
  state.fresh = { id, cls: 'is-just-done' };
  render();
  if (hadFocus) focusListItem(index);

  let updated;
  try {
    updated = await apiCompleteTask(id);
  } catch (err) {
    task.done = false;
    state.busy.delete(id);
    showToast(err.message);
    render();
    return;
  }
  state.busy.delete(id);
  Object.assign(task, updated);
  renderStats();
  renderFilters();
}

function setFilter(filter) {
  if (state.filter === filter) return;
  state.filter = filter;
  render();
}

/* ---------- Toast ---------- */

let toastTimer = 0;

function showToast(message) {
  state.toast = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, TOAST_MS);
  renderToast();
}

function hideToast() {
  clearTimeout(toastTimer);
  if (state.toast === null) return;
  state.toast = null;
  renderToast();
}

function renderToast() {
  els.toastRegion.replaceChildren();
  if (state.toast === null) return;
  const node = els.toastTpl.content.firstElementChild.cloneNode(true);
  node.querySelector('.toast-msg').textContent = state.toast;
  els.toastRegion.append(node);
}

/* ---------- Utilidades ---------- */

const sortTasks = (tasks) =>
  [...tasks].sort((a, b) => Number(a.done) - Number(b.done) || b.id - a.id);

function visibleTasks() {
  const sorted = sortTasks(state.tasks);
  if (state.filter === 'pending') return sorted.filter((t) => !t.done);
  if (state.filter === 'done') return sorted.filter((t) => t.done);
  return sorted;
}

function counts() {
  const done = state.tasks.filter((t) => t.done).length;
  return { all: state.tasks.length, done, pending: state.tasks.length - done };
}

function formatToday() {
  const text = dateLong.format(new Date());
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatRelative(iso) {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return '';
  const diff = (time - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < MINUTE) return rtf.format(0, 'second');
  if (abs >= 30 * DAY) return dateShort.format(time);
  const [unit, secs] = [['day', DAY], ['hour', HOUR], ['minute', MINUTE]].find(([, s]) => abs >= s);
  return rtf.format(Math.trunc(diff / secs), unit);
}

function focusListItem(index) {
  const boxes = els.list.querySelectorAll('.check:not(:disabled)');
  if (boxes.length === 0) {
    els.input.focus();
    return;
  }
  boxes[Math.min(Math.max(index, 0), boxes.length - 1)].focus();
}

/* ---------- Render ---------- */

function render() {
  renderStats();
  renderFilters();
  renderForm();
  renderList();
}

function renderStats() {
  const c = counts();
  els.summary.textContent =
    `${c.pending} ${c.pending === 1 ? 'pendiente' : 'pendientes'} · ` +
    `${c.done} ${c.done === 1 ? 'completada' : 'completadas'}`;
  const pct = c.all ? Math.round((c.done / c.all) * 100) : 0;
  els.progressBar.style.width = `${pct}%`;
  els.progress.setAttribute('aria-valuenow', String(pct));
}

function renderFilters() {
  const c = counts();
  for (const btn of els.filterBtns) {
    const filter = btn.dataset.filter;
    btn.setAttribute('aria-pressed', String(state.filter === filter));
    btn.querySelector('.count').textContent = c[filter];
  }
}

function renderForm() {
  els.addBtn.disabled = state.adding || els.input.value.trim() === '';
}

function renderList() {
  const fresh = state.fresh;
  state.fresh = null;

  const visible = visibleTasks();
  const ready = !state.loading && !state.loadError;
  const showList = ready && visible.length > 0;
  const showEmpty = ready && visible.length === 0;

  els.listArea.setAttribute('aria-busy', String(state.loading));
  els.skeleton.hidden = !state.loading;
  els.loadError.hidden = !(!state.loading && state.loadError);
  els.empty.hidden = !showEmpty;
  els.list.hidden = !showList;

  if (showEmpty) {
    const [title, text] = EMPTY_TEXT[state.filter];
    els.emptyTitle.textContent = title;
    els.emptyText.textContent = text;
  }
  if (showList) {
    els.list.replaceChildren(...visible.map((t) => createTaskItem(t, fresh)));
  }
}

function createTaskItem(task, fresh) {
  const li = document.createElement('li');
  li.className = 'task';
  if (task.done) li.classList.add('is-done');
  if (fresh && fresh.id === task.id) li.classList.add(fresh.cls);

  const check = document.createElement('input');
  check.type = 'checkbox';
  check.className = 'check';
  check.checked = task.done;
  check.disabled = task.done || state.busy.has(task.id);
  check.setAttribute('aria-label', `${task.done ? 'Completada' : 'Completar'}: ${task.title}`);
  check.addEventListener('change', () => completeTask(task.id));

  const body = document.createElement('div');
  body.className = 'task-body';

  const title = document.createElement('span');
  title.className = 'task-title';
  title.textContent = task.title;

  const time = document.createElement('time');
  time.className = 'task-time';
  time.dateTime = task.createdAt;
  time.dataset.iso = task.createdAt;
  time.textContent = formatRelative(task.createdAt);

  body.append(title, time);
  li.append(check, body);
  return li;
}

function refreshTimes() {
  for (const node of els.list.querySelectorAll('time[data-iso]')) {
    node.textContent = formatRelative(node.dataset.iso);
  }
}

/* ---------- Arranque ---------- */

function bindEvents() {
  els.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = els.input.value.trim();
    if (title && !state.adding) addTask(title);
  });

  els.input.addEventListener('input', renderForm);

  els.filters.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (btn) setFilter(btn.dataset.filter);
  });

  els.retryBtn.addEventListener('click', loadTasks);

  els.toastRegion.addEventListener('click', (e) => {
    if (!e.target.closest('.toast-close')) return;
    const hadFocus = els.toastRegion.contains(document.activeElement);
    hideToast();
    if (hadFocus) els.input.focus();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideToast();
  });
}

function init() {
  els.today.textContent = formatToday();
  bindEvents();
  setInterval(refreshTimes, 30000);
  render();
  loadTasks();
}

init();
