const test = require('node:test');
const assert = require('node:assert/strict');
const {
  extractOfficialWorkingDays,
  calculateWorkingDays,
  parseCalendar,
} = require('../services/documents/parseAcademicDocs');
const { errorHandler } = require('../middleware/errorHandler');

test('extractOfficialWorkingDays correctly distinguishes weekday breakdown from grand total', () => {
  // 1. Tabular layout (like DSCE scanned PDF)
  const scannedSnippet = `
    17 DEC **14 ***15 *¥*16 **17
    Total number of working
    Days 14 15 16 17 15 8 85
    Note: Dec 21 2026 Onwards — Semester End Examinations
  `;
  const result1 = extractOfficialWorkingDays(scannedSnippet);
  assert.equal(result1.printedTotalWorkingDays, 85, 'Grand total 85 should be extracted, not 14');
  assert.ok(result1.dayBreakdown, 'Day breakdown should be extracted');
  assert.equal(result1.dayBreakdown.monday, 14);
  assert.equal(result1.dayBreakdown.tuesday, 15);
  assert.equal(result1.dayBreakdown.wednesday, 16);
  assert.equal(result1.dayBreakdown.thursday, 17);
  assert.equal(result1.dayBreakdown.friday, 15);
  assert.equal(result1.dayBreakdown.saturday, 8);
  assert.equal(result1.dayBreakdown.total, 85);

  // 2. Explicit text layout with different total (e.g. 90 days for another semester)
  const textSnippet1 = `
    CALENDAR OF EVENTS 2026-27
    TOTAL WORKING DAYS: 90 DAYS
    Commencement of classes: 10.08.2026
  `;
  const result2 = extractOfficialWorkingDays(textSnippet1);
  assert.equal(result2.printedTotalWorkingDays, 90, 'Extracted 90 without hardcoding 85');

  // 3. Labeled weekday format
  const textSnippet2 = `
    Total working days: Mon: 16, Tue: 16, Wed: 17, Thu: 17, Fri: 16, Sat: 0
  `;
  const result3 = extractOfficialWorkingDays(textSnippet2);
  assert.equal(result3.printedTotalWorkingDays, 82);
  assert.equal(result3.dayBreakdown.monday, 16);
  assert.equal(result3.dayBreakdown.saturday, 0);
});

test('calculateWorkingDays handles multi-day holiday ranges and Saturday holiday rules accurately', () => {
  // Multi-day holiday expansion
  // Monday 2026-10-19 to Wednesday 2026-10-21 (3 weekdays: Mon, Tue, Wed)
  const holidays = [
    { date: '2026-10-19', endDate: '2026-10-21', title: 'Dasara Break' },
  ];
  // 1 week: Monday Oct 19 to Friday Oct 23 -> 5 weekdays total, minus 3 holiday days = 2 working days
  const weekDays = calculateWorkingDays('2026-10-19', '2026-10-23', holidays, []);
  assert.equal(weekDays, 2, 'Multi-day holiday should exclude all 3 days (19, 20, 21), leaving 2 working days (22, 23)');

  // DSCE semester test: Aug 24 to Dec 18 (17 weeks, 85 working days)
  const dsceHolidays = [
    { date: '2026-08-26', title: 'Id-Milad, Holiday' },
    { date: '2026-09-05', title: 'First Saturday, Holiday' },
    { date: '2026-09-14', title: 'Ganesha Chathurthi, Holiday' },
    { date: '2026-09-19', title: 'Third Saturday, Holiday' },
    { date: '2026-10-02', title: 'Gandhi Jayanthi, Holiday' },
    { date: '2026-10-03', title: 'First Saturday, Holiday' },
    { date: '2026-10-10', title: 'Mahalaya Amavasya, Holiday' },
    { date: '2026-10-17', title: 'Third Saturday, Holiday' },
    { date: '2026-10-19', title: 'Ayudha Pooja, Holiday' },
    { date: '2026-10-20', title: 'Vijayadashami, Holiday' },
    { date: '2026-10-26', title: 'Valmiki Jayanthi, Holiday' },
    { date: '2026-11-07', title: 'First Saturday, Holiday' },
    { date: '2026-11-12', title: 'Balipadyami / Deepavali, Holiday' },
    { date: '2026-11-21', title: 'Third Saturday, Holiday' },
    { date: '2026-11-27', title: 'Kanakadasa Jayanthi, Holiday' },
    { date: '2026-12-05', title: 'First Saturday, Holiday' },
  ];
  const dsceWorkingSats = [{ date: '2026-08-29', title: 'Working Saturday' }];
  const total = calculateWorkingDays('2026-08-24', '2026-12-18', dsceHolidays, dsceWorkingSats);
  assert.equal(total, 85, 'Calculated working days should equal exactly 85');
});

test('parseCalendar parses dates with em-dashes and handles grid row remarks without mangling', () => {
  const text = `
    AUGUST 2026
    24.08.2026 Commencement of classes
    14 — Ganesha Chathurthi, Holiday
    2nd — Gandhi Jayanthi, Holiday
    19.10.2026 to 21.10.2026 Dasara Break, Holiday
    18.12.2026 Last Working Day
  `;
  const rows = parseCalendar(text);
  const ganesh = rows.find((r) => /ganesh/i.test(r.title));
  assert.ok(ganesh, 'Ganesha Chathurthi with em-dash was recognized');
  assert.equal(ganesh.type, 'holiday');

  const gandhi = rows.find((r) => /gandhi/i.test(r.title));
  assert.ok(gandhi, 'Gandhi Jayanthi with em-dash was recognized');
  assert.equal(gandhi.type, 'holiday');
});

test('errorHandler returns safe 503 response on database buffering timeout', () => {
  const fakeReq = { method: 'POST', originalUrl: '/api/academic/calendar' };
  let statusCode = 0;
  let responseBody = null;
  const fakeRes = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };
  const dbError = new Error('Operation `calendarEvent.insertOne()` buffering timed out after 10000ms');
  dbError.name = 'MongooseError';

  errorHandler(dbError, fakeReq, fakeRes, () => {});
  assert.equal(statusCode, 503, 'Should respond with 503 Service Unavailable');
  assert.equal(responseBody.success, false);
  assert.match(responseBody.message, /database service is temporarily unavailable/i);
});
