const mongoose = require('mongoose');
const Attendance = require('../models/Attendance');
const ClassIntention = require('../models/ClassIntention');
const User = require('../models/User');
const { Subject, TimetableEntry, CalendarEvent, Exam } = require('../models/Academic');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { attendanceInsight, projectAttendance, summarizeStatuses, projectSemesterAttendance } = require('../services/attendanceCalculator');
const { buildTodayDashboard } = require('../services/todayDashboard');
const { applicationDateString } = require('../utils/applicationDate');

const STATUSES = ['present', 'absent', 'cancelled'];
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function weekdayFor(dateString) {
  const day = new Date(`${dateString}T00:00:00.000Z`).getUTCDay();
  return (day + 6) % 7;
}

function dateBounds(dateString) {
  const start = new Date(`${dateString}T00:00:00.000Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}

function objectId(value, label) {
  if (typeof value !== 'string' || !mongoose.isValidObjectId(value)) throw new AppError(400, `Invalid ${label} identifier.`, { [label]: `Invalid ${label} identifier.` });
  return value;
}

async function ownedReferences({ subjectId, timetableId, userId, date }) {
  objectId(subjectId, 'subject');
  const subject = await Subject.findOne({ _id: subjectId, user: userId });
  if (!subject) throw new AppError(400, 'Choose one of your own subjects.', { subject: 'Subject not found in your account.' });
  if (timetableId) {
    objectId(timetableId, 'timetableEntry');
    const entry = await TimetableEntry.findOne({ _id: timetableId, user: userId });
    if (!entry) throw new AppError(400, 'Choose one of your own timetable entries.', { timetableEntry: 'Timetable entry not found in your account.' });
    if (entry.subject.toString() !== subject._id.toString()) throw new AppError(400, 'The timetable entry does not match the selected subject.', { timetableEntry: 'The selected class belongs to another subject.' });
    if (entry.weekday !== weekdayFor(date)) throw new AppError(400, 'The timetable entry is not scheduled for this date.', { date: 'Choose a date that matches the class weekday.' });
  }
}

function payload(body, now = new Date()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'Request body must be an object.');
  const { subject, timetableEntry, date, status, notes = '', cancellationReason = '' } = body;
  if (!subject) throw new AppError(400, 'Subject is required.', { subject: 'Subject is required.' });
  if (!validDate(date)) throw new AppError(400, 'Enter a valid class date (YYYY-MM-DD).', { date: 'Enter a valid date.' });
  if (!STATUSES.includes(status)) throw new AppError(400, 'Choose Present, Absent, or Cancelled.', { status: 'Choose a valid attendance status.' });
  const today = applicationDateString(now);
  if (date > today && status !== 'cancelled') throw new AppError(400, 'Future classes are projections, not completed attendance. Only a known cancellation can be recorded ahead of time.', { status: 'Future planned absences are not saved as actual attendance.' });
  if (typeof notes !== 'string' || notes.length > 1000) throw new AppError(400, 'Notes must be 1000 characters or fewer.', { notes: 'Notes must be 1000 characters or fewer.' });
  const validReasons = ['', 'faculty-unavailable', 'college-event', 'department-announcement', 'other'];
  const reason = validReasons.includes(cancellationReason) ? cancellationReason : '';
  return {
    subject,
    timetableEntry: timetableEntry || null,
    date,
    status,
    cancellationReason: status === 'cancelled' ? reason : '',
    notes: notes.trim(),
  };
}

exports.listRecords = asyncHandler(async (req, res) => {
  const filter = { user: req.user.id };
  if (req.query.date) {
    if (!validDate(req.query.date)) throw new AppError(400, 'Enter a valid date (YYYY-MM-DD).');
    filter.date = req.query.date;
  }
  if (req.query.subject) filter.subject = objectId(req.query.subject, 'subject');
  if (req.query.status && STATUSES.includes(req.query.status)) filter.status = req.query.status;
  const records = await Attendance.find(filter)
    .sort({ date: -1, createdAt: -1 })
    .populate('subject', 'name code')
    .populate('timetableEntry', 'weekday startTime endTime location');
  res.json({ success: true, records });
});

exports.createRecord = asyncHandler(async (req, res) => {
  const values = payload(req.body);
  await ownedReferences({ subjectId: values.subject, timetableId: values.timetableEntry, userId: req.user.id, date: values.date });

  let record = null;
  if (values.timetableEntry) {
    record = await Attendance.findOne({ user: req.user.id, timetableEntry: values.timetableEntry, date: values.date });
    if (!record) {
      record = await Attendance.findOne({ user: req.user.id, subject: values.subject, date: values.date, timetableEntry: null });
    }
  } else {
    record = await Attendance.findOne({ user: req.user.id, subject: values.subject, date: values.date, timetableEntry: null });
  }

  if (record) {
    Object.assign(record, values);
    await record.save();
  } else {
    record = await Attendance.create({ ...values, user: req.user.id });
  }

  await record.populate([{ path: 'subject', select: 'name code' }, { path: 'timetableEntry', select: 'weekday startTime endTime location' }]);
  res.status(201).json({ success: true, record });
});

exports.updateRecord = asyncHandler(async (req, res) => {
  objectId(req.params.id, 'record');
  const values = payload(req.body);
  await ownedReferences({ subjectId: values.subject, timetableId: values.timetableEntry, userId: req.user.id, date: values.date });
  const record = await Attendance.findOne({ _id: req.params.id, user: req.user.id });
  if (!record) throw new AppError(404, 'Attendance record not found.');
  Object.assign(record, values);
  try {
    await record.save();
  } catch (err) {
    if (err.code === 11000) {
      const msg = values.timetableEntry
        ? 'Attendance is already recorded for this scheduled class on that date. Edit the existing record instead.'
        : 'Attendance is already recorded for this subject on that date. Edit the existing record instead.';
      throw new AppError(409, msg);
    }
    throw err;
  }
  await record.populate([{ path: 'subject', select: 'name code' }, { path: 'timetableEntry', select: 'weekday startTime endTime location' }]);
  res.json({ success: true, record });
});

exports.deleteRecord = asyncHandler(async (req, res) => {
  objectId(req.params.id, 'record');
  const record = await Attendance.findOneAndDelete({ _id: req.params.id, user: req.user.id });
  if (!record) throw new AppError(404, 'Attendance record not found.');
  res.json({ success: true });
});

exports.getTarget = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id).select('attendanceTarget');
  res.json({ success: true, target: user.attendanceTarget || 75 });
});

exports.updateTarget = asyncHandler(async (req, res) => {
  const target = req.body?.target;
  if (![75, 80].includes(target)) throw new AppError(400, 'Attendance target must be 75% or 80%.', { target: 'Choose 75% or 80%.' });
  const user = await User.findById(req.user.id);
  user.attendanceTarget = target;
  await user.save();
  res.json({ success: true, target: user.attendanceTarget });
});

exports.getSummaries = asyncHandler(async (req, res) => {
  const target = (await User.findById(req.user.id).select('attendanceTarget'))?.attendanceTarget || 75;
  const [subjects, records, timetableEntries, calendarEvents, intentions] = await Promise.all([
    Subject.find({ user: req.user.id }).sort({ name: 1 }),
    Attendance.find({ user: req.user.id }).select('subject status date timetableEntry'),
    TimetableEntry.find({ user: req.user.id }),
    CalendarEvent.find({ user: req.user.id }),
    ClassIntention.find({ user: req.user.id }),
  ]);
  const currentDate = applicationDateString();
  const summaries = subjects.map((subject) => {
    const sessions = records.filter((record) => record.subject.toString() === subject._id.toString());
    const subjectIntentions = intentions.filter((intent) => {
      const entry = timetableEntries.find((e) => e._id.toString() === intent.timetableEntry.toString());
      return entry && entry.subject.toString() === subject._id.toString();
    });
    const projection = projectSemesterAttendance({
      subject,
      timetableEntries,
      calendarEvents,
      currentDate,
      actualRecords: sessions,
      intentions: subjectIntentions,
      target,
    });
    let status = 'no data';
    if (projection.percentage !== null) {
      if (projection.percentage < target) status = 'below target';
      else if (projection.additionalAbsencesAllowed <= 2) status = 'at risk';
      else status = 'safe';
    }
    return {
      subject: {
        id: subject.id,
        name: subject.name,
        code: subject.code,
        initialConducted: subject.initialConducted || 0,
        initialAttended: subject.initialAttended || 0,
        attendanceCountedThrough: subject.attendanceCountedThrough || null,
      },
      ...projection,
      ...attendanceInsight(projection),
      status,
    };
  });
  const present = summaries.reduce((sum, item) => sum + item.attended, 0);
  const conducted = summaries.reduce((sum, item) => sum + item.conducted, 0);
  res.json({
    success: true,
    target,
    overall: {
      conducted,
      attended: present,
      missed: conducted - present,
      percentage: conducted ? (present / conducted) * 100 : null,
    },
    summaries,
  });
});

exports.getTodayDashboard = asyncHandler(async (req, res) => {
  const date = req.query.date || applicationDateString();
  if (!validDate(date)) throw new AppError(400, 'Enter a valid dashboard date (YYYY-MM-DD).');
  const { start, end } = dateBounds(date);
  const userId = req.user.id;
  let weekday = weekdayFor(date);

  // Check if today has a special working day or working Saturday event
  const specialDayEvent = await CalendarEvent.findOne({
    user: userId,
    type: { $in: ['working-saturday', 'special-working-day'] },
    date: { $lt: end },
    $or: [
      { endDate: { $gte: start } },
      { endDate: null, date: { $gte: start } },
    ],
  });

  if (specialDayEvent) {
    const titleLower = (specialDayEvent.title || '').toLowerCase();
    if (/monday/i.test(titleLower)) weekday = 0;
    else if (/tuesday/i.test(titleLower)) weekday = 1;
    else if (/wednesday/i.test(titleLower)) weekday = 2;
    else if (/thursday/i.test(titleLower)) weekday = 3;
    else if (/friday/i.test(titleLower)) weekday = 4;
    else weekday = 5; // Saturday
  }

  // Check if today is a holiday (special working days take precedence)
  const holiday = specialDayEvent ? null : await CalendarEvent.findOne({
    user: userId,
    type: { $in: ['holiday', 'cancelled-class'] },
    date: { $lt: end },
    $or: [
      { endDate: { $gte: start } },
      { endDate: null, date: { $gte: start } },
    ],
  }).sort({ date: 1 });

  const [user, entries, exams, subjects, records, hasTimetable] = await Promise.all([
    User.findById(userId).select('attendanceTarget'),
    TimetableEntry.find({ user: userId, weekday }).populate('subject', 'name code teacher').sort({ startTime: 1 }),
    Exam.find({ user: userId, date: { $gte: start } })
      .populate('subject', 'name code')
      .sort({ date: 1, startTime: 1 })
      .limit(5),
    Subject.find({ user: userId }).sort({ name: 1 }),
    Attendance.find({ user: userId }).select('subject status timetableEntry date'),
    TimetableEntry.exists({ user: userId }),
  ]);
  const target = user?.attendanceTarget || 75;
  const entryIds = entries.map((entry) => entry._id);
  const [classRecords, intentions] = await Promise.all([
    Attendance.find({ user: userId, date }),
    entryIds.length
      ? ClassIntention.find({ user: userId, date, timetableEntry: { $in: entryIds } })
      : [],
  ]);
  res.json({
    success: true,
    ...buildTodayDashboard({
      date,
      weekday,
      target,
      entries,
      holiday,
      exams,
      subjects,
      records,
      classRecords,
      intentions,
      hasTimetable: Boolean(hasTimetable),
      specialDayEvent,
    }),
  });
});

exports.setIntention = asyncHandler(async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    throw new AppError(400, 'Request body must be an object.');
  }
  const { timetableEntry, date, intention } = req.body;
  objectId(timetableEntry, 'timetableEntry');
  if (!validDate(date)) throw new AppError(400, 'Enter a valid class date (YYYY-MM-DD).');
  if (date < applicationDateString()) throw new AppError(400, 'Plans can only be recorded for today or a future class.');
  if (!['attend', 'miss'].includes(intention)) throw new AppError(400, 'Choose whether you plan to attend or miss this class.');
  const entry = await TimetableEntry.findOne({ _id: timetableEntry, user: req.user.id });
  if (!entry) throw new AppError(404, 'Scheduled class not found in your timetable.');
  if (entry.weekday !== weekdayFor(date)) throw new AppError(400, 'This class is not scheduled for the selected date.');
  const actualExists = await Attendance.exists({
    user: req.user.id,
    date,
    $or: [
      { timetableEntry },
      { subject: entry.subject, timetableEntry: null },
    ],
  });
  if (actualExists) {
    throw new AppError(409, 'Actual attendance is already recorded for this class. Update the attendance record instead.');
  }
  let plan;
  try {
    plan = await ClassIntention.findOneAndUpdate(
      { user: req.user.id, timetableEntry, date },
      { $set: { intention } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    if (error.code === 11000) throw new AppError(409, 'A plan for this scheduled class was changed at the same time. Refresh and try again.');
    throw error;
  }
  res.json({ success: true, plan });
});

exports.deleteIntention = asyncHandler(async (req, res) => {
  objectId(req.params.id, 'intention');
  const plan = await ClassIntention.findOneAndDelete({ _id: req.params.id, user: req.user.id });
  if (!plan) throw new AppError(404, 'Class plan not found.');
  res.json({ success: true });
});

exports.getSchedule = asyncHandler(async (req, res) => {
  const from = req.query.from || req.query.date;
  const days = Number(req.query.days || 1);
  if (!validDate(from)) throw new AppError(400, 'Enter a valid date (YYYY-MM-DD).');
  if (!Number.isInteger(days) || days < 1 || days > 14) throw new AppError(400, 'Schedule range must be between 1 and 14 days.');
  const dates = Array.from({ length: days }, (_, i) => {
    const date = new Date(`${from}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + i);
    return date.toISOString().slice(0, 10);
  });

  const [calendarEvents, allEntries, records] = await Promise.all([
    CalendarEvent.find({ user: req.user.id }),
    TimetableEntry.find({ user: req.user.id }).populate('subject', 'name code teacher').sort({ startTime: 1 }),
    Attendance.find({ user: req.user.id, date: { $in: dates } }),
  ]);

  const semesterStartEvent = calendarEvents.find((e) => e.type === 'semester-start');
  const semesterEndEvent = calendarEvents.find((e) => e.type === 'semester-end');
  const semesterStartStr = semesterStartEvent ? new Date(semesterStartEvent.date).toISOString().slice(0, 10) : null;
  const semesterEndStr = semesterEndEvent ? new Date(semesterEndEvent.date).toISOString().slice(0, 10) : null;

  const holidays = calendarEvents.filter((e) => e.type === 'holiday').map((e) => {
    const start = new Date(e.date).toISOString().slice(0, 10);
    const end = e.endDate ? new Date(e.endDate).toISOString().slice(0, 10) : start;
    return { title: e.title, start, end };
  });

  const cancelledSet = new Set(
    calendarEvents.filter((e) => e.type === 'cancelled-class').map((e) => new Date(e.date).toISOString().slice(0, 10))
  );

  const workingSaturdays = new Map();
  calendarEvents.filter((e) => e.type === 'working-saturday').forEach((e) => {
    workingSaturdays.set(new Date(e.date).toISOString().slice(0, 10), e);
  });

  const specialWorkingDays = new Map();
  calendarEvents.filter((e) => e.type === 'special-working-day').forEach((e) => {
    specialWorkingDays.set(new Date(e.date).toISOString().slice(0, 10), e);
  });

  const lookup = new Map(records.map((record) => [`${record.date}:${record.timetableEntry}`, record]));

  const classes = dates.flatMap((date) => {
    // Exclude dates outside semester boundaries
    if (semesterStartStr && date < semesterStartStr) return [];
    if (semesterEndStr && date > semesterEndStr) return [];

    // Exclude confirmed college holidays
    const isHoliday = holidays.some((h) => date >= h.start && date <= h.end);
    if (isHoliday) return [];

    // Exclude cancelled class dates
    if (cancelledSet.has(date)) return [];

    const baseWeekday = weekdayFor(date);
    let targetWeekday = baseWeekday;

    // Working Saturday logic
    if (baseWeekday === 5) {
      const wsEvent = workingSaturdays.get(date);
      if (wsEvent) {
        const followMatch = wsEvent.description?.match(/\b(monday|tuesday|wednesday|thursday|friday)\b/i);
        if (followMatch) {
          targetWeekday = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].indexOf(followMatch[1].toLowerCase());
        }
      }
    } else if (baseWeekday === 6) {
      // Sunday
      const swEvent = specialWorkingDays.get(date);
      if (!swEvent) return [];
      const followMatch = swEvent.description?.match(/\b(monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
      targetWeekday = followMatch
        ? ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(followMatch[1].toLowerCase())
        : 0;
    }

    const dayEntries = allEntries.filter((entry) => entry.weekday === targetWeekday);
    return dayEntries.map((entry) => {
      const record = lookup.get(`${date}:${entry.id}`);
      return {
        date,
        timetableEntry: entry,
        subject: entry.subject,
        subjectId: (entry.subject?._id || entry.subject)?.toString(),
        subjectName: entry.subject?.name || '',
        subjectCode: entry.subject?.code || '',
        startTime: entry.startTime,
        endTime: entry.endTime,
        faculty: entry.teacher || entry.subject?.teacher || '',
        sessionType: entry.sessionType || 'lecture',
        studentId: req.user.id,
        record: record || null,
        location: entry.location || '',
      };
    });
  }).sort((a, b) => a.date.localeCompare(b.date) || a.timetableEntry.startTime.localeCompare(b.timetableEntry.startTime));

  res.json({ success: true, classes });
});

