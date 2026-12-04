// Tareas: cliente vanilla (sin build). Un único estado; render() reconstruye la vista
// y restaura el foco. Contrato de tarea:
//   { id, title, done, createdAt, completedAt|null, dueAt: null|"YYYY-MM-DD"|"YYYY-MM-DDTHH:mm", tags: string[], priority: "low"|"normal"|"high" }
// window.TaskParse (public/parse.js) solo se usa para la vista previa; si falta, la captura degrada sin vista previa.

const API = '/api/tasks';
const EVENTS = '/api/events';
const TOAST_MS = 4000;
const UNDO_MS = 8000;
const MAX_TOASTS = 3;
const POLL_MS = 10000;
const REFRESH_MS = 60000;
const MAX_PALETTE_TASKS = 8;
const THEME_KEY = 'tasks-theme';
const DAY_MS = 86400000;
const MINUTE = 60;
const HOUR = 3600;
const DAY = 86400;
const VIEWS = ['list', 'focus', 'today'];

const PRIORITY_RANK = { high: 0, normal: 1, low: 2 };
const PRIORITY_LABEL = { high: 'Prioridad alta', low: 'Prioridad baja' };
const GROUPS = [
  { key: 'overdue', label: 'Vencidas' },
  { key: 'today', label: 'Hoy' },
  { key: 'week', label: 'Próximos 7 días' },
  { key: 'later', label: 'Más adelante' },
  { key: 'none', label: 'Sin fecha' },
];

const EMPTY_TEXT = {
  all: ['Todavía no tienes tareas', 'Escribe la primera arriba y empieza.'],
  pending: ['No tienes tareas pendientes', '¡Todo al día! Buen trabajo.'],
  done: ['Aún no has completado ninguna', 'Las tareas que completes aparecerán aquí.'],
};
const TODAY_EMPTY = ['Nada para hoy', 'No tienes tareas para hoy ni vencidas.'];

const TRASH_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CAL_ICON =
  '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';

const state = {
  tasks: [],
  loading: true,
  loadError: false,
  view: 'list', // list | focus | today
  filter: 'all', // all | pending | done
  tag: null, // etiqueta activa en minúsculas, o null
  doneOpen: false,
  adding: false,
  busy: new Set(), // ids con una petición en curso
  // Cambios optimistas por id. Sobreviven a los eventos en vivo hasta que la petición termina.
  overrides: new Map(),
  editing: null, // { id, value, caret }
  fresh: null, // { id, cls } para animar solo en el siguiente render
  live: 'connecting', // connecting | live | poll | offline
};

let pendingFocus = null; // clave de foco a restaurar en el siguiente render
let rendering = false; // evita que el blur provocado por un re-render confirme una edición
const toasts = [];
const toastTimers = new Map();
let toastSeq = 0;
const palette = { open: false, items: [], active: 0, returnEl: null };

const $ = (id) => document.getElementById(id);
const els = {
  html: document.documentElement,
  main: $('app'),
  today: $('today'),
  summary: $('summary'),
  progress: $('progress'),
  progressBar: $('progress-bar'),
  live: $('live'),
  liveText: $('live-text'),
  themeBtn: $('theme-btn'),
  paletteOpen: $('palette-open'),
  form: $('add-form'),
  input: $('new-task'),
  addBtn: $('add-btn'),
  preview: $('preview'),
  views: $('views'),
  viewBtns: Array.from($('views').querySelectorAll('[data-view]')),
  filters: $('filters'),
  filterBtns: Array.from($('filters').querySelectorAll('[data-filter]')),
  tagBar: $('tag-bar'),
  tagChips: $('tag-chips'),
  tagClear: $('tag-clear'),
  listArea: $('list-area'),
  skeleton: $('skeleton'),
  loadError: $('load-error'),
  retryBtn: $('retry-btn'),
  list: $('task-list'),
  focusView: $('focus-view'),
  empty: $('empty'),
  emptyTitle: $('empty-title'),
  emptyText: $('empty-text'),
  toastRegion: $('toast-region'),
  toastTpl: $('toast-tpl'),
  palette: $('palette'),
  paletteInput: $('palette-input'),
  paletteList: $('palette-list'),
  paletteEmpty: $('palette-empty'),
  paletteClose: $('palette-close'),
};

const dateLong = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dateShort = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' });
const dateWeek = new Intl.DateTimeFormat('es', { weekday: 'short', day: 'numeric', month: 'short' });
const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto', style: 'short' });
const rtfLong = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });

/* ---------- Utilidades generales ---------- */

