import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Brand from '../components/Brand';
import { Spinner } from '../components/Loaders';
import { useAuth } from '../context/AuthContext';
import { OrganizerTaskCard, TaskComposer } from '../components/OrganizerTasks';
import { academicApi, attendanceApi, organizerApi, studyPlannerApi } from '../lib/api';

const NAV_ITEMS = [
  { label: 'Subjects', to: '/subjects' }, { label: 'Timetable', to: '/timetable' },
  { label: 'Calendar', to: '/calendar' }, { label: 'Exams', to: '/exams' },
  { label: 'Syllabus', to: '/syllabus' }, { label: 'Attendance', to: '/attendance' },
  { label: 'Study Planner', to: '/study-planner' }, { label: 'Organizer', to: '/organizer' },
  { label: 'Notes', to: '/notes' }, { label: 'Copilot', to: '/copilot' },
];
const idOf = (value) => value?._id || value?.id || value;
const todayString = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${map.year}-${map.month}-${map.day}`;
};
const todayDate = () => new Date(`${todayString()}T12:00:00+05:30`);
const statusNames = { present: 'Present', absent: 'Absent', cancelled: 'Cancelled' };

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function attendanceLabel(attendance) {
  if (!attendance || attendance.percentage === null) return 'No attendance recorded';
  if (attendance.level === 'below-target') return `Below target · ${attendance.percentage.toFixed(1)}%`;
  if (attendance.level === 'near-target') return `Near target · ${attendance.percentage.toFixed(1)}%`;
  return `On track · ${attendance.percentage.toFixed(1)}%`;
}

function getExamCountdown(dateStr) {
  if (!dateStr) return '';
  const now = todayString();
  const dStr = dateStr.slice(0, 10);
  if (dStr === now) return '⚡ Today!';
  const diffDays = Math.ceil((new Date(`${dStr}T00:00:00Z`) - new Date(`${now}T00:00:00Z`)) / 86400000);
  if (diffDays === 1) return '🔥 Tomorrow!';
  if (diffDays > 1) return `⏳ In ${diffDays} days`;
  return '✓ Completed';
}

export default function Dashboard() {
  const { user, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const [today, setToday] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [organizerTasks, setOrganizerTasks] = useState(null);
  const [organizerLoading, setOrganizerLoading] = useState(true);
  const [organizerError, setOrganizerError] = useState('');
  const [organizerNotice, setOrganizerNotice] = useState('');
  const [addingTask, setAddingTask] = useState(false);
  const [taskSaving, setTaskSaving] = useState('');
  const [studyDashboard, setStudyDashboard] = useState(null);
  const [studyLoading, setStudyLoading] = useState(true);
  const [studyError, setStudyError] = useState('');
  const [studySaving, setStudySaving] = useState('');
  const [dashboardSubjects, setDashboardSubjects] = useState([]);
  const [syllabusSummary, setSyllabusSummary] = useState({ total: 0, completed: 0, percentage: 0, subjects: [] });
  const [syllabusLoading, setSyllabusLoading] = useState(true);
  const firstName = user.name.split(' ')[0];
  const date = todayString();
  const labelDate = todayDate();

  const loadToday = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setToday(await attendanceApi.today(date));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [date]);

  const loadOrganizerTasks = useCallback(async () => {
    setOrganizerLoading(true);
    setOrganizerError('');
    try {
      const result = await organizerApi.list({ view: 'dashboard', date });
      setOrganizerTasks(result.tasks);
    } catch (err) {
      setOrganizerError(err.message);
    } finally {
      setOrganizerLoading(false);
    }
  }, [date]);

  const loadStudyDashboard = useCallback(async () => {
    setStudyLoading(true);
    setStudyError('');
    try {
      setStudyDashboard(await studyPlannerApi.dashboard());
    } catch (err) {
      setStudyError(err.message);
    } finally {
      setStudyLoading(false);
    }
  }, []);

  const loadSyllabus = useCallback(async () => {
    setSyllabusLoading(true);
    try {
      const [subjectsRes, syllabusRes] = await Promise.all([
        academicApi.list('subjects'),
        academicApi.list('syllabus'),
      ]);
      const subjs = subjectsRes.records || [];
      const topics = syllabusRes.records || [];
      setDashboardSubjects(subjs);

      const total = topics.length;
      const completed = topics.filter((t) => t.completed || t.progress === 'completed').length;
      const percentage = total ? Math.round((completed * 100) / total) : 0;

      const perSubject = subjs.map((s) => {
        const sTopics = topics.filter((t) => (t.subject?._id || t.subject) === (s._id || s.id));
        const sDone = sTopics.filter((t) => t.completed || t.progress === 'completed').length;
        const sPct = sTopics.length ? Math.round((sDone * 100) / sTopics.length) : 0;
        return { subject: s, total: sTopics.length, completed: sDone, percentage: sPct };
      });

      setSyllabusSummary({ total, completed, percentage, subjects: perSubject });
    } catch {
      // silent
    } finally {
      setSyllabusLoading(false);
    }
  }, []);

  useEffect(() => { loadToday(); }, [loadToday]);
  useEffect(() => { loadOrganizerTasks(); }, [loadOrganizerTasks]);
  useEffect(() => { loadStudyDashboard(); }, [loadStudyDashboard]);
  useEffect(() => { loadSyllabus(); }, [loadSyllabus]);

  async function handleLogout() {
    setLoggingOut(true);
    await logout();
  }

  async function savePlan(item, intention) {
    const key = idOf(item.timetableEntry);
    setSaving(key);
    setError('');
    setNotice('');
    try {
      if (intention) await attendanceApi.setIntention(key, date, intention);
      else if (item.plan?._id) await attendanceApi.removeIntention(item.plan._id);
      setNotice(intention === 'attend' ? 'Plan to attend recorded.' : intention === 'miss' ? 'Plan to miss recorded.' : 'Attendance plan removed.');
      await loadToday();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function confirmActual(item, status) {
    const key = idOf(item.timetableEntry);
    const recordId = item.record?._id || item.record?.id;
    setSaving(key);
    setError('');
    setNotice('');
    try {
      if (recordId) {
        await attendanceApi.update(recordId, {
          subject: idOf(item.subject),
          timetableEntry: key,
          date,
          status,
        });
      } else {
        await attendanceApi.create({
          subject: idOf(item.subject),
          timetableEntry: key,
          date,
          status,
        });
      }
      setNotice(`${statusNames[status]} attendance recorded for ${item.subject.name}.`);
      await loadToday();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function updateActual(item, newStatus) {
    const key = idOf(item.timetableEntry);
    const recordId = item.record?._id || item.record?.id;
    setSaving(key);
    setError('');
    setNotice('');
    try {
      if (recordId) {
        await attendanceApi.update(recordId, {
          subject: idOf(item.subject),
          timetableEntry: key,
          date,
          status: newStatus,
        });
      } else {
        await attendanceApi.create({
          subject: idOf(item.subject),
          timetableEntry: key,
          date,
          status: newStatus,
        });
      }
      setNotice(`Attendance updated to ${statusNames[newStatus]} for ${item.subject.name}.`);
      await loadToday();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function clearActual(item) {
    const recordId = item.record?._id || item.record?.id;
    if (!recordId) return;
    const key = idOf(item.timetableEntry);
    setSaving(key);
    setError('');
    setNotice('');
    try {
      await attendanceApi.remove(recordId);
      setNotice(`Attendance record cleared for ${item.subject.name}.`);
      await loadToday();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  }

  async function saveDashboardTask(values) {
    setTaskSaving('new');
    setOrganizerError('');
    setOrganizerNotice('');
    try {
      await organizerApi.create(values);
      setOrganizerNotice('Task created.');
      setAddingTask(false);
      await loadOrganizerTasks();
      return true;
    } catch (err) {
      setOrganizerError(err.message);
      return false;
    } finally {
      setTaskSaving('');
    }
  }

  async function toggleDashboardTask(task) {
    setTaskSaving(String(idOf(task)));
    setOrganizerError('');
    setOrganizerNotice('');
    try {
      await organizerApi.update(idOf(task), { status: task.status === 'completed' ? 'pending' : 'completed' });
      setOrganizerNotice(task.status === 'completed' ? 'Task reopened.' : 'Task marked complete.');
      await loadOrganizerTasks();
    } catch (err) {
      setOrganizerError(err.message);
    } finally {
      setTaskSaving('');
    }
  }

  async function updateStudySession(session, status) {
    setStudySaving(session._id);
    setStudyError('');
    try {
      await studyPlannerApi.updateSession(session._id, { status });
      await loadStudyDashboard();
    } catch (err) {
      setStudyError(err.message);
    } finally {
      setStudySaving('');
    }
  }

  const classes = [...(today?.classes || [])].sort((a, b) => a.timetableEntry.startTime.localeCompare(b.timetableEntry.startTime));
  const warnings = (today?.summaries || []).filter((item) => item.level === 'below-target' || item.level === 'near-target');

  const totalAttended = (today?.summaries || []).reduce((acc, s) => acc + (s.attended || 0), 0);
  const totalConducted = (today?.summaries || []).reduce((acc, s) => acc + (s.conducted || 0), 0);
  const overallPct = totalConducted > 0 ? (totalAttended / totalConducted) * 100 : null;
  const targetPct = (today?.summaries || [])[0]?.target || 75;

  return (
    <div className="dash today-dashboard">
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
          <Brand />
          <nav className="dash__nav" aria-label="Main">
            <Link className="dash__link dash__link--active" to="/dashboard" aria-current="page">Dashboard</Link>
            {NAV_ITEMS.map((item) => <Link key={item.to} className="dash__link" to={item.to}>{item.label}</Link>)}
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
            <button className="btn btn--ghost" onClick={handleLogout} disabled={loggingOut}>
              {loggingOut && <Spinner label="Logging out" />}
              Log out
            </button>
          </div>
        </div>
      </header>

      <main className="dash__main">
        <div className="dash__mobile-greeting card">
          <div className="dash__mobile-greeting-text">
            <span className="dash__mobile-date-chip">
              🗓️ {labelDate.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
            </span>
            <h1 className="dash__title">{greeting()}, {firstName} 👋</h1>
            <p className="dash__lead">Dayananda Sagar College of Engineering • CSE</p>
          </div>
        </div>

        <div className="mobile-quick-actions" aria-label="Quick shortcuts">
          <Link to="/timetable" className="mobile-quick-btn">
            <span className="mobile-quick-btn__icon">📅</span>
            <span>Timetable</span>
          </Link>
          <Link to="/attendance" className="mobile-quick-btn">
            <span className="mobile-quick-btn__icon">📊</span>
            <span>Attendance</span>
          </Link>
          <Link to="/organizer" className="mobile-quick-btn">
            <span className="mobile-quick-btn__icon">✅</span>
            <span>Tasks</span>
          </Link>
          <Link to="/copilot" className="mobile-quick-btn">
            <span className="mobile-quick-btn__icon">🤖</span>
            <span>Copilot</span>
          </Link>
        </div>

        {/* Overall Attendance Card */}
        <section className="dashboard-attendance-card card" aria-labelledby="overall-att-title">
          <div className="dash-att__head">
            <div>
              <span className="dash-att__eyebrow">Academic Status</span>
              <h2 id="overall-att-title" className="dash-att__title">Overall Attendance</h2>
            </div>
            <span className={`badge ${overallPct !== null ? (overallPct >= targetPct ? 'badge--valid' : 'badge--invalid') : 'badge--review'}`}>
              {overallPct !== null ? (overallPct >= targetPct ? 'On Track' : 'Needs Attention') : 'No Data Yet'}
            </span>
          </div>

          <div className="dash-att__body">
            <div className="dash-att__pct-wrap">
              <strong className="dash-att__percentage">
                {overallPct !== null ? `${overallPct.toFixed(1)}%` : '—'}
              </strong>
              <small className="dash-att__target">Target: {targetPct}%</small>
            </div>
            <div className="dash-att__progress-bar" role="progressbar" aria-valuenow={overallPct || 0} aria-valuemin="0" aria-valuemax="100">
              <div
                className={`dash-att__progress-fill ${overallPct !== null && overallPct < targetPct ? 'dash-att__progress-fill--danger' : ''}`}
                style={{ width: `${Math.min(overallPct || 0, 100)}%` }}
              />
            </div>
          </div>

          <div className="dash-att__stats">
            <div className="dash-att__stat">
              <span>Attended</span>
              <strong>{totalAttended}</strong>
            </div>
            <div className="dash-att__stat">
              <span>Conducted</span>
              <strong>{totalConducted}</strong>
            </div>
            <div className="dash-att__stat">
              <span>Missed</span>
              <strong>{Math.max(0, totalConducted - totalAttended)}</strong>
            </div>
          </div>

          <div className="dash-att__footer">
            <Link to="/attendance" className="dash-att__link">
              View Detailed Attendance & Projections →
            </Link>
          </div>
        </section>

        {/* Smart Academic Insights Section */}
        {today && (
          <section className="dashboard-insights-card card" aria-labelledby="academic-insights-title">
            <div className="dash-insights__head">
              <div>
                <span className="dash-insights__badge">⚡ Academic Intelligence</span>
                <h2 id="academic-insights-title" className="dash-insights__title">Smart Academic Insights</h2>
              </div>
              <span className="dash-insights__subtitle">
                Real-time briefing derived dynamically from your timetable, attendance, tasks & exams
              </span>
            </div>

            <div className="dash-insights__grid">
              {/* 1. Today's Academic Schedule */}
              <div className="dash-insights__item dash-insights__item--safe">
                <div className="dash-insights__item-head">
                  <span className="dash-insights__icon" aria-hidden="true">📅</span>
                  <span className="dash-insights__category">Schedule</span>
                  <span className="dash-insights__status-tag dash-insights__status-tag--safe">
                    {today.isHoliday ? 'Holiday' : `${classes.length} Class${classes.length === 1 ? '' : 'es'}`}
                  </span>
                </div>
                <p className="dash-insights__text">
                  {today.isHoliday ? (
                    `College Holiday: ${today.holiday?.title || 'Campus closed'}. No regular classes scheduled.`
                  ) : today.isSpecialWorkingDay ? (
                    `Special Working Day: ${today.specialDayMessage || 'Modified timetable schedule active'}.`
                  ) : classes.length > 0 ? (
                    `${classes.length} session${classes.length === 1 ? '' : 's'} scheduled (${classes.filter((c) => c.record?.status).length} of ${classes.length} attendance recorded).`
                  ) : (
                    'No classes scheduled for today. Free day to catch up on assignments or study.'
                  )}
                </p>
                <Link to="/timetable" className="dash-insights__action">View timetable →</Link>
              </div>

              {/* 2. Attendance Intelligence */}
              {(() => {
                const belowList = (today.summaries || []).filter((s) => s.percentage !== null && s.percentage < targetPct);
                const nearList = (today.summaries || []).filter((s) => s.percentage !== null && s.percentage >= targetPct && s.percentage < targetPct + 5);
                const safeMissList = (today.summaries || []).filter((s) => (s.additionalAbsencesAllowed || 0) > 0);

                let level = 'safe';
                let tag = 'On Track';
                let text = `All subjects meet your ${targetPct}% target.`;

                if (belowList.length > 0) {
                  level = 'danger';
                  tag = `${belowList.length} Below Target`;
                  const s = belowList[0];
                  text = `${s.subject.name} is at ${s.percentage.toFixed(1)}%. Attend ${s.classesToRecover} consecutive class${s.classesToRecover === 1 ? '' : 'es'} to recover to ${targetPct}%.`;
                } else if (nearList.length > 0) {
                  level = 'warning';
                  tag = `${nearList.length} Near Target`;
                  text = `${nearList[0].subject.name} is at ${nearList[0].percentage.toFixed(1)}% (near ${targetPct}%). Maintain regular attendance.`;
                } else if (safeMissList.length > 0) {
                  const s = safeMissList[0];
                  text = `Strong attendance record. Safe buffer: up to ${s.additionalAbsencesAllowed} class${s.additionalAbsencesAllowed === 1 ? '' : 'es'} in ${s.subject.name}.`;
                } else if (totalConducted === 0) {
                  level = 'neutral';
                  tag = 'No Records';
                  text = 'No attendance recorded yet. Mark daily classes to unlock recovery calculations.';
                }

                return (
                  <div className={`dash-insights__item dash-insights__item--${level}`}>
                    <div className="dash-insights__item-head">
                      <span className="dash-insights__icon" aria-hidden="true">📊</span>
                      <span className="dash-insights__category">Attendance</span>
                      <span className={`dash-insights__status-tag dash-insights__status-tag--${level}`}>{tag}</span>
                    </div>
                    <p className="dash-insights__text">{text}</p>
                    <Link to="/attendance" className="dash-insights__action">Review attendance →</Link>
                  </div>
                );
              })()}

              {/* 3. Assignment Intelligence */}
              {(() => {
                const overdue = organizerTasks?.overdue || [];
                const dueToday = organizerTasks?.today || [];
                const upcoming = organizerTasks?.upcoming || [];

                let level = 'safe';
                let tag = 'Up to Date';
                let text = 'All assignments and tasks are up to date.';

                if (overdue.length > 0) {
                  level = 'danger';
                  tag = `${overdue.length} Overdue`;
                  text = `⚠️ ${overdue.length} overdue task${overdue.length === 1 ? '' : 's'} require${overdue.length === 1 ? 's' : ''} your immediate attention.`;
                } else if (dueToday.length > 0) {
                  level = 'warning';
                  tag = `${dueToday.length} Due Today`;
                  text = `${dueToday[0].title}${dueToday.length > 1 ? ` and ${dueToday.length - 1} more` : ''} due today.`;
                } else if (upcoming.length > 0) {
                  level = 'safe';
                  tag = `${upcoming.length} Upcoming`;
                  text = `No overdue tasks. Next deadline: ${upcoming[0].title}${upcoming[0].dueDate ? ` on ${upcoming[0].dueDate}` : ''}.`;
                } else if (organizerLoading) {
                  level = 'neutral';
                  tag = 'Loading';
                  text = 'Checking pending assignments and coursework…';
                }

                return (
                  <div className={`dash-insights__item dash-insights__item--${level}`}>
                    <div className="dash-insights__item-head">
                      <span className="dash-insights__icon" aria-hidden="true">📝</span>
                      <span className="dash-insights__category">Assignments</span>
                      <span className={`dash-insights__status-tag dash-insights__status-tag--${level}`}>{tag}</span>
                    </div>
                    <p className="dash-insights__text">{text}</p>
                    <Link to="/organizer" className="dash-insights__action">Manage tasks →</Link>
                  </div>
                );
              })()}

              {/* 4. Examination Awareness */}
              {(() => {
                const nearestExam = today.upcomingExams?.[0] || studyDashboard?.nearestExam;
                let level = 'neutral';
                let tag = 'Schedule';
                let text = 'No upcoming examinations recorded.';

                if (nearestExam) {
                  level = 'safe';
                  tag = getExamCountdown(nearestExam.date);
                  text = `${nearestExam.title}${nearestExam.subject?.name ? ` (${nearestExam.subject.name})` : ''} · ${new Date(nearestExam.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}${nearestExam.startTime ? ` at ${nearestExam.startTime}` : ''}.`;
                }

                return (
                  <div className={`dash-insights__item dash-insights__item--${level}`}>
                    <div className="dash-insights__item-head">
                      <span className="dash-insights__icon" aria-hidden="true">🎯</span>
                      <span className="dash-insights__category">Exams</span>
                      <span className={`dash-insights__status-tag dash-insights__status-tag--${level}`}>{tag}</span>
                    </div>
                    <p className="dash-insights__text">{text}</p>
                    <Link to="/exams" className="dash-insights__action">View exams →</Link>
                  </div>
                );
              })()}

              {/* 5. Syllabus Progress */}
              {(() => {
                let level = 'neutral';
                let tag = `${syllabusSummary.percentage}%`;
                let text = 'No syllabus topics tracked yet. Add topics to monitor curriculum pace.';

                if (syllabusSummary.total > 0) {
                  level = syllabusSummary.percentage >= 70 ? 'safe' : syllabusSummary.percentage >= 40 ? 'warning' : 'danger';
                  text = `${syllabusSummary.completed} of ${syllabusSummary.total} topics completed across your subjects (${syllabusSummary.total - syllabusSummary.completed} topics remaining).`;
                } else if (syllabusLoading) {
                  text = 'Analyzing syllabus coverage…';
                }

                return (
                  <div className={`dash-insights__item dash-insights__item--${level}`}>
                    <div className="dash-insights__item-head">
                      <span className="dash-insights__icon" aria-hidden="true">📚</span>
                      <span className="dash-insights__category">Syllabus</span>
                      <span className={`dash-insights__status-tag dash-insights__status-tag--${level}`}>{tag}</span>
                    </div>
                    <p className="dash-insights__text">{text}</p>
                    <Link to="/syllabus" className="dash-insights__action">Track syllabus →</Link>
                  </div>
                );
              })()}

              {/* 6. Study Planning */}
              {(() => {
                const sessions = studyDashboard?.sessions || [];
                const totalMins = sessions.reduce((acc, s) => acc + (s.durationMinutes || 0), 0);
                let level = 'neutral';
                let tag = sessions.length ? `${sessions.length} Session${sessions.length === 1 ? '' : 's'}` : 'Planner';
                let text = studyDashboard?.hasAvailability
                  ? 'No study sessions planned for today. Review your study planner to generate sessions.'
                  : 'Configure study availability to generate automated exam preparation sessions.';

                if (sessions.length > 0) {
                  level = 'safe';
                  text = `${sessions.length} study session${sessions.length === 1 ? '' : 's'} scheduled today (${totalMins} min total study time).`;
                } else if (studyLoading) {
                  text = 'Loading study schedule…';
                }

                return (
                  <div className={`dash-insights__item dash-insights__item--${level}`}>
                    <div className="dash-insights__item-head">
                      <span className="dash-insights__icon" aria-hidden="true">⏱️</span>
                      <span className="dash-insights__category">Study Plan</span>
                      <span className={`dash-insights__status-tag dash-insights__status-tag--${level}`}>{tag}</span>
                    </div>
                    <p className="dash-insights__text">{text}</p>
                    <Link to="/study-planner" className="dash-insights__action">Open study plan →</Link>
                  </div>
                );
              })()}
            </div>
          </section>
        )}

        {error && <div className="alert" role="alert">{error}<button type="button" className="btn btn--ghost" onClick={loadToday}>Retry</button></div>}
        {notice && <p className="success-message" role="status">{notice}</p>}

        {loading ? <div className="today-loading"><Spinner label="Loading today's dashboard" /> Loading today’s classes and attendance…</div> : today && <>
          {today.isHoliday ? (
            <section className="today-holiday-banner card" role="status">
              <div className="today-holiday-banner__header">
                <span className="holiday-badge" aria-hidden="true">🎉</span>
                <div>
                  <h2 className="holiday-headline">Today is a College Holiday!</h2>
                  <p className="holiday-title"><strong>{today.holiday?.title}</strong>{today.holiday?.description ? ` — ${today.holiday.description}` : ''}</p>
                  <p className="holiday-suggestion">Regular classes are not scheduled today. Take this opportunity to catch up on pending assignments, review your syllabus, or prepare for upcoming exams!</p>
                </div>
              </div>
              <div className="holiday-actions">
                <Link className="btn btn--primary" to="/organizer">Check pending assignments</Link>
                <Link className="btn btn--ghost" to="/study-planner">View study planner</Link>
                <Link className="btn btn--ghost" to="/calendar">View academic calendar</Link>
              </div>
              <div className="holiday-recommendations">
                <h3>Recommended Activities for Your Holiday</h3>
                <ul className="holiday-recommendation-list">
                  <li><strong>Clear pending coursework:</strong> Review overdue tasks or assignments due soon.</li>
                  <li><strong>Syllabus catch-up:</strong> Check your syllabus tracker and prepare upcoming units.</li>
                  <li><strong>Exam readiness:</strong> Review study notes for your nearest upcoming examination.</li>
                </ul>
              </div>
            </section>
          ) : (
            <section className="today-section" aria-labelledby="today-classes-title">
              <div className="today-section__heading">
                <div>
                  <h2 id="today-classes-title">Today’s classes</h2>
                  <p>Plans are intentions only. Record actual attendance separately after class.</p>
                </div>
                <Link className="chip" to="/timetable">Edit timetable</Link>
              </div>
              {today.isSpecialWorkingDay && (
                <div className="special-working-banner card" style={{ marginBottom: '1rem', padding: '0.75rem 1rem', background: 'rgba(99, 102, 241, 0.08)', border: '1px solid rgba(99, 102, 241, 0.3)', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <span style={{ fontSize: '1.25rem' }}>⚡</span>
                  <div>
                    <strong style={{ display: 'block', fontSize: '0.9rem', color: 'var(--color-primary, #6366f1)' }}>Special Working Day Schedule</strong>
                    <span style={{ fontSize: '0.82rem', opacity: 0.85 }}>{today.specialDayMessage || 'Classes are active following the special academic calendar schedule.'}</span>
                  </div>
                </div>
              )}
              {classes.length ? <div className="today-class-list">{classes.map((item) => {
                const entryId = idOf(item.timetableEntry);
                const recordStatus = item.record?.status;
                const plan = item.plan?.intention || '';
                const busy = saving === entryId;
                const faculty = item.faculty || item.timetableEntry.teacher || item.subject.teacher || '';
                return <article className="today-class card" key={entryId}>
                  <div className="today-class__time">
                    <strong>{item.timetableEntry.startTime}</strong>
                    <span>to {item.timetableEntry.endTime}</span>
                    {item.timetableEntry.sessionType && (
                      <span className={`session-badge session-badge--${item.timetableEntry.sessionType.toLowerCase()}`}>
                        {item.timetableEntry.sessionType}
                      </span>
                    )}
                  </div>
                  <div className="today-class__details">
                    <h3>{item.subject.name}</h3>
                    <p>{item.subject.code}{item.timetableEntry.location ? ` · Room: ${item.timetableEntry.location}` : ''}{item.timetableEntry.sessionType ? ` · ${item.timetableEntry.sessionType}` : ''}</p>
                    <p className="today-class__faculty"><strong>Faculty:</strong> {faculty || 'Instructor unspecified'}</p>
                    <span className={`today-class__attendance today-class__attendance--${item.attendance?.level || 'no-data'}`}>{attendanceLabel(item.attendance)}</span>
                    {item.attendance?.warning && <p className={`today-class__warning today-class__warning--${item.attendance.level}`}>{item.attendance.warning}</p>}
                  </div>
                  <div className="today-class__actions">
                    {recordStatus ? (
                      /* Attendance is already recorded: display actual status and update options */
                      <>
                        <div className="today-class__status-row">
                          <span className={`today-class__recorded-badge today-class__recorded-badge--${recordStatus}`}>
                            {recordStatus === 'present' ? '✓ Present' : recordStatus === 'absent' ? '✗ Absent' : '🚫 Cancelled'}
                          </span>
                          <span className="today-class__recorded-label">Recorded</span>
                        </div>
                        <div className="today-class__actual-actions" aria-label="Update attendance">
                          {recordStatus !== 'present' && (
                            <button
                              type="button"
                              className="btn btn--present"
                              onClick={() => updateActual(item, 'present')}
                              disabled={busy}
                              title="Change attendance to Present"
                            >
                              Change to Present
                            </button>
                          )}
                          {recordStatus !== 'absent' && (
                            <button
                              type="button"
                              className="btn btn--absent"
                              onClick={() => updateActual(item, 'absent')}
                              disabled={busy}
                              title="Change attendance to Absent"
                            >
                              Change to Absent
                            </button>
                          )}
                          {recordStatus !== 'cancelled' && (
                            <button
                              type="button"
                              className="btn btn--cancelled"
                              onClick={() => updateActual(item, 'cancelled')}
                              disabled={busy}
                              title="Change attendance to Cancelled"
                            >
                              Change to Cancelled
                            </button>
                          )}
                          <button
                            type="button"
                            className="today-class__clear"
                            onClick={() => clearActual(item)}
                            disabled={busy}
                            title="Clear this attendance record"
                          >
                            Clear
                          </button>
                        </div>
                        <Link to="/attendance" className="today-class__att-link">Attendance analysis →</Link>
                      </>
                    ) : (
                      /* Attendance has not been recorded: display initial Mark Present / Absent and intention */
                      <>
                        <strong className="today-class__state">
                          {plan === 'attend' ? "I'll Attend" : plan === 'miss' ? "I'll Miss" : 'No intention recorded'}
                        </strong>
                        {plan === 'attend' && item.attendance?.projectedIfAttend != null && (
                          <span className="today-class__proj-note">Projected: {item.attendance.projectedIfAttend.toFixed(1)}%</span>
                        )}
                        {plan === 'miss' && item.attendance?.projectedIfMiss != null && (
                          <span className="today-class__proj-note today-class__proj-note--miss">Projected: {item.attendance.projectedIfMiss.toFixed(1)}%</span>
                        )}
                        <div className="today-class__actual-actions" aria-label="Mark daily attendance">
                          <button
                            type="button"
                            className="btn btn--present"
                            onClick={() => confirmActual(item, 'present')}
                            disabled={busy}
                            title="Mark Present (Conducted +1, Attended +1)"
                          >
                            Mark Present
                          </button>
                          <button
                            type="button"
                            className="btn btn--absent"
                            onClick={() => confirmActual(item, 'absent')}
                            disabled={busy}
                            title="Mark Absent (Conducted +1, Attended +0)"
                          >
                            Mark Absent
                          </button>
                          <button
                            type="button"
                            className="btn btn--cancelled"
                            onClick={() => confirmActual(item, 'cancelled')}
                            disabled={busy}
                            title="Mark Cancelled (Conducted +0, Attended +0)"
                          >
                            Mark Cancelled
                          </button>
                        </div>
                        <div className="today-class__plan-actions">
                          <div className="today-class__intentions-group" role="group" aria-label="Attendance intention">
                            <button
                              className={`btn ${plan === 'attend' ? 'btn--primary' : 'btn--ghost'}`}
                              type="button"
                              onClick={() => savePlan(item, 'attend')}
                              disabled={busy}
                            >
                              I'll Attend
                            </button>
                            <button
                              className={`btn ${plan === 'miss' ? 'btn--danger' : 'btn--ghost'}`}
                              type="button"
                              onClick={() => savePlan(item, 'miss')}
                              disabled={busy}
                            >
                              I'll Miss
                            </button>
                            {plan && (
                              <button
                                className="today-class__clear"
                                type="button"
                                onClick={() => savePlan(item, '')}
                                disabled={busy}
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </article>;
              })}</div> : (
                <div className="today-empty card">
                  {today.hasTimetable ? (
                    <>
                      <h3>No classes scheduled for today</h3>
                      <p>Enjoy your free day or prepare for your upcoming sessions.</p>
                      <Link className="btn btn--ghost" to="/timetable">View weekly timetable</Link>
                    </>
                  ) : (
                    <>
                      <h3>No timetable classes configured yet</h3>
                      <p>Add your weekly classes or import your timetable to get started.</p>
                      <Link className="btn btn--primary" to="/timetable">Set up timetable</Link>
                    </>
                  )}
                </div>
              )}
            </section>
          )}

          <section className="today-section" aria-labelledby="today-attendance-title">
            <div className="today-section__heading"><div><h2 id="today-attendance-title">Attendance to watch</h2><p>Based on confirmed present and absent records only. Plans do not affect these totals.</p></div><Link className="chip" to="/attendance">Attendance details</Link></div>
            {warnings.length ? <div className="today-warning-list">{warnings.map((item) => <article className={`today-warning card today-warning--${item.level}`} key={item.subject.id}>
              <strong>{item.subject.name} ({item.subject.code}) · {item.percentage.toFixed(1)}%</strong>
              <span>{item.warning}</span>
              <small>{item.attended} attended of {item.conducted} conducted · target {item.target}%</small>
            </article>)}</div> : <div className="today-empty card">
              <p>{today.summaries?.some((item) => item.percentage !== null) ? 'No subjects are below or near your attendance target.' : 'No confirmed attendance records yet. Attendance percentages will appear after you record classes.'}</p>
            </div>}
          </section>

          <section className="today-section" aria-labelledby="today-exams-title">
            <div className="today-section__heading"><div><h2 id="today-exams-title">Upcoming examinations</h2><p>From your saved exam schedule.</p></div><Link className="chip" to="/exams">View exams</Link></div>
            {today.upcomingExams.length ? <div className="today-exam-list">{today.upcomingExams.map((exam) => <article className="today-exam card" key={idOf(exam)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <strong>{exam.title}</strong>
                <span className="badge badge--primary">{getExamCountdown(exam.date)}</span>
              </div>
              <span>{exam.subject?.name || 'Subject not linked'}{exam.subject?.code ? ` (${exam.subject.code})` : ''}</span>
              <time dateTime={new Date(exam.date).toISOString()}>📅 {new Date(exam.date).toLocaleDateString(undefined, { dateStyle: 'medium' })}{exam.startTime ? ` · ⏰ ${exam.startTime}–${exam.endTime}` : ''}</time>
            </article>)}</div> : <div className="today-empty card"><p>No upcoming examinations are recorded.</p><Link to="/exams">Open exam schedule</Link></div>}
          </section>

          <section className="today-section today-organizer" aria-labelledby="today-organizer-title">
            <div className="today-section__heading">
              <div><h2 id="today-organizer-title">Tasks and deadlines</h2><p>Your assignments and personal tasks, shared with the Organizer page.</p></div>
              <Link className="chip" to="/organizer">Open Organizer</Link>
            </div>
            {organizerError && <div className="alert" role="alert">{organizerError}<button type="button" className="btn btn--ghost" onClick={loadOrganizerTasks}>Retry</button></div>}
            {organizerNotice && <p className="success-message" role="status">{organizerNotice}</p>}
            <div className="today-organizer__actions"><button className="btn btn--primary" type="button" onClick={() => setAddingTask((current) => !current)}>{addingTask ? 'Close quick add' : 'Quick add task'}</button><Link to="/organizer">Manage all tasks</Link></div>
            {addingTask && <TaskComposer subjects={dashboardSubjects} onSave={saveDashboardTask} onCancel={() => setAddingTask(false)} saving={taskSaving === 'new'} />}
            {organizerLoading ? <div className="today-loading"><Spinner label="Loading organizer tasks" /> Loading tasks…</div> : organizerTasks && <>
              {organizerTasks.overdue.length > 0 && <div className="today-organizer__group"><h3>Overdue · {organizerTasks.overdue.length}</h3>{organizerTasks.overdue.map((task) => <OrganizerTaskCard key={idOf(task)} task={task} today={date} compact onToggle={toggleDashboardTask} saving={taskSaving === String(idOf(task))} />)}</div>}
              <div className="today-organizer__group"><h3>Due today · {organizerTasks.today.length}</h3>{organizerTasks.today.length ? organizerTasks.today.map((task) => <OrganizerTaskCard key={idOf(task)} task={task} today={date} compact onToggle={toggleDashboardTask} saving={taskSaving === String(idOf(task))} />) : <p className="today-organizer__empty">No tasks due today.</p>}</div>
              <div className="today-organizer__group"><h3>Upcoming deadlines</h3>{organizerTasks.upcoming.length ? organizerTasks.upcoming.map((task) => <OrganizerTaskCard key={idOf(task)} task={task} today={date} compact onToggle={toggleDashboardTask} saving={taskSaving === String(idOf(task))} />) : <p className="today-organizer__empty">No upcoming deadlines recorded.</p>}</div>
            </>}
          </section>

          <section className="today-section today-study" aria-labelledby="today-study-title">
            <div className="today-section__heading">
              <div><h2 id="today-study-title">Study plan</h2><p>Today's planned sessions and the nearest examination.</p></div>
              <Link className="chip" to="/study-planner">Open Study Planner</Link>
            </div>
            {studyError && <div className="alert" role="alert">{studyError}<button type="button" className="btn btn--ghost" onClick={loadStudyDashboard}>Retry</button></div>}
            {studyLoading ? <div className="today-loading"><Spinner label="Loading study plan" /> Loading study plan…</div> : studyDashboard && <>
              {studyDashboard.nearestExam && <article className="today-study__exam card">
                <div><strong>Nearest exam: {studyDashboard.nearestExam.subject?.name || 'Subject'} · {studyDashboard.nearestExam.title}</strong><span>{new Date(studyDashboard.nearestExam.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span></div>
                {studyDashboard.preparation?.total ? <p>{studyDashboard.preparation.completed} of {studyDashboard.preparation.total} syllabus topics completed · {studyDashboard.preparation.percentage}%</p> : <p>No syllabus topics configured for this exam yet. <Link to="/syllabus">Add topics</Link>.</p>}
              </article>}
              {studyDashboard.sessions.length ? <div className="today-study__sessions">{studyDashboard.sessions.map((session) => <article className="today-study__session card" key={session._id}>
                <div><strong>{session.startTime} · {session.subject?.name || 'Subject'} · {session.topic?.topic || session.topicLabel}</strong><span>{session.topic?.unit || ''} · {session.durationMinutes} min</span></div>
                <div className="today-study__actions"><button type="button" onClick={() => updateStudySession(session, 'completed')} disabled={studySaving === session._id}>Complete</button><button type="button" onClick={() => updateStudySession(session, 'skipped')} disabled={studySaving === session._id}>Skip</button></div>
              </article>)}</div> : <div className="today-empty card">
                <p>{studyDashboard.nearestExam ? studyDashboard.hasAvailability ? 'No planned study sessions for today.' : 'Set your available study days and hours to create a plan.' : 'Add an exam to plan study sessions around its date.'}</p>
                <Link to="/study-planner">{studyDashboard.hasAvailability ? 'Review study plan' : 'Configure study availability'}</Link>
              </div>}
              {!studyDashboard.nearestExam && <p className="today-study__empty">No upcoming examination is recorded. <Link to="/exams">Add an exam</Link> to prepare a dated study plan.</p>}
            </>}
          </section>

          <section className="today-section today-syllabus" aria-labelledby="today-syllabus-title">
            <div className="today-section__heading">
              <div>
                <h2 id="today-syllabus-title">Syllabus Progress</h2>
                <p>Curriculum completion tracking across all your subjects.</p>
              </div>
              <Link className="chip" to="/syllabus">Open Syllabus</Link>
            </div>
            {syllabusLoading ? (
              <div className="today-loading"><Spinner label="Loading syllabus" /> Loading syllabus progress…</div>
            ) : syllabusSummary.total > 0 ? (
              <div className="dash-syllabus-card card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <span style={{ fontSize: '0.85rem', color: 'var(--muted)', display: 'block' }}>Overall Completion</span>
                    <strong style={{ fontSize: '1.6rem', fontWeight: 800 }}>{syllabusSummary.percentage}%</strong>
                  </div>
                  <span className="badge badge--valid">
                    {syllabusSummary.completed} of {syllabusSummary.total} topics covered
                  </span>
                </div>
                <div className="att-card__progress-wrap" style={{ margin: '0.6rem 0 1rem' }}>
                  <div className="att-card__progress-bar">
                    <div
                      className="att-card__progress-fill"
                      style={{ width: `${Math.min(syllabusSummary.percentage, 100)}%` }}
                    />
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem' }}>
                  {syllabusSummary.subjects.map(({ subject, total, completed, percentage }) => (
                    <div key={idOf(subject)} style={{ background: 'var(--paper)', padding: '0.65rem 0.8rem', borderRadius: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '140px' }} title={subject.name}>
                          {subject.name}
                        </span>
                        <span>{percentage}%</span>
                      </div>
                      <div className="att-card__progress-bar" style={{ height: '5px' }}>
                        <div
                          className="att-card__progress-fill"
                          style={{ width: `${Math.min(percentage, 100)}%` }}
                        />
                      </div>
                      <small style={{ color: 'var(--muted)', fontSize: '0.74rem', marginTop: '0.2rem', display: 'block' }}>
                        {completed} of {total} topics
                      </small>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="today-empty card">
                <p>No syllabus topics tracked yet. Add topics to monitor your curriculum progress.</p>
                <Link to="/syllabus">Set up syllabus topics</Link>
              </div>
            )}
          </section>
        </>}

        <section className="grid today-tools" aria-label="Acadova tools">
          {[
            { id: 'subjects', title: 'Subjects', text: 'Manage subject details, instructors, and credits.', to: '/subjects' },
            { id: 'calendar', title: 'Academic Calendar', text: 'Track holidays, deadlines, and college events.', to: '/calendar' },
            { id: 'syllabus', title: 'Syllabus', text: 'Organize topics and track subject-wise progress.', to: '/syllabus' },
            { id: 'study-planner', title: 'Study Planner', text: 'Build a study plan around your confirmed exams, syllabus, and timetable.', to: '/study-planner' },
          ].map((card) => <article key={card.id} className={`card card--${card.id}`}>
            <h2>{card.title}</h2><p>{card.text}</p><Link className="chip" to={card.to}>Open {card.title}</Link>
          </article>)}
        </section>
      </main>
    </div>
  );
}
