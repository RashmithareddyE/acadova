const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { extractText, validateContent } = require('../services/documents/extractText');
const { parseTimetable } = require('../services/documents/parseTimetable');
const {
  COLUMNS,
  mergeLaboratoryPeriods,
  serializeTimetableCsv,
  validateTimetableRows,
} = require('../services/documents/timetableCsv');
const {
  parseExams,
  parseSyllabus,
  parseCalendar,
  extractCalendarMetadata,
  calculateWorkingDays,
  extractOfficialWorkingDays,
} = require('../services/documents/parseAcademicDocs');
const { Subject, TimetableEntry, SubjectMapping, TimetableDraft } = require('../models/Academic');

function uploadedFileName(req) {
  const encoded = String(req.headers['x-file-name'] || '').slice(0, 512);
  try { return decodeURIComponent(encoded).split(/[\\/]/).pop(); }
  catch { throw new AppError(400, 'The uploaded filename is invalid. Rename the file and try again.'); }
}

function previewResult(rows, method, message, dimensions = {}) {
  const classes = rows.filter((row) => !row.isBreakPeriod);
  const sections = [...new Set(classes.map((row) => row.section).filter(Boolean))];
  const warnings = [];
  const invalidCount = classes.filter((row) => row.status === 'invalid').length;
  const reviewCount = classes.filter((row) => row.status === 'needs-review').length;
  const validCount = classes.filter((row) => row.status === 'valid' || (!row.status && !row.issues?.length)).length;

  if (invalidCount > 0) warnings.push(`${invalidCount} row(s) are missing required fields or contain invalid data. These must be corrected or removed before import.`);
  if (reviewCount > 0) warnings.push(`${reviewCount} row(s) have low confidence or non-critical warnings. Please review them against the original document.`);
  if (rows.some((row) => row.isBreakPeriod)) warnings.push('Break and lunch periods are shown for reference and excluded from the generated CSV.');
  if (sections.length > 1) warnings.push('Multiple timetable sections were detected. Choose the section you intend to import.');
  return {
    extraction: {
      method,
      rows: classes.length,
      valid: validCount,
      needsReview: reviewCount,
      invalid: invalidCount,
      incomplete: invalidCount + reviewCount,
      warnings,
      ...dimensions,
    },
    message,
    rows,
    csvColumns: COLUMNS,
    csv: serializeTimetableCsv(classes),
  };
}

async function buildTimetablePreview(buffer, declaredType, fileName, dependencies = {}, options = {}) {
  const validate = dependencies.validateContent || validateContent;
  const extractLocal = dependencies.extractText || extractText;
  const parseLocal = dependencies.parseTimetable || parseTimetable;
  validate(buffer, declaredType, fileName);
  const extracted = await extractLocal(buffer, declaredType, fileName, { timetableOcr: true });
  const parsedRows = parseLocal(extracted.text, extracted.sourceType, extracted.words, options);
  const breakRows = parsedRows.filter((row) => row.isBreakPeriod);
  const nonBreakRows = parsedRows.filter((row) => !row.isBreakPeriod);

  if (!nonBreakRows.length && !breakRows.length) {
    throw Object.assign(new Error('Unable to confidently recognize this timetable. Please correct the information manually.'), { statusCode: 422 });
  }

  const mergedRows = mergeLaboratoryPeriods(nonBreakRows);
  const canonicalCsv = serializeTimetableCsv(mergedRows);
  const csvRows = parseLocal(canonicalCsv, 'text/csv');
  if (csvRows.length !== mergedRows.length) {
    throw Object.assign(new Error('The extracted timetable could not be preserved during CSV normalization. Review the source file and try again.'), { statusCode: 422 });
  }
  const normalizedRows = csvRows.map((row, index) => {
    const source = mergedRows[index];
    const id = source.id || `row-${row.weekday ?? 'd'}-${row.startTime || 't'}-${row.endTime || 't'}-${index + 1}`;
    const item = {
      ...source,
      id,
      sourceLine: index + 1,
      subjectName: row.subjectName,
      subjectCode: row.subjectCode,
      weekday: row.weekday,
      startTime: row.startTime,
      endTime: row.endTime,
      teacher: row.teacher,
      facultyCandidates: source.facultyCandidates || (row.teacher ? [row.teacher] : []),
      location: row.location,
      sessionType: row.sessionType,
      issues: [...(source.issues || []), ...(row.issues || [])],
    };
    if (source.rawText !== undefined || row.rawText !== undefined) {
      item.rawText = source.rawText || row.rawText || row.subjectName;
    }
    if (source.confidence !== undefined || row.confidence !== undefined) {
      item.confidence = source.confidence ?? row.confidence ?? 100;
    }
    if (source.status !== undefined || row.status !== undefined) {
      item.status = source.status || row.status;
    }
    return item;
  });
  const classRows = validateTimetableRows(normalizedRows);
  const rows = [...classRows, ...breakRows].map((r, i) => ({
    ...r,
    id: r.id || `row-${r.weekday ?? 'd'}-${r.startTime || 't'}-${r.endTime || 't'}-${i + 1}`,
    sourceLine: i + 1,
  }));
  const invalidRowsCount = rows.filter((row) => !row.isBreakPeriod && (row.status === 'invalid' || row.issues.some((i) => /missing|unclear|invalid|duplicate/i.test(i)))).length;
  const hasIssues = rows.some((row) => row.issues.length);
  const message = invalidRowsCount > 0
    ? `${invalidRowsCount} row(s) need correction before they can be saved.`
    : hasIssues
      ? 'Some extracted rows need review. Please verify against your timetable before confirming.'
      : 'Review and correct the extracted timetable before confirming to save.';

  return previewResult(
    rows,
    extracted.method,
    message,
    extracted.dimensions || {}
  );
}

