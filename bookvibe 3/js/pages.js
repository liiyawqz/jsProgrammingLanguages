/* ==========================================================================
   pages.js — логика страниц: кнопки «В корзину» / «На полку», каталог
   с фильтрами, корзина, полка, рекомендации, рецензии, автор, поиск.
   Каждый блок запускается только на своей странице.
   ========================================================================== */

/* ---------- Общая карточка книги ---------- */
function renderCard(b) {
  return `
    <article class="card" data-book-id="${b.id}" data-genre="${esc(b.genre)}"
             data-rating="${b.rating}" data-price="${b.price}" data-author="${esc(b.author)}">
      <a href="book.html?id=${b.id}">
        <img class="cover g${b.id}" src="${esc(b.cover)}" alt="Обложка книги ${esc(b.title)}">
      </a>
      <div>
        <h3><a href="book.html?id=${b.id}">${esc(b.title)}</a></h3>
        <p class="by">${esc(b.author)}</p>
      </div>
      <div class="row">
        <span class="stars" style="--r:${b.rating}" aria-label="Рейтинг ${b.rating} из 5"></span>
        <b>${formatPrice(b.price)}</b>
      </div>
      <div class="acts">
        <button class="btn sm" data-js="add-to-cart">В корзину</button>
        <button class="btn sm ghost" data-js="mark-read">На полку</button>
      </div>
    </article>`;
}

function emptyState(title, text, link = '') {
  return `<div class="panel empty">
      <h3>${title}</h3>
      <p>${text}</p>
      ${link}
    </div>`;
}

function loadError(err) {
  return emptyState('Не удалось загрузить книги', esc(err.message));
}

/* ---------- Состояние кнопок на карточках ---------- */
function syncBookButtons() {
  document.querySelectorAll('[data-js="add-to-cart"]').forEach(btn => {
    const holder = btn.closest('[data-book-id]');
    if (!holder) return;
    const qty = Cart.qtyOf(holder.dataset.bookId);
    btn.textContent = qty ? `В корзине · ${qty}` : 'В корзину';
    btn.classList.toggle('in-cart', qty > 0);
  });

  document.querySelectorAll('[data-js="mark-read"]').forEach(btn => {
    const holder = btn.closest('[data-book-id]');
    if (!holder) return;
    const item = Shelf.get(holder.dataset.bookId);
    btn.textContent = item ? '✓ ' + SHELF_STATUSES[item.status] : 'На полку';
    btn.classList.toggle('on-shelf', Boolean(item));
  });
}

document.addEventListener('store:change', syncBookButtons);
window.addEventListener('storage', syncBookButtons);

/* Данные книги для корзины/полки: свежие из каталога, если он доступен */
async function resolveBook(el) {
  const fromCard = bookFromElement(el);
  if (!fromCard) return null;
  try {
    const fresh = await BooksStore.getById(fromCard.id);
    if (fresh) return bookSnapshot(fresh);
  } catch (err) {
    // JSON недоступен (например, file://) — хватит данных из карточки
  }
  return fromCard;
}

/* Клики по кнопкам «В корзину» и «На полку» на любой странице */
document.addEventListener('click', async e => {
  const cartBtn = e.target.closest('[data-js="add-to-cart"]');
  if (cartBtn) {
    const book = await resolveBook(cartBtn);
    if (!book) return;
    Cart.add(book);
    return;
  }

  const shelfBtn = e.target.closest('[data-js="mark-read"]');
  if (shelfBtn) {
    const book = await resolveBook(shelfBtn);
    if (!book) return;
    const result = await Modal.shelfForm({ book });
    if (result === 'saved') {
      document.dispatchEvent(new CustomEvent('shelf:saved', { detail: { button: shelfBtn } }));
    }
  }
});

/* Старые ссылки вида href="book.html" ведут на нужную книгу */
function fixBookLinks() {
  document.querySelectorAll('[data-book-id] a[href="book.html"]').forEach(a => {
    a.href = 'book.html?id=' + a.closest('[data-book-id]').dataset.bookId;
  });
}

