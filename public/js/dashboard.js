'use strict';

document.addEventListener('DOMContentLoaded', () => {
  // Refresh the next-class countdown when it hits zero
  const card = document.getElementById('nextClassCard');
  if (!card) return;

  const el = card.querySelector('[data-countdown]');
  if (!el) return;

  const interval = setInterval(() => {
    const diff = new Date(el.dataset.countdown).getTime() - Date.now();
    if (diff <= 0) {
      el.textContent = 'Starting now';
      clearInterval(interval);
    }
  }, 1000);
});