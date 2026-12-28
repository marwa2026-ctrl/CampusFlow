'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const dialog = document.getElementById('eventDialog');
  const form = document.getElementById('eventForm');
  const openBtn = document.getElementById('addEventButton');
  const cancelBtn = document.getElementById('cancelEvent');

  if (openBtn && dialog) {
    openBtn.addEventListener('click', () => dialog.showModal());
  }
  if (cancelBtn && dialog) {
    cancelBtn.addEventListener('click', () => dialog.close());
  }

  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = new FormData(form);

      try {
        await CF.api('/api/timetable', {
          method: 'POST',
          body: {
            title: data.get('title'),
            day: Number(data.get('day')),
            start: data.get('start'),
            end: data.get('end'),
            room: data.get('room')
          }
        });
        CF.toast('Personal event added.', 'success');
        setTimeout(() => window.location.reload(), 500);
      } catch (err) {
        CF.toast(err.message, 'error');
      }
    });
  }

  // Delete personal entries on double-click
  document.querySelectorAll('.tt-block').forEach((block) => {
    block.addEventListener('dblclick', async () => {
      const id = block.dataset.id;
      if (!confirm('Delete this personal event?')) return;

      try {
        await CF.api(`/api/timetable/${id}`, { method: 'DELETE' });
        CF.toast('Event removed.', 'success');
        block.remove();
      } catch (err) {
        CF.toast(err.message, 'error');
      }
    });
  });
});