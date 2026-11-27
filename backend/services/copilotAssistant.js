const { Subject, TimetableEntry, Exam, SyllabusTopic } = require('../models/Academic');
const Attendance = require('../models/Attendance');
const User = require('../models/User');
const OrganizerTask = require('../models/OrganizerTask');
const { StudySession } = require('../models/StudyPlanner');
const Note = require('../models/Note');
const { summarizeStatuses, attendanceInsight } = require('./attendanceCalculator');
const { applicationDateString, timetableWeekdayForDate } = require('../utils/applicationDate');

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function normalize(value = '') {
  return String(value).trim().toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
}

function formatPercentage(value) {
  return value === null || value === undefined ? 'No data' : `${Number(value).toFixed(1)}%`;
}

function subjectLabel(subject) {
  if (!subject) return 'your subject';
  const name = subject.name || 'Unknown';
  return subject.code ? `${name} (${subject.code})` : name;
}

function toMinutes(time) {
  const [h, m] = String(time || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function fromMinutes(totalMinutes) {
  const h = Math.floor(totalMinutes / 60) % 24;
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getTodayClasses(entries) {
  const today = applicationDateString();
  const weekday = timetableWeekdayForDate(today);
  return entries
    .filter((entry) => Number(entry.weekday) === weekday)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

function getExamDaysRemaining(dateValue) {
  if (!dateValue) return 0;
  const todayStr = applicationDateString();
  const today = new Date(`${todayStr}T00:00:00.000Z`);
  const dateStr = dateValue instanceof Date
    ? dateValue.toISOString().slice(0, 10)
    : String(dateValue).slice(0, 10);
  const examDate = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(examDate.getTime())) return 0;
  return Math.max(0, Math.ceil((examDate - today) / 86400000));
}

function findSubjectMatch(question, subjects) {
  const normalizedQuestion = normalize(question);
  const exact = subjects.filter((subject) => {
    const haystacks = [subject.name, subject.code, `${subject.name} ${subject.code}`];
    return haystacks.some((value) => normalize(value) && normalizedQuestion.includes(normalize(value)));
  });
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return 'ambiguous';

  const tokens = normalizedQuestion.split(' ');
  const candidate = subjects.find((subject) => {
    const parts = [subject.name, subject.code].flatMap((value) => normalize(value).split(' '));
    return tokens.some((token) => token.length > 2 && parts.includes(token));
  });
  return candidate || null;
}

function buildAttendanceAnswer(subject, summary, target) {
  if (!summary || summary.percentage === null) {
    return `${subjectLabel(subject)} has no confirmed attendance records yet.`;
  }
  if (summary.classesToRecover > 0) {
    return `${subjectLabel(subject)} is at ${formatPercentage(summary.percentage)}. Attend ${summary.classesToRecover} more class${summary.classesToRecover === 1 ? '' : 'es'} to reach ${target}%.`;
  }
  if (summary.percentage >= target) {
    return `${subjectLabel(subject)} is at ${formatPercentage(summary.percentage)} and is already meeting your ${target}% target.`;
  }
  return `${subjectLabel(subject)} is at ${formatPercentage(summary.percentage)}. You can miss up to ${summary.additionalAbsencesAllowed} more class${summary.additionalAbsencesAllowed === 1 ? '' : 'es'} and stay above ${target}%.`;
}

async function buildContext(userId) {
  const todayIso = applicationDateString();
  const [subjects, timetable, attendanceRecords, exams, syllabusTopics, studySessions, tasks, notes, user] = await Promise.all([
    Subject.find({ user: userId }).sort({ name: 1 }).lean(),
    TimetableEntry.find({ user: userId }).populate('subject', 'name code').sort({ weekday: 1, startTime: 1 }).lean(),
    Attendance.find({ user: userId }).populate('subject', 'name code').sort({ date: -1 }).lean(),
    Exam.find({ user: userId }).populate('subject', 'name code').sort({ date: 1, startTime: 1 }).lean(),
    SyllabusTopic.find({ user: userId }).populate('subject', 'name code').sort({ unit: 1, topic: 1 }).lean(),
    StudySession.find({ user: userId, date: todayIso, status: 'planned' }).populate('subject', 'name code').populate('exam', 'title date type').populate('topic', 'unit topic').sort({ startTime: 1 }).lean(),
    OrganizerTask.find({ user: userId, status: 'pending' }).sort({ dueDate: 1, dueTime: 1 }).lean(),
    Note.find({ user: userId }).populate('subject', 'name code').sort({ updatedAt: -1 }).lean(),
    User.findById(userId).select('attendanceTarget').lean(),
  ]);

  return {
    subjects,
    timetable,
    attendanceRecords,
    exams,
    syllabusTopics,
    studySessions,
    tasks,
    notes,
    target: user?.attendanceTarget || 75,
  };
}

async function askAcademicQuestion({ userId, question }) {
  if (typeof question !== 'string' || !question.trim()) {
    return {
      intent: 'clarify',
      answer: 'Ask me about today\'s classes, attendance, exams, assignments, syllabus progress, or study plan.',
      actions: [{ label: 'Open dashboard', to: '/dashboard' }],
    };
  }

  const context = await buildContext(userId);
  const text = question.trim();

  if (/(how do i use acadova|what can you do|how to use|help me)/i.test(text)) {
    return {
      intent: 'usage',
      answer: 'I can help you check today\'s classes, attendance, upcoming exams, pending tasks, syllabus progress, and today\'s study sessions. Try asking: “What classes do I have today?” or “What is my DBMS attendance?”',
      actions: [{ label: 'View dashboard', to: '/dashboard' }, { label: 'Open Study Planner', to: '/study-planner' }],
    };
  }

  // 1. Study Plan (Check before general timetable so "what should I study today" matches study plan)
  if (/(study plan|study today|today.*study|study session|sessions today|what should i study|what to study)/i.test(text)) {
    if (!context.studySessions.length) {
      return {
        intent: 'study-plan',
        answer: 'There are no study sessions planned for today yet. Open the Study Planner to create a plan based on your upcoming exams and syllabus.',
        actions: [{ label: 'Open Study Planner', to: '/study-planner' }],
      };
    }
    const sessionsText = context.studySessions.map((session) => {
      const subject = subjectLabel(session.subject);
      const examName = session.exam ? session.exam.title : 'study block';
      const startMin = toMinutes(session.startTime);
      const duration = Number(session.durationMinutes) || 45;
      const endTime = fromMinutes(startMin + duration);
      return `${subject} · ${session.startTime}–${endTime} · ${examName}`;
    }).join('; ');
    return {
      intent: 'study-plan',
      answer: `Today's study plan includes: ${sessionsText}.`,
      actions: [{ label: 'Open Study Planner', to: '/study-planner' }],
    };
  }

  // 2. Timetable / Schedule Queries
  if (
    /(today.*(class|classes|timetable|schedule)|classes.*today|timetable.*today|today's classes)/i.test(text)
    || (/(class|classes|timetable|schedule)/i.test(text) && /(today|todays|now)/i.test(text))
    || (/(what classes|classes do i have|show.*timetable|view.*timetable|my schedule|my timetable|what is my timetable)/i.test(text))
    || (/classes.*(attend|have).*today/i.test(text))
  ) {
    const todayEntries = getTodayClasses(context.timetable);
    if (!todayEntries.length) {
      return {
        intent: 'timetable',
        answer: 'You do not have any classes scheduled for today. You can add or review your timetable from the timetable page.',
        actions: [{ label: 'Open timetable', to: '/timetable' }],
      };
    }
    const list = todayEntries.map((entry) => `${entry.subject?.name || 'Subject'} · ${entry.startTime}–${entry.endTime}${entry.location ? ` at ${entry.location}` : ''}`).join('; ');
    return {
      intent: 'timetable',
      answer: `Your classes today are: ${list}.`,
      actions: [{ label: 'Open timetable', to: '/timetable' }],
    };
  }

  // 2. Exam Queries
  if (/(exam|upcoming examination|coming up next|next exam|examination schedule)/i.test(text)) {
    const todayStr = applicationDateString();
    const upcomingExams = context.exams.filter((exam) => {
      const dStr = exam.date instanceof Date ? exam.date.toISOString().slice(0, 10) : String(exam.date).slice(0, 10);
      return dStr >= todayStr;
    });
    if (!upcomingExams.length) {
      return {
        intent: 'exams',
        answer: 'You do not have any upcoming exams configured yet. Add exam data to the exam page to track them here.',
        actions: [{ label: 'Open exams', to: '/exams' }],
      };
    }
    const nextExam = upcomingExams[0];
    const nextDays = getExamDaysRemaining(nextExam.date);
    const examList = upcomingExams.slice(0, 3).map((exam) => `${exam.subject?.name || 'Subject'} · ${exam.title} · ${new Date(exam.date).toLocaleDateString(undefined, { dateStyle: 'medium' })} (${getExamDaysRemaining(exam.date)} days left)`).join('; ');
    return {
      intent: 'exams',
      answer: `Your next exam is ${nextExam.title} for ${subjectLabel(nextExam.subject)} on ${new Date(nextExam.date).toLocaleDateString(undefined, { dateStyle: 'medium' })}. That is ${nextDays} day${nextDays === 1 ? '' : 's'} away. Upcoming exams: ${examList}.`,
      actions: [{ label: 'Open exams', to: '/exams' }],
    };
  }

  // 3. Tasks & Assignments
  if (/(assignment|assignments|task|tasks|deadline|due|homework|to-do|todo)/i.test(text)) {
    if (!context.tasks.length) {
      return {
        intent: 'tasks',
        answer: 'There are no pending assignments or tasks right now. Add one under the organizer to track deadlines.',
        actions: [{ label: 'Open organizer', to: '/organizer' }],
      };
    }
    const upcomingTasks = context.tasks.slice(0, 3).map((task) => `${task.title} (due ${task.dueDate}${task.dueTime ? ` at ${task.dueTime}` : ''})`).join('; ');
    return {
      intent: 'tasks',
      answer: `You have ${context.tasks.length} pending assignment${context.tasks.length === 1 ? '' : 's'}: ${upcomingTasks}.`,
      actions: [{ label: 'Open organizer', to: '/organizer' }],
    };
  }

  // 4. Syllabus Progress
  if (/(syllabus|topic|progress|completed|what have i studied|study progress)/i.test(text)) {
    if (!context.syllabusTopics.length) {
      return {
        intent: 'syllabus',
        answer: 'You do not have any syllabus topics configured yet. Add topics under the syllabus page to track your progress.',
        actions: [{ label: 'Open syllabus', to: '/syllabus' }],
      };
    }
    const bySubject = new Map();
    for (const topic of context.syllabusTopics) {
      const key = String(topic.subject?._id || topic.subject);
      const existing = bySubject.get(key) || { subject: topic.subject, total: 0, completed: 0 };
      existing.total += 1;
      if (topic.completed || topic.progress === 'completed') existing.completed += 1;
      bySubject.set(key, existing);
    }
    const subjectProgress = [...bySubject.values()].map((entry) => {
      const name = subjectLabel(entry.subject);
      const percent = entry.total ? Math.round((entry.completed / entry.total) * 100) : 0;
      return `${name}: ${percent}% complete (${entry.completed}/${entry.total})`;
    }).join('; ');
    return {
      intent: 'syllabus',
      answer: `Your syllabus progress is: ${subjectProgress}.`,
      actions: [{ label: 'Open syllabus', to: '/syllabus' }],
    };
  }

  // 6. Notes Queries
  if (/\b(?:personal notes?|my notes?|notes)\b/i.test(text)) {
    if (context.notes && context.notes.length > 0) {
      const recent = context.notes.slice(0, 3).map((n) => `“${n.title}”${n.subject?.code ? ` (${n.subject.code})` : ''}`).join(', ');
      return {
        intent: 'notes',
        answer: `You have ${context.notes.length} personal note${context.notes.length === 1 ? '' : 's'} saved: ${recent}. Open Personal Notes to review, search, or write new notes.`,
        actions: [{ label: 'Open Personal Notes', to: '/notes' }],
      };
    }
    return {
      intent: 'notes',
      answer: 'You have no personal notes saved yet. Open the Personal Notes module to write notes organized by subject.',
      actions: [{ label: 'Open Personal Notes', to: '/notes' }],
    };
  }

  // 7. Attendance Queries
  const subjectMatch = findSubjectMatch(text, context.subjects);
  if (/(attendance|attend|miss|target|75|80|recover|bunk)/i.test(text)) {
    if (!context.subjects.length) {
      return {
        intent: 'attendance',
        answer: 'There are no subjects configured yet. Add subjects first, then I can check their attendance.',
        actions: [{ label: 'Open subjects', to: '/subjects' }],
      };
    }

    if (!subjectMatch && context.subjects.length > 1 && /(?:attendance|attend|miss|target|classes can i miss|more classes)/i.test(text)) {
      return {
        intent: 'clarify',
        answer: `Which subject do you mean? I can check ${context.subjects.map((subject) => subjectLabel(subject)).join(', ')}.`,
        actions: context.subjects.slice(0, 3).map((subject) => ({ label: subjectLabel(subject), to: '/attendance' })),
      };
    }

    const selectedSubject = subjectMatch === 'ambiguous' ? null : (subjectMatch || context.subjects[0]);
    if (!selectedSubject) {
      return {
        intent: 'clarify',
        answer: 'I can check attendance for one subject at a time. Which subject would you like me to review?',
        actions: context.subjects.slice(0, 4).map((subject) => ({ label: subjectLabel(subject), to: '/attendance' })),
      };
    }

    let relevantRecords = context.attendanceRecords.filter((record) => {
      const id = record.subject?._id || record.subject;
      return String(id) === String(selectedSubject._id || selectedSubject.id);
    });
    if (selectedSubject.attendanceCountedThrough) {
      relevantRecords = relevantRecords.filter((record) => record.date && record.date > selectedSubject.attendanceCountedThrough);
    }
    const statuses = relevantRecords.map((record) => record.status).filter(Boolean);
    const baseline = {
      attended: selectedSubject.initialAttended || 0,
      conducted: selectedSubject.initialConducted || 0,
    };
    const summary = summarizeStatuses(statuses, context.target, baseline);
    if (!statuses.length && !baseline.conducted) {
      return {
        intent: 'attendance',
        answer: `I do not have any attendance records or baseline for ${subjectLabel(selectedSubject)} yet. Add a class record or previous attendance in the attendance page to start tracking it.`,
        actions: [{ label: 'View attendance', to: '/attendance' }],
      };
    }

    if (/(how many more classes|need to reach|recover|classes to reach|reach [0-9]+%|target)/i.test(text)) {
      if (summary.classesToRecover > 0) {
        return {
          intent: 'attendance',
          answer: `${subjectLabel(selectedSubject)} is at ${formatPercentage(summary.percentage)}. You need to attend ${summary.classesToRecover} more class${summary.classesToRecover === 1 ? '' : 'es'} to reach ${context.target}%.`,
          actions: [{ label: 'Open attendance', to: '/attendance' }],
        };
      }
      return {
        intent: 'attendance',
        answer: `${subjectLabel(selectedSubject)} is already meeting ${context.target}% with ${formatPercentage(summary.percentage)} attendance, so no extra attendances are required.`,
        actions: [{ label: 'View attendance', to: '/attendance' }],
      };
    }

    if (/(miss|can i miss|more classes can i miss|safe to miss)/i.test(text)) {
      return {
        intent: 'attendance',
        answer: `${subjectLabel(selectedSubject)} is at ${formatPercentage(summary.percentage)}. You can miss ${summary.additionalAbsencesAllowed} more class${summary.additionalAbsencesAllowed === 1 ? '' : 'es'} and still remain at or above ${context.target}%.`,
        actions: [{ label: 'Open attendance', to: '/attendance' }],
      };
    }

    return {
      intent: 'attendance',
      answer: `${subjectLabel(selectedSubject)} attendance is ${formatPercentage(summary.percentage)} (${summary.attended} attended, ${summary.missed} missed, ${summary.conducted} total classes recorded). ${attendanceInsight(summary).warning ? ` ${attendanceInsight(summary).warning}` : ''}`.trim(),
      actions: [{ label: 'View attendance', to: '/attendance' }],
    };
  }

  // 8. Academic Question Answering, Topic Explanations & Study Assistance (AI Copilot)
  const aiAnswer = await callAiTutor(text, context);
  if (aiAnswer) {
    return {
      intent: 'academic-ai',
      answer: aiAnswer,
      actions: [{ label: 'Open Study Planner', to: '/study-planner' }, { label: 'Open Personal Notes', to: '/notes' }],
    };
  }

  const localAnswer = localAcademicKnowledge(text);
  if (localAnswer) {
    return localAnswer;
  }

  return {
    intent: 'general',
    answer: 'I can help with today\'s timetable, attendance, class targets, exams, assignments, syllabus progress, personal notes, or your study plan. Try a question like “What classes do I have today?”, “What is my DBMS attendance?”, or “Explain Normalization in DBMS”.',
    actions: [{ label: 'Open dashboard', to: '/dashboard' }, { label: 'Open Study Planner', to: '/study-planner' }],
  };
}

async function callAiTutor(question, context) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || apiKey.startsWith('sk-placeholder')) return null;

  try {
    const subjectsList = (context.subjects || []).map((s) => `${s.name} (${s.code || ''})`).join(', ');
    const relevantNotes = (context.notes || []).filter((n) => {
      const q = question.toLowerCase();
      return (n.title && q.includes(n.title.toLowerCase())) ||
             (n.subject?.name && q.includes(n.subject.name.toLowerCase())) ||
             (n.tags && n.tags.some((t) => q.includes(t.toLowerCase())));
    }).slice(0, 3);

    let notesContext = '';
    if (relevantNotes.length > 0) {
      notesContext = `\nStudent's saved personal notes for reference:\n${relevantNotes.map((n) => `- ${n.title}: ${n.content.slice(0, 300)}`).join('\n')}`;
    }

    const systemPrompt = `You are Acadova's expert AI Academic Copilot for engineering students at Dayananda Sagar College of Engineering (DSCE), CSE.
The student is currently enrolled in: ${subjectsList || 'Computer Science subjects'}.${notesContext}
Answer academic questions, explain concepts, provide study tips, or clarify technical topics concisely, accurately, and helpfully in 2 to 3 structured paragraphs.`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: question },
        ],
        max_tokens: 500,
        temperature: 0.6,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return null;
    const data = await res.json();
    const answer = data.choices?.[0]?.message?.content;
    return answer ? answer.trim() : null;
  } catch (err) {
    return null;
  }
}

