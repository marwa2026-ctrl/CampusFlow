'use strict';
const db = require('../utils/db');
const { renderPage } = require('../utils/render');
const config = require('../config');

/* ---------------------------------------------------------- helpers */

function courseMap() {
  const map = {};
  db.all('courses').forEach((c) => { map[c.id] = c; });
  return map;
}

function teacherMap() {
  const map = {};
  db.all('teachers').forEach((t) => { map[t.id] = t; });
  return map;
}

function enrich(rows, maps) {
  return rows.map((r) => ({
    ...r,
    course: r.courseId ? maps.courses[r.courseId] || null : null,
    teacher: r.teacherId ? maps.teachers[r.teacherId] || null : null
  }));
}

function timeToMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function attendanceStats(student) {
  const records = db.filter('attendance', (a) => a.studentId === student.id);
  const total = records.length;
  const present = records.filter((r) => r.status === 'present').length;
  const late = records.filter((r) => r.status === 'late').length;
  const absent = records.filter((r) => r.status === 'absent').length;
  const percentage = total ? Math.round(((present + late * 0.5) / total) * 100) : 0;

  const perCourse = {};
  records.forEach((r) => {
    if (!perCourse[r.courseId]) perCourse[r.courseId] = { present: 0, late: 0, absent: 0, total: 0 };
    perCourse[r.courseId][r.status] += 1;
    perCourse[r.courseId].total += 1;
  });

  Object.keys(perCourse).forEach((cid) => {
    const c = perCourse[cid];
    c.percentage = Math.round(((c.present + c.late * 0.5) / c.total) * 100);
  });

  return { total, present, late, absent, percentage, perCourse };
}

function gpaStats(student) {
  const grades = db.filter('grades', (g) => g.studentId === student.id);
  if (!grades.length) return { current: 0, history: [] };
  const totalCredits = grades.reduce((sum, g) => {
    const course = db.find('courses', (c) => c.id === g.courseId);
    return sum + (course ? course.credits : 3);
  }, 0);
  const weighted = grades.reduce((sum, g) => {
    const course = db.find('courses', (c) => c.id === g.courseId);
    return sum + g.gpa * (course ? course.credits : 3);
  }, 0);
  return { current: totalCredits ? Number((weighted / totalCredits).toFixed(2)) : 0, history: grades };
}

function nextClass(student) {
  const timetable = db.filter('timetable', (t) => t.type === 'official' && t.courseId);
  const now = new Date();
  const dayIndex = now.getDay(); // 0 = Sunday
  const minutes = now.getHours() * 60 + now.getMinutes();

  const candidates = [];

  timetable.forEach((entry) => {
    const startMin = timeToMinutes(entry.start);

    // today
    if (entry.day === dayIndex && startMin > minutes) {
      const d = new Date(now);
      d.setHours(Math.floor(startMin / 60), startMin % 60, 0, 0);
      candidates.push({ entry, startsAt: d });
    }

    // next 7 days
    for (let offset = 1; offset <= 7; offset++) {
      const d = new Date(now);
      d.setDate(d.getDate() + offset);
      if (d.getDay() !== entry.day) continue;
      d.setHours(Math.floor(startMin / 60), startMin % 60, 0, 0);
      candidates.push({ entry, startsAt: d });
      break;
    }
  });

  candidates.sort((a, b) => a.startsAt - b.startsAt);
  if (!candidates.length) return null;

  const next = candidates[0];
  const maps = { courses: courseMap(), teachers: teacherMap() };

  return {
    ...next.entry,
    course: maps.courses[next.entry.courseId] || null,
    teacher: maps.teachers[next.entry.teacherId] || null,
    startsAt: next.startsAt.toISOString()
  };
}

/* ---------------------------------------------------------- pages */

