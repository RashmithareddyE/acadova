const mongoose = require('mongoose');

const ownership = { user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true } };

const subjectSchema = new mongoose.Schema({
  ...ownership,
  name: { type: String, required: true, trim: true, maxlength: 100 },
  code: { type: String, required: true, trim: true, maxlength: 30 },
  teacher: { type: String, trim: true, maxlength: 100, default: '' },
  credits: { type: Number, required: true, min: 0, max: 60 },
  description: { type: String, trim: true, maxlength: 2000, default: '' },
  initialConducted: { type: Number, min: 0, default: 0 },
  initialAttended: { type: Number, min: 0, default: 0 },
  attendanceCountedThrough: { type: String, default: null, match: /^$|^\d{4}-\d{2}-\d{2}$/ },
}, { timestamps: true });
subjectSchema.index({ user: 1, code: 1 }, { unique: true });
subjectSchema.pre('validate', function validateBaseline() {
  if (this.initialAttended != null && this.initialConducted != null && this.initialAttended > this.initialConducted) {
    this.invalidate('initialAttended', 'Initial attended classes cannot exceed initial conducted classes.');
  }
});

const timetableSchema = new mongoose.Schema({
  ...ownership,
  subject: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
  weekday: { type: Number, required: true, min: 0, max: 6 },
  startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  endTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  location: { type: String, trim: true, maxlength: 120, default: '' },
  teacher: { type: String, trim: true, maxlength: 100, default: '' },
  sessionType: {
    type: String,
    enum: ['', 'lecture', 'lab', 'practical', 'tutorial', 'other'],
    default: '',
    set: (v) => (v == null ? '' : String(v).trim().toLowerCase()),
  },
}, { timestamps: true });
timetableSchema.pre('validate', function validateRange() {
  if (this.startTime && this.endTime && this.startTime >= this.endTime) this.invalidate('endTime', 'End time must be after start time.');
});

const calendarSchema = new mongoose.Schema({
  ...ownership,
  title: { type: String, required: true, trim: true, maxlength: 160 },
  type: {
    type: String,
    required: true,
    enum: [
      'event',
      'holiday',
      'deadline',
      'college',
      'working-saturday',
      'special-working-day',
      'cancelled-class',
      'semester-start',
      'semester-end',
      'exam',
      'practical-exam',
      'assessment',
      'academic-event',
      'tentative-exam',
    ],
  },
  date: { type: Date, required: true },
  endDate: { type: Date, default: null },
  description: { type: String, trim: true, maxlength: 2000, default: '' },
  academicYear: { type: String, default: '2026-27' },
  semester: { type: String, default: '' },
  isActive: { type: Boolean, default: true },
  isTentative: { type: Boolean, default: false },
}, { timestamps: true });
calendarSchema.pre('validate', function validateRange() {
  if (this.endDate && this.date && this.endDate < this.date) this.invalidate('endDate', 'End date must be on or after the start date.');
});

const examSchema = new mongoose.Schema({
  ...ownership,
  title: { type: String, required: true, trim: true, maxlength: 160 },
  type: { type: String, default: 'other', enum: ['midterm', 'final', 'quiz', 'practical', 'cie', 'see', 'assessment', 'other'] },
  subject: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
  date: { type: Date, required: true },
  endDate: { type: Date, default: null },
  startTime: { type: String, default: '', match: /^$|^([01]\d|2[0-3]):[0-5]\d$/ },
  endTime: { type: String, default: '', match: /^$|^([01]\d|2[0-3]):[0-5]\d$/ },
  venue: { type: String, trim: true, maxlength: 160, default: '' },
  notes: { type: String, trim: true, maxlength: 2000, default: '' },
  isPeriod: { type: Boolean, default: false },
  isTentative: { type: Boolean, default: false },
  academicYear: { type: String, default: '2026-27' },
  semester: { type: String, default: '' },
  calendarEvent: { type: mongoose.Schema.Types.ObjectId, ref: 'CalendarEvent', default: null },
  parentExamPeriod: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', default: null },
}, { timestamps: true });
examSchema.index({ user: 1, date: 1, startTime: 1 });
examSchema.pre('validate', function validateRange() {
  if (this.endDate && this.date && this.endDate < this.date) {
    this.invalidate('endDate', 'End date must be on or after the start date.');
  }
  if (this.startTime || this.endTime) {
    if (Boolean(this.startTime) !== Boolean(this.endTime)) this.invalidate('endTime', 'Enter both exam times or leave both blank.');
    if (this.startTime && this.endTime && this.startTime >= this.endTime) this.invalidate('endTime', 'End time must be after start time.');
  }
});

const syllabusSchema = new mongoose.Schema({
  ...ownership,
  subject: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
  unit: { type: String, required: true, trim: true, maxlength: 120 },
  topic: { type: String, required: true, trim: true, maxlength: 200 },
  completed: { type: Boolean, default: false },
  progress: { type: String, enum: ['not-started', 'in-progress', 'completed'], default: 'not-started' },
}, { timestamps: true });
syllabusSchema.index({ user: 1, subject: 1, unit: 1, topic: 1 }, { unique: true });

const subjectMappingSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true, default: null },
  institution: { type: String, trim: true, default: 'DSCE' },
  abbreviation: { type: String, required: true, trim: true, lowercase: true, index: true },
  subjectName: { type: String, required: true, trim: true },
  subjectCode: { type: String, required: true, trim: true },
  faculty: { type: String, trim: true, default: '' },
  facultyCandidates: [{ type: String, trim: true }],
  sessionType: { type: String, trim: true, default: 'lecture' },
  verified: { type: Boolean, default: true },
}, { timestamps: true });
subjectMappingSchema.index({ user: 1, institution: 1, abbreviation: 1 }, { unique: true });

const timetableDraftSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  rows: [{ type: mongoose.Schema.Types.Mixed }],
  warnings: [String],
  method: { type: String, default: '' },
  selectedSection: { type: String, default: '' },
  fileName: { type: String, default: '' },
  updatedAt: { type: Date, default: Date.now },
}, { timestamps: true });

module.exports = {
  Subject: mongoose.model('Subject', subjectSchema),
  TimetableEntry: mongoose.model('TimetableEntry', timetableSchema),
  CalendarEvent: mongoose.model('CalendarEvent', calendarSchema),
  Exam: mongoose.model('Exam', examSchema),
  SyllabusTopic: mongoose.model('SyllabusTopic', syllabusSchema),
  SubjectMapping: mongoose.model('SubjectMapping', subjectMappingSchema),
  TimetableDraft: mongoose.model('TimetableDraft', timetableDraftSchema),
};
