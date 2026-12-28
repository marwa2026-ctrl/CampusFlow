'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const conversationsEl = document.getElementById('conversationList');
  const messageList = document.getElementById('messageList');
  const form = document.getElementById('messageForm');
  const input = document.getElementById('messageInput');
  const activeName = document.getElementById('activeName');

  if (!conversationsEl) return;

  let activeId = null;
  let cache = [];

  async function load() {
    const data = await CF.api('/api/messages');
    cache = data.conversations;
  }

  function renderConversation(id) {
    const conv = cache.find((c) => c.id === id);
    if (!conv) return;

    activeId = id;
    activeName.textContent = conv.teacher ? conv.teacher.name : 'Instructor';

    messageList.innerHTML = '';
    (conv.messages || []).forEach((m) => {
      const bubble = document.createElement('div');
      bubble.className = `bubble bubble--${m.from}`;
      bubble.innerHTML = `${escapeHtml(m.text)}<span class="bubble__time">${new Date(m.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>`;
      messageList.appendChild(bubble);
    });
    messageList.scrollTop = messageList.scrollHeight;
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  conversationsEl.addEventListener('click', (event) => {
    const button = event.target.closest('.conversation');
    if (!button) return;
    conversationsEl.querySelectorAll('.conversation').forEach((c) => c.classList.remove('is-active'));
    button.classList.add('is-active');
    renderConversation(button.dataset.id);
  });

  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text || !activeId) return;

      input.value = '';
      try {
        await CF.api(`/api/messages/${activeId}`, { method: 'POST', body: { text } });
        await load();
        renderConversation(activeId);
      } catch (err) {
        CF.toast(err.message, 'error');
      }
    });
  }

  load().then(() => {
    const first = conversationsEl.querySelector('.conversation');
    if (first) renderConversation(first.dataset.id);
  });
});