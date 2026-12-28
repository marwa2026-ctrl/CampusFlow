'use strict';

const { Router } = require('../utils/router');

const authController = require('../controllers/auth');
const pages = require('../controllers/pages');
const api = require('../controllers/api');
const meeting = require('../controllers/meeting');

const router = new Router();

/* --------------------------------------------------------------- auth */
router.get('/login', authController.loginPage, { auth: false });
router.post('/api/auth/login', authController.login, { auth: false });
router.post('/api/auth/logout', authController.logout, { auth: false });
router.get('/api/session', api.session);

/* --------------------------------------------------------------- pages */
router.get('/', pages.dashboard);
router.get('/live-classes', pages.liveClasses);
router.get('/classes', pages.classes);
router.get('/classes/:id', pages.classDetail);
router.get('/timetable', pages.timetable);
router.get('/attendance', pages.attendance);
router.get('/materials', pages.materials);
router.get('/assignments', pages.assignments);
router.get('/assignments/:id', pages.assignmentDetail);
router.get('/exams', pages.exams);
router.get('/recordings', pages.recordings);
router.get('/grades', pages.grades);
router.get('/complaints', pages.complaints);
router.get('/scholarships', pages.scholarships);
router.get('/planner', pages.planner);
router.get('/notifications', pages.notifications);
router.get('/messages', pages.messages);
router.get('/profile', pages.profile);
router.get('/certificates', pages.certificates);
router.get('/certificates/:id/print', pages.certificatePrint);
router.get('/instructions', pages.instructions);
router.get('/settings', pages.settings);

router.get('/meeting/:meetingId', pages.meetingRoom);

/* --------------------------------------------------------------- api */
router.get('/api/dashboard', api.dashboard);

router.put('/api/profile', api.updateProfile);
router.post('/api/profile/password', api.changePassword);

router.get('/api/timetable', api.timetableList);
router.post('/api/timetable', api.timetableCreate);
router.put('/api/timetable/:id', api.timetableUpdate);
router.delete('/api/timetable/:id', api.timetableDelete);

router.get('/api/assignments', api.assignmentsList);
router.get('/api/assignments/:id', api.assignmentGet);
router.post('/api/assignments/:id/draft', api.assignmentDraft);
router.post('/api/assignments/:id/submit', api.assignmentSubmit);

router.get('/api/notifications', api.notificationsList);
router.post('/api/notifications/:id/read', api.notificationRead);
router.post('/api/notifications/read-all', api.notificationsReadAll);
router.delete('/api/notifications/:id', api.notificationDelete);

router.get('/api/messages', api.messagesList);
router.post('/api/messages/:conversationId', api.messageSend);

router.get('/api/planner', api.plannerGet);
router.post('/api/planner/tasks', api.plannerTaskCreate);
router.put('/api/planner/tasks/:id', api.plannerTaskUpdate);
router.delete('/api/planner/tasks/:id', api.plannerTaskDelete);

router.get('/api/complaints', api.complaintsList);
router.post('/api/complaints', api.complaintCreate);
router.put('/api/complaints/:id', api.complaintUpdate);

router.post('/api/scholarships/:id/save', api.scholarshipToggleSave);

router.post('/api/materials/:id/bookmark', api.materialToggleBookmark);

router.post('/api/recordings/:id/bookmark', api.recordingToggleBookmark);
router.post('/api/recordings/upload', api.recordingUpload);

router.put('/api/preferences', api.updatePreferences);

/* --------------------------------------------------------------- signaling */
router.post('/api/meeting/:meetingId/join', meeting.join);
router.get('/api/meeting/:meetingId/poll', meeting.poll);
router.post('/api/meeting/:meetingId/signal', meeting.signal);
router.post('/api/meeting/:meetingId/leave', meeting.leave);
router.get('/api/meeting/:meetingId/info', meeting.info);

module.exports = router;