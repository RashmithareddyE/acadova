const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { extractText, shutdownOcrWorker } = require('../services/documents/extractText');
const {
  parseCalendar,
  extractCalendarMetadata,
  calculateWorkingDays,
  extractOfficialWorkingDays,
} = require('../services/documents/parseAcademicDocs');

const fixturePath = path.join(__dirname, 'fixtures', 'UG CALENDAR 3 & 5 SEM - 26.pdf');

test.after(async () => {
  await shutdownOcrWorker();
});

test('Universal Calendar Engine extracts scanned PDF dynamically', async () => {
  const buf = fs.readFileSync(fixturePath);
  const extracted = await extractText(buf, 'application/pdf', 'UG CALENDAR 3 & 5 SEM - 26.pdf');

  assert.ok(extracted.text.length > 500, 'OCR text extracted from scanned PDF');

  // 1. Dynamic metadata
  const metadata = extractCalendarMetadata(extracted.text);
  assert.equal(metadata.academicYear, '2026-27');
  assert.equal(metadata.startYear, 2026);
  assert.equal(metadata.endYear, 2027);
  assert.equal(metadata.isEvenSemester, false);

  // 2. Parse all events
  const rows = parseCalendar(extracted.text, extracted.sourceType, extracted.words, { semester: 'all' });
  assert.ok(rows.length >= 20, `Expected at least 20 events, got ${rows.length}`);

  // Semester Start & End
  const startEvent = rows.find(r => r.type === 'semester-start');
  assert.ok(startEvent, 'Found semester-start event');
  assert.equal(startEvent.date, '2026-08-24');

  const endEvent = rows.find(r => r.type === 'semester-end');
  assert.ok(endEvent, 'Found semester-end event');
  assert.equal(endEvent.date, '2026-12-18');

  // Holidays
  const holidays = rows.filter(r => r.type === 'holiday');
  assert.ok(holidays.length >= 10, 'Recognized college and public holidays');
  assert.ok(holidays.some(h => /gandhi/i.test(h.title) && h.date === '2026-10-02'));
  assert.ok(holidays.some(h => /ganesh/i.test(h.title) && h.date === '2026-09-14'), 'Recognized Ganesha Chathurthi');
  assert.ok(holidays.some(h => /deepavali|balipadyami/i.test(h.title) && h.date === '2026-11-12'));

  // Assessments & Tentative Exam
  const exams = rows.filter(r => r.type === 'exam');
  assert.ok(exams.some(e => /iat-1/i.test(e.title) && e.date === '2026-09-28'));
  assert.ok(exams.some(e => /iat-2/i.test(e.title) && e.date === '2026-10-31'));
  assert.ok(exams.some(e => /iat-3|assessment test 3/i.test(e.title) && e.date === '2026-12-08'));

  const seeExam = rows.find(r => /semester end examination/i.test(r.title));
  assert.ok(seeExam, 'SEE exam recognized');
  assert.equal(seeExam.date, '2026-12-21');
  assert.equal(seeExam.isTentative, true);

  // 3. Semester filtering
  const sem3Rows = parseCalendar(extracted.text, extracted.sourceType, extracted.words, { semester: '3' });
  assert.ok(!sem3Rows.some(r => /5th\s*sem/i.test(r.title)), 'Semester 3 excludes 5th Sem events');

  const sem5Rows = parseCalendar(extracted.text, extracted.sourceType, extracted.words, { semester: '5' });
  assert.ok(!sem5Rows.some(r => /3rd|39\s*sem/i.test(r.title)), 'Semester 5 excludes 3rd Sem events');

  // 4. Official printed working days extraction
  const officialDays = extractOfficialWorkingDays(extracted.text);
  assert.equal(officialDays.printedTotalWorkingDays, 85, 'Official printed total working days should be 85, not 14');
  assert.ok(officialDays.dayBreakdown, 'Day breakdown should be present');
  assert.equal(officialDays.dayBreakdown.monday, 14, 'Monday breakdown should be 14');
  assert.equal(officialDays.dayBreakdown.saturday, 8, 'Saturday breakdown should be 8');

  // 5. Working Days Calculation
  const workingSats = rows.filter(r => r.type === 'working-saturday');
  const workingDays = calculateWorkingDays(startEvent.date, endEvent.date, holidays, workingSats);
  assert.equal(workingDays, 85, `Calculated working days (${workingDays}) matches official printed total (85)`);
});
