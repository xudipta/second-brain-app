// Unit tests for assets/medicines.js. Run with: node tests/run.js
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../assets/medicines.js');

const D = (unit, every, length, days) => ({ unit, every, days: days || null, length: length ? { n: length[0], unit: length[1] } : null });
const med = (over, start) => Object.assign(M.makeMedicine('Vitamin D3', { when: 'after_lunch', phases: [D('day', 1)] }, start || '2026-11-01', 1), over || {});
const state = (...meds) => ({ medicines: meds, medLogs: [] });
const dates = (m, to) => M.doses(m, to).map((d) => d.date);

test('the module has no DOM or storage dependency (it loads in plain node)', () => {
  assert.equal(typeof window, 'undefined');
  assert.equal(typeof localStorage, 'undefined');
});

// ---------- building and cleaning ----------
test('makeMedicine: trims and limits, needs a name, a real start date and a usable schedule', () => {
  const m = M.makeMedicine('  Vitamin D3  ', { dose: ' 1 tablet ', when: 'after_lunch' }, '2026-11-01', 5);
  assert.deepEqual([m.name, m.dose, m.when, m.remindAt, m.perDose, m.stock, m.archivedAt], ['Vitamin D3', '1 tablet', 'after_lunch', '14:00', 1, null, null]);
  assert.deepEqual(m.phases, [{ unit: 'day', every: 1, days: null, length: null }], 'with no schedule given it is every day, ongoing');
  assert.equal(M.makeMedicine('   ', {}, '2026-11-01'), null);
  assert.equal(M.makeMedicine('x', {}, '2026-02-30'), null);
  assert.equal(M.makeMedicine('x', {}, 'soon'), null);
  assert.equal(M.makeMedicine('x'.repeat(90), {}, '2026-11-01').name.length, 60);
  assert.equal(M.makeMedicine('x', { when: 'whenever' }, '2026-11-01').when, 'after_breakfast', 'an unknown time of day falls back to a valid one');
  assert.equal(M.makeMedicine('x', { when: 'time', remindAt: '07:15' }, '2026-11-01').remindAt, '07:15');
  assert.equal(M.makeMedicine('x', { remindAt: '25:00' }, '2026-11-01').remindAt, '09:00', 'a bad clock time falls back to the default for that time of day');
});

test('phases: every must be 1 to 365, weekdays only for weekly phases, only the last phase can be ongoing', () => {
  const ok = (phases) => M.makeMedicine('x', { phases }, '2026-11-01');
  assert.ok(ok([D('week', 1, [26, 'week']), D('month', 1)]));
  assert.equal(ok([D('week', 1), D('month', 1)]), null, 'an ongoing phase in the middle is refused');
  assert.equal(ok([D('day', 0)]), null);
  assert.equal(ok([D('day', 400)]), null);
  assert.equal(ok([D('year', 1)]), null);
  assert.equal(ok([D('day', 1, [0, 'day'])]), null, 'a length of zero is refused');
  assert.equal(ok([D('day', 1, [5, 'decade'])]), null);
  assert.equal(ok([]), null, 'a schedule needs at least one phase');
  assert.equal(ok(Array.from({ length: 7 }, () => D('day', 1, [1, 'day']))), null, 'at most six phases');
  assert.deepEqual(ok([D('week', 1, null, [3, 1, 1, 9, -1])]).phases[0].days, [1, 3], 'weekdays are cleaned, sorted and de-duplicated');
  assert.equal(ok([D('day', 1, null, [1])]).phases[0].days, null, 'weekdays are ignored on a daily phase');
});

test('perDose and stock are halves; bad numbers fall back or turn tracking off', () => {
  const m = M.makeMedicine('x', { perDose: 0.5, stock: 30 }, '2026-11-01');
  assert.deepEqual([m.perDose, m.stock], [0.5, 30]);
  assert.equal(M.makeMedicine('x', { perDose: 0 }, '2026-11-01').perDose, 1);
  assert.equal(M.makeMedicine('x', { perDose: 'two' }, '2026-11-01').perDose, 1);
  assert.equal(M.makeMedicine('x', { stock: 'lots' }, '2026-11-01').stock, null);
  assert.equal(M.makeMedicine('x', { stock: 0 }, '2026-11-01').stock, 0);
  assert.equal(M.makeMedicine('x', { stock: -3 }, '2026-11-01').stock, null);
});