exports.setBaseline = asyncHandler(async (req, res) => {
  if (!req.body || typeof req.body !== 'object') {
    throw new AppError(400, 'Request body must be an object.');
  }

  // Support bulk baseline updates: { baselines: [ ... ] }
  if (Array.isArray(req.body.baselines)) {
    const updated = [];
    let totalOverlaps = 0;
    for (const item of req.body.baselines) {
      if (!item.subject) continue;
      objectId(item.subject, 'subject');
      const subject = await Subject.findOne({ _id: item.subject, user: req.user.id });
      if (!subject) continue;

      const cond = Number(item.initialConducted) || 0;
      const att = Number(item.initialAttended) || 0;

      if (!Number.isInteger(cond) || cond < 0) throw new AppError(400, `Conducted classes for ${subject.code} must be a whole non-negative number.`);
      if (!Number.isInteger(att) || att < 0) throw new AppError(400, `Attended classes for ${subject.code} must be a whole non-negative number.`);
      if (att > cond) throw new AppError(400, `Attended classes cannot exceed conducted classes for ${subject.code}.`);

      subject.initialConducted = cond;
      subject.initialAttended = att;
      if (item.attendanceCountedThrough !== undefined) {
        if (item.attendanceCountedThrough && !validDate(item.attendanceCountedThrough)) {
          throw new AppError(400, 'Enter a valid cutoff date (YYYY-MM-DD).');
        }
        subject.attendanceCountedThrough = item.attendanceCountedThrough || null;
      }
      await subject.save();

      if (subject.attendanceCountedThrough) {
        const overlapCount = await Attendance.countDocuments({
          user: req.user.id,
          subject: subject._id,
          date: { $lte: subject.attendanceCountedThrough },
        });
        totalOverlaps += overlapCount;
      }
      updated.push(subject);
    }
    const overlapWarning = totalOverlaps > 0
      ? `${totalOverlaps} existing attendance record(s) on or before the cutoff date(s) were detected and will be preserved without double-counting.`
      : null;
    return res.json({ success: true, count: updated.length, subjects: updated, overlapWarning });
  }

  const { subject: subjectId, initialConducted, initialAttended, percentage, attendanceCountedThrough } = req.body;
  objectId(subjectId, 'subject');
  const subject = await Subject.findOne({ _id: subjectId, user: req.user.id });
  if (!subject) throw new AppError(404, 'Subject not found in your account.');

  let cond = subject.initialConducted || 0;
  let att = subject.initialAttended || 0;

  if (percentage !== undefined && percentage !== '') {
    const p = Number(percentage);
    if (Number.isNaN(p) || p < 0 || p > 100) {
      throw new AppError(400, 'Attendance percentage must be between 0 and 100.', { percentage: 'Enter a valid percentage (0–100).' });
    }
    if (initialConducted !== undefined && initialConducted !== '') {
      cond = Number(initialConducted);
      if (!Number.isInteger(cond) || cond < 0) throw new AppError(400, 'Total conducted classes must be a whole non-negative number.');
      att = Math.round((p / 100) * cond);
    } else {
      cond = 100;
      att = Math.round(p);
    }
  } else {
    if (initialConducted !== undefined) {
      const c = Number(initialConducted);
      if (!Number.isInteger(c) || c < 0) throw new AppError(400, 'Total conducted classes must be a whole non-negative number.');
      cond = c;
    }
    if (initialAttended !== undefined) {
      const a = Number(initialAttended);
      if (!Number.isInteger(a) || a < 0) throw new AppError(400, 'Attended classes must be a whole non-negative number.');
      att = a;
    }
  }

  if (att > cond) {
    throw new AppError(400, 'Attended classes cannot exceed total conducted classes.', {
      initialAttended: 'Attended classes cannot exceed conducted classes.',
    });
  }

  subject.initialConducted = cond;
  subject.initialAttended = att;
  if (attendanceCountedThrough !== undefined) {
    if (attendanceCountedThrough && !validDate(attendanceCountedThrough)) {
      throw new AppError(400, 'Enter a valid cutoff date (YYYY-MM-DD).');
    }
    subject.attendanceCountedThrough = attendanceCountedThrough || null;
  }
  await subject.save();

  let overlapWarning = null;
  if (subject.attendanceCountedThrough) {
    const overlapCount = await Attendance.countDocuments({
      user: req.user.id,
      subject: subject._id,
      date: { $lte: subject.attendanceCountedThrough },
    });
    if (overlapCount > 0) {
      overlapWarning = `${overlapCount} attendance record(s) on or before ${subject.attendanceCountedThrough} were detected. These historical records will be preserved for your history, but will not be double-counted with your baseline attendance.`;
    }
  }

  res.json({ success: true, subject, overlapWarning });
});

exports.project = asyncHandler(async (req, res) => {
  const subjectId = objectId(req.query.subject, 'subject');
  const subject = await Subject.findOne({ _id: subjectId, user: req.user.id });
  if (!subject) throw new AppError(404, 'Subject not found.');
  const attend = Number(req.query.attend || 0);
  const miss = Number(req.query.miss || 0);
  if (![attend, miss].every((n) => Number.isInteger(n) && n >= 0 && n <= 1000)) throw new AppError(400, 'Future class counts must be whole numbers from 0 to 1000.');
  const [targetUser, records] = await Promise.all([
    User.findById(req.user.id).select('attendanceTarget'),
    Attendance.find({ user: req.user.id, subject: subjectId, status: { $in: ['present', 'absent'] } }).select('status'),
  ]);
  const baseline = { attended: subject.initialAttended || 0, conducted: subject.initialConducted || 0 };
  const actual = summarizeStatuses(records.map((record) => record.status), targetUser?.attendanceTarget || 75, baseline);
  res.json({ success: true, projection: projectAttendance(actual.attended, actual.missed, attend, miss, targetUser?.attendanceTarget || 75) });
});

exports._validation = { validDate, weekdayFor, dateBounds, payload };
