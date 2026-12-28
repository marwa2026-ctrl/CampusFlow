'use strict';
const { sendJson, redirect } = require('./http');

class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, handler, opts = {}) {
    const keys = [];
    const regex = new RegExp(
      '^' + pattern.replace(/:[^/]+/g, (m) => { keys.push(m.slice(1)); return '([^/]+)'; }) + '$'
    );
    this.routes.push({ method, regex, keys, handler, auth: opts.auth !== false });
  }

  get(p, h, o) { this.add('GET', p, h, o); }
  post(p, h, o) { this.add('POST', p, h, o); }
  put(p, h, o) { this.add('PUT', p, h, o); }
  patch(p, h, o) { this.add('PATCH', p, h, o); }
  delete(p, h, o) { this.add('DELETE', p, h, o); }

  async handle(req, res) {
    for (const route of this.routes) {
      if (route.method !== req.method) continue;
      const match = route.regex.exec(req.pathname);
      if (!match) continue;

      req.params = {};
      route.keys.forEach((key, i) => { req.params[key] = decodeURIComponent(match[i + 1]); });

      if (route.auth && !req.user) {
        if (req.pathname.startsWith('/api/')) {
          sendJson(res, 401, { error: 'Authentication required' });
        } else {
          redirect(res, '/login');
        }
        return true;
      }

      await route.handler(req, res);
      return true;
    }
    return false;
  }
}

module.exports = { Router };