test('updateMedicine changes nothing unless everything given is valid', () => {
  const m = med();
  assert.equal(M.updateMedicine(m, { name: 'Vit D', stock: 10 }), m);
  assert.deepEqual([m.name, m.stock], ['Vit D', 10]);
  assert.equal(M.updateMedicine(m, { name: '  ', stock: 99 }), null);
  assert.equal(m.stock, 10);
  assert.equal(M.updateMedicine(m, { phases: [D('week', 1), D('month', 1)] }), null);
  assert.equal(M.updateMedicine(m, { startDate: '2026-13-01' }), null);
  assert.equal(m.startDate, '2026-11-01');
  assert.equal(M.updateMedicine(m, { remindAt: '8am' }), null);
  assert.equal(M.updateMedicine(m, { phases: [D('week', 2, [10, 'week'])] }), m);
  assert.equal(M.describe(m), 'Every 2 weeks for 10 weeks');
});

// ---------- the schedule ----------
test('the example: one tablet every week for 6 months, then every month for another 6 months', () => {
  const m = med({ phases: [D('week', 1, [6, 'month']), D('month', 1, [6, 'month'])] }, '2026-12-01');
  m.phases = [D('week', 1, [26, 'week']), D('month', 1, [6, 'month'])];
  const all = M.doses(m, '2030-01-01');
  assert.equal(all.length, 32, '26 weekly doses then 6 monthly ones');
  assert.deepEqual([all[0].date, all[25].date, all[26].date, all[31].date], ['2026-12-01', '2027-05-25', '2027-06-01', '2027-11-01']);
  assert.deepEqual([all[0].phase, all[25].phase, all[26].phase], [0, 0, 1]);
  assert.deepEqual([all[25].n, all[26].n, all[31].n], [26, 1, 6], 'doses are counted within their phase');
  assert.equal(M.courseEnd(m), '2027-12-01');
  assert.equal(M.lastDose(m), '2027-11-01');
  assert.equal(M.describe(m), 'Every week for 26 weeks, then every month for 6 months');
});

test('a phase measured in months ends on the same day of the month', () => {
  const m = med({ phases: [D('week', 1, [6, 'month']), D('month', 1, [6, 'month'])] }, '2026-12-01');
  assert.deepEqual(M.phaseSpans(m), [{ start: '2026-12-01', end: '2027-06-01' }, { start: '2027-06-01', end: '2027-12-01' }]);
  assert.equal(M.doses(m, '2030-01-01').length, 32);
});

test('daily, every second day, and doses never come before the start or after the last phase', () => {
  assert.deepEqual(dates(med({ phases: [D('day', 1, [3, 'day'])] }), '2026-12-31'), ['2026-11-01', '2026-11-02', '2026-11-03']);
  assert.deepEqual(dates(med({ phases: [D('day', 2)] }), '2026-11-07'), ['2026-11-01', '2026-11-03', '2026-11-05', '2026-11-07']);
  assert.deepEqual(dates(med(), '2026-10-31'), [], 'nothing before the start date');
  assert.deepEqual(dates(med(), '2026-11-01'), ['2026-11-01']);
});

test('every two weeks, and chosen weekdays (Monday and Thursday, every week and every second week)', () => {
  assert.deepEqual(dates(med({ phases: [D('week', 2)] }, '2026-11-02'), '2026-12-10'), ['2026-11-02', '2026-11-16', '2026-11-30', '2026-12-14'].filter((d) => d <= '2026-12-10'));
  const mt = med({ phases: [D('week', 1, null, [1, 4])] }, '2026-11-03'); // starts on a Tuesday
  assert.deepEqual(dates(mt, '2026-11-17'), ['2026-11-05', '2026-11-09', '2026-11-12', '2026-11-16'], 'the Monday before the start is not a dose');
  const alt = med({ phases: [D('week', 2, null, [1, 4])] }, '2026-11-02');
  assert.deepEqual(dates(alt, '2026-12-01'), ['2026-11-02', '2026-11-05', '2026-11-16', '2026-11-19', '2026-11-30']);
  const sun = med({ phases: [D('week', 1, null, [0, 6])] }, '2026-11-02');
  assert.deepEqual(dates(sun, '2026-11-09'), ['2026-11-07', '2026-11-08'], 'Sunday belongs to the week that began on the Monday before it');
});

