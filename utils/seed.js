'use strict';

const fs = require('fs');
const path = require('path');

const config = require('../config');
const db = require('./db');
const { hashPassword } = require('./auth');

/* ---------------------------------------------------------------- PRNG */

function mulberry32(seed) {
  let a = seed;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const daysFromNow = (d, h = 0) => iso(now + d * DAY + h * 3600 * 1000);

/* ---------------------------------------------------------------- teachers */

const teachers = [
  { id: 'tch-1', name: 'Dr. Elena Vasquez', title: 'Professor of Mathematics', email: 'e.vasquez@campusflow.edu', office: 'B-204', avatar: null },
  { id: 'tch-2', name: 'Prof. Daniel Okafor', title: 'Senior Lecturer, Computer Science', email: 'd.okafor@campusflow.edu', office: 'C-118', avatar: null },
  { id: 'tch-3', name: 'Dr. Priya Raman', title: 'Associate Professor, English', email: 'p.raman@campusflow.edu', office: 'A-052', avatar: null },
  { id: 'tch-4', name: 'Mr. Lucas Bergström', title: 'Lecturer, Database Systems', email: 'l.bergstrom@campusflow.edu', office: 'C-231', avatar: null },
  { id: 'tch-5', name: 'Ms. Amara Diallo', title: 'Lecturer, Web Development', email: 'a.diallo@campusflow.edu', office: 'C-207', avatar: null },
  { id: 'tch-6', name: 'Dr. Hiroshi Tanaka', title: 'Professor, Communication Studies', email: 'h.tanaka@campusflow.edu', office: 'A-014', avatar: null }
];

/* ---------------------------------------------------------------- courses */

const courses = [
  { id: 'crs-math', code: 'MATH101', title: 'Mathematics', teacherId: 'tch-1', credits: 4, room: 'B-204', progress: 62,
    description: 'Calculus, linear algebra and discrete mathematics foundations for computing students.',
    objectives: ['Apply differential calculus to optimisation problems', 'Solve systems of linear equations', 'Reason formally about discrete structures'] },
  { id: 'crs-eng', code: 'ENG101', title: 'English', teacherId: 'tch-3', credits: 2, room: 'A-052', progress: 55,
    description: 'Academic writing, comprehension and technical communication for undergraduate study.',
    objectives: ['Write clear academic prose', 'Structure arguments', 'Present technical material'] },
  { id: 'crs-prog', code: 'CS101', title: 'Programming', teacherId: 'tch-2', credits: 4, room: 'C-118', progress: 71,
    description: 'Fundamentals of programming: control flow, data structures, functions and testing.',
    objectives: ['Write clean, tested code', 'Choose appropriate data structures', 'Debug systematically'] },
  { id: 'crs-db', code: 'CS102', title: 'Database', teacherId: 'tch-4', credits: 3, room: 'C-231', progress: 48,
    description: 'Relational modelling, SQL, normalisation, transactions and indexing.',
    objectives: ['Design normalised schemas', 'Write complex SQL', 'Reason about transactions and indexes'] },
  { id: 'crs-web', code: 'CS103', title: 'Web Development', teacherId: 'tch-5', credits: 4, room: 'C-207', progress: 58,
    description: 'Modern HTML, CSS and JavaScript, plus the HTTP request/response model.',
    objectives: ['Build accessible responsive pages', 'Implement client-side interactivity', 'Consume and serve REST APIs'] },
  { id: 'crs-comm', code: 'GEN101', title: 'Communication', teacherId: 'tch-6', credits: 2, room: 'A-014', progress: 40,
    description: 'Interpersonal, group and professional communication skills for the workplace.',
    objectives: ['Deliver structured presentations', 'Give and receive constructive feedback', 'Collaborate in teams'] }
];

/* ---------------------------------------------------------------- students */

const students = [
  {
    id: 'stu-001',
    name: 'Aarav Mehta',
    studentId: 'CF-2024-0417',
    email: 'aarav.mehta@campusflow.edu',
    password: 'campusflow',
    phone: '+1 555 0142',
    department: 'Computer Science',
    semester: 'Semester 5',
    academicYear: '2024 / 2025',
    bio: 'Computer science student focused on web platforms, databases and applied mathematics. Building things that make studying easier.',
    address: '17 Willow Court, Northbridge',
    avatar: null,
    enrolledCourses: ['crs-math', 'crs-eng', 'crs-prog', 'crs-db', 'crs-web', 'crs-comm'],
    bookmarkedCourses: ['crs-web'],
    bookmarkedMaterials: [],
    bookmarkedRecordings: [],
    savedScholarships: [],
    preferences: {
      theme: 'dark',
      notifications: { assignments: true, exams: true, messages: true, meetings: true, announcements: true },
      weekStartsOn: 1,
      compactTimetable: false
    },
    createdAt: iso(now - 400 * DAY)
  }
];

/* ---------------------------------------------------------------- timetable */

const PERIODS = [
  { start: '08:00', end: '09:00' },
  { start: '09:00', end: '10:00' },
  { start: '10:00', end: '10:30', break: true },
  { start: '10:30', end: '11:30' },
  { start: '11:30', end: '12:30' },
  { start: '12:30', end: '13:30', break: true },
  { start: '13:30', end: '14:30' },
  { start: '14:30', end: '15:30' }
];

const GRID = [
  ['crs-math', 'crs-eng', 'crs-math', 'crs-eng', 'crs-math', 'crs-prog'],
  ['crs-prog', 'crs-db', 'crs-prog', 'crs-db', 'crs-prog', 'crs-db'],
  ['BREAK', 'BREAK', 'BREAK', 'BREAK', 'BREAK', 'BREAK'],
  ['crs-db', 'crs-math', 'crs-eng', 'crs-math', 'crs-eng', 'crs-math'],
  ['crs-web', 'crs-prog', 'crs-web', 'crs-prog', 'crs-web', 'crs-db'],
  ['LUNCH', 'LUNCH', 'LUNCH', 'LUNCH', 'LUNCH', 'LUNCH'],
  ['crs-comm', 'crs-web', 'crs-comm', 'crs-web', 'crs-comm', 'crs-web'],
  ['self', 'self', 'lab', 'self', 'review', 'self']
];

function buildTimetable() {
  const rows = [];
  GRID.forEach((row, periodIndex) => {
    const period = PERIODS[periodIndex];
    row.forEach((cell, dayIndex) => {
      if (cell === 'BREAK' || cell === 'LUNCH') return;

      const base = {
        day: dayIndex + 1,
        start: period.start,
        end: period.end,
        type: 'official'
      };

      if (cell === 'self') {
        rows.push({
          ...base,
          id: `tt-${periodIndex}-${dayIndex}`,
          courseId: null,
          title: 'Self Study',
          room: 'Library · Study Pod 4',
          teacherId: null,
          kind: 'study'
        });
        return;
      }
      if (cell === 'lab') {
        rows.push({
          ...base,
          id: `tt-${periodIndex}-${dayIndex}`,
          courseId: 'crs-web',
          title: 'Assignment Lab',
          room: 'C-207',
          teacherId: 'tch-5',
          kind: 'lab'
        });
        return;
      }
      if (cell === 'review') {
        rows.push({
          ...base,
          id: `tt-${periodIndex}-${dayIndex}`,
          courseId: 'crs-prog',
          title: 'Review Session',
          room: 'C-118',
          teacherId: 'tch-2',
          kind: 'review'
        });
        return;
      }

      const course = courses.find((c) => c.id === cell);
      const isLab = course.id === 'crs-prog' && periodIndex === 4;

      rows.push({
        ...base,
        id: `tt-${periodIndex}-${dayIndex}`,
        courseId: course.id,
        title: isLab ? `${course.title} Lab` : course.title,
        room: course.room,
        teacherId: course.teacherId,
        kind: isLab ? 'lab' : 'lecture'
      });
    });
  });
  return rows;
}

/* ---------------------------------------------------------------- attendance */

function buildAttendance() {
  const rand = mulberry32(20240517);
  const records = [];
  const dayEntries = buildTimetable().filter((t) => t.courseId);

  for (let week = 9; week >= 1; week--) {
    for (let day = 1; day <= 5; day++) {
      const date = new Date(now - week * 7 * DAY);
      const currentDow = date.getDay();
      date.setDate(date.getDate() + (day - currentDow));
      if (date.getTime() > now) continue;

      const entries = dayEntries.filter((t) => t.day === day);
      entries.forEach((entry) => {
        const roll = rand();
        const status = roll < 0.78 ? 'present' : roll < 0.9 ? 'late' : 'absent';
        records.push({
          id: `att-${entry.id}-${week}`,
          studentId: 'stu-001',
          courseId: entry.courseId,
          date: date.toISOString().slice(0, 10),
          time: entry.start,
          status
        });
      });
    }
  }
  return records;
}

/* ---------------------------------------------------------------- assignments */

const assignments = [
  { id: 'asg-001', courseId: 'crs-math', title: 'Limits and Continuity Problem Set', maxMarks: 50, dueIn: 2, priority: 'high',
    description: 'Solve the twelve problems covering limits, one-sided limits and continuity of piecewise functions.',
    instructions: ['Show all working clearly', 'Submit as a single PDF', 'Cite any theorems you use', 'Late submissions lose 10% per day'] },
  { id: 'asg-002', courseId: 'crs-prog', title: 'Recursive Data Structures', maxMarks: 100, dueIn: 4, priority: 'high',
    description: 'Implement a binary search tree with insertion, deletion, traversal and balancing checks.',
    instructions: ['Write tests for every public method', 'No external libraries', 'Include a short design note', 'Push source and tests'] },
  { id: 'asg-003', courseId: 'crs-db', title: 'Normalisation Case Study', maxMarks: 60, dueIn: 6, priority: 'medium',
    description: 'Take the provided unnormalised order table and normalise it to 3NF, documenting each step.',
    instructions: ['Show the schema at each normal form', 'Explain every dependency', 'Include example INSERT statements'] },
  { id: 'asg-004', courseId: 'crs-web', title: 'Responsive Portfolio Page', maxMarks: 80, dueIn: 8, priority: 'medium',
    description: 'Build an accessible, responsive personal portfolio using semantic HTML and modern CSS.',
    instructions: ['No CSS frameworks', 'Must pass basic accessibility checks', 'Include a breakpoint at 768px', 'Deploy or attach a zip'] },
  { id: 'asg-005', courseId: 'crs-eng', title: 'Technical Explanation Essay', maxMarks: 40, dueIn: 10, priority: 'low',
    description: 'Write a 900-word essay explaining a technical concept to a non-specialist audience.',
    instructions: ['Include a clear thesis statement', 'Use at least two sources', 'Follow the department citation style'] },
  { id: 'asg-006', courseId: 'crs-comm', title: 'Group Presentation Outline', maxMarks: 30, dueIn: 12, priority: 'low',
    description: 'Submit the outline and speaker allocation for your group presentation.',
    instructions: ['List all members and their roles', 'Include slide-by-slide outline', 'Maximum 12 slides'] },
  { id: 'asg-007', courseId: 'crs-math', title: 'Linear Algebra Quiz Preparation', maxMarks: 20, dueIn: -3, priority: 'medium',
    description: 'Short preparation worksheet covering matrix operations and determinants.',
    instructions: ['Answer all questions', 'Show intermediate steps'] },
  { id: 'asg-008', courseId: 'crs-web', title: 'JavaScript Fundamentals Lab', maxMarks: 70, dueIn: -7, priority: 'medium',
    description: 'Build a small to-do application using vanilla JavaScript and localStorage.',
    instructions: ['No frameworks', 'Persist state locally', 'Handle empty states gracefully'] }
];

function buildAssignments() {
  return assignments.map((a) => {
    const course = courses.find((c) => c.id === a.courseId);
    return {
      id: a.id,
      courseId: a.courseId,
      teacherId: course.teacherId,
      title: a.title,
      description: a.description,
      instructions: a.instructions,
      maxMarks: a.maxMarks,
      dueDate: daysFromNow(a.dueIn),
      priority: a.priority,
      attachments: [],
      allowLate: a.dueIn >= 0,
      createdAt: daysFromNow(-14)
    };
  });
}

/* ---------------------------------------------------------------- submissions */

const submissions = [
  { id: 'sub-001', assignmentId: 'asg-008', studentId: 'stu-001', status: 'graded', content: 'Submitted the to-do application with localStorage persistence and empty-state handling.', grade: 63, feedback: 'Clean implementation. Consider separating state management from DOM rendering for maintainability.', submittedAt: daysFromNow(-8), files: [] },
  { id: 'sub-002', assignmentId: 'asg-007', studentId: 'stu-001', status: 'submitted', content: 'Worksheet answers attached.', submittedAt: daysFromNow(-4), files: [] }
];

/* ---------------------------------------------------------------- exams */

const exams = [
  { id: 'exm-001', courseId: 'crs-math', title: 'Mathematics Midterm', dateIn: 9, start: '09:00', end: '11:00', location: 'Main Hall A', instructions: ['Bring student ID', 'No calculators', 'Answer all four sections'] },
  { id: 'exm-002', courseId: 'crs-db', title: 'Database Systems Midterm', dateIn: 14, start: '13:30', end: '15:00', location: 'C-231', instructions: ['Closed book', 'SQL reference sheet provided'] },
  { id: 'exm-003', courseId: 'crs-prog', title: 'Programming Practical', dateIn: 18, start: '10:30', end: '12:30', location: 'Computer Lab 2', instructions: ['Bring your own laptop', 'Offline documentation allowed'] },
  { id: 'exm-004', courseId: 'crs-web', title: 'Web Development Assessment', dateIn: 24, start: '14:00', end: '16:00', location: 'Computer Lab 1', instructions: ['Practical assessment', 'Submit work to the portal'] },
  { id: 'exm-005', courseId: 'crs-eng', title: 'English Comprehension Paper', dateIn: 28, start: '08:00', end: '09:30', location: 'A-052', instructions: ['Dictionary allowed'] }
];

function buildExams() {
  return exams.map((e) => ({
    id: e.id,
    courseId: e.courseId,
    title: e.title,
    date: daysFromNow(e.dateIn),
    start: e.start,
    end: e.end,
    location: e.location,
    instructions: e.instructions
  }));
}

/* ---------------------------------------------------------------- grades */

const gradeSeed = [
  { courseId: 'crs-math', assignmentMarks: 43, examMark: 78, total: 84, letter: 'A-', gpa: 3.7 },
  { courseId: 'crs-eng', assignmentMarks: 34, examMark: 66, total: 76, letter: 'B+', gpa: 3.3 },
  { courseId: 'crs-prog', assignmentMarks: 88, examMark: 82, total: 90, letter: 'A', gpa: 4.0 },
  { courseId: 'crs-db', assignmentMarks: 49, examMark: 70, total: 79, letter: 'B+', gpa: 3.3 },
  { courseId: 'crs-web', assignmentMarks: 71, examMark: 74, total: 83, letter: 'A-', gpa: 3.7 },
  { courseId: 'crs-comm', assignmentMarks: 26, examMark: 61, total: 72, letter: 'B', gpa: 3.0 }
];

/* ---------------------------------------------------------------- materials */

const materials = [
  { id: 'mat-001', courseId: 'crs-math', title: 'Calculus Lecture Notes — Week 1–4', type: 'pdf', size: '1.2 MB', url: '#', uploadedAt: daysFromNow(-30) },
  { id: 'mat-002', courseId: 'crs-math', title: 'Limits Formula Sheet', type: 'pdf', size: '340 KB', url: '#', uploadedAt: daysFromNow(-12) },
  { id: 'mat-003', courseId: 'crs-prog', title: 'Data Structures Slides', type: 'presentation', size: '4.8 MB', url: '#', uploadedAt: daysFromNow(-20) },
  { id: 'mat-004', courseId: 'crs-prog', title: 'Recursion Practice Problems', type: 'document', size: '220 KB', url: '#', uploadedAt: daysFromNow(-8) },
  { id: 'mat-005', courseId: 'crs-db', title: 'ER Modelling Guide', type: 'pdf', size: '2.1 MB', url: '#', uploadedAt: daysFromNow(-25) },
  { id: 'mat-006', courseId: 'crs-db', title: 'SQL Cheat Sheet', type: 'pdf', size: '180 KB', url: '#', uploadedAt: daysFromNow(-5) },
  { id: 'mat-007', courseId: 'crs-web', title: 'HTML & CSS Reference', type: 'link', size: '—', url: 'https://developer.mozilla.org/', uploadedAt: daysFromNow(-18) },
  { id: 'mat-008', courseId: 'crs-web', title: 'Responsive Layout Workshop', type: 'presentation', size: '3.4 MB', url: '#', uploadedAt: daysFromNow(-9) },
  { id: 'mat-009', courseId: 'crs-eng', title: 'Academic Writing Handbook', type: 'pdf', size: '1.6 MB', url: '#', uploadedAt: daysFromNow(-40) },
  { id: 'mat-010', courseId: 'crs-comm', title: 'Presentation Delivery Checklist', type: 'document', size: '95 KB', url: '#', uploadedAt: daysFromNow(-15) }
];

/* ---------------------------------------------------------------- notifications */

const notifications = [
  { id: 'ntf-001', type: 'assignment', title: 'New assignment posted', body: 'Recursive Data Structures was added to Programming.', link: '/assignments/asg-002', read: false, createdAt: daysFromNow(-0.2) },
  { id: 'ntf-002', type: 'meeting', title: 'Live class starting soon', body: 'Mathematics lecture begins in 15 minutes.', link: '/live-classes', read: false, createdAt: daysFromNow(-0.05) },
  { id: 'ntf-003', type: 'exam', title: 'Exam reminder', body: 'Mathematics Midterm is in 9 days. Review the formula sheet.', link: '/exams', read: false, createdAt: daysFromNow(-1) },
  { id: 'ntf-004', type: 'message', title: 'Message from Dr. Vasquez', body: 'Please review the problem set before Thursday.', link: '/messages', read: true, createdAt: daysFromNow(-2) },
  { id: 'ntf-005', type: 'announcement', title: 'Library hours extended', body: 'The library is now open until 22:00 during exam season.', link: '/instructions', read: true, createdAt: daysFromNow(-3) },
  { id: 'ntf-006', type: 'assignment', title: 'Assignment graded', body: 'JavaScript Fundamentals Lab has been graded.', link: '/assignments/asg-008', read: true, createdAt: daysFromNow(-4) }
];

/* ---------------------------------------------------------------- messages */

const messages = [
  {
    id: 'cnv-001', studentId: 'stu-001', teacherId: 'tch-1', unread: true,
    messages: [
      { id: 'msg-001', from: 'teacher', text: 'Good morning Aarav — remember to review section 3 before Thursday.', at: daysFromNow(-1.1) },
      { id: 'msg-002', from: 'student', text: 'Thanks Dr. Vasquez, I have started the problem set.', at: daysFromNow(-1.0) },
      { id: 'msg-003', from: 'teacher', text: 'Great. Let me know if any of the limit problems give you trouble.', at: daysFromNow(-0.9) }
    ]
  },
  {
    id: 'cnv-002', studentId: 'stu-001', teacherId: 'tch-5', unread: false,
    messages: [
      { id: 'msg-004', from: 'teacher', text: 'Your portfolio page is looking good — check the contrast on the footer links.', at: daysFromNow(-3) },
      { id: 'msg-005', from: 'student', text: 'Will fix that before submission, thank you!', at: daysFromNow(-2.9) }
    ]
  },
  {
    id: 'cnv-003', studentId: 'stu-001', teacherId: 'tch-4', unread: false,
    messages: [
      { id: 'msg-006', from: 'teacher', text: 'The normalisation case study data set is now in Materials.', at: daysFromNow(-5) }
    ]
  }
];

/* ---------------------------------------------------------------- complaints */

const complaints = [
  { id: 'cmp-001', studentId: 'stu-001', category: 'Facilities', title: 'Projector not working in C-207', description: 'The projector in room C-207 has not been working since Monday, affecting Web Development lectures.', status: 'in-progress', attachments: [], createdAt: daysFromNow(-6) },
  { id: 'cmp-002', studentId: 'stu-001', category: 'Academics', title: 'Request for assignment deadline extension', description: 'Requesting a two-day extension for the Web Development portfolio submission due to illness.', status: 'submitted', attachments: [], createdAt: daysFromNow(-2) }
];

/* ---------------------------------------------------------------- scholarships */

const scholarships = [
  { id: 'sch-001', title: 'Merit Excellence Award', provider: 'CampusFlow Foundation', amount: '$5,000', deadlineIn: 21,
    criteria: ['GPA 3.7 or above', 'Full-time enrollment', 'No academic misconduct record'],
    documents: ['Transcript', 'Personal statement', 'Two references'],
    benefits: ['Tuition coverage for one semester', 'Mentorship programme', 'Research stipend'],
    description: 'Awarded to students demonstrating outstanding academic achievement and community involvement.' },
  { id: 'sch-002', title: 'Women in Computing Grant', provider: 'TechForward Initiative', amount: '$3,500', deadlineIn: 35,
    criteria: ['Enrolled in a computing programme', 'Second year or above'],
    documents: ['Enrollment proof', 'Short essay'],
    benefits: ['Partial tuition support', 'Industry mentorship'],
    description: 'Supports women pursuing degrees in computing and information technology.' },
  { id: 'sch-003', title: 'Community Leadership Bursary', provider: 'Northbridge Council', amount: '$2,000', deadlineIn: 12,
    criteria: ['Demonstrated community service', 'Minimum 60% attendance'],
    documents: ['Service record', 'Reference letter'],
    benefits: ['Living stipend', 'Networking events'],
    description: 'For students who have contributed meaningfully to their local community.' },
  { id: 'sch-004', title: 'Research Innovation Scholarship', provider: 'CampusFlow Research Office', amount: '$4,000', deadlineIn: 48,
    criteria: ['Third year or above', 'Supervisor endorsement'],
    documents: ['Research proposal', 'Supervisor form'],
    benefits: ['Research funding', 'Conference travel'],
    description: 'Supports undergraduate research projects with publishable potential.' }
];

/* ---------------------------------------------------------------- study planner */

const studyPlanner = {
  tasks: [
    { id: 'tsk-001', title: 'Finish limits problem set', courseId: 'crs-math', priority: 'high', dueDate: daysFromNow(2), done: false },
    { id: 'tsk-002', title: 'Review recursion slides', courseId: 'crs-prog', priority: 'medium', dueDate: daysFromNow(1), done: false },
    { id: 'tsk-003', title: 'Draft normalisation document', courseId: 'crs-db', priority: 'medium', dueDate: daysFromNow(5), done: false },
    { id: 'tsk-004', title: 'Read academic writing handbook chapter 2', courseId: 'crs-eng', priority: 'low', dueDate: daysFromNow(3), done: true },
    { id: 'tsk-005', title: 'Portfolio page accessibility audit', courseId: 'crs-web', priority: 'high', dueDate: daysFromNow(7), done: false }
  ],
  sessions: [
    { id: 'ses-001', title: 'Mathematics revision', courseId: 'crs-math', date: daysFromNow(1), start: '16:00', end: '17:30' },
    { id: 'ses-002', title: 'Programming practice', courseId: 'crs-prog', date: daysFromNow(2), start: '18:00', end: '19:00' }
  ],
  goals: [
    { id: 'gol-001', title: 'Complete all pending assignments before the midterm', target: daysFromNow(9), progress: 40 },
    { id: 'gol-002', title: 'Study 10 hours per week', target: daysFromNow(30), progress: 60 }
  ]
};

/* ---------------------------------------------------------------- certificates */

const certificates = [
  { id: 'cert-001', studentId: 'stu-001', title: 'Certificate of Academic Excellence', course: 'Semester 4 — Computer Science', issueDate: daysFromNow(-120), certificateId: 'CF-CERT-2024-0417-A' },
  { id: 'cert-002', studentId: 'stu-001', title: 'Web Development Workshop Completion', course: 'Web Development', issueDate: daysFromNow(-60), certificateId: 'CF-CERT-2024-0417-B' }
];

/* ---------------------------------------------------------------- meetings */

function buildMeetings() {
  return [
    { id: 'meet-001', courseId: 'crs-math', teacherId: 'tch-1', title: 'Mathematics — Live Lecture', startAt: iso(now - 8 * 60 * 1000), endAt: iso(now + 52 * 60 * 1000), status: 'live', room: 'Virtual Room A', hostName: 'Dr. Elena Vasquez' },
    { id: 'meet-002', courseId: 'crs-prog', teacherId: 'tch-2', title: 'Programming — Recursion Deep Dive', startAt: iso(now + 45 * 60 * 1000), endAt: iso(now + 105 * 60 * 1000), status: 'upcoming', room: 'Virtual Room B', hostName: 'Prof. Daniel Okafor' },
    { id: 'meet-003', courseId: 'crs-db', teacherId: 'tch-4', title: 'Database — Normalisation Workshop', startAt: iso(now + 26 * 3600 * 1000), endAt: iso(now + 27.5 * 3600 * 1000), status: 'upcoming', room: 'Virtual Room C', hostName: 'Mr. Lucas Bergström' },
    { id: 'meet-004', courseId: 'crs-web', teacherId: 'tch-5', title: 'Web Development — Lab Review', startAt: iso(now - 26 * 3600 * 1000), endAt: iso(now - 24.5 * 3600 * 1000), status: 'past', room: 'Virtual Room D', hostName: 'Ms. Amara Diallo', recordingId: 'rec-001' },
    { id: 'meet-005', courseId: 'crs-eng', teacherId: 'tch-3', title: 'English — Essay Feedback Session', startAt: iso(now - 50 * 3600 * 1000), endAt: iso(now - 49 * 3600 * 1000), status: 'past', room: 'Virtual Room A', hostName: 'Dr. Priya Raman', recordingId: 'rec-002' }
  ];
}

/* ---------------------------------------------------------------- recordings */

function buildRecordings() {
  return [
    { id: 'rec-001', meetingId: 'meet-004', courseId: 'crs-web', teacherId: 'tch-5', title: 'Web Development — Lab Review', date: iso(now - 26 * 3600 * 1000), duration: '1h 24m', url: null, thumbnail: null, available: true },
    { id: 'rec-002', meetingId: 'meet-005', courseId: 'crs-eng', teacherId: 'tch-3', title: 'English — Essay Feedback Session', date: iso(now - 50 * 3600 * 1000), duration: '58m', url: null, thumbnail: null, available: true },
    { id: 'rec-003', meetingId: 'meet-006', courseId: 'crs-math', teacherId: 'tch-1', title: 'Mathematics — Integration Techniques', date: iso(now - 96 * 3600 * 1000), duration: '1h 12m', url: null, thumbnail: null, available: true },
    { id: 'rec-004', meetingId: 'meet-007', courseId: 'crs-prog', teacherId: 'tch-2', title: 'Programming — Debugging Workshop', date: iso(now - 140 * 3600 * 1000), duration: '1h 05m', url: null, thumbnail: null, available: true }
  ];
}

/* ---------------------------------------------------------------- ensureSeed */

function ensureSeed() {
  // Upload directories live on the filesystem (not in MongoDB)
  ['profiles', 'assignments', 'materials', 'recordings'].forEach((dir) => {
    fs.mkdirSync(path.join(config.uploadsDir, dir), { recursive: true });
  });

  /* ---------- check whether MongoDB already has data ---------- */
  const existing = db.all('students');

  if (existing.length) {
    // Migrate legacy plaintext passwords if any exist
    const demo = existing.find((s) => s.id === 'stu-001') || existing[0];
    if (demo.password && !demo.passwordHash) {
      console.log('[seed] migrating plaintext passwords → scrypt hashes...');
      existing.forEach((s) => {
        if (s.password && !s.passwordHash) {
          s.passwordHash = hashPassword(s.password);
          delete s.password;
        }
      });
      db.write('students', existing);
      return true;
    }
    return false;
  }

  /* ---------- fresh seed into MongoDB ---------- */
  console.log('[seed] no data in MongoDB — generating initial academic data...');

  students.forEach((s) => {
    s.passwordHash = hashPassword(s.password);
    delete s.password;
  });

  db.write('teachers', teachers);
  db.write('courses', courses);
  db.write('students', students);
  db.write('timetable', buildTimetable());
  db.write('attendance', buildAttendance());
  db.write('assignments', buildAssignments());
  db.write('submissions', submissions);
  db.write('exams', buildExams());
  db.write('grades', gradeSeed.map((g, i) => ({
    id: `grd-${String(i + 1).padStart(3, '0')}`,
    studentId: 'stu-001',
    semester: 'Semester 5',
    ...g
  })));
  db.write('materials', materials);
  db.write('notifications', notifications.map((n) => ({ ...n, studentId: 'stu-001' })));
  db.write('messages', messages);
  db.write('complaints', complaints);
  db.write('scholarships', scholarships);
  db.write('study-planner', studyPlanner);
  db.write('certificates', certificates);
  db.write('meetings', buildMeetings());
  db.write('recordings', buildRecordings());

  console.log('[seed] done — all collections seeded.');
  return true;
}

/* ---------------------------------------------------------------- refreshMeetings */

function refreshMeetings() {
  const meetings = db.read('meetings', []);
  if (!meetings.length) return;

  const fresh = buildMeetings();
  const merged = meetings.map((m) => {
    const template = fresh.find((f) => f.id === m.id);
    if (!template) return m;
    return { ...m, startAt: template.startAt, endAt: template.endAt, status: template.status };
  });

  db.write('meetings', merged);
}

/* ---------------------------------------------------------------- exports */

module.exports = { ensureSeed, refreshMeetings };