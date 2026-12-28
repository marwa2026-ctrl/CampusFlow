'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const list = document.getElementById('notificationList');
  const readAll = document.getElementById('readAllBtn');

  if (readAll) {
    readAll.addEventListener('click', async () => {
      try {
        await CF.api('/api/notifications/read-all', { method: 'POST' });
        window.location.reload();
      } catch (err) {
        CF.toast(err.message, 'error');
      }
    });
  }

  if (list) {
    list.addEventListener('click', async (event) => {
      const action = event.target.closest('[data-action]');
      if (!action) return;

      const item = action.closest('.notification');
      const id = item.dataset.id;

      if (action.dataset.action === 'read') {
        try {
          await CF.api(`/api/notifications/${id}/read`, { method: 'POST' });
          item.classList.remove('is-unread');
          item.classList.add('is-read');
          action.remove();
        } catch (err) {
          CF.toast(err.message, 'error');
        }
      }

      if (action.dataset.action === 'delete') {
        try {
          await CF.api(`/api/notifications/${id}`, { method: 'DELETE' });
          item.remove();
        } catch (err) {
          CF.toast(err.message, 'error');
        }
      }
    });
  }
});