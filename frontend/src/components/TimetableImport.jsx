import { useEffect, useState } from 'react';
import { useImports } from '../context/ImportContext';
import { Spinner } from './Loaders';
import SubjectPicker from './SubjectPicker';
import { documentImportApi } from '../lib/api';
import { TIMETABLE_CSV_COLUMNS, timetableRowsToCanonicalRows, timetableRowsToCsv } from '../lib/timetableCsv';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const FILE_ACCEPT = '.pdf,.csv,.tsv,.txt,.jpg,.jpeg,.png,.webp,.xlsx,application/pdf,text/csv,text/plain,image/*,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DRAFT_STORAGE_KEY = 'acadova_timetable_draft';
const normalize = (value) => String(value || '').trim().toLowerCase();
const FIELD_ISSUES = new Set([
  'Subject is missing.',
  'Weekday is unclear.',
  'Start/end time is missing or invalid.',
  'Subject is required.',
  'Choose a weekday.',
  'Use a valid time range.',
  'Session type is not supported. Choose Lecture, Lab, Practical, Tutorial, or Other.',
]);

function findSubject(row, subjects = []) {
  const code = normalize(row.subjectCode);
  const name = normalize(row.subjectName);
  const matches = subjects.filter((subject) => (code && normalize(subject.code) === code) || (name && normalize(subject.name) === name));
  return matches.length === 1 ? String(matches[0]._id || matches[0].id) : '';
}

function validateRows(rows, subjects = []) {
  const issues = new Map(rows.map((row) => {
    const rowIssues = (row.issues || []).filter((issue) => (
      !FIELD_ISSUES.has(issue) && !/^Class time overlaps row |^Duplicate class row;/i.test(issue)
    ));
    if (!row.subjectName?.trim() && !row.subjectCode?.trim()) {
      rowIssues.push('Subject name or code is required.');
    }
    if (row.weekday == null || row.weekday === '' || !Number.isInteger(Number(row.weekday)) || Number(row.weekday) < 0 || Number(row.weekday) > 6) {
      rowIssues.push('Choose a weekday.');
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(row.startTime || '')
      || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.endTime || '')
      || row.startTime >= row.endTime) {
      rowIssues.push('Enter valid 24-hour start and end times.');
    }
    if (row.sessionType && !['lecture', 'lab', 'practical', 'tutorial', 'other'].includes(String(row.sessionType).toLowerCase())) {
      rowIssues.push('Choose a supported session type.');
    }
    return [row.key, rowIssues];
  }));

  const signatures = new Map();
  rows.forEach((row, index) => {
    if (issues.get(row.key).some((issue) => /subject|weekday|time/i.test(issue))) return;
    const subject = String(row.subjectId || row.subjectCode || row.subjectName).toLowerCase();
    const signature = [row.weekday, subject, row.startTime, row.endTime, row.section || ''].join('|');
    if (signatures.has(signature)) {
      issues.get(row.key).push(`Duplicate class row; it matches row ${signatures.get(signature)}.`);
    } else signatures.set(signature, row.sourceLine || index + 1);
  });

  rows.forEach((row, index) => {
    if (issues.get(row.key).some((issue) => /subject|weekday|time/i.test(issue))) return;
    rows.slice(0, index).forEach((other, otherIndex) => {
      if (row.weekday !== other.weekday) return;
      if (row.section && other.section && row.section !== other.section) return;
      const currentSubject = String(row.subjectId || row.subjectCode || row.subjectName).toLowerCase();
      const otherSubject = String(other.subjectId || other.subjectCode || other.subjectName).toLowerCase();
      const duplicate = row.startTime === other.startTime && row.endTime === other.endTime && currentSubject === otherSubject;
      if (!duplicate && row.startTime < other.endTime && other.startTime < row.endTime) {
        issues.get(row.key).push(`Class time overlaps row ${other.sourceLine || otherIndex + 1}.`);
        issues.get(other.key).push(`Class time overlaps row ${row.sourceLine || index + 1}.`);
      }
    });
  });
  return issues;
}

function getRowClassification(row, rowIssues = []) {
  const isInvalid = (!row.subjectName?.trim() && !row.subjectCode?.trim())
    || row.weekday == null
    || row.weekday === ''
    || !Number.isInteger(Number(row.weekday))
    || Number(row.weekday) < 0
    || Number(row.weekday) > 6
    || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.startTime || '')
    || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.endTime || '')
    || row.startTime >= row.endTime;
  if (isInvalid) return 'invalid';

  const isReview = (Number.isFinite(row.confidence) && row.confidence < 55)
    || row.status === 'needs-review'
    || rowIssues.length > 0;
  if (isReview) return 'needs-review';

  return 'valid';
}