/* ---------- Поиск в шапке: подсказки и горячая клавиша «/» ---------- */
function initSearch() {
  const input = document.querySelector('[data-js="search"]');
  const box = document.querySelector('[data-js="search-suggest"]');
  if (!input || !box) return;

  input.addEventListener('input', async () => {
    const q = input.value.trim().toLowerCase();
    if (q.length < 2) { box.hidden = true; return; }

    let books = [];
    try { books = await BooksStore.load(); } catch (err) { return; }

    const found = books.filter(b =>
      b.title.toLowerCase().includes(q) ||
      b.author.toLowerCase().includes(q) ||
      (GENRES[b.genre] || '').toLowerCase().includes(q)
    ).slice(0, 6);

    box.innerHTML = found.length
      ? found.map(b => `
          <a class="suggest-item" href="book.html?id=${b.id}">
            <img src="${esc(b.cover)}" alt="">
            <span><b>${esc(b.title)}</b><small>${esc(b.author)}</small></span>
          </a>`).join('')
      : '<p class="suggest-empty">Ничего не нашли — нажмите Enter, чтобы искать в каталоге</p>';
    box.hidden = false;
  });

  // Прячем подсказки, когда фокус ушёл из поиска
  input.closest('form').addEventListener('focusout', e => {
    if (!e.currentTarget.contains(e.relatedTarget)) box.hidden = true;
  });

  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') box.hidden = true;
  });

  document.addEventListener('keydown', e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (e.key === '/' && !typing && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      input.focus();
    }
  });
}

/* ---------- Каталог ---------- */
const COLLECTIONS = {
  rain:     { title: 'Дождливый вторник',   ids: [5, 1, 7, 8] },
  dystopia: { title: 'Антиутопии без сна',  genres: ['dystopia', 'scifi'] },
  weekend:  { title: 'За выходные',         ids: [7, 8, 5] },
  classic:  { title: 'Классика без скуки',  genres: ['classic'] },
  fantasy:  { title: 'Фэнтези для начала',  genres: ['fantasy', 'scifi'] },
  smart:    { title: 'Умно и увлекательно', genres: ['nonfiction'] }
};

async function initCatalog() {
  const form = document.querySelector('[data-js="filters"]');
  const grid = document.querySelector('[data-js="book-grid"]');
  if (!form || !grid) return;

  const countEl = document.querySelector('[data-js="results-count"]');
  const sortEl = document.querySelector('[data-js="sort"]');
  const emptyEl = document.querySelector('[data-js="empty-state"]');
  const activeEl = document.querySelector('[data-js="active-filter"]');
  const priceEl = form.elements.price;
  const priceOut = document.querySelector('[data-js="price-out"]');

  const params = new URLSearchParams(location.search);
  let query = (params.get('q') || '').trim();
  let collection = COLLECTIONS[params.get('collection')] ? params.get('collection') : '';

  // Жанр из ссылки (?genre=classic) отмечаем в фильтре
  const genreParam = params.get('genre');
  if (genreParam) {
    const box = form.querySelector(`input[name="genre"][value="${CSS.escape(genreParam)}"]`);
    if (box) box.checked = true;
  }
  const searchInput = document.querySelector('[data-js="search"]');
  if (searchInput && query) searchInput.value = query;

  let books;
  try {
    books = await BooksStore.load();
  } catch (err) {
    grid.innerHTML = loadError(err);
    return;
  }

  // Ползунок цены подстраиваем под самую дорогую книгу
  const maxPrice = Math.ceil(Math.max(...books.map(b => b.price)) / 50) * 50;
  priceEl.max = maxPrice;
  priceEl.value = maxPrice;
  priceEl.defaultValue = maxPrice;

  function matchesCollection(b) {
    if (!collection) return true;
    const c = COLLECTIONS[collection];
    return c.ids ? c.ids.includes(b.id) : c.genres.includes(b.genre);
  }

  function matchesQuery(b) {
    if (!query) return true;
    const q = query.toLowerCase();
    return b.title.toLowerCase().includes(q) ||
      b.author.toLowerCase().includes(q) ||
      (GENRES[b.genre] || '').toLowerCase().includes(q);
  }

  function renderActive() {
    const parts = [];
    if (query) parts.push(`Поиск: «${esc(query)}»`);
    if (collection) parts.push(`Подборка: ${esc(COLLECTIONS[collection].title)}`);
    activeEl.innerHTML = parts.length
      ? `${parts.join(' · ')} <button type="button" class="link-btn" data-js="clear-active">× сбросить</button>`
      : '';
    activeEl.hidden = !parts.length;
  }

  function render() {
    const genres = [...form.querySelectorAll('input[name="genre"]:checked')].map(i => i.value);
    const minRating = Number(form.elements.rating.value);
    const price = Number(priceEl.value);
    priceOut.textContent = price;

    let list = books.filter(b =>
      (!genres.length || genres.includes(b.genre)) &&
      b.rating >= minRating &&
      b.price <= price &&
      matchesQuery(b) &&
      matchesCollection(b)
    );

    const sorters = {
      popular: (a, b) => a.id - b.id,
      rating: (a, b) => b.rating - a.rating,
      'price-asc': (a, b) => a.price - b.price,
      'price-desc': (a, b) => b.price - a.price
    };
    list = list.sort(sorters[sortEl.value] || sorters.popular);

    grid.innerHTML = list.map(renderCard).join('');
    countEl.textContent = 'Найдено: ' + list.length;
    emptyEl.hidden = list.length > 0;
    syncBookButtons();
  }

  form.addEventListener('input', render);
  sortEl.addEventListener('change', render);

  // «Сбросить» очищает и фильтры, и поиск/подборку из адреса
  form.addEventListener('reset', () => {
    query = '';
    collection = '';
    if (searchInput) searchInput.value = '';
    history.replaceState(null, '', 'catalog.html');
    setTimeout(() => { renderActive(); render(); });
  });

  activeEl.addEventListener('click', e => {
    if (e.target.closest('[data-js="clear-active"]')) form.reset();
  });

  renderActive();
  render();
}

