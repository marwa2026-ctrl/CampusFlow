'use strict';
const db = require('../utils/db');
const { sendJson, readRawBody } = require('../utils/http');
const { hashPassword, verifyPassword } = require('../utils/auth');
const config = require('../config');
const fs = require('fs');
const path = require('path');

/* ---------------------------------------------------------- helpers */

function ok(res, data = {}) { sendJson(res, 200, { ok: true, ...data }); }
function fail(res, status, error) { sendJson(res, status, { error }); }

function findOwnedSubmission(studentId, assignmentId) {
  return db.find('submissions', (s) => s.assignmentId === assignmentId && s.studentId === studentId);
}

/* ---------------------------------------------------------- session */

exports.session = (req, res) => {
  if (!req.user) return fail(res, 401, 'Not authenticated');
  ok(res, { student: { id: req.user.id, name: req.user.name, email: req.user.email } });
};

/* ---------------------------------------------------------- dashboard */

exports.dashboard = (req, res) => {
  const student = req.user;
  const now = new Date();

  const assignments = db.filter('assignments', (a) => student.enrolledCourses.includes(a.courseId));
  const pending = assignments.filter((a) => {
    const sub = findOwnedSubmission(student.id, a.id);
    return !sub && new Date(a.dueDate) >= now;
  });

  ok(res, {
    pendingAssignments: pending.length,
    notifications: db.filter('notifications', (n) => n.studentId === student.id && !n.read).length
  });
};

/* ---------------------------------------------------------- profile */

exports.updateProfile = async (req, res) => {
  const student = req.user;
  const { name, phone, bio, address, avatar } = req.body || {};

  const patch = {};
  if (typeof name === 'string' && name.trim().length >= 2) patch.name = name.trim().slice(0, 80);
  if (typeof phone === 'string') patch.phone = phone.trim().slice(0, 40);
  if (typeof bio === 'string') patch.bio = bio.trim().slice(0, 600);
  if (typeof address === 'string') patch.address = address.trim().slice(0, 200);
  if (typeof avatar === 'string' && avatar.startsWith('data:image/')) patch.avatar = avatar;

  if (!Object.keys(patch).length) return fail(res, 400, 'No valid fields to update.');

  const updated = db.update('students', student.id, patch);
  ok(res, { student: { id: updated.id, name: updated.name, phone: updated.phone, bio: updated.bio, address: updated.address, avatar: updated.avatar } });
};

exports.changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};

  if (!currentPassword || !newPassword) return fail(res, 400, 'Both password fields are required.');
  if (String(newPassword).length < 8) return fail(res, 400, 'New password must be at least 8 characters.');
  if (!verifyPassword(currentPassword, req.user.passwordHash)) return fail(res, 401, 'Current password is incorrect.');

  db.update('students', req.user.id, { passwordHash: hashPassword(newPassword) });
  ok(res, { message: 'Password updated successfully.' });
};

exports.updatePreferences = async (req, res) => {
  const student = req.user;
  const { theme, notifications, weekStartsOn, compactTimetable } = req.body || {};

  const preferences = { ...student.preferences };

  if (theme === 'dark' || theme === 'light') preferences.theme = theme;
  if (typeof weekStartsOn === 'number') preferences.weekStartsOn = weekStartsOn;
  if (typeof compactTimetable === 'boolean') preferences.compactTimetable = compactTimetable;
  if (notifications && typeof notifications === 'object') {
    preferences.notifications = { ...preferences.notifications, ...notifications };
  }

  db.update('students', student.id, { preferences });
  ok(res, { preferences });
};

/* ---------------------------------------------------------- timetable */

exports.timetableList = (req, res) => {
  const entries = db.filter('timetable', (t) => t.type === 'official' || t.studentId === req.user.id);
  ok(res, { entries });
};

exports.timetableCreate = (req, res) => {
  const { title, day, start, end, courseId, room, notes } = req.body || {};

  if (!title || !title.trim()) return fail(res, 400, 'Title is required.');
  if (typeof day !== 'number' || day < 0 || day > 6) return fail(res, 400, 'Invalid day.');
  if (!/^\d{2}:\d{2}$/.test(start || '') || !/^\d{2}:\d{2}$/.test(end || '')) return fail(res, 400, 'Invalid time format.');

  const entry = db.insert('timetable', {
    type: 'personal',
    studentId: req.user.id,
    title: title.trim().slice(0, 80),
    day,
    start,
    end,
    courseId: courseId || null,
    room: (room || 'Personal').slice(0, 60),
    notes: (notes || '').slice(0, 300),
    teacherId: null,
    kind: 'personal'
  });

  ok(res, { entry });
};

