const STATUSES = [
  ['in_progress', 'In progress'],
  ['todo', 'To do'],
  ['done', 'Done'],
];
const SOURCES = {
  postgres: 'Read from Postgres',
  mixed: 'Postgres and built-in samples',
  sample: 'Built-in samples',
};
const HISTORY_LIMIT = 20;

const $ = (id) => document.getElementById(id);

const state = {
  projects: [],
  labels: [],
  tasks: [],
  comments: null,
  projectId: '',
  openTaskId: '',
  filters: { status: '', priority: '', label: '', q: '' },
  history: [],
  selected: null,
  view: 'json',
};

// Each list keeps its own counter, so a slow response cannot overwrite a newer one.
let taskRequest = 0;
let commentRequest = 0;

/** Every value goes in as text, never as HTML, because rows can be edited through the API. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name === 'class') node.className = value;
    else if (name === 'onclick') node.addEventListener('click', value);
    else node.setAttribute(name, value);
  }
  node.append(...children);
  return node;
}

function dot(color) {
  const node = el('span', { class: 'dot', 'aria-hidden': 'true' });
  node.style.setProperty('--label-color', color);
  return node;
}

function statusIcon(status) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', `icon status-${status}`);
  svg.setAttribute('aria-hidden', 'true');
  const add = (tag, attributes) => {
    const node = document.createElementNS(ns, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    svg.append(node);
  };
  const done = status === 'done';
  add('circle', { cx: 8, cy: 8, r: 6, fill: done ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': 1.6 });
  if (status === 'in_progress') add('path', { d: 'M8 4.6a3.4 3.4 0 0 1 0 6.8z', fill: 'currentColor' });
  if (done) {
    add('path', { d: 'M5.4 8.2l1.8 1.8 3.5-3.8', fill: 'none', stroke: '#0d0f11', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  }
  return svg;
}

function shortDate(value) {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// Requests

async function send(method, path, { body, show = true } = {}) {
  const started = performance.now();
  const entry = { method, path, body, status: 0, ms: 0, bytes: 0, source: '', json: null };
  try {
    const response = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    entry.status = response.status;
    entry.bytes = new Blob([text]).size;
    entry.source = SOURCES[response.headers.get('X-Demo-Source')] ?? '';
    try {
      entry.json = JSON.parse(text);
    } catch {
      entry.json = text;
    }
  } catch {
    entry.json = 'The request did not reach the server.';
  }
  entry.ms = Math.max(1, Math.round(performance.now() - started));

  state.history = [entry, ...state.history].slice(0, HISTORY_LIMIT);
  if (show || !state.selected) state.selected = entry;
  renderInspector();
  return entry;
}

function isOk(entry) {
  return entry.status >= 200 && entry.status < 300;
}

async function loadTasks({ show = true } = {}) {
  const request = ++taskRequest;
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(state.filters)) if (value) params.set(name, value);
  const query = params.toString();
  const entry = await send('GET', `/demo/projects/${state.projectId}/tasks${query ? `?${query}` : ''}`, { show });
  if (request !== taskRequest) return;
  if (!isOk(entry)) {
    renderFailure();
    return;
  }
  state.tasks = entry.json.data;
  if (!state.tasks.some((task) => task.id === state.openTaskId)) state.openTaskId = '';
  renderTasks();
}

async function openTask(taskId, { show = true } = {}) {
  const request = ++commentRequest;
  state.openTaskId = taskId;
  state.comments = null;
  renderTasks();
  if (!taskId) return;
  const entry = await send('GET', `/demo/tasks/${taskId}/comments`, { show });
  if (request !== commentRequest) return;
  state.comments = isOk(entry) ? entry.json.data : 'failed';
  renderTasks();
}

// Rendering

function renderSidebar() {
  $('projects').replaceChildren(
    ...state.projects.map((project) =>
      el(
        'li',
        {},
        el(
          'button',
          { type: 'button', 'aria-current': String(project.id === state.projectId), onclick: () => selectProject(project.id) },
          project.name,
          ...(project.status === 'archived' ? [el('span', { class: 'note' }, 'Archived')] : []),
        ),
      ),
    ),
  );
  $('labels').replaceChildren(
    ...state.labels.map((label) =>
      el(
        'li',
        {},
        el(
          'button',
          {
            type: 'button',
            'aria-pressed': String(label.id === state.filters.label),
            onclick: () => setFilter('label', state.filters.label === label.id ? '' : label.id),
          },
          dot(label.color),
          label.name,
        ),
      ),
    ),
  );
  const project = state.projects.find((row) => row.id === state.projectId);
  $('project-name').textContent = project?.name ?? '';
  $('project-description').textContent = project?.description ?? '';
}

function renderFilters() {
  for (const button of $('status-filter').children) {
    button.setAttribute('aria-pressed', String(button.dataset.status === state.filters.status));
  }
  $('priority-filter').value = state.filters.priority;
}

function renderDetail(task) {
  const detail = el('div', { class: 'detail' }, el('p', {}, task.description ?? 'No description.'));
  if (state.comments === 'failed') {
    detail.append(el('div', { class: 'comments' }, el('p', {}, 'Comments did not load. Close the task and open it again.')));
  } else if (state.comments?.length) {
    // The API returns newest first. A conversation reads better oldest first.
    const ordered = [...state.comments].reverse();
    detail.append(
      el(
        'div',
        { class: 'comments' },
        ...ordered.map((comment) =>
          el(
            'div',
            {},
            el(
              'div',
              { class: 'comment-head' },
              comment.authorName,
              el('time', { datetime: comment.createdAt }, shortDate(comment.createdAt)),
            ),
            el('p', {}, comment.body),
          ),
        ),
      ),
    );
  } else if (state.comments) {
    detail.append(el('div', { class: 'comments' }, el('p', {}, 'No comments yet.')));
  }
  return detail;
}

function renderTask(task) {
  const open = task.id === state.openTaskId;
  const priority = task.priority[0].toUpperCase() + task.priority.slice(1);
  const row = el(
    'button',
    {
      type: 'button',
      class: 'task-row',
      'aria-expanded': String(open),
      'data-task': task.id,
      onclick: () => void openTask(open ? '' : task.id),
    },
    statusIcon(task.status),
    el('span', { class: 'task-title' }, task.title),
    el(
      'span',
      { class: 'chips' },
      ...task.labels.map((label) => el('span', { class: 'chip' }, dot(label.color), label.name)),
    ),
    el('span', { class: `priority priority-${task.priority}` }, priority),
  );
  return el('li', { class: `task ${task.status}${open ? ' open' : ''}` }, row, ...(open ? [renderDetail(task)] : []));
}

function renderTasks() {
  const list = $('task-list');
  const focusedTask = document.activeElement?.dataset?.task;
  const count = state.tasks.length;
  $('task-count').textContent = `${count} ${count === 1 ? 'task' : 'tasks'}`;

  if (count === 0) {
    list.replaceChildren(
      el(
        'div',
        { class: 'empty' },
        el('p', {}, 'No tasks match these filters.'),
        el('button', { type: 'button', class: 'button', onclick: clearFilters }, 'Clear filters'),
      ),
    );
    return;
  }

  const groups = STATUSES.map(([status, name]) => [name, state.tasks.filter((task) => task.status === status)]);
  list.replaceChildren(
    ...groups
      .filter(([, tasks]) => tasks.length > 0)
      .flatMap(([name, tasks]) => [
        el('h3', { class: 'group-title' }, name, el('span', {}, String(tasks.length))),
        el('ul', {}, ...tasks.map(renderTask)),
      ]),
  );
  if (focusedTask) list.querySelector(`[data-task="${focusedTask}"]`)?.focus({ preventScroll: true });
}

function renderFailure() {
  $('task-count').textContent = '';
  $('task-list').replaceChildren(
    el(
      'div',
      { class: 'empty' },
      el('p', {}, 'The tasks did not load.'),
      el('button', { type: 'button', class: 'button', onclick: () => void start() }, 'Try again'),
    ),
  );
}

function formatJson(value) {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

function highlight(text) {
  const token = /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?\b/g;
  const nodes = [];
  let last = 0;
  for (const match of text.matchAll(token)) {
    nodes.push(text.slice(last, match.index));
    const kind = match[2] ? 'json-key' : match[1] ? 'json-string' : 'json-literal';
    nodes.push(el('span', { class: kind }, match[1] ?? match[0]), match[2] ?? '');
    last = match.index + match[0].length;
  }
  nodes.push(text.slice(last));
  return nodes;
}

function jsonLine(line) {
  const node = el('span', { class: 'json-line' }, ...highlight(line));
  node.style.setProperty('--hang', `${line.search(/\S|$/) + 2}ch`);
  return node;
}

function curlFor(entry) {
  const path = entry.path.replace(/^\/demo\//, '/v1/');
  const lines = [`curl '${location.origin}${path}'`, `  -H "Authorization: Bearer $UNKEY_API_KEY"`];
  if (entry.body) {
    lines.push(`  -H 'Content-Type: application/json'`, `  -d '${JSON.stringify(entry.body)}'`);
  }
  return lines.join(' \\\n');
}

function outputText() {
  if (!state.selected) return '';
  return state.view === 'curl' ? curlFor(state.selected) : formatJson(state.selected.json);
}

function renderInspector() {
  const entry = state.selected;
  if (!entry) return;
  $('method').textContent = entry.method;
  $('method').className = `method ${entry.method.toLowerCase()}`;
  $('path').textContent = entry.path;

  const size = entry.bytes < 1024 ? `${entry.bytes} B` : `${(entry.bytes / 1024).toFixed(1)} KB`;
  $('response-meta').replaceChildren(
    el('span', { class: isOk(entry) ? 'ok' : 'failed' }, entry.status ? String(entry.status) : 'Failed'),
    el('span', {}, `${entry.ms} ms`),
    el('span', {}, size),
    ...(entry.source ? [el('span', {}, entry.source)] : []),
  );

  $('view-json').setAttribute('aria-pressed', String(state.view === 'json'));
  $('view-curl').setAttribute('aria-pressed', String(state.view === 'curl'));
  const output = $('output');
  output.replaceChildren(...(state.view === 'json' ? outputText().split('\n').map(jsonLine) : [outputText()]));
  output.scrollTo(0, 0);

  $('history').replaceChildren(
    ...state.history.map((item) =>
      el(
        'li',
        {},
        el(
          'button',
          {
            type: 'button',
            title: item.path,
            'aria-current': String(item === entry),
            onclick: () => {
              state.selected = item;
              renderInspector();
            },
          },
          el('span', { class: `method ${item.method.toLowerCase()}` }, item.method),
          el('span', { class: 'history-path' }, item.path.replace(/0{8}-0000-4000-8000-0*/, '…')),
          el('span', { class: isOk(item) ? 'ok' : 'failed' }, item.status ? String(item.status) : 'Failed'),
        ),
      ),
    ),
  );
}