/* ---------- Корзина ---------- */
const PROMO_CODES = { VIBE10: 10 }; // промокод → скидка в процентах

function initCart() {
  const holder = document.querySelector('[data-js="cart-list"]');
  if (!holder) return;

  const totalEl = document.querySelector('[data-js="cart-total"]');
  const discountRow = document.querySelector('[data-js="discount-row"]');
  const promoInput = document.getElementById('promo');
  const promoMsg = document.getElementById('promo-msg');
  let discount = 0;

  // Подтягиваем свежие цены, если книги меняли в админке
  BooksStore.load().then(books => { Cart.syncWith(books); render(); }).catch(() => {});

  function render() {
    const items = Cart.items();

    if (!items.length) {
      holder.innerHTML = emptyState('Корзина пуста',
        'Добавьте книги из каталога — они сохранятся, даже если закрыть сайт.',
        '<a class="btn mt-m" href="catalog.html">Перейти в каталог</a>');
    } else {
      holder.innerHTML = `
        <table class="table cart-table">
          <thead>
            <tr><th>Книга</th><th>Цена</th><th>Кол-во</th><th>Сумма</th><th><span class="sr-only">Удалить</span></th></tr>
          </thead>
          <tbody>
            ${items.map(item => `
              <tr data-book-id="${item.id}">
                <td>
                  <a class="cart-book" href="book.html?id=${item.id}">
                    ${item.cover ? `<img class="thumb" src="${esc(item.cover)}" alt="">` : `<span class="thumb cover g${item.id}"></span>`}
                    <span><b>${esc(item.title)}</b><small class="by">${esc(item.author)}</small></span>
                  </a>
                </td>
                <td>${formatPrice(item.price)}</td>
                <td><input class="field" type="number" min="1" max="99" value="${item.qty}"
                           data-js="qty" aria-label="Количество: ${esc(item.title)}"></td>
                <td><b>${formatPrice(item.price * item.qty)}</b></td>
                <td><button class="icon-btn" data-js="remove" aria-label="Удалить ${esc(item.title)}">×</button></td>
              </tr>`).join('')}
          </tbody>
        </table>
        <button class="link-btn mt-m" data-js="clear-cart">Очистить корзину</button>`;
    }
    renderTotal();
  }

  function renderTotal() {
    const sum = Cart.total();
    const off = Math.round(sum * discount / 100);
    totalEl.textContent = formatPrice(sum - off);
    discountRow.hidden = !off;
    discountRow.querySelector('b').textContent = '−' + formatPrice(off);
  }

  holder.addEventListener('change', e => {
    const input = e.target.closest('[data-js="qty"]');
    if (input) Cart.setQty(input.closest('tr').dataset.bookId, Number(input.value));
  });

  holder.addEventListener('click', async e => {
    const removeBtn = e.target.closest('[data-js="remove"]');
    if (removeBtn) {
      Cart.remove(removeBtn.closest('tr').dataset.bookId);
      return;
    }
    if (e.target.closest('[data-js="clear-cart"]')) {
      const ok = await Modal.confirm({ title: 'Очистить корзину?', text: 'Все книги будут удалены из корзины.', okText: 'Очистить' });
      if (ok) Cart.clear();
    }
  });

  promoInput.addEventListener('change', () => {
    const code = promoInput.value.trim().toUpperCase();
    discount = PROMO_CODES[code] || 0;
    promoMsg.textContent = !code ? '' : discount ? `Скидка ${discount}% применена` : 'Такого промокода нет';
    promoMsg.classList.toggle('ok', discount > 0);
    renderTotal();
  });

  // Форма прошла проверку в main.js — оформляем заказ
  document.addEventListener('order:submit', async e => {
    const items = Cart.items();
    if (!items.length) {
      toast('Корзина пуста — сначала добавьте книги');
      return;
    }
    const sum = Cart.total();
    const total = sum - Math.round(sum * discount / 100);
    const number = String(Date.now()).slice(-6);
    const { fio, phone } = e.detail;

    e.detail.form.reset();
    Cart.clear();
    discount = 0;
    promoMsg.textContent = '';

    await Modal.alert({
      title: 'Заказ оформлен!',
      html: `
        <p>Номер заказа <b>№ ${number}</b>. Мы позвоним по номеру ${esc(phone)}, чтобы подтвердить доставку.</p>
        <ul class="order-list">
          ${items.map(i => `<li><span>${esc(i.title)} × ${i.qty}</span><b>${formatPrice(i.price * i.qty)}</b></li>`).join('')}
        </ul>
        <p class="order-total">Итого: <b>${formatPrice(total)}</b></p>
        <p>Спасибо, ${esc(fio.split(' ')[1] || fio)}! Хорошего чтения.</p>`,
      okText: 'Отлично'
    });
  });

  document.addEventListener('store:change', render);
  render();
}