const enc = (id) => encodeURIComponent(String(id));
const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
const norm = (s) =>
  String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const tagKey = (t) => String(t).trim().toLowerCase();

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function jsonOpts(method, body) {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

/* ---------- Fechas ---------- */

// "YYYY-MM-DD" o "YYYY-MM-DDTHH:mm" como fecha local (sin pasar por UTC).
function parseDue(value) {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value);
  if (!m) return null;
  const hasTime = m[4] !== undefined;
  const date = new Date(+m[1], +m[2] - 1, +m[3], hasTime ? +m[4] : 0, hasTime ? +m[5] : 0);
  if (Number.isNaN(date.getTime())) return null;
  return { date, hasTime, time: hasTime ? `${m[4]}:${m[5]}` : '' };
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

// Diferencia en días naturales (redondeada para tolerar cambios de hora de verano).
function dayDiff(date, base) {
  return Math.round((startOfDay(date) - startOfDay(base)) / DAY_MS);
}

function formatDue(value, now = new Date()) {
  const due = parseDue(value);
  if (!due) return '';
  const diff = dayDiff(due.date, now);
  let label;
  if (Math.abs(diff) <= 6) label = rtfLong.format(diff, 'day');
  else if (due.date.getFullYear() === now.getFullYear()) label = dateWeek.format(due.date);
  else label = dateShort.format(due.date);
  if (!due.hasTime) return label;
  return `${label}${Math.abs(diff) <= 1 ? ' ' : ' · '}${due.time}`;
}

// Grupo del enfoque: overdue | today | week | later | none. Solo para tareas pendientes.
function bucketOf(task, now = new Date()) {
  const due = parseDue(task.dueAt);
  if (!due) return 'none';
  const diff = dayDiff(due.date, now);
  if (due.hasTime ? due.date.getTime() < now.getTime() : diff < 0) return 'overdue';
  if (diff === 0) return 'today';
  return diff <= 7 ? 'week' : 'later';
}

function toMs(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Date.parse(value);
  return NaN;
}

function toIso(value) {
  const ms = toMs(value);
  return Number.isNaN(ms) ? '' : new Date(ms).toISOString();
}

function formatRelative(value) {
  const time = toMs(value);
  if (Number.isNaN(time)) return '';
  const diff = (time - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < MINUTE) return rtf.format(0, 'second');
  if (abs >= 30 * DAY) return dateShort.format(time);
  const [unit, secs] = [['day', DAY], ['hour', HOUR], ['minute', MINUTE]].find(([, s]) => abs >= s);
  return rtf.format(Math.trunc(diff / secs), unit);
}

function formatToday() {
  const text = dateLong.format(new Date());
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/* ---------- Normalización y orden ---------- */

function normalizeTask(raw) {
  if (!raw || typeof raw !== 'object' || raw.id === undefined || raw.id === null) return null;
  return {
    ...raw,
    id: String(raw.id),
    title: typeof raw.title === 'string' ? raw.title : '',
    done: Boolean(raw.done),
    createdAt: raw.createdAt ?? null,
    completedAt: raw.completedAt ?? null,
    dueAt: parseDue(raw.dueAt) ? raw.dueAt : null, // tolerante con tareas antiguas
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim())
      : [],
    priority: raw.priority === 'high' || raw.priority === 'low' ? raw.priority : 'normal',
  };
}

function dueSortKey(task) {
  const due = parseDue(task.dueAt);
  return due ? due.date.getTime() : Infinity;
}

// Pendientes: fecha asc (sin fecha al final), luego prioridad, luego creación más reciente.
function comparePending(a, b) {
  return (
    cmp(dueSortKey(a), dueSortKey(b)) ||
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
    cmp(toMs(b.createdAt) || 0, toMs(a.createdAt) || 0) ||
    cmp(a.id, b.id)
  );
}

function sortListTasks(a, b) {
  return (
    Number(a.done) - Number(b.done) ||
    cmp(toMs(b.createdAt) || 0, toMs(a.createdAt) || 0) ||
    cmp(b.id, a.id)
  );
}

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

/* ---------- Estado de tareas ---------- */

function findTask(id) {
  return state.tasks.find((t) => t.id === String(id)) || null;
}

function upsert(task) {
  if (!task) return;
  const i = state.tasks.findIndex((t) => t.id === task.id);
  if (i >= 0) state.tasks[i] = task;
  else state.tasks.push(task);
}

// Reemplaza la lista completa (GET o evento SSE) aplicando los cambios optimistas pendientes.
function applyTasks(list) {
  const next = [];
  for (const raw of list) {
    const task = normalizeTask(raw);
    if (!task) continue;
    const o = state.overrides.get(task.id);
    if (o && o.deleted) continue;
    next.push(o ? { ...task, ...o.fields } : task);
  }
  state.tasks = next;
  if (state.editing && !next.some((t) => t.id === state.editing.id)) state.editing = null;
}

function baseTasks() {
  if (!state.tag) return [...state.tasks];
  return state.tasks.filter((t) => t.tags.some((x) => tagKey(x) === state.tag));
}

function allTagEntries() {
  const map = new Map();
  for (const t of state.tasks) {
    for (const tag of t.tags) {
      const key = tagKey(tag);
      if (!map.has(key)) map.set(key, tag);
    }
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'));
}

function counts() {
  const base = baseTasks();
  const done = base.filter((t) => t.done).length;
  return { all: base.length, done, pending: base.length - done };
}

function visibleTasks() {
  let list = baseTasks();
  if (state.filter === 'pending') list = list.filter((t) => !t.done);
  else if (state.filter === 'done') list = list.filter((t) => t.done);
  if (state.view === 'today') {
    list = list.filter((t) => {
      const b = bucketOf(t);
      return b === 'overdue' || b === 'today';
    });
    return list.sort((a, b) => Number(a.done) - Number(b.done) || comparePending(a, b));
  }
  return list.sort(sortListTasks);
}

function focusSections() {
  const now = new Date();
  const base = baseTasks();
  const buckets = { overdue: [], today: [], week: [], later: [], none: [] };
  for (const t of base) if (!t.done) buckets[bucketOf(t, now)].push(t);
  const groups = GROUPS.map((g) => ({ ...g, tasks: buckets[g.key].sort(comparePending) })).filter(
    (g) => g.tasks.length > 0,
  );
  const done = base
    .filter((t) => t.done)
    .sort((a, b) => (toMs(b.completedAt) || toMs(b.createdAt) || 0) - (toMs(a.completedAt) || toMs(a.createdAt) || 0));
  if (state.filter === 'pending') return { groups, done: [] };
  if (state.filter === 'done') return { groups: [], done };
  return { groups, done };
}

/* ---------- Acciones: carga y alta ---------- */

async function loadTasks() {
  state.loading = true;
  state.loadError = false;
  render();
  try {
    const data = await apiRequest(API);
    applyTasks(Array.isArray(data) ? data : []);
  } catch (err) {
    state.loadError = true;
    showToast(err.message);
  } finally {
    state.loading = false;
    render();
  }
}

async function addTask(raw, fromForm = false) {
  const title = raw.trim();
  if (!title || state.adding) return;
  state.adding = true;
  renderForm();
  try {
    const task = normalizeTask(await apiRequest(API, jsonOpts('POST', { title })));
    if (task) {
      upsert(task);
      state.fresh = { id: task.id, cls: 'is-new' };
    }
    if (fromForm && els.input.value === raw) els.input.value = '';
  } catch (err) {
    showToast(err.message);
  } finally {
    state.adding = false;
    renderPreview();
    render();
    if (fromForm) els.input.focus();
  }
}

/* ---------- Acciones: completar, editar, eliminar ---------- */

async function setDone(id, done) {
  const task = findTask(id);
  if (!task || state.busy.has(id)) return render();
  if (task.done === done) return render();
  const prev = task.done;
  state.busy.add(id);
  state.overrides.set(id, { fields: { done } });
  state.fresh = done ? { id, cls: 'is-just-done' } : null;
  task.done = done; // optimista
  render();
  try {
    const updated = normalizeTask(
      await apiRequest(`${API}/${enc(id)}`, jsonOpts('PATCH', { done })),
    );
    upsert(updated);
    if (done) {
      showToast('Tarea completada', { action: 'Deshacer', onAction: () => setDone(id, false), ms: UNDO_MS });
    }
  } catch (err) {
    const current = findTask(id);
    if (current) current.done = prev;
    showToast(err.message);
  } finally {
    state.busy.delete(id);
    state.overrides.delete(id);
    render();
  }
}

function startEdit(id) {
  const task = findTask(id);
  if (!task) return;
  state.editing = { id: task.id, value: task.title, caret: task.title.length };
  pendingFocus = `edit:${task.id}`;
  render();
}

function cancelEdit() {
  if (!state.editing) return;
  pendingFocus = `title:${state.editing.id}`;
  state.editing = null;
  render();
}

async function commitEdit() {
  const ed = state.editing;
  if (!ed) return;
  const id = ed.id;
  const task = findTask(id);
  const value = ed.value.trim();
  if (!task) {
    state.editing = null;
    return render();
  }
  if (!value) {
    // Sin título no se guarda: la edición sigue abierta para corregirla.
    pendingFocus = `edit:${id}`;
    render();
    showToast('El título no puede estar vacío');
    return;
  }
  // Mismo guard que setDone/deleteTask: no competir con otra operación sobre el mismo id.
  if (state.busy.has(id)) {
    pendingFocus = `edit:${id}`;
    render();
    showToast('Espera a que termine la acción anterior');
    return;
  }
  state.editing = null;
  pendingFocus = `title:${id}`;
  if (value === task.title) return render();

  const prev = task.title;
  state.busy.add(id);
  state.overrides.set(id, { fields: { title: value } });
  task.title = value;
  render();
  try {
    upsert(normalizeTask(await apiRequest(`${API}/${enc(id)}`, jsonOpts('PATCH', { title: value }))));
  } catch (err) {
    const current = findTask(id);
    if (current) current.title = prev;
    showToast(err.message);
  } finally {
    state.busy.delete(id);
    state.overrides.delete(id);
    render();
  }
}

async function deleteTask(id) {
  const task = findTask(id);
  if (!task || state.busy.has(id)) return;
  const snap = captureFocus();
  const copy = { ...task };
  state.busy.add(id);
  state.overrides.set(id, { deleted: true, fields: {} });
  if (state.editing && state.editing.id === id) state.editing = null;
  state.tasks = state.tasks.filter((t) => t.id !== id);
  render(snap);
  try {
    await apiRequest(`${API}/${enc(id)}`, { method: 'DELETE' });
    showToast('Tarea eliminada', { action: 'Deshacer', onAction: () => restoreTask(copy), ms: UNDO_MS });
  } catch (err) {
    upsert(copy);
    showToast(err.message);
  } finally {
    state.busy.delete(id);
    state.overrides.delete(id);
    render();
  }
}

// Deshacer borrado: la API no tiene "recuperar", así que se recrea con POST y se restauran campos con PATCH.
async function restoreTask(copy) {
  try {
    // parse:false: el título se guarda literal (no se re-parsea) y se aplican los campos explícitos.
    let task = normalizeTask(
      await apiRequest(
        API,
        jsonOpts('POST', {
          title: copy.title,
          dueAt: copy.dueAt,
          tags: copy.tags,
          priority: copy.priority,
          parse: false,
        }),
      ),
    );
    upsert(task);
    if (task && copy.done) {
      task = normalizeTask(await apiRequest(`${API}/${enc(task.id)}`, jsonOpts('PATCH', { done: true })));
      upsert(task);
    }
    render();
  } catch (err) {
    showToast(err.message);
  }
}

/* ---------- Filtros y vistas ---------- */

function setFilter(filter) {
  if (state.filter === filter) return;
  state.filter = filter;
  render();
}

function setView(view) {
  if (!VIEWS.includes(view) || state.view === view) return;
  state.view = view;
  render();
}

function setTag(tag) {
  state.tag = tag ? tagKey(tag) : null;
  render();
}

function revealTask(id) {
  state.view = 'list';
  state.filter = 'all';
  state.tag = null;
  pendingFocus = `title:${id}`;
  render();
}

/* ---------- Toasts ---------- */

function showToast(message, opts = {}) {
  const toast = {
    id: ++toastSeq,
    message,
    action: opts.action || '',
    onAction: opts.onAction || null,
  };
  toasts.push(toast);
  while (toasts.length > MAX_TOASTS) dismissToast(toasts[0].id);
  toastTimers.set(toast.id, setTimeout(() => dismissToast(toast.id), opts.ms || TOAST_MS));
  renderToasts();
}

function dismissToast(id) {
  clearTimeout(toastTimers.get(id));
  toastTimers.delete(id);
  const i = toasts.findIndex((t) => t.id === id);
  if (i >= 0) toasts.splice(i, 1);
  renderToasts();
}

function dismissAllToasts() {
  for (const t of [...toasts]) dismissToast(t.id);
}

function renderToasts() {
  els.toastRegion.replaceChildren(
    ...toasts.map((t) => {
      const node = els.toastTpl.content.firstElementChild.cloneNode(true);
      node.querySelector('.toast-msg').textContent = t.message;
      const action = node.querySelector('.toast-action');
      if (t.action) {
        action.hidden = false;
        action.textContent = t.action;
        action.addEventListener('click', () => {
          dismissToast(t.id);
          if (t.onAction) t.onAction();
        });
      }
      node.querySelector('.toast-close').addEventListener('click', () => dismissToast(t.id));
      return node;
    }),
  );
}

/* ---------- Foco ---------- */

function captureFocus() {
  if (pendingFocus) {
    const key = pendingFocus;
    pendingFocus = null;
    return { key, index: -1 };
  }
  const active = document.activeElement;
  if (!active || !els.listArea.contains(active)) return null;
  const rows = Array.from(els.listArea.querySelectorAll('.task'));
  const row = active.closest('.task');
  return { key: active.dataset.focusKey || null, index: row ? rows.indexOf(row) : -1 };
}

function restoreFocus(snap) {
  if (!snap) return;
  if (snap.key) {
    const target = els.listArea.querySelector(`[data-focus-key="${CSS.escape(snap.key)}"]`);
    if (target) {
      target.focus();
      return;
    }
  }
  const rows = Array.from(els.listArea.querySelectorAll('.task'));
  if (rows.length === 0) {
    els.input.focus();
    return;
  }
  // La fila con el foco ya no existe (completada, borrada...): foco en la misma posición.
  const row = rows[Math.min(Math.max(snap.index, 0), rows.length - 1)];
  const target = row.querySelector('.check') || row.querySelector('button');
  if (target) target.focus();
}

function rowId(node) {
  const row = node.closest('.task');
  return row ? row.dataset.id : null;
}

/* ---------- Render ---------- */

function render(snap = captureFocus()) {
  renderStats();
  renderFilters();
  renderViews();
  renderTags();
  renderForm();
  renderPreview();
  renderList(snap);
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

function renderViews() {
  for (const btn of els.viewBtns) {
    btn.setAttribute('aria-pressed', String(state.view === btn.dataset.view));
  }
}

let tagSignature = '';

function renderTags() {
  const entries = allTagEntries();
  if (state.tag && !entries.some(([k]) => k === state.tag)) entries.push([state.tag, state.tag]);
  entries.sort((a, b) => a[0].localeCompare(b[0], 'es'));
  els.tagBar.hidden = entries.length === 0;
  els.tagClear.hidden = !state.tag;
  const signature = entries.map(([k, v]) => `${k}:${v}`).join('|');
  if (signature === tagSignature) {
    for (const btn of els.tagChips.querySelectorAll('[data-tag]')) {
      const on = btn.dataset.tag === state.tag;
      btn.setAttribute('aria-pressed', String(on));
      btn.title = on ? `Quitar filtro ${btn.textContent}` : `Filtrar por ${btn.textContent}`;
    }
    return;
  }
  tagSignature = signature;
  const active = els.tagChips.contains(document.activeElement) ? document.activeElement.dataset.tag : null;
  els.tagChips.replaceChildren(
    ...entries.map(([key, display]) => {
      const btn = el('button', 'tag-chip tag-filter', `#${display}`);
      btn.type = 'button';
      btn.dataset.tag = key;
      btn.setAttribute('aria-pressed', String(state.tag === key));
      btn.title = state.tag === key ? `Quitar filtro #${display}` : `Filtrar por #${display}`;
      return btn;
    }),
  );
  if (active) {
    const back = els.tagChips.querySelector(`[data-tag="${CSS.escape(active)}"]`);
    if (back) back.focus();
  }
}

function parseInput(raw) {
  const api = window.TaskParse;
  if (!api || typeof api.parseTask !== 'function' || !raw || !raw.trim()) return null;
  let r;
  try {
    r = api.parseTask(raw);
  } catch {
    return null;
  }
  if (!r || typeof r !== 'object') return null;
  return {
    title: typeof r.title === 'string' ? r.title.trim() : '',
    dueAt: parseDue(r.dueAt) ? r.dueAt : null,
    tags: Array.isArray(r.tags) ? r.tags.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim()) : [],
    priority: r.priority === 'high' || r.priority === 'low' ? r.priority : 'normal',
  };
}

function renderForm() {
  const raw = els.input.value;
  const parsed = parseInput(raw);
  const blankTitle = parsed !== null && parsed.title === '';
  els.addBtn.disabled = state.adding || raw.trim() === '' || blankTitle;
}

function makeChip(cls, text, icon) {
  const chip = el('span', `chip ${cls}`);
  if (icon) {
    const i = el('span', 'chip-icon');
    i.setAttribute('aria-hidden', 'true');
    i.innerHTML = icon;
    chip.append(i);
  }
  chip.append(document.createTextNode(text));
  return chip;
}

function renderPreview() {
  const parsed = parseInput(els.input.value);
  let warning = '';
  const chips = [];
  if (parsed) {
    if (parsed.dueAt) chips.push(makeChip('chip-date', `Fecha: ${formatDue(parsed.dueAt)}`, CAL_ICON));
    for (const tag of parsed.tags) chips.push(makeChip('chip-tag', `#${tag}`));
    if (parsed.priority !== 'normal') chips.push(makeChip(`chip-prio prio-${parsed.priority}`, PRIORITY_LABEL[parsed.priority]));
    if (!parsed.title) warning = 'Escribe un título para poder añadir la tarea.';
  }
  const show = parsed !== null && (chips.length > 0 || warning !== '');
  els.preview.hidden = !show;
  els.preview.replaceChildren();
  if (!show) return;
  const group = el('div', 'chips');
  group.append(...chips);
  els.preview.append(group);
  if (parsed.title) {
    const line = el('p', 'preview-title');
    line.append(document.createTextNode('Título: '), el('strong', '', parsed.title));
    els.preview.append(line);
  }
  if (warning) els.preview.append(el('p', 'preview-warn', warning));
}

function emptyText() {
  if (state.tasks.length === 0) return EMPTY_TEXT.all;
  if (state.view === 'today') return TODAY_EMPTY;
  if (state.tag && baseTasks().length === 0) {
    return [`Sin tareas con #${state.tag}`, 'Quita el filtro de etiqueta para ver más tareas.'];
  }
  return EMPTY_TEXT[state.filter];
}

function captureEditing() {
  const active = document.activeElement;
  if (state.editing && active && active.matches && active.matches('.edit-input')) {
    state.editing.value = active.value;
    state.editing.caret = active.selectionStart ?? active.value.length;
  }
}

function restoreEditCaret() {
  if (!state.editing) return;
  const input = els.listArea.querySelector('.edit-input');
  if (!input || document.activeElement !== input) return;
  const caret = Math.min(state.editing.caret ?? input.value.length, input.value.length);
  input.setSelectionRange(caret, caret);
}

function renderList(snap) {
  const ready = !state.loading && !state.loadError;
  els.listArea.setAttribute('aria-busy', String(state.loading));
  els.skeleton.hidden = !state.loading;
  els.loadError.hidden = state.loading || !state.loadError;
  if (!ready) {
    els.list.hidden = true;
    els.focusView.hidden = true;
    els.empty.hidden = true;
    return;
  }

  rendering = true;
  try {
    const fresh = state.fresh;
    state.fresh = null;
    captureEditing();
    let total = 0;

    if (state.view === 'focus') {
      const { groups, done } = focusSections();
      total = groups.reduce((n, g) => n + g.tasks.length, 0) + done.length;
      els.list.hidden = true;
      els.focusView.hidden = total === 0;
      els.focusView.replaceChildren(
        ...groups.map((g) => createGroup(g, fresh)),
        ...(done.length ? [createDoneGroup(done, fresh)] : []),
      );
    } else {
      const tasks = visibleTasks();
      total = tasks.length;
      els.focusView.hidden = true;
      els.list.hidden = total === 0;
      els.list.replaceChildren(...tasks.map((t) => createTaskItem(t, fresh)));
    }

    els.empty.hidden = total > 0;
    if (total === 0) {
      const [title, text] = emptyText();
      els.emptyTitle.textContent = title;
      els.emptyText.textContent = text;
    }
    restoreFocus(snap);
    restoreEditCaret();
  } finally {
    rendering = false;
  }
}

function createGroup(group, fresh) {
  const section = el('section', `group group-${group.key}`);
  const headingId = `group-${group.key}`;
  section.setAttribute('aria-labelledby', headingId);
  const heading = el('h2', 'group-title');
  heading.id = headingId;
  heading.append(document.createTextNode(group.label), el('span', 'count', String(group.tasks.length)));
  const list = el('ul', 'tasks');
  list.append(...group.tasks.map((t) => createTaskItem(t, fresh)));
  section.append(heading, list);
  return section;
}

function createDoneGroup(tasks, fresh) {
  const det = el('details', 'group group-done');
  det.open = state.filter === 'done' || state.doneOpen;
  const summary = el('summary', 'group-title group-toggle');
  summary.dataset.focusKey = 'done-toggle';
  summary.append(document.createTextNode('Completadas'), el('span', 'count', String(tasks.length)));
  const list = el('ul', 'tasks');
  list.append(...tasks.map((t) => createTaskItem(t, fresh)));
  det.append(summary, list);
  return det;
}

function createTaskItem(task, fresh) {
  const li = el('li', 'task');
  li.dataset.id = task.id;
  li.dataset.priority = task.priority;
  if (task.done) li.classList.add('is-done');
  if (fresh && fresh.id === task.id && fresh.cls) li.classList.add(fresh.cls);

  const check = el('input', 'check');
  check.type = 'checkbox';
  check.checked = task.done;
  check.dataset.focusKey = `check:${task.id}`;
  check.setAttribute('aria-label', `Completar: ${task.title}`);

  const body = el('div', 'task-body');
  const head = el('div', 'task-head');
  const editing = state.editing && state.editing.id === task.id;

  if (editing) {
    const input = el('input', 'edit-input');
    input.type = 'text';
    input.maxLength = 200;
    input.autocomplete = 'off';
    input.value = state.editing.value;
    input.dataset.focusKey = `edit:${task.id}`;
    input.setAttribute('aria-label', 'Editar título');
    input.setAttribute('aria-describedby', 'edit-hint');
    head.append(input);
  } else {
    const titleBtn = el('button', 'task-title', task.title);
    titleBtn.type = 'button';
    titleBtn.dataset.focusKey = `title:${task.id}`;
    titleBtn.title = 'Doble clic o Enter para editar';
    head.append(titleBtn);
  }

  const del = el('button', 'icon-btn task-delete');
  del.type = 'button';
  del.dataset.focusKey = `del:${task.id}`;
  del.title = 'Eliminar';
  del.setAttribute('aria-label', `Eliminar: ${task.title}`);
  del.innerHTML = TRASH_ICON;
  head.append(del);
  body.append(head);

  const meta = el('div', 'task-meta');
  if (task.priority !== 'normal') {
    const prio = el('span', 'prio');
    prio.dataset.level = task.priority;
    prio.append(el('span', 'prio-dot'), document.createTextNode(PRIORITY_LABEL[task.priority]));
    meta.append(prio);
  }

  if (parseDue(task.dueAt)) {
    const overdue = !task.done && bucketOf(task) === 'overdue';
    const due = el('time', 'task-due');
    due.dateTime = task.dueAt;
    if (overdue) due.classList.add('is-overdue');
    due.textContent = (overdue ? 'Vencida · ' : '') + formatDue(task.dueAt);
    meta.append(due);
  }

  for (const tag of task.tags) {
    const key = tagKey(tag);
    const chip = el('button', 'tag-chip task-tag', `#${tag}`);
    chip.type = 'button';
    chip.dataset.tag = key;
    chip.dataset.focusKey = `tag:${task.id}:${key}`;
    chip.setAttribute('aria-pressed', String(state.tag === key));
    chip.title = state.tag === key ? `Quitar filtro #${tag}` : `Filtrar por #${tag}`;
    meta.append(chip);
  }

  const created = toIso(task.createdAt);
  if (created) {
    const time = el('time', 'task-time', formatRelative(task.createdAt));
    time.dateTime = created;
    meta.append(time);
  }

  if (editing) {
    const hint = el('span', 'edit-hint', 'Enter guarda · Esc cancela');
    hint.id = 'edit-hint';
    meta.append(hint);
  }

  if (meta.childElementCount) body.append(meta);
  li.append(check, body);
  return li;
}

function refreshTimes() {
  if (state.editing || palette.open) return;
  render();
}

/* ---------- Tema ---------- */

function currentTheme() {
  const set = els.html.dataset.theme;
  if (set === 'light' || set === 'dark') return set;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function renderTheme() {
  const target = currentTheme() === 'dark' ? 'claro' : 'oscuro';
  els.themeBtn.setAttribute('aria-label', `Cambiar a tema ${target}`);
  els.themeBtn.title = `Cambiar a tema ${target}`;
}

function toggleTheme() {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  els.html.dataset.theme = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    /* almacenamiento no disponible: el tema solo dura la sesión */
  }
  renderTheme();
}

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem(THEME_KEY);
  } catch {
    saved = null;
  }
  if (saved === 'light' || saved === 'dark') els.html.dataset.theme = saved;
  renderTheme();
}

