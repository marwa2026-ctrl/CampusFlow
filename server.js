'use strict';

const http = require('http');
const { URL } = require('url');

const config = require('./config');
const router = require('./routes');
const db = require('./utils/db');
const sessions = require('./utils/sessions');
const { serveStatic } = require('./utils/static');
const { parseCookies, parseBody, sendText, sendJson } = require('./utils/http');
const { ensureSeed, refreshMeetings } = require('./utils/seed');

/* --------------------------------------------------------------- request handler */

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    return sendText(res, 400, 'Bad Request');
  }

  req.pathname = decodeURIComponent(url.pathname);
  req.query = Object.fromEntries(url.searchParams.entries());
  req.cookies = parseCookies(req.headers.cookie || '');
  req.session = sessions.get(req.cookies[config.sessionCookie]);
  req.user = req.session
    ? db.find('students', (s) => s.id === req.session.studentId)
    : null;
  req.body = {};

  try {
    if (req.pathname.startsWith('/public/')) {
      return serveStatic(req, res);
    }

    if (req.pathname === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }

    if (BODY_METHODS.has(req.method)) {
      try {
        req.body = await parseBody(req);
      } catch (err) {
        if (err.statusCode === 400 || err.statusCode === 413) {
          return sendJson(res, err.statusCode, { error: err.message });
        }
        throw err;
      }
    }

    const handled = await router.handle(req, res);
    if (handled) return;

    if (req.pathname.startsWith('/api/')) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Endpoint not found.' }));
    }

    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><title>404</title>
      <style>body{background:#EDF2F8;color:#1E293B;font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0}
      a{color:#5B6AD0;font-weight:600;text-decoration:none}</style></head>
      <body><div style="text-align:center"><h1 style="font-size:64px;margin:0">404</h1>
      <p style="color:#64748B">This page doesn't exist.</p>
      <a href="/">Return to CampusFlow</a></div></body></html>`);
  } catch (err) {
    console.error('[error]', err);
    if (res.headersSent) return res.end();
    if (req.pathname.startsWith('/api/')) {
      res.writeHead(err.statusCode || 500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: err.message || 'Server error.' }));
    }
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Server error: ${err.message}`);
  }
});

/* --------------------------------------------------------------- boot */

(async function boot() {
  try {
    console.log('\n[boot] connecting to MongoDB...');
    await db.connect(config.mongodb.uri, config.mongodb.dbName);

    console.log('[boot] ensuring seed data...');
    ensureSeed();

    refreshMeetings();

    server.listen(config.port, () => {
      console.log(`\n  CampusFlow — Your Academic Life. One Connected Space.`);
      console.log(`  ▸ http://localhost:${config.port}`);
      console.log(`  ▸ Demo login: aarav.mehta@campusflow.edu / campusflow`);
      console.log(`  ▸ MongoDB database: ${config.mongodb.dbName}`);
      console.log(`  ▸ WebRTC TURN configured: ${config.webrtc.turnConfigured ? 'yes' : 'no (STUN only)'}\n`);
    });
  } catch (err) {
    console.error('\n[boot] FATAL — could not start CampusFlow:');
    console.error(err.message || err);
    if (err.name === 'MongoServerSelectionError') {
      console.error('\n  → Check that your MongoDB Atlas URI is correct, the user has access,');
      console.error('    and your IP is whitelisted in Atlas → Network Access.\n');
    }
    process.exit(1);
  }
})();

/* --------------------------------------------------------------- shutdown */

async function shutdown() {
  console.log('\n  Shutting down CampusFlow...');
  server.close();
  try {
    await db.disconnect();
  } catch (err) {
    console.warn('[shutdown] error during disconnect:', err.message);
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);