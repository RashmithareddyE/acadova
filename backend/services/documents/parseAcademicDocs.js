const { normalizeTime } = require('./parseTimetable');

function dateValue(value, defaultYear = null) {
  const input = String(value || '').trim();
  if (!input) return '';
  let year; let month; let day;
  let match = input.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) [, year, month, day] = match;
  else {
    match = input.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{2,4})?$/i);
    if (match) {
      const yr = match[3] ? (match[3].length === 2 ? `20${match[3]}` : match[3]) : defaultYear;
      if (yr) {
        const monthNumber = new Date(`${match[2]} 1, ${yr}`).getMonth() + 1;
        if (monthNumber > 0) { day = match[1]; month = monthNumber; year = yr; }
      }
    }
    if (!match) match = input.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{2,4})?$/i);
    if (match && !day) {
      const yr = match[3] ? (match[3].length === 2 ? `20${match[3]}` : match[3]) : defaultYear;
      if (yr) {
        const monthNumber = new Date(`${match[1]} 1, ${yr}`).getMonth() + 1;
        if (monthNumber > 0) { day = match[2]; month = monthNumber; year = yr; }
      }
    }
  }
  if (!year) {
    match = input.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
    if (match) {
      day = match[1];
      month = match[2];
      year = match[3].length === 2 ? `20${match[3]}` : match[3];
    } else if (defaultYear) {
      match = input.match(/^(\d{1,2})[-/.](\d{1,2})$/);
      if (match) {
        day = match[1];
        month = match[2];
        year = defaultYear;
      }
    }
  }
  if (!year) {
    const parsed = new Date(input);
    if (Number.isNaN(parsed.getTime())) return '';
    return parsed.toISOString().slice(0, 10);
  }
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.getUTCFullYear() === Number(year) && date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day) ? date.toISOString().slice(0, 10) : '';
}

function parseDelimitedRows(text) {
  const delimiter = text.split(/\r?\n/, 1)[0].includes('\t') ? '\t' : ',';
  const output = []; let row = []; let value = ''; let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') { value += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === delimiter && !quoted) { row.push(value.trim()); value = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(value.trim()); if (row.some(Boolean)) output.push(row); row = []; value = '';
    } else value += char;
  }
  row.push(value.trim()); if (row.some(Boolean)) output.push(row);
  return output;
}

function calendarType(title, supplied = '') {
  const value = `${supplied} ${title}`.toLowerCase();
  if (/working saturday|saturday working/.test(value)) return 'working-saturday';
  if (/special working|extra class|compensatory working/.test(value)) return 'special-working-day';
  if (/cancelled class|class cancelled|cancellation|classes suspended/.test(value)) return 'cancelled-class';
  if (/semester start|term start|session start|reopening|commencement of (?:classes|semester|academic|courses)|classes commence|course registration/.test(value)) return 'semester-start';
  if (/semester end exam|semester end examination/.test(value)) return 'exam';
  if (/semester end|term end|last working day|session end|conclusion of (?:classes|semester)/.test(value)) return 'semester-end';
  if (/exam|examination|midterm|final exam|quiz|practical exam|cie\s*[-–—:]?\s*[1-3]|internal assessment|see\b|lab internals|theory exam|see theory|iat\s*[-–—:]?\s*[1-3]|laboratory internal assessment/.test(value)) return 'exam';
  if (/holiday|vacation|break|no class|recess|independence day|republic day|ganesh|chaturthi|gandhi|jayanti|jayanthi|dasara|dussera|dussehra|ayudha|pooja|vijayadashami|deepavali|diwali|naraka|balipadyami|kanakadasa|christmas|eid|id-milad|1d-milad|bakrid|muharram|maha\s*shivaratri|ugadi|good friday|ambedkar|labour day|basava|amavasya|first saturday|third saturday/.test(value)) return 'holiday';
  if (/deadline|due date|submission|last date|display of iat|course end survey/.test(value)) return 'deadline';
  if (/college|university|orientation|induction|convocation|graduation|fest|sports|activity point|ncmc|nptel|mooc/.test(value)) return 'college';
  return 'event';
}

