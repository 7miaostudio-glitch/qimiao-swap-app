const THEME_KEY = 'qimiao_swap_sunset_theme';

function setTheme(theme) {
    const selected = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = selected;
    localStorage.setItem(THEME_KEY, selected);
    const toggleLabel = selected === 'dark' ? '切换到浅色模式' : '切换到深色模式';
    document.getElementById('themeToggle').textContent = selected === 'dark' ? '☀️' : '🌙';
    document.getElementById('themeToggle').setAttribute('aria-label', toggleLabel);
    document.getElementById('themeToggle').title = toggleLabel;
    document.querySelector('meta[name="theme-color"]').content = selected === 'dark' ? '#321e28' : '#fff4dc';
}

window.toggleTheme = function () {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
};

setTheme(localStorage.getItem(THEME_KEY) || 'light');

const eventDateLabels = new Map([
    ['19/12/2026', 'PRE CONCERT EVENT 19/12/2026'],
    ['08/01/2027', 'PV BUKIT JALIL 08.01.2027'],
    ['09/01/2027', 'DAY 1 09.01.2027'],
    ['10/01/2027', 'DAY 2 10.01.2027']
]);

function formatDate(value) {
    const date = String(value || '');
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    const display = match ? `${match[3]}/${match[2]}/${match[1]}` : date;
    return eventDateLabels.get(display.replaceAll('.', '/')) || display;
}