async function processPreview(req, res, parser, kind) {
  if (!Buffer.isBuffer(req.body)) throw new AppError(400, `Upload a ${kind} document to preview it.`);
  const declaredType = (req.headers['content-type'] || '').split(';')[0].toLowerCase();
  let extracted; let result;
  try {
    extracted = await extractText(req.body, declaredType, uploadedFileName(req));
    const semester = req.query.semester || req.headers['x-semester'] || 'all';
    result = parser(extracted.text, extracted.sourceType, extracted.words, { semester });
  } catch (error) {
    if (Number.isInteger(error.statusCode)) throw new AppError(error.statusCode, error.message);
    throw error;
  }
  res.json({ success: true, extraction: { method: extracted.method, rows: Array.isArray(result) ? result.length : result.topics.length }, message: 'Review and correct the extracted information before confirming.', ...(Array.isArray(result) ? { rows: result } : result) });
}

async function processCalendarPreview(req, res) {
  if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Upload an academic calendar document to preview it.');
  const declaredType = (req.headers['content-type'] || '').split(';')[0].toLowerCase();
  const fileName = uploadedFileName(req);
  const startTime = Date.now();
  let extracted;
  let rows;
  const semester = req.query.semester || req.headers['x-semester'] || 'all';

  try {
    extracted = await extractText(req.body, declaredType, fileName);
  } catch (error) {
    console.error(`[importController] Extraction failed for "${fileName}":`, error.message);
    if (Number.isInteger(error.statusCode)) throw new AppError(error.statusCode, error.message);
    throw new AppError(422, `The calendar document could not be processed: ${error.message}`);
  }

  try {
    rows = parseCalendar(extracted.text, extracted.sourceType, extracted.words, { semester });
  } catch (error) {
    console.error(`[importController] Calendar parsing failed for "${fileName}":`, error.message);
    if (Number.isInteger(error.statusCode)) throw new AppError(error.statusCode, error.message);
    throw new AppError(422, `The calendar events could not be parsed: ${error.message}`);
  }

  const metadata = extractCalendarMetadata(extracted.text);
  const holidays = rows.filter((r) => r.type === 'holiday');
  const holidaysCount = holidays.length;
  const examsCount = rows.filter((r) => r.type === 'exam').length;
  const workingSaturdays = rows.filter((r) => r.type === 'working-saturday');
  const workingSaturdaysCount = workingSaturdays.length;
  const semesterStart = rows.find((r) => r.type === 'semester-start')?.date || (rows[0] ? rows[0].date : null);
  const semesterEnd = rows.find((r) => r.type === 'semester-end')?.date || (rows.length ? rows[rows.length - 1].date : null);

  // Dynamic official working days extraction from printed document text
  const { printedTotalWorkingDays, dayBreakdown } = extractOfficialWorkingDays(extracted.text);

  // Independent working days calculation between semester start and end dates
  const calculatedWorkingDays = calculateWorkingDays(semesterStart, semesterEnd, holidays, workingSaturdays);
  const totalWorkingDays = printedTotalWorkingDays || calculatedWorkingDays;

  // Warning when printed total differs from calculated working days
  let warning = null;
  if (printedTotalWorkingDays && calculatedWorkingDays && printedTotalWorkingDays !== calculatedWorkingDays) {
    warning = `Official printed working days (${printedTotalWorkingDays}) differs from calendar date calculation (${calculatedWorkingDays}). Please review holidays and working Saturdays before confirming.`;
  }

  const durationMs = Date.now() - startTime;
  console.log(`[importController] processCalendarPreview completed in ${durationMs}ms with ${rows.length} rows`);

  res.json({
    success: true,
    extraction: {
      method: extracted.method,
      rows: rows.length,
      durationMs,
      summary: {
        academicYear: metadata.academicYear,
        semesterScope: metadata.detectedSemesterScope,
        totalWorkingDays,
        printedTotalWorkingDays,
        calculatedWorkingDays,
        warning,
        dayBreakdown,
        holidaysCount,
        examsCount,
        workingSaturdaysCount,
        semesterStart,
        semesterEnd,
      },
    },
    message: 'Review and correct the extracted calendar events before confirming.',
    rows,
  });
}

