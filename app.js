import { createWorkbook } from './workbook.js';
import { collectTags, completedSince, includeTag, tagKey, validTags } from './tags.js';

const icons = {
  spiral: '<path d="M12 12a2 2 0 0 0 0-4 4 4 0 0 0-4 4 5.5 5.5 0 0 0 5.5 5.5A6.5 6.5 0 0 0 20 11a8 8 0 0 0-8-8 9 9 0 0 0 0 18"/>',
  list: '<path d="M10 6h10M10 12h10M10 18h10M4 6h.1M4 12h.1M4 18h.1" stroke-width="2.2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  'circle-check': '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12 2.4 2.5 4.6-5"/>',
  device: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.4"/><path d="M10.5 18.3h3"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 4.3 4.3L19 7"/>',
  more: '<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>',
  slots: '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M8 10.5h8M8 14.5h5"/>',
  pencil: '<path d="m14.5 5.5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 3v6m4-6v6"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
};

const views = {
  active: 'Мои дела',
  open: 'Открытый список',
  waiting: 'В ожидании',
  done: 'Выполненные',
};
const states = ['active', 'open', 'waiting', 'done'];
const limitedStates = ['active', 'waiting'];
const moves = {
  open: ['active'],
  active: ['open', 'waiting', 'done'],
  waiting: ['open', 'active', 'done'],
  done: ['open'],
};
const limit = 5;
const storageKey = 'tochka.tasks.v1';
const tagStorageKey = 'tochka.tags.v1';
const datesKey = 'tochka.show-task-dates';
const byId = id => document.getElementById(id);
const editor = byId('editor');
const confirmation = byId('confirmation');
const toast = byId('toast');
const datesOption = byId('show-task-dates');
const tagFilters = { open: byId('open-tag-filter'), done: byId('done-tag-filter') };
const periodFilter = byId('done-period-filter');
const editorTagSelect = byId('edit-tag-select');
const newTagName = byId('new-tag-name');
const dateLabels = {
  createdAt: 'Создана',
  activatedAt: 'В актуальных с',
  completedAt: 'Закрыта',
};
const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'short', timeStyle: 'short',
});
let storageFailed = false;
let tasks = readTasks() ?? [];
let tagCatalog = readTagCatalog();
let editorTags = [];
let view = viewFromHash();
let menu;
let editContext;
let confirmAction;
let toastTimer;