exports.dashboard = async (req, res) => {
  const student = req.user;
  const maps = { courses: courseMap(), teachers: teacherMap() };

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const motivations = [
    'Small consistent steps build strong semesters.',
    'One focused hour is worth three distracted ones.',
    'Progress over perfection — keep going.',
    'Your future self is watching. Make them proud.'
  ];

  const attendance = attendanceStats(student);
  const gpa = gpaStats(student);

  const assignments = enrich(
    db.filter('assignments', (a) => student.enrolledCourses.includes(a.courseId)),
    maps
  ).map((a) => {
    const submission = db.find('submissions', (s) => s.assignmentId === a.id && s.studentId === student.id);
    return {
      ...a,
      submission: submission || null,
      status: submission ? submission.status : 'not-started',
      overdue: !submission && new Date(a.dueDate) < now
    };
  }).sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));

  const exams = enrich(db.all('exams'), maps)
    .filter((e) => student.enrolledCourses.includes(e.courseId) && new Date(e.date) >= now)
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  const timetable = enrich(
    db.filter('timetable', (t) => t.type === 'official'),
    maps
  );

  const notifications = db.filter('notifications', (n) => n.studentId === student.id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 5);

  const todayLabel = now.toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  });

  await renderPage(req, res, 'dashboard', {
    title: 'Dashboard',
    breadcrumb: 'Overview',
    css: ['dashboard.css'],
    scripts: ['dashboard.js'],
    greeting,
    todayLabel,
    motivation: motivations[now.getDate() % motivations.length],
    nextClass: nextClass(student),
    stats: {
      gpa: gpa.current,
      attendance: attendance.percentage,
      completedCourses: db.filter('grades', (g) => g.studentId === student.id).length,
      progress: Math.round(
        student.enrolledCourses.reduce((sum, id) => {
          const c = db.find('courses', (x) => x.id === id);
          return sum + (c ? c.progress : 0);
        }, 0) / Math.max(student.enrolledCourses.length, 1)
      )
    },
    assignments: assignments.slice(0, 5),
    exams: exams.slice(0, 3),
    timetable,
    notifications,
    courses: maps.courses
  });
};

exports.liveClasses = async (req, res) => {
  const maps = { courses: courseMap(), teachers: teacherMap() };
  const meetings = enrich(db.all('meetings'), maps);

  const now = Date.now();
  const live = meetings.filter((m) => m.status === 'live');
  const upcoming = meetings
    .filter((m) => m.status === 'upcoming')
    .sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
  const past = meetings
    .filter((m) => m.status === 'past')
    .sort((a, b) => new Date(b.startAt) - new Date(a.startAt));

  await renderPage(req, res, 'live-classes', {
    title: 'Live Classes',
    breadcrumb: 'Virtual Classroom',
    css: ['live-classes.css'],
    scripts: ['dashboard.js'],
    live,
    upcoming,
    past,
    courses: maps.courses,
    recordings: db.all('recordings')
  });
};

exports.meetingRoom = async (req, res) => {
  const maps = { courses: courseMap(), teachers: teacherMap() };
  const meeting = db.find('meetings', (m) => m.id === req.params.meetingId);

  if (!meeting) {
    return renderPage(req, res, 'live-classes', {
      title: 'Live Classes',
      breadcrumb: 'Virtual Classroom',
      css: ['live-classes.css'],
      scripts: ['dashboard.js'],
      live: [], upcoming: [], past: [], courses: maps.courses, recordings: [], missing: true
    });
  }

  const enriched = {
    ...meeting,
    course: maps.courses[meeting.courseId] || null,
    teacher: maps.teachers[meeting.teacherId] || null
  };

  // Meeting room renders without the standard app chrome for immersion
  const path = require('path');
  const ejs = require('ejs');
  const { publicStudent } = require('../utils/render');

  const html = await ejs.renderFile(
    path.join(config.viewsDir, 'pages', 'meeting.ejs'),
    {
      meeting: enriched,
      student: publicStudent(req.user),
      iceServers: config.webrtc.iceServers,
      turnConfigured: config.webrtc.turnConfigured,
      maxPeers: config.signaling.maxPeersPerRoom
    },
    { async: true }
  );

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
};

exports.classes = async (req, res) => {
  const maps = { courses: courseMap(), teachers: teacherMap() };
  const student = req.user;

  const courses = maps.courses ? Object.values(maps.courses).map((c) => ({
    ...c,
    teacher: maps.teachers[c.teacherId] || null,
    enrolled: student.enrolledCourses.includes(c.id),
    bookmarked: student.bookmarkedCourses.includes(c.id),
    assignmentCount: db.filter('assignments', (a) => a.courseId === c.id).length,
    materialCount: db.filter('materials', (m) => m.courseId === c.id).length,
    attendance: attendanceStats(student).perCourse[c.id]?.percentage ?? null
  })) : [];

  await renderPage(req, res, 'classes', {
    title: 'My Classes',
    breadcrumb: 'Enrolled Courses',
    css: ['my-classes.css'],
    courses,
    enrolled: courses.filter((c) => c.enrolled),
    available: courses.filter((c) => !c.enrolled)
  });
};