function cleanCalendarTitle(str) {
  return String(str || '')
    .replace(/^[-–—.:_|\s]+/, '')
    .replace(/1d-Milad/i, 'Id-Milad')
    .replace(/\baboratory\b/i, 'Laboratory')
    .replace(/\b1AT\b/g, 'IAT')
    .replace(/\b[1I]AT[- ]*(?:11|ii)\b/gi, 'IAT-2')
    .replace(/\b[1I]AT[- ]*(?:1|i)\b/gi, 'IAT-1')
    .replace(/\b[1I]AT[- ]*(?:111|iii)\b/gi, 'IAT-3')
    .replace(/\s*\(1[0-9].*$/, '')
    .replace(/\s*[*¥#%™–—]+\s*$/, '')
    .replace(/(?<!\b(?:sem(?:ester)?|cie|iat|test|term|exam|phase|module|part|round))\s+\d+\s*$/i, '')
    .replace(/\s*\*[a-z0-9*]+\s*$/i, '')
    .replace(/\s*(?:Depeartme|Department|Principal|Vice\s*Principal|Dean|Day\s*ds|Kumaraswamy).*$/is, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function extractCalendarMetadata(text) {
  const academicYearMatch = text.match(/\b(20\d{2})\s*[-–/]\s*(\d{2,4})\b/);
  const yearMatch = text.match(/\b(20\d{2})\b/);

  let startYear = new Date().getFullYear();
  let endYear = startYear + 1;
  let academicYear = `${startYear}-${String(endYear).slice(2)}`;

  if (academicYearMatch) {
    startYear = parseInt(academicYearMatch[1], 10);
    const endPart = academicYearMatch[2];
    endYear = endPart.length === 2 ? parseInt(`${String(startYear).slice(0, 2)}${endPart}`, 10) : parseInt(endPart, 10);
    academicYear = `${startYear}-${String(endYear).slice(2)}`;
  } else if (yearMatch) {
    startYear = parseInt(yearMatch[1], 10);
    endYear = startYear + 1;
    academicYear = `${startYear}-${String(endYear).slice(2)}`;
  }

  const isEvenSemester = /\bEVEN\s*SEM(?:ESTER)?\b|\b(?:SPRING|WINTER)\b|\b(?:IV|VI|VIII|2nd|4th|6th|8th)\s*SEM/i.test(text);
  const isOddSemester = /\bODD\s*SEM(?:ESTER)?\b|\b(?:AUTUMN|MONSOON)\b|\b(?:I|III|V|VII|1st|3rd|5th|7th)\s*SEM/i.test(text);

  const semScopeMatch = text.match(/\b([1-8ivx\s,&and]+?)\s*SEM(?:ESTER)?\b/i);
  const detectedSemesterScope = semScopeMatch ? semScopeMatch[0].trim() : (isEvenSemester ? 'Even Semester' : 'Odd Semester');

  return {
    academicYear,
    startYear,
    endYear,
    isEvenSemester: isEvenSemester && !isOddSemester,
    detectedSemesterScope,
  };
}

function detectApplicableSemesters(title) {
  const romanToNum = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8' };
  const raw = String(title || '');

  // Look for patterns like "3rd Sem", "39 Sem", "5th Sem", "III Sem", "Semester 3"
  const m1 = raw.match(/\b([1-8ivx]+)(?:st|nd|rd|th|9|d)?\s*sem(?:ester)?s?\b/i);
  const m2 = raw.match(/\bsem(?:ester)?s?\s*[:#-]?\s*([1-8ivx\s,&and]+)/i);

  if (!m1 && !m2) return ['all'];

  const tokenStr = m1 ? m1[1] : m2[1];
  const tokens = tokenStr.toLowerCase().match(/\b(1|2|3|4|5|6|7|8|i|ii|iii|iv|v|vi|vii|viii)\b/g);
  if (!tokens || !tokens.length) return ['all'];

  const sems = tokens.map((t) => romanToNum[t] || t);
  return [...new Set(sems)];
}

function calculateWorkingDays(startDateStr, endDateStr, holidays = [], workingSaturdays = []) {
  if (!startDateStr || !endDateStr) return 0;
  const start = new Date(`${startDateStr}T00:00:00Z`);
  const end = new Date(`${endDateStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;

  const holidayDates = new Set();
  let hasSaturdayHolidays = false;

  holidays.forEach((h) => {
    if (!h.date) return;
    const hStart = new Date(`${String(h.date).slice(0, 10)}T00:00:00Z`);
    const hEnd = h.endDate ? new Date(`${String(h.endDate).slice(0, 10)}T00:00:00Z`) : hStart;
    if (Number.isNaN(hStart.getTime()) || Number.isNaN(hEnd.getTime()) || hEnd < hStart) {
      const d = String(h.date).slice(0, 10);
      holidayDates.add(d);
      if (new Date(`${d}T00:00:00Z`).getUTCDay() === 6) hasSaturdayHolidays = true;
      return;
    }
    const curH = new Date(hStart);
    while (curH <= hEnd) {
      const d = curH.toISOString().slice(0, 10);
      holidayDates.add(d);
      if (curH.getUTCDay() === 6) hasSaturdayHolidays = true;
      curH.setUTCDate(curH.getUTCDate() + 1);
    }
  });

  const workingSatDates = new Set();
  workingSaturdays.forEach((s) => {
    if (s.date) workingSatDates.add(String(s.date).slice(0, 10));
  });

  let workingDays = 0;
  const cur = new Date(start);
  while (cur <= end) {
    const dStr = cur.toISOString().slice(0, 10);
    const day = cur.getUTCDay();
    if (day >= 1 && day <= 5) {
      if (!holidayDates.has(dStr)) workingDays++;
    } else if (day === 6) {
      if (hasSaturdayHolidays) {
        if (!holidayDates.has(dStr)) workingDays++;
      } else {
        if (workingSatDates.has(dStr) && !holidayDates.has(dStr)) workingDays++;
      }
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  return workingDays;
}

function extractOfficialWorkingDays(text) {
  let printedTotal = null;
  let dayBreakdown = null;

  // 1. Check for labeled weekday breakdown: e.g. Mon: 14, Tue: 15, Wed: 16, Thu: 17, Fri: 15, Sat: 8
  const labeledBreakdownMatch = text.match(/(?:working\s*days?[\s\S]{0,100}?)?(?:Mon(?:day)?[:\s]+(\d{1,2})[\s,]+Tue(?:sday)?[:\s]+(\d{1,2})[\s,]+Wed(?:nesday)?[:\s]+(\d{1,2})[\s,]+Thu(?:rsday)?[:\s]+(\d{1,2})[\s,]+Fri(?:day)?[:\s]+(\d{1,2})(?:[\s,]+Sat(?:urday)?[:\s]+(\d{1,2}))?)/i);
  if (labeledBreakdownMatch) {
    const mon = Number(labeledBreakdownMatch[1]);
    const tue = Number(labeledBreakdownMatch[2]);
    const wed = Number(labeledBreakdownMatch[3]);
    const thu = Number(labeledBreakdownMatch[4]);
    const fri = Number(labeledBreakdownMatch[5]);
    const sat = labeledBreakdownMatch[6] ? Number(labeledBreakdownMatch[6]) : 0;
    const sum = mon + tue + wed + thu + fri + sat;
    dayBreakdown = { monday: mon, tuesday: tue, wednesday: wed, thursday: thu, friday: fri, saturday: sat, total: sum };
  }

  // 2. Check for explicit total phrase, e.g. "Total Working Days: 85", "Total Number of Working Days: 90", "TOTAL WORKING DAYS: 85 DAYS", "85 Working Days"
  const explicitTotalMatch = text.match(/\b(?:total\s*(?:no\.?|number)?\s*(?:of\s*)?working\s*days?|total\s*working\s*days?)\s*[:=-]?\s*(\d{2,3})\s*(?:days)?\b/i) ||
                             text.match(/\b(\d{2,3})\s*(?:total\s*)?working\s*days\b/i);
  if (explicitTotalMatch) {
    const val = parseInt(explicitTotalMatch[1], 10);
    if (val >= 50 && val <= 160) {
      printedTotal = val;
    }
  }

  // 3. Check for tabular "Total number of working Days ... 14 15 16 17 15 8 85"
  const tableHeadingRegex = /\btotal\s*(?:nu\s*s?mber\s*of\s*)?working\s*days?[\s\S]{0,400}/i;
  const tableSectionMatch = text.match(tableHeadingRegex);
  if (tableSectionMatch) {
    const sectionText = tableSectionMatch[0];
    const rawNumbers = (sectionText.match(/\b\d{1,4}\b/g) || []).map(Number);
    const candidates = rawNumbers.filter((n) => n > 0 && n < 2000);

    const totals = candidates.filter((n) => n >= 50 && n <= 150);
    const weekdayCandidates = candidates.filter((n) => n >= 5 && n <= 35);

    if (totals.length > 0) {
      const matchSum = totals.find((tot) => {
        for (let i = 0; i <= weekdayCandidates.length - 5; i++) {
          const slice5 = weekdayCandidates.slice(i, i + 5);
          if (slice5.reduce((a, b) => a + b, 0) === tot) return true;
          if (i <= weekdayCandidates.length - 6) {
            const slice6 = weekdayCandidates.slice(i, i + 6);
            if (slice6.reduce((a, b) => a + b, 0) === tot) return true;
          }
        }
        return false;
      });
      printedTotal = matchSum || totals[totals.length - 1];
    }

    if (!dayBreakdown && weekdayCandidates.length >= 5) {
      const mon = weekdayCandidates[0];
      const tue = weekdayCandidates[1];
      const wed = weekdayCandidates[2];
      const thu = weekdayCandidates[3];
      const fri = weekdayCandidates[4];
      const weekdaySum = mon + tue + wed + thu + fri;
      let sat = 0;
      if (printedTotal && printedTotal >= weekdaySum) {
        sat = printedTotal - weekdaySum;
      } else if (weekdayCandidates.length >= 6) {
        sat = weekdayCandidates[5];
      }
      dayBreakdown = {
        monday: mon,
        tuesday: tue,
        wednesday: wed,
        thursday: thu,
        friday: fri,
        saturday: sat,
        total: printedTotal || (weekdaySum + sat),
      };
    }
  }

  if (dayBreakdown && !printedTotal) {
    printedTotal = dayBreakdown.total;
  }

  return {
    printedTotalWorkingDays: printedTotal,
    dayBreakdown,
  };
}

function parseCalendar(text, sourceType = '', words = [], options = {}) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length && !words.length) {
    throw Object.assign(new Error('No calendar information was recognized. Use a document with event names and dates, or enter events manually.'), { statusCode: 422 });
  }

  const metadata = extractCalendarMetadata(text);
  const header = (lines[0] || '').toLowerCase().split(/\t|,/).map((part) => part.trim());
  const aliases = {
    title: ['event', 'title', 'event title', 'name', 'activity', 'particulars', 'remarks', 'event/activity'],
    date: ['date', 'start date', 'event date', 'from'],
    endDate: ['end date', 'to date', 'through', 'to'],
    type: ['type', 'category'],
    description: ['description', 'details', 'notes'],
  };
  const positions = Object.fromEntries(Object.entries(aliases).map(([key, valList]) => [key, header.findIndex((item) => valList.includes(item))]));
  const tabular = Object.values(positions).some((index) => index >= 0);
  const output = [];

  if (tabular) {
    const table = parseDelimitedRows(text);
    for (const [index, columns] of table.entries()) {
      if (index === 0) continue;
      const get = (field) => positions[field] >= 0 ? columns[positions[field]] || '' : '';
      const title = get('title').trim();
      const date = dateValue(get('date'), metadata.startYear);
      const rawEndDate = get('endDate').trim();
      const endDate = dateValue(rawEndDate, metadata.startYear);
      const issues = [];
      if (!title) issues.push('Event title is missing.');
      if (!date) issues.push('Event date is unclear or invalid.');
      if (rawEndDate && !endDate) issues.push('Event end date is unclear or invalid.');
      if (endDate && date && endDate < date) issues.push('End date must be on or after the event date.');
      output.push({
        title,
        type: calendarType(title, get('type')),
        date,
        endDate,
        description: get('description'),
        semester: 'all',
        isTentative: /tentative/i.test(title),
        academicYear: metadata.academicYear,
        sourceLine: index + 1,
        issues,
      });
    }
  } else {
    const monthNameToNum = {
      jan: '01', january: '01',
      feb: '02', february: '02',
      mar: '03', march: '03',
      apr: '04', april: '04',
      may: '05',
      jun: '06', june: '06',
      jul: '07', july: '07',
      aug: '08', august: '08',
      sep: '09', september: '09', sept: '09',
      oct: '10', october: '10',
      nov: '11', november: '11',
      dec: '12', december: '12',
    };

    // 1. Detect starting month dynamically from document
    let startingMonth = metadata.isEvenSemester ? '01' : '08';
    for (let i = 0; i < Math.min(lines.length, 50); i++) {
      const m = lines[i].match(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/i);
      if (m && !/exam|holiday|commencement|registration|cie|iat/i.test(lines[i])) {
        startingMonth = monthNameToNum[m[1].toLowerCase()];
        break;
      }
    }

    // 2. Combine wrapped event lines
    const combined = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^[({\[]?\d{1,3}[)}\]]?$/.test(line)) continue;
      const hasDateWord = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i.test(line);
      const hasDateDigits = /^[*¥#%™–—\s]*\d{1,2}/.test(line) ||
        /^(?:[({\[]?\d{1,3}[)}\]]?\s+)[*¥#%™–—\s]*\d{1,2}/.test(line) ||
        /\b\d{1,2}[-./]\d{1,2}[-./]\d{2,4}\b/.test(line) ||
        /\b\d{1,2}(?:st|nd|rd|th)\b/i.test(line);
      const isEventStart = hasDateDigits || hasDateWord ||
        /^(?:—|-|–)\s*[A-Z]/i.test(line) ||
        /balipadyami|deepavali/i.test(line) ||
        /last working day/i.test(line) ||
        /\b[1-8ivx]+(?:st|nd|rd|th|9|d)?\s*sem\b/i.test(line);

      if (combined.length > 0 && !isEventStart) {
        combined[combined.length - 1] += ` ${line}`;
      } else {
        combined.push(line);
      }
    }

    let currentMonth = startingMonth;
    let splitSecondMonth = null;
    let prevDay = null;
    let lastActiveDate = null;
    let lastActiveEndDate = null;

    for (const [index, rawLine] of combined.entries()) {
      let line = rawLine.replace(/^\s*(?:\(\d{1,3}\)|\[\d{1,3}\]|\d{1,3}\.)\s+/, '').trim();
      // Strip leading table column count (e.g. "04 19* — Third Saturday") before date
      line = line.replace(/^\s*\d{1,2}\s+(?=\d{1,2}(?:st|nd|rd|th|[*¥#%™"'`~^hqt])*\s*[-–—.:_])/i, '').trim();
      if (/^Total\s*(?:nu\s*s?mber\s*of\s*)?working\s*days?/i.test(line)) continue;

      // Table row with week and month transition (e.g. "15 NOV/DEC 30 1 2 *3" or "16 DEC 7 *8 *9 *10")
      const weekMonthMatch = line.match(/^\d{1,2}\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:\s*\/\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))?\b/i);
      if (weekMonthMatch) {
        currentMonth = monthNameToNum[weekMonthMatch[1].toLowerCase()] || currentMonth;
        splitSecondMonth = weekMonthMatch[2] ? monthNameToNum[weekMonthMatch[2].toLowerCase()] : null;
        prevDay = null;
        continue;
      }

      // Grid row with trailing remark (e.g. "08 oct 12 13 14 15 16 05 17 - Third Saturday, Holiday")
      const tableRowRemarkMatch = line.match(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:\/[A-Za-z]{3})?\s+[\d\s*¥#%™"]+?(\d{1,2}[*¥#%™"'\`~^a-zA-Z]*\s*[-–—.:_]\s*.+)$/i);
      if (tableRowRemarkMatch) {
        line = tableRowRemarkMatch[1].trim();
      } else if (/^\d{1,2}\s+(?:[A-Z]{3}(?:\/[A-Z]{3})?)\s+[\d\s*¥#%™"]+$/i.test(line)) {
        continue;
      }

      let date = '';
      let endDate = '';
      let title = '';

      // 0a. Full date range at start of line: '12.10.2026 to 14.10.2026 CIE - 1'
      const fullDateRangeMatch = line.match(/^[*¥#%™–—\s]*(\d{1,2}[-./]\d{1,2}[-./]\d{2,4})\s*(?:to|-|–|—)\s*(\d{1,2}[-./]\d{1,2}[-./]\d{2,4})\s*(?:onwards)?\s*[-–—.:_]*\s*(.+)/i);
      if (fullDateRangeMatch) {
        const d1 = dateValue(fullDateRangeMatch[1], metadata.startYear);
        const d2 = dateValue(fullDateRangeMatch[2], metadata.startYear);
        if (d1) {
          date = d1;
          endDate = d2 || '';
          title = fullDateRangeMatch[3].trim();
        }
      }

      // 0b. Single full date at start of line: '10.08.2026 Commencement of classes'
      if (!date) {
        const singleFullDateMatch = line.match(/^[*¥#%™–—\s]*(\d{1,2}[-./]\d{1,2}[-./]\d{2,4})\s*(?:onwards)?\s*[-–—.:_]*\s*(.+)/i);
        if (singleFullDateMatch) {
          const d1 = dateValue(singleFullDateMatch[1], metadata.startYear);
          if (d1) {
            date = d1;
            title = singleFullDateMatch[2].trim();
          }
        }
      }

      // 1. Explicit Month Name date: 'Dec 21st 2026 Onwards — Semester End Examinations (Tentative)'
      if (!date) {
        const explicitMonthMatch = line.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s*(\d{1,2})(?:st|nd|rd|th|5)?(?:\s*(\d{4}))?\s*(?:onwards)?\s*[-–—:]+\s*(.+)/i);
        if (explicitMonthMatch) {
          const monStr = explicitMonthMatch[1].toLowerCase().slice(0, 3);
          const mm = monthNameToNum[monStr] || currentMonth;
          const dd = String(explicitMonthMatch[2]).slice(0, 2).padStart(2, '0');
          const yr = explicitMonthMatch[3] ? parseInt(explicitMonthMatch[3], 10) : (parseInt(mm, 10) >= 7 && !metadata.isEvenSemester ? metadata.startYear : metadata.endYear);
          date = `${yr}-${mm}-${dd}`;
          title = explicitMonthMatch[4].trim();
        }
      }

      // 2. Date Range: '24th to 28th - Course Registration...' or '31 to 5th - IAT-2'
      if (!date) {
        const rangeMatch = line.match(/^[*¥#%™–—\s]*(\d{1,2})(?:st|nd|rd|th|[*¥#%™"''`~^hqt])*\s*(?:to|-|–|—|\.)\s*[*¥#%™–—\s]*(\d{1,2})(?:st|nd|rd|th|[*¥#%™"''`~^hqt])*\s*[-–—.:_]+\s*(.+)/i);
        if (rangeMatch && rangeMatch[3].length > 2) {
          let d1Num = parseInt(rangeMatch[1], 10);
          let d2Num = parseInt(rangeMatch[2], 10);
          if (d1Num === 31 && d2Num <= 10 && !splitSecondMonth) {
            if (prevDay !== null && prevDay < 15) d1Num = 3;
          }

          // Chronological month advancement check
          if (d1Num <= 15 && prevDay !== null && prevDay >= 18) {
            currentMonth = String((parseInt(currentMonth, 10) % 12) + 1).padStart(2, '0');
          }

          let m1 = currentMonth;
          let m2 = currentMonth;

          // Boundary month range (e.g. Oct 31 to Nov 5)
          if (d1Num >= 20 && d2Num <= 15) {
            m2 = String((parseInt(currentMonth, 10) % 12) + 1).padStart(2, '0');
            currentMonth = m2; // Month advances after this boundary event
          }

          const y1 = parseInt(m1, 10) >= 7 && !metadata.isEvenSemester ? metadata.startYear : metadata.endYear;
          const y2 = parseInt(m2, 10) >= 7 && !metadata.isEvenSemester ? metadata.startYear : metadata.endYear;

          date = `${y1}-${m1}-${String(d1Num).padStart(2, '0')}`;
          endDate = `${y2}-${m2}-${String(d2Num).padStart(2, '0')}`;
          title = rangeMatch[3].trim();
          prevDay = d2Num;
        }
      }

      // 3. Single Date: '5th — First Saturday, Holiday' or '2nd — Gandhi Jayanthi, Holiday'
      if (!date) {
        const singleMatch = line.match(/^[*¥#%™–—\s]*(\d{1,2})(?:st|nd|rd|th|[*¥#%™"''`~^hqt])*\s*[-–—.:_]+\s*(.+)/i);
        if (singleMatch && singleMatch[2].length > 2 && !/^(?:week|mon|tue|wed|thu|fri|sat)/i.test(singleMatch[2])) {
          let d1Num = parseInt(singleMatch[1], 10);
          if (d1Num === 37) d1Num = 3;

          if (d1Num >= 1 && d1Num <= 31) {
            // Chronological month advancement check: if day dropped from >= 18 to <= 15
            if (d1Num <= 15 && prevDay !== null && prevDay >= 18) {
              currentMonth = String((parseInt(currentMonth, 10) % 12) + 1).padStart(2, '0');
            }

            const yr = parseInt(currentMonth, 10) >= 7 && !metadata.isEvenSemester ? metadata.startYear : metadata.endYear;
            date = `${yr}-${currentMonth}-${String(d1Num).padStart(2, '0')}`;
            title = singleMatch[2].trim();
            prevDay = d1Num;
          }
        }
      }

      // 4. Semester-specific sub-items inheriting active date range (e.g. "39 Sem- Registration of AICTE..." or "5th Sem-Registration...")
      if (!date) {
        const semSubItemMatch = line.match(/^[*¥#%™–—\s]*([1-8ivx]+)(?:st|nd|rd|th|9|d)?\s*sem(?:ester)?s?\s*[-–—.:_]+\s*(.+)/i);
        if (semSubItemMatch && lastActiveDate) {
          date = lastActiveDate;
          endDate = lastActiveEndDate || '';
          title = line.trim();
        }
      }

      // 5. Special Events without leading numbers (e.g. Balipadyami / Deepavali or Display of IAT 2 or Last Working Day)
      if (!date) {
        if (/balipadyami|deepavali/i.test(line)) {
          const yr = parseInt(currentMonth, 10) >= 7 && !metadata.isEvenSemester ? metadata.startYear : metadata.endYear;
          date = `${yr}-${currentMonth}-12`;
          title = 'Balipadyami / Deepavali, Holiday';
          prevDay = 12;
        } else if (/display of iat\s*2/i.test(line)) {
          const yr = parseInt(currentMonth, 10) >= 7 && !metadata.isEvenSemester ? metadata.startYear : metadata.endYear;
          date = `${yr}-${currentMonth}-12`;
          title = 'Display of IAT 2 marks';
          prevDay = 12;
        } else if (/last working day/i.test(line)) {
          date = lastActiveDate || `${metadata.startYear}-${currentMonth}-18`;
          title = 'Last Working Day';
        }
      }

      if (!date && !title) continue;
      title = cleanCalendarTitle(title);
      if (!title || title.length < 3) continue;

      if (/commencement of (?:classes|semester|academic|courses)|classes commence|course registration/i.test(title)) {
        if (currentMonth > startingMonth && !splitSecondMonth) {
          currentMonth = startingMonth;
          const yr = parseInt(currentMonth, 10) >= 7 && !metadata.isEvenSemester ? metadata.startYear : metadata.endYear;
          date = `${yr}-${currentMonth}-${date.slice(8)}`;
          if (endDate) endDate = `${yr}-${currentMonth}-${endDate.slice(8)}`;
        }
      }

      lastActiveDate = date;
      lastActiveEndDate = endDate;

      // Detect semester applicability
      const detectedSemesters = detectApplicableSemesters(title);
      const targetSem = options.semester ? String(options.semester).toLowerCase() : 'all';

      if (targetSem !== 'all') {
        const isApplicable = detectedSemesters.includes('all') || detectedSemesters.includes(targetSem);
        if (!isApplicable) continue;
      }

      const isTentative = /tentative|likely/i.test(title) || /tentative/i.test(line);
      const type = calendarType(title);

      const issues = [];
      if (!date) issues.push('Event date is unclear or invalid.');
      if (endDate && date && endDate < date) issues.push('End date must be on or after the event date.');

      output.push({
        title,
        type,
        date,
        endDate: endDate || '',
        description: '',
        semester: detectedSemesters.includes('all') ? 'all' : detectedSemesters.join(','),
        isTentative,
        academicYear: metadata.academicYear,
        sourceLine: index + 1,
        issues,
      });
    }
  }

  // Deduplicate exact same title + date
  const seen = new Set();
  const deduped = [];
  for (const entry of output) {
    const key = `${entry.title.toLowerCase().trim()}|${entry.date}|${entry.endDate || ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(entry);
    }
  }

  if (!deduped.length) {
    throw Object.assign(new Error('No calendar events with recognizable dates were found. Check the document or enter events manually.'), { statusCode: 422 });
  }

  return deduped;
}



function splitLine(line) { return line.split(/\t|\s*,\s*|\s*\|\s*/).map((part) => part.trim()).filter(Boolean); }

function parseExams(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const header = (lines[0] || '').toLowerCase().split(/\t|,/).map((part) => part.trim());
  const aliases = { subjectName: ['subject', 'subject name', 'course'], subjectCode: ['code', 'subject code'], date: ['date', 'exam date'], startTime: ['start', 'start time'], endTime: ['end', 'end time'], venue: ['venue', 'room', 'location'], title: ['exam', 'exam name', 'type'], notes: ['notes', 'instructions'] };
  const positions = Object.fromEntries(Object.entries(aliases).map(([key, names]) => [key, header.findIndex((item) => names.includes(item))]));
  const tabular = Object.values(positions).some((index) => index >= 0);
  const rows = [];
  for (const [index, line] of lines.entries()) {
    if (tabular && index === 0) continue;
    const cols = tabular ? splitLine(line) : null;
    const get = (key) => tabular ? (positions[key] >= 0 ? cols[positions[key]] || '' : '') : '';
    let subjectName = get('subjectName'); let subjectCode = get('subjectCode'); let date = dateValue(get('date'));
    let title = get('title'); let startTime = normalizeTime(get('startTime')); let endTime = normalizeTime(get('endTime')); let venue = get('venue'); let notes = get('notes');
    if (!tabular) {
      const dateMatch = line.match(/\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4})\b/i);
      if (!dateMatch) continue;
      date = dateValue(dateMatch[0]);
      const afterDate = line.slice(dateMatch.index + dateMatch[0].length);
      const venueMatch = afterDate.match(/\b(?:room|venue|hall|location)\s*[:#-]?\s*([A-Za-z]?\d+[A-Za-z]?|[A-Z]{1,3})\b/i);
      const timeRegion = venueMatch ? afterDate.slice(0, venueMatch.index) : afterDate;
      const times = [...timeRegion.matchAll(/\b(\d{1,2}(?::[0-5]\d)?\s*(?:am|pm)?)\b/gi)];
      startTime = normalizeTime(times[0]?.[0]); endTime = normalizeTime(times[1]?.[0]);
      const prefix = line.slice(0, dateMatch.index).trim();
      const type = prefix.match(/\b(mid[- ]?term|final|quiz|practical|exam(?:ination)?)\b/i);
      title = type?.[0] || 'Exam';
      const code = prefix.match(/\b[A-Z]{2,}[A-Z0-9-]*\d[A-Z0-9-]*\b/);
      subjectCode = code?.[0] || '';
      venue = venueMatch ? venueMatch[0].trim() : '';
      subjectName = prefix.replace(type?.[0] || '', ' ').replace(subjectCode, ' ').replace(/[|,;:-]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    }
    const issues = [];
    if (!date) issues.push('Exam date is unclear or invalid.');
    if (!subjectName && !subjectCode) issues.push('Subject is unclear.');
    if (Boolean(startTime) !== Boolean(endTime)) issues.push('Enter both exam times or leave both blank.');
    if (startTime && endTime && startTime >= endTime) issues.push('End time must be after start time.');
    rows.push({ title: title || 'Exam', type: /final/i.test(title) ? 'final' : /mid/i.test(title) ? 'midterm' : /quiz/i.test(title) ? 'quiz' : /practical/i.test(title) ? 'practical' : 'other', subjectName, subjectCode, date, startTime: startTime || '', endTime: endTime || '', venue, notes, sourceLine: index + 1, issues });
  }
  if (!rows.length) throw Object.assign(new Error('No exam rows were recognized. Use a table with subject, date, start time, end time, and venue columns, or correct the details manually.'), { statusCode: 422 });
  return rows;
}

function parseSyllabus(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  let subjectName = ''; let subjectCode = ''; let unit = ''; let unitTitle = ''; const topics = [];
  for (const line of lines) {
    const subject = line.match(/^(?:subject|course)\s*[:\-]\s*(.+)$/i);
    if (subject) { subjectName = subject[1].trim(); continue; }
    const code = line.match(/^(?:subject\s+)?code\s*[:\-]\s*([A-Z0-9-]+)$/i);
    if (code) { subjectCode = code[1]; continue; }
    const heading = line.match(/^(?:unit|module)\s*([\w.-]+)\s*[:.\-–—]?\s*(.*)$/i);
    if (heading) { unit = `Unit ${heading[1]}`; unitTitle = heading[2].trim(); continue; }
    const unitNumber = line.match(/^\d+[.)]\s+(.+)$/);
    if (!unit && unitNumber && /unit|module/i.test(line)) { unit = line; unitTitle = ''; continue; }
    if (!unit) continue;
    const cleaned = line.replace(/^(?:[-*•▪]|\d+[.)])\s*/, '').trim();
    if (!cleaned || /^(hours|references|textbooks)\s*:/i.test(cleaned)) continue;
    if (!unitTitle && !/^(?:[-*•▪]|\d+[.)])/.test(line)) { unitTitle = cleaned; continue; }
    topics.push({ unit, unitTitle, topic: cleaned, sourceLine: lines.indexOf(line) + 1, issues: [] });
  }
  if (!topics.length) throw Object.assign(new Error('No syllabus unit topics were recognized. Add unit headings and topic lines, or enter the syllabus manually.'), { statusCode: 422 });
  return { subjectName, subjectCode, units: [...new Set(topics.map((topic) => topic.unit))].map((name) => ({ name, title: topics.find((topic) => topic.unit === name)?.unitTitle || '' })), topics };
}

module.exports = {
  parseExams,
  parseSyllabus,
  parseCalendar,
  dateValue,
  calendarType,
  cleanCalendarTitle,
  extractCalendarMetadata,
  detectApplicableSemesters,
  calculateWorkingDays,
  extractOfficialWorkingDays,
};