/* ---------- Sincronización en vivo ---------- */

function renderLive() {
  const labels = {
    connecting: 'Conectando…',
    live: 'En vivo',
    poll: 'Actualiza cada 10 s',
    offline: 'Sin conexión',
  };
  els.live.dataset.state = state.live;
  els.liveText.textContent = labels[state.live];
}

function setLive(status) {
  if (state.live === status) return;
  state.live = status;
  renderLive();
}

let source = null;
let pollTimer = 0;
let failures = 0;

function startPolling() {
  if (pollTimer) return;
  setLive('offline');
  const tick = async () => {
    try {
      const data = await apiRequest(API);
      applyTasks(Array.isArray(data) ? data : []);
      setLive('poll');
      render();
    } catch {
      setLive('offline');
    }
  };
  pollTimer = setInterval(tick, POLL_MS);
  tick();
}

function connectLive() {
  if (typeof window.EventSource !== 'function') return startPolling();
  try {
    source = new EventSource(EVENTS);
  } catch {
    return startPolling();
  }
  source.addEventListener('open', () => {
    failures = 0;
    setLive('live');
  });
  source.addEventListener('tasks', (e) => {
    let data;
    try {
      data = JSON.parse(e.data);
    } catch {
      return;
    }
    if (!Array.isArray(data)) return;
    state.loading = false;
    state.loadError = false;
    applyTasks(data);
    render();
  });
  source.addEventListener('error', () => {
    failures += 1;
    if (source.readyState === EventSource.CLOSED || failures >= 3) {
      source.close();
      source = null;
      startPolling();
    } else {
      setLive('offline'); // el navegador reintenta solo
    }
  });
}

