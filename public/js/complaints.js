'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const dialog = document.getElementById('complaintDialog');
  const form = document.getElementById('complaintForm');
  const openBtn = document.getElementById('newComplaintBtn');
  const cancelBtn = document.getElementById('cancelComplaint');

  if (openBtn && dialog) openBtn.addEventListener('click', () => dialog.showModal());
  if (cancelBtn && dialog) cancelBtn.addEventListener('click', () => dialog.close());

  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = new FormData(form);

      try {
        await CF.api('/api/complaints', {
          method: 'POST',
          body: {
            category: data.get('category'),
            title: data.get('title'),
            description: data.get('description')
          }
        });
        CF.toast('Complaint submitted.', 'success');
        setTimeout(() => window.location.reload(), 500);
      } catch (err) {
        CF.toast(err.message, 'error');
      }
    });
  }
});