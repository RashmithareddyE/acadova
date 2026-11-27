const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');

const { buildTimetablePreview, getTimetableDraft, saveTimetableDraft, confirmTimetableImport } = require('../controllers/importController');
const { getSchedule } = require('../controllers/attendanceController');
const { Subject, TimetableEntry, CalendarEvent, SubjectMapping, TimetableDraft } = require('../models/Academic');
const Attendance = require('../models/Attendance');
const { splitFacultyNames } = require('../services/documents/parseTimetable');

const testUserId = new mongoose.Types.ObjectId().toString();

function mockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
  };
}

test('ACADOVA TEST 1: Extract actual DSCE timetable preview', async () => {
  const pngPath = path.join(__dirname, 'fixtures/dsce-timetable.png');
  const pngBuf = fs.readFileSync(pngPath);
  const preview = await buildTimetablePreview(pngBuf, 'image/png', 'dsce-timetable.png');

  assert.ok(preview.rows.length >= 18, `Expected at least 18 rows, got ${preview.rows.length}`);
  assert.equal(preview.extraction.invalid, 0, 'No rows should be classified as hard invalid');
});

test('ACADOVA TEST 2 & 3: Recognize CN as Computer Networks and CN LAB as Computer Networks Laboratory', async () => {
  const pngPath = path.join(__dirname, 'fixtures/dsce-timetable.png');
  const pngBuf = fs.readFileSync(pngPath);
  const preview = await buildTimetablePreview(pngBuf, 'image/png', 'dsce-timetable.png');

  // Find Computer Networks lecture
  const cnLecture = preview.rows.find(r => r.subjectCode === '21CS52' || /computer networks$/i.test(r.subjectName));
  assert.ok(cnLecture, 'Expected Computer Networks lecture to be recognized');
  assert.equal(cnLecture.subjectName, 'Computer Networks');
  assert.equal(cnLecture.subjectCode, '21CS52');

  // Find Computer Networks Lab
  const cnLab = preview.rows.find(r => r.subjectCode === '21CSL56' || /computer networks laboratory/i.test(r.subjectName));
  assert.ok(cnLab, 'Expected Computer Networks Laboratory to be recognized');
  assert.equal(cnLab.subjectName, 'Computer Networks Laboratory');
  assert.equal(cnLab.subjectCode, '21CSL56');
  assert.equal(cnLab.sessionType, 'lab');
});

test('ACADOVA TEST 4: Verify subject codes against the reference table', async () => {
  const pngPath = path.join(__dirname, 'fixtures/dsce-timetable.png');
  const pngBuf = fs.readFileSync(pngPath);
  const preview = await buildTimetablePreview(pngBuf, 'image/png', 'dsce-timetable.png');

  const recognizedCodes = new Set(preview.rows.map(r => r.subjectCode).filter(Boolean));
  // Must contain verified DSCE subject codes
  assert.ok(recognizedCodes.has('21CS52'), 'Must include 21CS52 (Computer Networks)');
  assert.ok(recognizedCodes.has('21CSL56'), 'Must include 21CSL56 (CN Lab)');
  assert.ok(recognizedCodes.has('21CS54'), 'Must include 21CS54 (AIML)');
  assert.ok(recognizedCodes.has('21CSL57'), 'Must include 21CSL57 (AIML Lab)');
  assert.ok(recognizedCodes.has('21CSL58'), 'Must include 21CSL58 (MAD Lab)');
  assert.ok(recognizedCodes.has('21CS51'), 'Must include 21CS51 (Automata & Compiler Design)');
  assert.ok(recognizedCodes.has('21EVS39'), 'Must include 21EVS39 (Environmental Studies)');
});

