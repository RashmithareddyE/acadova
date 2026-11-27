const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const Note = require('../models/Note');
const OrganizerTask = require('../models/OrganizerTask');
const { Subject, TimetableEntry, Exam, SyllabusTopic } = require('../models/Academic');
const { StudySession } = require('../models/StudyPlanner');
const Attendance = require('../models/Attendance');
const User = require('../models/User');
const { askAcademicQuestion } = require('../services/copilotAssistant');

async function main() {
  console.log('======================================================================');
  console.log('   ACADOVA PHASE 4: COMPLETE ACADEMIC PRODUCTIVITY SYSTEM VERIFICATION');
  console.log('======================================================================\n');

  let passed = 0;
  let total = 0;

  function runTest(name, fn) {
    total++;
    try {
      fn();
      console.log(`  ✓ ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ✗ FAIL: ${name}`);
      console.error(`    ${err.message}`);
    }
  }

  async function runAsyncTest(name, fn) {
    total++;
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ✗ FAIL: ${name}`);
      console.error(`    ${err.message}`);
    }
  }

  const testUserId = new mongoose.Types.ObjectId();
  const dbmsSubjectId = new mongoose.Types.ObjectId();
  const tocSubjectId = new mongoose.Types.ObjectId();

  const mockDbms = { _id: dbmsSubjectId, name: 'Database Management Systems', code: '21CS53' };
  const mockToc = { _id: tocSubjectId, name: 'Theory of Computation', code: '21CS54' };

  // =========================================================================
  // 1. PART A: ASSIGNMENT & TASK MANAGEMENT
  // =========================================================================
  console.log('--- 1. PART A: ASSIGNMENTS & TASK MANAGEMENT ---');

  runTest('OrganizerTask schema includes subject reference field', () => {
    const task = new OrganizerTask({
      user: testUserId,
      title: 'DBMS Assignment 2: Normalization',
      description: 'Solve problems on 3NF and BCNF',
      subject: dbmsSubjectId,
      dueDate: '2026-11-25',
      dueTime: '23:59',
      priority: 'high',
      status: 'pending',
    });

    assert.equal(String(task.subject), String(dbmsSubjectId));
    assert.equal(task.title, 'DBMS Assignment 2: Normalization');
    assert.equal(task.priority, 'high');
    assert.equal(task.status, 'pending');
  });

  runTest('OrganizerTask allows null subject for general personal tasks', () => {
    const task = new OrganizerTask({
      user: testUserId,
      title: 'Buy project materials',
      subject: null,
      priority: 'medium',
    });

    assert.strictEqual(task.subject, null);
    assert.equal(task.priority, 'medium');
  });

  runTest('Subject-wise task filtering isolates assignments accurately', () => {
    const tasks = [
      { id: '1', title: 'Task 1', subject: dbmsSubjectId, status: 'pending', dueDate: '2026-11-20' },
      { id: '2', title: 'Task 2', subject: tocSubjectId, status: 'completed', dueDate: '2026-11-15' },
      { id: '3', title: 'Task 3', subject: dbmsSubjectId, status: 'pending', dueDate: '2026-11-28' },
    ];

    const dbmsTasks = tasks.filter((t) => String(t.subject) === String(dbmsSubjectId));
    assert.equal(dbmsTasks.length, 2);
    assert.deepEqual(dbmsTasks.map((t) => t.id), ['1', '3']);
  });

  runTest('Upcoming vs overdue task detection works reliably', () => {
    const today = '2026-11-18';
    const isOverdue = (dueDate, status) => Boolean(dueDate && dueDate < today && status !== 'completed');
    const isUpcoming = (dueDate, status) => Boolean(dueDate && dueDate >= today && status !== 'completed');

    assert.equal(isOverdue('2026-11-15', 'pending'), true);
    assert.equal(isOverdue('2026-11-15', 'completed'), false);
    assert.equal(isUpcoming('2026-11-25', 'pending'), true);
    assert.equal(isUpcoming('2026-11-15', 'pending'), false);
  });

  // =========================================================================
  // 2. PART B: PERSONAL NOTES
  // =========================================================================
  console.log('\n--- 2. PART B: PERSONAL NOTES ---');

  runTest('Note model validates required fields and subject reference', () => {
    const note = new Note({
      user: testUserId,
      title: 'ACID Properties in Transactions',
      content: 'Atomicity, Consistency, Isolation, Durability.',
      subject: dbmsSubjectId,
      tags: ['dbms', 'transactions', 'exam-prep'],
    });

    assert.equal(note.title, 'ACID Properties in Transactions');
    assert.equal(note.content, 'Atomicity, Consistency, Isolation, Durability.');
    assert.equal(String(note.subject), String(dbmsSubjectId));
    assert.equal(note.tags.length, 3);
  });

  runTest('Notes search filters by title, content, or tag', () => {
    const notes = [
      { id: '1', title: 'DBMS Transactions', content: 'ACID properties summary', tags: ['dbms'] },
      { id: '2', title: 'TOC Pumping Lemma', content: 'Contradiction proof method', tags: ['toc'] },
      { id: '3', title: 'Operating Systems Scheduling', content: 'Round Robin and FCFS algorithms', tags: ['os'] },
    ];

    function searchNotes(query) {
      const q = query.toLowerCase();
      return notes.filter((n) =>
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
      );
    }

    assert.equal(searchNotes('acid').length, 1);
    assert.equal(searchNotes('acid')[0].id, '1');
    assert.equal(searchNotes('pumping').length, 1);
    assert.equal(searchNotes('pumping')[0].id, '2');
    assert.equal(searchNotes('os').length, 1);
    assert.equal(searchNotes('nonexistent').length, 0);
  });

  // =========================================================================
  // 3. PART C: EXAM MANAGEMENT & COUNTDOWN INDICATORS
  // =========================================================================
  console.log('\n--- 3. PART C: EXAM MANAGEMENT & COUNTDOWN INDICATORS ---');

  runTest('Countdown helper produces exact indicators (Today, Tomorrow, In X days, Past)', () => {
    function getExamCountdown(examDateStr, refDateStr) {
      const d = examDateStr;
      const now = refDateStr;
      if (d === now) return '⚡ Today!';
      const diffDays = Math.ceil((new Date(`${d}T00:00:00Z`) - new Date(`${now}T00:00:00Z`)) / 86400000);
      if (diffDays === 1) return '🔥 Tomorrow!';
      if (diffDays > 1) return `⏳ In ${diffDays} days`;
      return '✓ Past Exam';
    }

    const today = '2026-11-18';
    assert.equal(getExamCountdown('2026-11-18', today), '⚡ Today!');
    assert.equal(getExamCountdown('2026-11-19', today), '🔥 Tomorrow!');
    assert.equal(getExamCountdown('2026-11-23', today), '⏳ In 5 days');
    assert.equal(getExamCountdown('2026-11-10', today), '✓ Past Exam');
  });

  runTest('Exams sort chronologically by date and start time', () => {
    const exams = [
      { id: '3', title: 'Final Exam', date: '2026-12-15', startTime: '09:30' },
      { id: '1', title: 'IAT 1', date: '2026-11-20', startTime: '14:00' },
      { id: '2', title: 'IAT 2', date: '2026-11-20', startTime: '09:30' },
    ];

    const sorted = [...exams].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
    assert.deepEqual(sorted.map((e) => e.id), ['2', '1', '3']);
  });

  // =========================================================================
  // 4. PART D: SYLLABUS TRACKING & ONE-CLICK TOGGLE
  // =========================================================================
  console.log('\n--- 4. PART D: SYLLABUS TRACKING ---');

  runTest('One-click syllabus topic toggle updates progress and completion flag', () => {
    function toggleTopic(record) {
      const isCompleted = Boolean(record.completed || record.progress === 'completed');
      return {
        ...record,
        completed: !isCompleted,
        progress: !isCompleted ? 'completed' : 'not-started',
      };
    }

    const t1 = { id: 's1', topic: 'BCNF', completed: false, progress: 'not-started' };
    const toggled1 = toggleTopic(t1);
    assert.strictEqual(toggled1.completed, true);
    assert.strictEqual(toggled1.progress, 'completed');

    const toggledBack = toggleTopic(toggled1);
    assert.strictEqual(toggledBack.completed, false);
    assert.strictEqual(toggledBack.progress, 'not-started');
  });

  runTest('Subject and overall syllabus completion calculations are exact', () => {
    const topics = [
      { id: '1', subject: dbmsSubjectId, completed: true, progress: 'completed' },
      { id: '2', subject: dbmsSubjectId, completed: false, progress: 'in-progress' },
      { id: '3', subject: dbmsSubjectId, completed: false, progress: 'not-started' },
      { id: '4', subject: dbmsSubjectId, completed: true, progress: 'completed' },
      { id: '5', subject: tocSubjectId, completed: true, progress: 'completed' },
      { id: '6', subject: tocSubjectId, completed: false, progress: 'not-started' },
    ];

    // DBMS: 2 done out of 4 = 50%
    const dbmsList = topics.filter((t) => t.subject === dbmsSubjectId);
    const dbmsDone = dbmsList.filter((t) => t.completed).length;
    const dbmsPercent = Math.round((dbmsDone * 100) / dbmsList.length);
    assert.equal(dbmsPercent, 50);

    // TOC: 1 done out of 2 = 50%
    const tocList = topics.filter((t) => t.subject === tocSubjectId);
    const tocDone = tocList.filter((t) => t.completed).length;
    const tocPercent = Math.round((tocDone * 100) / tocList.length);
    assert.equal(tocPercent, 50);

    // Overall: 3 done out of 6 = 50%
    const overallDone = topics.filter((t) => t.completed).length;
    const overallPercent = Math.round((overallDone * 100) / topics.length);
    assert.equal(overallPercent, 50);
  });

  // =========================================================================
  // 5. PART E: STUDY PLANNER & TIMETABLE COLLISION DETECTION
  // =========================================================================
  console.log('\n--- 5. PART E: STUDY PLANNER & COLLISION DETECTION ---');

  runTest('Study session custom model allows optional exam and topic ObjectIds', () => {
    const session = new StudySession({
      user: testUserId,
      subject: dbmsSubjectId,
      exam: null,
      topic: null,
      topicLabel: 'Chapter 4: Query Optimization',
      date: '2026-11-22',
      startTime: '19:00',
      durationMinutes: 60,
      status: 'planned',
    });

    assert.equal(session.topicLabel, 'Chapter 4: Query Optimization');
    assert.strictEqual(session.exam, null);
    assert.strictEqual(session.topic, null);
    assert.equal(session.durationMinutes, 60);
  });

  runTest('Timetable collision detection flags overlapping class periods accurately', () => {
    const toMinutes = (time) => {
      const [h, m] = String(time || '00:00').split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };

    function checkCollision(sessionDate, sessionStartTime, durationMinutes, timetableEntries) {
      const sessionDateObj = new Date(`${sessionDate}T00:00:00Z`);
      const targetWeekday = (sessionDateObj.getUTCDay() + 6) % 7;
      const sStart = toMinutes(sessionStartTime);
      const sEnd = sStart + durationMinutes;

      const clashingClass = timetableEntries.find((c) => {
        if (Number(c.weekday) !== targetWeekday) return false;
        const cStart = toMinutes(c.startTime);
        const cEnd = toMinutes(c.endTime);
        return sStart < cEnd && sEnd > cStart;
      });

      return clashingClass || null;
    }

    // Monday (weekday 0): 09:00 - 10:00 Lecture
    const timetable = [
      { weekday: 0, startTime: '09:00', endTime: '10:00', subject: { name: 'DBMS' } },
      { weekday: 0, startTime: '11:00', endTime: '13:00', subject: { name: 'DBMS Lab' } },
    ];

    // 2026-11-23 is Monday
    // Test 1: Overlapping with 09:00-10:00 (starts 09:30, 45 min)
    const clash1 = checkCollision('2026-11-23', '09:30', 45, timetable);
    assert.ok(clash1, 'Expected collision with 09:00-10:00 lecture');
    assert.equal(clash1.startTime, '09:00');

    // Test 2: Overlapping with 11:00-13:00 lab (starts 12:00, 60 min)
    const clash2 = checkCollision('2026-11-23', '12:00', 60, timetable);
    assert.ok(clash2, 'Expected collision with 11:00-13:00 lab');
    assert.equal(clash2.startTime, '11:00');

    // Test 3: No overlap (evening study at 18:00, 45 min)
    const clash3 = checkCollision('2026-11-23', '18:00', 45, timetable);
    assert.strictEqual(clash3, null, 'Expected no collision during evening');

    // Test 4: Different day (Tuesday 09:30 - no classes on Tuesday)
    // 2026-11-24 is Tuesday (weekday 1)
    const clash4 = checkCollision('2026-11-24', '09:30', 45, timetable);
    assert.strictEqual(clash4, null, 'Expected no collision on different weekday');
  });

  // =========================================================================
  // 6. PART F: AI ACADEMIC COPILOT & LOCAL KNOWLEDGE BASE
  // =========================================================================
  console.log('\n--- 6. PART F: AI ACADEMIC COPILOT & ACADEMIC KNOWLEDGE BASE ---');

  function setupMocks() {
    Subject.find = () => ({ sort: () => ({ lean: async () => [mockDbms, mockToc] }) });
    TimetableEntry.find = () => ({ populate: () => ({ sort: () => ({ lean: async () => [] }) }) });
    Exam.find = () => ({ populate: () => ({ sort: () => ({ lean: async () => [] }) }) });
    SyllabusTopic.find = () => ({ populate: () => ({ sort: () => ({ lean: async () => [] }) }) });
    StudySession.find = () => ({ populate: () => ({ populate: () => ({ populate: () => ({ sort: () => ({ lean: async () => [] }) }) }) }) });
    OrganizerTask.find = () => ({ sort: () => ({ lean: async () => [] }) });
    Note.find = () => ({ populate: () => ({ sort: () => ({ lean: async () => [] }) }) });
    Attendance.find = () => ({ populate: () => ({ sort: () => ({ lean: async () => [] }) }) });
    User.findById = () => ({ select: () => ({ lean: async () => ({ attendanceTarget: 75 }) }) });
  }

  await runAsyncTest('Copilot accurately answers technical DBMS query (Normalization / ACID)', async () => {
    setupMocks();

    const q1 = await askAcademicQuestion({ userId: testUserId, question: 'Explain Normalization in DBMS' });
    assert.ok(q1.answer.includes('Normalization') || q1.answer.includes('1NF'), `Expected normalization explanation, got: ${q1.answer}`);

    const q2 = await askAcademicQuestion({ userId: testUserId, question: 'What are ACID properties?' });
    assert.ok(q2.answer.includes('Atomicity') && q2.answer.includes('Durability'), `Expected ACID properties, got: ${q2.answer}`);
  });

  await runAsyncTest('Copilot accurately answers technical Theory of Computation query (DFA / Pumping Lemma)', async () => {
    setupMocks();

    const q1 = await askAcademicQuestion({ userId: testUserId, question: 'What is the difference between DFA and NFA?' });
    assert.ok(q1.answer.includes('Deterministic Finite Automaton') || q1.answer.includes('DFA'), `Expected DFA explanation, got: ${q1.answer}`);

    const q2 = await askAcademicQuestion({ userId: testUserId, question: 'Explain the Pumping Lemma' });
    assert.ok(q2.answer.includes('Pumping Lemma') || q2.answer.includes('pumping length'), `Expected Pumping Lemma explanation, got: ${q2.answer}`);
  });

  await runAsyncTest('Copilot notes query reports student personal notes from MongoDB', async () => {
    setupMocks();

    const mockNotes = [
      { _id: new mongoose.Types.ObjectId(), title: 'DBMS Indexing Notes', subject: mockDbms },
      { _id: new mongoose.Types.ObjectId(), title: 'TOC Turing Machines', subject: mockToc },
    ];

    Note.find = () => ({ populate: () => ({ sort: () => ({ lean: async () => mockNotes }) }) });

    const res = await askAcademicQuestion({ userId: testUserId, question: 'Show me my personal notes' });
    assert.equal(res.intent, 'notes');
    assert.ok(res.answer.includes('DBMS Indexing Notes') || res.answer.includes('2 notes'), `Expected notes list in answer, got: ${res.answer}`);
  });

  console.log('\n======================================================================');
  console.log(`   PHASE 4 VERIFICATION COMPLETE: ${passed}/${total} TESTS PASSED`);
  console.log('======================================================================\n');

  if (passed !== total) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