/* ---------- Paleta de comandos ---------- */

function paletteItems(raw) {
  const q = raw.trim();
  const tagMode = q.startsWith('#');
  const term = norm(tagMode ? q.slice(1).trim() : q);
  const items = [];

  if (!tagMode && term) {
    const tasks = state.tasks.filter(
      (t) => norm(t.title).includes(term) || t.tags.some((x) => norm(x).includes(term)),
    );
    for (const t of tasks.slice(0, MAX_PALETTE_TASKS)) {
      items.push({
        kind: t.done ? 'Tarea completada' : 'Tarea',
        label: t.title,
        run: () => revealTask(t.id),
      });
    }
  }

  if (!tagMode) {
    const actions = [
      ['Ir a Hoy', 'hoy vencidas hoy today', () => setView('today')],
      ['Ir a Enfoque', 'enfoque focus', () => setView('focus')],
      ['Ir a Lista', 'lista todas', () => setView('list')],
      ['Alternar tema', 'tema oscuro claro modo', toggleTheme],
    ];
    if (state.tag) actions.push(['Quitar filtro de etiqueta', 'etiqueta filtro', () => setTag(null)]);
    for (const [label, keywords, run] of actions) {
      if (!term || norm(`${label} ${keywords}`).includes(term)) {
        items.push({ kind: 'Acción', label, run });
      }
    }
  }

  for (const [key, display] of allTagEntries()) {
    const match = tagMode ? !term || norm(key).includes(term) : term && norm(key).includes(term);
    if (!match) continue;
    const active = state.tag === key;
    items.push({
      kind: 'Etiqueta',
      label: active ? `Quitar filtro #${display}` : `Filtrar por #${display}`,
      run: () => setTag(active ? null : key),
    });
  }

  if (q && !tagMode) {
    items.push({ kind: 'Crear', label: `Crear tarea «${q}»`, run: () => addTask(q, false) });
  }
  return items;
}