exports.classDetail = async (req, res) => {
  const maps = { courses: courseMap(), teachers: teacherMap() };
  const student = req.user;
  const course = maps.courses[req.params.id];

  if (!course) return res.writeHead(302, { Location: '/classes' }).end();

  const teacher = maps.teachers[course.teacherId] || null;
  const assignments = enrich(db.filter('assignments', (a) => a.courseId === course.id), maps);
  const materials = db.filter('materials', (m) => m.courseId === course.id);
  const timetable = db.filter('timetable', (t) => t.courseId === course.id);
  const grades = db.filter('grades', (g) => g.courseId === course.id && g.studentId === student.id);
  const attendance = attendanceStats(student).perCourse[course.id] || null;

  await renderPage(req, res, 'class-detail', {
    title: course.title,
    breadcrumb: `My Classes / ${course.title}`,
    css: ['my-classes.css'],
    course,
    teacher,
    assignments,
    materials,
    timetable,
    grades,
    attendance,
    enrolled: student.enrolledCourses.includes(course.id)
  });
};

exports.timetable = async (req, res) => {
  const maps = { courses: courseMap(), teachers: teacherMap() };
  const entries = enrich(db.all('timetable'), maps);
  const student = req.user;

  await renderPage(req, res, 'timetable', {
    title: 'Time Table',
    breadcrumb: 'Weekly Schedule',
    css: ['timetable.css'],
    scripts: ['timetable.js'],
    entries,
    courses: maps.courses,
    teachers: maps.teachers,
    personalEvents: db.filter('timetable', (t) => t.type === 'personal' && t.studentId === student.id)
  });
};

exports.attendance = async (req, res) => {
  const maps = { courses: courseMap() };
  const student = req.user;
  const stats = attendanceStats(student);
  const records = db.filter('attendance', (a) => a.studentId === student.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  const monthly = {};
  records.forEach((r) => {
    const month = r.date.slice(0, 7);
    if (!monthly[month]) monthly[month] = { present: 0, late: 0, absent: 0, total: 0 };
    monthly[month][r.status] += 1;
    monthly[month].total += 1;
  });

  await renderPage(req, res, 'attendance', {
    title: 'Attendance',
    breadcrumb: 'Tracking & Records',
    css: ['attendance.css'],
    stats,
    records: records.slice(0, 60),
    monthly,
    courses: maps.courses,
    courseList: Object.values(maps.courses)
  });
};

exports.materials = async (req, res) => {
  const maps = { courses: courseMap() };
  const student = req.user;
  const materials = db.all('materials').map((m) => ({
    ...m,
    course: maps.courses[m.courseId] || null,
    bookmarked: student.bookmarkedMaterials.includes(m.id)
  }));

  await renderPage(req, res, 'materials', {
    title: 'Materials',
    breadcrumb: 'Learning Resources',
    css: ['materials.css'],
    materials,
    courses: Object.values(maps.courses)
  });
};

exports.assignments = async (req, res) => {
  const maps = { courses: courseMap(), teachers: teacherMap() };
  const student = req.user;
  const now = new Date();

  const assignments = enrich(
    db.filter('assignments', (a) => student.enrolledCourses.includes(a.courseId)),
    maps
  ).map((a) => {
    const submission = db.find('submissions', (s) => s.assignmentId === a.id && s.studentId === student.id);
    return {
      ...a,
      submission: submission || null,
      status: submission ? submission.status : 'not-started',
      overdue: !submission && new Date(a.dueDate) < now
    };
  }).sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));

  await renderPage(req, res, 'assignments', {
    title: 'Assignments',
    breadcrumb: 'Work Management',
    css: ['assignments.css'],
    scripts: ['assignments.js'],
    assignments,
    courses: maps.courses
  });
};