export default function TimetableImport({ subjects = [], onImported }) {
  const {
    imports,
    updateSlot,
    registerOnImported,
    restoreTimetableDraftOnce,
    startTimetablePreview,
    confirmTimetableSave,
    discardTimetableDraft,
  } = useImports();

  const {
    file,
    fileName,
    rows,
    method,
    warnings,
    selectedSection,
    notice,
    error,
    parsing,
    isImporting,
    draftRestored,
  } = imports.timetable;

  const [previewUrl, setPreviewUrl] = useState('');

  useEffect(() => registerOnImported('timetable', onImported), [onImported, registerOnImported]);

  // Restore draft once per session (without clobbering active or completed extractions).
  useEffect(() => {
    restoreTimetableDraftOnce(subjects);
  }, [restoreTimetableDraftOnce, subjects]);

  // Synchronise existing subjects when subjects list updates
  useEffect(() => {
    if (!rows.length || !subjects.length) return;
    updateSlot('timetable', (current) => {
      let changed = false;
      const updated = current.rows.map((row) => {
        if (!row.subjectId) {
          const matched = findSubject(row, subjects);
          if (matched) {
            changed = true;
            return { ...row, subjectId: matched };
          }
        }
        return row;
      });
      return changed ? { ...current, rows: updated } : current;
    });
  }, [subjects, rows.length, updateSlot]);

  // Persist draft to localStorage & server whenever rows change
  useEffect(() => {
    if (!draftRestored || parsing || isImporting || !rows.length) return;
    const unsavedRows = rows.filter((r) => !r.saved);
    if (!unsavedRows.length) return; // Do not recreate draft if all rows are already saved

    const now = new Date().toISOString();
    const draftData = {
      rows,
      warnings,
      method,
      selectedSection,
      fileName: file?.name || fileName || '',
      updatedAt: now,
    };

    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draftData));
    } catch (e) {
      console.warn('Could not save draft locally:', e);
    }

    const timer = setTimeout(() => {
      documentImportApi.saveTimetableDraft(draftData).catch((err) => {
        console.warn('Failed to persist draft to server:', err);
      });
    }, 300);

    return () => {
      clearTimeout(timer);
      // Flush draft save to server on unmount / navigation
      documentImportApi.saveTimetableDraft(draftData).catch(() => {});
    };
  }, [draftRestored, parsing, isImporting, rows, warnings, method, selectedSection, file, fileName]);

  useEffect(() => {
    if (!file || !(/\.pdf$/i.test(file.name) || /^image\//.test(file.type))) {
      setPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function preview(event) {
    event.preventDefault();
    startTimetablePreview(file, subjects);
  }

  function changeRow(key, field, value) {
    updateSlot('timetable', (current) => ({
      ...current,
      rows: current.rows.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, [field]: value, saved: false };
        if (next.status === 'invalid') next.status = 'needs-review';
        next.issues = (row.issues || []).filter((issue) => !FIELD_ISSUES.has(issue));
        if (field === 'subjectId') {
          const selected = subjects.find((subject) => String(subject._id || subject.id) === String(value));
          if (selected) {
            next.subjectName = selected.name;
            next.subjectCode = selected.code;
            if (selected.teacher && !next.teacher) {
              next.teacher = selected.teacher;
            }
          }
        } else if (field === 'subjectName' || field === 'subjectCode') {
          const matchedId = findSubject(next, subjects);
          next.subjectId = matchedId || '';
        }
        return next;
      }),
    }));
  }

  function removeRow(key) {
    updateSlot('timetable', (current) => ({
      ...current,
      rows: current.rows.filter((row) => row.key !== key),
    }));
  }

  function removeInvalidRows() {
    const issues = validateRows(rows.filter((r) => !r.isBreakPeriod && (!selectedSection || !r.section || r.section === selectedSection)), subjects);
    updateSlot('timetable', (current) => ({
      ...current,
      rows: current.rows.filter((row) => {
        if (row.isBreakPeriod || (selectedSection && row.section && row.section !== selectedSection)) return true;
        const rowIssues = issues.get(row.key) || [];
        return getRowClassification(row, rowIssues) !== 'invalid';
      }),
    }));
  }

  function addRow() {
    updateSlot('timetable', (current) => ({
      ...current,
      rows: [...current.rows, {
        key: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        subjectName: '',
        subjectCode: '',
        subjectId: '',
        weekday: 0,
        startTime: '09:00',
        endTime: '10:00',
        location: '',
        teacher: '',
        facultyCandidates: [],
        sessionType: 'lecture',
        section: selectedSection,
        sourceLine: current.rows.length + 1,
        issues: [],
        saved: false,
        rawText: '',
        confidence: 100,
        status: 'valid',
      }],
    }));
  }

  async function discardDraft() {
    if (!window.confirm('Discard all current timetable entries and start fresh?')) return;
    await discardTimetableDraft();
  }

  function confirmSave() {
    confirmTimetableSave(visibleRows);
  }

  const breakPeriods = rows.filter((row) => row.isBreakPeriod);
  const visibleRows = rows.filter((row) => !row.isBreakPeriod && (!selectedSection || !row.section || row.section === selectedSection));
  const pendingRows = visibleRows.filter((row) => !row.saved);
  const sections = [...new Set(rows.map((row) => row.section).filter(Boolean))];
  const validationIssues = validateRows(visibleRows.filter((row) => !row.saved), subjects);
  const canonicalRows = timetableRowsToCanonicalRows(visibleRows, subjects);
  const csvPreview = timetableRowsToCsv(visibleRows, subjects);

  const classifiedRows = visibleRows.map((row) => {
    const rowIssues = [...new Set([...(row.issues || []), ...(validationIssues.get(row.key) || [])])];
    const classification = getRowClassification(row, rowIssues);
    return { row, rowIssues, classification };
  });

  const validCount = classifiedRows.filter((item) => item.classification === 'valid').length;
  const reviewCount = classifiedRows.filter((item) => item.classification === 'needs-review').length;
  const invalidCount = classifiedRows.filter((item) => item.classification === 'invalid').length;

  function downloadCsv() {
    const blob = new Blob([csvPreview], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'acadova-timetable.csv';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return (
    <section className="timetable-import card" aria-labelledby="timetable-import-title">
      <div className="timetable-import__heading">
        <div>
          <h2 id="timetable-import-title">Upload Timetable</h2>
          <p>Upload an image, PDF, CSV, TSV, plain-text file, or XLSX spreadsheet. Review and correct the conversion before anything is saved.</p>
        </div>
      </div>
      <ol className="timetable-import__steps" aria-label="Timetable import steps">
        <li>Extracting timetable</li>
        <li>Converting to CSV</li>
        <li>Review timetable</li>
        <li>Import to Acadova</li>
      </ol>
      <form className="timetable-import__upload" onSubmit={preview}>
        <label className="field">Choose a timetable file
          <input
            type="file"
            accept={FILE_ACCEPT}
            capture="environment"
            disabled={parsing || isImporting}
            onChange={(event) => {
              const selected = event.target.files?.[0] || null;
              updateSlot('timetable', {
                file: selected,
                ...(selected ? { fileName: selected.name } : {}),
                rows: [],
                warnings: [],
                error: '',
                notice: '',
              });
            }}
          />
        </label>
        <p className="upload-hint">Maximum 25 MB. Images and scanned PDFs use local OCR; digital PDFs and spreadsheets are read directly. No paid vision API is used. Uploaded documents are not stored.</p>
        {!file && fileName && (parsing || rows.length > 0) && (
          <p className="upload-hint"><strong>Current source file:</strong> {fileName}</p>
        )}
        <button className="btn btn--primary" disabled={parsing || isImporting || !file}>
          {parsing && <Spinner label="Extracting" />}
          {parsing ? 'Extracting timetable → Converting to CSV…' : 'Extract preview'}
        </button>
      </form>
      {error && <div className="alert" role="alert">{error}</div>}
      {error && !rows.length && (
        <button type="button" className="btn btn--ghost" onClick={() => { updateSlot('timetable', { error: '', notice: 'Add the classes you can read, correct each field, then confirm to save.', method: 'Manual entry' }); addRow(); }}>
          Start manual timetable preview
        </button>
      )}
      {notice && <p className="import-notice" role="status">{notice}{method ? ` · Extraction: ${method}` : ''}</p>}
      {file && (
        <div className="timetable-original">
          <h3>Original timetable</h3>
          {previewUrl ? (
            /\.pdf$/i.test(file.name) ? <iframe src={previewUrl} title="Original timetable PDF" /> : <img src={previewUrl} alt="Original uploaded timetable" />
          ) : (
            <p>{file.name} · Uploaded file preview is available in the extracted timetable below.</p>
          )}
        </div>
      )}
      {rows.length > 0 && (
        <>
          <div className="import-preview-heading">
            <h3>Extracted timetable</h3>
            <p>Correct uncertain values below. Your draft is automatically saved as you edit. Official records are only saved once you confirm import.</p>
          </div>
          {warnings.length > 0 && (
            <div className="import-warning" role="status">
              <strong>Extraction warnings</strong>
              <ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
            </div>
          )}
          {breakPeriods.length > 0 && (
            <div className="import-notice">
              <strong>Non-class periods detected:</strong> {breakPeriods.map((row) => `${DAYS[row.weekday] || 'Unknown day'} ${row.startTime || 'time unclear'}–${row.endTime || 'time unclear'} ${row.subjectName}`).join('; ')}. These will not be saved as classes.
            </div>
          )}
          {sections.length > 1 && (
            <label className="field">
              Timetable section
              <select value={selectedSection} onChange={(event) => updateSlot('timetable', { selectedSection: event.target.value })}>
                <option value="">All sections</option>
                {sections.map((section) => <option key={section} value={section}>{section}</option>)}
              </select>
              <small>Choose a section to import only its entries, or keep all sections selected.</small>
            </label>
          )}

          <div className="import-summary-bar">
            <div className="import-summary-bar__stats">
              <span><strong>{visibleRows.length}</strong> classes in draft:</span>
              <span className="badge badge--valid">{validCount} valid</span>
              <span className="badge badge--review">{reviewCount} needs review</span>
              <span className="badge badge--invalid">{invalidCount} invalid</span>
            </div>
            {invalidCount > 0 && (
              <button type="button" className="btn btn--ghost import-summary-bar__clean" onClick={removeInvalidRows} disabled={isImporting}>
                Remove invalid rows ({invalidCount})
              </button>
            )}
          </div>

          {invalidCount > 0 && (
            <div className="alert" role="alert">
              {invalidCount} row(s) contain invalid or missing required fields. Correct them below or click "Remove invalid rows" before confirming.
            </div>
          )}

          <div className="import-rows">
            {classifiedRows.map(({ row, rowIssues, classification }) => (
              <article
                className={`import-row card${classification === 'invalid' ? ' import-row--invalid' : classification === 'needs-review' ? ' import-row--needs-review' : ''}${row.saved ? ' import-row--saved' : ''}`}
                key={row.key}
              >
                <div className="import-row__meta">
                  <strong>{row.sourceLine === 'manual' ? 'Added entry' : `Extracted row #${row.sourceLine}`}</strong>
                  {row.saved ? (
                    <span className="badge badge--valid">Saved in Acadova</span>
                  ) : classification === 'valid' ? (
                    <span className="badge badge--valid">Successfully recognized</span>
                  ) : classification === 'needs-review' ? (
                    <span className="badge badge--review">Needs review</span>
                  ) : (
                    <span className="badge badge--invalid">Invalid · Missing required fields</span>
                  )}
                  {Number.isFinite(row.confidence) && (
                    <span className={`confidence-pill ${row.confidence >= 75 ? 'confidence-pill--high' : row.confidence >= 55 ? 'confidence-pill--mid' : 'confidence-pill--low'}`}>
                      {row.confidence}% confidence
                    </span>
                  )}
                  {!row.saved && (
                    <button type="button" className="btn btn--ghost import-row__remove" onClick={() => removeRow(row.key)} disabled={isImporting}>
                      Remove row
                    </button>
                  )}
                </div>
                <div className="import-row__raw-text">
                  <small>Detected text: </small>
                  <code>{row.rawText || row.originalText || row.subjectName || '(empty)'}</code>
                </div>
                <SubjectPicker
                  subjects={subjects}
                  value={row.subjectId}
                  detectedName={row.subjectName}
                  detectedCode={row.subjectCode}
                  disabled={isImporting || row.saved}
                  onChange={(value) => changeRow(row.key, 'subjectId', value)}
                  onCreated={onImported}
                />
                <label>
                  Subject name
                  <input value={row.subjectName || ''} onChange={(event) => changeRow(row.key, 'subjectName', event.target.value)} disabled={isImporting || row.saved} />
                </label>
                <label>
                  Subject code
                  <input value={row.subjectCode || ''} onChange={(event) => changeRow(row.key, 'subjectCode', event.target.value)} disabled={isImporting || row.saved} placeholder="e.g. 21CS52" />
                </label>
                <label>
                  Weekday
                  <select value={row.weekday ?? ''} onChange={(event) => changeRow(row.key, 'weekday', event.target.value === '' ? null : Number(event.target.value))} disabled={isImporting || row.saved}>
                    <option value="">Choose day</option>
                    {DAYS.map((day, index) => <option value={index} key={day}>{day}</option>)}
                  </select>
                </label>
                <label>
                  Start
                  <input type="time" value={row.startTime || ''} onChange={(event) => changeRow(row.key, 'startTime', event.target.value)} disabled={isImporting || row.saved} />
                </label>
                <label>
                  End
                  <input type="time" value={row.endTime || ''} onChange={(event) => changeRow(row.key, 'endTime', event.target.value)} disabled={isImporting || row.saved} />
                </label>
                <label>
                  Faculty / instructor
                  <input value={row.teacher || ''} onChange={(event) => changeRow(row.key, 'teacher', event.target.value)} disabled={isImporting || row.saved} />
                  {row.facultyCandidates && row.facultyCandidates.length > 1 && (
                    <div className="faculty-candidates">
                      <small>Detected faculty options:</small>
                      {row.facultyCandidates.map((fName) => (
                        <button
                          key={fName}
                          type="button"
                          className={`faculty-candidate-btn ${row.teacher === fName ? 'faculty-candidate-btn--active' : ''}`}
                          onClick={() => changeRow(row.key, 'teacher', fName)}
                          disabled={isImporting || row.saved}
                        >
                          {fName}
                        </button>
                      ))}
                    </div>
                  )}
                </label>
                <label>
                  Classroom / location
                  <input value={row.location || ''} onChange={(event) => changeRow(row.key, 'location', event.target.value)} disabled={isImporting || row.saved} />
                </label>
                <label>
                  Session type
                  <select value={row.sessionType || ''} onChange={(event) => changeRow(row.key, 'sessionType', event.target.value)} disabled={isImporting || row.saved}>
                    <option value="">Lecture</option>
                    {['lecture', 'lab', 'practical', 'tutorial', 'other'].map((type) => (
                      <option key={type} value={type}>{type[0].toUpperCase() + type.slice(1)}</option>
                    ))}
                  </select>
                </label>
                {rowIssues.length > 0 && !row.saved && (
                  <p className="field__error import-row__issues">Review: {rowIssues.join(' ')}</p>
                )}
              </article>
            ))}
          </div>

          <section className="timetable-csv-preview" aria-labelledby="timetable-csv-heading">
            <div className="timetable-csv-preview__heading">
              <div>
                <h3 id="timetable-csv-heading">Standardized CSV preview</h3>
                <p>All extraction methods use the same eight-column format.</p>
              </div>
              <button type="button" className="btn btn--ghost" onClick={downloadCsv} disabled={!visibleRows.length}>Download CSV</button>
            </div>
            <div className="timetable-csv-preview__table">
              <table>
                <thead>
                  <tr>{TIMETABLE_CSV_COLUMNS.map((column) => <th key={column}>{column}</th>)}</tr>
                </thead>
                <tbody>
                  {canonicalRows.map((row, index) => (
                    <tr key={`${visibleRows[index]?.key || index}-csv`}>
                      {TIMETABLE_CSV_COLUMNS.map((column) => <td key={column}>{row[column]}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="import-confirm-actions">
            {!visibleRows.every((r) => r.saved) ? (
              <>
                <button type="button" className="btn btn--ghost" onClick={addRow} disabled={isImporting}>Add missed class</button>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={confirmSave}
                  disabled={isImporting || !visibleRows.length}
                >
                  {isImporting && <Spinner label="Saving imported rows" />}
                  {isImporting ? 'Importing confirmed timetable…' : `Confirm and import ${visibleRows.length} row(s) to Acadova`}
                </button>
                <button type="button" className="btn btn--ghost" onClick={discardDraft} disabled={isImporting}>Discard draft</button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => updateSlot('timetable', { rows: [], notice: '', file: null, fileName: '' })}
                >
                  ✓ Timetable Imported — Clear Import View
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => updateSlot('timetable', { rows: [], notice: '', file: null, fileName: '' })}
                >
                  Upload another timetable
                </button>
              </>
            )}
          </div>
        </>
      )}
      <details className="import-format-help">
        <summary>CSV format</summary>
        <p><code>subject,subject_code,day,start_time,end_time,faculty,location,session_type</code></p>
        <p>CSV downloads use UTF-8 with a BOM for spreadsheet compatibility. Optional fields may be blank.</p>
      </details>
    </section>
  );
}
