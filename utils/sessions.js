'use strict';
const { randomToken } = require('./auth');
const config = require('../config');

const sessions = new Map(); // sid -> { studentId, expiresAt }

function create(studentId) {
  const sid = randomToken(24);
  sessions.set(sid, { studentId, expiresAt: Date.now() + config.sessionTtlMs });
  return sid;
}

function get(sid) {
  if (!sid) return null;
  const session = sessions.get(sid);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(sid);
    return null;
  }
  return session;
}

function destroy(sid) {
  sessions.delete(sid);
}

// periodic cleanup
setInterval(() => {
  const now = Date.now();
  for (const [sid, s] of sessions) if (s.expiresAt < now) sessions.delete(sid);
}, 60 * 60 * 1000).unref();

module.exports = { create, get, destroy };