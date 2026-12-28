'use strict';

const path = require('path');
const ejs = require('ejs');

const config = require('../config');
const db = require('./db');

/* --------------------------------------------------------------- navigation */

const NAV = [
  {
    section: 'Main',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: 'layout-dashboard', href: '/' },
      { id: 'live-classes', label: 'Live Classes', icon: 'radio', href: '/live-classes' },
      { id: 'classes', label: 'My Classes', icon: 'book-open', href: '/classes' },
      { id: 'timetable', label: 'Time Table', icon: 'calendar-days', href: '/timetable' },
      { id: 'attendance', label: 'Attendance', icon: 'clipboard-check', href: '/attendance' },
      { id: 'materials', label: 'Materials', icon: 'folder-open', href: '/materials' },
      { id: 'assignments', label: 'Assignments', icon: 'file-check-2', href: '/assignments' },
      { id: 'exams', label: 'Exams', icon: 'graduation-cap', href: '/exams' },
      { id: 'recordings', label: 'Recordings', icon: 'video', href: '/recordings' },
      { id: 'grades', label: 'Grades', icon: 'bar-chart-3', href: '/grades' }
    ]
  },
  {
    section: 'Student Services',
    items: [
      { id: 'complaints', label: 'Complaints', icon: 'message-square-warning', href: '/complaints' },
      { id: 'scholarships', label: 'Scholarships', icon: 'award', href: '/scholarships' },
      { id: 'planner', label: 'Study Planner', icon: 'list-checks', href: '/planner' },
      { id: 'notifications', label: 'Notifications', icon: 'bell', href: '/notifications' },
      { id: 'messages', label: 'Messages', icon: 'mail', href: '/messages' }
    ]
  },
  {
    section: 'Personal',
    items: [
      { id: 'profile', label: 'Profile', icon: 'user-round', href: '/profile' },
      { id: 'certificates', label: 'Certificates', icon: 'scroll-text', href: '/certificates' },
      { id: 'instructions', label: 'Instructions', icon: 'info', href: '/instructions' },
      { id: 'settings', label: 'Settings', icon: 'settings', href: '/settings' }
    ]
  }
];

/* --------------------------------------------------------------- helpers */

function publicStudent(student) {
  if (!student) return null;
  const { passwordHash, password, ...rest } = student;
  return rest;
}

/* --------------------------------------------------------------- render page */

async function renderPage(req, res, page, data = {}) {
  const student = publicStudent(req.user);

  const pageData = {
    student,
    page,
    title: data.title || 'CampusFlow',
    breadcrumb: data.breadcrumb || null,
    ...data
  };

  /* 1. Render the page body (sync — no { async: true }) */
  const body = await ejs.renderFile(
    path.join(config.viewsDir, 'pages', `${page}.ejs`),
    pageData
  );

  /* 2. Compute badge counts */
  const unread = req.user
    ? db.filter('notifications', (n) => n.studentId === req.user.id && !n.read).length
    : 0;

  const unreadMessages = req.user
    ? db.filter('messages', (m) => m.studentId === req.user.id && m.unread).length
    : 0;

  /* 3. Wrap the body inside the layout (sync — no { async: true }) */
  const html = await ejs.renderFile(
    path.join(config.viewsDir, 'layouts', 'app.ejs'),
    {
      ...pageData,
      nav: NAV,
      body,
      unread,
      unreadMessages,
      css: data.css || [],
      scripts: data.scripts || []
    }
  );

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

/* --------------------------------------------------------------- exports */

module.exports = { renderPage, NAV, publicStudent };