test('ACADOVA TEST 5: Map faculty correctly with candidate metadata', async () => {
  const pngPath = path.join(__dirname, 'fixtures/dsce-timetable.png');
  const pngBuf = fs.readFileSync(pngPath);
  const preview = await buildTimetablePreview(pngBuf, 'image/png', 'dsce-timetable.png');

  // Check CN Lab faculty (has multiple instructors in reference table)
  const cnLab = preview.rows.find(r => r.subjectCode === '21CSL56');
  assert.ok(cnLab, 'Expected CN Lab row');
  assert.equal(cnLab.teacher, 'Dr. Venkatesh C', 'Primary faculty should be Dr. Venkatesh C');
  assert.ok(Array.isArray(cnLab.facultyCandidates), 'Should have facultyCandidates array');
  assert.ok(cnLab.facultyCandidates.length >= 2, 'Should have multiple faculty candidates');
  assert.ok(cnLab.facultyCandidates.includes('Dr. Venkatesh C'));
  assert.ok(cnLab.facultyCandidates.includes('Dr. Ramesh'));

  // Test splitFacultyNames utility
  const splitMulti = splitFacultyNames('Dr. Venkatesh C, Dr. Ramesh');
  assert.deepEqual(splitMulti, ['Dr. Venkatesh C', 'Dr. Ramesh']);

  const splitSingle = splitFacultyNames('Prof. Yashaswini');
  assert.deepEqual(splitSingle, ['Prof. Yashaswini']);
});

test('ACADOVA TEST 6, 7, 8 & 9: Correct five timetable entries, persist draft, navigate away and restore draft after refresh', async () => {
  // Mock TimetableDraft database in-memory store
  let savedDbDraft = null;
  const originalFindOne = TimetableDraft.findOne;
  const originalFindOneAndUpdate = TimetableDraft.findOneAndUpdate;
  const originalFindOneAndDelete = TimetableDraft.findOneAndDelete;

  TimetableDraft.findOne = async () => savedDbDraft;
  TimetableDraft.findOneAndUpdate = async (query, update) => {
    savedDbDraft = {
      user: query.user,
      rows: update.$set.rows,
      warnings: update.$set.warnings,
      method: update.$set.method,
      selectedSection: update.$set.selectedSection,
      updatedAt: update.$set.updatedAt,
    };
    return savedDbDraft;
  };
  TimetableDraft.findOneAndDelete = async () => {
    savedDbDraft = null;
    return null;
  };

  try {
    // 5 Corrected entries
    const correctedRows = [
      { key: 'row-1', subjectName: 'Computer Networks', subjectCode: '21CS52', weekday: 3, startTime: '10:00', endTime: '11:00', teacher: 'Dr. Ramesh', sessionType: 'lecture' },
      { key: 'row-2', subjectName: 'Computer Networks Laboratory', subjectCode: '21CSL56', weekday: 0, startTime: '09:00', endTime: '11:00', teacher: 'Dr. Venkatesh C', sessionType: 'lab' },
      { key: 'row-3', subjectName: 'Artificial Intelligence & Machine Learning', subjectCode: '21CS54', weekday: 1, startTime: '09:00', endTime: '10:00', teacher: 'Prof. Yashaswini', sessionType: 'lecture' },
      { key: 'row-4', subjectName: 'Mobile Application Development Laboratory', subjectCode: '21CSL58', weekday: 2, startTime: '14:00', endTime: '16:00', teacher: 'Dr. Venkatesh', sessionType: 'lab' },
      { key: 'row-5', subjectName: 'Automata and Compiler Design', subjectCode: '21CS51', weekday: 1, startTime: '12:15', endTime: '13:15', teacher: 'Prof. A M Prasad', sessionType: 'lecture' },
    ];

    // TEST 7: Save draft
    const reqSave = {
      user: { id: testUserId },
      body: {
        rows: correctedRows,
        warnings: ['Reviewed by student'],
        method: 'tesseract-ocr',
        updatedAt: '2026-11-16T12:00:00.000Z',
      },
    };
    const resSave = mockResponse();
    await saveTimetableDraft(reqSave, resSave, () => {});
    assert.equal(resSave.statusCode, 200);
    assert.equal(resSave.body.success, true);
    assert.equal(resSave.body.draft.rows.length, 5);

    // TEST 8 & 9: Navigate away to Dashboard and return / refresh browser
    const reqGet = { user: { id: testUserId } };
    const resGet = mockResponse();
    await getTimetableDraft(reqGet, resGet, () => {});
    assert.equal(resGet.statusCode, 200);
    assert.ok(resGet.body.draft, 'Draft should be restored from database');
    assert.equal(resGet.body.draft.rows.length, 5);

    // Verify all 5 corrections remain exactly as modified
    assert.equal(resGet.body.draft.rows[0].subjectName, 'Computer Networks');
    assert.equal(resGet.body.draft.rows[1].subjectName, 'Computer Networks Laboratory');
    assert.equal(resGet.body.draft.rows[1].sessionType, 'lab');
    assert.equal(resGet.body.draft.rows[2].subjectName, 'Artificial Intelligence & Machine Learning');
    assert.equal(resGet.body.draft.rows[3].subjectName, 'Mobile Application Development Laboratory');
    assert.equal(resGet.body.draft.rows[4].subjectName, 'Automata and Compiler Design');
  } finally {
    TimetableDraft.findOne = originalFindOne;
    TimetableDraft.findOneAndUpdate = originalFindOneAndUpdate;
    TimetableDraft.findOneAndDelete = originalFindOneAndDelete;
  }
});

