const { attendanceInsight, summarizeStatuses, projectAttendance } = require('./attendanceCalculator');

function buildTodayDashboard({ date, weekday, target, entries, holiday, exams, subjects, records, classRecords, intentions, hasTimetable = true, specialDayEvent = null }) {
  const summaries = subjects.map((subject) => {
    const baseline = {
      attended: subject.initialAttended || 0,
      conducted: subject.initialConducted || 0,
    };
    let subRecords = records.filter((record) => (record.subject?._id || record.subject)?.toString() === (subject._id || subject.id)?.toString());
    if (subject.attendanceCountedThrough) {
      subRecords = subRecords.filter((record) => record.date && record.date > subject.attendanceCountedThrough);
    }
    const actual = summarizeStatuses(
      subRecords.map((record) => record.status),
      target,
      baseline
    );
    return {
      subject: { id: subject._id || subject.id, name: subject.name, code: subject.code },
      ...actual,
      ...attendanceInsight(actual),
    };
  });
  const summaryBySubject = new Map(summaries.map((summary) => [String(summary.subject.id), summary]));

  // Helper to get class slot signature for grouping/deduplicating
  const classKeyForEntry = (entry) => {
    const subId = String(entry.subject?._id || entry.subject?.id || entry.subject || '');
    return `${subId}|${entry.startTime || ''}|${entry.endTime || ''}`;
  };

  // Deduplicate entries by subject ID + startTime + endTime
  const seenClassKeys = new Set();
  const validEntries = entries.filter((entry) => {
    if (!entry.subject) return false;
    if (entry.isBreakPeriod || entry.sessionType === 'break') return false;
    const key = classKeyForEntry(entry);
    if (seenClassKeys.has(key)) return false;
    seenClassKeys.add(key);
    return true;
  });

  // Count how many classes for each subject exist today among valid entries
  const classCountBySubject = new Map();
  for (const entry of validEntries) {
    const subId = String(entry.subject?._id || entry.subject?.id || entry.subject || '');
    classCountBySubject.set(subId, (classCountBySubject.get(subId) || 0) + 1);
  }

  // Pre-build map of slotKey -> Set of all candidate entry IDs (handles duplicate DB entries for same slot)
  const entryIdsBySlot = new Map();
  for (const entry of entries) {
    const key = classKeyForEntry(entry);
    if (!entryIdsBySlot.has(key)) entryIdsBySlot.set(key, new Set());
    entryIdsBySlot.get(key).add(String(entry._id || entry.id));
  }

  // Helper to find matching attendance record for a scheduled class
  const matchedRecordIds = new Set();
  function findRecordForClass(entry) {
    const key = classKeyForEntry(entry);
    const candidateIds = entryIdsBySlot.get(key) || new Set([String(entry._id || entry.id)]);
    const subId = String(entry.subject?._id || entry.subject?.id || entry.subject || '');

    // Priority 1: Match by exact timetableEntry ID (including duplicate entries of same slot)
    for (const rec of classRecords) {
      const recEntryId = rec.timetableEntry ? String(rec.timetableEntry._id || rec.timetableEntry) : null;
      if (recEntryId && candidateIds.has(recEntryId)) {
        matchedRecordIds.add(String(rec._id || rec.id));
        return rec;
      }
    }

    // Priority 2: Fallback to subject-level record on this date ONLY IF this subject has exactly 1 class today
    // (Requirement 6: Do not match different classes of the same subject)
    if (classCountBySubject.get(subId) === 1) {
      for (const rec of classRecords) {
        const recId = String(rec._id || rec.id);
        if (matchedRecordIds.has(recId)) continue;
        const recSubId = String(rec.subject?._id || rec.subject?.id || rec.subject || '');
        if (recSubId === subId) {
          matchedRecordIds.add(recId);
          return rec;
        }
      }
    }

    return null;
  }

  // Helper to find matching intention for a scheduled class
  function findIntentionForClass(entry) {
    const key = classKeyForEntry(entry);
    const candidateIds = entryIdsBySlot.get(key) || new Set([String(entry._id || entry.id)]);
    for (const item of intentions) {
      const itemEntryId = item.timetableEntry ? String(item.timetableEntry._id || item.timetableEntry) : null;
      if (itemEntryId && candidateIds.has(itemEntryId)) {
        return item;
      }
    }
    return null;
  }

  const classes = holiday ? [] : validEntries.map((entry) => {
    const subjectId = String(entry.subject._id || entry.subject.id || entry.subject);
    const record = findRecordForClass(entry);
    const intention = findIntentionForClass(entry);
    const summary = summaryBySubject.get(subjectId) || null;

    let projectedIfAttend = null;
    let projectedIfMiss = null;
    if (summary) {
      const projAtt = projectAttendance(summary.attended, summary.missed, 1, 0, target);
      const projMiss = projectAttendance(summary.attended, summary.missed, 0, 1, target);
      projectedIfAttend = projAtt.percentage;
      projectedIfMiss = projMiss.percentage;
    }

    return {
      timetableEntry: entry,
      subject: entry.subject,
      record,
      plan: intention,
      attendance: summary ? {
        ...summary,
        projectedIfAttend,
        projectedIfMiss,
      } : null,
      faculty: entry.teacher || entry.subject?.teacher || '',
      location: entry.location || '',
    };
  });

  return {
    date,
    weekday,
    isHoliday: Boolean(holiday),
    holiday: holiday ? { title: holiday.title, description: holiday.description, endDate: holiday.endDate } : null,
    isSpecialWorkingDay: Boolean(specialDayEvent),
    specialDayMessage: specialDayEvent ? (specialDayEvent.title || 'Special working day schedule') : '',
    hasTimetable: Boolean(hasTimetable),
    target,
    classes,
    summaries,
    upcomingExams: exams,
    upcomingAssignments: [],
  };
}

module.exports = { buildTodayDashboard };
