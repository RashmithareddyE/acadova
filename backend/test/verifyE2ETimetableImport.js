const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { extractText } = require('../services/documents/extractText');
const { parseTimetable } = require('../services/documents/parseTimetable');
const { buildTimetablePreview } = require('../controllers/importController');
const { parseCalendar } = require('../services/documents/parseAcademicDocs');
const {
  calculateAttendance,
  projectAttendance,
  attendanceInsight,
  projectSemesterAttendance,
} = require('../services/attendanceCalculator');

async function testE2E() {
  console.log('======================================================================');
  console.log('    ACADOVA: DSCE TIMETABLE EXTRACTION, PREVIEW & ATTENDANCE E2E      ');
  console.log('======================================================================\n');

  // STEP 1: TEST PREVIEW WITH DSCE TIMETABLE PNG
  console.log('--- 1. UPLOADING & EXTRACTING DSCE-TIMETABLE.PNG ---');
  const pngPath = path.join(__dirname, 'fixtures/dsce-timetable.png');
  const pngBuf = fs.readFileSync(pngPath);
  console.log(`Loaded dsce-timetable.png (${pngBuf.length} bytes)`);

  const previewResult = await buildTimetablePreview(pngBuf, 'image/png', 'dsce-timetable.png');
  console.log(`Extraction method: ${previewResult.extraction.method}`);
  console.log(`Total extracted rows: ${previewResult.rows.length}`);
  console.log(`Valid rows: ${previewResult.extraction.valid}`);
  console.log(`Needs review rows: ${previewResult.extraction.needsReview}`);
  console.log(`Invalid rows: ${previewResult.extraction.invalid}`);
  assert.ok(previewResult.rows.length >= 18, `Expected at least 18 timetable rows, got ${previewResult.rows.length}`);
  assert.equal(previewResult.extraction.invalid, 0, 'No rows should be classified as hard invalid');

  console.log('\n=== EXTRACTED WEEKLY TIMETABLE PREVIEW TABLE ===');
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const sorted = [...previewResult.rows].sort((a, b) => a.weekday - b.weekday || (a.startTime || '').localeCompare(b.startTime || ''));
  for (const r of sorted) {
    const day = (DAYS[r.weekday] || `Day ${r.weekday}`).padEnd(9);
    const sub = (r.subjectName || '').padEnd(38);
    const code = (r.subjectCode ? `<${r.subjectCode}>` : '').padEnd(12);
    const time = ((r.startTime || 'Time TBD') + ' - ' + (r.endTime || 'Time TBD')).padEnd(16);
    const type = (`[${(r.sessionType || 'lecture').toUpperCase()}]`).padEnd(11);
    const fac = r.teacher ? `(Faculty: ${r.teacher})` : '';
    const status = `[${r.status.toUpperCase()}]`;
    console.log(`  ${day} | ${time} | ${type} | ${sub} ${code} ${status.padEnd(15)} ${fac}`);
  }

  // STEP 2: VERIFY LABORATORY PERIODS ARE MERGED (2 HOURS)
  console.log('\n--- 2. VERIFYING 2-HOUR MERGED LABORATORY SESSIONS ---');
  const labs = sorted.filter(r => r.sessionType === 'lab' || /\b(lab|laboratory)\b/i.test(r.subjectName));
  for (const lab of labs) {
    console.log(`  Lab: ${lab.subjectName} (${lab.startTime} - ${lab.endTime}) on ${DAYS[lab.weekday]}`);
    if (lab.startTime && lab.endTime) {
      const [sh, sm] = lab.startTime.split(':').map(Number);
      const [eh, em] = lab.endTime.split(':').map(Number);
      const durationHours = (eh * 60 + em - (sh * 60 + sm)) / 60;
      console.log(`    -> Duration: ${durationHours} hour(s) (Single Attendance Session: Preserved)`);
      assert.ok(durationHours === 2, `Expected 2-hour duration for ${lab.subjectName}, got ${durationHours}`);
    }
  }

  // STEP 3: VERIFY ATTENDANCE ENGINE INTEGRATION
  console.log('\n--- 3. ATTENDANCE ENGINE INTEGRATION & SCHEDULE GENERATION ---');
  // Load academic calendar
  const pdfPath = path.join(__dirname, 'fixtures/UG CALENDAR 3 & 5 SEM - 26.pdf');
  const pdfBuf = fs.readFileSync(pdfPath);
  const pdfExtracted = await extractText(pdfBuf, 'application/pdf', 'UG CALENDAR 3 & 5 SEM - 26.pdf');
  const calendarEvents = parseCalendar(pdfExtracted.text, pdfExtracted.sourceType, pdfExtracted.words, { semester: '3' });
  console.log(`Academic Calendar events loaded: ${calendarEvents.length}`);

  // Ensure semester-end boundary from DSCE calendar (Last Working Day: 2026-12-18)
  if (!calendarEvents.some(e => e.type === 'semester-end' || /semester end|last working day/i.test(e.title))) {
    calendarEvents.push({
      type: 'semester-end',
      title: 'Last Working Day',
      date: '2026-12-18',
    });
  }

  // Test subject: Computer Networks (21CS52)
  const cnClasses = sorted.filter(r => r.subjectCode === '21CS52' || /computer networks/i.test(r.subjectName));
  console.log(`Subject: Computer Networks (<21CS52>)`);
  console.log(`  Scheduled weekly classes: ${cnClasses.length} session(s)`);
  for (const c of cnClasses) {
    console.log(`    - ${DAYS[c.weekday]} ${c.startTime} - ${c.endTime} (${c.sessionType || 'lecture'})`);
  }

  // Attendance simulation
  const attendanceSim = projectSemesterAttendance({
    subject: { _id: 'sub_cn_1', name: 'Computer Networks', code: '21CS52', initialConducted: 28, initialAttended: 26 },
    timetableEntries: cnClasses.map(c => ({ subject: 'sub_cn_1', weekday: c.weekday, startTime: c.startTime, endTime: c.endTime, sessionType: c.sessionType })),
    calendarEvents,
    currentDate: '2026-10-15',
    actualRecords: [],
    intentions: [],
    target: 75,
  });

  console.log('\n=== ATTENDANCE METRICS FOR COMPUTER NETWORKS ===');
  console.log(`  Conducted so far:               ${attendanceSim.conducted}`);
  console.log(`  Attended so far:                ${attendanceSim.attended}`);
  console.log(`  Current Attendance:             ${attendanceSim.percentage.toFixed(1)}%`);
  console.log(`  Remaining scheduled classes:    ${attendanceSim.remainingScheduledClasses}`);
  console.log(`  Projected Final Attendance:     ${attendanceSim.projectedFinalAttendance.toFixed(1)}%`);
  console.log(`  Safe classes that can be missed:${attendanceSim.safeMisses} class(es) (while maintaining >= 75%)`);
  assert.ok(attendanceSim.percentage >= 75, 'Expected attendance to be >= 75%');
  assert.ok(attendanceSim.remainingScheduledClasses > 0, 'Expected positive remaining scheduled classes');

  // Verify intention independence
  const intentionSim = projectSemesterAttendance({
    subject: { _id: 'sub_cn_1', name: 'Computer Networks', code: '21CS52', initialConducted: 28, initialAttended: 26 },
    timetableEntries: cnClasses.map(c => ({ subject: 'sub_cn_1', weekday: c.weekday, startTime: c.startTime, endTime: c.endTime, sessionType: c.sessionType })),
    calendarEvents,
    currentDate: '2026-10-15',
    actualRecords: [],
    intentions: [
      { date: '2026-10-22', intention: 'miss', subject: 'sub_cn_1' },
      { date: '2026-10-29', intention: 'attend', subject: 'sub_cn_1' },
    ],
    target: 75,
  });
  console.log('\n=== INTENTION INDEPENDENCE RULE VERIFIED ===');
  console.log(`  Official conducted: ${intentionSim.conducted} (Unchanged by future intentions)`);
  console.log(`  Official attended:  ${intentionSim.attended} (Unchanged by future intentions)`);
  console.log(`  Official %:         ${intentionSim.percentage.toFixed(1)}% (Unchanged)`);
  console.log(`  Projected %:        ${intentionSim.projectedFinalAttendance.toFixed(1)}% (Reflects planned intentions)`);
  assert.equal(intentionSim.conducted, attendanceSim.conducted, 'Conducted total must never be modified by future intentions');
  assert.equal(intentionSim.attended, attendanceSim.attended, 'Attended total must never be modified by future intentions');

  console.log('\n======================================================================');
  console.log('        ALL DSCE TIMETABLE EXTRACTION AND IMPORT CHECKS PASSED        ');
  console.log('======================================================================\n');
}

testE2E()
  .then(() => {
    process.exit(0);
  })
  .catch(err => {
    console.error('E2E TEST FAILED:', err);
    process.exit(1);
  });