exports.assignmentDetail = async (req, res) => {
  const maps = { courses: courseMap(), teachers: teacherMap() };
  const student = req.user;
  const assignment = db.find('assignments', (a) => a.id === req.params.id);

  if (!assignment) return res.writeHead(302, { Location: '/assignments' }).end();

  const submission = db.find('submissions', (s) => s.assignmentId === assignment.id && s.studentId === student.id);

  await renderPage(req, res, 'assignment-detail', {
    title: assignment.title,
    breadcrumb: `Assignments / ${assignment.title}`,
    css: ['assignments.css'],
    scripts: ['assignments.js'],
    assignment: {
      ...assignment,
      course: maps.courses[assignment.courseId] || null,
      teacher: maps.teachers[assignment.teacherId] || null
    },
    submission: submission || null,
    overdue: !submission && new Date(assignment.dueDate) < new Date()
  });
};

exports.exams = async (req, res) => {
  const maps = { courses: courseMap(), teachers: teacherMap() };
  const student = req.user;
  const now = new Date();

  const exams = enrich(db.all('exams'), maps)
    .filter((e) => student.enrolledCourses.includes(e.courseId))
    .map((e) => ({ ...e, upcoming: new Date(e.date) >= now }))
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  await renderPage(req, res, 'exams', {
    title: 'Exams',
    breadcrumb: 'Examination Schedule',
    css: ['exams.css'],
    upcoming: exams.filter((e) => e.upcoming),
    past: exams.filter((e) => !e.upcoming),
    courses: maps.courses
  });
};

exports.recordings = async (req, res) => {
  const maps = { courses: courseMap(), teachers: teacherMap() };
  const student = req.user;

  const recordings = enrich(db.all('recordings'), maps).map((r) => ({
    ...r,
    bookmarked: student.bookmarkedRecordings.includes(r.id)
  }));

  await renderPage(req, res, 'recordings', {
    title: 'Recordings',
    breadcrumb: 'Class Library',
    css: ['recordings.css'],
    recordings,
    courses: Object.values(maps.courses)
  });
};

exports.grades = async (req, res) => {
  const maps = { courses: courseMap() };
  const student = req.user;

  const grades = db.filter('grades', (g) => g.studentId === student.id).map((g) => ({
    ...g,
    course: maps.courses[g.courseId] || null
  }));

  const gpa = gpaStats(student);

  await renderPage(req, res, 'grades', {
    title: 'Grades',
    breadcrumb: 'Academic Results',
    css: ['grades.css'],
    grades,
    gpa: gpa.current,
    semester: student.semester
  });
};

