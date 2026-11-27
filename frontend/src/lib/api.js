// Framework-agnostic API client. It only uses fetch, so the same module can be
// reused by the React Native app later (which would pass a Bearer token instead
// of relying on the browser's httpOnly cookie).
const DEFAULT_URL = typeof window !== 'undefined' ? '/api' : 'http://localhost:5000/api';
const BASE_URL = (import.meta.env.VITE_API_URL || DEFAULT_URL).replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, { status = 0, errors = {} } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors; // field-level messages, e.g. { email: '...' }
  }
}

async function request(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      // Sends and receives the httpOnly auth cookie.
      credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    console.error(`[Acadova API] ${method} ${path} connection error:`, err);
    throw new ApiError('Cannot reach the Acadova server. Check your connection and try again.');
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // Non-JSON response (e.g. proxy HTML response on gateway errors)
  }

  if (!response.ok) {
    let fallbackMessage = 'Something went wrong. Please try again.';
    if (response.status === 502 || response.status === 504) {
      fallbackMessage = 'Cannot connect to backend server. Please verify the backend is running.';
    } else if (response.status === 503) {
      fallbackMessage = 'Database service is temporarily unavailable. Please verify MongoDB is running.';
    } else if (response.status >= 500) {
      fallbackMessage = 'The server encountered an error. Please try again.';
    }
    throw new ApiError(data?.message || fallbackMessage, {
      status: response.status,
      errors: data?.errors,
    });
  }
  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body: body ?? {} }),
  put: (path, body) => request(path, { method: 'PUT', body: body ?? {} }),
  delete: (path) => request(path, { method: 'DELETE' }),
};

export const academicApi = {
  list: (resource) => api.get(`/academic/${resource}`),
  create: (resource, values) => api.post(`/academic/${resource}`, values),
  update: (resource, id, values) => api.put(`/academic/${resource}/${id}`, values),
  remove: (resource, id) => api.delete(`/academic/${resource}/${id}`),
};

export const attendanceApi = {
  today: (date) => api.get(`/attendance/today?date=${encodeURIComponent(date)}`),
  summary: () => api.get('/attendance/summary'),
  target: () => api.get('/attendance/target'),
  setTarget: (target) => api.put('/attendance/target', { target }),
  schedule: (from, days = 1) => api.get(`/attendance/schedule?from=${encodeURIComponent(from)}&days=${days}`),
  records: (arg) => {
    if (typeof arg === 'string' && arg) {
      return api.get(`/attendance/records?date=${encodeURIComponent(arg)}`);
    }
    if (arg && typeof arg === 'object') {
      const params = new URLSearchParams(Object.entries(arg).filter(([, v]) => v !== undefined && v !== null && v !== ''));
      const qs = params.toString();
      return api.get(`/attendance/records${qs ? `?${qs}` : ''}`);
    }
    return api.get('/attendance/records');
  },
  setIntention: (timetableEntry, date, intention) => api.put('/attendance/intentions', { timetableEntry, date, intention }),
  removeIntention: (id) => api.delete(`/attendance/intentions/${encodeURIComponent(id)}`),
  create: (values) => api.post('/attendance/records', values),
  update: (id, values) => api.put(`/attendance/records/${id}`, values),
  remove: (id) => api.delete(`/attendance/records/${id}`),
  project: (subject, attend, miss) => api.get(`/attendance/projection?subject=${encodeURIComponent(subject)}&attend=${attend}&miss=${miss}`),
  setBaseline: (values) => api.put('/attendance/baseline', values),
};

export const studyPlannerApi = {
  preferences: () => api.get('/study-planner/preferences'),
  savePreferences: (values) => api.put('/study-planner/preferences', values),
  overview: () => api.get('/study-planner/overview'),
  dashboard: () => api.get('/study-planner/dashboard'),
  sessions: () => api.get('/study-planner/sessions'),
  createSession: (values) => api.post('/study-planner/sessions', values),
  preview: () => api.post('/study-planner/preview', {}),
  generate: (values) => api.post('/study-planner/generate', values),
  updateSession: (id, values) => api.put(`/study-planner/sessions/${id}`, values),
  removeSession: (id) => api.delete(`/study-planner/sessions/${id}`),
};

