import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Brand from '../components/Brand';
import { Spinner } from '../components/Loaders';
import { useAuth } from '../context/AuthContext';
import { academicApi, attendanceApi } from '../lib/api';

const STATUS_OPTIONS = [['present', 'Present'], ['absent', 'Absent'], ['cancelled', 'Cancelled']];
const todayString = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const dateLabel = (value) => new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { dateStyle: 'medium' });
const statusLabel = (value) => STATUS_OPTIONS.find(([key]) => key === value)?.[1] || 'Not recorded';
const idOf = (value) => value?._id || value?.id || value;

export default function AttendancePage() {
  const { user, logout } = useAuth();
  const [date, setDate] = useState(todayString());
  const [subjects, setSubjects] = useState([]);
  const [summary, setSummary] = useState({ target: 75, overall: null, summaries: [] });
  const [classes, setClasses] = useState([]);
  const [upcoming, setUpcoming] = useState([]);
  const [planned, setPlanned] = useState({});
  const [plannedProjection, setPlannedProjection] = useState([]);
  const [records, setRecords] = useState([]);
  const [allRecords, setAllRecords] = useState([]);
  const [historyFilter, setHistoryFilter] = useState({ status: 'all', subject: 'all' });
  const [drafts, setDrafts] = useState({});
  const [manual, setManual] = useState({ subject: '', status: 'present', notes: '' });
  const [edit, setEdit] = useState(null);
  const [projectionInput, setProjectionInput] = useState({ subject: '', attend: 0, miss: 0 });
  const [projection, setProjection] = useState(null);
  const [baselineMap, setBaselineMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [success, setSuccess] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const [summaryResult, subjectResult, scheduleResult, recordResult, historyResult, upcomingResult] = await Promise.all([
        attendanceApi.summary(),
        academicApi.list('subjects'),
        attendanceApi.schedule(date),
        attendanceApi.records(date),
        attendanceApi.records(),
        attendanceApi.schedule(todayString(), 7),
      ]);
      setSummary(summaryResult);
      setSubjects(subjectResult.records || []);
      setClasses(scheduleResult.classes || []);
      setRecords(recordResult.records || []);
      setAllRecords(historyResult.records || []);
      setUpcoming((upcomingResult.classes || []).filter((item) => item.date > todayString()));
      setProjectionInput((old) => ({ ...old, subject: old.subject || (subjectResult.records || [])[0]?._id || '' }));
      setDrafts(Object.fromEntries((scheduleResult.classes || []).map((item) => [idOf(item.timetableEntry), {
        status: item.record?.status || '',
        cancellationReason: item.record?.cancellationReason || '',
        notes: item.record?.notes || '',
        recordId: idOf(item.record),
      }])));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (subjects.length) {
      const initialMap = {};
      subjects.forEach((s) => {
        const sId = idOf(s);
        initialMap[sId] = {
          conducted: s.initialConducted != null && s.initialConducted !== 0 ? String(s.initialConducted) : '',
          attended: s.initialAttended != null && s.initialAttended !== 0 ? String(s.initialAttended) : '',
          attendanceCountedThrough: s.attendanceCountedThrough || '',
        };
      });
      setBaselineMap(initialMap);
    }
  }, [subjects]);

  const rowsByStatus = useMemo(() => ({
    below: summary.summaries.filter((item) => item.status === 'below target'),
    risk: summary.summaries.filter((item) => item.status === 'at risk'),
  }), [summary]);

  const filteredHistory = useMemo(() => {
    return allRecords.filter((rec) => {
      if (historyFilter.status !== 'all' && rec.status !== historyFilter.status) return false;
      const recSubjectId = idOf(rec.subject);
      if (historyFilter.subject !== 'all' && recSubjectId !== historyFilter.subject) return false;
      return true;
    });
  }, [allRecords, historyFilter]);

  async function changeTarget(event) {
    const target = Number(event.target.value);
    setError(''); setSuccess(''); setSaving('target');
    try {
      await attendanceApi.setTarget(target);
      setSuccess(`Attendance target updated to ${target}%.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  function updateBaselineField(subjectId, field, value) {
    setBaselineMap((prev) => ({
      ...prev,
      [subjectId]: {
        ...(prev[subjectId] || {}),
        [field]: value,
      },
    }));
  }

  async function saveSingleBaseline(subjectId) {
    const entry = baselineMap[subjectId] || {};
    const cond = entry.conducted === '' ? 0 : Number(entry.conducted);
    const att = entry.attended === '' ? 0 : Number(entry.attended);

    if (att > cond) {
      setError('Attended classes cannot exceed conducted classes.');
      return;
    }
    if (cond < 0 || att < 0) {
      setError('Classes must be non-negative whole numbers.');
      return;
    }

    setSaving(`baseline-${subjectId}`);
    setError('');
    setNotice('');
    setSuccess('');
    try {
      const res = await attendanceApi.setBaseline({
        subject: subjectId,
        initialConducted: cond,
        initialAttended: att,
        attendanceCountedThrough: entry.attendanceCountedThrough || null,
      });
      if (res?.overlapWarning) {
        setNotice(res.overlapWarning);
      }
      setSuccess('Previous attendance baseline saved successfully.');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function saveAllBaselines() {
    const baselines = [];
    for (const [subjectId, entry] of Object.entries(baselineMap)) {
      const cond = entry.conducted === '' ? 0 : Number(entry.conducted);
      const att = entry.attended === '' ? 0 : Number(entry.attended);
      if (att > cond) {
        const subj = subjects.find((s) => idOf(s) === subjectId);
        setError(`Attended classes cannot exceed conducted classes for ${subj?.name || 'subject'}.`);
        return;
      }
      if (cond < 0 || att < 0) {
        setError('Classes must be non-negative whole numbers.');
        return;
      }
      baselines.push({
        subject: subjectId,
        initialConducted: cond,
        initialAttended: att,
        attendanceCountedThrough: entry.attendanceCountedThrough || null,
      });
    }

    setSaving('baseline-all');
    setError('');
    setNotice('');
    setSuccess('');
    try {
      const res = await attendanceApi.setBaseline({ baselines });
      if (res?.overlapWarning) {
        setNotice(res.overlapWarning);
      }
      setSuccess(`Previous attendance updated for ${baselines.length} subjects.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function quickSaveStatus(item, status, reason = '') {
    const key = idOf(item.timetableEntry);
    const draft = drafts[key] || {};
    setSaving(key);
    setError('');
    setNotice('');
    setSuccess('');
    const cancellationReason = status === 'cancelled' ? (reason || draft.cancellationReason || '') : '';
    const payload = {
      subject: idOf(item.subject),
      timetableEntry: key,
      date,
      status,
      cancellationReason,
      notes: draft.notes || '',
    };
    try {
      if (draft.recordId) await attendanceApi.update(draft.recordId, payload);
      else await attendanceApi.create(payload);
      setSuccess(`Attendance marked ${statusLabel(status)} for ${item.subject.name}.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function saveScheduled(item) {
    const key = idOf(item.timetableEntry);
    const draft = drafts[key] || {};
    if (!draft.status) {
      setError('Choose a status for this scheduled class.');
      return;
    }
    setSaving(key);
    setError('');
    setSuccess('');
    const payload = { subject: idOf(item.subject), timetableEntry: key, date, status: draft.status, notes: draft.notes || '' };
    try {
      if (draft.recordId) await attendanceApi.update(draft.recordId, payload);
      else await attendanceApi.create(payload);
      setSuccess(`Attendance saved for ${item.subject.name}.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function addManual(event) {
    event.preventDefault();
    setSaving('manual');
    setError('');
    setSuccess('');
    try {
      await attendanceApi.create({ ...manual, date });
      setManual((prev) => ({ ...prev, notes: '' }));
      setSuccess('Attendance record added.');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function saveEdit(event) {
    event.preventDefault();
    setSaving(edit.id);
    setError('');
    setSuccess('');
    try {
      await attendanceApi.update(edit.id, {
        subject: idOf(edit.subject),
        timetableEntry: idOf(edit.timetableEntry) || null,
        date: edit.date,
        status: edit.status,
        notes: edit.notes || '',
      });
      setEdit(null);
      setSuccess('Attendance record updated.');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function toggleHistoryStatus(record) {
    const recordId = idOf(record);
    const newStatus = record.status === 'present' ? 'absent' : 'present';
    setSaving(recordId);
    setError('');
    setSuccess('');
    try {
      await attendanceApi.update(recordId, {
        subject: idOf(record.subject),
        timetableEntry: idOf(record.timetableEntry) || null,
        date: record.date,
        status: newStatus,
        notes: record.notes || '',
      });
      setSuccess(`Attendance status updated to ${statusLabel(newStatus)} for ${record.subject?.name}.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function deleteRecord(record) {
    const id = idOf(record);
    setSaving(id);
    setError('');
    setSuccess('');
    try {
      await attendanceApi.remove(id);
      setSuccess('Attendance record deleted.');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function runProjection(event) {
    event.preventDefault();
    setSaving('projection');
    setProjection(null);
    setError('');
    try {
      const result = await attendanceApi.project(projectionInput.subject, Number(projectionInput.attend), Number(projectionInput.miss));
      setProjection(result.projection);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function runPlannedProjection() {
    const selected = upcoming.filter((item) => planned[idOf(item.timetableEntry)] && !item.record);
    if (!selected.length) {
      setError('Select at least one upcoming class to explore as a planned absence.');
      return;
    }
    const counts = selected.reduce((all, item) => {
      const subject = idOf(item.subject);
      all[subject] = (all[subject] || 0) + 1;
      return all;
    }, {});
    setSaving('planned');
    setError('');
    setPlannedProjection([]);
    try {
      const results = await Promise.all(Object.entries(counts).map(async ([subjectId, miss]) => {
        const result = await attendanceApi.project(subjectId, 0, miss);
        const subject = subjects.find((entry) => idOf(entry) === subjectId);
        return { subject: subject?.name || 'Subject', miss, ...result.projection };
      }));
      setPlannedProjection(results);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  function updateDraft(item, key, value) {
    const id = idOf(item.timetableEntry);
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [key]: value } }));
  }

  return (
    <div className="dash attendance-page">
      <header className="dash__bar">
        <div className="dash__bar-inner">
          <button
            type="button"
            className="mobile-hamburger-btn"
            onClick={() => window.dispatchEvent(new CustomEvent('acadova:open-drawer'))}
            aria-label="Open navigation menu"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          <Link to="/dashboard" aria-label="Acadova dashboard"><Brand /></Link>
          <nav className="dash__nav" aria-label="Main">
            <Link className="dash__link" to="/dashboard">Dashboard</Link>
            <Link className="dash__link" to="/subjects">Subjects</Link>
            <Link className="dash__link" to="/timetable">Timetable</Link>
            <Link className="dash__link" to="/calendar">Calendar</Link>
            <Link className="dash__link" to="/exams">Exams</Link>
            <Link className="dash__link" to="/syllabus">Syllabus</Link>
            <Link className="dash__link dash__link--active" to="/attendance" aria-current="page">Attendance</Link>
            <Link className="dash__link" to="/study-planner">Study Planner</Link>
            <Link className="dash__link" to="/organizer">Organizer</Link>
            <Link className="dash__link" to="/notes">Notes</Link>
            <Link className="dash__link" to="/copilot">Copilot</Link>
          </nav>
          <div className="dash__user">
            <button
              type="button"
              className="mobile-profile-avatar-btn"
              onClick={() => window.dispatchEvent(new CustomEvent('acadova:open-drawer'))}
              aria-label="Open profile menu"
            >
              {(user.name || user.email || 'A').charAt(0).toUpperCase()}
            </button>
            <span className="dash__email" title={user.email}>{user.email}</span>
            <button className="btn btn--ghost" onClick={logout}>Log out</button>
          </div>
        </div>
      </header>

      <main className="dash__main">
        <div className="academic-heading">
          <div>
            <p className="eyebrow"><Link to="/dashboard">Dashboard</Link> / Academic data</p>
            <h1 className="dash__title">Attendance</h1>
            <p className="dash__lead">Record classes, track baseline attendance, and view real-time recovery projections against your target.</p>
          </div>
          <label className="target-control">
            Required attendance target
            <select value={summary.target} onChange={changeTarget} disabled={saving === 'target'}>
              <option value="75">75% Target</option>
              <option value="80">80% Target</option>
            </select>
          </label>
        </div>

        {error && <div className="alert" role="alert">{error}</div>}
        {notice && <div className="overlap-warning-banner" role="status"><span>⚠️</span> {notice}</div>}
        {success && <div className="success-message" role="status">{success}</div>}

        {loading ? (
          <div className="academic-loading">
            <Spinner label="Loading attendance" /> Loading attendance data…
          </div>
        ) : (
          <>
            {/* Overall Attendance Card */}
            {summary.overall?.conducted ? (
              <section className="attendance-overall card">
                <div>
                  <span>Overall Attendance</span>
                  <strong>{summary.overall.percentage.toFixed(1)}%</strong>
                  <small>{summary.overall.attended} attended of {summary.overall.conducted} conducted ({summary.overall.missed} missed)</small>
                </div>
                <div className="attendance-target-note">
                  <span className={`badge ${summary.overall.percentage >= summary.target ? 'badge--valid' : 'badge--invalid'}`}>
                    {summary.overall.percentage >= summary.target ? '✓ On Track' : '⚠️ Below Target'}
                  </span>
                  <p style={{ marginTop: '0.4rem', fontSize: '0.85rem' }}>Target: {summary.target}%</p>
                </div>
              </section>
            ) : (
              <section className="empty-state card">
                Attendance metrics will appear after you initialize your baseline or record your first class.
              </section>
            )}

            {/* Attendance Insights & Warnings */}
            <section className="attendance-insights">
              <article className="card">
                <h2>Below Target ({rowsByStatus.below.length})</h2>
                <p>
                  {rowsByStatus.below.length
                    ? `${rowsByStatus.below.length} subject${rowsByStatus.below.length === 1 ? '' : 's'} below your ${summary.target}% target.`
                    : `All subjects currently meet or exceed your ${summary.target}% target.`}
                </p>
                {rowsByStatus.below.map((row) => (
                  <span className="insight-pill" key={row.subject.id} style={{ display: 'block', margin: '0.35rem 0' }}>
                    <strong>{row.subject.name}:</strong> attend {row.classesToRecover} consecutive class{row.classesToRecover === 1 ? '' : 'es'} to reach {summary.target}%.
                  </span>
                ))}
              </article>
              <article className="card">
                <h2>Safe Absences & At Risk</h2>
                <p>Subjects where attendance is close to the threshold (≤ 2 additional misses allowed).</p>
                {rowsByStatus.risk.length ? (
                  rowsByStatus.risk.map((row) => (
                    <span className="insight-pill" key={row.subject.id} style={{ display: 'block', margin: '0.35rem 0' }}>
                      <strong>{row.subject.name}:</strong> {row.additionalAbsencesAllowed} additional absence{row.additionalAbsencesAllowed === 1 ? '' : 's'} allowed.
                    </span>
                  ))
                ) : (
                  <p>No subjects are currently at immediate risk.</p>
                )}
              </article>
            </section>

            {/* Subject Attendance Cards */}
            <section className="attendance-subjects">
              <h2>Subject-wise Attendance & Projections</h2>
              {summary.summaries.length ? (
                <div className="attendance-grid">
                  {summary.summaries.map((row) => {
                    const pct = row.percentage;
                    const below = pct !== null && pct < summary.target;
                    return (
                      <article className={`attendance-card card attendance-card--${row.status.replaceAll(' ', '-')}`} key={row.subject.id}>
                        <div className="attendance-card__heading">
                          <div>
                            <h3>{row.subject.name}</h3>
                            <p>{row.subject.code}</p>
                          </div>
                          <span className="attendance-status">{row.status === 'no data' ? 'No data' : row.status}</span>
                        </div>

                        {pct === null ? (
                          <p className="no-attendance-data">No attendance data recorded yet.</p>
                        ) : (
                          <>
                            <strong className="attendance-percent">{pct.toFixed(1)}%</strong>
                            <div className="att-card__progress-wrap">
                              <div className="att-card__progress-bar">
                                <div
                                  className={`att-card__progress-fill ${below ? 'att-card__progress-fill--danger' : pct < summary.target + 5 ? 'att-card__progress-fill--warning' : ''}`}
                                  style={{ width: `${Math.min(pct, 100)}%` }}
                                />
                              </div>
                            </div>
                            <p>{row.attended} attended · {row.missed} missed · {row.conducted} conducted</p>
                            {row.baseline?.conducted > 0 && (
                              <small className="attendance-baseline-note">
                                📌 Includes baseline: {row.baseline.attended} attended of {row.baseline.conducted} conducted
                              </small>
                            )}
                            <div style={{ margin: '0.5rem 0', fontSize: '0.88rem' }}>
                              {below ? (
                                <p style={{ color: '#f87171', fontWeight: 600 }}>
                                  ⚠️ Attend {row.classesToRecover} consecutive class{row.classesToRecover === 1 ? '' : 'es'} to reach {summary.target}%.
                                </p>
                              ) : (
                                <p style={{ color: '#4ade80' }}>
                                  ✓ You can safely miss up to {row.additionalAbsencesAllowed} class{row.additionalAbsencesAllowed === 1 ? '' : 'es'} while maintaining {summary.target}%.
                                </p>
                              )}
                            </div>
                            {row.semesterEndConfigured ? (
                              <div className="attendance-term-projection" style={{ background: 'var(--paper)', padding: '0.6rem 0.8rem', borderRadius: '6px', margin: '0.5rem 0' }}>
                                <p style={{ margin: '0.15rem 0', fontSize: '0.82rem' }}>
                                  <strong>Remaining classes:</strong> {row.remainingScheduledClasses}
                                </p>
                                <p style={{ margin: '0.15rem 0', fontSize: '0.82rem' }}>
                                  <strong>Projected final:</strong> {row.projectedFinalAttendance !== null ? `${row.projectedFinalAttendance.toFixed(1)}%` : 'N/A'}
                                  {row.maxPossiblePercentage !== null ? ` (Max possible: ${row.maxPossiblePercentage.toFixed(1)}%)` : ''}
                                </p>
                              </div>
                            ) : (
                              <p className="attendance-term-note">Add semester dates in Calendar for term projections.</p>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          className="btn btn--ghost"
                          style={{ marginTop: '0.75rem' }}
                          onClick={() => {
                            setProjectionInput((prev) => ({ ...prev, subject: row.subject.id }));
                            const el = document.getElementById('projection-simulator');
                            if (el) el.scrollIntoView({ behavior: 'smooth' });
                          }}
                        >
                          Simulate what-if projection →
                        </button>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="empty-state card">Import your timetable to view subject attendance cards.</div>
              )}
            </section>

            {/* PART A: Initial Attendance Baseline Setup */}
            <section className="baseline-section card" aria-labelledby="baseline-setup-title">
              <div className="baseline-header">
                <div>
                  <h2 id="baseline-setup-title">Add Previous Attendance (Mid-Semester Setup)</h2>
                  <p>
                    Joined Acadova mid-semester? Record your past classes conducted and attended up to a specific cutoff date.
                    Acadova preserves your baseline and seamlessly tracks new daily attendance without double-counting past records.
                  </p>
                </div>
                {subjects.length > 0 && (
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={saveAllBaselines}
                    disabled={saving.startsWith('baseline')}
                  >
                    {saving === 'baseline-all' ? 'Saving all…' : 'Save all baselines'}
                  </button>
                )}
              </div>

              {subjects.length ? (
                <div className="baseline-list">
                  {subjects.map((subj) => {
                    const sId = idOf(subj);
                    const entry = baselineMap[sId] || { conducted: '', attended: '', attendanceCountedThrough: '' };
                    const cond = Number(entry.conducted) || 0;
                    const att = Number(entry.attended) || 0;
                    const missed = Math.max(0, cond - att);
                    const hasError = att > cond && cond > 0;
                    const pct = cond > 0 ? (att / cond) * 100 : null;
                    const isSaving = saving === `baseline-${sId}`;

                    return (
                      <div className="baseline-item" key={sId}>
                        <div className="baseline-item__subject">
                          <h4>{subj.name}</h4>
                          <span>{subj.code}{subj.teacher ? ` · ${subj.teacher}` : ''}</span>
                        </div>
                        <div className="baseline-item__input">
                          <label htmlFor={`cond-${sId}`}>Conducted Before</label>
                          <input
                            id={`cond-${sId}`}
                            type="number"
                            min="0"
                            placeholder="0"
                            value={entry.conducted}
                            onChange={(e) => updateBaselineField(sId, 'conducted', e.target.value)}
                          />
                        </div>
                        <div className="baseline-item__input">
                          <label htmlFor={`att-${sId}`}>Attended Before</label>
                          <input
                            id={`att-${sId}`}
                            type="number"
                            min="0"
                            placeholder="0"
                            value={entry.attended}
                            onChange={(e) => updateBaselineField(sId, 'attended', e.target.value)}
                          />
                        </div>
                        <div className="baseline-item__input">
                          <label>Previously Missed</label>
                          <input
                            type="text"
                            readOnly
                            disabled
                            value={cond > 0 ? missed : '0'}
                            style={{ background: 'var(--surface)', color: 'var(--muted)', cursor: 'default' }}
                          />
                        </div>
                        <div className="baseline-item__calc">
                          <label>Baseline %</label>
                          <span
                            className={`baseline-calc-badge ${
                              pct !== null ? (pct >= summary.target ? 'baseline-calc-badge--safe' : 'baseline-calc-badge--danger') : 'baseline-calc-badge--nodata'
                            }`}
                          >
                            {pct !== null ? `${pct.toFixed(1)}%` : 'No data'}
                          </span>
                        </div>
                        <div className="baseline-item__cutoff">
                          <label htmlFor={`cutoff-${sId}`}>Counted Through</label>
                          <input
                            id={`cutoff-${sId}`}
                            type="date"
                            value={entry.attendanceCountedThrough || ''}
                            onChange={(e) => updateBaselineField(sId, 'attendanceCountedThrough', e.target.value)}
                          />
                          <span className="baseline-cutoff-note">Cutoff date for previous classes</span>
                        </div>
                        <button
                          type="button"
                          className="btn btn--ghost"
                          onClick={() => saveSingleBaseline(sId)}
                          disabled={isSaving || hasError}
                        >
                          {isSaving ? 'Saving…' : 'Save'}
                        </button>
                        {hasError && (
                          <div className="baseline-item__error">
                            ⚠️ Attended classes ({att}) cannot exceed conducted classes ({cond}).
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="empty-state">No subjects found. Import your timetable to configure attendance baselines.</p>
              )}
            </section>

            {/* PART E: Complete Attendance History */}
            <section className="history-section card" aria-labelledby="history-title">
              <div className="history-header">
                <div>
                  <h2 id="history-title">Attendance History ({allRecords.length} records)</h2>
                  <p>All recorded attendance logs. Easily toggle status between Present and Absent or delete misrecorded classes.</p>
                </div>
                <div className="history-controls">
                  <div className="history-tabs" role="tablist" aria-label="Status filters">
                    {['all', 'present', 'absent', 'cancelled'].map((st) => (
                      <button
                        key={st}
                        type="button"
                        role="tab"
                        className={`history-tab ${historyFilter.status === st ? 'is-active' : ''}`}
                        onClick={() => setHistoryFilter((prev) => ({ ...prev, status: st }))}
                      >
                        {st.charAt(0).toUpperCase() + st.slice(1)}
                      </button>
                    ))}
                  </div>
                  <div className="history-subject-filter">
                    <select
                      value={historyFilter.subject}
                      onChange={(e) => setHistoryFilter((prev) => ({ ...prev, subject: e.target.value }))}
                      aria-label="Filter by subject"
                    >
                      <option value="all">All Subjects</option>
                      {subjects.map((s) => (
                        <option key={idOf(s)} value={idOf(s)}>{s.name} ({s.code})</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {filteredHistory.length ? (
                <div className="history-list">
                  {filteredHistory.map((rec) => {
                    const recId = idOf(rec);
                    const isBusy = saving === recId;
                    const isPresent = rec.status === 'present';
                    const isAbsent = rec.status === 'absent';
                    const isEditing = edit?.id === recId;

                    return (
                      <article className="history-card" key={recId}>
                        <div className="history-card__main">
                          <div className="history-card__title-row">
                            <span className="history-card__title">{rec.subject?.name || 'Subject'}</span>
                            <span className={`history-badge history-badge--${rec.status}`}>
                              {isPresent ? '✓ Present' : isAbsent ? '✗ Absent' : rec.status}
                            </span>
                          </div>
                          <div className="history-card__meta">
                            <span>📅 {dateLabel(rec.date)}</span>
                            <span>🏷️ {rec.subject?.code || ''}</span>
                            <span>⏰ {rec.timetableEntry ? `${rec.timetableEntry.startTime} – ${rec.timetableEntry.endTime}` : 'Unscheduled'}</span>
                            {rec.timetableEntry?.location && <span>📍 {rec.timetableEntry.location}</span>}
                          </div>
                          {rec.notes && <div className="history-card__notes">“{rec.notes}”</div>}
                        </div>

                        {isEditing ? (
                          <form className="attendance-edit" onSubmit={saveEdit}>
                            <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
                              {STATUS_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                            </select>
                            <input
                              value={edit.notes}
                              maxLength="1000"
                              placeholder="Notes"
                              onChange={(e) => setEdit({ ...edit, notes: e.target.value })}
                            />
                            <button className="btn btn--primary" disabled={isBusy}>Save</button>
                            <button type="button" className="btn btn--ghost" onClick={() => setEdit(null)}>Cancel</button>
                          </form>
                        ) : (
                          <div className="history-card__actions">
                            {isPresent && (
                              <button
                                type="button"
                                className="btn btn--ghost"
                                onClick={() => toggleHistoryStatus(rec)}
                                disabled={isBusy}
                                title="Change to Absent"
                              >
                                Mark Absent
                              </button>
                            )}
                            {isAbsent && (
                              <button
                                type="button"
                                className="btn btn--ghost"
                                onClick={() => toggleHistoryStatus(rec)}
                                disabled={isBusy}
                                title="Change to Present"
                              >
                                Mark Present
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn--ghost"
                              onClick={() => setEdit({
                                id: recId,
                                subject: rec.subject,
                                timetableEntry: rec.timetableEntry,
                                date: rec.date,
                                status: rec.status,
                                notes: rec.notes || '',
                              })}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost"
                              onClick={() => deleteRecord(rec)}
                              disabled={isBusy}
                              title="Delete record"
                            >
                              {isBusy ? 'Deleting…' : 'Delete'}
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              ) : (
                <p className="empty-state">No attendance records found matching your active filter.</p>
              )}
            </section>

            {/* Scheduled Classes for Selected Date */}
            <section className="attendance-mark card">
              <div className="attendance-section-head">
                <div>
                  <h2>Mark Attendance by Timetable Date</h2>
                  <p>Quickly record or update attendance for all scheduled classes on a specific date.</p>
                </div>
                <label>
                  Date
                  <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
                </label>
              </div>

              {classes.length ? (
                classes.map((item) => {
                  const key = idOf(item.timetableEntry);
                  const draft = drafts[key] || {};
                  const statusOptions = item.date > todayString()
                    ? STATUS_OPTIONS.filter(([value]) => value === 'cancelled')
                    : STATUS_OPTIONS;
                  return (
                    <article className="scheduled-class" key={`${item.date}-${key}`}>
                      <div className="scheduled-class__info">
                        <strong>{item.subject.name} ({item.subject.code})</strong>
                        <span>{item.timetableEntry.startTime}–{item.timetableEntry.endTime}{item.timetableEntry.location ? ` · ${item.timetableEntry.location}` : ''}</span>
                        {draft.status && (
                          <div style={{ marginTop: '0.35rem' }}>
                            <span className={`badge ${draft.status === 'present' ? 'badge--valid' : draft.status === 'absent' ? 'badge--invalid' : 'badge--review'}`}>
                              {draft.status === 'present' ? '✓ Present' : draft.status === 'absent' ? '✗ Absent' : '🚫 Cancelled'}
                              {draft.status === 'cancelled' && draft.cancellationReason ? ` (${draft.cancellationReason.replace('-', ' ')})` : ''}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="scheduled-class__actions-row" style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                        <button
                          type="button"
                          className={`btn btn--present ${draft.status === 'present' ? 'is-active' : ''}`}
                          onClick={() => quickSaveStatus(item, 'present')}
                          disabled={saving === key}
                          title="Mark Present (Conducted +1, Attended +1)"
                        >
                          Present
                        </button>
                        <button
                          type="button"
                          className={`btn btn--absent ${draft.status === 'absent' ? 'is-active' : ''}`}
                          onClick={() => quickSaveStatus(item, 'absent')}
                          disabled={saving === key}
                          title="Mark Absent (Conducted +1, Attended +0)"
                        >
                          Absent
                        </button>
                        <button
                          type="button"
                          className={`btn btn--cancelled ${draft.status === 'cancelled' ? 'is-active' : ''}`}
                          onClick={() => quickSaveStatus(item, 'cancelled', draft.cancellationReason)}
                          disabled={saving === key}
                          title="Mark Cancelled (Conducted +0, Attended +0)"
                        >
                          Cancelled
                        </button>
                      </div>
                      {draft.status === 'cancelled' && (
                        <label className="scheduled-cancellation-reason" style={{ fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                          Reason
                          <select
                            value={draft.cancellationReason || ''}
                            onChange={(e) => {
                              updateDraft(item, 'cancellationReason', e.target.value);
                              quickSaveStatus(item, 'cancelled', e.target.value);
                            }}
                            style={{ padding: '0.3rem', fontSize: '0.82rem' }}
                          >
                            <option value="">No reason specified</option>
                            <option value="faculty-unavailable">Faculty Unavailable</option>
                            <option value="college-event">College Event / Fest</option>
                            <option value="department-announcement">Department Announcement</option>
                            <option value="other">Other Reason</option>
                          </select>
                        </label>
                      )}
                      <label className="scheduled-notes">
                        Notes
                        <input value={draft.notes || ''} onChange={(e) => updateDraft(item, 'notes', e.target.value)} maxLength="1000" placeholder="Optional notes" />
                      </label>
                      {draft.recordId && (
                        <button
                          type="button"
                          className="btn btn--ghost"
                          onClick={() => deleteRecord({ id: draft.recordId })}
                          disabled={saving === key}
                          title="Clear attendance record"
                        >
                          Clear
                        </button>
                      )}
                    </article>
                  );
                })
              ) : (
                <p className="empty-state">No timetable classes scheduled for {dateLabel(date)}.</p>
              )}
            </section>

            {/* Unscheduled Class Record */}
            <section className="attendance-manual card">
              <h2>Add an Unscheduled Class Record</h2>
              <form className="attendance-manual__form" onSubmit={addManual}>
                <label>
                  Subject
                  <select required value={manual.subject} onChange={(e) => setManual((prev) => ({ ...prev, subject: e.target.value }))}>
                    <option value="">Select subject</option>
                    {subjects.map((subject) => (
                      <option key={idOf(subject)} value={idOf(subject)}>{subject.name} ({subject.code})</option>
                    ))}
                  </select>
                </label>
                <label>
                  Status
                  <select value={manual.status} onChange={(e) => setManual((prev) => ({ ...prev, status: e.target.value }))}>
                    {STATUS_OPTIONS.map(([value, label]) => (
                      <option value={value} key={value}>{label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Notes
                  <input value={manual.notes} onChange={(e) => setManual((prev) => ({ ...prev, notes: e.target.value }))} maxLength="1000" />
                </label>
                <button className="btn btn--primary" disabled={saving === 'manual' || !subjects.length}>
                  {saving === 'manual' ? 'Saving…' : 'Add record'}
                </button>
              </form>
            </section>

            {/* Future Projection Simulator */}
            <section id="projection-simulator" className="attendance-projection card">
              <h2>Future Attendance Projection Simulator</h2>
              <p>Explore hypothetical what-if scenarios (attending or missing upcoming classes) without altering your actual records.</p>
              <form className="attendance-projection__form" onSubmit={runProjection}>
                <label>
                  Subject
                  <select required value={projectionInput.subject} onChange={(e) => setProjectionInput({ ...projectionInput, subject: e.target.value })}>
                    <option value="">Select subject</option>
                    {subjects.map((s) => (
                      <option key={idOf(s)} value={idOf(s)}>{s.name} ({s.code})</option>
                    ))}
                  </select>
                </label>
                <label>
                  Future classes attended
                  <input type="number" min="0" max="1000" value={projectionInput.attend} onChange={(e) => setProjectionInput({ ...projectionInput, attend: e.target.value })} />
                </label>
                <label>
                  Future classes missed
                  <input type="number" min="0" max="1000" value={projectionInput.miss} onChange={(e) => setProjectionInput({ ...projectionInput, miss: e.target.value })} />
                </label>
                <button className="btn btn--primary" disabled={!projectionInput.subject || saving === 'projection'}>
                  {saving === 'projection' ? 'Calculating…' : 'Calculate projection'}
                </button>
              </form>
              {projection && (
                <div className="projection-result" role="status">
                  <strong>Projected: {projection.percentage === null ? 'No classes' : `${projection.percentage.toFixed(1)}%`}</strong>
                  <span>{projection.attended} attended of {projection.conducted} projected classes · Target {projection.target}%</span>
                </div>
              )}
            </section>

            {/* Upcoming Classes Absenteeism Modeling */}
            <section className="upcoming-classes">
              <h2>Upcoming Classes Absenteeism Modeling</h2>
              <p className="attendance-projection__help">Select upcoming classes to model how planned absences would affect your target.</p>
              {upcoming.length ? (
                <>
                  <div className="upcoming-class-list">
                    {upcoming.slice(0, 8).map((item) => {
                      const key = idOf(item.timetableEntry);
                      return (
                        <label className="upcoming-class card" key={`${item.date}-${key}`}>
                          <input
                            type="checkbox"
                            checked={Boolean(planned[key])}
                            disabled={Boolean(item.record)}
                            onChange={(e) => {
                              setPlanned((old) => ({ ...old, [key]: e.target.checked }));
                              setPlannedProjection([]);
                            }}
                          />
                          <span>
                            <strong>{item.subject.name}</strong>
                            <small>{dateLabel(item.date)} · {item.timetableEntry.startTime}–{item.timetableEntry.endTime}{item.record ? ` · ${statusLabel(item.record.status)} already recorded` : ''}</small>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={runPlannedProjection}
                    disabled={saving === 'planned' || !Object.values(planned).some(Boolean)}
                  >
                    {saving === 'planned' ? 'Calculating…' : 'Project selected absences'}
                  </button>
                  {plannedProjection.map((result) => (
                    <p className="projection-result" role="status" key={result.subject}>
                      {result.subject}: projected {result.percentage === null ? 'no classes' : `${result.percentage.toFixed(1)}%`} after {result.miss} planned absence{result.miss === 1 ? '' : 's'} ({result.attended} attended of {result.conducted} projected).
                    </p>
                  ))}
                </>
              ) : (
                <div className="empty-state card">No upcoming timetable classes found for the next week.</div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