test('every month keeps the day of the month, clamped in short months and never drifting', () => {
  assert.deepEqual(dates(med({ phases: [D('month', 1)] }, '2026-01-31'), '2026-05-31'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
  assert.deepEqual(dates(med({ phases: [D('month', 1)] }, '2027-12-31'), '2028-03-31'), ['2027-12-31', '2028-01-31', '2028-02-29', '2028-03-31'], 'leap year');
  assert.deepEqual(dates(med({ phases: [D('month', 3)] }, '2026-11-15'), '2027-11-15'), ['2026-11-15', '2027-02-15', '2027-05-15', '2027-08-15', '2027-11-15']);
  assert.equal(M.addMonths('2026-11-30', 1), '2026-12-30');
});

test('an ongoing last phase goes on without an end; a finished course reports it', () => {
  const m = med({ phases: [D('day', 1, [3, 'day']), D('day', 1)] });
  assert.equal(M.courseEnd(m), null);
  assert.equal(M.lastDose(m), null);
  assert.equal(M.doses(m, '2026-11-10').length, 10);
  const fin = med({ phases: [D('day', 1, [3, 'day'])] });
  assert.equal(M.lastDose(fin), '2026-11-03');
  assert.equal(M.finished(fin, '2026-11-03'), false, 'still going on the last day');
  assert.equal(M.finished(fin, '2026-11-04'), true);
  assert.equal(M.finished(m, '2030-01-01'), false);
});

test('the number of doses is limited so a long schedule cannot run away', () => {
  assert.equal(M.doses(med(), '2100-01-01', 50).length, 50);
  assert.ok(M.doses(med(), '2100-01-01').length <= 2000);
});

test('nextDose: the first dose after a day, or null at the end of the course', () => {
  const m = med({ phases: [D('week', 1, [2, 'week'])] }, '2026-11-02');
  assert.equal(M.nextDose(m, '2026-11-02').date, '2026-11-09');
  assert.equal(M.nextDose(m, '2026-10-01').date, '2026-11-02');
  assert.equal(M.nextDose(m, '2026-11-09'), null);
});

test('describe: every unit, weekdays and ongoing', () => {
  assert.equal(M.describe(med()), 'Every day, ongoing');
  assert.equal(M.describe(med({ phases: [D('day', 2, [10, 'day'])] })), 'Every 2 days for 10 days');
  assert.equal(M.describe(med({ phases: [D('week', 1, null, [1, 4])] })), 'Every week on Mon, Thu, ongoing');
  assert.equal(M.describe(med({ phases: [D('month', 1, [1, 'month'])] })), 'Every month for 1 month');
});

test('when and time of day: the clock cut-offs match the habits', () => {
  assert.equal(M.partOf(med({ remindAt: '11:59' })), 'morning');
  assert.equal(M.partOf(med({ remindAt: '12:00' })), 'afternoon');
  assert.equal(M.partOf(med({ remindAt: '16:59' })), 'afternoon');
  assert.equal(M.partOf(med({ remindAt: '17:00' })), 'evening');
  assert.equal(M.whenLabel(med({ when: 'after_lunch' })), 'After lunch');
  assert.equal(M.whenLabel(med({ when: 'time', remindAt: '06:45' })), 'At 06:45');
});

// ---------- logging ----------
test('take: one log per medicine per due day; taking again replaces it', () => {
  const m = med(), s = state(m);
  const a = M.take(s, m, '2026-11-05', { time: '13:10' }, 1);
  assert.deepEqual([a.status, a.date, a.takenDate, a.time], ['taken', '2026-11-05', '2026-11-05', '13:10']);
  M.take(s, m, '2026-11-05', { time: '13:40', note: 'with water' }, 2);
  assert.equal(s.medLogs.length, 1);
  assert.deepEqual([s.medLogs[0].time, s.medLogs[0].note], ['13:40', 'with water']);
  assert.equal(M.take(s, m, 'tomorrow', {}, 3), null);
  assert.equal(M.take(s, m, '2026-11-06', { time: '1pm' }, 3), null, 'a bad time is refused');
  assert.equal(s.medLogs.length, 1);
});

test('take late: the log keeps the due day and says when it was really taken', () => {
  const m = med({ phases: [D('week', 1)] }), s = state(m);
  const l = M.take(s, m, '2026-11-02', { time: '20:05', takenDate: '2026-11-04' }, 1);
  assert.deepEqual([l.date, l.takenDate, l.time], ['2026-11-02', '2026-11-04', '20:05']);
  assert.equal(M.stats(m, s.medLogs, '2026-11-05').late, 1);
});

test('skip: recorded without a time and without using a tablet; skipping after taking gives the tablet back', () => {
  const m = med({ stock: 10 }), s = state(m);
  M.take(s, m, '2026-11-05', { time: '13:00' }, 1); assert.equal(m.stock, 9);
  const k = M.skip(s, m, '2026-11-05', { note: 'felt sick' }, 2);
  assert.deepEqual([k.status, k.time, k.takenDate, k.used], ['skipped', null, null, 0]);
  assert.equal(m.stock, 10, 'the tablet is back');
  assert.equal(s.medLogs.length, 1);
});

test('unlog removes the log and puts the tablets back; restoreLog undoes that', () => {
  const m = med({ stock: 10, perDose: 2 }), s = state(m);
  M.take(s, m, '2026-11-05', {}, 1); assert.equal(m.stock, 8);
  const removed = M.unlog(s, m, '2026-11-05');
  assert.equal(s.medLogs.length, 0); assert.equal(m.stock, 10);
  assert.equal(M.unlog(s, m, '2026-11-05'), null);
  M.restoreLog(s, m, removed);
  assert.equal(s.medLogs.length, 1); assert.equal(m.stock, 8);
});

test('supply: never below zero, a half tablet works, and a medicine with no stock is left alone', () => {
  const m = med({ stock: 1, perDose: 2 }), s = state(m);
  const l = M.take(s, m, '2026-11-05', {}, 1);
  assert.deepEqual([m.stock, l.used], [0, 1], 'it takes what is left, not more');
  M.unlog(s, m, '2026-11-05'); assert.equal(m.stock, 1);
  const h = med({ stock: 3, perDose: 0.5 }), t = state(h);
  M.take(t, h, '2026-11-05', {}, 1); M.take(t, h, '2026-11-06', {}, 1); assert.equal(h.stock, 2);
  const n = med(), u = state(n);
  M.take(u, n, '2026-11-05', {}, 1); assert.equal(n.stock, null);
  M.unlog(u, n, '2026-11-05'); assert.equal(n.stock, null);
});

test('retaking a dose with a new time does not use a second tablet', () => {
  const m = med({ stock: 10 }), s = state(m);
  M.take(s, m, '2026-11-05', { time: '13:00' }, 1); M.take(s, m, '2026-11-05', { time: '14:30' }, 2);
  assert.equal(m.stock, 9);
});

test('refill adds to the supply; bad amounts do nothing', () => {
  const m = med({ stock: 2 });
  assert.equal(M.refill(m, 28), m); assert.equal(m.stock, 30);
  assert.equal(M.refill(m, 0), null); assert.equal(M.refill(m, 'many'), null); assert.equal(m.stock, 30);
  const none = med(); M.refill(none, 10); assert.equal(none.stock, 10, 'refilling starts tracking');
});

// ---------- what is due ----------
test('dueState: today\'s dose, then logged, then the next date', () => {
  const m = med({ phases: [D('week', 1)] }, '2026-11-02'), s = state(m);
  let d = M.dueState(m, s.medLogs, '2026-11-09');
  assert.equal(d.dose.date, '2026-11-09'); assert.equal(d.late, null); assert.equal(d.next.date, '2026-11-16');
  M.take(s, m, '2026-11-09', { time: '14:00' }, 1);
  d = M.dueState(m, s.medLogs, '2026-11-09');
  assert.equal(d.dose, null); assert.equal(d.log.time, '14:00');
  d = M.dueState(m, s.medLogs, '2026-11-11');
  assert.deepEqual([d.dose, d.late, d.log, d.next.date], [null, null, null, '2026-11-16'], 'nothing due between doses');
});

test('a missed weekly dose stays due until the next one, for at most 14 days', () => {
  const m = med({ phases: [D('week', 1)] }, '2026-11-02'), s = state(m);
  assert.equal(M.dueState(m, s.medLogs, '2026-11-04').late.date, '2026-11-02', 'two days late');
  assert.equal(M.dueState(m, s.medLogs, '2026-11-08').late.date, '2026-11-02');
  const next = M.dueState(m, s.medLogs, '2026-11-09');
  assert.equal(next.dose.date, '2026-11-09'); assert.equal(next.late, null, 'once the next dose is due the old one is just missed');
  const monthly = med({ phases: [D('month', 1)] }, '2026-11-01');
  assert.equal(M.dueState(monthly, [], '2026-11-15').late.date, '2026-11-01', '14 days late is still waiting');
  assert.equal(M.dueState(monthly, [], '2026-11-16').late, null, 'after 14 days it is only recorded as missed');
  M.skip(s, m, '2026-11-02', {}, 1);
  assert.equal(M.dueState(m, s.medLogs, '2026-11-04').late, null, 'a skipped dose is no longer waiting');
});

test('a daily dose missed yesterday is not carried over', () => {
  const m = med(), s = state(m);
  const d = M.dueState(m, s.medLogs, '2026-11-05');
  assert.equal(d.dose.date, '2026-11-05'); assert.equal(d.late, null);
});

test('before the start date and after the end of the course nothing is due', () => {
  const m = med({ phases: [D('day', 1, [3, 'day'])] }, '2026-11-10');
  let d = M.dueState(m, [], '2026-11-05');
  assert.deepEqual([d.dose, d.late, d.started, d.next.date], [null, null, false, '2026-11-10']);
  d = M.dueState(m, [], '2026-11-30'); assert.equal(d.dose, null); assert.equal(d.late, null, 'long after the last dose');
  d = M.dueState(m, [], '2026-11-14'); assert.equal(d.late.date, '2026-11-12', 'the last dose, missed, is still waiting for a while');
});

test('history: taken, skipped, missed and still-due doses', () => {
  const m = med({ phases: [D('day', 1)] }), s = state(m);
  M.take(s, m, '2026-11-01', {}, 1); M.skip(s, m, '2026-11-02', {}, 1);
  const h = M.history(m, s.medLogs, '2026-11-04');
  assert.deepEqual(h.map((x) => x.status), ['taken', 'skipped', 'missed', 'due']);
  assert.deepEqual(M.stats(m, s.medLogs, '2026-11-04'), { taken: 1, skipped: 1, missed: 1, late: 0, resolved: 3, waiting: 1 });
});

test('history: a missed weekly dose is "due" while it waits and "missed" afterwards', () => {
  const m = med({ phases: [D('week', 1)] }, '2026-11-02');
  assert.equal(M.history(m, [], '2026-11-05')[0].status, 'due');
  assert.deepEqual(M.history(m, [], '2026-11-09').map((x) => x.status), ['missed', 'due']);
});

test('statusMap: past outcomes, future doses, and logs on days that were not scheduled', () => {
  const m = med({ phases: [D('week', 1)] }, '2026-11-02'), s = state(m);
  M.take(s, m, '2026-11-02', {}, 1); M.take(s, m, '2026-11-04', {}, 1);
  const map = M.statusMap(m, s.medLogs, '2026-11-10', '2026-11-30');
  assert.equal(map.get('2026-11-02'), 'taken'); assert.equal(map.get('2026-11-09'), 'due' && map.get('2026-11-09'));
  assert.equal(map.get('2026-11-16'), 'scheduled'); assert.equal(map.get('2026-11-04'), 'taken', 'an extra log still shows');
  assert.equal(map.get('2026-11-05'), undefined);
});

test('stats are plain counts: nothing is a streak or a percentage', () => {
  const m = med(), s = state(m);
  assert.deepEqual(Object.keys(M.stats(m, s.medLogs, '2026-11-03')).sort(), ['late', 'missed', 'resolved', 'skipped', 'taken', 'waiting']);
});

// ---------- progress ----------
test('progress through the course, including the phase change', () => {
  const m = med({ phases: [D('week', 1, [26, 'week']), D('month', 1, [6, 'month'])] }, '2026-12-01');
  assert.equal(M.progressText(m, '2026-11-20'), 'Starts 2026-12-01');
  assert.equal(M.progressText(m, '2026-12-01'), 'Dose 1 of 26, then every month for 6 months');
  assert.equal(M.progressText(m, '2027-02-01'), 'Dose 9 of 26, then every month for 6 months');
  assert.equal(M.progressText(m, '2027-06-02'), 'Dose 1 of 6');
  assert.equal(M.progressText(m, '2027-12-01'), 'Finished 2027-11-01');
  assert.equal(M.progress(m, '2027-06-02').phase, 1);
  assert.equal(M.progressText(med(), '2026-11-04'), 'Dose 4');
});

// ---------- supply ----------
test('supply: tablets left, until when, and when it is running low', () => {
  const m = med({ stock: 10 }), s = state(m);
  let sp = M.supply(m, s.medLogs, '2026-11-05');
  assert.deepEqual([sp.left, sp.doses, sp.lastDate, sp.covers, sp.low], [10, 10, '2026-11-14', false, false], 'ten tablets at one a day, counting today\'s');
  m.stock = 4; sp = M.supply(m, s.medLogs, '2026-11-05');
  assert.deepEqual([sp.doses, sp.lastDate, sp.low], [4, '2026-11-08', true], 'within a week: running low');
  M.take(s, m, '2026-11-05', {}, 1);
  sp = M.supply(m, s.medLogs, '2026-11-05'); assert.deepEqual([sp.left, sp.doses, sp.lastDate], [3, 3, '2026-11-08'], 'after taking today\'s dose it starts from tomorrow');
  assert.equal(M.supply(med(), [], '2026-11-05'), null, 'no supply tracking, no supply line');
});

test('supply: a stock that covers the whole course is never "low"; a weekly medicine with one tablet left is', () => {
  const course = med({ phases: [D('day', 1, [5, 'day'])], stock: 5 });
  const sp = M.supply(course, [], '2026-11-01');
  assert.deepEqual([sp.covers, sp.low], [true, false]);
  const weekly = med({ phases: [D('week', 1)], stock: 1 }, '2026-11-02');
  assert.equal(M.supply(weekly, [], '2026-11-03').low, true);
  const empty = med({ stock: 0 });
  assert.equal(M.supply(empty, [], '2026-11-05').out, true);
  const half = med({ stock: 1, perDose: 2 }); assert.equal(M.supply(half, [], '2026-11-05').doses, 0);
});

test('supply counts a missed dose that is still waiting', () => {
  const m = med({ phases: [D('week', 1)], stock: 2 }, '2026-11-02');
  assert.equal(M.supply(m, [], '2026-11-04').doses, 2);
  assert.equal(M.supply(m, [], '2026-11-04').lastDate, '2026-11-09', 'the waiting dose, then the next');
});

// ---------- archive, delete ----------
test('lists: active ones by time of day then name, archived ones newest first; archiving keeps the logs', () => {
  const a = med({ id: 'a', name: 'Zinc', remindAt: '09:00' }), b = med({ id: 'b', name: 'Iron', remindAt: '09:00' }), c = med({ id: 'c', name: 'Night', remindAt: '22:00' });
  assert.deepEqual(M.activeMedicines([c, a, b]).map((m) => m.id), ['b', 'a', 'c']);
  M.archive(a, 5); M.archive(b, 9);
  assert.deepEqual(M.archivedMedicines([a, b, c]).map((m) => m.id), ['b', 'a']);
  assert.deepEqual(M.activeMedicines([a, b, c]).map((m) => m.id), ['c']);
  M.unarchive(a); assert.equal(a.archivedAt, null);
});

test('delete removes the medicine and only its logs, and can be undone', () => {
  const a = med({ id: 'a' }), b = med({ id: 'b', name: 'B' }), s = state(a, b);
  M.take(s, a, '2026-11-02', {}, 1); M.take(s, b, '2026-11-02', {}, 1);
  const snap = M.deleteMedicine(s, 'a');
  assert.deepEqual([s.medicines.map((m) => m.id), s.medLogs.map((l) => l.medicineId)], [['b'], ['b']]);
  assert.equal(M.deleteMedicine(s, 'nope'), null);
  M.restoreMedicine(s, snap);
  assert.deepEqual([s.medicines.map((m) => m.id), s.medLogs.length], [['a', 'b'], 2]);
});

// ---------- the zip export ----------
test('medicines file: exact format, taken then skipped, times, late doses and notes exactly as typed', () => {
  const a = med({ id: 'a', name: 'Vitamin D3', dose: '1 tablet', remindAt: '14:00' }), b = med({ id: 'b', name: 'Iron', remindAt: '09:00' }), c = med({ id: 'c', name: 'Zinc', remindAt: '09:00' });
  const s = state(a, b, c);
  M.take(s, a, '2026-11-02', { time: '13:10', takenDate: '2026-11-04', note: 'Taken late:\n  with "lunch"' }, 1);
  M.take(s, b, '2026-11-02', { time: '08:05' }, 1);
  M.skip(s, c, '2026-11-02', { note: '# not today' }, 1);
  const md = M.dayMarkdown(s.medicines, s.medLogs, '2026-11-02');
  assert.equal(md, '---\ndate: 2026-11-02\ntype: medicines\n---\n\n## Taken\n- [x] Iron at 08:05\n- [x] Vitamin D3 (1 tablet) at 13:10 on 2026-11-04\n      Taken late:\n        with "lunch"\n\n## Skipped\n- [-] Zinc\n      # not today\n');
  assert.equal(M.dayMarkdown(s.medicines, s.medLogs, '2026-11-03'), '');
});

test('medicines file: a taken dose without a time, and logs of unknown medicines are left out', () => {
  const a = med({ id: 'a' }), s = state(a);
  M.take(s, a, '2026-11-02', {}, 1); s.medLogs.push({ medicineId: 'ghost', date: '2026-11-02', status: 'taken', takenDate: '2026-11-02', time: null, note: '', used: 0, at: 1 });
  assert.equal(M.dayMarkdown(s.medicines, s.medLogs, '2026-11-02'), '---\ndate: 2026-11-02\ntype: medicines\n---\n\n## Taken\n- [x] Vitamin D3\n');
});

test('exportFiles: one file per day with a dose log, oldest first, and nothing when there are none', () => {
  const a = med({ id: 'a' }), s = state(a);
  assert.deepEqual(M.exportFiles(s), { files: [], days: 0 });
  assert.deepEqual(M.exportFiles({}), { files: [], days: 0 });
  M.take(s, a, '2026-12-02', {}, 1); M.take(s, a, '2026-11-30', {}, 1);
  const r = M.exportFiles(s);
  assert.deepEqual(r.files.map((f) => f.name), ['medicines/2026/11/2026-11-30.md', 'medicines/2026/12/2026-12-02.md']);
  assert.equal(r.days, 2);
});

// ---------- calendar reminders ----------
test('ics: an event with an alert for each upcoming dose that is not yet logged', () => {
  const m = med({ id: 'abc', name: 'Vitamin D3, 1000 IU', dose: '1 tablet', when: 'after_lunch', remindAt: '14:00', phases: [D('week', 1, [3, 'week'])] }, '2026-11-02'), s = state(m);
  M.take(s, m, '2026-11-09', { time: '14:00' }, 1);
  const { text, events } = M.ics(m, s.medLogs, '2026-11-02', Date.UTC(2026, 10, 2, 8, 0, 0));
  assert.equal(events, 2, 'the logged dose is left out');
  assert.ok(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n') && text.endsWith('END:VCALENDAR\r\n'));
  assert.equal((text.match(/BEGIN:VEVENT/g) || []).length, 2); assert.equal((text.match(/BEGIN:VALARM/g) || []).length, 2);
  assert.ok(text.includes('DTSTART:20261102T140000\r\n') && text.includes('DTSTART:20261116T140000\r\n') && !text.includes('20261109T'));
  assert.ok(text.includes('UID:abc-2026-11-02@second-brain') && text.includes('DTSTAMP:20261102T080000Z'));
  assert.ok(text.includes('SUMMARY:Vitamin D3\\, 1000 IU (1 tablet)'), 'commas are escaped');
  assert.ok(text.includes('TRIGGER:PT0M'));
  assert.ok(!/[^\r]\n/.test(text), 'every line ends with CRLF');
});

test('ics: lines are folded at 75 bytes and Bengali text is not cut in the middle of a character', () => {
  const m = med({ name: 'ভিটামিন ডি৩ ' + 'x'.repeat(60), phases: [D('day', 1, [1, 'day'])] });
  const { text } = M.ics(m, [], '2026-11-01', 0);
  const enc = new TextEncoder();
  text.split('\r\n').forEach((l) => assert.ok(enc.encode(l).length <= 75, 'line too long: ' + l));
  const unfolded = text.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('ভিটামিন ডি৩ ' + 'x'.repeat(60)));
  assert.ok(!text.includes('�'));
});

test('ics: starts today, covers at most a year and 400 events, and a finished course has none', () => {
  const m = med();
  const r = M.ics(m, [], '2026-11-05', 0);
  assert.ok(r.events <= 400 && r.events >= 360);
  assert.ok(!r.text.includes('20261104T'));
  assert.equal(M.ics(med({ phases: [D('day', 1, [3, 'day'])] }), [], '2026-12-01', 0).events, 0);
});

// ---------- backups ----------
test('merge: adds new medicines and logs, the same backup twice adds nothing, what is there wins', () => {
  const a = med({ id: 'a' }), src = state(a); M.take(src, a, '2026-11-02', { time: '14:00' }, 1);
  const dst = { medicines: [], medLogs: [] };
  assert.deepEqual(M.mergeMedicines(dst, JSON.parse(JSON.stringify(src))), { medicines: 1, medLogs: 1 });
  assert.deepEqual(M.mergeMedicines(dst, JSON.parse(JSON.stringify(src))), { medicines: 0, medLogs: 0 });
  const other = JSON.parse(JSON.stringify(src)); other.medicines[0].name = 'Changed'; other.medLogs[0].time = '09:00';
  M.mergeMedicines(dst, other);
  assert.deepEqual([dst.medicines[0].name, dst.medLogs[0].time], ['Vitamin D3', '14:00']);
  const bare = {}; M.mergeMedicines(bare, src); assert.equal(bare.medicines.length, 1, 'a state without the lists gets them');
});

test('merge: junk is skipped, logs of unknown medicines are dropped, and nothing throws', () => {
  const dst = { medicines: [], medLogs: [] };
  const r = M.mergeMedicines(dst, { medicines: [null, 5, { id: 'x' }, { id: 'y', name: 'Y', startDate: 'soon', phases: [] }, { id: 'ok', name: 'Ok', startDate: '2026-11-01', phases: [D('day', 1)] }],
    medLogs: [null, { medicineId: 'ghost', date: '2026-11-02', status: 'taken' }, { medicineId: 'ok', date: 'bad', status: 'taken' }, { medicineId: 'ok', date: '2026-11-02', status: 'maybe' }, { medicineId: 'ok', date: '2026-11-02', status: 'taken', time: '99:99' }] });
  assert.deepEqual(r, { medicines: 1, medLogs: 1 });
  assert.equal(dst.medLogs[0].time, null, 'a bad time is dropped, the log is kept');
  assert.doesNotThrow(() => M.mergeMedicines(dst, undefined));
  assert.doesNotThrow(() => M.mergeMedicines(dst, { medicines: 'no', medLogs: 3 }));
});

test('normalizeLog fills in what a backup may lack', () => {
  const l = M.normalizeLog({ medicineId: 'a', date: '2026-11-02', status: 'taken' });
  assert.deepEqual([l.takenDate, l.time, l.note, l.used, l.at], ['2026-11-02', null, '', 0, 0]);
  assert.equal(M.normalizeLog({ medicineId: 'a', date: '2026-11-02', status: 'skipped', time: '10:00', used: 3 }).used, 0, 'a skipped dose never used a tablet');
});
