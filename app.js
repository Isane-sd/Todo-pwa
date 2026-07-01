/* ---------------------------------------------------------
   Списки и заметки — локальное PWA-приложение
   Все данные (пункты, комментарии, фото) хранятся в IndexedDB
   прямо на устройстве. Ничего не отправляется в сеть.
--------------------------------------------------------- */

const DB_NAME = 'lists-app-db';
const DB_VERSION = 1;
const ACCENTS = ['amber', 'teal', 'coral', 'violet', 'sage'];

let db = null;
let currentItemId = null;
let currentImageUrls = []; // object URLs to revoke on view change

/* ---------------- IndexedDB helpers ---------------- */

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const _db = e.target.result;
      if (!_db.objectStoreNames.contains('items')) {
        const items = _db.createObjectStore('items', { keyPath: 'id', autoIncrement: true });
        items.createIndex('order', 'order');
      }
      if (!_db.objectStoreNames.contains('images')) {
        const images = _db.createObjectStore('images', { keyPath: 'id', autoIncrement: true });
        images.createIndex('itemId', 'itemId');
      }
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => reject(e.target.error);
  });
}

function tx(storeNames, mode = 'readonly') {
  return db.transaction(storeNames, mode);
}

function getAllItems() {
  return new Promise((resolve, reject) => {
    const store = tx('items').objectStore('items');
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result.sort((a, b) => a.order - b.order));
    req.onerror = () => reject(req.error);
  });
}

