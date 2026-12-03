import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { academicApi, documentImportApi } from '../lib/api';
import { useAuth } from './AuthContext';

const ImportContext = createContext(null);

const ACADEMIC_KINDS = ['calendar', 'exams', 'syllabus'];
const DRAFT_STORAGE_KEY = 'acadova_timetable_draft';

const normalize = (value) => String(value || '').trim().toLowerCase();

function findSubject(item, subjects = []) {
  const code = normalize(item.subjectCode);
  const name = normalize(item.subjectName);
  const matches = subjects.filter((subject) => (
    (code && normalize(subject.code) === code) || (name && normalize(subject.name) === name)
  ));
  return matches.length === 1 ? String(matches[0]._id || matches[0].id) : '';
}

function createAcademicSlot() {
  return {
    file: null,
    semester: 'all',
    summary: null,
    rows: [],
    subjectInfo: { name: '', code: '' },
    method: '',
    notice: '',
    error: '',
    busy: false,
    phase: 'idle',
  };
}

function createTimetableSlot() {
  return {
    file: null,
    fileName: '',
    rows: [],
    method: '',
    warnings: [],
    selectedSection: '',
    notice: '',
    error: '',
    parsing: false,
    isImporting: false,
    draftRestored: false,
  };
}

function createInitialState() {
  return {
    calendar: createAcademicSlot(),
    exams: createAcademicSlot(),
    syllabus: createAcademicSlot(),
    timetable: createTimetableSlot(),
  };
}