function localAcademicKnowledge(text) {
  const q = text.toLowerCase();
  if (/normalization|1nf|2nf|3nf|bcnf/i.test(q)) {
    return {
      intent: 'academic-topic',
      answer: 'Normalization in DBMS reduces data redundancy and prevents insertion, update, and deletion anomalies. 1NF mandates atomic values; 2NF removes partial functional dependencies on a candidate key; 3NF removes transitive dependencies; BCNF enforces that for any functional dependency X → Y, X must be a superkey.',
      actions: [{ label: 'Open Syllabus', to: '/syllabus' }, { label: 'Open Personal Notes', to: '/notes' }],
    };
  }
  if (/acid|transaction/i.test(q)) {
    return {
      intent: 'academic-topic',
      answer: 'ACID properties govern database reliability: Atomicity (the transaction completes entirely or not at all), Consistency (the database transitions from one valid state to another), Isolation (concurrent transactions execute independently), and Durability (committed data survives system crashes).',
      actions: [{ label: 'Open Syllabus', to: '/syllabus' }],
    };
  }
  if (/dfa|nfa|finite automat/i.test(q)) {
    return {
      intent: 'academic-topic',
      answer: 'In Theory of Computation, a Deterministic Finite Automaton (DFA) contains exactly one deterministic transition per state and input symbol without epsilon transitions. A Non-deterministic Finite Automaton (NFA) allows zero, one, or multiple transitions or epsilon moves. By subset construction, every NFA can be converted to an equivalent DFA, and both accept regular languages.',
      actions: [{ label: 'Open Syllabus', to: '/syllabus' }],
    };
  }
  if (/pumping lemma/i.test(q)) {
    return {
      intent: 'academic-topic',
      answer: 'The Pumping Lemma for Regular Languages states that every regular language L has a pumping length p such that any string s in L with length ≥ p can be decomposed into s = xyz where |y| > 0, |xy| ≤ p, and xy^i z is in L for all i ≥ 0. It is employed by contradiction to demonstrate that a language is non-regular.',
      actions: [{ label: 'Open Syllabus', to: '/syllabus' }],
    };
  }
  if (/deadlock|banker.*algorithm/i.test(q)) {
    return {
      intent: 'academic-topic',
      answer: 'In Operating Systems, deadlock is a situation where processes are permanently blocked because each holds resources needed by others. The four Coffman conditions are Mutual Exclusion, Hold & Wait, No Preemption, and Circular Wait. The Banker’s Algorithm performs safe-state analysis before allocating resources to prevent deadlocks.',
      actions: [{ label: 'Open Syllabus', to: '/syllabus' }],
    };
  }
  if (/osi model|tcp.*ip/i.test(q)) {
    return {
      intent: 'academic-topic',
      answer: 'The OSI Reference Model defines 7 layers: Physical, Data Link, Network, Transport, Session, Presentation, and Application. The real-world TCP/IP suite condenses these into 4 functional layers: Network Interface, Internet (IP), Transport (TCP/UDP), and Application (HTTP, DNS, TLS).',
      actions: [{ label: 'Open Syllabus', to: '/syllabus' }],
    };
  }
  if (/study tip|how to study|how should i study|exam prep|prepare for exam|revision tip/i.test(q)) {
    return {
      intent: 'study-recommendation',
      answer: 'Top academic study tips for CSE students: 1) Tackle high-yield syllabus topics and units first; 2) Practice active recall and spaced repetition using flashcards or concise summary notes; 3) Review previous VTU/DSCE exam question patterns; 4) Check the Acadova Study Planner daily to complete scheduled sessions before your exams.',
      actions: [{ label: 'Open Study Planner', to: '/study-planner' }, { label: 'View Exams', to: '/exams' }],
    };
  }
  return null;
}

module.exports = { askAcademicQuestion };
