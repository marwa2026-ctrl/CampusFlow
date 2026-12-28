'use strict';

const path = require('path');
const ejs = require('ejs');

const config = require('../config');
const db = require('../utils/db');
const sessions = require('../utils/sessions');
const { verifyPassword } = require('../utils/auth');
const { sendJson, redirect, sendHtml } = require('../utils/http');

/* --------------------------------------------------------------- login page */

async function loginPage(req, res) {
  if (req.user) return redirect(res, '/');

  const html = await ejs.renderFile(path.join(config.viewsDir, 'layouts', 'login.ejs'), {
    error: null,
    email: 'aarav.mehta@campusflow.edu',
    password: 'campusflow'
  });

  sendHtml(res, 200, html);
}

/* --------------------------------------------------------------- login */

async function login(req, res) {
  const { email, password } = req.body || {};

  if (!email || !password) {
    return sendJson(res, 400, { error: 'Email and password are required.' });
  }

  const normalized = String(email).trim().toLowerCase();
  const student = db.find('students', (s) => s.email.toLowerCase() === normalized);

  if (!student) {
    console.warn(`[auth] 401: no student found for "${normalized}"`);
    return sendJson(res, 401, { error: 'Invalid email or password.' });
  }

  if (!student.passwordHash) {
    console.warn(`[auth] 401: "${normalized}" has no passwordHash (delete the data/ folder and restart)`);
    return sendJson(res, 401, { error: 'Invalid email or password.' });
  }

  if (!verifyPassword(password, student.passwordHash)) {
    console.warn(`[auth] 401: wrong password for "${normalized}"`);
    return sendJson(res, 401, { error: 'Invalid email or password.' });
  }

  const sid = sessions.create(student.id);

  res.setHeader(
    'Set-Cookie',
    `${config.sessionCookie}=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(config.sessionTtlMs / 1000)}`
  );

  sendJson(res, 200, {
    ok: true,
    student: { id: student.id, name: student.name }
  });
}

/* --------------------------------------------------------------- logout */

async function logout(req, res) {
  const sid = req.cookies[config.sessionCookie];
  if (sid) sessions.destroy(sid);

  res.setHeader('Set-Cookie', `${config.sessionCookie}=; Path=/; HttpOnly; Max-Age=0`);
  sendJson(res, 200, { ok: true });
}

/* --------------------------------------------------------------- exports */

module.exports = { loginPage, login, logout };