/* ---------- Моя полка: CRUD ----------
   Create — кнопка «Добавить книгу» (своя книга) или «На полку» в каталоге
   Read   — список по вкладкам «Прочитано» / «Хочу прочитать» / «Читаю»
   Update — «Изменить» (статус, оценка, заметка; у своей книги ещё название, автор, жанр)
   Delete — «Удалить» с подтверждением */
function initShelf() {
  const list = document.querySelector('[data-js="read-list"]');
  if (!list) return;

  const tabs = document.querySelectorAll('[data-js="shelf-tab"]');
  const addBtn = document.querySelector('[data-js="shelf-add"]');
  const params = new URLSearchParams(location.search);
  let active = SHELF_STATUSES[params.get('tab')] ? params.get('tab') : 'read';

  function stars(item) {
    return [1, 2, 3, 4, 5].map(n => `
      <button type="button" data-value="${n}" aria-label="Оценка ${n}" class="${n <= item.myRating ? 'on' : ''}">★</button>`).join('');
  }

  function coverOf(item) {
    if (item.cover) return `<img class="cover g${item.id}" src="${esc(item.cover)}" alt="Обложка книги ${esc(item.title)}">`;
    // У своей книги нет картинки — рисуем обложку-градиент с первой буквой
    return `<div class="cover own g${Math.abs(item.id) % 8 + 1}" aria-hidden="true">${esc(item.title.charAt(0).toUpperCase())}</div>`;
  }

  function renderItem(item) {
    const titleHtml = item.custom
      ? esc(item.title)
      : `<a href="book.html?id=${item.id}">${esc(item.title)}</a>`;
    const coverHtml = item.custom ? coverOf(item) : `<a href="book.html?id=${item.id}">${coverOf(item)}</a>`;

    return `
      <article class="panel item" data-shelf-id="${item.id}" ${item.custom ? '' : `data-book-id="${item.id}"`}>
        ${coverHtml}
        <div class="item-info">
          <h3>${titleHtml}</h3>
          <p class="by">${esc(item.author)} · ${GENRES[item.genre] || 'Без жанра'}
            ${item.custom ? '<span class="tag">своя книга</span>' : ''}</p>
          ${item.status === 'read'
            ? `<div class="rate-input sm" data-js="rate" aria-label="Ваша оценка">${stars(item)}</div>`
            : ''}
          ${item.note ? `<p class="note">${esc(item.note)}</p>` : ''}
        </div>
        <div class="item-acts">
          <button class="btn sm ghost" data-js="shelf-edit">Изменить</button>
          <button class="btn sm ghost danger" data-js="shelf-delete">Удалить</button>
          ${item.custom ? '' : '<button class="btn sm" data-js="add-to-cart">В корзину</button>'}
        </div>
      </article>`;
  }

  function render() {
    tabs.forEach(tab => {
      const value = tab.dataset.value;
      tab.classList.toggle('on', value === active);
      tab.setAttribute('aria-pressed', value === active);
      tab.textContent = `${SHELF_STATUSES[value]} · ${Shelf.byStatus(value).length}`;
    });

    const items = Shelf.byStatus(active).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    list.innerHTML = items.length
      ? items.map(renderItem).join('')
      : emptyState('Здесь пока пусто',
          'Нажмите «На полку» на карточке в каталоге или добавьте свою книгу, которой нет в магазине.',
          '<a class="btn mt-m" href="catalog.html">Открыть каталог</a>');
    syncBookButtons();
  }

  tabs.forEach(tab => tab.addEventListener('click', () => {
    active = tab.dataset.value;
    history.replaceState(null, '', '?tab=' + active);
    render();
  }));

  // Create: своя книга сразу попадает на открытую вкладку
  addBtn.addEventListener('click', async () => {
    const result = await Modal.shelfForm({ status: active });
    if (result === 'saved') {
      // Если в окне выбрали другой статус — переходим на его вкладку
      const newest = Shelf.items().sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (newest && newest.status !== active) {
        active = newest.status;
        history.replaceState(null, '', '?tab=' + active);
        render();
      }
    }
  });

  list.addEventListener('click', async e => {
    const article = e.target.closest('[data-shelf-id]');
    if (!article) return;
    const item = Shelf.get(article.dataset.shelfId);
    if (!item) return;

    // Update: оценка прямо в списке
    const star = e.target.closest('[data-js="rate"] button[data-value]');
    if (star) {
      const value = Number(star.dataset.value);
      Shelf.rate(item.id, item.myRating === value ? 0 : value);
      return;
    }

    // Update: окно редактирования
    if (e.target.closest('[data-js="shelf-edit"]')) {
      await Modal.shelfForm({ item });
      return;
    }

    // Delete
    if (e.target.closest('[data-js="shelf-delete"]')) {
      await Modal.removeFromShelf(item);
    }
  });

  document.addEventListener('store:change', render);
  render();
}

