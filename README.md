# Second Brain

An installable web app for the [second-brain](https://github.com/xudipta/second-brain) notebook. It asks the interview questions one at a time and stores your answers exactly as you type them. It never writes, suggests or rewrites anything.

## Screens
- **Today**: once you have added a medicine, a **Medicines** section sits at the top: tick a dose when you take it (the time is stamped and can be changed), skip it, or undo. A weekly or monthly medicine shows only on its due day, and a missed one stays visible as "due since Mon" until the next dose is due. Then a **Habits** section: tick a habit with one tap, the time of day (morning, afternoon or evening) is filled in from the clock, and seven dots show the last week. Tap the time to change it or add a note; **Edit** opens the habit list to add, rename, reorder, archive or delete habits, and to move a habit's start date earlier if you began before you installed the app. Then **Meals**: today's plate so far and four slots (Breakfast, Lunch, Snack, Dinner). Tap **Add**, then tap each food group (Protein, Veg, Carbs, Other) to set its share of the plate (None, Some, Half, Most), or copy a recent meal. Portions are rough shares you choose, not nutrition facts. Below that, your to-do list for the day. Anything you don't finish **carries over** to the next day on its own and shows under "Carried over" with where it came from and how many days it has waited. Each carried task has **Do today**; tapping a task opens a sheet to edit it, move it (tomorrow or a date), drop it, or delete it (with undo). **Close the day** shows how the day went, lets you drop what you no longer want, and links to a journal note.
- **Notes**: the interview notebook. A focused one-question-at-a-time screen with progress, Back/Skip/Next, autosave and a "Why this question?" panel, then a review step before saving. Search, filter by type, read, edit, delete (with undo).
- **Review**: a Tasks / Habits / Diet switch. **Habits** shows, for each habit, how many days you did it this month and this week (against your goal, if you set one), your usual time of day, how often you were back the day after a miss, a month calendar (tap any past day to log or fix it) and a count for each time of day. There are no streaks. **Diet** shows your average plate over the last 7 or 30 days, a stacked bar for each day of the same period (tap one for the exact values; with 30 days the row scrolls sideways and opens on today), and your recent days with their notes; open any day to add, edit, skip or delete its meals, including past days. It only shows what you logged: no targets, no advice, and the portions are rough shares you chose, not nutrition facts. **Tasks** shows the last seven days at a glance (tasks finished, share of the list completed, days with something done, longest-open task, a bar chart with a text table), then every day with what was done and left over. Tap a day to see exactly what was on the list, plus any notes from that day.
- **Medicines** (More → Medicines): add a medicine with a dose, when you take it (before or after meals, bedtime or a set time) and a schedule made of phases, for example *every week for 26 weeks, then every month for 6 months*, or *every day, ongoing*. Optionally track your tablets (each dose subtracts, Refill adds, "enough until …" and "Running low"). **Calendar reminders** saves the next year of doses as an `.ics` file with an alert, so your phone's calendar does the reminding (a web app cannot reliably alert when closed; the file is not encrypted). Review has a **Medicines** panel with plain counts (taken, skipped, missed, taken late), a month calendar where any past dose can be logged or fixed, and the next doses. It is a record, not medical advice: the app never suggests a dose or checks a drug. Details and rules: [`docs/medicines/PLAN.md`](docs/medicines/PLAN.md).
- **More**: export (.zip), backup/restore, security, install, and **Why these questions** (the sources, copied from second-brain's SOURCES.md).

## How the to-dos work
- Carry-over is not stored; it is worked out when you open the app (an open task whose day is before today is "carried over"), so it works offline and needs no server. If the app is open at midnight it redraws on its own.
- History is rebuilt from each task's own dates. A task you deliberately push to a later date is not counted as "left over" on the days in between.
- To-dos live in the same encrypted vault as your notes and are included in backups. The zip export adds one markdown file per active day under `todos/YYYY/MM/YYYY-MM-DD.md` (Done, Left over, Dropped), in your own words.
- There are no reminders or notifications: a static site cannot send them reliably on every phone.
- The logic is in `assets/tasks.js` (pure functions, no DOM).

## Habits and meals: data and rules
- Stored in the same encrypted vault and in backups, as three lists (medicines add two more, `medicines` and `medLogs`, described in the plan above): `habits` (name, optional weekly goal 1 to 7, whether it tracks time of day, archived or not), `habitLogs` (one per habit per day: date, time of day, note) and `meals` (one per slot per day: Protein, Veg, Carbs, Other each None, Some, Half or Most, or skipped, plus a note). A vault or backup made before these existed opens and restores unchanged.
- Rules (all in `assets/tracking.js`, pure functions): time of day is morning before 12:00, afternoon 12:00 to 16:59, evening from 17:00. A meal's shares are each group's level divided by the total; percentages are rounded so they always add to 100. A day's plate is the plain average of that day's logged meals, a range's plate the average of days that have meals (empty days are not zeros), and skipped meals are never averaged. The full list is in [`docs/habits-and-meals/PLAN.md`](docs/habits-and-meals/PLAN.md).
- Review's Habits numbers (days this month, this week against the goal, usual time, back the day after a miss) are plain counts of what you logged, with no streaks. Where each one comes from, and which parts are this app's own choice, is on the **Why these questions** page under *Habits and meals*, with links from both Review panels.
- A new install shows an "Add a habit" prompt and the four meal slots, and logs nothing until you act. Updating an installed copy keeps all data: the service worker only replaces its own cache.
- Tested with a year of data (three habits, three medicines and four meals every day, plus to-dos): every screen draws in well under 100 ms on the test machine (`tests/e2e/perf-year.e2e.js`).

## How it works
- Note types: idea, learning, session, journal, habit. The questions are copied from `second-brain/templates/` (see `assets/templates.js`), each with the framework it comes from shown under the question.
- Skip any question; skipped questions are left out of the entry.
- Entries are saved **only in this browser**, **encrypted** (see Security). A passphrase lock is optional. The site is public, your entries are not.
- Export: download one entry as `.md`, copy or share it, or export everything as a `.zip` that keeps the `entries/YYYY/MM/` paths. Unzip into the second-brain repo and commit. Entries not yet exported are marked with a dot.
- The zip also holds one markdown file per active day: `todos/YYYY/MM/YYYY-MM-DD.md`, `habits/YYYY/MM/YYYY-MM-DD.md` (the habits you did, with the time of day for habits that track it, archived habits included) and `meals/YYYY/MM/YYYY-MM-DD.md` (each slot's portions as words, or "Skipped", then your note), and `medicines/YYYY/MM/YYYY-MM-DD.md` (each dose taken, with the time, or skipped, then your note). Notes are written exactly as typed, with only spaces added at the start of each line (4 in meals files, 6 in habits files) so a note that starts with `#`, `---`, `- [ ]` or `>` cannot become a heading, list or rule in a markdown viewer; remove those spaces to get your text back unchanged. A day with nothing logged gets no file, and nothing is added when you have no habit or meal data. For example:

  ```
  ---
  date: 2026-11-09
  type: meals
  ---

  ## Breakfast
  Protein: most, Carbs: some
      Protein shake

  ## Lunch
  Skipped
  ```
- Backup and restore as `.json` (can be encrypted). Clearing site data deletes entries, so export now and then.
- Installable (manifest + service worker) and works offline. Same pattern as Flute Mastery Journey.

## Security
Everything the app stores (entries and the unfinished draft) is one record in localStorage, encrypted with **AES-256-GCM** using the Web Crypto API. A fresh random IV is used for every write, and any tampering is detected. There are two ways the key is kept, and you choose:

- **Automatic (default, no password).** The app opens straight away. The key is random, made by the browser and kept in this app's IndexedDB as a non-extractable key. Other apps, other sites, and tools that copy or sync the raw browser storage see only unreadable data. Anyone who can open the app on your unlocked phone can read your entries.
- **Passphrase lock (optional, More → Add a passphrase lock).** The key comes from your passphrase (PBKDF2-SHA256, 600,000 rounds) and lives only in memory while the app is open. The app asks for it on opening, locks after 2 minutes in the background or with **Lock now**, and you can change or remove the lock any time. **There is no recovery** for a forgotten passphrase.

Backups (.json): in passphrase mode they are encrypted with your passphrase; in automatic mode you can protect one with its own passphrase, or leave it empty for a plain readable file. If the browser's site data is cleared, the automatic key goes with it and the entries cannot be read, so back up now and then. Entries from the earlier unencrypted version are encrypted on first launch and the plaintext copy is deleted.

Limits: it does not protect against malware on your device, someone watching you type, or a weak passphrase. The `.md` and `.zip` exports are plain readable files by design. Deleting the stored record from the browser is not a secure disk wipe. Code lives in `assets/vault.js`.

## Changing questions
Edit `assets/templates.js`, but only after the change is sourced in `second-brain/SOURCES.md`, and mirror the citation in `window.SOURCES` in the same file. No source, no question.

## Tests
Unit tests need nothing installed beyond Node 20 or later. End-to-end tests drive a real browser with a fixed clock:

```sh
node tests/run.js                                   # unit tests
npm install && npx playwright install chromium      # once, for the end-to-end tests
node tests/e2e/run.js                               # end-to-end: every flow, old-backup compatibility, accessibility
```

GitHub Actions runs both on every pull request and on pushes to `main` (`.github/workflows/tests.yml`: a unit job and an end-to-end job), and a failing test fails the check.

What each test covers, and which rule of the habits and meals plan it checks, is in [`tests/README.md`](tests/README.md).

## Run locally
```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

## Deployment
GitHub Pages deploys via `.github/workflows/pages.yml` on every push to `main`. One-time: **Settings → Pages → Source: GitHub Actions**.

Icons are generated by `node tools/make-icons.js` (needs `playwright`). Fonts (Inter and Newsreader, SIL OFL) are bundled in `assets/fonts/` so the app works offline.