function getItem(id) {
  return new Promise((resolve, reject) => {
    const req = tx('items').objectStore('items').get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function putItem(item) {
  return new Promise((resolve, reject) => {
    const req = tx('items', 'readwrite').objectStore('items').put(item);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function deleteItemRecord(id) {
  return new Promise((resolve, reject) => {
    const req = tx('items', 'readwrite').objectStore('items').delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function getImagesForItem(itemId) {
  return new Promise((resolve, reject) => {
    const store = tx('images').objectStore('images');
    const idx = store.index('itemId');
    const req = idx.getAll(IDBKeyRange.only(itemId));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function addImage(itemId, blob, name) {
  return new Promise((resolve, reject) => {
    const req = tx('images', 'readwrite').objectStore('images').add({ itemId, blob, name, createdAt: Date.now() });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function deleteImage(id) {
  return new Promise((resolve, reject) => {
    const req = tx('images', 'readwrite').objectStore('images').delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function deleteImagesForItem(itemId) {
  return getImagesForItem(itemId).then((imgs) =>
    Promise.all(imgs.map((img) => deleteImage(img.id)))
  );
}

/* ---------------- Utility ---------------- */

function $(sel) { return document.querySelector(sel); }

function showToast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.remove('show'), 1600);
}

function formatDate(ts) {
  const d = new Date(ts);
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
}

function revokeCurrentImageUrls() {
  currentImageUrls.forEach((u) => URL.revokeObjectURL(u));
  currentImageUrls = [];
}

/* ---------------- List view ---------------- */

async function renderList() {
  const items = await getAllItems();
  const container = $('#list-container');
  container.innerHTML = '';

  $('#list-count').textContent = items.length === 0
    ? 'пока пусто'
    : `${items.length} ${pluralize(items.length)}`;

  if (items.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="glyph">🗂️</div>
        <p>Список пуст</p>
        <span>Добавьте первый пункт внизу экрана</span>
      </div>`;
    return;
  }

  for (const item of items) {
    const card = document.createElement('div');
    card.className = 'card' + (item.done ? ' done' : '');
    card.style.setProperty('--card-accent', `var(--${item.color})`);
    card.dataset.id = item.id;

    const hasComment = !!(item.comment && item.comment.trim().length > 0);

    card.innerHTML = `
      ${hasComment ? '<div class="fold"></div>' : ''}
      <button class="checkbox ${item.done ? 'checked' : ''}" aria-label="Отметить выполненным">
        <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
      </button>
      <div class="card-title">${escapeHtml(item.title)}</div>
    `;

    card.querySelector('.checkbox').addEventListener('click', async (e) => {
      e.stopPropagation();
      item.done = !item.done;
      await putItem(item);
      renderList();
    });

    card.addEventListener('click', () => openDetail(item.id));

    container.appendChild(card);
  }
}

function pluralize(n) {
  const mod10 = n % 10, mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'пункт';
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return 'пункта';
  return 'пунктов';
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

async function addNewItem() {
  const input = $('#new-item-input');
  const title = input.value.trim();
  if (!title) return;

  const items = await getAllItems();
  const color = ACCENTS[items.length % ACCENTS.length];
  const maxOrder = items.reduce((m, i) => Math.max(m, i.order || 0), 0);

  await putItem({
    title,
    done: false,
    comment: '',
    color,
    order: maxOrder + 1,
    createdAt: Date.now()
  });

  input.value = '';
  renderList();
}

/* ---------------- Detail view ---------------- */

async function openDetail(id) {
  currentItemId = id;
  const item = await getItem(id);
  if (!item) return;

  $('#view-list').classList.add('hidden');
  $('#view-detail').classList.remove('hidden');
  window.scrollTo(0, 0);

  const titleEl = $('#detail-title');
  titleEl.value = item.title;
  titleEl.style.setProperty('--card-accent', `var(--${item.color})`);
  autoGrow(titleEl);

  $('#detail-meta').textContent = `Добавлено ${formatDate(item.createdAt || Date.now())}`;
  $('#detail-comment').value = item.comment || '';
  $('#detail-comment').style.setProperty('--card-accent', `var(--${item.color})`);
  $('#save-hint').textContent = '';

  await renderGallery(id);
}

function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

async function renderGallery(itemId) {
  revokeCurrentImageUrls();
  const images = await getImagesForItem(itemId);
  const container = $('#gallery-container');
  // remove existing thumbs, keep the add-photo tile + hidden input
  container.querySelectorAll('.thumb').forEach((t) => t.remove());

  for (const img of images) {
    const url = URL.createObjectURL(img.blob);
    currentImageUrls.push(url);

    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    thumb.innerHTML = `
      <img src="${url}" alt="${escapeHtml(img.name || 'фото')}" />
      <button class="thumb-remove" aria-label="Удалить фото">✕</button>
    `;
    thumb.querySelector('img').addEventListener('click', () => openLightbox(url));
    thumb.querySelector('.thumb-remove').addEventListener('click', async (e) => {
      e.stopPropagation();
      await deleteImage(img.id);
      showToast('Фото удалено');
      renderGallery(itemId);
    });

    container.insertBefore(thumb, container.firstChild);
  }
}

function openLightbox(url) {
  $('#lightbox-img').src = url;
  $('#lightbox').classList.remove('hidden');
}

function closeLightbox() {
  $('#lightbox').classList.add('hidden');
  $('#lightbox-img').src = '';
}

function backToList() {
  revokeCurrentImageUrls();
  currentItemId = null;
  $('#view-detail').classList.add('hidden');
  $('#view-list').classList.remove('hidden');
  renderList();
}

/* Debounced autosave for title + comment */
let saveTimer = null;
function scheduleSave() {
  $('#save-hint').textContent = 'сохранение…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    if (!currentItemId) return;
    const item = await getItem(currentItemId);
    if (!item) return;
    const newTitle = $('#detail-title').value.trim() || item.title;
    item.title = newTitle;
    item.comment = $('#detail-comment').value;
    await putItem(item);
    $('#save-hint').textContent = 'сохранено';
    setTimeout(() => { if ($('#save-hint').textContent === 'сохранено') $('#save-hint').textContent = ''; }, 1200);
  }, 500);
}

async function deleteCurrentItem() {
  if (!currentItemId) return;
  const item = await getItem(currentItemId);
  const label = item ? `«${item.title}»` : 'этот пункт';
  if (!confirm(`Удалить ${label}? Комментарий и фото тоже будут удалены.`)) return;

  await deleteImagesForItem(currentItemId);
  await deleteItemRecord(currentItemId);
  showToast('Пункт удалён');
  backToList();
}

async function handlePhotoInput(fileList) {
  if (!currentItemId || !fileList.length) return;
  for (const file of fileList) {
    if (!file.type.startsWith('image/')) continue;
    await addImage(currentItemId, file, file.name);
  }
  showToast(fileList.length > 1 ? 'Фото добавлены' : 'Фото добавлено');
  await renderGallery(currentItemId);
}

/* ---------------- Wire up events ---------------- */

function initEvents() {
  $('#add-item-btn').addEventListener('click', addNewItem);
  $('#new-item-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addNewItem();
  });

  $('#back-btn').addEventListener('click', backToList);

  $('#detail-title').addEventListener('input', (e) => {
    autoGrow(e.target);
    scheduleSave();
  });
  $('#detail-comment').addEventListener('input', scheduleSave);

  $('#photo-input').addEventListener('change', (e) => {
    handlePhotoInput(e.target.files);
    e.target.value = '';
  });

  $('#delete-item-btn').addEventListener('click', deleteCurrentItem);

  $('#lightbox-close').addEventListener('click', closeLightbox);
  $('#lightbox').addEventListener('click', (e) => {
    if (e.target.id === 'lightbox') closeLightbox();
  });
}

/* ---------------- Boot ---------------- */

function initUpdateButton() {
  const btn = $('#update-btn');
  if (!('serviceWorker' in navigator)) {
    btn.style.display = 'none';
    return;
  }

  btn.addEventListener('click', async () => {
    if (!navigator.onLine) {
      showToast('Нет сети — обновление недоступно');
      return;
    }
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || !reg.active) {
      showToast('Служба ещё не готова, попробуйте позже');
      return;
    }
    showToast('Проверка обновлений…');

    const onMessage = (event) => {
      if (event.data === 'UPDATE_DONE') {
        showToast('Обновлено — перезапуск…');
        setTimeout(() => location.reload(), 700);
      } else if (event.data === 'UPDATE_FAILED') {
        showToast('Не удалось обновиться');
      }
      navigator.serviceWorker.removeEventListener('message', onMessage);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    reg.active.postMessage('CHECK_UPDATE');
  });
}

async function boot() {
  db = await openDB();
  initEvents();
  initUpdateButton();
  await renderList();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('service-worker.js').catch(() => {
      /* offline-first app still works without SW registration succeeding */
    });
  }
}

boot();