/* ---------- Страница книги: «Ваша оценка» ---------- */
function initBookRating() {
  const view = document.querySelector('[data-js="book-view"]');
  if (!view) return;

  document.addEventListener('book:rendered', e => {
    const book = e.detail.book;
    const rate = view.querySelector('[data-js="rate"]');
    if (!rate) return;

    const show = () => {
      const item = Shelf.get(book.id);
      paintStars(rate, item ? item.myRating || 0 : 0);
    };
    show();
    document.addEventListener('store:change', show);

    rate.addEventListener('click', ev => {
      const btn = ev.target.closest('button[data-value]');
      if (!btn) return;
      const value = Number(btn.dataset.value);
      const item = Shelf.get(book.id);
      if (item && item.status === 'read') {
        Shelf.rate(book.id, item.myRating === value ? 0 : value);
      } else {
        // Оценку ставят прочитанной книге — переносим её в «Прочитано»
        Shelf.set(bookSnapshot(book), 'read', value);
        toast(`«${book.title}» на полке «Прочитано»`);
      }
    });
  });
}

/* ---------- Рекомендации ---------- */
async function initRecommendations() {
  const chips = document.querySelector('[data-js="read-chosen"]');
  const grid = document.querySelector('[data-js="recs-list"]');
  if (!chips || !grid) return;

  let books;
  try {
    books = await BooksStore.load();
  } catch (err) {
    grid.innerHTML = loadError(err);
    return;
  }

  const excluded = new Set(); // книги, которые пользователь выключил в подсказке

  function render() {
    const read = Shelf.byStatus('read');
    chips.innerHTML = read.length
      ? read.map(b => `<button class="chip ${excluded.has(b.id) ? '' : 'on'}" data-book-id="${b.id}">${esc(b.title)}</button>`).join('')
      : '<p>Пока ничего. Отметьте книги как «Прочитано» через кнопку «На полку» — и подборка подстроится.</p>';

    const chosen = read.filter(b => !excluded.has(b.id));
    const onShelf = new Set(Shelf.items().map(b => b.id));

    // Очки книги: совпадение жанра и автора с прочитанным (с учётом вашей оценки)
    const scored = books
      .filter(b => !onShelf.has(b.id))
      .map(b => {
        let score = 0;
        chosen.forEach(r => {
          const weight = r.myRating || 3;
          if (r.genre === b.genre) score += weight;
          if (r.author === b.author) score += weight;
        });
        return { book: b, score };
      })
      .sort((a, b) => b.score - a.score || b.book.rating - a.book.rating)
      .slice(0, 4);

    grid.innerHTML = scored.length
      ? scored.map(s => renderCard(s.book)).join('')
      : emptyState('Вы прочитали всё!', 'Все книги каталога уже на вашей полке.');
    syncBookButtons();
  }

  chips.addEventListener('click', e => {
    const chip = e.target.closest('.chip[data-book-id]');
    if (!chip) return;
    const id = Number(chip.dataset.bookId);
    excluded.has(id) ? excluded.delete(id) : excluded.add(id);
    render();
  });

  document.addEventListener('store:change', render);
  render();
}