function icon(name) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${icons[name]}</svg>`;
}

const spiralIcon = `<span data-icon="spiral">${icon('spiral')}</span>`;

document.querySelectorAll('[data-icon]').forEach(node => {
  node.innerHTML = icon(node.dataset.icon);
});

function readTasks() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(task => task && typeof task.id === 'string' && typeof task.title === 'string' && states.includes(task.status));
  } catch {
    storageFailed = true;
    return null;
  }
}

function readTagCatalog() {
  try {
    return validTags(JSON.parse(localStorage.getItem(tagStorageKey)));
  } catch {
    return [];
  }
}

function saveTagCatalog(library) {
  tagCatalog = Array.from(library.values());
  try {
    localStorage.setItem(tagStorageKey, JSON.stringify(tagCatalog));
  } catch {
    // Tag data also lives on each tagged task.
  }
}

function registerTags(library, tags) {
  const registered = new Map();
  for (const tag of tags) {
    const canonical = includeTag(library, tag.name, tag.hue);
    registered.set(tagKey(canonical.name), canonical);
  }
  return Array.from(registered.values());
}

function saveEditorTags(current, draft) {
  const library = collectTags([...readTagCatalog(), ...tagCatalog], current);
  const selected = registerTags(library, draft);
  if (library.size) saveTagCatalog(library);
  return selected;
}

function renderTagChoices(select, tags, placeholder) {
  const selected = select.value;
  const empty = document.createElement('option');
  empty.value = '';
  empty.textContent = placeholder;
  const options = Array.from(tags, ([key, tag]) => {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = tag.name;
    return option;
  }).sort((first, second) => first.textContent.localeCompare(second.textContent, 'ru'));
  select.replaceChildren(empty, ...options);
  select.value = tags.has(selected) ? selected : '';
}

function renderEditorTags(focusKey) {
  const available = collectTags(tagCatalog, tasks);
  const chips = document.createDocumentFragment();
  const colorTag = editorTags.at(-1);
  let focusTarget;
  for (const tag of editorTags) {
    const key = tagKey(tag.name);
    const selected = tag === colorTag;
    available.delete(key);
    const chip = document.createElement('span');
    chip.className = 'tag-chip';
    chip.style.setProperty('--tag-hue', tag.hue);
    chip.toggleAttribute('data-chosen-color', selected);

    const color = document.createElement('button');
    color.type = 'button';
    color.className = 'tag-color-choice';
    color.setAttribute('aria-label', `Цвет строки: ${tag.name}`);
    color.setAttribute('aria-pressed', String(selected));
    color.textContent = tag.name;
    color.addEventListener('click', () => selectEditorTag(tag, true));
    if (focusKey === key) focusTarget = color;

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'tag-remove';
    remove.setAttribute('aria-label', `Убрать тег ${tag.name}`);
    remove.innerHTML = icon('x');
    remove.addEventListener('click', () => {
      editorTags = editorTags.filter(item => tagKey(item.name) !== key);
      renderEditorTags();
      editorTagSelect.focus();
    });
    chip.append(color, remove);
    chips.append(chip);
  }
  byId('selected-tags').replaceChildren(chips);
  byId('tag-color-hint').hidden = editorTags.length < 2;
  renderTagChoices(editorTagSelect, available, 'Выбрать тег');
  focusTarget?.focus();
}

function selectEditorTag(tag, restoreFocus = false) {
  if (!tag) return;
  const key = tagKey(tag.name);
  editorTags = [...editorTags.filter(item => tagKey(item.name) !== key), tag];
  renderEditorTags(restoreFocus ? key : undefined);
}

function selectNewTag() {
  const name = newTagName.value.trim().replace(/\s+/g, ' ').normalize('NFC');
  if (!name) return;
  const library = collectTags(tagCatalog, tasks);
  registerTags(library, editorTags);
  newTagName.value = '';
  selectEditorTag(includeTag(library, name));
}

function saveTasks(next) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    storageFailed = false;
  } catch {
    storageFailed = true;
  }
}

async function updateTasks(change) {
  function applyChange() {
    const stored = storageFailed ? null : readTasks();
    const current = stored ?? tasks;
    const result = change(current);
    tasks = result.next ?? current;
    if (result.next) saveTasks(tasks);
    render();
    announce(storageFailed && result.next
      ? 'Сохранение недоступно. Скачайте копию задач перед закрытием приложения.'
      : result.message);
    return Boolean(result.next);
  }

  if (navigator.locks) {
    return navigator.locks.request(storageKey, applyChange);
  }
  return applyChange();
}

function setDateVisibility() {
  byId('boards').toggleAttribute('data-dates-hidden', !datesOption.checked);
}

function restoreDateVisibility() {
  try {
    datesOption.checked = localStorage.getItem(datesKey) !== 'false';
  } catch {
    datesOption.checked = true;
  }
  setDateVisibility();
}

datesOption.addEventListener('change', () => {
  setDateVisibility();
  try {
    localStorage.setItem(datesKey, String(datesOption.checked));
  } catch {
    // The option still applies for this session.
  }
});
restoreDateVisibility();

window.addEventListener('storage', event => {
  if (event.key === datesKey || event.key === null) restoreDateVisibility();
  if (event.key === storageKey || event.key === null) tasks = readTasks() ?? [];
  if (event.key === tagStorageKey || event.key === null) tagCatalog = readTagCatalog();
  if (event.key !== storageKey && event.key !== tagStorageKey && event.key !== null) return;
  if (editor.open && !editContext.targetStatus) renderEditorTags();
  render();
});

const plural = (number, forms) => {
  const lastTwo = number % 100;
  if (lastTwo >= 11 && lastTwo <= 14) return forms[2];
  const last = number % 10;
  return last === 1 ? forms[0] : last >= 2 && last <= 4 ? forms[1] : forms[2];
};

function announce(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.textContent = ''; }, 5000);
}

function viewFromHash() {
  const hash = location.hash.slice(1);
  return Object.hasOwn(views, hash) ? hash : 'active';
}

function navigate(nextView, preserveScroll = false) {
  if (view === nextView) return;
  history.pushState(null, '', `#${nextView}`);
  applyView(nextView);
  if (!preserveScroll) window.scrollTo(0, 0);
}

