'use strict';

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.save-scholarship').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        const result = await CF.api(`/api/scholarships/${button.dataset.id}/save`, { method: 'POST' });
        button.classList.toggle('btn--primary', result.saved);
        button.classList.toggle('btn--ghost', !result.saved);
        button.querySelector('span').textContent = result.saved ? 'Saved' : 'Save Scholarship';
      } catch (err) {
        CF.toast(err.message, 'error');
      }
    });
  });
});