function openPalette() {
  if (palette.open) return;
  palette.open = true;
  palette.returnEl = document.activeElement;
  palette.active = 0;
  els.palette.hidden = false;
  els.main.inert = true;
  els.paletteInput.value = '';
  renderPalette();
  els.paletteInput.focus();
}

function closePalette(restoreFocus = true) {
  if (!palette.open) return;
  palette.open = false;
  els.palette.hidden = true;
  els.main.inert = false;
  const back = palette.returnEl;
  palette.returnEl = null;
  if (!restoreFocus) return;
  if (back && document.contains(back) && typeof back.focus === 'function') back.focus();
  else els.input.focus();
}

function renderPalette() {
  const items = paletteItems(els.paletteInput.value);
  palette.items = items;
  palette.active = 0;
  els.paletteList.replaceChildren(
    ...items.map((item, i) => {
      const li = el('li', 'palette-item');
      li.id = `palette-opt-${i}`;
      li.setAttribute('role', 'option');
      li.dataset.index = String(i);
      li.append(el('span', 'palette-label', item.label), el('span', 'palette-kind', item.kind));
      return li;
    }),
  );
  els.paletteList.hidden = items.length === 0;
  els.paletteEmpty.hidden = items.length > 0;
  setPaletteActive(0, false);
}