export const organizerApi = {
  list: (filters = {}) => {
    const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    const query = params.toString();
    return api.get(`/tasks${query ? `?${query}` : ''}`);
  },
  create: (values) => api.post('/tasks', values),
  update: (id, values) => api.put(`/tasks/${encodeURIComponent(id)}`, values),
  remove: (id) => api.delete(`/tasks/${encodeURIComponent(id)}`),
};

export const noteApi = {
  list: (filters = {}) => {
    const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    const query = params.toString();
    return api.get(`/notes${query ? `?${query}` : ''}`);
  },
  create: (values) => api.post('/notes', values),
  update: (id, values) => api.put(`/notes/${encodeURIComponent(id)}`, values),
  remove: (id) => api.delete(`/notes/${encodeURIComponent(id)}`),
};

export const copilotApi = {
  ask: (question) => api.post('/copilot/ask', { question }),
};

export const documentImportApi = {
  async preview(kind, file, options = {}) {
    const extension = file.name.split('.').pop().toLowerCase();
    const mimeByExtension = { pdf: 'application/pdf', csv: 'text/csv', tsv: 'text/tab-separated-values', txt: 'text/plain', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    const query = options.semester ? `?semester=${encodeURIComponent(options.semester)}` : '';
    let response;
    try {
      response = await fetch(`${BASE_URL}/imports/${kind}/preview${query}`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': file.type || mimeByExtension[extension] || 'application/octet-stream',
          'X-File-Name': encodeURIComponent(file.name),
        },
        body: file,
      });
    } catch (err) {
      console.error(`[Acadova API] preview ${kind} failed:`, err);
      throw new ApiError('Cannot reach the Acadova server. Check your connection and try again.');
    }
    let data = null;
    try { data = await response.json(); } catch {}
    if (!response.ok) {
      let fallback = 'The document could not be processed.';
      if (response.status === 502 || response.status === 504) {
        fallback = 'Cannot connect to backend server. Please verify the backend is running.';
      } else if (response.status === 503) {
        fallback = 'Database service is temporarily unavailable. Please verify MongoDB is running.';
      } else if (response.status >= 500) {
        fallback = 'The server encountered an error processing the document.';
      }
      throw new ApiError(data?.message || fallback, { status: response.status, errors: data?.errors });
    }
    return data;
  },
  async previewTimetable(file) {
    const extension = file.name.split('.').pop().toLowerCase();
    const mimeByExtension = { pdf: 'application/pdf', csv: 'text/csv', tsv: 'text/tab-separated-values', txt: 'text/plain', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    let response;
    try {
      response = await fetch(`${BASE_URL}/imports/timetable/preview`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': mimeByExtension[extension] || file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
        body: file,
      });
    } catch (err) {
      console.error('[Acadova API] previewTimetable failed:', err);
      throw new ApiError('Cannot reach the Acadova server. Check your connection and try again.');
    }
    let data = null;
    try { data = await response.json(); } catch {}
    if (!response.ok) throw new ApiError(data?.message || 'The timetable file could not be processed.', { status: response.status, errors: data?.errors });
    return data;
  },
  getTimetableDraft: () => api.get('/imports/timetable/draft'),
  saveTimetableDraft: (draft) => api.post('/imports/timetable/draft', draft),
  deleteTimetableDraft: () => api.delete('/imports/timetable/draft'),
  confirmTimetableImport: (payload) => api.post('/imports/timetable/confirm', payload),
};

export const authApi = {
  register: (payload) => api.post('/auth/register', payload),
  login: (payload) => api.post('/auth/login', payload),
  logout: () => api.post('/auth/logout'),
  me: () => api.get('/auth/me'),
};