function applyView(nextView) {
  view = nextView;
  render();
}

window.addEventListener('popstate', () => applyView(viewFromHash()));
document.querySelectorAll('[data-view]').forEach(control => {
  control.addEventListener('click', event => {
    event.preventDefault();
    navigate(control.dataset.view);
  });
});

for (const control of [...Object.values(tagFilters), periodFilter]) {
  control.addEventListener('change', render);
}
editorTagSelect.addEventListener('change', () => {
  const library = collectTags(tagCatalog, tasks);
  selectEditorTag(library.get(editorTagSelect.value));
});
byId('add-tag').addEventListener('click', () => {
  selectNewTag();
  newTagName.focus();
});
newTagName.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing) return;
  event.preventDefault();
  selectNewTag();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && view === 'done' && periodFilter.value) render();
});

function filterTasks(items, selectedTag, days) {
  const now = new Date();
  const since = completedSince(days, now);
  return items.filter(task => {
    if (selectedTag && !validTags(task.tags).some(tag => tagKey(tag.name) === selectedTag)) return false;
    if (since === null) return true;
    const completed = Date.parse(task.completedAt);
    return completed >= since && completed <= now.getTime();
  });
}

function render() {
  const focusedControl = document.activeElement;
  const focusedRowId = focusedControl?.closest('[data-task-id]')?.dataset.taskId;
  const focusedClass = ['task-menu-button', 'row-action', 'task-status']
    .find(name => focusedControl?.classList.contains(name));
  closeMenu();
  byId('page-title').textContent = views[view];
  for (const button of document.querySelectorAll('.nav-item')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }

  const groups = { active: [], open: [], waiting: [], done: [] };
  for (const task of tasks) groups[task.status].push(task);
  groups.done.sort((first, second) => (second.completedAt ?? '').localeCompare(first.completedAt ?? ''));

  const library = collectTags(tagCatalog, tasks);
  for (const [status, select] of Object.entries(tagFilters)) {
    renderTagChoices(select, library, 'Все теги');
    groups[status] = filterTasks(groups[status], select.value, status === 'done' ? Number(periodFilter.value) : 0);
  }

  for (const status of states) {
    const items = groups[status];
    const visible = view === status;
    byId(`board-${status}`).hidden = !visible;
    if (!visible) {
      byId(`list-${status}`).replaceChildren();
      continue;
    }
    const rows = document.createDocumentFragment();
    for (const task of items) rows.append(renderTask(task, tagFilters[status]?.value));
    byId(`list-${status}`).replaceChildren(rows);
    const empty = byId(`empty-${status}`);
    if (empty) empty.hidden = items.length > 0;
    if (status === 'open' || status === 'done') {
      const filtered = tagFilters[status].value || (status === 'done' && periodFilter.value);
      empty.querySelector('p').textContent = filtered ? 'По выбранным фильтрам задач нет'
        : status === 'open' ? 'В открытом списке пока нет задач' : 'Выполненных задач пока нет';
    }
    if (limitedStates.includes(status)) renderCapacity(status, items.length);
  }

  byId('count-open').textContent = groups.open.length;
  byId('count-done').textContent = `${groups.done.length} ${plural(groups.done.length, ['задача', 'задачи', 'задач'])}`;

  if (focusedRowId && document.activeElement === document.body) {
    const row = Array.from(document.querySelectorAll('[data-task-id]')).find(item => item.dataset.taskId === focusedRowId);
    const matching = focusedClass && row?.querySelector(`button.${focusedClass}`);
    (matching || row?.querySelector('button') || document.querySelector('.nav-item[aria-current="page"]'))
      ?.focus({ preventScroll: true });
  }
}

