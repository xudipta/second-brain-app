/* Medicines: pure functions, no DOM, no storage. "Today" and "now" are always passed in (same pattern as tasks.js and tracking.js).

   This is a record of what a doctor prescribed, never advice. Nothing here suggests a dose, a drug or an interaction.

   medicine  { id, name, dose, note, startDate, when, remindAt, phases, perDose, stock, createdAt, archivedAt }
     phases   [{ unit: 'day'|'week'|'month', every: 1..365, days: [0..6] | null, length: { n, unit } | null }]
              The phases run one after the other from startDate. Only the last may be ongoing (length null).
              "every week for 6 months, then every month for 6 months" is two phases.
              days (Sunday = 0) is only for weekly phases: those weekdays in every n-th week.
     when     when in the day it is taken (WHENS below); remindAt is a clock time 'HH:MM'
     perDose  tablets used per dose (for the supply count), stock tablets left or null when not tracked
   log       { medicineId, date, status: 'taken'|'skipped', takenDate, time, note, used, at }
     date is the day the dose was due (one log per medicine per due date); takenDate and time are when it was taken.
     used is how many tablets that log took from the supply, so undoing it puts exactly that back. */
(function () {
  'use strict';
  const pad = (n) => String(n).padStart(2, '0');
  const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return dateStr(d); };
  const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 86400000);
  const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && dateStr(parse(s)) === s;
  const validTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  // Months added from the start date itself, so the 31st never drifts: 31 Jan, 28 Feb, 31 Mar (not 28 Mar).
  const addMonths = (s, n) => {
    const d = parse(s), day = d.getDate(), t = d.getFullYear() * 12 + d.getMonth() + n, y = Math.floor(t / 12), m = ((t % 12) + 12) % 12;
    return dateStr(new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate())));
  };

  const T = { dateStr, parse, addDays, diffDays, addMonths, validDate, validTime };

  // When in the day a medicine is taken. The clock time is only a default for the reminder; the owner can change it.
  T.WHENS = [
    { k: 'before_breakfast', label: 'Before breakfast', time: '07:30' },
    { k: 'after_breakfast', label: 'After breakfast', time: '09:00' },
    { k: 'before_lunch', label: 'Before lunch', time: '12:30' },
    { k: 'after_lunch', label: 'After lunch', time: '14:00' },
    { k: 'before_dinner', label: 'Before dinner', time: '19:30' },
    { k: 'after_dinner', label: 'After dinner', time: '21:00' },
    { k: 'bedtime', label: 'At bedtime', time: '22:30' },
    { k: 'time', label: 'At a set time', time: '08:00' }
  ];
  const WHEN = Object.fromEntries(T.WHENS.map((w) => [w.k, w]));
  T.whenLabel = (m) => (m.when === 'time' ? `At ${m.remindAt}` : WHEN[m.when].label);
  // Morning before 12:00, afternoon 12:00 to 16:59, evening from 17:00 (the same cut-offs as the habits).
  T.PARTS = ['morning', 'afternoon', 'evening'];
  T.partOfTime = (hhmm) => { const h = Number(hhmm.slice(0, 2)); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; };
  T.partOf = (m) => T.partOfTime(m.remindAt);
  const UNITS = ['day', 'week', 'month'];
  const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  T.DAY_NAMES = DAY_NAMES;
  const MAX_LATE = 14; // a missed dose stays "due" until the next one, but for at most this many days

  // ---- building and cleaning ----
  const int = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  const half = (v, lo, hi) => { const n = Math.round(Number(v) * 2) / 2; return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  T.normalizePhase = (raw, isLast) => {
    if (!raw || !UNITS.includes(raw.unit)) return null;
    const every = int(raw.every, 1, 365); if (every === null) return null;
    let days = null;
    if (raw.unit === 'week' && Array.isArray(raw.days) && raw.days.length) {
      days = [...new Set(raw.days.map((d) => int(d, 0, 6)).filter((d) => d !== null))].sort((a, b) => a - b);
      if (!days.length) days = null;
    }
    let length = null;
    if (raw.length) { const n = int(raw.length.n, 1, 999); if (n === null || !UNITS.includes(raw.length.unit)) return null; length = { n, unit: raw.length.unit }; }
    if (!length && !isLast) return null; // only the last phase can go on without an end
    return { unit: raw.unit, every, days, length };
  };
  T.normalizeMedicine = (raw) => {
    if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
    const name = raw.name.trim().slice(0, 60); if (!name) return null;
    if (!validDate(raw.startDate)) return null;
    const list = Array.isArray(raw.phases) ? raw.phases : []; if (list.length > 6) return null; // at most six phases; more is refused, never silently cut
    const phases = list.map((p, i) => T.normalizePhase(p, i === list.length - 1));
    if (!phases.length || phases.some((p) => !p)) return null;
    const when = WHEN[raw.when] ? raw.when : 'after_breakfast';
    const remindAt = validTime(raw.remindAt) ? raw.remindAt : WHEN[when].time;
    const perDose = half(raw.perDose, 0.5, 20) || 1;
    const stock = raw.stock === null || raw.stock === undefined || raw.stock === '' ? null : half(raw.stock, 0, 99999);
    return {
      id: raw.id, name, dose: typeof raw.dose === 'string' ? raw.dose.trim().slice(0, 60) : '', note: typeof raw.note === 'string' ? raw.note.slice(0, 500) : '',
      startDate: raw.startDate, when, remindAt, phases, perDose, stock, createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
      archivedAt: typeof raw.archivedAt === 'number' ? raw.archivedAt : null
    };
  };
  // o: { dose, note, when, remindAt, phases, perDose, stock }. Returns null if the name or the schedule is not usable.
  T.makeMedicine = (name, o, startDate, now) => {
    const x = o || {};
    return T.normalizeMedicine({ id: uid(), name, dose: x.dose, note: x.note, startDate, when: x.when, remindAt: x.remindAt, phases: x.phases || [{ unit: 'day', every: 1, days: null, length: null }], perDose: x.perDose, stock: x.stock, createdAt: now || Date.now(), archivedAt: null });
  };
  // Change a medicine. Nothing changes unless everything given is valid. Logs already made are never touched.
  T.updateMedicine = (m, patch) => {
    const merged = Object.assign({}, m, patch || {});
    const clean = T.normalizeMedicine(merged); if (!clean) return null;
    if (patch && 'remindAt' in patch && !validTime(patch.remindAt)) return null;
    if (patch && 'startDate' in patch && !validDate(patch.startDate)) return null;
    Object.assign(m, clean); return m;
  };
  T.activeMedicines = (list) => list.filter((m) => !m.archivedAt).sort((a, b) => (a.remindAt < b.remindAt ? -1 : a.remindAt > b.remindAt ? 1 : a.name.localeCompare(b.name)));
  T.archivedMedicines = (list) => list.filter((m) => m.archivedAt).sort((a, b) => b.archivedAt - a.archivedAt);
  T.archive = (m, now) => { m.archivedAt = now || Date.now(); return m; };
  T.unarchive = (m) => { m.archivedAt = null; return m; };
  // Delete a medicine and its logs; the snapshot lets the caller undo it.
  T.deleteMedicine = (state, id) => {
    const i = state.medicines.findIndex((m) => m.id === id); if (i < 0) return null;
    const snap = { medicine: state.medicines[i], index: i, logs: state.medLogs.filter((l) => l.medicineId === id) };
    state.medicines.splice(i, 1); state.medLogs = state.medLogs.filter((l) => l.medicineId !== id); return snap;
  };
  T.restoreMedicine = (state, snap) => { state.medicines.splice(Math.min(snap.index, state.medicines.length), 0, snap.medicine); snap.logs.forEach((l) => state.medLogs.push(l)); };

  // ---- the schedule ----
  const mondayOf = (s) => { const d = parse(s), back = (d.getDay() + 6) % 7; return addDays(s, -back); };
  const endOf = (start, length) => (length.unit === 'day' ? addDays(start, length.n) : length.unit === 'week' ? addDays(start, length.n * 7) : addMonths(start, length.n));
  // The dates of one phase from `start` up to (not including) `end` or `to`, oldest first, at most `max`.
  function phaseDates(p, start, end, to, max) {
    const out = [], stop = (d) => d > to || (end && d >= end) || out.length >= max;
    if (p.unit === 'day' || (p.unit === 'week' && !p.days)) {
      const step = p.unit === 'day' ? p.every : p.every * 7;
      for (let d = start; !stop(d); d = addDays(d, step)) out.push(d);
    } else if (p.unit === 'week') {
      const first = mondayOf(start), order = p.days.map((d) => (d + 6) % 7).sort((a, b) => a - b); // Monday first
      for (let w = 0; ; w++) {
        const block = addDays(first, w * p.every * 7); if (block > to || (end && block >= end) || out.length >= max) break;
        for (const k of order) { const d = addDays(block, k); if (d >= start && !stop(d)) out.push(d); }
      }
    } else {
      for (let k = 0; ; k++) { const d = addMonths(start, k * p.every); if (stop(d)) break; out.push(d); }
    }
    return out;
  }
  // Every dose from the start date up to `to` (inclusive), oldest first: { date, phase, n } where n counts within the phase.
  T.doses = (m, to, max) => {
    const cap = max || 2000, out = [];
    let start = m.startDate;
    for (let i = 0; i < m.phases.length && out.length < cap && start <= to; i++) {
      const p = m.phases[i], end = p.length ? endOf(start, p.length) : null;
      phaseDates(p, start, end, to, cap - out.length).forEach((date, k) => out.push({ date, phase: i, n: k + 1 }));
      if (!end) break; start = end;
    }
    return out;
  };
  // Where each phase starts and ends (end is the day after its last day; null when ongoing).
  T.phaseSpans = (m) => { let start = m.startDate; return m.phases.map((p) => { const end = p.length ? endOf(start, p.length) : null, s = start; start = end; return { start: s, end }; }); };
  // The day the course ends (the day after its last phase), or null when it goes on.
  T.courseEnd = (m) => { const s = T.phaseSpans(m); return s[s.length - 1].end; };
  T.lastDose = (m) => { const end = T.courseEnd(m); if (!end) return null; const all = T.doses(m, end); return all.length ? all[all.length - 1].date : null; };
  T.finished = (m, today) => { const last = T.lastDose(m); return !!last && last < today; };
  T.nextDose = (m, after) => { const hit = T.doses(m, addDays(after, 800), 2000).find((d) => d.date > after); return hit || null; };

  // ---- text ----
  const unitWord = (u, n) => (n === 1 ? u : u + 's');
  T.describePhase = (p) => {
    let every = p.every === 1 ? `every ${p.unit}` : `every ${p.every} ${p.unit}s`;
    if (p.unit === 'week' && p.days) every += ` on ${p.days.map((d) => DAY_NAMES[d]).join(', ')}`;
    return p.length ? `${every} for ${p.length.n} ${unitWord(p.length.unit, p.length.n)}` : `${every}, ongoing`;
  };
  // "Every week for 26 weeks, then every month for 6 months"
  T.describe = (m) => { const t = m.phases.map(T.describePhase).join(', then '); return t.charAt(0).toUpperCase() + t.slice(1); };

  // ---- logs ----
  T.findLog = (logs, medicineId, date) => logs.find((l) => l.medicineId === medicineId && l.date === date) || null;
  T.normalizeLog = (raw) => {
    if (!raw || typeof raw.medicineId !== 'string' || !validDate(raw.date) || !['taken', 'skipped'].includes(raw.status)) return null;
    const taken = raw.status === 'taken';
    return {
      medicineId: raw.medicineId, date: raw.date, status: raw.status,
      takenDate: taken ? (validDate(raw.takenDate) ? raw.takenDate : raw.date) : null, time: taken && validTime(raw.time) ? raw.time : null,
      note: typeof raw.note === 'string' ? raw.note.slice(0, 1000) : '', used: taken ? half(raw.used, 0, 99999) || 0 : 0, at: typeof raw.at === 'number' ? raw.at : 0
    };
  };
  const refund = (m, log) => { if (m && m.stock !== null && log && log.used) m.stock = Math.round((m.stock + log.used) * 2) / 2; };
  // Record a dose as taken (or change the time of one already recorded). o: { time, takenDate, note }.
  // When the supply is tracked, perDose tablets come off it (never below zero) and the log remembers how many.
  T.take = (state, m, date, o, now) => {
    const x = o || {}; if (!validDate(date) || (x.time && !validTime(x.time))) return null;
    const existing = T.findLog(state.medLogs, m.id, date);
    if (existing) { refund(m, existing); state.medLogs.splice(state.medLogs.indexOf(existing), 1); }
    let used = 0;
    if (m.stock !== null) { used = Math.min(m.perDose, m.stock); m.stock = Math.round((m.stock - used) * 2) / 2; }
    const log = T.normalizeLog({ medicineId: m.id, date, status: 'taken', takenDate: x.takenDate || date, time: x.time || null, note: x.note || '', used, at: now || Date.now() });
    state.medLogs.push(log); return log;
  };
  T.skip = (state, m, date, o, now) => {
    const x = o || {}; if (!validDate(date)) return null;
    const existing = T.findLog(state.medLogs, m.id, date);
    if (existing) { refund(m, existing); state.medLogs.splice(state.medLogs.indexOf(existing), 1); }
    const log = T.normalizeLog({ medicineId: m.id, date, status: 'skipped', note: x.note || '', at: now || Date.now() });
    state.medLogs.push(log); return log;
  };
  // Remove a log and put its tablets back. Returns the removed log (null if there was none).
  T.unlog = (state, m, date) => {
    const log = T.findLog(state.medLogs, m.id, date); if (!log) return null;
    state.medLogs.splice(state.medLogs.indexOf(log), 1); refund(m, log); return log;
  };
  // Undo an unlog: the log comes back and takes its tablets again.
  T.restoreLog = (state, m, log) => {
    state.medLogs.push(log);
    if (m && m.stock !== null && log.used) m.stock = Math.max(0, Math.round((m.stock - log.used) * 2) / 2);
  };
  T.refill = (m, n) => { const add = half(n, 0.5, 99999); if (add === null) return null; m.stock = Math.round(((m.stock || 0) + add) * 2) / 2; return m; };

  // ---- what is due ----
  // For Today: the dose due today (if not yet logged), a missed earlier dose still waiting, the log for today if there is one,
  // and the next dose after today. A missed dose waits until the next one is due, but for at most 14 days; after that it is
  // simply recorded as missed. It never carries over like a to-do.
  T.dueState = (m, logs, today) => {
    const upto = T.doses(m, today), last = upto.length ? upto[upto.length - 1] : null;
    const next = T.nextDose(m, today);
    const todays = last && last.date === today ? last : null, doneToday = todays ? T.findLog(logs, m.id, today) : null;
    let late = null;
    if (!todays && last && diffDays(today, last.date) <= MAX_LATE && !T.findLog(logs, m.id, last.date)) late = last;
    return { dose: todays && !doneToday ? todays : null, late, log: doneToday, next, started: m.startDate <= today };
  };

  // How each past dose turned out, oldest first: { date, status: 'taken'|'skipped'|'missed'|'due', log }.
  // 'due' is a dose still waiting (today's, or a missed one inside its window); 'missed' is one whose window has passed.
  T.history = (m, logs, today, to) => {
    const upto = T.doses(m, to || today), out = [];
    upto.forEach((d, i) => {
      if (d.date > today) return;
      const log = T.findLog(logs, m.id, d.date), nextDate = upto[i + 1] ? upto[i + 1].date : null;
      let status;
      if (log) status = log.status;
      else if (d.date === today) status = 'due';
      else { const nx = nextDate || (T.nextDose(m, d.date) || {}).date; status = (!nx || nx > today) && diffDays(today, d.date) <= MAX_LATE ? 'due' : 'missed'; }
      out.push({ date: d.date, status, log, phase: d.phase, n: d.n });
    });
    return out;
  };
  // date -> status for the calendar: the history, logs on days that were not scheduled ('extra'), and future doses ('scheduled').
  T.statusMap = (m, logs, today, to) => {
    const map = new Map();
    T.doses(m, to > today ? to : today).forEach((d) => { if (d.date > today) map.set(d.date, 'scheduled'); });
    T.history(m, logs, today).forEach((h) => map.set(h.date, h.status));
    logs.forEach((l) => { if (l.medicineId === m.id && !map.has(l.date)) map.set(l.date, l.status === 'taken' ? 'taken' : 'skipped'); });
    return map;
  };
  // Plain counts of what happened. Nothing here is a streak or a score.
  T.stats = (m, logs, today) => {
    const mine = logs.filter((l) => l.medicineId === m.id), h = T.history(m, logs, today);
    const taken = mine.filter((l) => l.status === 'taken'), skipped = mine.filter((l) => l.status === 'skipped');
    const missed = h.filter((x) => x.status === 'missed').length;
    return { taken: taken.length, skipped: skipped.length, missed, late: taken.filter((l) => l.takenDate > l.date).length, resolved: taken.length + skipped.length + missed, waiting: h.filter((x) => x.status === 'due').length };
  };

  // ---- progress through the course ----
  T.progress = (m, today) => {
    const spans = T.phaseSpans(m), last = T.lastDose(m);
    if (m.startDate > today) return { state: 'notstarted', startDate: m.startDate, phaseCount: m.phases.length };
    if (last && last < today) return { state: 'finished', endDate: last, phaseCount: m.phases.length };
    let i = spans.findIndex((s) => today >= s.start && (!s.end || today < s.end)); if (i < 0) i = m.phases.length - 1;
    const p = m.phases[i], all = T.doses(m, today).filter((d) => d.phase === i), total = p.length ? T.doses(m, spans[i].end).filter((d) => d.phase === i).length : null;
    return { state: 'active', phase: i, phaseCount: m.phases.length, dose: all.length, of: total, following: m.phases[i + 1] || null, phaseEnd: spans[i].end };
  };
  T.progressText = (m, today) => {
    const g = T.progress(m, today);
    if (g.state === 'notstarted') return `Starts ${g.startDate}`;
    if (g.state === 'finished') return `Finished ${g.endDate}`;
    const where = g.of ? `Dose ${g.dose} of ${g.of}` : `Dose ${g.dose}`;
    return g.following ? `${where}, then ${T.describePhase(g.following)}` : where;
  };

  // ---- supply ----
  // Tablets left and how long they last at the planned schedule. Counts today's dose if it is still to take, and a missed one
  // still waiting. low means the supply runs out inside a week, or covers at most one more dose, before the course ends.
  T.supply = (m, logs, today) => {
    if (m.stock === null) return null;
    const st = T.dueState(m, logs, today), want = [];
    if (st.late) want.push(st.late.date);
    if (st.dose) want.push(st.dose.date);
    const future = T.doses(m, addDays(today, 730), 400).filter((d) => d.date > today).map((d) => d.date);
    const all = want.concat(future), end = T.courseEnd(m);
    let left = m.stock, doses = 0, lastDate = null;
    for (const d of all) { if (left < m.perDose) break; left = Math.round((left - m.perDose) * 2) / 2; doses++; lastDate = d; }
    const covers = !!end && doses === all.length && all.length < 400;
    const short = lastDate === null || lastDate <= addDays(today, 7) || doses <= 1;
    return { left: m.stock, doses, lastDate, covers, low: !covers && (all.length > 0) && short, out: m.stock < m.perDose };
  };

  // ---- the zip export: medicines/YYYY/MM/YYYY-MM-DD.md, one file per day that has a dose log ----
  const indent6 = (text) => text.split('\n').map((l) => '      ' + l).join('\n'); // same reason as the habits file: a note cannot become structure
  T.dayMarkdown = (meds, logs, date) => {
    const byId = new Map(meds.map((m) => [m.id, m])), dayLogs = logs.filter((l) => l.date === date && byId.has(l.medicineId));
    const line = (l) => {
      const m = byId.get(l.medicineId), head = `${m.name}${m.dose ? ` (${m.dose})` : ''}`;
      const when = l.status === 'taken' ? `${l.time ? ' at ' + l.time : ''}${l.takenDate > l.date ? ' on ' + l.takenDate : ''}` : '';
      return `- [${l.status === 'taken' ? 'x' : '-'}] ${head}${when}` + (l.note.trim() ? '\n' + indent6(l.note) : '');
    };
    const order = (a, b) => (byId.get(a.medicineId).remindAt < byId.get(b.medicineId).remindAt ? -1 : byId.get(a.medicineId).remindAt > byId.get(b.medicineId).remindAt ? 1 : byId.get(a.medicineId).name.localeCompare(byId.get(b.medicineId).name));
    const taken = dayLogs.filter((l) => l.status === 'taken').sort(order).map(line), skipped = dayLogs.filter((l) => l.status === 'skipped').sort(order).map(line);
    const body = [taken.length ? `## Taken\n${taken.join('\n')}\n` : '', skipped.length ? `## Skipped\n${skipped.join('\n')}\n` : ''].filter(Boolean).join('\n');
    return body ? `---\ndate: ${date}\ntype: medicines\n---\n\n${body}` : '';
  };
  T.exportFiles = (state) => {
    const meds = state.medicines || [], logs = (state.medLogs || []), files = [];
    [...new Set(logs.map((l) => l.date))].sort().forEach((d) => { const md = T.dayMarkdown(meds, logs, d); if (md) files.push({ name: `medicines/${d.slice(0, 4)}/${d.slice(5, 7)}/${d}.md`, content: md }); });
    return { files, days: files.length };
  };

  // ---- calendar reminders (.ics) ----
  // One event for each upcoming dose that is not yet logged, for the next 12 months (at most 400), with an alert at the reminder
  // time. Times are "floating", so they stay at the same clock time wherever the phone is.
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const fold = (line) => { // lines of at most 75 bytes, continuation lines start with a space
    const enc = new TextEncoder(); if (enc.encode(line).length <= 75) return line;
    const out = []; let cur = '', bytes = 0;
    for (const ch of line) { const b = enc.encode(ch).length; if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; } cur += ch; bytes += b; }
    out.push(cur); return out.map((l, i) => (i ? ' ' + l : l)).join('\r\n');
  };
  T.ics = (m, logs, today, now) => {
    const stamp = (() => { const d = new Date(now || Date.now()); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`; })();
    const compact = (d) => d.replace(/-/g, ''), time = m.remindAt.replace(':', '') + '00';
    const dates = T.doses(m, addDays(today, 365), 400).filter((d) => d.date >= today && !T.findLog(logs, m.id, d.date));
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Second Brain//Medicines//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(m.name)}`];
    dates.forEach((d) => {
      lines.push('BEGIN:VEVENT', `UID:${m.id}-${d.date}@second-brain`, `DTSTAMP:${stamp}`, `DTSTART:${compact(d.date)}T${time}`, 'DURATION:PT15M',
        `SUMMARY:${esc(`${m.name}${m.dose ? ` (${m.dose})` : ''}`)}`, `DESCRIPTION:${esc(`${T.whenLabel(m)}. From Second Brain, a record and not medical advice.`)}`,
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(m.name)}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return { text: lines.map(fold).join('\r\n') + '\r\n', events: dates.length };
  };

  // ---- backups: merge medicines and dose logs into the vault state ----
  // Medicines are matched by id, logs by medicine and day. What is already there always wins, anything unusable is skipped,
  // a log for an unknown medicine is dropped, and merging the same backup twice changes nothing the second time.
  T.mergeMedicines = (state, incoming) => {
    const src = incoming || {}, added = { medicines: 0, medLogs: 0 };
    const meds = state.medicines = Array.isArray(state.medicines) ? state.medicines : [], logs = state.medLogs = Array.isArray(state.medLogs) ? state.medLogs : [];
    const ids = new Set(meds.map((m) => m.id));
    (Array.isArray(src.medicines) ? src.medicines : []).forEach((raw) => { const m = T.normalizeMedicine(raw); if (m && !ids.has(m.id)) { meds.push(m); ids.add(m.id); added.medicines++; } });
    const keys = new Set(logs.map((l) => l.medicineId + '|' + l.date));
    (Array.isArray(src.medLogs) ? src.medLogs : []).forEach((raw) => {
      const l = T.normalizeLog(raw); if (!l || !ids.has(l.medicineId)) return;
      const k = l.medicineId + '|' + l.date; if (keys.has(k)) return;
      logs.push(l); keys.add(k); added.medLogs++;
    });
    return added;
  };

  if (typeof window !== 'undefined') window.Medicines = T;
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
})();
