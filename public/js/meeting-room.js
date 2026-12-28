'use strict';

(function () {
  const root = document.getElementById('meetingApp');
  if (!root) return;

  const ICE = JSON.parse(document.getElementById('iceConfig').textContent || '[]');

  const state = {
    meetingId: root.dataset.meetingId,
    title: root.dataset.meetingTitle,
    course: root.dataset.course,
    teacher: root.dataset.teacher,
    studentName: root.dataset.studentName,
    turnConfigured: root.dataset.turnConfigured === 'true',
    maxPeers: Number(root.dataset.maxPeers) || 6,

    peerId: `peer-${Math.random().toString(36).slice(2, 10)}`,
    localStream: null,
    audioEnabled: true,
    cameraEnabled: true,
    screenStream: null,
    screenSharing: false,

    pcs: new Map(),          // peerId -> RTCPeerConnection
    remoteStreams: new Map(), // peerId -> MediaStream
    peers: new Map(),        // peerId -> participant metadata

    signaling: null,
    startedAt: null,
    handRaised: false,
    recording: false,
    mediaRecorder: null,
    recordChunks: [],
    recordStartedAt: null,
    recordTimer: null,

    chatOpen: false,
    participantsOpen: false
  };

  /* ------------------------------------------------------------ helpers */

  function el(html) {
    const template = document.createElement('template');
    template.innerHTML = html.trim();
    return template.content.firstElementChild;
  }

  function initials(name) {
    return String(name || '?')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('');
  }

  function formatDuration(ms) {
    const total = Math.floor(ms / 1000);
    const m = String(Math.floor(total / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  /* ------------------------------------------------------------ pre-join */

  function renderPrejoin() {
    root.innerHTML = `
      <div class="prejoin">
        <div class="prejoin__card">
          <div class="prejoin__video">
            <video id="previewVideo" autoplay playsinline muted></video>
            <div class="prejoin__placeholder" id="previewPlaceholder">
              Camera preview will appear here once you grant permission.
            </div>
          </div>

          <div class="prejoin__panel">
            <div>
              <p class="eyebrow">${state.course}</p>
              <h1 class="prejoin__title">${state.title}</h1>
              <p class="prejoin__meta">Hosted by ${state.teacher}</p>
            </div>

            <div class="prejoin__toggle">
              <button id="preMicBtn" type="button">
                <i data-lucide="mic"></i> <span>Microphone</span>
              </button>
              <button id="preCamBtn" type="button">
                <i data-lucide="video"></i> <span>Camera</span>
              </button>
            </div>

            <div class="prejoin__notice" id="prejoinNotice">
              Camera and microphone are requested only when you click below.
              ${state.turnConfigured
                ? 'TURN relay is configured — connections work behind strict NATs.'
                : 'No TURN server is configured. Peer connections may fail on strict networks (mesh WebRTC limitation).'}
            </div>

            <button class="btn btn--primary btn--lg" id="joinNowBtn" type="button">
              <i data-lucide="log-in"></i> Join Now
            </button>

            <button class="btn btn--ghost" id="cancelJoinBtn" type="button">
              Cancel
            </button>
          </div>
        </div>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    const previewVideo = document.getElementById('previewVideo');
    const placeholder = document.getElementById('previewPlaceholder');
    const micBtn = document.getElementById('preMicBtn');
    const camBtn = document.getElementById('preCamBtn');
    const joinBtn = document.getElementById('joinNowBtn');
    const cancelBtn = document.getElementById('cancelJoinBtn');

    async function requestMedia() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true
        });

        state.localStream = stream;
        previewVideo.srcObject = stream;
        placeholder.style.display = 'none';

        applyLocalTracks();
        return true;
      } catch (err) {
        console.warn('[media] permission error:', err);
        placeholder.textContent = `Unable to access camera/microphone: ${err.message}`;
        CF.toast('Camera and microphone permission required for a real meeting.', 'error');
        return false;
      }
    }

    function applyLocalTracks() {
      if (!state.localStream) return;
      state.localStream.getAudioTracks().forEach((t) => { t.enabled = state.audioEnabled; });
      state.localStream.getVideoTracks().forEach((t) => { t.enabled = state.cameraEnabled; });

      previewVideo.muted = true;
      micBtn.classList.toggle('is-off', !state.audioEnabled);
      camBtn.classList.toggle('is-off', !state.cameraEnabled);
      micBtn.querySelector('span').textContent = state.audioEnabled ? 'Microphone on' : 'Microphone off';
      camBtn.querySelector('span').textContent = state.cameraEnabled ? 'Camera on' : 'Camera off';
    }

    micBtn.addEventListener('click', () => {
      state.audioEnabled = !state.audioEnabled;
      applyLocalTracks();
    });

    camBtn.addEventListener('click', () => {
      state.cameraEnabled = !state.cameraEnabled;
      applyLocalTracks();
    });

    cancelBtn.addEventListener('click', () => {
      if (state.localStream) state.localStream.getTracks().forEach((t) => t.stop());
      window.location.href = '/live-classes';
    });

    joinBtn.addEventListener('click', async () => {
      joinBtn.disabled = true;
      joinBtn.innerHTML = '<i data-lucide="loader"></i> Joining...';
      if (window.lucide) window.lucide.createIcons();

      if (!state.localStream) {
        const ok = await requestMedia();
        if (!ok) {
          joinBtn.disabled = false;
          joinBtn.textContent = 'Join Now';
          return;
        }
      }

      await enterMeeting();
    });

    // Proactively try to preview (but don't block joining if denied)
    requestMedia();
  }

  /* ------------------------------------------------------------ meeting UI */

  function renderMeeting() {
    root.innerHTML = `
      <div class="meeting">
        <header class="meeting__topbar">
          <div>
            <div class="meeting__course">${state.course} · ${state.title}</div>
            <div class="meeting__meta">
              <span id="meetingTimer">00:00</span>
              <span id="participantCount">1 participant</span>
              <span id="connectionStatus">Connecting...</span>
              <span class="meeting__rec-indicator" id="recIndicator" hidden><span class="dot"></span> REC <span id="recTimer">00:00</span></span>
            </div>
          </div>
          <button class="icon-btn" id="leaveTopBtn" title="Leave meeting"><i data-lucide="log-out"></i></button>
        </header>

        <div class="meeting__stage" id="stage" data-count="1"></div>

        <div class="meeting__controls">
          <div class="meeting__controls-inner">
            <button class="ctrl" id="micBtn" title="Microphone"><i data-lucide="mic"></i></button>
            <button class="ctrl" id="camBtn" title="Camera"><i data-lucide="video"></i></button>
            <button class="ctrl" id="screenBtn" title="Share screen"><i data-lucide="monitor-up"></i></button>
            <button class="ctrl" id="handBtn" title="Raise hand"><i data-lucide="hand"></i></button>
            <button class="ctrl" id="reactionBtn" title="Reactions"><i data-lucide="smile"></i></button>
            <button class="ctrl" id="chatBtn" title="Chat"><i data-lucide="message-square"></i><span class="ctrl__badge" id="chatBadge" hidden>0</span></button>
            <button class="ctrl" id="participantsBtn" title="Participants"><i data-lucide="users"></i></button>
            <button class="ctrl" id="recordBtn" title="Record"><i data-lucide="circle-dot"></i></button>
            <button class="ctrl ctrl--danger" id="leaveBtn" title="Leave"><i data-lucide="phone-off"></i></button>
          </div>
        </div>

        <div class="reaction-bar" id="reactionBar" hidden></div>

        <aside class="meeting__panel" id="chatPanel">
          <div class="meeting__panel-head">
            <h3>Meeting Chat</h3>
            <button class="icon-btn" data-close-panel="chat"><i data-lucide="x"></i></button>
          </div>
          <div class="meeting__panel-body" id="chatMessages"></div>
          <form class="meeting__panel-foot" id="chatForm">
            <input type="text" id="chatInput" placeholder="Send a message..." style="flex:1;padding:9px 12px;border-radius:10px;border:1px solid var(--border);background:#202020;color:#fff;font-size:13px;outline:none" />
            <button class="btn btn--primary btn--sm" type="submit"><i data-lucide="send"></i></button>
          </form>
        </aside>

        <aside class="meeting__panel" id="participantsPanel">
          <div class="meeting__panel-head">
            <h3>Participants</h3>
            <button class="icon-btn" data-close-panel="participants"><i data-lucide="x"></i></button>
          </div>
          <div class="meeting__panel-body" id="participantsList"></div>
        </aside>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();
    renderSelfTile();
    bindMeetingControls();
  }

  function renderSelfTile() {
    const stage = document.getElementById('stage');
    if (!stage) return;

    const tile = el(`
      <div class="tile tile--self" data-peer="self">
        <video autoplay playsinline muted></video>
        <div class="tile__label">
          <i data-lucide="mic-off"></i>
          <span>${escapeHtml(state.studentName)} (you)</span>
        </div>
      </div>
    `);

    const video = tile.querySelector('video');
    video.srcObject = state.localStream;

    if (!state.cameraEnabled) video.style.display = 'none';

    stage.appendChild(tile);
    updateTileCount();
    if (window.lucide) window.lucide.createIcons();
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function updateTileCount() {
    const stage = document.getElementById('stage');
    if (!stage) return;
    const count = stage.children.length;
    stage.dataset.count = String(Math.min(count, 4));
  }

  function renderRemoteTile(peerId, name, stream) {
    const stage = document.getElementById('stage');
    if (!stage) return;

    let tile = stage.querySelector(`[data-peer="${peerId}"]`);
    if (!tile) {
      tile = el(`
        <div class="tile" data-peer="${peerId}">
          <video autoplay playsinline></video>
          <div class="tile__label">
            <i data-lucide="user"></i>
            <span>${escapeHtml(name || 'Participant')}</span>
          </div>
          <div class="tile__status" data-status>connecting</div>
        </div>
      `);
      stage.appendChild(tile);
    }

    const video = tile.querySelector('video');
    if (stream) video.srcObject = stream;
    updateTileCount();
    if (window.lucide) window.lucide.createIcons();
  }

  function setTileStatus(peerId, status, label) {
    const stage = document.getElementById('stage');
    if (!stage) return;
    const tile = stage.querySelector(`[data-peer="${peerId}"]`);
    if (!tile) return;

    const statusEl = tile.querySelector('[data-status]');
    if (!statusEl) return;

    statusEl.className = `tile__status tile__status--${status}`;
    statusEl.textContent = label || status;
  }

  /* ------------------------------------------------------------ WebRTC */

  function createPeerConnection(peerId) {
    if (state.pcs.has(peerId)) return state.pcs.get(peerId);

    const pc = new RTCPeerConnection({ iceServers: ICE });

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        state.signaling.send(peerId, 'candidate', event.candidate.toJSON());
      }
    };

    pc.ontrack = (event) => {
      const [stream] = event.streams;
      if (!stream) return;
      state.remoteStreams.set(peerId, stream);
      renderRemoteTile(peerId, state.peers.get(peerId)?.name, stream);
    };

    pc.onconnectionstatechange = () => {
      setTileStatus(peerId, pc.connectionState, pc.connectionState);
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        CF.toast(`Connection to a participant ${pc.connectionState}.`, 'error');
      }
    };

    if (state.localStream) {
      state.localStream.getTracks().forEach((track) => pc.addTrack(track, state.localStream));
    }

    state.pcs.set(peerId, pc);
    return pc;
  }

  async function createOffer(peerId) {
    const pc = createPeerConnection(peerId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    state.signaling.send(peerId, 'offer', offer);
  }

  async function handleOffer(signal) {
    const peerId = signal.from;
    const pc = createPeerConnection(peerId);
    await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    state.signaling.send(peerId, 'answer', answer);
  }

  async function handleAnswer(signal) {
    const pc = state.pcs.get(signal.from);
    if (!pc) return;
    await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
  }

  async function handleCandidate(signal) {
    const pc = state.pcs.get(signal.from);
    if (!pc) return;
    try {
      await pc.addIceCandidate(new RTCIceCandidate(signal.payload));
    } catch (err) {
      console.warn('[webrtc] candidate error', err);
    }
  }

  function closePeer(peerId) {
    const pc = state.pcs.get(peerId);
    if (pc) {
      pc.close();
      state.pcs.delete(peerId);
    }
    state.remoteStreams.delete(peerId);
    state.peers.delete(peerId);

    const stage = document.getElementById('stage');
    const tile = stage?.querySelector(`[data-peer="${peerId}"]`);
    if (tile) tile.remove();
    updateTileCount();
  }

  /* ------------------------------------------------------------ controls */

  function bindMeetingControls() {
    const micBtn = document.getElementById('micBtn');
    const camBtn = document.getElementById('camBtn');
    const screenBtn = document.getElementById('screenBtn');
    const handBtn = document.getElementById('handBtn');
    const reactionBtn = document.getElementById('reactionBtn');
    const chatBtn = document.getElementById('chatBtn');
    const participantsBtn = document.getElementById('participantsBtn');
    const recordBtn = document.getElementById('recordBtn');
    const leaveBtn = document.getElementById('leaveBtn');
    const leaveTopBtn = document.getElementById('leaveTopBtn');

    micBtn.addEventListener('click', toggleMic);
    camBtn.addEventListener('click', toggleCam);
    screenBtn.addEventListener('click', toggleScreenShare);
    handBtn.addEventListener('click', toggleHand);
    reactionBtn.addEventListener('click', toggleReactions);
    chatBtn.addEventListener('click', () => togglePanel('chat'));
    participantsBtn.addEventListener('click', () => togglePanel('participants'));
    recordBtn.addEventListener('click', toggleRecording);
    leaveBtn.addEventListener('click', leaveMeeting);
    leaveTopBtn.addEventListener('click', leaveMeeting);

    document.querySelectorAll('[data-close-panel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById(`${btn.dataset.closePanel}Panel`).classList.remove('is-open');
      });
    });

    const chatForm = document.getElementById('chatForm');
    chatForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const input = document.getElementById('chatInput');
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      appendChatMessage(state.studentName, text, true);
      await state.signaling.send('*', 'chat', { name: state.studentName, text });
    });

    updateControlStates();
  }

  function updateControlStates() {
    const micBtn = document.getElementById('micBtn');
    const camBtn = document.getElementById('camBtn');
    const handBtn = document.getElementById('handBtn');
    const screenBtn = document.getElementById('screenBtn');

    if (micBtn) {
      micBtn.classList.toggle('is-off', !state.audioEnabled);
      micBtn.querySelector('svg')?.setAttribute('data-lucide', state.audioEnabled ? 'mic' : 'mic-off');
    }
    if (camBtn) {
      camBtn.classList.toggle('is-off', !state.cameraEnabled);
      camBtn.querySelector('svg')?.setAttribute('data-lucide', state.cameraEnabled ? 'video' : 'video-off');
    }
    if (handBtn) handBtn.classList.toggle('is-active', state.handRaised);
    if (screenBtn) screenBtn.classList.toggle('is-active', state.screenSharing);

    if (window.lucide) window.lucide.createIcons();
  }

  function toggleMic() {
    state.audioEnabled = !state.audioEnabled;
    state.localStream?.getAudioTracks().forEach((t) => { t.enabled = state.audioEnabled; });
    updateControlStates();
    state.signaling.send('*', state.audioEnabled ? 'unmute' : 'mute', {});
  }

  function toggleCam() {
    state.cameraEnabled = !state.cameraEnabled;
    state.localStream?.getVideoTracks().forEach((t) => { t.enabled = state.cameraEnabled; });

    const selfVideo = document.querySelector('.tile--self video');
    if (selfVideo) selfVideo.style.display = state.cameraEnabled ? '' : 'none';

    updateControlStates();
    state.signaling.send('*', state.cameraEnabled ? 'camera-on' : 'camera-off', {});
  }

  async function toggleScreenShare() {
    if (state.screenSharing) {
      state.screenStream?.getTracks().forEach((t) => t.stop());
      state.screenStream = null;
      state.screenSharing = false;

      // Restore camera track in all peer connections
      const camTrack = state.localStream?.getVideoTracks()[0];
      state.pcs.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
        if (sender && camTrack) sender.replaceTrack(camTrack);
      });
      updateControlStates();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      state.screenStream = stream;
      state.screenSharing = true;

      const screenTrack = stream.getVideoTracks()[0];
      state.pcs.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
        if (sender) sender.replaceTrack(screenTrack);
      });

      screenTrack.addEventListener('ended', () => {
        if (state.screenSharing) toggleScreenShare();
      });

      updateControlStates();
      CF.toast('Screen sharing started.', 'success');
    } catch (err) {
      if (err.name !== 'NotAllowedError') CF.toast('Screen sharing failed.', 'error');
    }
  }

  function toggleHand() {
    state.handRaised = !state.handRaised;
    updateControlStates();
    state.signaling.send('*', state.handRaised ? 'hand-raised' : 'hand-lowered', { name: state.studentName });
    if (state.handRaised) CF.toast('Hand raised.', 'success');
  }

  function toggleReactions() {
    const bar = document.getElementById('reactionBar');
    if (!bar) return;

    if (!bar.hidden) {
      bar.hidden = true;
      return;
    }

    const reactions = ['👍', '❤️', '👏', '😂', '🎉', '✋'];
    bar.innerHTML = '';
    reactions.forEach((emoji) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = emoji;
      btn.addEventListener('click', () => {
        emitReaction(emoji);
        state.signaling.send('*', 'reaction', { emoji, name: state.studentName });
        bar.hidden = true;
      });
      bar.appendChild(btn);
    });
    bar.hidden = false;
  }

  function emitReaction(emoji) {
    const el = document.createElement('div');
    el.className = 'reaction-float';
    el.textContent = emoji;
    el.style.left = `${40 + Math.random() * 20}%`;
    el.style.bottom = '110px';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2400);
  }

  function togglePanel(panel) {
    const el = document.getElementById(`${panel}Panel`);
    if (!el) return;
    const isOpen = el.classList.toggle('is-open');
    if (panel === 'chat' && isOpen) {
      const badge = document.getElementById('chatBadge');
      if (badge) badge.hidden = true;
      state.unreadChat = 0;
    }
  }

  function appendChatMessage(name, text, own = false) {
    const list = document.getElementById('chatMessages');
    if (!list) return;

    const message = el(`
      <div class="chat-msg">
        <div class="chat-msg__head">
          <span class="chat-msg__name">${escapeHtml(name)}</span>
          <span class="chat-msg__time">${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
        <div class="chat-msg__text">${escapeHtml(text)}</div>
      </div>
    `);
    list.appendChild(message);
    list.scrollTop = list.scrollHeight;

    const panel = document.getElementById('chatPanel');
    if (!own && !panel.classList.contains('is-open')) {
      state.unreadChat = (state.unreadChat || 0) + 1;
      const badge = document.getElementById('chatBadge');
      if (badge) {
        badge.hidden = false;
        badge.textContent = String(state.unreadChat);
      }
    }
  }

  function updateParticipantsList(participants) {
    const list = document.getElementById('participantsList');
    const countEl = document.getElementById('participantCount');
    if (!list) return;

    const total = participants.length + (participants.some((p) => p.peerId === state.peerId) ? 0 : 1);
    if (countEl) countEl.textContent = `${participants.length} participant${participants.length === 1 ? '' : 's'}`;

    list.innerHTML = '';
    participants.forEach((p) => {
      const row = el(`
        <div class="participant-row">
          <div class="avatar avatar--sm"><span>${initials(p.name)}</span></div>
          <span class="participant-row__name">${escapeHtml(p.name)}${p.peerId === state.peerId ? ' (you)' : ''}</span>
          <div class="participant-row__icons">
            ${p.handRaised ? '<i data-lucide="hand"></i>' : ''}
            ${p.muted ? '<i data-lucide="mic-off"></i>' : '<i data-lucide="mic"></i>'}
            ${p.camera ? '<i data-lucide="video"></i>' : '<i data-lucide="video-off"></i>'}
          </div>
        </div>
      `);
      list.appendChild(row);

      state.peers.set(p.peerId, p);
    });

    if (window.lucide) window.lucide.createIcons();

    // Update raised-hand indicator on remote tiles
    participants.forEach((p) => {
      const tile = document.querySelector(`[data-peer="${p.peerId}"]`);
      if (!tile) return;
      let hand = tile.querySelector('.tile__hand');
      if (p.handRaised && !hand) {
        hand = el('<span class="tile__hand">✋</span>');
        tile.appendChild(hand);
      } else if (!p.handRaised && hand) {
        hand.remove();
      }
    });
  }

  /* ------------------------------------------------------------ recording */

  function buildRecordStream() {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const destination = audioCtx.createMediaStreamDestination();
    const tracks = [];

    if (state.localStream) {
      state.localStream.getVideoTracks().forEach((t) => tracks.push(t));
      if (state.localStream.getAudioTracks().length) {
        audioCtx.createMediaStreamSource(state.localStream).connect(destination);
      }
    }

    state.remoteStreams.forEach((stream) => {
      if (stream.getAudioTracks().length) {
        audioCtx.createMediaStreamSource(stream).connect(destination);
      }
    });

    if (destination.stream.getAudioTracks().length) {
      tracks.push(destination.stream.getAudioTracks()[0]);
    }

    return new MediaStream(tracks);
  }

  async function toggleRecording() {
    if (state.recording) {
      stopRecording();
      return;
    }

    const consent = confirm(
      'Start recording this class?\n\n' +
      'All participants will see a recording indicator. ' +
      'Only continue if you have consent to record.'
    );
    if (!consent) return;

    if (!window.MediaRecorder) {
      CF.toast('MediaRecorder is not supported in this browser.', 'error');
      return;
    }

    try {
      const stream = buildRecordStream();
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : 'video/webm';

      const recorder = new MediaRecorder(stream, { mimeType });
      state.mediaRecorder = recorder;
      state.recordChunks = [];
      state.recordStartedAt = Date.now();
      state.recording = true;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) state.recordChunks.push(event.data);
      };

      recorder.onstop = async () => {
        const blob = new Blob(state.recordChunks, { type: 'video/webm' });
        await saveRecording(blob);
      };

      recorder.start(1000);

      const indicator = document.getElementById('recIndicator');
      if (indicator) indicator.hidden = false;

      state.recordTimer = setInterval(() => {
        const timer = document.getElementById('recTimer');
        if (timer) timer.textContent = formatDuration(Date.now() - state.recordStartedAt);
      }, 1000);

      state.signaling.send('*', 'recording-started', { name: state.studentName });
      CF.toast('Recording started.', 'success');
    } catch (err) {
      CF.toast(`Recording failed: ${err.message}`, 'error');
    }
  }

  function stopRecording() {
    if (!state.mediaRecorder) return;
    state.recording = false;
    state.mediaRecorder.stop();
    clearInterval(state.recordTimer);

    const indicator = document.getElementById('recIndicator');
    if (indicator) indicator.hidden = true;

    state.signaling.send('*', 'recording-stopped', {});
    CF.toast('Recording stopped — saving...', 'success');
  }

  async function saveRecording(blob) {
    const duration = formatDuration(Date.now() - state.recordStartedAt);

    try {
      const response = await fetch(
        `/api/recordings/upload?meetingId=${encodeURIComponent(state.meetingId)}&title=${encodeURIComponent(state.title)}&duration=${encodeURIComponent(duration)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'video/webm' },
          body: blob
        }
      );

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Upload failed.');

      CF.toast('Recording saved to your Recordings library.', 'success');

      // Also provide immediate local download
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `campusflow-${state.meetingId}-${Date.now()}.webm`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      CF.toast(`Failed to save recording: ${err.message}`, 'error');
    }
  }

  /* ------------------------------------------------------------ lifecycle */

  async function enterMeeting() {
    state.peerId = `peer-${Math.random().toString(36).slice(2, 10)}`;
    state.signaling = new CF.Signaling(state.meetingId, state.peerId);

    state.signaling
      .on('state', ({ connected }) => {
        const el = document.getElementById('connectionStatus');
        if (el) el.textContent = connected ? 'Signaling connected' : 'Signaling disconnected';
      })
      .on('participants', (participants) => {
        updateParticipantsList(participants);

        // Initiate offers to new peers (deterministic initiator)
        participants.forEach((p) => {
          if (p.peerId === state.peerId) return;
          if (!state.pcs.has(p.peerId) && state.peerId > p.peerId) {
            createOffer(p.peerId).catch((err) => console.warn('[offer] failed', err));
          }
        });
      })
      .on('offer', handleOffer)
      .on('answer', handleAnswer)
      .on('candidate', handleCandidate)
      .on('leave', (signal) => closePeer(signal.from))
      .on('chat', (signal) => {
        appendChatMessage(signal.payload.name, signal.payload.text);
      })
      .on('reaction', (signal) => emitReaction(signal.payload.emoji))
      .on('hand-raised', (signal) => {
        CF.toast(`${signal.payload.name} raised their hand.`, 'info');
      })
      .on('recording-started', (signal) => {
        const indicator = document.getElementById('recIndicator');
        if (indicator) indicator.hidden = false;
      })
      .on('recording-stopped', () => {
        const indicator = document.getElementById('recIndicator');
        if (indicator) indicator.hidden = true;
      });

    renderMeeting();

    try {
      await state.signaling.start(state.studentName, 'student');
      state.startedAt = Date.now();
      startMeetingTimer();

      const statusEl = document.getElementById('connectionStatus');
      if (statusEl) statusEl.textContent = state.turnConfigured ? 'Signaling connected' : 'Signaling connected (STUN only)';
    } catch (err) {
      CF.toast(`Could not join meeting: ${err.message}`, 'error');
      setTimeout(() => window.location.href = '/live-classes', 2000);
    }
  }

  function startMeetingTimer() {
    setInterval(() => {
      const el = document.getElementById('meetingTimer');
      if (el && state.startedAt) el.textContent = formatDuration(Date.now() - state.startedAt);
    }, 1000);
  }

  async function leaveMeeting() {
    if (state.recording) {
      const confirmLeave = confirm('A recording is in progress. Stop recording and leave?');
      if (!confirmLeave) return;
      stopRecording();
    }

    if (state.signaling) await state.signaling.stop();

    state.pcs.forEach((pc) => pc.close());
    state.pcs.clear();

    state.localStream?.getTracks().forEach((t) => t.stop());
    state.screenStream?.getTracks().forEach((t) => t.stop());

    window.location.href = '/live-classes';
  }

  /* ------------------------------------------------------------ boot */

  renderPrejoin();

  window.addEventListener('beforeunload', () => {
    if (state.signaling) state.signaling.stop();
    state.localStream?.getTracks().forEach((t) => t.stop());
  });
})();