function renderCapacity(status, count) {
  const capacity = byId(`capacity-${status}`);
  capacity.innerHTML = `<span>${count} / ${limit}</span><span class="capacity-track" aria-hidden="true"></span>`;
  const track = capacity.lastElementChild;
  for (let index = 0; index < limit; index += 1) {
    const segment = document.createElement('i');
    segment.classList.toggle('filled', index < count);
    track.append(segment);
  }

  const free = limit - count;
  const slots = byId(`slots-${status}`);
  slots.innerHTML = `<span data-icon="slots">${icon('slots')}</span><span></span>`;
  slots.lastElementChild.textContent = free > 0
    ? `${free} ${plural(free, ['свободное место', 'свободных места', 'свободных мест'])}`
    : 'Все места заняты';
}

function renderTaskDate(task, key) {
  const timestamp = task[key];
  if (!timestamp) return null;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return null;

  const line = document.createElement('span');
  line.className = 'task-date';
  const time = document.createElement('time');
  time.dateTime = date.toISOString();
  time.textContent = dateFormat.format(date);
  line.append(`${dateLabels[key]} `, time);
  return line;
}

function renderTask(task, filterTag) {
  const row = document.createElement('li');
  row.className = 'task-row';
  row.dataset.taskId = task.id;
  const tags = validTags(task.tags);
  const colorTag = tags.find(tag => tagKey(tag.name) === filterTag) ?? tags.at(-1);
  if (colorTag) {
    row.dataset.tagged = '';
    row.style.setProperty('--tag-hue', colorTag.hue);
  }

  const content = document.createElement('div');
  content.className = 'task-content';
  const title = document.createElement('span');
  title.className = 'task-title';
  title.textContent = task.title;
  content.append(title);
  if (task.note) {
    const note = document.createElement('span');
    note.className = 'task-note';
    note.textContent = task.note;
    content.append(note);
  }
  const dateKey = { active: 'activatedAt', done: 'completedAt' }[task.status];
  const relevantDate = (dateKey && renderTaskDate(task, dateKey)) ?? renderTaskDate(task, 'createdAt');
  if (relevantDate) content.append(relevantDate);

  if (task.status !== 'open') {
    const canComplete = task.status !== 'done';
    const statusControl = document.createElement(canComplete ? 'button' : 'span');
    statusControl.className = 'task-status';
    statusControl.innerHTML = `<span data-icon="check">${icon('check')}</span>`;
    if (canComplete) {
      statusControl.type = 'button';
      statusControl.title = 'Выполнить';
      statusControl.setAttribute('aria-label', `Выполнить: ${task.title}`);
      statusControl.addEventListener('click', () => moveTask(task.id, 'done'));
    } else {
      statusControl.classList.add('status-static');
      statusControl.setAttribute('aria-hidden', 'true');
    }
    row.append(statusControl);
  }
  row.append(content);

  if (task.status === 'open' || task.status === 'waiting') {
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'row-action';
    action.title = 'В актуальные';
    action.setAttribute('aria-label', `В актуальные: ${task.title}`);
    action.innerHTML = spiralIcon;
    action.addEventListener('click', () => moveTask(task.id, 'active'));
    row.append(action);
  }

  const more = document.createElement('button');
  more.className = 'icon-button task-menu-button';
  more.type = 'button';
  more.title = 'Действия с задачей';
  more.setAttribute('aria-label', `Действия: ${task.title}`);
  more.setAttribute('aria-expanded', 'false');
  more.innerHTML = `<span data-icon="more">${icon('more')}</span>`;
  more.addEventListener('click', () => openMenu(task, more));
  row.append(more);
  return row;
}