/* ---------- Рецензии ---------- */
async function initReviews() {
  const form = document.querySelector('[data-js="review-form"]');
  const list = document.querySelector('[data-js="review-list"]');
  if (!form || !list) return;

  const msg = form.querySelector('[data-js="review-msg"]');
  const staticHtml = list.innerHTML; // рецензии из HTML
  let filter = 'all';

  // Список книг в форме — из каталога
  try {
    const books = await BooksStore.load();
    form.elements.book.innerHTML = books
      .map(b => `<option value="${b.id}">${esc(b.title)}</option>`).join('');
  } catch (err) { /* оставляем книги из HTML */ }

  function render() {
    const mine = Reviews.items().map(r => `
      <article class="panel review mine" data-book-id="${r.bookId}" data-rating="${r.rating}">
        <h3>${esc(r.title)}</h3>
        <span class="stars" style="--r:${r.rating}" aria-label="${r.rating} из 5"></span>
        <q>${esc(r.text)}</q>
        <span class="who">Вы · ${new Date(r.createdAt).toLocaleDateString('ru-RU')}</span>
      </article>`).join('');
    list.innerHTML = mine + staticHtml;

    let visible = 0;
    list.querySelectorAll('.review').forEach(r => {
      const show = filter === 'all' || r.dataset.rating === filter;
      r.hidden = !show;
      if (show) visible++;
    });
    if (!visible) list.insertAdjacentHTML('beforeend', emptyState('Таких рецензий пока нет', 'Попробуйте другой фильтр.'));
  }

  document.querySelectorAll('[data-js="review-filter"]').forEach(btn => {
    btn.addEventListener('click', () => {
      filter = btn.dataset.value;
      document.querySelectorAll('[data-js="review-filter"]').forEach(b => b.classList.toggle('on', b === btn));
      render();
    });
  });

  form.addEventListener('submit', e => {
    e.preventDefault();
    const text = form.elements.text.value.trim();
    if (text.length < 10) {
      msg.textContent = 'Напишите хотя бы пару предложений (от 10 символов)';
      return;
    }
    const select = form.elements.book;
    Reviews.add({
      bookId: Number(select.value),
      title: select.options[select.selectedIndex].text,
      rating: form.elements.rating.value,
      text
    });
    form.reset();
    msg.textContent = '';
    toast('Спасибо! Рецензия опубликована');
    render();
  });

  render();
}

