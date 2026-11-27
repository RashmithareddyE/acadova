const express = require('express');
const { protect } = require('../middleware/auth');
const {
  previewTimetable,
  previewExams,
  previewSyllabus,
  previewCalendar,
  getTimetableDraft,
  saveTimetableDraft,
  deleteTimetableDraft,
  confirmTimetableImport,
} = require('../controllers/importController');

const router = express.Router();
router.use(protect);
const rawDocument = express.raw({
  type: [
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
    'text/plain', 'text/csv', 'text/tab-separated-values',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/octet-stream',
  ],
  limit: '25mb',
});

router.post('/timetable/preview', rawDocument, previewTimetable);
router.get('/timetable/draft', getTimetableDraft);
router.post('/timetable/draft', saveTimetableDraft);
router.delete('/timetable/draft', deleteTimetableDraft);
router.post('/timetable/confirm', confirmTimetableImport);

router.post('/exams/preview', rawDocument, previewExams);
router.post('/syllabus/preview', rawDocument, previewSyllabus);
router.post('/calendar/preview', rawDocument, previewCalendar);

module.exports = router;
