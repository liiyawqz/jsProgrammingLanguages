/* ==========================================================================
   modal.js — модальные окна и всплывающие уведомления.
   Окна построены на стандартном элементе <dialog>: он сам закрывается по Esc,
   держит фокус внутри и затемняет фон.
   ========================================================================== */

const Modal = (() => {

  /* Создать окно, показать его и удалить из DOM после закрытия.
     onClose получает returnValue — value кнопки, которой окно закрыли. */
  function open(html, onClose) {
    const dialog = document.createElement('dialog');
    dialog.className = 'modal';
    dialog.innerHTML = html;
    document.body.appendChild(dialog);

    // Клик по затемнённому фону закрывает окно
    dialog.addEventListener('click', e => {
      if (e.target === dialog) dialog.close('cancel');
    });

    dialog.addEventListener('close', () => {
      if (onClose) onClose(dialog.returnValue, dialog);
      dialog.remove();
    });

    dialog.showModal();
    return dialog;
  }

  // Крестик стоит в конце формы: так Enter в поле ввода не закрывает окно
  const closeButton =
    '<button class="modal-close" value="cancel" formnovalidate aria-label="Закрыть окно">×</button>';

  /* Простое окно с сообщением */
  function alert({ title, html, okText = 'Хорошо' }) {
    return new Promise(resolve => {
      open(`
        <form method="dialog" class="modal-body">
          <h2 class="modal-title">${esc(title)}</h2>
          <div class="modal-text">${html}</div>
          <div class="modal-actions">
            <button class="btn" value="ok" autofocus>${esc(okText)}</button>
          </div>
          ${closeButton}
        </form>`, () => resolve());
    });
  }

  /* Окно подтверждения: возвращает true, если нажали «Да» */
  function confirm({ title, text, okText = 'Да', cancelText = 'Отмена' }) {
    return new Promise(resolve => {
      open(`
        <form method="dialog" class="modal-body">
          <h2 class="modal-title">${esc(title)}</h2>
          <p class="modal-text">${esc(text)}</p>
          <div class="modal-actions">
            <button class="btn" value="ok">${esc(okText)}</button>
            <button class="btn ghost" value="cancel" autofocus>${esc(cancelText)}</button>
          </div>
          ${closeButton}
        </form>`, value => resolve(value === 'ok'));
    });
  }

  /* Окно книги на полке — одно для всех операций CRUD:
       shelfForm({ book })          — положить книгу из каталога (create / update)
       shelfForm({ item })          — изменить книгу, которая уже на полке (update / delete)
       shelfForm({ status: 'now' }) — добавить свою книгу, которой нет в каталоге (create)
     Возвращает 'saved', 'deleted' или 'cancel'. */
  function shelfForm({ book = null, item = null, status = 'want' } = {}) {
    const existing = item || (book ? Shelf.get(book.id) : null);
    const entry = existing || book || { title: '', author: '', genre: 'classic', note: '', myRating: 0 };
    const isCustom = existing ? Boolean(existing.custom) : !book;
    const current = {
      status: existing ? existing.status : status,
      myRating: existing ? existing.myRating || 0 : 0,
      note: existing ? existing.note || '' : ''
    };

    const title = !existing ? (isCustom ? 'Добавить свою книгу' : 'Добавить на полку')
                            : 'Изменить книгу на полке';

    // Своя книга: название, автор и жанр редактируются. Книга каталога: только показываем
    const bookBlock = isCustom ? `
        <label class="field-group">Название *
          <input class="field" name="title" maxlength="120" value="${esc(entry.title)}" placeholder="Например, Маленький принц">
          <span class="error-msg" data-error="title"></span>
        </label>
        <label class="field-group">Автор *
          <input class="field" name="author" maxlength="80" value="${esc(entry.author)}" placeholder="Антуан де Сент-Экзюпери">
          <span class="error-msg" data-error="author"></span>
        </label>
        <label class="field-group">Жанр
          <select class="field" name="genre">
            ${Object.entries(GENRES).map(([v, l]) =>
              `<option value="${v}" ${v === entry.genre ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </label>` : `
        <div class="modal-book">
          ${entry.cover ? `<img class="cover g${entry.id}" src="${esc(entry.cover)}" alt="">`
                        : `<div class="cover g${entry.id}"></div>`}
          <div>
            <h3>${esc(entry.title)}</h3>
            <p class="by">${esc(entry.author)}</p>
          </div>
        </div>`;

    const statusOptions = Object.entries(SHELF_STATUSES).map(([value, label]) => `
      <label class="chip choice">
        <input type="radio" name="status" value="${value}" ${value === current.status ? 'checked' : ''}>
        ${label}
      </label>`).join('');

    const stars = [1, 2, 3, 4, 5].map(n => `
      <button type="button" data-value="${n}" aria-label="Оценка ${n}"
              class="${n <= current.myRating ? 'on' : ''}">★</button>`).join('');

    return new Promise(resolve => {
      const dialog = open(`
        <form method="dialog" class="modal-body" novalidate>
          <h2 class="modal-title">${title}</h2>

          ${bookBlock}

          <fieldset class="modal-status">
            <legend>Статус</legend>
            <div class="chips">${statusOptions}</div>
          </fieldset>

          <div class="modal-rating">
            <span>Ваша оценка</span>
            <div class="rate-input" data-js="modal-rate" data-value="${current.myRating}">${stars}</div>
          </div>

          <label class="field-group">Заметка
            <textarea class="field" name="note" maxlength="500" rows="3"
                      placeholder="Мысли о книге, любимая цитата, кто посоветовал">${esc(current.note)}</textarea>
          </label>

          <div class="modal-actions">
            <button class="btn" value="save">${existing ? 'Сохранить' : 'Добавить'}</button>
            ${existing ? '<button class="btn ghost danger" value="delete" formnovalidate>Удалить с полки</button>' : ''}
          </div>
          ${closeButton}
        </form>`, async (value, dlg) => {
        if (value === 'save') {
          const form = dlg.querySelector('form');
          const data = {
            status: form.elements.status.value,
            note: form.elements.note.value.trim(),
            myRating: 0
          };
          if (data.status === 'read') {
            data.myRating = Number(dlg.querySelector('[data-js="modal-rate"]').dataset.value) || 0;
          }

          if (isCustom) {
            data.title = form.elements.title.value.trim();
            data.author = form.elements.author.value.trim();
            data.genre = form.elements.genre.value;
            if (existing) Shelf.save({ ...existing, ...data });
            else Shelf.createCustom(data);
          } else {
            Shelf.save({ ...(existing || bookSnapshot(book)), ...data });
          }

          const name = isCustom ? data.title : entry.title;
          toast(existing ? `«${name}» — изменения сохранены`
                         : `«${name}» на полке: ${SHELF_STATUSES[data.status].toLowerCase()}`);
          resolve('saved');
        } else if (value === 'delete') {
          const deleted = await removeFromShelf(existing);
          resolve(deleted ? 'deleted' : 'cancel');
        } else {
          resolve('cancel');
        }
      });

      // Проверка полей своей книги: окно не закрывается, пока есть ошибки
      const form = dialog.querySelector('form');
      form.addEventListener('submit', e => {
        if (!isCustom || !e.submitter || e.submitter.value !== 'save') return;
        const errors = {
          title: form.elements.title.value.trim() ? '' : 'Введите название книги',
          author: form.elements.author.value.trim() ? '' : 'Введите автора'
        };
        Object.entries(errors).forEach(([field, text]) => {
          form.querySelector(`[data-error="${field}"]`).textContent = text;
          form.elements[field].classList.toggle('invalid', Boolean(text));
        });
        const firstError = Object.keys(errors).find(f => errors[f]);
        if (firstError) {
          e.preventDefault();
          form.elements[firstError].focus();
        }
      });

      // Звёзды оценки внутри окна
      const rate = dialog.querySelector('[data-js="modal-rate"]');
      rate.addEventListener('click', e => {
        const btn = e.target.closest('button[data-value]');
        if (!btn) return;
        const value = Number(btn.dataset.value);
        // Повторный клик по той же звезде сбрасывает оценку
        const next = Number(rate.dataset.value) === value ? 0 : value;
        rate.dataset.value = next;
        paintStars(rate, next);
      });
    });
  }

  /* Удаление с полки с подтверждением */
  async function removeFromShelf(item) {
    const ok = await confirm({
      title: 'Удалить с полки?',
      text: `«${item.title}» пропадёт с полки вместе с оценкой и заметкой.`,
      okText: 'Удалить'
    });
    if (!ok) return false;
    Shelf.remove(item.id);
    toast(`«${item.title}» удалена с полки`);
    return true;
  }

  return { open, alert, confirm, shelfForm, removeFromShelf };
})();

/* Закрасить звёзды до выбранной оценки */
function paintStars(container, value) {
  container.querySelectorAll('button[data-value]').forEach(btn => {
    btn.classList.toggle('on', Number(btn.dataset.value) <= value);
  });
}

/* Короткое уведомление внизу экрана */
function toast(text) {
  let box = document.querySelector('.toasts');
  if (!box) {
    box = document.createElement('div');
    box.className = 'toasts';
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    document.body.appendChild(box);
  }
  const item = document.createElement('div');
  item.className = 'toast';
  item.textContent = text;
  box.appendChild(item);
  setTimeout(() => item.classList.add('hide'), 2400);
  setTimeout(() => item.remove(), 2800);
}