exports.previewTimetable = asyncHandler(async (req, res) => {
  if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Upload a timetable file to preview it.');
  const declaredType = (req.headers['content-type'] || '').split(';')[0].toLowerCase();
  const fileName = uploadedFileName(req);
  try {
    let customMappings = [];
    if (req.user?.id) {
      customMappings = await SubjectMapping.find({
        $or: [{ user: req.user.id }, { user: null }],
      }).lean();
    }
    res.json({
      success: true,
      ...(await buildTimetablePreview(req.body, declaredType, fileName, {}, { customMappings })),
    });
  } catch (error) {
    if (Number.isInteger(error.statusCode)) throw new AppError(error.statusCode, error.message);
    throw error;
  }
});

exports.getTimetableDraft = asyncHandler(async (req, res) => {
  const draft = await TimetableDraft.findOne({ user: req.user.id });
  res.json({ success: true, draft: draft || null });
});

exports.saveTimetableDraft = asyncHandler(async (req, res) => {
  const { rows, warnings = [], method = '', selectedSection = '', fileName = '', updatedAt } = req.body || {};
  if (!Array.isArray(rows)) {
    throw new AppError(400, 'Draft rows must be an array.');
  }
  const clientUpdate = updatedAt ? new Date(updatedAt) : new Date();
  const draft = await TimetableDraft.findOneAndUpdate(
    { user: req.user.id },
    {
      $set: {
        rows,
        warnings,
        method,
        selectedSection,
        fileName,
        updatedAt: clientUpdate,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  res.json({ success: true, draft });
});

exports.deleteTimetableDraft = asyncHandler(async (req, res) => {
  await TimetableDraft.findOneAndDelete({ user: req.user.id });
  res.json({ success: true, message: 'Draft cleared.' });
});

exports.confirmTimetableImport = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { rows, autoCreateSubjects = true } = req.body || {};
  if (!Array.isArray(rows) || !rows.length) {
    throw new AppError(400, 'No timetable rows provided to import.');
  }

  // 1. Filter out break and lunch periods from class insertion
  const classes = rows.filter((r) => !r.isBreakPeriod && r.weekday != null && r.weekday !== '');
  if (!classes.length) {
    throw new AppError(400, 'No valid class sessions found to import.');
  }

  const formatTime = (val) => {
    if (!val) return '';
    const match = String(val).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return String(val).trim();
    return `${match[1].padStart(2, '0')}:${match[2]}`;
  };

  // 2. Normalize and validate row fields
  for (let i = 0; i < classes.length; i++) {
    const r = classes[i];
    r.startTime = formatTime(r.startTime);
    r.endTime = formatTime(r.endTime);
    const name = (r.subjectName || '').trim();
    const code = (r.subjectCode || '').trim();
    if (!name && !code) {
      throw new AppError(400, `Row ${i + 1} is missing a subject name or code.`);
    }
    const weekday = Number(r.weekday);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      throw new AppError(400, `Row ${i + 1} has an invalid weekday (${r.weekday}).`);
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.startTime || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.endTime || '')) {
      throw new AppError(400, `Row ${i + 1} (${name || code}) has missing or invalid start/end time (${r.startTime} - ${r.endTime}).`);
    }
    if (r.startTime >= r.endTime) {
      throw new AppError(400, `Row ${i + 1} (${name || code}) end time (${r.endTime}) must be after start time (${r.startTime}).`);
    }
  }

  // 3. Prevent duplicate sessions in payload using [weekday, subjectKey, startTime, endTime, section]
  const seenSessions = new Set();
  const dedupedClasses = [];
  for (const r of classes) {
    const sKey = (r.subjectCode || r.subjectName || '').trim().toLowerCase();
    const sig = `${r.weekday}|${sKey}|${r.startTime}|${r.endTime}|${r.section || ''}`;
    if (!seenSessions.has(sig)) {
      seenSessions.add(sig);
      dedupedClasses.push(r);
    }
  }

  // 4. Resolve or Auto-create Subjects in MongoDB
  const existingSubjects = await Subject.find({ user: userId });
  const subjectMap = new Map();

  for (const s of existingSubjects) {
    if (s.code) subjectMap.set(s.code.toLowerCase(), s);
    if (s.name) subjectMap.set(s.name.toLowerCase(), s);
    subjectMap.set(s._id.toString(), s);
  }

  const createdSubjects = [];
  for (const r of dedupedClasses) {
    const codeKey = (r.subjectCode || '').trim().toLowerCase();
    const nameKey = (r.subjectName || '').trim().toLowerCase();
    const explicitId = r.subjectId ? r.subjectId.toString() : '';

    let matched = (explicitId && subjectMap.get(explicitId)) ||
                  (codeKey && subjectMap.get(codeKey)) ||
                  (nameKey && subjectMap.get(nameKey));

    if (!matched && autoCreateSubjects) {
      const isLab = (r.sessionType || '').toLowerCase() === 'lab' || /lab/i.test(r.subjectName || '');
      const subjectName = r.subjectName?.trim() || r.subjectCode?.trim();
      const subjectCode = r.subjectCode?.trim() || r.subjectName?.trim().slice(0, 15).toUpperCase();
      const teacher = (r.teacher || '').trim();
      const credits = isLab ? 1.5 : 3;

      matched = await Subject.create({
        user: userId,
        name: subjectName,
        code: subjectCode,
        teacher,
        credits,
        initialConducted: 0,
        initialAttended: 0,
      });
      subjectMap.set(matched._id.toString(), matched);
      subjectMap.set(matched.code.toLowerCase(), matched);
      subjectMap.set(matched.name.toLowerCase(), matched);
      createdSubjects.push(matched);
    } else if (matched && !matched.teacher && r.teacher?.trim()) {
      matched.teacher = r.teacher.trim();
      await Subject.findByIdAndUpdate(matched._id, { teacher: matched.teacher });
    }
    r.resolvedSubject = matched;
  }

  // 5. Save Timetable Entries with duplicate prevention against MongoDB
  const savedEntries = [];
  for (const r of dedupedClasses) {
    if (!r.resolvedSubject) continue;
    const sessionType = (r.sessionType || '').toLowerCase().trim();
    const normalizedSessionType = ['lecture', 'lab', 'practical', 'tutorial', 'other'].includes(sessionType)
      ? sessionType
      : (sessionType === 'remedial' ? 'lecture' : '');

    const query = {
      user: userId,
      subject: r.resolvedSubject._id,
      weekday: Number(r.weekday),
      startTime: r.startTime,
      endTime: r.endTime,
    };

    const update = {
      $set: {
        teacher: r.teacher?.trim() || r.resolvedSubject.teacher || '',
        location: r.location?.trim() || '',
        sessionType: normalizedSessionType,
      },
    };

    const entry = await TimetableEntry.findOneAndUpdate(query, update, {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    });
    savedEntries.push(entry);
  }

  // 6. Learn & Persist verified subject/faculty mappings into SubjectMapping
  for (const r of dedupedClasses) {
    const rawAbbr = (r.rawText || r.abbreviation || r.subjectName || '').toLowerCase().trim();
    if (rawAbbr && r.resolvedSubject && rawAbbr !== r.resolvedSubject.name.toLowerCase()) {
      await SubjectMapping.findOneAndUpdate(
        { user: userId, abbreviation: rawAbbr },
        {
          $set: {
            user: userId,
            institution: 'DSCE',
            abbreviation: rawAbbr,
            subjectName: r.resolvedSubject.name,
            subjectCode: r.resolvedSubject.code,
            faculty: r.teacher || r.resolvedSubject.teacher || '',
            facultyCandidates: r.facultyCandidates || (r.teacher ? [r.teacher] : []),
            sessionType: r.sessionType || 'lecture',
            verified: true,
          },
        },
        { upsert: true, new: true }
      );
    }
  }

  // 7. Clear the timetable draft on successful import
  await TimetableDraft.findOneAndDelete({ user: userId });

  res.status(200).json({
    success: true,
    message: `Successfully imported ${savedEntries.length} timetable class(es) linked to their subjects.`,
    count: savedEntries.length,
    createdSubjectsCount: createdSubjects.length,
    savedEntries,
  });
});

exports.previewExams = asyncHandler((req, res) => processPreview(req, res, parseExams, 'exam schedule'));
exports.previewSyllabus = asyncHandler((req, res) => processPreview(req, res, parseSyllabus, 'syllabus'));
exports.previewCalendar = asyncHandler((req, res) => processCalendarPreview(req, res));
exports.buildTimetablePreview = buildTimetablePreview;