test('ACADOVA TEST 10 & 11: Confirm and Import saves to MongoDB, auto-creates subjects, prevents duplicates and survives navigation', async () => {
  // In-memory mock database collections
  const mockSubjectDb = new Map();
  const mockTimetableDb = new Map();
  const mockSubjectMappingDb = new Map();
  let mockDraftDb = { rows: [1, 2, 3] };

  const origSubjectFind = Subject.find;
  const origSubjectCreate = Subject.create;
  const origTtFindOneAndUpdate = TimetableEntry.findOneAndUpdate;
  const origTtFind = TimetableEntry.find;
  const origMappingFindOneAndUpdate = SubjectMapping.findOneAndUpdate;
  const origDraftFindOneAndDelete = TimetableDraft.findOneAndDelete;

  Subject.find = async (q) => Array.from(mockSubjectDb.values()).filter(s => s.user.toString() === q.user.toString());
  Subject.create = async (doc) => {
    const _id = new mongoose.Types.ObjectId();
    const saved = { _id, ...doc };
    mockSubjectDb.set(_id.toString(), saved);
    return saved;
  };
  TimetableEntry.findOneAndUpdate = async (q, update) => {
    const key = `${q.user}|${q.subject}|${q.weekday}|${q.startTime}|${q.endTime}`;
    const existing = mockTimetableDb.get(key) || { _id: new mongoose.Types.ObjectId(), ...q };
    Object.assign(existing, update.$set);
    mockTimetableDb.set(key, existing);
    return existing;
  };
  TimetableEntry.find = async (q) => {
    return Array.from(mockTimetableDb.values()).filter(t => t.user.toString() === q.user.toString()).map(t => ({
      ...t,
      subject: mockSubjectDb.get(t.subject.toString()) || t.subject,
    }));
  };
  SubjectMapping.findOneAndUpdate = async (q, update) => {
    const key = `${q.user}|${q.abbreviation}`;
    const saved = { ...q, ...update.$set };
    mockSubjectMappingDb.set(key, saved);
    return saved;
  };
  TimetableDraft.findOneAndDelete = async () => {
    mockDraftDb = null;
    return null;
  };

  try {
    const importPayload = {
      rows: [
        {
          rawText: 'CN',
          subjectName: 'Computer Networks',
          subjectCode: '21CS52',
          weekday: 3,
          startTime: '10:00',
          endTime: '11:00',
          teacher: 'Dr. Ramesh',
          sessionType: 'lecture',
        },
        {
          rawText: 'CN LA',
          subjectName: 'Computer Networks Laboratory',
          subjectCode: '21CSL56',
          weekday: 0,
          startTime: '09:00',
          endTime: '11:00',
          teacher: 'Dr. Venkatesh C',
          facultyCandidates: ['Dr. Venkatesh C', 'Dr. Ramesh'],
          sessionType: 'lab',
        },
        // Duplicate row in payload should be merged/deduped automatically
        {
          rawText: 'CN',
          subjectName: 'Computer Networks',
          subjectCode: '21CS52',
          weekday: 3,
          startTime: '10:00',
          endTime: '11:00',
          teacher: 'Dr. Ramesh',
          sessionType: 'lecture',
        },
      ],
      autoCreateSubjects: true,
    };

    const req = { user: { id: testUserId }, body: importPayload };
    const res = mockResponse();

    await confirmTimetableImport(req, res, () => {});

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.count, 2, 'Duplicate class must be deduplicated; expected 2 unique entries');
    assert.equal(res.body.createdSubjectsCount, 2, 'Expected 2 subjects auto-created in database');
    assert.equal(mockDraftDb, null, 'Draft must be cleared upon successful import');

    // TEST 11: Navigate away and return: verify database records persist
    const persistedEntries = await TimetableEntry.find({ user: testUserId });
    assert.equal(persistedEntries.length, 2);

    const cnLabEntry = persistedEntries.find(e => e.weekday === 0 && e.startTime === '09:00');
    assert.ok(cnLabEntry, 'CN Lab entry should persist in MongoDB');
    assert.equal(cnLabEntry.endTime, '11:00', '2-hour laboratory session duration preserved');
    assert.equal(cnLabEntry.sessionType, 'lab');
    assert.equal(cnLabEntry.subject.name, 'Computer Networks Laboratory');

    // Verify verified AI mapping was remembered
    assert.ok(mockSubjectMappingDb.has(`${testUserId}|cn la`), 'CN LA abbreviation must be remembered in SubjectMapping');
  } finally {
    Subject.find = origSubjectFind;
    Subject.create = origSubjectCreate;
    TimetableEntry.findOneAndUpdate = origTtFindOneAndUpdate;
    TimetableEntry.find = origTtFind;
    SubjectMapping.findOneAndUpdate = origMappingFindOneAndUpdate;
    TimetableDraft.findOneAndDelete = origDraftFindOneAndDelete;
  }
});

