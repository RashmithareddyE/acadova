import { useEffect } from 'react';
import { useImports } from '../context/ImportContext';
import { Spinner } from './Loaders';
import SubjectPicker from './SubjectPicker';

const ACCEPT = '.pdf,.csv,.tsv,.txt,.jpg,.jpeg,.png,.webp,application/pdf,text/csv,text/plain,image/*';
const norm = (value) => String(value || '').trim().toLowerCase();

const CALENDAR_TYPES = [
  { value: 'holiday', label: 'College Holiday' },
  { value: 'working-saturday', label: 'Working Saturday' },
  { value: 'special-working-day', label: 'Special Working Day' },
  { value: 'cancelled-class', label: 'Cancelled Class' },
  { value: 'semester-start', label: 'Semester Commencement' },
  { value: 'semester-end', label: 'Semester End / Last Working Day' },
  { value: 'exam', label: 'Examination / CIE / Test' },
  { value: 'event', label: 'Academic Event' },
  { value: 'deadline', label: 'Submission Deadline' },
  { value: 'college', label: 'College Activity' },
];

function subjectMatch(item, subjects) {
  const matches = subjects.filter((subject) => (item.subjectCode && norm(subject.code) === norm(item.subjectCode)) || (item.subjectName && norm(subject.name) === norm(item.subjectName)));
  return matches.length === 1 ? String(matches[0]._id || matches[0].id) : '';
}

