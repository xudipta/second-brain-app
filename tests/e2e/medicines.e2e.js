// Medicines: add with phases, Today (due, taken, undo, change time, missed weekly dose, skip), supply, Review, calendar file,
// export and backup. The clock is fixed, so the dates below do not depend on the day the test runs.
const fs = require('fs');
const readZip = require('./zip');
module.exports = { name: 'Medicines: schedule, one-tap logging, supply, Review, calendar file, export, backup', async run(t) {
  const { url: U, ok, tmp: D, browser: b } = t; const errs = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', timezoneId: 'Asia/Kolkata', acceptDownloads: true });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
  const at = async (iso, hash) => { await ctx.clock.setFixedTime(new Date(iso + '+05:30')); await p.goto(U + hash); await p.reload(); await p.waitForSelector('.page-title, h1'); };
  const state = (fn) => p.evaluate(fn);
  const toast = () => p.textContent('#toast');
  const row = () => p.locator('.medrow').first();

  // ===== A. nothing until there is a medicine =====
  await at('2026-11-09T13:20:00', '#/');
  ok(await p.locator('h2:text-is("Medicines")').count() === 0, 'a new install has no Medicines section on Today');
  await p.goto(U + '#/more'); await p.waitForSelector('text=Prescriptions, doses and supply');
  ok(await p.locator('a.row-item:has-text("Medicines")').count() === 1, 'More has a Medicines row');
  await p.click('a.row-item:has-text("Medicines")'); await p.waitForSelector('text=No medicines yet');
  ok(await p.locator('text=never suggests a dose').count() === 1, 'the page says it is a record, not advice');

  // ===== B. add: one tablet every week for 26 weeks, then every month for 6 months, after lunch, 30 tablets =====
  await p.click('text=+ Add medicine'); await p.waitForSelector('.modal');
  await p.click('.modal button[type=submit]');
  ok((await p.textContent('#med-msg')) === 'Give the medicine a name.', 'a name is required');
  await p.fill('.modal input[placeholder^="For example: Vitamin"]', 'Vitamin D3'); await p.fill('.modal input[placeholder^="For example: 1 tablet"]', '1 tablet, 1000 IU');
  await p.selectOption('.modal select >> nth=0', 'after_lunch');
  ok(await p.inputValue('.modal input[type=time]') === '14:00', 'the reminder time follows "after lunch"');
  await p.click('.modal button:has-text("Every week")');
  ok(await p.locator('.modal .chipset[aria-label$="on these days (optional)"] button').count() === 7, 'a weekly schedule offers the seven weekdays');
  await p.uncheck('.modal input[type=checkbox]'); await p.fill('.modal [data-pk="0-lenN"]', '26'); await p.selectOption('.modal [data-pk="0-lenUnit"]', 'week');
  await p.click('.modal [data-pk="add-phase"]'); await p.fill('.modal [data-pk="1-every"]', '1'); await p.uncheck('.modal [data-pk="1-ongoing"]'); await p.fill('.modal [data-pk="1-lenN"]', '6');
  ok((await p.textContent('.modal .summary')) === 'Every week for 26 weeks, then every month for 6 months', 'the summary reads back the schedule');
  await p.fill('.modal [data-pk="0-every"]', '0');
  ok((await p.textContent('.modal .summary')) === 'Check the numbers in the schedule.', 'a bad number is flagged in the summary');
  await p.click('.modal button[type=submit]'); ok((await p.textContent('#med-msg')).startsWith('Check the numbers in schedule 1'), 'and refused on save, with the schedule named');
  await p.fill('.modal [data-pk="0-every"]', '1');
  await p.fill('.modal input[placeholder="Optional"] >> nth=0', '30');
  await p.click('.modal button[type=submit]'); await p.waitForTimeout(400);
  const m0 = await state(() => JSON.parse(JSON.stringify(Vault.state.medicines[0])));
  ok(m0.name === 'Vitamin D3' && m0.dose === '1 tablet, 1000 IU' && m0.when === 'after_lunch' && m0.remindAt === '14:00' && m0.stock === 30 && m0.startDate === '2026-11-09', `saved: ${m0.name}, ${m0.when}, stock ${m0.stock}, from ${m0.startDate}`);
  ok(JSON.stringify(m0.phases) === JSON.stringify([{ unit: 'week', every: 1, days: null, length: { n: 26, unit: 'week' } }, { unit: 'month', every: 1, days: null, length: { n: 6, unit: 'month' } }]), 'both phases are stored');
  const card = await p.locator('.mrow').first().innerText();
  ok(card.includes('Every week for 26 weeks, then every month for 6 months. After lunch.') && card.includes('Dose 1 of 26, then every month for 6 months') && /30 tablets left, enough until August 10, 2027/.test(card), `the manager shows the schedule, progress and supply: ${card.replace(/\n/g, ' | ')}`);

  // ===== C. Today: due, one-tap taken, undo, change the time, remove =====
  await at('2026-11-09T13:20:00', '#/');
  ok(await p.locator('h2:text-is("Medicines")').count() === 1 && (await p.locator('.section:has(h2:text-is("Medicines")) .count-chip').innerText()) === '1 due', 'Today shows Medicines with "1 due"');
  ok((await row().innerText()).includes('1 tablet, 1000 IU · After lunch'), 'the row shows the dose and when');
  ok(await p.locator('.medrow .cb').getAttribute('aria-label') === 'Mark taken: Vitamin D3, 1 tablet, 1000 IU' && await p.locator('.medrow .cb').getAttribute('aria-checked') === 'false', 'the checkbox has a full accessible name and state');
  await p.click('.medrow .cb'); await p.waitForTimeout(250);
  ok((await row().locator('.when-chip').innerText()).trim() === 'Taken 1:20 PM' && (await toast()).startsWith('Vitamin D3 taken at 1:20 PM.'), `one tap logs it with the time: "${await toast()}"`);
  let lg = await state(() => ({ logs: Vault.state.medLogs.length, stock: Vault.state.medicines[0].stock, l: Vault.state.medLogs[0] }));
  ok(lg.logs === 1 && lg.stock === 29 && lg.l.date === '2026-11-09' && lg.l.takenDate === '2026-11-09' && lg.l.time === '13:20' && lg.l.used === 1, `stored: due 9 Nov, taken 13:20, a tablet used (stock ${lg.stock})`);
  ok((await p.locator('.section:has(h2:text-is("Medicines")) .count-chip').count()) === 0, 'the "due" count goes away');
  await p.click('#toast button:has-text("Undo")'); await p.waitForTimeout(300);
  lg = await state(() => ({ logs: Vault.state.medLogs.length, stock: Vault.state.medicines[0].stock }));
  ok(lg.logs === 0 && lg.stock === 30, 'Undo removes the log and puts the tablet back');
  await at('2026-11-09T13:20:00', '#/'); await p.click('.medrow .cb'); await p.waitForTimeout(200);
  await p.click('.medrow .when-chip'); await p.waitForSelector('.modal');
  ok(await p.inputValue('.modal input[type=time]') === '13:20', 'the dose sheet opens with the time it was taken');
  await p.fill('.modal input[type=time]', '14:05'); await p.fill('.modal textarea', 'with lunch'); await p.click('.modal button[type=submit]'); await p.waitForTimeout(300);
  ok((await row().locator('.when-chip').innerText()).trim() === 'Taken 2:05 PM' && await state(() => Vault.state.medicines[0].stock) === 29, 'changing the time keeps one log and uses no second tablet');
  await p.click('.medrow .when-chip'); await p.waitForSelector('.modal'); await p.click('.modal button:has-text("Remove this log")'); await p.waitForTimeout(300);
  ok(await state(() => Vault.state.medLogs.length) === 0 && await state(() => Vault.state.medicines[0].stock) === 30 && (await toast()).includes('unmarked'), 'removing the log restores the tablet');
  await p.click('.medrow .cb'); await p.waitForTimeout(200); await p.click('.medrow .cb'); await p.waitForTimeout(200);
  ok(await state(() => Vault.state.medLogs.length) === 0 && await p.locator('.medrow .cb').getAttribute('aria-checked') === 'false', 'tapping a taken dose again un-takes it');
  await p.click('.medrow .cb'); await p.waitForTimeout(200);

  // ===== D. a weekly dose is only due on its day; a missed one waits, then is just missed =====
  await at('2026-11-11T09:00:00', '#/');
  ok((await row().innerText()).includes('Next Mon, Nov 16') && await p.locator('.medrow .cb[role=checkbox]').count() === 0, 'Wednesday: the Monday dose was taken, so it shows only the next date');
  await state(() => { Vault.state.medLogs.length = 0; Vault.state.medicines[0].stock = 30; Vault.touch(0); }); await p.reload(); await p.waitForSelector('.medrow');
  ok((await row().innerText()).includes('Due since Mon, Nov 9') && await p.locator('.section:has(h2:text-is("Medicines")) .count-chip').innerText() === '1 due', 'a missed weekly dose stays visible as due since Monday');
  ok((await p.locator('.medrow .cb').getAttribute('aria-label')).includes('due Mon, Nov 9'), 'and the checkbox says which dose it is for');
  await state(() => { Vault.state.medicines[0].stock = 1; Vault.touch(0); }); await p.reload(); await p.waitForSelector('.medrow');
  ok((await p.locator('.medrow small.low').innerText()) === 'Running low: 1 tablet left', 'one tablet left is "Running low", in words');
  await p.goto(U + '#/medicines'); await p.waitForSelector('.mrow'); ok((await p.locator('.mrow').first().innerText()).includes('1 tablet left, enough for the dose due now'), 'the manager says what the last tablet covers');
  await state(() => { Vault.state.medicines[0].stock = 30; Vault.touch(0); }); await p.goto(U + '#/'); await p.reload(); await p.waitForSelector('.medrow');
  await p.click('.medrow .cb'); await p.waitForTimeout(250);
  lg = await state(() => Vault.state.medLogs[0]);
  ok(lg.date === '2026-11-09' && lg.takenDate === '2026-11-11' && lg.time === '09:00', `taken late: due ${lg.date}, taken ${lg.takenDate} ${lg.time}`);
  await p.goto(U + '#/review/medicines'); await p.waitForSelector('.stats');
  ok((await p.locator('.stat').allInnerTexts()).map((x) => x.replace(/\n/g, ' ')).join('|') === '1 of 1 Doses taken|0 Skipped|0 Missed|1 Taken late', `Review counts it as taken late: ${(await p.locator('.stat').allInnerTexts()).map((x) => x.replace(/\n/g, ' ')).join('|')}`);
  await state(() => { Vault.state.medLogs.length = 0; Vault.touch(0); });
  await at('2026-11-16T09:00:00', '#/');
  ok((await row().innerText()).includes('1 tablet, 1000 IU') && !(await row().innerText()).includes('Due since'), 'the next Monday: this week\'s dose is due, last week\'s is just missed');
  await p.goto(U + '#/review/medicines'); await p.waitForSelector('.stats');
  ok((await p.locator('.stat').allInnerTexts()).map((x) => x.replace(/\n/g, ' ')).join('|') === '0 of 1 Doses taken|0 Skipped|1 Missed|0 Taken late', 'Review counts last Monday as missed (plain counts, no streak)');
  ok(!/streak|should|recommend|advice:/i.test((await p.locator('.page-title').innerText()) + (await p.locator('.stats').innerText())), 'no streaks or advice in the numbers');

  // ===== E. a daily dose after lunch: yesterday is not carried over, skip, and the due count =====
  await state(() => { const s = Vault.state; s.medicines[0].archivedAt = 1; const d = Medicines.makeMedicine('Iron', { dose: '1 tablet', when: 'after_breakfast', remindAt: '09:00', stock: 6 }, '2026-11-01', 5); d.id = 'iron'; s.medicines.push(d); Vault.touch(0); });
  await at('2026-11-16T10:00:00', '#/');
  ok(await p.locator('.medrow').count() === 1 && !(await row().innerText()).includes('Due since') && (await row().innerText()).includes('Iron'), 'a daily dose missed yesterday is not carried over');
  ok((await p.locator('.medrow small.low').innerText()).includes('Running low: 6 tablets left'), 'the supply line says "Running low" in words');
  await p.click('.medrow .cb'); await p.waitForTimeout(200); await p.click('.medrow .when-chip'); await p.waitForSelector('.modal');
  await p.click('.modal button:has-text("Skip this dose")'); await p.waitForTimeout(300);
  ok((await row().locator('.when-chip').innerText()).trim() === 'Skipped' && await state(() => Vault.state.medicines.find((m) => m.id === 'iron').stock) === 6, 'skipping replaces the taken log and gives the tablet back');
  await p.click('.medrow .cb'); await p.waitForTimeout(200);
  ok((await row().locator('.when-chip').innerText()).trim().startsWith('Taken ') && await state(() => Vault.state.medLogs.length) === 1, 'ticking a skipped dose marks it taken');

  // ===== F. Review: calendar, past day, month navigation, up next =====
  await state(() => { const m = Vault.state.medicines.find((x) => x.id === 'iron'); Medicines.take(Vault.state, m, '2026-11-14', { time: '09:10' }, 1); Medicines.skip(Vault.state, m, '2026-11-13', { note: 'felt sick' }, 1); Vault.touch(0); });
  await at('2026-11-16T10:00:00', '#/review/medicines');
  ok(await p.locator('.pick button[aria-pressed=true]').innerText() === 'Iron' && (await p.locator('.pick button').allInnerTexts()).includes('Vitamin D3 (archived)'), 'the picker lists active medicines first, archived ones marked');
  const cal = (day) => p.locator(`.cal button.d[aria-label^="${day}"]`);
  ok((await cal('Fri, Nov 13').getAttribute('aria-label')).startsWith('Fri, Nov 13: skipped') && (await cal('Sat, Nov 14').getAttribute('aria-label')).startsWith('Sat, Nov 14: taken at 9:10 AM'), 'calendar days say taken at a time, or skipped, in words');
  ok((await cal('Sun, Nov 15').getAttribute('aria-label')).startsWith('Sun, Nov 15: missed') && (await cal('Mon, Nov 16').getAttribute('aria-label')).startsWith('Mon, Nov 16: taken'), 'a day with no log is "missed"; today shows what was logged');
  ok(await p.locator('.cal .d.future').count() > 0 && (await p.locator('.cal .d.future').first().getAttribute('aria-label')).includes('planned'), 'future doses are marked as planned');
  ok(await p.locator('.key span').count() === 4, 'the key explains each mark with words');
  await cal('Sun, Nov 15').click(); await p.waitForSelector('.modal');
  ok(await p.inputValue('.modal input[type=time]') === '09:00' && await p.inputValue('.modal input[type=date]') === '2026-11-15', 'a past dose opens with its reminder time and its own day');
  await p.fill('.modal input[type=time]', '08:30'); await p.click('.modal button[type=submit]'); await p.waitForTimeout(300);
  ok((await cal('Sun, Nov 15').getAttribute('aria-label')).startsWith('Sun, Nov 15: taken at 8:30 AM') && await state(() => Vault.state.medicines.find((m) => m.id === 'iron').stock) === 3, 'logging a past day works and uses a tablet');
  const stats = (await p.locator('.stat').allInnerTexts()).map((x) => x.replace(/\n/g, ' ')).join('|');
  ok(stats === '3 of 16 Doses taken|1 Skipped|12 Missed|0 Taken late', `counts: ${stats}`);
  ok(await p.locator('.sub:has-text("tablets left")').count() === 1 && (await p.locator('.sub:has-text("tablets left")').innerText()).includes('enough until'), 'the supply line is on the panel');
  ok(await p.locator('button[aria-label^="Previous month, October"]').isDisabled(), 'no months before the start');
  ok(await p.locator('ul.plain li').count() === 4, '"Up next" lists four doses');

  // ===== G. refill, archive and delete =====
  await p.goto(U + '#/medicines'); await p.waitForSelector('.mrow');
  await p.click('button[aria-label="Refill Iron"]'); await p.waitForSelector('.modal');
  await p.click('.modal button[type=submit]'); ok((await p.textContent('#refill-msg')) === 'Enter how many tablets you added.', 'a refill needs a number');
  await p.fill('.modal input[type=number]', '28'); await p.click('.modal button[type=submit]'); await p.waitForTimeout(300);
  ok(await state(() => Vault.state.medicines.find((m) => m.id === 'iron').stock) === 31 && (await p.locator('.mrow').first().innerText()).includes('31 tablets left'), 'refill adds to the supply');
  await p.click('button[aria-label="Archive Iron"]'); await p.waitForTimeout(300);
  ok((await p.locator('h2:text-is("Archived")').count()) === 1 && (await toast()).includes('archived'), 'archiving moves it to Archived (history kept)');
  await p.click('#toast button:has-text("Undo")'); await p.waitForTimeout(300);
  ok(await state(() => Vault.state.medicines.find((m) => m.id === 'iron').archivedAt) === null, 'Undo brings it back');
  await state(() => { Medicines.archive(Vault.state.medicines.find((m) => m.id === 'iron'), 9); Vault.touch(0); }); await p.reload(); await p.waitForSelector('.mrow');
  await p.click('button[aria-label="Delete Iron"]'); await p.waitForTimeout(300);
  ok(await state(() => Vault.state.medicines.length) === 1 && await state(() => Vault.state.medLogs.length) === 0, 'delete removes the medicine and its logs');
  await p.click('#toast button:has-text("Undo")'); await p.waitForTimeout(300);
  ok(await state(() => Vault.state.medicines.length) === 2 && await state(() => Vault.state.medLogs.length) === 4, 'Undo brings back the medicine and its four logs');
  await state(() => { Medicines.unarchive(Vault.state.medicines.find((m) => m.id === 'iron')); Vault.touch(0); });

  // ===== H. edit =====
  await p.reload(); await p.waitForSelector('.mrow');
  await p.click('button[aria-label="Edit Iron"]'); await p.waitForSelector('.modal');
  ok(await p.inputValue('.modal input[placeholder^="For example: Vitamin"]') === 'Iron' && (await p.textContent('.modal .summary')) === 'Every day, ongoing', 'editing opens with the saved values');
  await p.fill('.modal input[placeholder^="For example: Vitamin"]', 'Iron tablets'); await p.click('.modal button[type=submit]'); await p.waitForTimeout(300);
  ok(await state(() => Vault.state.medicines.find((m) => m.id === 'iron').name) === 'Iron tablets' && await state(() => Vault.state.medLogs.length) === 4, 'a rename keeps the logs');
  await state(() => { Vault.state.medicines.find((m) => m.id === 'iron').name = 'Iron'; Vault.touch(0); });

  // ===== I. calendar file =====
  await at('2026-11-16T10:00:00', '#/medicines');
  await state(() => { const v = Vault.state.medicines.find((m) => m.id !== 'iron'); Medicines.unarchive(v); Vault.touch(0); }); await p.reload(); await p.waitForSelector('.mrow');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('button[aria-label="Save calendar reminders for Vitamin D3"]')]);
  ok(dl.suggestedFilename() === 'vitamin-d3-reminders.ics', `file name: ${dl.suggestedFilename()}`);
  const icsFile = `${D}/v.ics`; await dl.saveAs(icsFile); const ics = fs.readFileSync(icsFile, 'utf8');
  const events = (ics.match(/BEGIN:VEVENT/g) || []).length;
  ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.trimEnd().endsWith('END:VCALENDAR') && events > 20 && events === (ics.match(/BEGIN:VALARM/g) || []).length, `a calendar file with ${events} events, each with an alert`);
  ok(ics.includes('DTSTART:20261116T140000') && ics.includes('DTSTART:20261123T140000') && ics.includes('SUMMARY:Vitamin D3 (1 tablet\\, 1000 IU)'), 'weekly doses at the reminder time, with the name and dose');
  ok((await toast()).startsWith('Saved') && (await toast()).includes('calendar'), `toast: "${await toast()}"`);
  ok((await p.locator('.note').innerText()).includes('not encrypted'), 'the page warns that the file is not encrypted');

  // ===== J. export and backup =====
  await p.goto(U + '#/more'); await p.waitForSelector('text=Export all as .zip');
  ok((await p.locator('.row-item:has(strong:text("Export all as .zip")) span').innerText()).includes('medicines in medicines/'), 'the export line names the new folder');
  const [zdl] = await Promise.all([p.waitForEvent('download'), p.click('text=Export all as .zip')]); const zf = `${D}/all.zip`; await zdl.saveAs(zf);
  const files = readZip(fs.readFileSync(zf)); const names = [...files.keys()].sort();
  ok(names.join() === ['medicines/2026/11/2026-11-13.md', 'medicines/2026/11/2026-11-14.md', 'medicines/2026/11/2026-11-15.md', 'medicines/2026/11/2026-11-16.md'].join(), `medicines files, one per day with a log: ${names.join(' ')}`);
  ok(files.get('medicines/2026/11/2026-11-13.md').toString('utf8') === '---\ndate: 2026-11-13\ntype: medicines\n---\n\n## Skipped\n- [-] Iron (1 tablet)\n      felt sick\n', 'the skipped dose and its note, exactly');
  ok(files.get('medicines/2026/11/2026-11-15.md').toString('utf8') === '---\ndate: 2026-11-15\ntype: medicines\n---\n\n## Taken\n- [x] Iron (1 tablet) at 08:30\n', 'a taken dose with its time');
  ok((await toast()).includes('days of medicines'), `toast: "${await toast()}"`);
  const bak = await state(() => Vault.exportBackup()); const bf = `${D}/med-backup.json`; fs.writeFileSync(bf, bak);
  const bj = JSON.parse(bak); ok(bj.medicines.length === 2 && bj.medLogs.length === 4, `the backup carries the medicines and dose logs (${bj.medicines.length}, ${bj.medLogs.length})`);
  const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', timezoneId: 'Asia/Kolkata' }); const q = await ctx2.newPage(); q.on('pageerror', (e) => errs.push(e.message)); q.on('dialog', (d) => d.accept());
  await ctx2.clock.setFixedTime(new Date('2026-11-16T10:00:00+05:30')); await q.goto(U + '#/more'); await q.waitForSelector('input[aria-label="Restore a backup file"]', { state: 'attached' });
  await q.setInputFiles('input[aria-label="Restore a backup file"]', bf); await q.waitForFunction(() => /Restored/.test(document.getElementById('toast').textContent));
  const rm = await q.textContent('#toast'); ok(rm === 'Restored 2 medicines and 4 dose logs.', `restored: "${rm}"`);
  await q.setInputFiles('input[aria-label="Restore a backup file"]', bf); await q.waitForFunction(() => /Nothing new/.test(document.getElementById('toast').textContent)); ok(true, 'restoring the same backup twice adds nothing');
  await q.goto(U + '#/'); await q.reload(); await q.waitForSelector('.page-title');
  ok(await q.locator('.medrow').count() === 2 && (await q.locator('.section:has(h2:text-is("Medicines")) ~ .medrow').allInnerTexts()).join().includes('Iron'), 'after a restore both medicines are on Today');
  ok(!(await p.evaluate(() => JSON.stringify(localStorage))).includes('Vitamin'), 'medicine names are encrypted in storage');
  ok(errs.length === 0, 'no page errors: ' + JSON.stringify(errs));
} };