function openMenu(task, trigger) {
  if (menu?.trigger === trigger) {
    closeMenu();
    return;
  }
  closeMenu();

  const panel = document.createElement('div');
  panel.className = 'task-menu';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Действия с задачей');
  const actions = [
    ['pencil', 'Редактировать', () => showEditor(task)],
  ];
  if (task.status === 'active') {
    actions.push(['clock', 'Перенести в ожидание', () => showEditor(task, 'waiting')]);
  }
  if (task.status !== 'open') {
    actions.push(['list', 'Вернуть в открытый список', () => moveTask(task.id, 'open')]);
  }
  actions.push(['trash', 'Удалить', () => showConfirmation(
    'Удалить задачу?',
    task.title,
    () => updateTasks(current => ({
      next: current.filter(item => item.id !== task.id),
      message: 'Задача удалена',
    })),
  )]);

  for (const [glyph, label, action] of actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = `<span data-icon="${glyph}">${icon(glyph)}</span><span>${label}</span>`;
    button.classList.toggle('danger-item', glyph === 'trash');
    button.addEventListener('click', () => {
      closeMenu(true);
      action();
    });
    panel.append(button);
  }

  document.body.append(panel);
  const rect = trigger.getBoundingClientRect();
  const top = rect.bottom + panel.offsetHeight + 8 <= window.innerHeight
    ? rect.bottom + 4
    : Math.max(8, rect.top - panel.offsetHeight - 4);
  panel.style.top = `${top}px`;
  panel.style.left = `${Math.max(8, rect.right - panel.offsetWidth)}px`;
  trigger.setAttribute('aria-expanded', 'true');
  menu = { trigger, panel };
  panel.firstElementChild.focus({ preventScroll: true });
}

function closeMenu(restoreFocus = false) {
  if (!menu) return;
  const { trigger, panel } = menu;
  menu = null;
  trigger.setAttribute('aria-expanded', 'false');
  panel.remove();
  if (restoreFocus) trigger.focus({ preventScroll: true });
}

document.addEventListener('pointerdown', event => {
  if (menu && !menu.panel.contains(event.target) && !menu.trigger.contains(event.target)) closeMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu) {
    event.preventDefault();
    closeMenu(true);
  }
});
document.addEventListener('focusin', event => {
  if (menu && !menu.panel.contains(event.target) && !menu.trigger.contains(event.target)) closeMenu();
});
window.addEventListener('resize', () => closeMenu());
window.addEventListener('scroll', () => closeMenu(), { passive: true });

function noSpace(status) {
  return status === 'waiting'
    ? 'В ожидании уже пять задач. Освободите место, чтобы перенести ещё одну.'
    : 'В актуальных уже пять задач. Освободите место, чтобы перенести ещё одну.';
}

function moveTask(id, status, changes = {}) {
  return updateTasks(current => {
    const task = current.find(item => item.id === id);
    if (!task) return { message: 'Задача уже удалена' };
    if (!moves[task.status].includes(status)) return { message: 'Статус задачи уже изменился' };
    if (limitedStates.includes(status) && current.filter(item => item.status === status).length >= limit) {
      return { message: noSpace(status) };
    }
    const changedAt = new Date().toISOString();
    const nextTask = {
      ...task,
      ...changes,
      status,
      activatedAt: status === 'active' ? changedAt : task.activatedAt,
      completedAt: status === 'done' ? changedAt : '',
    };
    const next = current.filter(item => item.id !== id);
    if (status === 'open') next.unshift(nextTask);
    else next.push(nextTask);
    const message = {
      open: 'Задача возвращена в открытый список',
      active: 'Задача в актуальных',
      waiting: 'Задача в ожидании',
      done: 'Задача выполнена',
    };
    return { next, message: message[status] };
  });
}

