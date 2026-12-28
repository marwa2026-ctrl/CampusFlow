'use strict';
const db = require('../utils/db');
const config = require('../config');
const { sendJson } = require('../utils/http');

/**
 * In-memory signaling state.
 * rooms: Map<meetingId, {
 *   participants: Map<peerId, { peerId, name, role, handRaised, muted, camera, lastSeen }>,
 *   signals: Array<{ seq, from, to, type, payload, ts }>,
 *   seq: number
 * }>
 */
const rooms = new Map();

function getRoom(meetingId) {
  if (!rooms.has(meetingId)) {
    rooms.set(meetingId, { participants: new Map(), signals: [], seq: 0 });
  }
  return rooms.get(meetingId);
}

function pruneRoom(room) {
  const now = Date.now();

  for (const [peerId, peer] of room.participants) {
    if (now - peer.lastSeen > config.signaling.peerTimeoutMs) {
      room.participants.delete(peerId);
      room.signals.push({
        seq: ++room.seq,
        from: peerId,
        to: '*',
        type: 'leave',
        payload: {},
        ts: now
      });
    }
  }

  room.signals = room.signals.filter((s) => now - s.ts < config.signaling.signalTtlMs);
}

setInterval(() => {
  for (const [meetingId, room] of rooms) {
    pruneRoom(room);
    if (!room.participants.size && !room.signals.length) rooms.delete(meetingId);
  }
}, 5000).unref();

/* --------------------------------------------------------------- handlers */

function canAccess(req, meetingId) {
  const meeting = db.find('meetings', (m) => m.id === meetingId);
  if (!meeting) return { error: 'Meeting not found.', status: 404 };
  if (!req.user.enrolledCourses.includes(meeting.courseId)) {
    return { error: 'You are not enrolled in this course.', status: 403 };
  }
  return { meeting };
}

exports.info = (req, res) => {
  const check = canAccess(req, req.params.meetingId);
  if (check.error) return sendJson(res, check.status, { error: check.error });

  const room = getRoom(req.params.meetingId);
  sendJson(res, 200, {
    meeting: check.meeting,
    participantCount: room.participants.size,
    iceServers: config.webrtc.iceServers,
    turnConfigured: config.webrtc.turnConfigured,
    maxPeers: config.signaling.maxPeersPerRoom
  });
};

exports.join = (req, res) => {
  const check = canAccess(req, req.params.meetingId);
  if (check.error) return sendJson(res, check.status, { error: check.error });

  const { peerId, name, role } = req.body || {};
  if (!peerId || !name) return sendJson(res, 400, { error: 'peerId and name are required.' });

  const room = getRoom(req.params.meetingId);
  pruneRoom(room);

  if (room.participants.size >= config.signaling.maxPeersPerRoom && !room.participants.has(peerId)) {
    return sendJson(res, 503, {
      error: `This classroom has reached its mesh limit of ${config.signaling.maxPeersPerRoom} participants.`
    });
  }

  const existing = Array.from(room.participants.values()).filter((p) => p.peerId !== peerId);

  room.participants.set(peerId, {
    peerId,
    name: String(name).slice(0, 60),
    role: role === 'teacher' ? 'teacher' : 'student',
    handRaised: false,
    muted: false,
    camera: false,
    lastSeen: Date.now()
  });

  sendJson(res, 200, {
    ok: true,
    peerId,
    peers: existing.map((p) => ({ ...p, lastSeen: undefined })),
    seq: room.seq
  });
};

exports.poll = (req, res) => {
  const check = canAccess(req, req.params.meetingId);
  if (check.error) return sendJson(res, check.status, { error: check.error });

  const peerId = req.query.peerId;
  const since = Number(req.query.since) || 0;

  if (!peerId) return sendJson(res, 400, { error: 'peerId is required.' });

  const room = getRoom(req.params.meetingId);
  pruneRoom(room);

  const peer = room.participants.get(peerId);
  if (peer) peer.lastSeen = Date.now();

  const signals = room.signals.filter((s) => s.seq > since && (s.to === peerId || s.to === '*'));

  sendJson(res, 200, {
    seq: room.seq,
    signals,
    participants: Array.from(room.participants.values()).map((p) => ({
      peerId: p.peerId,
      name: p.name,
      role: p.role,
      handRaised: p.handRaised,
      muted: p.muted,
      camera: p.camera
    }))
  });
};

exports.signal = (req, res) => {
  const check = canAccess(req, req.params.meetingId);
  if (check.error) return sendJson(res, check.status, { error: check.error });

  const { from, to, type, payload } = req.body || {};
  if (!from || !to || !type) return sendJson(res, 400, { error: 'from, to and type are required.' });

  const room = getRoom(req.params.meetingId);
  pruneRoom(room);

  room.signals.push({ seq: ++room.seq, from, to, type, payload: payload || {}, ts: Date.now() });

  // Update presence flags for known signal types
  if (['hand-raised', 'hand-lowered', 'mute', 'unmute', 'camera-on', 'camera-off'].includes(type)) {
    const peer = room.participants.get(from);
    if (peer) {
      if (type === 'hand-raised') peer.handRaised = true;
      if (type === 'hand-lowered') peer.handRaised = false;
      if (type === 'mute') peer.muted = true;
      if (type === 'unmute') peer.muted = false;
      if (type === 'camera-on') peer.camera = true;
      if (type === 'camera-off') peer.camera = false;
      peer.lastSeen = Date.now();
    }
  }

  sendJson(res, 200, { ok: true, seq: room.seq });
};

exports.leave = (req, res) => {
  const check = canAccess(req, req.params.meetingId);
  if (check.error) return sendJson(res, check.status, { error: check.error });

  const { peerId } = req.body || {};
  if (!peerId) return sendJson(res, 400, { error: 'peerId is required.' });

  const room = getRoom(req.params.meetingId);
  if (room.participants.delete(peerId)) {
    room.signals.push({
      seq: ++room.seq,
      from: peerId,
      to: '*',
      type: 'leave',
      payload: {},
      ts: Date.now()
    });
  }

  sendJson(res, 200, { ok: true });
};