exports.timetableUpdate = (req, res) => {
  const entry = db.find('timetable', (t) => t.id === req.params.id);

  if (!entry) return fail(res, 404, 'Entry not found.');
  if (entry.type === 'official') return fail(res, 403, 'Official timetable entries cannot be modified by students.');
  if (entry.studentId !== req.user.id) return fail(res, 403, 'You can only edit your own entries.');

  const { title, day, start, end, room, notes } = req.body || {};
  const patch = {};
  if (title) patch.title = title.trim().slice(0, 80);
  if (typeof day === 'number' && day >= 0 && day <= 6) patch.day = day;
  if (/^\d{2}:\d{2}$/.test(start || '')) patch.start = start;
  if (/^\d{2}:\d{2}$/.test(end || '')) patch.end = end;
  if (typeof room === 'string') patch.room = room.slice(0, 60);
  if (typeof notes === 'string') patch.notes = notes.slice(0, 300);

  ok(res, { entry: db.update('timetable', entry.id, patch) });
};

exports.timetableDelete = (req, res) => {
  const entry = db.find('timetable', (t) => t.id === req.params.id);

  if (!entry) return fail(res, 404, 'Entry not found.');
  if (entry.type === 'official') return fail(res, 403, 'Official timetable entries cannot be deleted.');
  if (entry.studentId !== req.user.id) return fail(res, 403, 'You can only delete your own entries.');

  db.remove('timetable', entry.id);
  ok(res);
};

/* ---------------------------------------------------------- assignments */

exports.assignmentsList = (req, res) => {
  const student = req.user;
  const assignments = db.filter('assignments', (a) => student.enrolledCourses.includes(a.courseId))
    .map((a) => {
      const sub = findOwnedSubmission(student.id, a.id);
      return { ...a, submission: sub || null, status: sub ? sub.status : 'not-started' };
    });
  ok(res, { assignments });
};

exports.assignmentGet = (req, res) => {
  const assignment = db.find('assignments', (a) => a.id === req.params.id);
  if (!assignment) return fail(res, 404, 'Assignment not found.');
  if (!req.user.enrolledCourses.includes(assignment.courseId)) return fail(res, 403, 'Not enrolled in this course.');

  ok(res, { assignment, submission: findOwnedSubmission(req.user.id, assignment.id) || null });
};

exports.assignmentDraft = (req, res) => {
  const assignment = db.find('assignments', (a) => a.id === req.params.id);
  if (!assignment) return fail(res, 404, 'Assignment not found.');
  if (!req.user.enrolledCourses.includes(assignment.courseId)) return fail(res, 403, 'Not enrolled in this course.');

  const existing = findOwnedSubmission(req.user.id, assignment.id);
  if (existing && existing.status === 'graded') return fail(res, 403, 'This submission has already been graded.');
  if (existing && existing.status === 'submitted') return fail(res, 409, 'This assignment has already been submitted.');

  const content = String(req.body?.content || '').slice(0, 20000);
  const files = Array.isArray(req.body?.files) ? req.body.files.slice(0, 5) : [];

  if (existing) {
    const updated = db.update('submissions', existing.id, { content, files, status: 'draft', updatedAt: new Date().toISOString() });
    return ok(res, { submission: updated });
  }

  const created = db.insert('submissions', {
    assignmentId: assignment.id,
    studentId: req.user.id,
    status: 'draft',
    content,
    files
  });
  ok(res, { submission: created });
};

exports.assignmentSubmit = (req, res) => {
  const assignment = db.find('assignments', (a) => a.id === req.params.id);
  if (!assignment) return fail(res, 404, 'Assignment not found.');
  if (!req.user.enrolledCourses.includes(assignment.courseId)) return fail(res, 403, 'Not enrolled in this course.');

  const existing = findOwnedSubmission(req.user.id, assignment.id);
  if (existing && existing.status === 'submitted') return fail(res, 409, 'Assignment already submitted.');
  if (existing && existing.status === 'graded') return fail(res, 403, 'Assignment already graded.');

  const overdue = new Date(assignment.dueDate) < new Date();
  if (overdue && !assignment.allowLate) return fail(res, 403, 'The submission deadline has passed.');

  const content = String(req.body?.content || '').trim();
  const files = Array.isArray(req.body?.files) ? req.body.files.slice(0, 5) : [];

  if (!content && !files.length) return fail(res, 400, 'Provide an answer or attach at least one file.');

  const patch = {
    content,
    files,
    status: 'submitted',
    submittedAt: new Date().toISOString()
  };

  const submission = existing
    ? db.update('submissions', existing.id, patch)
    : db.insert('submissions', { assignmentId: assignment.id, studentId: req.user.id, ...patch });

  // create confirmation notification
  db.insert('notifications', {
    studentId: req.user.id,
    type: 'assignment',
    title: 'Submission confirmed',
    body: `Your submission for "${assignment.title}" was received.`,
    link: `/assignments/${assignment.id}`,
    read: false
  });

  ok(res, { submission, message: 'Assignment submitted successfully.' });
};