function setPaletteActive(index, scroll = true) {
  const nodes = els.paletteList.children;
  if (nodes.length === 0) {
    els.paletteInput.setAttribute('aria-activedescendant', '');
    return;
  }
  palette.active = (index + nodes.length) % nodes.length;
  for (let i = 0; i < nodes.length; i++) {
    const on = i === palette.active;
    nodes[i].classList.toggle('is-active', on);
    nodes[i].setAttribute('aria-selected', String(on));
  }
  const node = nodes[palette.active];
  els.paletteInput.setAttribute('aria-activedescendant', node.id);
  if (scroll && node.scrollIntoView) node.scrollIntoView({ block: 'nearest' });
}

function runPaletteItem(index) {
  const item = palette.items[index];
  if (!item) return;
  closePalette(true);
  item.run();
}

/* ---------- Teclado y eventos ---------- */

function bindEvents() {
  els.form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!state.adding) addTask(els.input.value, true);
  });
  els.input.addEventListener('input', () => {
    renderForm();
    renderPreview();
  });

  els.views.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-view]');
    if (btn) setView(btn.dataset.view);
  });
  els.filters.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (btn) setFilter(btn.dataset.filter);
  });
  els.tagChips.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tag]');
    if (btn) setTag(state.tag === btn.dataset.tag ? null : btn.dataset.tag);
  });
  els.tagClear.addEventListener('click', () => setTag(null));

  els.retryBtn.addEventListener('click', loadTasks);
  els.themeBtn.addEventListener('click', toggleTheme);
  els.paletteOpen.addEventListener('click', openPalette);

  // Delegación sobre la lista plana y sobre el enfoque agrupado.
  for (const root of [els.list, els.focusView]) {
    root.addEventListener('change', (e) => {
      if (e.target.matches('.check')) setDone(rowId(e.target), e.target.checked);
    });
    root.addEventListener('click', (e) => {
      const del = e.target.closest('.task-delete');
      if (del) return deleteTask(rowId(del));
      const tag = e.target.closest('.task-tag');
      if (tag) setTag(state.tag === tag.dataset.tag ? null : tag.dataset.tag);
    });
    root.addEventListener('dblclick', (e) => {
      const title = e.target.closest('.task-title');
      if (title) startEdit(rowId(title));
    });
    root.addEventListener('keydown', (e) => {
      if (e.target.matches('.task-title') && e.key === 'Enter') {
        e.preventDefault();
        startEdit(rowId(e.target));
        return;
      }
      if (e.target.matches('.edit-input')) {
        if (e.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          commitEdit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelEdit();
        }
      }
    });
    root.addEventListener('input', (e) => {
      if (state.editing && e.target.matches('.edit-input')) state.editing.value = e.target.value;
    });
    root.addEventListener('focusout', (e) => {
      if (rendering || !state.editing || !e.target.matches('.edit-input')) return;
      commitEdit();
    });
  }
  els.focusView.addEventListener(
    'toggle',
    (e) => {
      if (e.target.matches('.group-done') && state.filter !== 'done') state.doneOpen = e.target.open;
    },
    true,
  );

  // Paleta
  els.paletteInput.addEventListener('input', renderPalette);
  els.paletteInput.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPaletteActive(palette.active + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPaletteActive(palette.active - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runPaletteItem(palette.active);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closePalette(true);
    }
  });
  els.paletteClose.addEventListener('click', () => closePalette(true));
  els.paletteList.addEventListener('click', (e) => {
    const li = e.target.closest('.palette-item');
    if (li) runPaletteItem(Number(li.dataset.index));
  });
  els.paletteList.addEventListener('mousemove', (e) => {
    const li = e.target.closest('.palette-item');
    if (li && Number(li.dataset.index) !== palette.active) setPaletteActive(Number(li.dataset.index), false);
  });
  els.palette.addEventListener('mousedown', (e) => {
    if (e.target === els.palette) closePalette(true);
  });
  // Focus trap: el diálogo solo tiene dos controles enfocables.
  els.palette.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const stops = [els.paletteInput, els.paletteClose];
    const i = stops.indexOf(document.activeElement);
    e.preventDefault();
    const next = e.shiftKey
      ? (i <= 0 ? stops.length - 1 : i - 1)
      : (i === stops.length - 1 ? 0 : i + 1);
    stops[next].focus();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (palette.open) closePalette(true);
      else openPalette();
      return;
    }
    if (e.key === 'Escape' && !palette.open) dismissAllToasts();
  });
}

/* ---------- Arranque ---------- */

function init() {
  els.today.textContent = formatToday();
  initTheme();
  bindEvents();
  renderLive();
  render();
  loadTasks();
  connectLive();
  setInterval(refreshTimes, REFRESH_MS);
}

init();
