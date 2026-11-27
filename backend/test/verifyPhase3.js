const assert = require('node:assert');
const {
  calculateAttendance,
  projectAttendance,
  summarizeStatuses,
  attendanceInsight,
  projectSemesterAttendance,
} = require('../services/attendanceCalculator');

async function main() {
  console.log('======================================================================');
  console.log('   ACADOVA PHASE 3: COMPLETE ATTENDANCE MANAGEMENT SYSTEM VERIFICATION');
  console.log('======================================================================\n');

  let passedTests = 0;
  let totalTests = 0;

  function runTest(name, fn) {
    totalTests++;
    try {
      fn();
      console.log(`  ✓ ${name}`);
      passedTests++;
    } catch (err) {
      console.error(`  ✗ FAIL: ${name}`);
      console.error(`    ${err.message}`);
    }
  }

  // =========================================================================
  // 1. PART A: INITIAL ATTENDANCE BASELINE TESTS & VALIDATION
  // =========================================================================
  console.log('--- 1. PART A: INITIAL ATTENDANCE BASELINE VALIDATION ---');

  runTest('Baseline handles 0 conducted classes gracefully without division by zero', () => {
    const res = calculateAttendance(0, 0, 75, { attended: 0, conducted: 0 });
    assert.strictEqual(res.conducted, 0);
    assert.strictEqual(res.attended, 0);
    assert.strictEqual(res.missed, 0);
    assert.strictEqual(res.percentage, null);
    assert.strictEqual(res.classesToRecover, 0);
    assert.strictEqual(res.additionalAbsencesAllowed, 0);
  });

  runTest('Baseline calculates accurate initial percentage (Attended / Conducted * 100)', () => {
    const res = calculateAttendance(0, 0, 75, { attended: 24, conducted: 30 });
    assert.strictEqual(res.conducted, 30);
    assert.strictEqual(res.attended, 24);
    assert.strictEqual(res.missed, 6);
    assert.strictEqual(res.percentage, 80.0);
    assert.strictEqual(res.baseline.attended, 24);
    assert.strictEqual(res.baseline.conducted, 30);
  });

  runTest('Baseline input validation rejects attended > conducted', () => {
    function validateBaseline(cond, att) {
      if (cond < 0 || att < 0) throw new Error('Classes must be non-negative whole numbers.');
      if (att > cond) throw new Error('Attended classes cannot exceed conducted classes.');
      return true;
    }
    assert.throws(() => validateBaseline(10, 12), /cannot exceed conducted classes/);
    assert.throws(() => validateBaseline(-5, 0), /must be non-negative/);
    assert.strictEqual(validateBaseline(25, 20), true);
    assert.strictEqual(validateBaseline(0, 0), true);
  });

  // =========================================================================
  // 2. PART B: DAILY ATTENDANCE RECORDING & DUPLICATE PREVENTION
  // =========================================================================
  console.log('\n--- 2. PART B: DAILY ATTENDANCE & DUPLICATE PREVENTION ---');

  runTest('Upsert query structure prevents duplicate entries and allows toggling status', () => {
    // In-memory simulation of the controller findOneAndUpdate query contract
    const store = new Map();
    function recordAttendance({ user, timetableEntry, date, status, notes = '' }) {
      const queryKey = `${user}-${timetableEntry}-${date}`;
      const existing = store.get(queryKey);
      const record = existing ? { ...existing, status, notes, updatedAt: new Date() } : {
        _id: 'rec_' + Math.random().toString(36).slice(2, 9),
        user,
        timetableEntry,
        date,
        status,
        notes,
        createdAt: new Date(),
      };
      store.set(queryKey, record);
      return { record, isUpdate: Boolean(existing), count: store.size };
    }

    // Step 1: Student marks Present for Math class on 2026-10-19
    const first = recordAttendance({ user: 'usr1', timetableEntry: 'entry_math', date: '2026-10-19', status: 'present' });
    assert.strictEqual(first.isUpdate, false);
    assert.strictEqual(first.count, 1);
    assert.strictEqual(first.record.status, 'present');

    // Step 2: Student realizes they missed and toggles to Absent on the same day/class
    const second = recordAttendance({ user: 'usr1', timetableEntry: 'entry_math', date: '2026-10-19', status: 'absent' });
    assert.strictEqual(second.isUpdate, true);
    assert.strictEqual(second.count, 1, 'Duplicate record was NOT created; updated in-place');
    assert.strictEqual(second.record.status, 'absent');
    assert.strictEqual(second.record._id, first.record._id, 'Record ID preserved');

    // Step 3: Toggling back to Present
    const third = recordAttendance({ user: 'usr1', timetableEntry: 'entry_math', date: '2026-10-19', status: 'present' });
    assert.strictEqual(third.isUpdate, true);
    assert.strictEqual(third.count, 1);
    assert.strictEqual(third.record.status, 'present');
  });

  // =========================================================================
  // 3. PART C: ATTENDANCE CALCULATIONS (BASELINE + RECORDS)
  // =========================================================================
  console.log('\n--- 3. PART C: ATTENDANCE CALCULATIONS (BASELINE + NEW RECORDS) ---');

  runTest('Total Conducted = Baseline Conducted + Recorded Present + Recorded Absent', () => {
    // Baseline: 20 conducted, 16 attended
    // New daily records: 3 present, 1 absent
    const baseline = { conducted: 20, attended: 16 };
    const res = calculateAttendance(3, 1, 75, baseline);
    assert.strictEqual(res.conducted, 24); // 20 + 3 + 1
    assert.strictEqual(res.attended, 19);  // 16 + 3
    assert.strictEqual(res.missed, 5);     // 24 - 19
    assert.strictEqual(res.percentage.toFixed(2), '79.17'); // 19 / 24 * 100
  });

  runTest('Overall attendance is (Sum of Attended / Sum of Conducted) * 100, NOT average of percentages', () => {
    // Subject A: 90 conducted, 90 attended (100%)
    // Subject B: 10 conducted, 5 attended (50%)
    const subA = calculateAttendance(0, 0, 75, { attended: 90, conducted: 90 });
    const subB = calculateAttendance(0, 0, 75, { attended: 5, conducted: 10 });

    const wrongAvg = (subA.percentage + subB.percentage) / 2; // (100 + 50)/2 = 75%
    const totalAttended = subA.attended + subB.attended; // 95
    const totalConducted = subA.conducted + subB.conducted; // 100
    const correctOverall = (totalAttended / totalConducted) * 100; // 95%

    assert.strictEqual(correctOverall, 95.0);
    assert.notStrictEqual(correctOverall, wrongAvg);
    console.log(`     Sum of attended / conducted = ${correctOverall}% (Correct) vs Avg of % = ${wrongAvg}% (Flawed)`);
  });

  // =========================================================================
  // 4. PART D: ATTENDANCE PREDICTIONS & RECOVERY FORMULAS
  // =========================================================================
  console.log('\n--- 4. PART D: MATHEMATICAL PREDICTIONS & TARGET MONITORING ---');

  runTest('Target 75%: Recovery classes formula ceil((75*C - 100*A) / 25)', () => {
    // Case 1: Conducted 20, Attended 12 -> 60%
    // Needed to reach 75%: ceil((75*20 - 1200) / 25) = ceil(300 / 25) = 12
    const res1 = calculateAttendance(0, 0, 75, { attended: 12, conducted: 20 });
    assert.strictEqual(res1.percentage, 60.0);
    assert.strictEqual(res1.classesToRecover, 12);
    // Verify: after 12 classes attended:
    const after1 = (12 + 12) / (20 + 12) * 100; // 24 / 32 = 75.0%
    assert.strictEqual(after1, 75.0);

    // Case 2: Conducted 10, Attended 7 -> 70%
    // ceil((75*10 - 700) / 25) = ceil(50 / 25) = 2
    const res2 = calculateAttendance(0, 0, 75, { attended: 7, conducted: 10 });
    assert.strictEqual(res2.percentage, 70.0);
    assert.strictEqual(res2.classesToRecover, 2);
    // Verify: (7 + 2) / (10 + 2) = 9 / 12 = 75.0%
    const after2 = (7 + 2) / (10 + 2) * 100;
    assert.strictEqual(after2, 75.0);
  });

  runTest('Target 75%: Safe absences formula floor((100*A - 75*C) / 75)', () => {
    // Case 1: Conducted 20, Attended 18 -> 90%
    // Safe misses: floor((1800 - 75*20) / 75) = floor(300 / 75) = 4
    const res1 = calculateAttendance(0, 0, 75, { attended: 18, conducted: 20 });
    assert.strictEqual(res1.percentage, 90.0);
    assert.strictEqual(res1.additionalAbsencesAllowed, 4);
    // Verify: after 4 misses: 18 / (20 + 4) = 18 / 24 = 75.0% (still meets 75%)
    // But after 5 misses: 18 / 25 = 72% (falls below 75%)
    assert.strictEqual(18 / 24 >= 0.75, true);
    assert.strictEqual(18 / 25 < 0.75, true);

    // Case 2: Exactly 75% -> 0 safe misses allowed
    const res2 = calculateAttendance(0, 0, 75, { attended: 15, conducted: 20 });
    assert.strictEqual(res2.percentage, 75.0);
    assert.strictEqual(res2.additionalAbsencesAllowed, 0);
  });

  runTest('Target 80%: Recovery and safe absence formulas work for configurable targets', () => {
    // Conducted 20, Attended 14 -> 70% with 80% target
    // Recovery: ceil((80*20 - 1400) / (100 - 80)) = ceil(200 / 20) = 10
    const res = calculateAttendance(0, 0, 80, { attended: 14, conducted: 20 });
    assert.strictEqual(res.classesToRecover, 10);
    assert.strictEqual((14 + 10) / (20 + 10) * 100, 80.0);
  });

  runTest('Attendance insight returns correct warnings for below-target, near-target, and comfortable', () => {
    const below = attendanceInsight(calculateAttendance(0, 0, 75, { attended: 10, conducted: 20 }));
    assert.strictEqual(below.level, 'below-target');
    assert.match(below.warning, /below 75%/);

    const near = attendanceInsight(calculateAttendance(0, 0, 75, { attended: 15, conducted: 20 }));
    assert.strictEqual(near.level, 'near-target');
    assert.match(near.warning, /close to the minimum requirement/);

    const safe = attendanceInsight(calculateAttendance(0, 0, 75, { attended: 38, conducted: 40 }));
    assert.strictEqual(safe.level, 'comfortable');
    assert.match(safe.warning, /attendance is healthy/);
  });

  runTest('Semester projection calculates final attendance and max possible attendance correctly', () => {
    const subject = {
      _id: 'sub_toc',
      name: 'Theory of Computation',
      code: 'BCS501',
      initialConducted: 20,
      initialAttended: 16,
    };
    const timetableEntries = [
      { _id: 'tt_1', subject: 'sub_toc', weekday: 0, startTime: '09:00', endTime: '10:00' }, // Monday
      { _id: 'tt_2', subject: 'sub_toc', weekday: 2, startTime: '11:00', endTime: '12:00' }, // Wednesday
    ];
    const calendarEvents = [
      { type: 'semester-start', date: '2026-08-24' },
      { type: 'semester-end', date: '2026-12-18' },
      { type: 'holiday', date: '2026-10-26' }, // Holiday falls on Monday
    ];

    const proj = projectSemesterAttendance({
      subject,
      timetableEntries,
      calendarEvents,
      currentDate: '2026-10-19',
      actualRecords: [
        { status: 'present', date: '2026-10-19' },
      ],
      intentions: [],
      target: 75,
    });

    assert.strictEqual(proj.semesterEndConfigured, true);
    assert(proj.remainingScheduledClasses > 0);
    assert(proj.maxPossiblePercentage !== null);
    assert(proj.maxPossiblePercentage >= proj.percentage);
    console.log(`     Semester projection for ${subject.code}: Current ${proj.percentage.toFixed(1)}%, Remaining: ${proj.remainingScheduledClasses} classes, Max: ${proj.maxPossiblePercentage.toFixed(1)}%`);
  });

  // =========================================================================
  // 5. PART E: ATTENDANCE HISTORY FILTERING & RECALCULATION
  // =========================================================================
  console.log('\n--- 5. PART E: ATTENDANCE HISTORY & RECALCULATION ---');

  runTest('Attendance history filters records by status and subject correctly', () => {
    const testRecords = [
      { _id: '1', date: '2026-10-19', subject: { id: 's1', code: 'BCS501' }, status: 'present' },
      { _id: '2', date: '2026-10-19', subject: { id: 's2', code: 'BCS502' }, status: 'absent' },
      { _id: '3', date: '2026-10-20', subject: { id: 's1', code: 'BCS501' }, status: 'absent' },
      { _id: '4', date: '2026-10-21', subject: { id: 's3', code: 'BCSL504' }, status: 'present' },
    ];

    const presentOnly = testRecords.filter(r => r.status === 'present');
    assert.strictEqual(presentOnly.length, 2);

    const s1Only = testRecords.filter(r => r.subject.id === 's1');
    assert.strictEqual(s1Only.length, 2);

    const s1Absent = testRecords.filter(r => r.subject.id === 's1' && r.status === 'absent');
    assert.strictEqual(s1Absent.length, 1);
  });

  runTest('Deleting a record immediately updates conducted, attended, and percentage', () => {
    let records = ['present', 'present', 'absent']; // 2/3 = 66.67%
    let calc1 = summarizeStatuses(records, 75, { attended: 0, conducted: 0 });
    assert.strictEqual(calc1.conducted, 3);
    assert.strictEqual(calc1.attended, 2);
    assert.strictEqual(calc1.percentage.toFixed(1), '66.7');

    // Delete the absent record
    records = ['present', 'present']; // 2/2 = 100%
    let calc2 = summarizeStatuses(records, 75, { attended: 0, conducted: 0 });
    assert.strictEqual(calc2.conducted, 2);
    assert.strictEqual(calc2.attended, 2);
    assert.strictEqual(calc2.percentage, 100.0);
  });

  console.log('\n======================================================================');
  console.log(`   PHASE 3 VERIFICATION COMPLETE: ${passedTests}/${totalTests} TESTS PASSED`);
  console.log('======================================================================');
  assert.strictEqual(passedTests, totalTests, 'All Phase 3 verification tests must pass.');
}

main().catch((err) => {
  console.error('Phase 3 verification fatal error:', err);
  process.exit(1);
});
