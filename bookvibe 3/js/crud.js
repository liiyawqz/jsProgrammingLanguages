
   const BooksStore = (() => {
    const JSON_URL = 'data/books.json';
    let books = null;
  
    async function load() {
      if (books) return books;
      const res = await fetch(JSON_URL);
      if (!res.ok) throw new Error('Не удалось загрузить ' + JSON_URL);
      books = await res.json();
      return books;
    }
  
    async function add(book) {
      const list = await load();
      const id = list.reduce((max, b) => Math.max(max, b.id), 0) + 1;
      const created = { ...book, id };
      list.push(created);
      return created;
    }
  
    async function update(id, patch) {
      const list = await load();
      const i = list.findIndex(b => b.id === id);
      if (i === -1) throw new Error('Книга не найдена');
      list[i] = { ...list[i], ...patch, id };
      return list[i];
    }
  
    async function remove(id) {
      const list = await load();
      books = list.filter(b => b.id !== id);
    }
  
    return { load, add, update, remove };
  })();
  
  
  (() => {
    if (!document.querySelector('[data-js="book-form"]')) return;
    const form = document.querySelector('[data-js="book-form"]');
    const tbody = document.querySelector('[data-js="admin-body"]');
    const title = document.querySelector('[data-js="form-title"]');
    const submitBtn = document.querySelector('[data-js="form-submit"]');
    const cancelBtn = document.querySelector('[data-js="form-cancel"]');
    const msg = document.querySelector('[data-js="form-msg"]');
  
    const GENRES = {
      classic: 'Классика',
      scifi: 'Фантастика',
      fantasy: 'Фэнтези',
      dystopia: 'Антиутопия',
      detective: 'Детектив',
      nonfiction: 'Нон-фикшн'
    };
  
    let books = [];
    let editingId = null;
  
    function esc(s) {
      return String(s).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      }[c]));
    }
  
    function render() {
      if (!books.length) {
        tbody.innerHTML = '<tr><td colspan="7">Книг пока нет. Добавьте первую через форму.</td></tr>';
        return;
      }
      tbody.innerHTML = books.map(b => `
        <tr data-book-id="${b.id}">
          <td>${b.id}</td>
          <td><img class="thumb" src="${esc(b.cover)}" alt=""></td>
          <td><b>${esc(b.title)}</b><br><span class="by">${esc(b.author)}</span></td>
          <td>${esc(GENRES[b.genre] || b.genre)}</td>
          <td>${b.price} сом</td>
          <td>${b.rating}</td>
          <td class="acts">
            <button class="btn sm ghost" data-js="edit">Изменить</button>
            <button class="btn sm ghost" data-js="delete">Удалить</button>
          </td>
        </tr>`).join('');
    }
  
    function showMsg(text, isError) {
      msg.textContent = text;
      msg.style.color = isError ? '#ff6b6b' : '';
    }
  
    function resetForm() {
      editingId = null;
      form.reset();
      title.textContent = 'Добавить книгу';
      submitBtn.textContent = 'Добавить';
      cancelBtn.hidden = true;
    }
  
    function startEdit(id) {
      const b = books.find(x => x.id === id);
      if (!b) return;
      editingId = id;
      form.elements.title.value = b.title;
      form.elements.author.value = b.author;
      form.elements.genre.value = b.genre;
      form.elements.price.value = b.price;
      form.elements.rating.value = b.rating;
      form.elements.cover.value = b.cover;
      form.elements.description.value = b.description;
      title.textContent = 'Изменить книгу №' + id;
      submitBtn.textContent = 'Сохранить';
      cancelBtn.hidden = false;
      showMsg('');
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  
    function readForm() {
      const f = form.elements;
      return {
        title: f.title.value.trim(),
        author: f.author.value.trim(),
        genre: f.genre.value,
        price: Number(f.price.value),
        rating: Number(f.rating.value),
        cover: f.cover.value.trim(),
        description: f.description.value.trim()
      };
    }
  
    function validate(d) {
      if (!d.title) return 'Введите название';
      if (!d.author) return 'Введите автора';
      if (!d.genre) return 'Выберите жанр';
      if (!(d.price > 0)) return 'Цена должна быть больше нуля';
      if (!(d.rating >= 0 && d.rating <= 5)) return 'Рейтинг от 0 до 5';
      if (!d.cover) return 'Укажите путь к обложке, например images/i.webp';
      if (!d.description) return 'Добавьте описание';
      return '';
    }
  
    async function refresh() {
      books = await BooksStore.load();
      render();
    }
  
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const data = readForm();
      const error = validate(data);
      if (error) return showMsg(error, true);
  
      try {
        if (editingId === null) {
          await BooksStore.add(data);
          showMsg('Книга добавлена');
        } else {
          await BooksStore.update(editingId, data);
          showMsg('Изменения сохранены');
        }
        resetForm();
        await refresh();
      } catch (err) {
        showMsg(err.message, true);
      }
    });
  
    cancelBtn.addEventListener('click', () => {
      resetForm();
      showMsg('');
    });
  
    tbody.addEventListener('click', async e => {
      const btn = e.target.closest('button[data-js]');
      if (!btn) return;
      const id = Number(btn.closest('tr').dataset.bookId);
  
      if (btn.dataset.js === 'edit') {
        startEdit(id);
      } else if (btn.dataset.js === 'delete') {
        const b = books.find(x => x.id === id);
        if (!confirm('Удалить «' + b.title + '»?')) return;
        await BooksStore.remove(id);
        if (editingId === id) resetForm();
        showMsg('Книга удалена');
        await refresh();
      }
    });
  
  
  
    refresh().catch(err => {
      tbody.innerHTML = '<tr><td colspan="7">Не удалось загрузить данные</td></tr>';
    });
  })();