export default function AcademicImport({ kind, subjects, records = [], onImported }) {
  const syllabus = kind === 'syllabus';
  const calendar = kind === 'calendar';
  const {
    imports,
    updateSlot,
    registerOnImported,
    startAcademicPreview,
    saveAcademicRows,
  } = useImports();

  const slot = imports[kind];
  const {
    file,
    semester,
    summary,
    rows,
    subjectInfo,
    method,
    notice,
    error,
    busy,
    phase,
  } = slot;

  const title = calendar ? 'Import academic calendar' : syllabus ? 'Import syllabus' : 'Import exam schedule';

  useEffect(() => registerOnImported(kind, onImported), [kind, onImported, registerOnImported]);

  // Match newly loaded subjects against extracted rows (e.g. if extraction finished while away).
  useEffect(() => {
    if (calendar || !rows.length || !subjects.length) return;
    updateSlot(kind, (curr) => {
      let changed = false;
      const updatedRows = curr.rows.map((row) => {
        if (row.subjectId) return row;
        const candidate = syllabus ? curr.subjectInfo : row;
        const matched = subjectMatch(
          { subjectName: candidate.subjectName || candidate.name, subjectCode: candidate.subjectCode || candidate.code },
          subjects
        );
        if (matched) {
          changed = true;
          return { ...row, subjectId: matched };
        }
        return row;
      });
      return changed ? { ...curr, rows: updatedRows } : curr;
    });
  }, [calendar, syllabus, kind, subjects, rows.length, updateSlot]);

  function preview(event) {
    event.preventDefault();
    startAcademicPreview(kind, file, { semester, subjects });
  }

  function change(key, field, value) {
    updateSlot(kind, (curr) => ({
      ...curr,
      rows: curr.rows.map((row) => (row.key === key ? { ...row, [field]: value } : row)),
    }));
  }

  function isDuplicate(row) {
    return records.some((record) => {
      if (calendar) return norm(record.title) === norm(row.title) && String(record.date || '').slice(0, 10) === row.date;
      const subject = String(record.subject?._id || record.subject || '');
      if (subject !== String(row.subjectId)) return false;
      if (syllabus) return norm(record.unit) === norm(`${row.unit}${row.unitTitle ? `: ${row.unitTitle}` : ''}`) && norm(record.topic) === norm(row.topic);
      return norm(record.title) === norm(row.title) && String(record.date || '').slice(0, 10) === row.date;
    });
  }

  function addRow() {
    const key = `${Date.now()}-${Math.random()}`;
    const row = calendar
      ? { key, title: '', type: 'event', date: '', endDate: '', description: '', issues: [], saved: false }
      : syllabus
        ? { key, unit: 'Unit 1', unitTitle: '', topic: '', issues: [], subjectId: '', saved: false }
        : { key, title: 'Exam', type: 'other', subjectName: '', subjectCode: '', date: '', startTime: '', endTime: '', venue: '', notes: '', issues: [], subjectId: '', saved: false };
    updateSlot(kind, (curr) => ({ ...curr, rows: [...curr.rows, row] }));
  }

  function save() {
    saveAcademicRows(kind);
  }

  const extracting = busy && phase === 'extracting';
  const saving = busy && phase === 'saving';

  return <section className="timetable-import card" aria-label={title}>
    <div className="timetable-import__heading"><div><h2>{title}</h2><p>{calendar ? 'Extract holidays, deadlines, semester dates, and academic events.' : syllabus ? 'Extract unit headings and topic text.' : 'Extract examination titles, subjects, dates, times, and venues.'} Upload a digital PDF, scanned PDF, image, CSV, TSV, or text file.</p></div></div>
    <form className="timetable-import__upload" onSubmit={preview}>
      {calendar && (
        <label className="field">
          Target semester
          <select value={semester} onChange={(event) => updateSlot(kind, { semester: event.target.value })} disabled={busy}>
            <option value="all">All Semesters (General + All)</option>
            <option value="1">1st Semester</option>
            <option value="2">2nd Semester</option>
            <option value="3">3rd Semester</option>
            <option value="4">4th Semester</option>
            <option value="5">5th Semester</option>
            <option value="6">6th Semester</option>
            <option value="7">7th Semester</option>
            <option value="8">8th Semester</option>
          </select>
        </label>
      )}
      <label className="field">
        Choose a document
        <input
          type="file"
          accept={ACCEPT}
          capture="environment"
          disabled={busy}
          onChange={(event) => {
            const selected = event.target.files?.[0] || null;
            updateSlot(kind, { file: selected, rows: [], summary: null, method: '', error: '', notice: '' });
          }}
        />
      </label>
      {file && <p className="upload-hint">Selected document: <strong>{file.name}</strong></p>}
      <p className="upload-hint">Maximum 25 MB. Images and PDFs are processed temporarily; documents are not stored.</p>
      <button
        type="submit"
        className="btn btn--primary"
        disabled={busy || !file}
      >
        {extracting && <Spinner label="Extracting" />}
        {extracting ? `Extracting ${calendar ? 'academic calendar' : kind} preview…` : 'Extract preview'}
      </button>
    </form>
    {error && <div className="alert" role="alert">{error}</div>}
    {notice && <p className="import-notice" role="status">{notice}{method ? ` · Extraction: ${method}` : ''}</p>}
    {calendar && summary?.warning && (
      <div className="alert alert--warning" role="alert" style={{ marginTop: '0.5rem', marginBottom: '0.5rem' }}>
        <strong>Notice: </strong>{summary.warning}
      </div>
    )}
    {calendar && summary && (
      <div className="import-summary-bar card" style={{ marginTop: '0.75rem', marginBottom: '0.75rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
        <strong>Calendar Metrics:</strong>
        {summary.academicYear && <span className="badge badge--valid">Academic Year: {summary.academicYear}</span>}
        {summary.semesterScope && <span className="chip">{summary.semesterScope}</span>}
        {summary.totalWorkingDays && <span className="badge badge--valid">{summary.totalWorkingDays} Working Days</span>}
        <span className="badge badge--valid">{summary.holidaysCount || 0} Holidays</span>
        <span className="badge badge--valid">{summary.examsCount || 0} Exams/Assessments</span>
        <span className="badge badge--valid">{summary.workingSaturdaysCount || 0} Working Saturdays</span>
        {summary.semesterStart && <span className="chip">Starts: {summary.semesterStart}</span>}
        {summary.semesterEnd && <span className="chip">Ends: {summary.semesterEnd}</span>}
        {summary.dayBreakdown && (
          <div style={{ width: '100%', fontSize: '0.85rem', color: 'var(--text-muted, #64748b)', marginTop: '0.25rem' }}>
            Day breakdown: Mon {summary.dayBreakdown.monday} · Tue {summary.dayBreakdown.tuesday} · Wed {summary.dayBreakdown.wednesday} · Thu {summary.dayBreakdown.thursday} · Fri {summary.dayBreakdown.friday} · Sat {summary.dayBreakdown.saturday} (Total: {summary.dayBreakdown.total})
          </div>
        )}
      </div>
    )}
    {!!rows.length && <>
      {!calendar && !subjects.length && <p className="academic-note">Create or match a subject below. Subject details are saved only when you explicitly create one.</p>}
      {syllabus && <p className="import-notice">Detected subject: {subjectInfo.name || 'not identified'} {subjectInfo.code && `(${subjectInfo.code})`}. Verify each topic before confirming.</p>}
      <div className="import-preview-heading"><h3>Review extracted {calendar ? 'events' : syllabus ? 'topics' : 'exams'} ({rows.length})</h3><p>Correct uncertain values, remove unwanted rows, and confirm only the entries you want to save.</p></div>
      <div className="import-rows">{rows.map((row, index) => <article className={`import-row card${row.saved ? ' import-row--saved' : ''}`} key={row.key}>
        <div className="import-row__meta"><strong>{calendar ? `Event ${row.sourceLine || index + 1}: ${row.type ? row.type.toUpperCase() : 'EVENT'}` : syllabus ? `Topic ${index + 1}` : `Exam ${row.sourceLine || index + 1}`}</strong><span>{row.saved ? 'Saved' : 'Review before saving'}</span>{!row.saved && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => updateSlot(kind, (curr) => ({ ...curr, rows: curr.rows.filter((item) => item.key !== row.key) }))}>Remove</button>}</div>
        {!calendar && <SubjectPicker subjects={subjects} value={row.subjectId} detectedName={row.subjectName || subjectInfo.name} detectedCode={row.subjectCode || subjectInfo.code} disabled={busy || row.saved} onChange={(value) => change(row.key, 'subjectId', value)} onCreated={onImported} />}
        {calendar ? <><label>Event title<input value={row.title || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'title', event.target.value)} /></label><label>Type<select value={row.type || 'event'} disabled={busy || row.saved} onChange={(event) => change(row.key, 'type', event.target.value)}>{CALENDAR_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label><label>Start date<input type="date" value={row.date || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'date', event.target.value)} /></label><label>End date<input type="date" value={row.endDate || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'endDate', event.target.value)} /></label><label>Semester<select value={row.semester || 'all'} disabled={busy || row.saved} onChange={(event) => change(row.key, 'semester', event.target.value)}><option value="all">All Semesters</option><option value="1">1st Semester</option><option value="2">2nd Semester</option><option value="3">3rd Semester</option><option value="4">4th Semester</option><option value="5">5th Semester</option><option value="6">6th Semester</option><option value="7">7th Semester</option><option value="8">8th Semester</option></select></label><label className="field-checkbox" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.4rem' }}><input type="checkbox" checked={Boolean(row.isTentative)} disabled={busy || row.saved} onChange={(event) => change(row.key, 'isTentative', event.target.checked)} /><span>Tentative event / exam</span></label><label>Description<input value={row.description || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'description', event.target.value)} /></label></>
          : syllabus ? <><label>Unit<input value={row.unit || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'unit', event.target.value)} /></label><label>Unit title<input value={row.unitTitle || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'unitTitle', event.target.value)} /></label><label>Topic<input value={row.topic || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'topic', event.target.value)} /></label></>
            : <><label>Exam title<input value={row.title || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'title', event.target.value)} /></label><label>Type<select value={row.type || 'other'} disabled={busy || row.saved} onChange={(event) => change(row.key, 'type', event.target.value)}>{['midterm', 'final', 'quiz', 'practical', 'other'].map((type) => <option key={type} value={type}>{type}</option>)}</select></label><label>Date<input type="date" value={row.date || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'date', event.target.value)} /></label><label>Start<input type="time" value={row.startTime || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'startTime', event.target.value)} /></label><label>End<input type="time" value={row.endTime || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'endTime', event.target.value)} /></label><label>Venue<input value={row.venue || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'venue', event.target.value)} /></label><label>Instructions / notes<input value={row.notes || ''} disabled={busy || row.saved} onChange={(event) => change(row.key, 'notes', event.target.value)} /></label></>}
        {!row.saved && isDuplicate(row) && <p className={calendar ? 'import-notice' : 'field__error import-row__issues'}>{calendar ? 'Matches an existing calendar event. Saving will update the event without creating duplicates.' : 'This resembles an existing record. Remove it if it is a duplicate.'}</p>}
        {!row.saved && row.issues?.length > 0 && <p className="field__error import-row__issues">Review: {row.issues.join(' ')}</p>}
      </article>)}</div>
      <div className="import-confirm-actions"><button type="button" className="btn btn--ghost" onClick={addRow} disabled={busy}>Add {calendar ? 'event' : syllabus ? 'topic' : 'exam'}</button><button type="button" className="btn btn--primary" onClick={save} disabled={busy || rows.every((row) => row.saved)}>{saving && <Spinner label="Saving" />}Confirm and save {rows.filter((row) => !row.saved).length}</button><button type="button" className="btn btn--ghost" onClick={() => updateSlot(kind, { rows: [], summary: null, notice: '', error: '' })} disabled={busy}>Discard preview</button></div>
    </>}
  </section>;
}