// Actions

function setFilter(name, value) {
  state.filters[name] = value;
  renderFilters();
  renderSidebar();
  void loadTasks();
}

function clearFilters() {
  state.filters = { status: '', priority: '', label: '', q: '' };
  $('search').value = '';
  renderFilters();
  renderSidebar();
  void loadTasks();
}

function selectProject(projectId) {
  state.projectId = projectId;
  state.openTaskId = '';
  renderSidebar();
  void loadTasks();
}

let searchTimer;
$('search').addEventListener('input', (event) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => setFilter('q', event.target.value.trim()), 200);
});
$('priority-filter').addEventListener('change', (event) => setFilter('priority', event.target.value));
$('status-filter').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (button) setFilter('status', button.dataset.status);
});
$('view-json').addEventListener('click', () => {
  state.view = 'json';
  renderInspector();
});
$('view-curl').addEventListener('click', () => {
  state.view = 'curl';
  renderInspector();
});
$('copy').addEventListener('click', async () => {
  const button = $('copy');
  try {
    await navigator.clipboard.writeText(outputText());
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Copy failed';
  }
  setTimeout(() => {
    button.textContent = 'Copy';
  }, 1500);
});
$('try-write').addEventListener('click', () => {
  if (!state.projectId) return;
  state.view = 'json';
  // On small screens the response sits below the task list.
  document.querySelector('.inspector').scrollIntoView({ block: 'start' });
  void send('POST', `/v1/projects/${state.projectId}/tasks`, { body: { title: 'Try the API', priority: 'high' } });
});

async function start() {
  const [projects, labels] = await Promise.all([
    send('GET', '/demo/projects', { show: false }),
    send('GET', '/demo/labels', { show: false }),
  ]);
  if (!isOk(projects) || !isOk(labels) || projects.json.data.length === 0) {
    renderFailure();
    return;
  }
  state.projects = projects.json.data;
  state.labels = labels.json.data;
  state.projectId = state.projects[0].id;
  renderSidebar();
  await loadTasks();
  const first = state.tasks.find((task) => task.status === 'in_progress');
  if (first && !state.openTaskId) await openTask(first.id, { show: false });
}

void start();
