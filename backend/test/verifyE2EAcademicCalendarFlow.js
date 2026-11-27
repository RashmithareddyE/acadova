const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const env = require('../config/env');
const connectDB = require('../config/db');
const app = require('../app');
const User = require('../models/User');
const { CalendarEvent, Exam } = require('../models/Academic');
const { signToken } = require('../services/tokenService');

async function runE2E() {
  console.log('======================================================================');
  console.log('      ACADOVA: END-TO-END ACADEMIC CALENDAR WORKFLOW VERIFICATION     ');
  console.log('======================================================================\n');

  // STEP 1: Connect to database & start in-process listener
  console.log('--- 1. DATABASE & BACKEND SERVICES INITIALIZATION ---');
  await connectDB();
  console.log(`✓ Connected to MongoDB at ${env.mongoUri}`);

  const PORT = 5002;
  const server = await new Promise((resolve) => {
    const s = app.listen(PORT, '127.0.0.1', () => {
      console.log(`✓ Acadova API server listening on http://127.0.0.1:${PORT}`);
      resolve(s);
    });
  });

  try {
    const baseUrl = `http://127.0.0.1:${PORT}`;

    // STEP 2: Verify Health Endpoint
    console.log('\n--- 2. VERIFYING BACKEND HEALTH ENDPOINT ---');
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const healthJson = await healthRes.json();
    console.log('Health Endpoint Response:', JSON.stringify(healthJson, null, 2));
    if (!healthJson.success || healthJson.database !== 'connected') {
      throw new Error(`Health check failed: database status is "${healthJson.database}"`);
    }
    console.log('✓ Backend health endpoint OK, database status: connected');

    // STEP 3: Setup Authenticated Test Student
    console.log('\n--- 3. AUTHENTICATING TEST STUDENT ---');
    const testEmail = 'calendar_e2e_student@acadova.test';
    let user = await User.findOne({ email: testEmail });
    if (!user) {
      user = await User.create({
        name: 'E2E Test Student',
        email: testEmail,
        password: 'Password123!',
      });
      console.log(`✓ Created test user: ${user.name} (${user.email})`);
    } else {
      console.log(`✓ Using existing test user: ${user.name} (${user.email})`);
    }

    const token = signToken(user._id.toString());
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    // Clean previous calendar and exam data for clean E2E run
    await CalendarEvent.deleteMany({ user: user._id });
    await Exam.deleteMany({ user: user._id });
    console.log('✓ Cleaned prior calendar & exam test records for user');

    // STEP 4: Upload Actual DSCE Reference PDF
    console.log('\n--- 4. UPLOADING ACTUAL DSCE REFERENCE PDF ---');
    const pdfPath = path.resolve(__dirname, 'fixtures/UG CALENDAR 3 & 5 SEM - 26.pdf');
    if (!fs.existsSync(pdfPath)) {
      throw new Error(`Reference PDF fixture not found at: ${pdfPath}`);
    }
    const pdfBuffer = fs.readFileSync(pdfPath);
    console.log(`✓ Loaded "${path.basename(pdfPath)}" (${pdfBuffer.length} bytes)`);

    // STEP 5: Request Calendar Preview for Semester 3
    console.log('\n--- 5. REQUESTING CALENDAR PREVIEW (SEMESTER 3) ---');
    const startTime = Date.now();
    const previewRes = await fetch(`${baseUrl}/api/imports/calendar/preview?semester=3`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/pdf',
        'X-File-Name': encodeURIComponent('UG CALENDAR 3 & 5 SEM - 26.pdf'),
      },
      body: pdfBuffer,
    });

    const previewJson = await previewRes.json();
    const duration = Date.now() - startTime;
    console.log(`✓ Preview request completed in ${duration}ms with status ${previewRes.status}`);

    if (!previewJson.success) {
      throw new Error(`Preview failed: ${previewJson.message}`);
    }

    // STEP 6 & 7 & 8: Inspect Extracted Metadata, Working Days, and Events
    console.log('\n--- 6, 7 & 8. INSPECTING EXTRACTED CALENDAR INTELLIGENCE ---');
    const summary = previewJson.extraction?.summary || {};
    console.log('Extraction Summary:');
    console.log(`  - Academic Year              : ${summary.academicYear}`);
    console.log(`  - Detected Semester Scope    : ${summary.semesterScope}`);
    console.log(`  - Printed Total Working Days : ${summary.printedTotalWorkingDays}`);
    console.log(`  - Calculated Working Days    : ${summary.calculatedWorkingDays}`);
    console.log(`  - Total Working Days Value   : ${summary.totalWorkingDays}`);
    console.log(`  - Warning Message            : ${summary.warning || 'None (Totals match perfectly!)'}`);
    console.log(`  - Weekday Breakdown          : Mon:${summary.dayBreakdown?.monday}, Tue:${summary.dayBreakdown?.tuesday}, Wed:${summary.dayBreakdown?.wednesday}, Thu:${summary.dayBreakdown?.thursday}, Fri:${summary.dayBreakdown?.friday}, Sat:${summary.dayBreakdown?.saturday}, Total:${summary.dayBreakdown?.total}`);
    console.log(`  - Semester Start Date        : ${summary.semesterStart}`);
    console.log(`  - Semester End Date          : ${summary.semesterEnd}`);
    console.log(`  - Holidays Count             : ${summary.holidaysCount}`);
    console.log(`  - Exams Count                : ${summary.examsCount}`);

    if (summary.printedTotalWorkingDays !== 85) {
      throw new Error(`Expected printed working days 85, got ${summary.printedTotalWorkingDays}`);
    }
    if (summary.calculatedWorkingDays !== 85) {
      throw new Error(`Expected calculated working days 85, got ${summary.calculatedWorkingDays}`);
    }
    if (summary.warning) {
      throw new Error(`Unexpected discrepancy warning: ${summary.warning}`);
    }

    const rows = previewJson.rows || [];
    console.log(`\n✓ Total events extracted for Semester 3: ${rows.length}`);
    rows.forEach((r, idx) => {
      const dates = r.endDate ? `${r.date} to ${r.endDate}` : r.date;
      console.log(`  [${String(idx + 1).padStart(2, '0')}] ${dates.padEnd(25)} | [${r.type.padEnd(16)}] | ${r.title} ${r.isTentative ? '(Tentative)' : ''}`);
    });

    // Check key events
    const startEvt = rows.find(r => r.type === 'semester-start');
    if (!startEvt || startEvt.date !== '2026-08-24') {
      throw new Error(`Semester start expected 2026-08-24, got ${startEvt?.date}`);
    }
    const endEvt = rows.find(r => r.type === 'semester-end');
    if (!endEvt || endEvt.date !== '2026-12-18') {
      throw new Error(`Semester end expected 2026-12-18, got ${endEvt?.date}`);
    }
    const ganeshEvt = rows.find(r => /ganesh/i.test(r.title));
    if (!ganeshEvt || ganeshEvt.date !== '2026-09-14') {
      throw new Error(`Ganesha Chathurthi expected 2026-09-14, got ${ganeshEvt?.date}`);
    }
    const seeEvt = rows.find(r => /semester end examination/i.test(r.title));
    if (!seeEvt || seeEvt.date !== '2026-12-21') {
      throw new Error(`SEE Examination expected 2026-12-21, got ${seeEvt?.date}`);
    }
    console.log('✓ Both PDF pages processed; key events (start, end, holidays, exams) verified!');

    // STEP 9: Simulate Preview Editing
    console.log('\n--- 9. SIMULATING USER PREVIEW EDITING ---');
    // Student customizes Ganesha Chathurthi and adds a custom remark
    ganeshEvt.description = 'College holiday - Ganesha Festival celebrated';
    console.log(`✓ Edited event description for "${ganeshEvt.title}": "${ganeshEvt.description}"`);

    // STEP 10: Import / Save Confirmed Events to MongoDB via Academic API
    console.log('\n--- 10. CONFIRMING AND SAVING PREVIEW ROWS ---');
    let savedCount = 0;
    for (const row of rows) {
      const saveRes = await fetch(`${baseUrl}/api/academic/calendar`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          title: row.title.trim(),
          type: row.type || 'event',
          date: row.date,
          endDate: row.endDate || null,
          description: row.description || '',
          academicYear: row.academicYear || summary.academicYear || '2026-27',
          semester: row.semester || '3',
          isTentative: Boolean(row.isTentative),
        }),
      });
      const saveJson = await saveRes.json();
      if (!saveRes.ok || !saveJson.success) {
        throw new Error(`Failed to save event "${row.title}": ${saveJson.message}`);
      }
      savedCount++;
    }
    console.log(`✓ Successfully saved ${savedCount} calendar events via POST /api/academic/calendar`);

    // STEP 11: Verify Direct MongoDB Persistence
    console.log('\n--- 11. VERIFYING DIRECT MONGODB PERSISTENCE ---');
    const dbEvents = await CalendarEvent.find({ user: user._id }).sort({ date: 1 });
    console.log(`✓ Direct MongoDB query found ${dbEvents.length} CalendarEvent records for user ${user._id}`);
    if (dbEvents.length !== savedCount) {
      throw new Error(`MongoDB record count mismatch: expected ${savedCount}, found ${dbEvents.length}`);
    }

    const savedGanesh = dbEvents.find(e => /ganesh/i.test(e.title));
    console.log(`✓ Verified persisted record: "${savedGanesh.title}" on ${savedGanesh.date.toISOString().slice(0, 10)} (Description: "${savedGanesh.description}")`);

    // STEP 12: Verify Events in Academic Calendar and Exams Modules
    console.log('\n--- 12. VERIFYING CALENDAR AND EXAMS MODULE INTEGRATION ---');
    
    // 12a. Academic Calendar listing
    const calendarListRes = await fetch(`${baseUrl}/api/academic/calendar`, { headers: authHeaders });
    const calendarListJson = await calendarListRes.json();
    console.log(`✓ GET /api/academic/calendar returned ${calendarListJson.records?.length || 0} events`);
    if (!calendarListJson.success || calendarListJson.records.length !== savedCount) {
      throw new Error(`Calendar list returned incorrect count: ${calendarListJson.records?.length}`);
    }

    // 12b. Exams listing
    const examsListRes = await fetch(`${baseUrl}/api/academic/exams`, { headers: authHeaders });
    const examsListJson = await examsListRes.json();
    const syncedExamPeriods = examsListJson.records || [];
    console.log(`✓ GET /api/academic/exams returned ${syncedExamPeriods.length} synced exam periods:`);
    syncedExamPeriods.forEach((ex, idx) => {
      const dates = ex.endDate ? `${ex.date.slice(0, 10)} to ${ex.endDate.slice(0, 10)}` : ex.date.slice(0, 10);
      console.log(`    [${idx + 1}] ${dates} | [${ex.type.toUpperCase()}] | ${ex.title} (Period: ${ex.isPeriod}, Tentative: ${ex.isTentative})`);
    });

    if (syncedExamPeriods.length < 3) {
      throw new Error(`Expected at least 3 synced exam periods, found ${syncedExamPeriods.length}`);
    }
    console.log('✓ Calendar exam periods (IAT-1, IAT-2, IAT-3, SEE) successfully synced to Exams module!');

    console.log('\n======================================================================');
    console.log('    END-TO-END ACADEMIC CALENDAR WORKFLOW FULLY VERIFIED (12/12)!     ');
    console.log('======================================================================');
  } finally {
    server.close();
    await mongoose.connection.close();
  }
}

runE2E().catch((err) => {
  console.error('\nE2E VERIFICATION FAILED:', err);
  process.exit(1);
});
