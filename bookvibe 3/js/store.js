/* ==========================================================================
   store.js — данные сайта без сторонних API.
   - Список книг берётся из data/books.json (+ правки из админки в localStorage).
   - Корзина, полка и рецензии хранятся в localStorage браузера.
   Подключается первым на каждой странице.
   ========================================================================== */

const GENRES = {
  classic: 'Классика',
  scifi: 'Фантастика',
  fantasy: 'Фэнтези',
  dystopia: 'Антиутопия',
  detective: 'Детектив',
  nonfiction: 'Нон-фикшн'
};

const SHELF_STATUSES = {
  want: 'Хочу прочитать',
  now: 'Читаю',
  read: 'Прочитано'
};

/* Экранирование текста перед вставкой в HTML */
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/* 1 230 сом */
function formatPrice(sum) {
  return Number(sum).toLocaleString('ru-RU') + ' сом';
}

/* ---------- Обёртка над localStorage ---------- */
const LocalDB = {
  read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (err) {
      console.warn('Не удалось прочитать', key, err);
      return fallback;
    }
  },
  write(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
    // Сообщаем всем частям страницы, что данные изменились
    document.dispatchEvent(new CustomEvent('store:change', { detail: { key } }));
  }
};

const KEYS = {
  cart: 'bookvibe:cart',       // [{ id, title, author, price, cover, genre, qty }]
  shelf: 'bookvibe:shelf',     // [{ id, title, author, genre, cover, status, myRating, note, custom, ... }]
  reviews: 'bookvibe:reviews'  // [{ bookId, title, rating, text, who }]
};

/* ---------- Каталог книг: только чтение из data/books.json ---------- */
const BooksStore = (() => {
  const JSON_URL = 'data/books.json';
  let books = null;

  async function load() {
    if (books) return books;
    if (location.protocol === 'file:') {
      throw new Error('Страница открыта как файл (file://). Запустите сайт через Live Server, чтобы загрузить data/books.json.');
    }
    const res = await fetch(JSON_URL);
    if (!res.ok) throw new Error('Не удалось загрузить ' + JSON_URL + ' (код ' + res.status + ')');
    books = await res.json();
    return books;
  }

  async function getById(id) {
    const list = await load();
    return list.find(b => b.id === Number(id)) || null;
  }

  return { load, getById };
})();

// Правки каталога из старой админки больше не используются
localStorage.removeItem('bookvibe:books');

/* Краткая «карточка» книги, которую храним в корзине и на полке.
   Так корзина и полка открываются даже без загрузки JSON. */
function bookSnapshot(book) {
  return {
    id: Number(book.id),
    title: book.title,
    author: book.author,
    price: Number(book.price),
    cover: book.cover,
    genre: book.genre,
    rating: Number(book.rating)
  };
}

/* Собрать данные книги из карточки на странице (data-атрибуты + текст) */
function bookFromElement(el) {
  const card = el.closest('[data-book-id]');
  if (!card) return null;
  const d = card.dataset;
  const titleEl = card.querySelector('h3 a, h3, [data-js="book-title"]');
  const coverEl = card.querySelector('img.cover');
  return bookSnapshot({
    id: d.bookId,
    title: d.title || (titleEl ? titleEl.textContent.trim() : 'Книга'),
    author: d.author || '',
    price: d.price || 0,
    cover: d.cover || (coverEl ? coverEl.getAttribute('src') : ''),
    genre: d.genre || '',
    rating: d.rating || 0
  });
}

/* ---------- Корзина ---------- */
const Cart = {
  items() {
    return LocalDB.read(KEYS.cart, []);
  },
  count() {
    return this.items().reduce((sum, item) => sum + item.qty, 0);
  },
  qtyOf(id) {
    const item = this.items().find(i => i.id === Number(id));
    return item ? item.qty : 0;
  },
  total() {
    return this.items().reduce((sum, item) => sum + item.price * item.qty, 0);
  },
  add(book, qty = 1) {
    const items = this.items();
    const found = items.find(i => i.id === book.id);
    if (found) found.qty += qty;
    else items.push({ ...bookSnapshot(book), qty });
    LocalDB.write(KEYS.cart, items);
  },
  setQty(id, qty) {
    const items = this.items();
    const found = items.find(i => i.id === Number(id));
    if (!found) return;
    found.qty = Math.max(1, Math.min(99, Math.floor(qty) || 1));
    LocalDB.write(KEYS.cart, items);
  },
  remove(id) {
    LocalDB.write(KEYS.cart, this.items().filter(i => i.id !== Number(id)));
  },
  clear() {
    LocalDB.write(KEYS.cart, []);
  },
  /* Обновить цены и названия, если книгу изменили в админке */
  syncWith(books) {
    const items = this.items().map(item => {
      const fresh = books.find(b => b.id === item.id);
      return fresh ? { ...bookSnapshot(fresh), qty: item.qty } : item;
    });
    localStorage.setItem(KEYS.cart, JSON.stringify(items));
  }
};

/* ---------- Моя полка (CRUD) ----------
   На полке два вида книг:
   - книги из каталога (id как в books.json, можно купить);
   - свои книги пользователя (custom: true, id отрицательный — не пересекается с каталогом).
   Create — save() / createCustom(), Read — items() / get() / byStatus(),
   Update — save() / rate(), Delete — remove(). */
const Shelf = {
  items() {
    return LocalDB.read(KEYS.shelf, []);
  },
  get(id) {
    return this.items().find(i => i.id === Number(id)) || null;
  },
  count() {
    return this.items().length;
  },
  byStatus(status) {
    return this.items().filter(i => i.status === status);
  },

  /* Добавить книгу или обновить уже лежащую на полке */
  save(entry) {
    const items = this.items();
    const i = items.findIndex(x => x.id === entry.id);
    if (i === -1) {
      items.push({ ...entry, addedAt: Date.now(), updatedAt: Date.now() });
    } else {
      items[i] = { ...items[i], ...entry, updatedAt: Date.now() };
    }
    LocalDB.write(KEYS.shelf, items);
  },

  /* Своя книга, которой нет в каталоге */
  createCustom(data) {
    const entry = { ...data, id: -Date.now(), custom: true, cover: '', price: 0, rating: 0 };
    this.save(entry);
    return entry;
  },

  /* Книга из каталога: положить с нужным статусом, сохранив заметку */
  set(book, status, myRating = 0) {
    const current = this.get(book.id);
    this.save({ ...bookSnapshot(book), note: current ? current.note || '' : '', status, myRating });
  },

  rate(id, myRating) {
    const item = this.get(id);
    if (item) this.save({ ...item, myRating });
  },

  remove(id) {
    LocalDB.write(KEYS.shelf, this.items().filter(i => i.id !== Number(id)));
  }
};

/* ---------- Рецензии пользователя ---------- */
const Reviews = {
  items() {
    return LocalDB.read(KEYS.reviews, []);
  },
  add(review) {
    const items = this.items();
    items.unshift({ ...review, createdAt: Date.now() });
    LocalDB.write(KEYS.reviews, items);
  }
};

/* Счётчики в шапке: обновляются при любом изменении данных */
function updateHeaderBadges() {
  document.querySelectorAll('[data-js="cart-count"]').forEach(el => { el.textContent = Cart.count(); });
  document.querySelectorAll('[data-js="shelf-count"]').forEach(el => { el.textContent = Shelf.count(); });
}

document.addEventListener('DOMContentLoaded', updateHeaderBadges);
document.addEventListener('store:change', updateHeaderBadges);

/* Изменения в другой вкладке тоже обновляют счётчики */
window.addEventListener('storage', updateHeaderBadges);
