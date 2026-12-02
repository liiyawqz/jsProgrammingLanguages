const names = {
    gold: { title: 'Золото', icon: '🪙' },
    gems: { title: 'Гемы', icon: '💎' },
    star_points: { title: 'Очки звёзд', icon: '⭐' },
    trade_tokens: { title: 'Жетоны обмена', icon: '🎟️' },
    magic_coins: { title: 'Магические монеты', icon: '🔮' }
};

const list = document.querySelector('#list');
const statusText = document.querySelector('#status');
let rates = null; 

const loadRates = async () => {
    const response = await fetch('converter.json');
    if (!response.ok) {
        throw new Error('Network error');
    }
    return response.json();
};

const createInputs = () => {
    Object.keys(names).forEach((key) => {
        const row = document.createElement('div');
        row.className = 'currency';
        row.innerHTML = `
            <span style="font-size:2.2rem;text-align:center">${names[key].icon}</span>
            <div>
                <label for="${key}">${names[key].title}</label>
                <input type="number" min="0" id="${key}" data-type="${key}" placeholder="0">
            </div>`;
        list.appendChild(row);
    });
};

const converter = (element) => {
    element.oninput = async () => {
        try {
            if (!rates) {
                rates = await loadRates();
            }
            statusText.textContent = '';
            const type = element.dataset.type;
            const inputs = document.querySelectorAll('input');

            inputs.forEach((target) => {
                if (target === element) return;
                if (element.value === '') {
                    target.value = '';
                } else {
                    const inGold = element.value * rates[type];
                    target.value = (inGold / rates[target.dataset.type]).toFixed(2);
                }
            });
        } catch (error) {
            console.error('Ошибка в коде', error);
            statusText.textContent = 'Не удалось загрузить converter.json. Запусти страницу через Live Server.';
        }
    };
};

createInputs();
document.querySelectorAll('input').forEach(converter);