function setEditorError(message) {
  const error = byId('editor-error');
  error.textContent = message;
  error.hidden = !message;
}

function showEditor(task, targetStatus) {
  if (targetStatus === 'waiting' && tasks.filter(item => item.status === 'waiting').length >= limit) {
    announce(noSpace(targetStatus));
    return;
  }
  editContext = { task, targetStatus };
  const adding = !task;
  const title = byId('edit-title');
  const note = byId('edit-note');
  byId('editor-title').textContent = adding ? 'Добавить задачу' : targetStatus ? 'Перенести в ожидание' : 'Редактировать задачу';
  title.value = task?.title ?? '';
  title.readOnly = Boolean(targetStatus);
  note.value = task?.note ?? '';
  byId('editor-note').hidden = adding;
  byId('editor-tags').hidden = Boolean(targetStatus);
  editorTags = validTags(task?.tags);
  newTagName.value = '';
  if (!targetStatus) renderEditorTags();
  const history = byId('task-history');
  const dates = task && !targetStatus
    ? Object.keys(dateLabels).map(key => renderTaskDate(task, key)).filter(Boolean)
    : [];
  history.replaceChildren(...dates);
  history.hidden = dates.length === 0;
  byId('note-label').textContent = targetStatus ? 'Чего ждёте? (необязательно)' : 'Заметка';
  byId('save-edit').textContent = adding ? 'Добавить' : targetStatus ? 'Перенести' : 'Сохранить';
  setEditorError('');
  editor.showModal();
  (targetStatus ? note : title).focus();
}

byId('editor-form').addEventListener('submit', async event => {
  event.preventDefault();
  const title = byId('edit-title').value.trim();
  const note = byId('edit-note').value.trim();
  if (!title) {
    setEditorError('Введите название задачи');
    byId('edit-title').focus();
    return;
  }
  const { task, targetStatus } = editContext;
  if (!targetStatus) selectNewTag();
  const draftTags = [...editorTags];
  const submit = byId('save-edit');
  submit.disabled = true;
  setEditorError('');
  try {
    let saved;
    if (!task) {
      const newTask = {
        id: crypto.randomUUID(),
        title,
        note: '',
        status: 'open',
        createdAt: new Date().toISOString(),
        completedAt: '',
      };
      saved = await updateTasks(current => ({
        next: [{ ...newTask, tags: saveEditorTags(current, draftTags) }, ...current],
        message: 'Задача добавлена в открытый список',
      }));
    } else {
      const changes = { title, note };
      saved = targetStatus
        ? await moveTask(task.id, targetStatus, changes)
        : await updateTasks(current => {
          if (!current.some(item => item.id === task.id)) return { message: 'Задача уже удалена' };
          const tags = saveEditorTags(current, draftTags);
          return {
            next: current.map(item => item.id === task.id ? { ...item, ...changes, tags } : item),
            message: 'Изменения сохранены',
          };
        });
    }
    if (saved) editor.close();
    else setEditorError(toast.textContent);
  } finally {
    submit.disabled = false;
  }
});
editor.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => editor.close()));

function showConfirmation(title, message, action) {
  byId('confirmation-title').textContent = title;
  byId('confirmation-text').textContent = message;
  confirmAction = action;
  confirmation.returnValue = '';
  confirmation.showModal();
}

confirmation.addEventListener('close', () => {
  if (confirmation.returnValue === 'confirm') confirmAction?.();
  confirmAction = undefined;
});

byId('new-task').addEventListener('click', () => showEditor());
for (const id of ['edit-title', 'edit-note']) byId(id).maxLength = 32767;

function downloadFile(content, type, filename) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([content], { type }));
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const fileDate = () => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(part => String(part).padStart(2, '0'))
    .join('-');
};

