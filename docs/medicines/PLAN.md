# Medicine tracker: plan

Issue: [#33](https://github.com/xudipta/second-brain-app/issues/33). Built in one pull request after the design was agreed in chat.

## What it is
A record of what a doctor prescribed and when each dose was taken. It is **not medical advice**: the app never suggests a dose, a drug or what to do about a missed dose, and has no drug information or interaction checks (there would be no trustworthy source to cite, and a wrong warning is worse than none).

Examples it must handle:
- One tablet every week for 6 months, then one tablet every month for another 6 months (Vitamin D3).
- One tablet every day after lunch, with the time it was taken.

## Principles
Same as habits and meals: one tap to log, no guilt (no streaks, no red marks, missed doses shown neutrally), colour is never the only signal, your words are stored exactly as typed, everything lives in the encrypted vault and in backups.

## Decisions
| # | Question | Decision |
|---|---|---|
| 1 | Reminders | A static site cannot reliably alert when closed, so **calendar export** (`.ics`, next 12 months, with an alert at the chosen time) plus "due now" inside the app. No push notifications. |
| 2 | A missed weekly dose | The next dose stays on its **original date** (the schedule is fixed). Shifting it after a late dose is not built. |
| 3 | Supply | Included: tablets left, reduced per dose, restored by undo, Refill, "enough until" and "Running low". |
| 4 | Where it lives | A **Medicines** section on Today (above Habits) once a medicine exists, a **Medicines** panel in Review, and setup from **More → Medicines**. A new install shows nothing new on Today. |

## Data model
New vault keys (optional, so existing vaults and backups open unchanged): `medicines` and `medLogs`.

```js
// medicine
{ id, name, dose: '1 tablet, 1000 IU', note, startDate: '2026-12-01', when: 'after_lunch', remindAt: '14:00',
  phases: [ { unit: 'week', every: 1, days: null, length: { n: 26, unit: 'week' } },
            { unit: 'month', every: 1, days: null, length: { n: 6, unit: 'month' } } ],
  perDose: 1, stock: 30 /* or null when not tracked */, createdAt, archivedAt }

// dose log: at most one per medicine per due day
{ medicineId, date: '2026-12-01' /* the day it was due */, status: 'taken' | 'skipped',
  takenDate, time: '14:05', note, used: 1 /* tablets taken from the supply */, at }
```

## Rules (the tests check these)
- **Phases** run one after another from the start date. Only the last may be ongoing. At most six. Every is 1 to 365 days, weeks or months; a weekly phase may name weekdays. A phase's length ends the day before the next phase starts (26 weeks from Mon 1 Dec ends Mon 1 Jun, which is the first monthly dose).
- **Months** keep the day of the month from the phase start and are clamped in short months without drifting (31 Jan, 28 Feb, 31 Mar).
- **Due:** a dose is due on its date. A missed dose stays visible as "due since …" until the **next** dose is due, for at most **14 days** (the app's own choice, not medical guidance), then it is recorded as missed. It never carries over like a to-do. A daily dose missed yesterday is simply missed.
- **Taking** stamps the current time; a dose taken after its due day keeps the due date and records the real day, and counts as "taken late". Skipping gives any tablet back; undo restores exactly what was used.
- **Supply:** each dose takes `perDose` tablets (never below zero). "Enough until" walks the planned doses (including a waiting one). It is **low** when the stock runs out within a week or covers at most one more dose and does not cover the rest of the course. It is an estimate: check the real packet.
- **History** counts taken, skipped, missed and taken late as plain counts. No percentages, no streaks.
- **Export:** `medicines/YYYY/MM/YYYY-MM-DD.md`, one file per day with a dose log, `## Taken` then `## Skipped`, notes indented so markdown cannot read them as structure (as for habits and meals).
- **Calendar file:** one event with an alert per upcoming unlogged dose, up to 12 months and 400 events, at floating local times. The file is not encrypted and the page says so.

## Not in this release
Several doses a day for one medicine (add it twice for now), as-needed medicines, shifting the schedule after a late dose, push notifications, a drug database, interaction warnings.