/* ---------- Страница автора (?name=...) ---------- */
const AUTHORS = {
  'Михаил Булгаков': { photo: 'images/bulgakov.webp', bio: 'Русский писатель и драматург. Соединял сатиру, мистику и бытовые детали так, что его книги читаются как приключение.' },
  'Фрэнк Герберт': { photo: 'images/gerbert.jpg', bio: 'Американский писатель-фантаст. Его «Дюна» — одна из самых известных научно-фантастических саг: про экологию, власть и религию.' },
  'Джордж Оруэлл': { photo: 'images/george.png', bio: 'Британский писатель и журналист. Романы «1984» и «Скотный двор» сделали его главным голосом антиутопии XX века.' },
  'Фёдор Достоевский': { photo: 'images/fedor.jpg', bio: 'Русский писатель, мастер психологического романа. Его герои спорят о вере, свободе и совести.' },
  'Дж. Р. Р. Толкин': { photo: 'images/tolkin.jpeg', bio: 'Английский писатель и филолог, создатель Средиземья. «Хоббит» и «Властелин колец» заложили основы современного фэнтези.' },
  'Агата Кристи': { photo: 'images/agata.jpg', bio: 'Английская писательница, «королева детектива». Придумала Эркюля Пуаро и мисс Марпл.' }
};

async function initAuthor() {
  const card = document.querySelector('[data-author]');
  const grid = document.querySelector('[data-js="book-grid"]');
  const alsoGrid = document.querySelector('[data-js="also-grid"]');
  if (!card || !grid || !alsoGrid || card.classList.contains('card')) return;

  const name = new URLSearchParams(location.search).get('name') || card.dataset.author;
  const info = AUTHORS[name];

  let books;
  try { books = await BooksStore.load(); } catch (err) { return; } // остаётся статичный Булгаков

  const own = books.filter(b => b.author === name);
  const genres = [...new Set(own.map(b => b.genre))];

  document.title = `${name} — Книжный Вайб`;
  card.dataset.author = name;
  card.querySelector('h1').textContent = name;
  card.querySelector('[data-js="author-bio"]').textContent =
    info ? info.bio : 'Книги автора, которые есть в нашем каталоге.';

  const avatar = card.querySelector('.avatar');
  if (info && info.photo) {
    avatar.outerHTML = `<img class="avatar" src="${info.photo}" alt="${esc(name)}">`;
  } else {
    avatar.textContent = name.split(' ').map(w => w[0]).join('').slice(0, 2);
  }
  card.querySelector('.chips').innerHTML = genres
    .map(g => `<a class="chip" href="catalog.html?genre=${g}">${GENRES[g] || g}</a>`).join('');

  grid.innerHTML = own.length ? own.map(renderCard).join('') : emptyState('Книг пока нет', 'Скоро добавим.');
  alsoGrid.innerHTML = books
    .filter(b => b.author !== name)
    .sort((a, b) => (genres.includes(b.genre) ? -1 : 0) - (genres.includes(a.genre) ? -1 : 0) || b.rating - a.rating)
    .slice(0, 4).map(renderCard).join('');
  syncBookButtons();
}

/* ---------- Запуск ---------- */
document.addEventListener('DOMContentLoaded', () => {
  fixBookLinks();
  syncBookButtons();
  initSearch();
  initCatalog();
  initCart();
  initShelf();
  initBookRating();
  initRecommendations();
  initReviews();
  initAuthor();
});
