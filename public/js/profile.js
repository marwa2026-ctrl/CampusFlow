'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const dialog = document.getElementById('profileDialog');
  const form = document.getElementById('profileForm');
  const openBtn = document.getElementById('editProfileBtn');
  const cancelBtn = document.getElementById('cancelProfile');
  const avatarInput = document.getElementById('avatarInput');

  let avatarData = null;

  if (openBtn && dialog) {
    openBtn.addEventListener('click', () => dialog.showModal());
  }
  if (cancelBtn && dialog) {
    cancelBtn.addEventListener('click', () => dialog.close());
  }

  if (avatarInput) {
    avatarInput.addEventListener('change', async () => {
      const file = avatarInput.files[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) {
        CF.toast('Photo must be under 2 MB.', 'error');
        return;
      }
      avatarData = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(file);
      });
    });
  }

  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = new FormData(form);

      const payload = {
        name: data.get('name'),
        phone: data.get('phone'),
        address: data.get('address'),
        bio: data.get('bio')
      };
      if (avatarData) payload.avatar = avatarData;

      try {
        await CF.api('/api/profile', { method: 'PUT', body: payload });
        CF.toast('Profile updated.', 'success');
        setTimeout(() => window.location.reload(), 500);
      } catch (err) {
        CF.toast(err.message, 'error');
      }
    });
  }

  // Settings password change
  const passwordForm = document.getElementById('passwordForm');
  if (passwordForm) {
    passwordForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = new FormData(passwordForm);
      try {
        await CF.api('/api/profile/password', {
          method: 'POST',
          body: { currentPassword: data.get('currentPassword'), newPassword: data.get('newPassword') }
        });
        CF.toast('Password changed.', 'success');
        passwordForm.reset();
      } catch (err) {
        CF.toast(err.message, 'error');
      }
    });
  }
});