import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Brand from '../components/Brand';
import { Spinner } from '../components/Loaders';
import { useAuth } from '../context/AuthContext';
import { academicApi, noteApi } from '../lib/api';

const NAV_ITEMS = [
  { label: 'Dashboard', to: '/dashboard' },
  { label: 'Subjects', to: '/subjects' },
  { label: 'Timetable', to: '/timetable' },
  { label: 'Calendar', to: '/calendar' },
  { label: 'Exams', to: '/exams' },
  { label: 'Syllabus', to: '/syllabus' },
  { label: 'Attendance', to: '/attendance' },
  { label: 'Study Planner', to: '/study-planner' },
  { label: 'Organizer', to: '/organizer' },
  { label: 'Notes', to: '/notes' },
  { label: 'Copilot', to: '/copilot' },
];

const idOf = (item) => String(item?._id || item?.id || '');

export default function NotesPage() {
  const { user, logout } = useAuth();
  const [notes, setNotes] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [selectedSubject, setSelectedSubject] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Form draft state
  const [draft, setDraft] = useState({
    title: '',
    content: '',
    subject: '',
    tags: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [notesRes, subjectsRes] = await Promise.all([
        noteApi.list({
          subject: selectedSubject || undefined,
          search: searchQuery.trim() || undefined,
        }),
        academicApi.list('subjects'),
      ]);
      setNotes(notesRes.notes || []);
      setSubjects(subjectsRes.records || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [selectedSubject, searchQuery]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function startCreate() {
    setEditing(null);
    setDraft({ title: '', content: '', subject: selectedSubject || '', tags: '' });
    setCreating(true);
    setError('');
  }

  function startEdit(note) {
    setEditing(note);
    setDraft({
      title: note.title || '',
      content: note.content || '',
      subject: idOf(note.subject) || '',
      tags: Array.isArray(note.tags) ? note.tags.join(', ') : '',
    });
    setCreating(true);
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelComposer() {
    setCreating(false);
    setEditing(null);
    setDraft({ title: '', content: '', subject: '', tags: '' });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!draft.title.trim()) {
      setError('Please provide a note title.');
      return;
    }
    if (!draft.content.trim()) {
      setError('Please enter some note content.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');

    const tagsArray = draft.tags
      ? draft.tags.split(',').map((t) => t.trim()).filter(Boolean)
      : [];

    const payload = {
      title: draft.title.trim(),
      content: draft.content.trim(),
      subject: draft.subject || null,
      tags: tagsArray,
    };

    try {
      if (editing) {
        await noteApi.update(idOf(editing), payload);
        setNotice(`Note "${payload.title}" updated successfully.`);
      } else {
        await noteApi.create(payload);
        setNotice(`Note "${payload.title}" created successfully.`);
      }
      cancelComposer();
      await loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(note) {
    if (!window.confirm(`Are you sure you want to delete note "${note.title}"?`)) {
      return;
    }
    setError('');
    setNotice('');
    try {
      await noteApi.remove(idOf(note));
      setNotice('Note deleted.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  const subjectMap = useMemo(() => {
    return Object.fromEntries(subjects.map((s) => [idOf(s), s]));
  }, [subjects]);

  return (
    <div className="dash notes-page">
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
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.to}
                className={`dash__link${item.to === '/notes' ? ' dash__link--active' : ''}`}
                to={item.to}
              >
                {item.label}
              </Link>
            ))}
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
            <p className="eyebrow"><Link to="/dashboard">Dashboard</Link> / Academic Workspace</p>
            <h1 className="dash__title">Personal Notes</h1>
            <p className="dash__lead">Capture subject lecture notes, formulas, summaries, and revision pointers in one persistent place.</p>
          </div>
          {!creating && (
            <button className="btn btn--primary" type="button" onClick={startCreate}>
              + Create note
            </button>
          )}
        </div>

        {error && <div className="alert" role="alert">{error}</div>}
        {notice && <p className="success-message" role="status">{notice}</p>}

        {/* Note Composer / Editor */}
        {creating && (
          <section className="note-composer card" aria-label={editing ? 'Edit note' : 'Create new note'}>
            <div className="note-composer__header">
              <h2>{editing ? 'Edit Note' : 'Write a New Note'}</h2>
              <p>Organize key takeaways from class, lab sessions, or textbook reading.</p>
            </div>
            <form onSubmit={handleSubmit} className="note-composer__form">
              <div className="field">
                <label htmlFor="note-title">Title *</label>
                <input
                  id="note-title"
                  type="text"
                  required
                  maxLength="200"
                  placeholder="e.g. Unit 2: Relational Calculus and SQL Joins"
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                />
              </div>

              <div className="field">
                <label htmlFor="note-subject">Subject (optional)</label>
                <select
                  id="note-subject"
                  value={draft.subject}
                  onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
                >
                  <option value="">General / No specific subject</option>
                  {subjects.map((s) => (
                    <option key={idOf(s)} value={idOf(s)}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="note-content">Note Content *</label>
                <textarea
                  id="note-content"
                  rows="8"
                  required
                  maxLength="50000"
                  placeholder="Type your notes, equations, code examples, or exam tips here…"
                  value={draft.content}
                  onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                />
              </div>

              <div className="field">
                <label htmlFor="note-tags">Tags (comma-separated, optional)</label>
                <input
                  id="note-tags"
                  type="text"
                  placeholder="e.g. IAT-1, SQL, Formulas, Important"
                  value={draft.tags}
                  onChange={(e) => setDraft({ ...draft, tags: e.target.value })}
                />
              </div>

              <div className="note-composer__actions">
                <button className="btn btn--primary" type="submit" disabled={saving}>
                  {saving ? <Spinner label="Saving note" /> : editing ? 'Save changes' : 'Save note'}
                </button>
                <button className="btn btn--ghost" type="button" onClick={cancelComposer} disabled={saving}>
                  Cancel
                </button>
              </div>
            </form>
          </section>
        )}

        {/* Filter & Search Bar */}
        <section className="notes-controls card" aria-label="Notes filter and search">
          <div className="notes-controls__row">
            <div className="notes-search">
              <span className="notes-search__icon" aria-hidden="true">🔍</span>
              <input
                type="search"
                placeholder="Search notes by title, topic, or keyword…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search notes"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="notes-search__clear"
                  onClick={() => setSearchQuery('')}
                  title="Clear search"
                >
                  ×
                </button>
              )}
            </div>

            <div className="notes-filter-subject">
              <select
                value={selectedSubject}
                onChange={(e) => setSelectedSubject(e.target.value)}
                aria-label="Filter by subject"
              >
                <option value="">All Subjects ({notes.length})</option>
                {subjects.map((s) => (
                  <option key={idOf(s)} value={idOf(s)}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* Notes Grid / List */}
        <section className="notes-list-section" aria-live="polite">
          <div className="notes-list-header">
            <h2>
              {selectedSubject
                ? `${subjectMap[selectedSubject]?.name || 'Subject'} Notes`
                : 'All Notes'}
              {!loading && <span> · {notes.length} saved</span>}
            </h2>
            <span className="notes-sort-badge">Sorted by: Recently Updated</span>
          </div>

          {loading ? (
            <div className="academic-loading">
              <Spinner label="Loading notes" /> Loading your notes…
            </div>
          ) : notes.length ? (
            <div className="notes-grid">
              {notes.map((note) => {
                const sObj = note.subject;
                const updatedDate = new Date(note.updatedAt || note.createdAt);
                const dateStr = updatedDate.toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                });
                const timeStr = updatedDate.toLocaleTimeString(undefined, {
                  hour: '2-digit',
                  minute: '2-digit',
                });

                return (
                  <article className="note-card card" key={idOf(note)}>
                    <div className="note-card__top">
                      <div className="note-card__heading">
                        <h3>{note.title}</h3>
                        {sObj && (
                          <span className="badge badge--primary">
                            {sObj.code || sObj.name}
                          </span>
                        )}
                      </div>
                      <span className="note-card__timestamp">
                        {dateStr} · {timeStr}
                      </span>
                    </div>

                    <div className="note-card__body">
                      <p>{note.content}</p>
                    </div>

                    {note.tags && note.tags.length > 0 && (
                      <div className="note-card__tags">
                        {note.tags.map((tag) => (
                          <span className="tag-chip" key={tag}>
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="note-card__actions">
                      <button
                        type="button"
                        className="btn btn--ghost"
                        onClick={() => startEdit(note)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost note-card__delete-btn"
                        onClick={() => handleDelete(note)}
                      >
                        Delete
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="today-empty card">
              <h3>No notes found</h3>
              <p>
                {searchQuery || selectedSubject
                  ? 'No notes match your current filter or search criteria.'
                  : 'Start capturing lecture formulas, definitions, and revision takeaways.'}
              </p>
              <button className="btn btn--primary" type="button" onClick={startCreate}>
                Create your first note
              </button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