export function ImportProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id || user?._id || null;
  const [imports, setImports] = useState(createInitialState);
  const importsRef = useRef(imports);
  importsRef.current = imports;

  const activeJobsRef = useRef(new Set());
  const onImportedCallbacksRef = useRef(new Map());
  const draftRestorePromiseRef = useRef(null);

  // Reset import state cleanly when signing out or switching accounts.
  const prevUserIdRef = useRef(userId);
  useEffect(() => {
    if (prevUserIdRef.current !== userId) {
      prevUserIdRef.current = userId;
      activeJobsRef.current.clear();
      draftRestorePromiseRef.current = null;
      setImports(createInitialState());
    }
  }, [userId]);

  const registerOnImported = useCallback((kind, callback) => {
    if (!callback) return () => {};
    onImportedCallbacksRef.current.set(kind, callback);
    return () => {
      if (onImportedCallbacksRef.current.get(kind) === callback) {
        onImportedCallbacksRef.current.delete(kind);
      }
    };
  }, []);

  const notifyImported = useCallback(async (kind) => {
    const callback = onImportedCallbacksRef.current.get(kind);
    if (typeof callback === 'function') {
      try {
        await callback();
      } catch (err) {
        console.warn(`[ImportContext] onImported (${kind}) warning:`, err);
      }
    }
  }, []);

  const updateSlot = useCallback((kind, updater) => {
    setImports((prev) => {
      const current = prev[kind];
      const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
      if (next === current) return prev;
      return { ...prev, [kind]: next };
    });
  }, []);

  const startAcademicPreview = useCallback(async (kind, file, { semester = 'all', subjects = [] } = {}) => {
    if (!ACADEMIC_KINDS.includes(kind)) return;
    const calendar = kind === 'calendar';
    const syllabus = kind === 'syllabus';

    if (!file) {
      updateSlot(kind, { error: `Choose a ${calendar ? 'calendar' : syllabus ? 'syllabus' : 'schedule'} file first.` });
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      updateSlot(kind, { error: 'Files must be 25 MB or smaller.' });
      return;
    }
    if (activeJobsRef.current.has(kind)) return;

    activeJobsRef.current.add(kind);
    updateSlot(kind, {
      file,
      semester,
      busy: true,
      phase: 'extracting',
      error: '',
      notice: '',
      rows: [],
      summary: null,
    });

    try {
      const result = await documentImportApi.preview(kind, file, { semester });
      const method = result?.extraction?.method || 'text extraction';
      const summary = result?.extraction?.summary || null;

      if (syllabus) {
        const subjectInfo = { name: result?.subjectName || '', code: result?.subjectCode || '' };
        const rows = (result?.topics || []).map((row, index) => ({
          ...row,
          key: `${Date.now()}-${index}`,
          subjectId: findSubject(result, subjects),
          saved: false,
        }));
        updateSlot(kind, {
          method,
          summary,
          subjectInfo,
          rows,
          notice: result?.message || 'Review and correct every entry before confirming.',
          error: '',
          busy: false,
          phase: 'idle',
        });
      } else {
        const rows = (result?.rows || []).map((row, index) => ({
          ...row,
          key: `${Date.now()}-${index}`,
          subjectId: calendar ? '' : findSubject(row, subjects),
          saved: false,
        }));
        updateSlot(kind, {
          method,
          summary,
          rows,
          notice: result?.message || 'Review and correct every entry before confirming.',
          error: '',
          busy: false,
          phase: 'idle',
        });
      }
    } catch (err) {
      console.error(`[AcademicImport] preview ${kind} error:`, err);
      updateSlot(kind, {
        error: err?.message || `Failed to extract ${calendar ? 'academic calendar' : kind} preview. Please check file format or try a clearer file.`,
        busy: false,
        phase: 'idle',
      });
    } finally {
      activeJobsRef.current.delete(kind);
    }
  }, [updateSlot]);

  const saveAcademicRows = useCallback(async (kind) => {
    if (!ACADEMIC_KINDS.includes(kind)) return;
    if (activeJobsRef.current.has(kind)) return;

    const slot = importsRef.current[kind];
    const calendar = kind === 'calendar';
    const syllabus = kind === 'syllabus';
    const pending = slot.rows.filter((row) => !row.saved);

    const invalid = pending.find((row) => {
      if (calendar) return !row.title?.trim() || !row.date || (row.endDate && row.endDate < row.date);
      if (!row.subjectId) return true;
      if (syllabus) return !row.unit?.trim() || !row.topic?.trim();
      return !row.title?.trim() || !row.date || (Boolean(row.startTime) !== Boolean(row.endTime)) || (row.startTime && row.endTime && row.startTime >= row.endTime);
    });

    if (invalid) {
      updateSlot(kind, {
        error: calendar
          ? 'Enter an event title and valid date range.'
          : !invalid.subjectId
            ? `Select or create a subject for ${invalid.subjectName || slot.subjectInfo.name || 'this entry'}.`
            : 'Complete the required fields and correct invalid dates or times.',
      });
      return;
    }

    activeJobsRef.current.add(kind);
    updateSlot(kind, { busy: true, phase: 'saving', error: '' });

    let saved = 0;
    const failures = [];

    try {
      for (const row of pending) {
        try {
          if (calendar) {
            await academicApi.create('calendar', {
              title: row.title.trim(),
              type: row.type || 'event',
              date: row.date,
              endDate: row.endDate || null,
              description: row.description || '',
              academicYear: row.academicYear || slot.summary?.academicYear || '2026-27',
              semester: row.semester || (slot.semester !== 'all' ? slot.semester : 'all'),
              isTentative: Boolean(row.isTentative),
            });
          } else if (syllabus) {
            await academicApi.create('syllabus', {
              subject: row.subjectId,
              unit: `${row.unit}${row.unitTitle ? `: ${row.unitTitle}` : ''}`,
              topic: row.topic,
            });
          } else {
            await academicApi.create('exams', {
              subject: row.subjectId,
              title: row.title,
              type: row.type,
              date: row.date,
              startTime: row.startTime || '',
              endTime: row.endTime || '',
              venue: row.venue || '',
              notes: row.notes || '',
            });
          }
          saved += 1;
          updateSlot(kind, (curr) => ({
            ...curr,
            rows: curr.rows.map((item) => (item.key === row.key ? { ...item, saved: true } : item)),
          }));
        } catch (err) {
          failures.push(`${row.sourceLine ? `Line ${row.sourceLine}: ` : ''}${err.message}`);
        }
      }

      await notifyImported(kind);
      updateSlot(kind, {
        busy: false,
        phase: 'idle',
        ...(failures.length
          ? { error: `${saved} saved. ${failures.join(' ')}` }
          : { notice: `${saved} ${calendar ? 'event(s)' : syllabus ? 'topic(s)' : 'exam(s)'} saved${calendar ? '.' : ' and linked to subjects.'}` }),
      });
    } finally {
      activeJobsRef.current.delete(kind);
    }
  }, [notifyImported, updateSlot]);

  const restoreTimetableDraftOnce = useCallback(async (subjects = []) => {
    const current = importsRef.current.timetable;
    if (current.draftRestored || current.parsing || current.isImporting || current.rows.length > 0) {
      return;
    }
    if (draftRestorePromiseRef.current) return draftRestorePromiseRef.current;

    const promise = (async () => {
      let localDraft = null;
      try {
        const stored = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (stored) localDraft = JSON.parse(stored);
      } catch (e) {
        console.warn('Could not read local draft:', e);
      }

      let serverDraft = null;
      try {
        const res = await documentImportApi.getTimetableDraft();
        if (res?.draft) serverDraft = res.draft;
      } catch (e) {
        console.warn('Could not fetch server draft:', e);
      }

      // Do not overwrite if user started an extraction while draft lookup was in flight.
      const latest = importsRef.current.timetable;
      if (latest.parsing || latest.isImporting || latest.rows.length > 0) {
        updateSlot('timetable', { draftRestored: true });
        return;
      }

      let bestDraft = null;
      if (localDraft && serverDraft) {
        const localTime = new Date(localDraft.updatedAt || 0).getTime();
        const serverTime = new Date(serverDraft.updatedAt || 0).getTime();
        bestDraft = localTime >= serverTime ? localDraft : serverDraft;
      } else {
        bestDraft = serverDraft || localDraft;
      }

      if (bestDraft && Array.isArray(bestDraft.rows) && bestDraft.rows.length > 0) {
        updateSlot('timetable', {
          rows: bestDraft.rows.map((row, index) => ({
            ...row,
            key: row.key || row.id || `draft-${row.weekday ?? 'd'}-${row.startTime || 't'}-${row.endTime || 't'}-${index + 1}`,
            sourceLine: row.sourceLine || index + 1,
            subjectId: row.subjectId || findSubject(row, subjects),
            saved: Boolean(row.saved),
          })),
          warnings: bestDraft.warnings || [],
          method: bestDraft.method || '',
          selectedSection: bestDraft.selectedSection || '',
          fileName: bestDraft.fileName || '',
          notice: 'Restored your latest corrected timetable draft.',
          draftRestored: true,
        });
      } else {
        updateSlot('timetable', { draftRestored: true });
      }
    })();

    draftRestorePromiseRef.current = promise;
    try {
      await promise;
    } finally {
      draftRestorePromiseRef.current = null;
    }
  }, [updateSlot]);

  const startTimetablePreview = useCallback(async (file, subjects = []) => {
    if (!file) {
      updateSlot('timetable', { error: 'Choose a timetable file first.' });
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      updateSlot('timetable', { error: 'Files must be 25 MB or smaller.' });
      return;
    }
    if (activeJobsRef.current.has('timetable')) return;

    activeJobsRef.current.add('timetable');
    updateSlot('timetable', {
      file,
      fileName: file.name,
      error: '',
      notice: '',
      rows: [],
      warnings: [],
      parsing: true,
      draftRestored: true,
    });

    try {
      const result = await documentImportApi.previewTimetable(file);
      const extractedRows = result.rows || [];
      const sections = [...new Set(extractedRows.map((row) => row.section).filter(Boolean))];
      const mappedRows = extractedRows.map((row, index) => ({
        ...row,
        key: row.id || `${Date.now()}-${index}`,
        sourceLine: index + 1,
        subjectId: findSubject(row, subjects),
        saved: false,
        rawText: row.rawText || row.originalText || row.subjectName,
        confidence: Number.isFinite(row.confidence) ? row.confidence : 100,
        facultyCandidates: row.facultyCandidates || (row.teacher ? [row.teacher] : []),
      }));

      updateSlot('timetable', {
        method: result.extraction?.method || 'text extraction',
        warnings: result.extraction?.warnings || [],
        selectedSection: sections.length > 1 ? sections[0] : '',
        rows: mappedRows,
        notice: result.message || 'Review every row before saving.',
        error: '',
        parsing: false,
      });
    } catch (err) {
      updateSlot('timetable', {
        error: err.message,
        parsing: false,
      });
    } finally {
      activeJobsRef.current.delete('timetable');
    }
  }, [updateSlot]);

  const confirmTimetableSave = useCallback(async (classesToImport) => {
    if (activeJobsRef.current.has('timetable')) return;

    if (!classesToImport.length) {
      updateSlot('timetable', { error: 'No timetable rows found to import.' });
      return;
    }

    const hardInvalid = classesToImport.find((row) => {
      if (!row.subjectName?.trim() && !row.subjectCode?.trim()) return true;
      if (row.weekday == null || row.weekday === '' || !Number.isInteger(Number(row.weekday)) || Number(row.weekday) < 0 || Number(row.weekday) > 6) return true;
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(row.startTime || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.endTime || '') || row.startTime >= row.endTime) return true;
      return false;
    });

    if (hardInvalid) {
      const desc = !hardInvalid.subjectName?.trim() && !hardInvalid.subjectCode?.trim()
        ? 'missing subject name or code'
        : (hardInvalid.weekday == null || hardInvalid.weekday === '')
        ? 'missing weekday'
        : 'missing or invalid start/end time';
      updateSlot('timetable', {
        error: `Cannot import: Row #${hardInvalid.sourceLine || 'unknown'} has ${desc}. Please correct or remove invalid rows first.`,
      });
      return;
    }

    activeJobsRef.current.add('timetable');
    updateSlot('timetable', { isImporting: true, error: '', notice: '' });

    try {
      const result = await documentImportApi.confirmTimetableImport({
        rows: classesToImport,
        autoCreateSubjects: true,
      });

      try { localStorage.removeItem(DRAFT_STORAGE_KEY); } catch {}
      await documentImportApi.deleteTimetableDraft().catch(() => {});

      updateSlot('timetable', (curr) => ({
        ...curr,
        rows: curr.rows.map((item) => ({ ...item, saved: true })),
      }));

      await notifyImported('timetable');

      const createdNote = result?.createdSubjectsCount > 0 ? ` and created ${result.createdSubjectsCount} new subject(s)` : '';
      updateSlot('timetable', {
        isImporting: false,
        notice: `Successfully imported ${result?.count ?? classesToImport.length} timetable class(es)${createdNote} into Acadova!`,
      });
    } catch (err) {
      console.error('Confirm and Import error:', err);
      updateSlot('timetable', {
        isImporting: false,
        error: err?.message || 'Failed to import timetable to Acadova. Check server connection or logs.',
      });
    } finally {
      activeJobsRef.current.delete('timetable');
    }
  }, [notifyImported, updateSlot]);

  const discardTimetableDraft = useCallback(async () => {
    updateSlot('timetable', {
      rows: [],
      warnings: [],
      method: '',
      notice: '',
      error: '',
      file: null,
      fileName: '',
    });
    try { localStorage.removeItem(DRAFT_STORAGE_KEY); } catch {}
    await documentImportApi.deleteTimetableDraft().catch(() => {});
  }, [updateSlot]);

  const value = useMemo(() => ({
    imports,
    updateSlot,
    registerOnImported,
    startAcademicPreview,
    saveAcademicRows,
    restoreTimetableDraftOnce,
    startTimetablePreview,
    confirmTimetableSave,
    discardTimetableDraft,
  }), [
    imports,
    updateSlot,
    registerOnImported,
    startAcademicPreview,
    saveAcademicRows,
    restoreTimetableDraftOnce,
    startTimetablePreview,
    confirmTimetableSave,
    discardTimetableDraft,
  ]);

  return <ImportContext.Provider value={value}>{children}</ImportContext.Provider>;
}

export function useImports() {
  const ctx = useContext(ImportContext);
  if (!ctx) throw new Error('useImports must be used inside <ImportProvider>');
  return ctx;
}
