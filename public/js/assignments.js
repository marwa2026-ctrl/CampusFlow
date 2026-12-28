'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const panel = document.getElementById('submissionPanel');
  if (!panel) return;

  const assignmentId = panel.dataset.assignmentId;
  const content = document.getElementById('submissionContent');
  const filesInput = document.getElementById('submissionFiles');
  const draftBtn = document.getElementById('saveDraftBtn');
  const submitBtn = document.getElementById('submitAssignmentBtn');

  const attached = [];

  if (filesInput) {
    filesInput.addEventListener('change', async () => {
      attached.length = 0;
      for (const file of Array.from(filesInput.files).slice(0, 5)) {
        if (file.size > 4 * 1024 * 1024) {
          CF.toast(`${file.name} is too large (max 4 MB).`, 'error');
          continue;
        }
        const base64 = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(file);
        });
        attached.push({ name: file.name, type: file.type, data: base64 });
      }
    });
  }

  if (draftBtn) {
    draftBtn.addEventListener('click', async () => {
      try {
        await CF.api(`/api/assignments/${assignmentId}/draft`, {
          method: 'POST',
          body: { content: content.value, files: attached }
        });
        CF.toast('Draft saved.', 'success');
      } catch (err) {
        CF.toast(err.message, 'error');
      }
    });
  }

  if (submitBtn) {
    submitBtn.addEventListener('click', async () => {
      if (!content.value.trim() && !attached.length) {
        CF.toast('Write an answer or attach a file first.', 'error');
        return;
      }
      if (!confirm('Submit this assignment? You cannot edit it afterwards.')) return;

      submitBtn.disabled = true;
      try {
        await CF.api(`/api/assignments/${assignmentId}/submit`, {
          method: 'POST',
          body: { content: content.value, files: attached }
        });
        CF.toast('Assignment submitted.', 'success');
        setTimeout(() => window.location.reload(), 600);
      } catch (err) {
        CF.toast(err.message, 'error');
        submitBtn.disabled = false;
      }
    });
  }
});