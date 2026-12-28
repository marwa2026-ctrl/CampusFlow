'use strict';

const path = require('path');

module.exports = {
  port: Number(process.env.PORT) || 3000,

  /* ---------------------------------------------------------------- MongoDB */
  mongodb: {
    uri: process.env.MONGODB_URI || 'mongodb://localhost:27017/campusflow',
    dbName: process.env.MONGODB_DB || 'campusflow'
  },

  /* ---------------------------------------------------------------- paths */
  viewsDir: path.join(__dirname, '..', 'views'),
  publicDir: path.join(__dirname, '..', 'public'),
  uploadsDir: path.join(__dirname, '..', 'public', 'uploads'),

  /* ---------------------------------------------------------------- auth */
  sessionCookie: 'cf_sid',
  sessionTtlMs: 7 * 24 * 60 * 60 * 1000,

  /* ---------------------------------------------------------------- limits */
  maxJsonBodyBytes: 20 * 1024 * 1024,
  maxRawUploadBytes: 200 * 1024 * 1024,

  /* ---------------------------------------------------------------- WebRTC */
  webrtc: {
    iceServers: [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }
      // { urls: ['turn:turn.example.com:3478'], username: '...', credential: '...' }
    ],
    turnConfigured: false
  },

  /* ---------------------------------------------------------------- signaling */
  signaling: {
    peerTimeoutMs: 12000,
    signalTtlMs: 60000,
    maxPeersPerRoom: 6
  }
};