test('ACADOVA TEST 12: Verify attendance session generation with calendar integration', async () => {
  const origTtFind = TimetableEntry.find;
  const origCalFind = CalendarEvent.find;
  const origAttFind = Attendance.find;

  const mockSubject = {
    _id: new mongoose.Types.ObjectId(),
    name: 'Computer Networks',
    code: '21CS52',
    teacher: 'Dr. Ramesh',
  };

  const mockEntries = [
    {
      _id: new mongoose.Types.ObjectId(),
      user: testUserId,
      subject: mockSubject,
      weekday: 0, // Monday
      startTime: '10:00',
      endTime: '11:00',
      teacher: 'Dr. Ramesh',
      location: 'Gallery Room 2',
      sessionType: 'lecture',
    },
  ];

  // Calendar with a holiday on next Monday
  const mockCalendar = [
    { type: 'semester-start', date: new Date('2026-08-24T00:00:00.000Z') },
    { type: 'semester-end', date: new Date('2026-12-18T00:00:00.000Z') },
    { type: 'holiday', title: 'Deepavali', date: new Date('2026-11-02T00:00:00.000Z'), endDate: new Date('2026-11-02T00:00:00.000Z') },
  ];

  TimetableEntry.find = () => ({
    populate: () => ({
      sort: () => mockEntries,
    }),
  });
  CalendarEvent.find = async () => mockCalendar;
  Attendance.find = async () => [];

  try {
    // 2026-11-02 is a Monday, but it is Deepavali holiday!
    // 2026-11-09 is a Monday, normal working day.
    const reqHolidayMonday = {
      user: { id: testUserId },
      query: { from: '2026-11-02', days: 1 },
    };
    const resHoliday = mockResponse();
    await getSchedule(reqHolidayMonday, resHoliday, () => {});

    assert.equal(resHoliday.statusCode, 200);
    assert.equal(resHoliday.body.classes.length, 0, 'Holiday Monday must not generate scheduled classes');

    // Working Monday
    const reqWorkingMonday = {
      user: { id: testUserId },
      query: { from: '2026-11-09', days: 1 },
    };
    const resWorking = mockResponse();
    await getSchedule(reqWorkingMonday, resWorking, () => {});

    assert.equal(resWorking.statusCode, 200);
    assert.equal(resWorking.body.classes.length, 1, 'Working Monday must generate 1 scheduled class');

    const session = resWorking.body.classes[0];
    assert.equal(session.subjectName, 'Computer Networks');
    assert.equal(session.subjectCode, '21CS52');
    assert.equal(session.startTime, '10:00');
    assert.equal(session.endTime, '11:00');
    assert.equal(session.faculty, 'Dr. Ramesh');
    assert.equal(session.sessionType, 'lecture');
    assert.equal(session.studentId, testUserId);
    assert.equal(session.date, '2026-11-09');
  } finally {
    TimetableEntry.find = origTtFind;
    CalendarEvent.find = origCalFind;
    Attendance.find = origAttFind;
  }
});