exports.complaints = async (req, res) => {
  const student = req.user;
  const complaints = db.filter('complaints', (c) => c.studentId === student.id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  await renderPage(req, res, 'complaints', {
    title: 'Complaints',
    breadcrumb: 'Student Services',
    css: ['complaints.css'],
    scripts: ['complaints.js'],
    complaints
  });
};

exports.scholarships = async (req, res) => {
  const student = req.user;
  const scholarships = db.all('scholarships').map((s) => ({
    ...s,
    saved: student.savedScholarships.includes(s.id)
  }));

  await renderPage(req, res, 'scholarships', {
    title: 'Scholarships',
    breadcrumb: 'Student Services',
    css: ['scholarships.css'],
    scripts: ['scholarships.js'],
    scholarships
  });
};

exports.planner = async (req, res) => {
  const student = req.user;
  const planner = db.read('study-planner', { tasks: [], sessions: [], goals: [] });
  const maps = { courses: courseMap() };

  const tasks = (planner.tasks || [])
    .filter((t) => !t.studentId || t.studentId === student.id)
    .map((t) => ({ ...t, course: t.courseId ? maps.courses[t.courseId] : null }));

  await renderPage(req, res, 'planner', {
    title: 'Study Planner',
    breadcrumb: 'Productivity Workspace',
    css: ['study-planner.css'],
    scripts: ['planner.js'],
    tasks,
    sessions: planner.sessions || [],
    goals: planner.goals || [],
    courses: Object.values(maps.courses)
  });
};

exports.notifications = async (req, res) => {
  const student = req.user;
  const notifications = db.filter('notifications', (n) => n.studentId === student.id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  await renderPage(req, res, 'notifications', {
    title: 'Notifications',
    breadcrumb: 'Notification Center',
    css: ['notifications.css'],
    scripts: ['notifications.js'],
    notifications
  });
};

exports.messages = async (req, res) => {
  const student = req.user;
  const maps = { teachers: teacherMap() };
  const conversations = db.filter('messages', (c) => c.studentId === student.id).map((c) => ({
    ...c,
    teacher: maps.teachers[c.teacherId] || null
  }));

  await renderPage(req, res, 'messages', {
    title: 'Messages',
    breadcrumb: 'Communication',
    css: ['messages.css'],
    scripts: ['messages.js'],
    conversations
  });
};

exports.profile = async (req, res) => {
  const maps = { courses: courseMap() };
  const student = req.user;

  await renderPage(req, res, 'profile', {
    title: 'Profile',
    breadcrumb: 'Personal Information',
    css: ['profile.css'],
    scripts: ['profile.js'],
    enrolledCourses: student.enrolledCourses.map((id) => maps.courses[id]).filter(Boolean)
  });
};

exports.certificates = async (req, res) => {
  const student = req.user;
  const certificates = db.filter('certificates', (c) => c.studentId === student.id);

  await renderPage(req, res, 'certificates', {
    title: 'Certificates',
    breadcrumb: 'Achievements',
    css: ['certificates.css'],
    certificates
  });
};

exports.certificatePrint = async (req, res) => {
  const student = req.user;

  const certificate = db.find(
    'certificates',
    (c) => c.id === req.params.id && c.studentId === student.id
  );

  if (!certificate) {
    return res.writeHead(302, { Location: '/certificates' }).end();
  }

  const path = require('path');
  const ejs = require('ejs');
  const { publicStudent } = require('../utils/render');

  const html = await ejs.renderFile(
    path.join(config.viewsDir, 'pages', 'certificate-print.ejs'),
    {
      certificate,
      student: publicStudent(student)
    }
  );

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
};

exports.instructions = async (req, res) => {
  await renderPage(req, res, 'instructions', {
    title: 'Instructions',
    breadcrumb: 'Guidelines & Policies',
    css: ['instructions.css']
  });
};

exports.settings = async (req, res) => {
  await renderPage(req, res, 'settings', {
    title: 'Settings',
    breadcrumb: 'Preferences',
    css: ['settings.css']
  });
};

exports.certificatePrint = async (req, res) => {
  const student = req.user;

  const certificate = db.find(
    'certificates',
    (c) => c.id === req.params.id && c.studentId === student.id
  );

  if (!certificate) {
    return res.writeHead(302, { Location: '/certificates' }).end();
  }

  const path = require('path');
  const ejs = require('ejs');
  const { publicStudent } = require('../utils/render');

  const html = await ejs.renderFile(
    path.join(config.viewsDir, 'pages', 'certificate-print.ejs'),
    {
      certificate,
      student: publicStudent(student)
    }
  );

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
};

exports.certificatePrint = async (req, res) => {
  const student = req.user;

  const certificate = db.find(
    'certificates',
    (c) => c.id === req.params.id && c.studentId === student.id
  );

  if (!certificate) {
    return res.writeHead(302, { Location: '/certificates' }).end();
  }

  const path = require('path');
  const ejs = require('ejs');
  const { publicStudent } = require('../utils/render');

  const html = await ejs.renderFile(
    path.join(config.viewsDir, 'pages', 'certificate-print.ejs'),
    {
      certificate,
      student: publicStudent(student)
    }
  );

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
};

exports.meetingRoom = async (req, res) => {
  const maps = { courses: courseMap(), teachers: teacherMap() };
  const meeting = db.find('meetings', (m) => m.id === req.params.meetingId);

  if (!meeting) {
    return renderPage(req, res, 'live-classes', {
      title: 'Live Classes',
      breadcrumb: 'Virtual Classroom',
      css: ['live-classes.css'],
      scripts: ['dashboard.js'],
      live: [], upcoming: [], past: [],
      courses: maps.courses, recordings: [], missing: true
    });
  }

  const enriched = {
    ...meeting,
    course: maps.courses[meeting.courseId] || null,
    teacher: maps.teachers[meeting.teacherId] || null
  };

  const path = require('path');
  const ejs = require('ejs');
  const { publicStudent } = require('../utils/render');

  const html = await ejs.renderFile(
    path.join(config.viewsDir, 'pages', 'meeting.ejs'),
    {
      meeting: enriched,
      student: publicStudent(req.user),
      iceServers: config.webrtc.iceServers,
      turnConfigured: config.webrtc.turnConfigured,
      maxPeers: config.signaling.maxPeersPerRoom
    },
    { async: true }
  );

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
};