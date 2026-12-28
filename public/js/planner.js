'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const list = document.getElementById('taskList');
  const newBtn = document.getElementById('newTaskBtn');

  if (newBtn) {
    newBtn.addEventListener('click', async () => {
      const title = prompt('Task title:');
      if (!title) return;

      try {
        await CF.api('/api/planner/tasks', { method: 'POST', body: { title, priority: 'medium' } });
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

      const task = action.closest('.task');
      const id = task.dataset.id;

      if (action.dataset.action === 'toggle') {
        const done = !task.classList.contains('is-done');
        try {
          await CF.api(`/api/planner/tasks/${id}`, { method: 'PUT', body: { done } });
          task.classList.toggle('is-done', done);
          const icon = action.querySelector('svg');
          if (icon) icon.setAttribute('data-lucide', done ? 'check-circle' : 'circle');
          if (window.lucide) window.lucide.createIcons();
        } catch (err) {
          CF.toast(err.message, 'error');
        }
      }

      if (action.dataset.action === 'delete') {
        if (!confirm('Delete this task?')) return;
        try {
          await CF.api(`/api/planner/tasks/${id}`, { method: 'DELETE' });
          task.remove();
        } catch (err) {
          CF.toast(err.message, 'error');
        }
      }
    });
  }
});