/* ---------------------------------------------------------- notifications */

exports.notificationsList = (req, res) => {
  const notifications = db.filter('notifications', (n) => n.studentId === req.user.id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  ok(res, { notifications });
};

exports.notificationRead = (req, res) => {
  const notification = db.find('notifications', (n) => n.id === req.params.id);
  if (!notification) return fail(res, 404, 'Notification not found.');
  if (notification.studentId !== req.user.id) return fail(res, 403, 'Not your notification.');

  ok(res, { notification: db.update('notifications', notification.id, { read: true }) });
};

exports.notificationsReadAll = (req, res) => {
  const notifications = db.filter('notifications', (n) => n.studentId === req.user.id && !n.read);
  notifications.forEach((n) => db.update('notifications', n.id, { read: true }));
  ok(res, { updated: notifications.length });
};

exports.notificationDelete = (req, res) => {
  const notification = db.find('notifications', (n) => n.id === req.params.id);
  if (!notification) return fail(res, 404, 'Notification not found.');
  if (notification.studentId !== req.user.id) return fail(res, 403, 'Not your notification.');

  db.remove('notifications', notification.id);
  ok(res);
};

/* ---------------------------------------------------------- messages */

exports.messagesList = (req, res) => {
  const conversations = db.filter('messages', (c) => c.studentId === req.user.id);
  ok(res, { conversations });
};

exports.messageSend = (req, res) => {
  const conversation = db.find('messages', (c) => c.id === req.params.conversationId);
  if (!conversation) return fail(res, 404, 'Conversation not found.');
  if (conversation.studentId !== req.user.id) return fail(res, 403, 'Not your conversation.');

  const text = String(req.body?.text || '').trim().slice(0, 2000);
  if (!text) return fail(res, 400, 'Message cannot be empty.');

  const message = {
    id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    from: 'student',
    text,
    at: new Date().toISOString()
  };

  const messages = [...(conversation.messages || []), message];
  db.update('messages', conversation.id, { messages, unread: false });

  ok(res, { message });
};

/* ---------------------------------------------------------- planner */

exports.plannerGet = (req, res) => {
  const planner = db.read('study-planner', { tasks: [], sessions: [], goals: [] });
  ok(res, { planner });
};

exports.plannerTaskCreate = (req, res) => {
  const { title, courseId, priority, dueDate } = req.body || {};
  if (!title || !title.trim()) return fail(res, 400, 'Task title is required.');

  const planner = db.read('study-planner', { tasks: [], sessions: [], goals: [] });
  const task = {
    id: `tsk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    studentId: req.user.id,
    title: title.trim().slice(0, 140),
    courseId: courseId || null,
    priority: ['low', 'medium', 'high'].includes(priority) ? priority : 'medium',
    dueDate: dueDate || null,
    done: false
  };

  planner.tasks = [...(planner.tasks || []), task];
  db.write('study-planner', planner);
  ok(res, { task });
};

exports.plannerTaskUpdate = (req, res) => {
  const planner = db.read('study-planner', { tasks: [], sessions: [], goals: [] });
  const index = (planner.tasks || []).findIndex((t) => t.id === req.params.id);

  if (index === -1) return fail(res, 404, 'Task not found.');
  const task = planner.tasks[index];
  if (task.studentId && task.studentId !== req.user.id) return fail(res, 403, 'Not your task.');

  const { title, done, priority, dueDate, courseId } = req.body || {};
  if (typeof title === 'string' && title.trim()) task.title = title.trim().slice(0, 140);
  if (typeof done === 'boolean') task.done = done;
  if (['low', 'medium', 'high'].includes(priority)) task.priority = priority;
  if (dueDate !== undefined) task.dueDate = dueDate;
  if (courseId !== undefined) task.courseId = courseId;

  planner.tasks[index] = task;
  db.write('study-planner', planner);
  ok(res, { task });
};

exports.plannerTaskDelete = (req, res) => {
  const planner = db.read('study-planner', { tasks: [], sessions: [], goals: [] });
  const index = (planner.tasks || []).findIndex((t) => t.id === req.params.id);

  if (index === -1) return fail(res, 404, 'Task not found.');
  const task = planner.tasks[index];
  if (task.studentId && task.studentId !== req.user.id) return fail(res, 403, 'Not your task.');

  planner.tasks.splice(index, 1);
  db.write('study-planner', planner);
  ok(res);
};

/* ---------------------------------------------------------- complaints */

exports.complaintsList = (req, res) => {
  const complaints = db.filter('complaints', (c) => c.studentId === req.user.id);
  ok(res, { complaints });
};

exports.complaintCreate = (req, res) => {
  const { category, title, description, attachments } = req.body || {};

  if (!title || !title.trim()) return fail(res, 400, 'Title is required.');
  if (!description || description.trim().length < 10) return fail(res, 400, 'Description must be at least 10 characters.');

  const complaint = db.insert('complaints', {
    studentId: req.user.id,
    category: category || 'General',
    title: title.trim().slice(0, 140),
    description: description.trim().slice(0, 4000),
    status: 'submitted',
    attachments: Array.isArray(attachments) ? attachments.slice(0, 5) : []
  });

  ok(res, { complaint });
};

exports.complaintUpdate = (req, res) => {
  const complaint = db.find('complaints', (c) => c.id === req.params.id);
  if (!complaint) return fail(res, 404, 'Complaint not found.');
  if (complaint.studentId !== req.user.id) return fail(res, 403, 'Not your complaint.');
  if (complaint.status !== 'draft') return fail(res, 403, 'Submitted complaints can no longer be edited.');

  const { title, description, category } = req.body || {};
  const patch = {};
  if (title) patch.title = title.trim().slice(0, 140);
  if (description) patch.description = description.trim().slice(0, 4000);
  if (category) patch.category = category;

  ok(res, { complaint: db.update('complaints', complaint.id, patch) });
};

/* ---------------------------------------------------------- bookmarks */

exports.scholarshipToggleSave = (req, res) => {
  const scholarship = db.find('scholarships', (s) => s.id === req.params.id);
  if (!scholarship) return fail(res, 404, 'Scholarship not found.');

  const saved = [...req.user.savedScholarships];
  const index = saved.indexOf(scholarship.id);
  if (index === -1) saved.push(scholarship.id); else saved.splice(index, 1);

  db.update('students', req.user.id, { savedScholarships: saved });
  ok(res, { saved: index === -1 });
};

exports.materialToggleBookmark = (req, res) => {
  const material = db.find('materials', (m) => m.id === req.params.id);
  if (!material) return fail(res, 404, 'Material not found.');

  const bookmarked = [...req.user.bookmarkedMaterials];
  const index = bookmarked.indexOf(material.id);
  if (index === -1) bookmarked.push(material.id); else bookmarked.splice(index, 1);

  db.update('students', req.user.id, { bookmarkedMaterials: bookmarked });
  ok(res, { bookmarked: index === -1 });
};

exports.recordingToggleBookmark = (req, res) => {
  const recording = db.find('recordings', (r) => r.id === req.params.id);
  if (!recording) return fail(res, 404, 'Recording not found.');

  const bookmarked = [...req.user.bookmarkedRecordings];
  const index = bookmarked.indexOf(recording.id);
  if (index === -1) bookmarked.push(recording.id); else bookmarked.splice(index, 1);

  db.update('students', req.user.id, { bookmarkedRecordings: bookmarked });
  ok(res, { bookmarked: index === -1 });
};

/* ---------------------------------------------------------- recording upload */

exports.recordingUpload = async (req, res) => {
  const meetingId = req.query.meetingId;
  const title = (req.query.title || 'Class Recording').slice(0, 140);
  const duration = req.query.duration || '';

  if (!meetingId) return fail(res, 400, 'meetingId is required.');

  const meeting = db.find('meetings', (m) => m.id === meetingId);
  if (!meeting) return fail(res, 404, 'Meeting not found.');
  if (!req.user.enrolledCourses.includes(meeting.courseId)) return fail(res, 403, 'Not enrolled in this course.');

  try {
    const raw = await readRawBody(req, config.maxRawUploadBytes);
    if (!raw.length) return fail(res, 400, 'Empty recording payload.');

    const filename = `rec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.webm`;
    const dir = path.join(config.uploadsDir, 'recordings');
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, filename);
    fs.writeFileSync(filePath, raw);

    const recording = db.insert('recordings', {
      meetingId,
      courseId: meeting.courseId,
      teacherId: meeting.teacherId,
      title,
      date: new Date().toISOString(),
      duration,
      url: `/public/uploads/recordings/${filename}`,
      uploadedBy: req.user.id,
      available: true,
      sizeBytes: raw.length
    });

    ok(res, { recording });
  } catch (err) {
    fail(res, err.statusCode || 500, err.message || 'Upload failed.');
  }
};