function readTaskBackup(source) {
  const backup = JSON.parse(source);
  if (backup?.format !== 'moi-dela-tasks' || backup.version !== 1 || !Array.isArray(backup.tasks)) {
    throw new Error('Invalid task backup');
  }

  const tasks = backup.tasks.map(task => {
    if (!task || typeof task.id !== 'string' || !task.id
      || typeof task.title !== 'string' || !task.title.trim() || !states.includes(task.status)
      || (task.note != null && typeof task.note !== 'string')) {
      throw new Error('Invalid task record');
    }

    const dates = {};
    for (const key of Object.keys(dateLabels)) {
      const timestamp = task[key];
      if (timestamp != null && timestamp !== ''
        && (typeof timestamp !== 'string' || !Number.isFinite(Date.parse(timestamp)))) {
        throw new Error('Invalid task date');
      }
      dates[key] = timestamp ?? '';
    }
    return { id: task.id, title: task.title, note: task.note ?? '', status: task.status, tags: validTags(task.tags), ...dates };
  });
  return { tasks, tags: validTags(backup.tags) };
}

function addTaskBackup(current, backup) {
  const library = collectTags([...readTagCatalog(), ...tagCatalog], current);
  const previousSize = library.size;
  registerTags(library, backup.tags);
  const ids = new Set(current.map(task => task.id));
  const counts = { active: 0, waiting: 0 };
  for (const task of current) {
    if (limitedStates.includes(task.status)) counts[task.status] += 1;
  }

  const additions = [];
  let overflow = 0;
  for (const record of backup.tasks) {
    const tags = registerTags(library, record.tags);
    if (ids.has(record.id)) continue;
    ids.add(record.id);
    const task = { ...record, tags };
    if (limitedStates.includes(task.status)) {
      if (counts[task.status] >= limit) {
        additions.push({ ...task, status: 'open' });
        overflow += 1;
        continue;
      }
      counts[task.status] += 1;
    }
    additions.push(task);
  }

  const addedTags = library.size > previousSize;
  if (addedTags) saveTagCatalog(library);
  if (!additions.length) {
    if (addedTags) return { message: 'Теги загружены' };
    return { message: backup.tasks.length ? 'Эти задачи уже есть в списках' : 'В копии нет задач' };
  }

  return {
    next: [...current, ...additions],
    message: overflow
      ? `Задачи загружены. Из-за лимита в открытый список добавлено ${overflow} ${plural(overflow, ['дело', 'дела', 'дел'])}.`
      : 'Задачи загружены',
  };
}

byId('export').addEventListener('click', () => {
  downloadFile(
    createWorkbook(tasks),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    `Мои дела — ${fileDate()}.xlsx`,
  );
  announce('Файл Excel подготовлен');
});

const transfer = byId('transfer');
const backupInput = byId('backup-file');
const backupStatus = byId('backup-status');

byId('open-transfer').addEventListener('click', () => {
  backupStatus.textContent = '';
  transfer.showModal();
});
byId('close-transfer').addEventListener('click', () => transfer.close());

byId('download-backup').addEventListener('click', () => {
  const backup = {
    format: 'moi-dela-tasks',
    version: 1,
    tasks: tasks.filter(task => !task.example),
    tags: Array.from(collectTags(tagCatalog, tasks).values()),
  };
  downloadFile(JSON.stringify(backup), 'application/json', `moi-dela-${fileDate()}.json`);
  backupStatus.textContent = 'Копия подготовлена. Загрузите её в приложении на новом адресе.';
});

byId('select-backup').addEventListener('click', () => backupInput.click());
backupInput.addEventListener('change', async () => {
  const file = backupInput.files[0];
  backupInput.value = '';
  if (!file) return;

  try {
    const backup = readTaskBackup(await file.text());
    const added = await updateTasks(current => addTaskBackup(current, backup));
    if (added && !storageFailed) transfer.close();
    else backupStatus.textContent = toast.textContent;
  } catch {
    backupStatus.textContent = 'Выберите JSON-файл, скачанный через «Скачать копию».';
  }
});

render();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
