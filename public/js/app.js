'use strict';

window.CF = {
  async api(url, options = {}) {
    const config = {
      method: options.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      body: options.body ? JSON.stringify(options.body) : undefined
    };

    const response = await fetch(url, config);
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }

    if (!response.ok) {
      throw new Error((data && data.error) || `Request failed (${response.status})`);
    }
    return data;
  },

  toast(message, type = 'info') {
    const stack = document.getElementById('toastStack');
    if (!stack) return;

    const el = document.createElement('div');
    el.className = `toast toast--${type}`;
    el.textContent = message;
    stack.appendChild(el);

    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      setTimeout(() => el.remove(), 300);
    }, 3200);
  },

  formatDate(iso, opts) {
    return new Date(iso).toLocaleDateString('en-GB', opts || { day: 'numeric', month: 'short', year: 'numeric' });
  }
};

/* ---------------------------------------------------------------- sidebar */
(function initSidebar() {
  const shell = document.querySelector('.app-shell');
  const toggle = document.getElementById('sidebarToggle');
  const scrim = document.getElementById('scrim');

  if (!shell || !toggle) return;

  toggle.addEventListener('click', () => {
    if (window.innerWidth <= 900) {
      shell.classList.toggle('is-mobile-open');
      if (scrim) scrim.hidden = !shell.classList.contains('is-mobile-open');
    } else {
      shell.classList.toggle('is-collapsed');
      localStorage.setItem('cf-sidebar-collapsed', shell.classList.contains('is-collapsed') ? '1' : '0');
    }
  });

  if (localStorage.getItem('cf-sidebar-collapsed') === '1' && window.innerWidth > 900) {
    shell.classList.add('is-collapsed');
  }

  if (scrim) {
    scrim.addEventListener('click', () => {
      shell.classList.remove('is-mobile-open');
      scrim.hidden = true;
    });
  }
})();

/* ---------------------------------------------------------------- theme */
(function initTheme() {
  const toggle = document.getElementById('themeToggle');

  function apply(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('cf-theme', theme); } catch {}
  }

  const saved = localStorage.getItem('cf-theme');
  if (saved === 'dark' || saved === 'light') apply(saved);

  if (toggle) {
    toggle.addEventListener('click', () => {
      const current = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
      apply(current === 'light' ? 'dark' : 'light');
    });
  }
})();

/* ---------------------------------------------------------------- user menu */
(function initUserMenu() {
  const button = document.getElementById('userMenuButton');
  const menu = document.getElementById('userMenu');
  const logout = document.getElementById('logoutButton');

  if (!button || !menu) return;

  button.addEventListener('click', (event) => {
    event.stopPropagation();
    const isHidden = menu.hidden;
    menu.hidden = !isHidden;
    button.setAttribute('aria-expanded', String(isHidden));
  });

  document.addEventListener('click', (event) => {
    if (!menu.hidden && !menu.contains(event.target) && event.target !== button) {
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    }
  });

  if (logout) {
    logout.addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST' });
      window.location.href = '/login';
    });
  }
})();

/* ---------------------------------------------------------------- countdowns */
(function initCountdowns() {
  const elements = document.querySelectorAll('[data-countdown]');
  if (!elements.length) return;

  function pad(n) { return String(n).padStart(2, '0'); }

  function tick() {
    const now = Date.now();
    elements.forEach((el) => {
      const target = new Date(el.dataset.countdown).getTime();
      const diff = target - now;

      if (diff <= 0) {
        el.textContent = 'Starting now';
        return;
      }

      const hours = Math.floor(diff / 3600000);
      const minutes = Math.floor((diff % 3600000) / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);

      if (hours >= 24) {
        const days = Math.floor(hours / 24);
        el.textContent = `in ${days}d ${hours % 24}h`;
      } else {
        el.textContent = `in ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
      }
    });
  }

  tick();
  setInterval(tick, 1000);
})();

/* ---------------------------------------------------------------- icons */
document.addEventListener('DOMContentLoaded', () => {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
});

window.addEventListener('load', () => {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
});