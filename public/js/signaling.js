'use strict';

/**
 * HTTP-polling signaling client for CampusFlow.
 *
 * Usage:
 *   const signaling = new CF.Signaling(meetingId, peerId);
 *   signaling.on('offer', handler);
 *   signaling.on('answer', handler);
 *   signaling.on('candidate', handler);
 *   signaling.on('leave', handler);
 *   signaling.on('participants', handler);
 *   signaling.on('state', handler);
 *   await signaling.start();
 *   signaling.send(targetPeerId, 'offer', payload);
 */
(function () {
  class Signaling {
    constructor(meetingId, peerId) {
      this.meetingId = meetingId;
      this.peerId = peerId;
      this.since = 0;
      this.handlers = {};
      this.polling = false;
      this.timer = null;
      this.pollInterval = 900;
      this.connected = false;
    }

    on(event, handler) {
      if (!this.handlers[event]) this.handlers[event] = [];
      this.handlers[event].push(handler);
      return this;
    }

    emit(event, payload) {
      (this.handlers[event] || []).forEach((handler) => {
        try { handler(payload); } catch (err) { console.error(`[signaling] ${event} handler error`, err); }
      });
    }

    async start(name, role = 'student') {
      const response = await CF.api(`/api/meeting/${this.meetingId}/join`, {
        method: 'POST',
        body: { peerId: this.peerId, name, role }
      });

      this.since = response.seq || 0;
      this.connected = true;
      this.emit('state', { connected: true });
      this.emit('participants', response.peers || []);

      this.polling = true;
      this.loop();
      return response;
    }

    async loop() {
      while (this.polling) {
        try {
          const data = await CF.api(
            `/api/meeting/${this.meetingId}/poll?peerId=${encodeURIComponent(this.peerId)}&since=${this.since}`
          );

          this.since = data.seq;
          this.emit('participants', data.participants || []);

          (data.signals || []).forEach((signal) => {
            if (signal.from === this.peerId) return;
            this.emit(signal.type, signal);
            this.emit('signal', signal);
          });
        } catch (err) {
          console.warn('[signaling] poll failed:', err.message);
          this.emit('state', { connected: false, error: err.message });
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }

        await new Promise((r) => setTimeout(r, this.pollInterval));
      }
    }

    async send(to, type, payload) {
      return CF.api(`/api/meeting/${this.meetingId}/signal`, {
        method: 'POST',
        body: { from: this.peerId, to, type, payload: payload || {} }
      });
    }

    async stop() {
      this.polling = false;
      if (this.timer) clearTimeout(this.timer);
      try {
        await CF.api(`/api/meeting/${this.meetingId}/leave`, {
          method: 'POST',
          body: { peerId: this.peerId }
        });
      } catch (err) {
        console.warn('[signaling] leave failed:', err.message);
      }
      this.connected = false;
      this.emit('state', { connected: false });
    }
  }

  window.CF = window.CF || {};
  window.CF.Signaling = Signaling;
})();