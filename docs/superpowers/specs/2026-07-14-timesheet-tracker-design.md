# Timesheet Tracker — Design

Date: 2026-07-14

## What

Admin-only website to record employee check-ins/check-outs and view a filterable timesheet. Firebase backend.

## Decisions (from brainstorming)

- Admin records all times manually (no employee self-service).
- One admin account, Firebase Auth email/password.
- Employees may check in/out multiple times per day; day's hours = **last check-out − first check-in**. All raw entries stored and visible.
- Filters: daily / weekly (Mon–Sun) / monthly, with hours per day-row and totals per employee for the range.
- Export PDF button = print stylesheet + `window.print()`.

## Stack

Vanilla HTML/CSS/JS, single page, Firebase CDN SDK (modular). No build step, no dependencies.

## Data (Firestore)

- `employees`: `{ name, position }`
- `entries`: `{ employeeId, type: 'in'|'out', ts: Timestamp }`

## Screens

1. **Login** — email/password.
2. **App** — three sections:
   - Employees: add (name, position), list, delete.
   - Record entry: pick employee, datetime (defaults to now), Check In / Check Out buttons.
   - Timesheet: filter mode + date picker, grouped table (Name, Position, Date, First In, Last Out, Hours), per-employee totals, raw-entries list (collapsible, with delete), Export PDF.

## Security

Firestore rules: read/write only when `request.auth != null`.

## Files

`index.html`, `style.css`, `app.js`, `firebase-config.js` (user pastes own config), `firestore.rules`, `README.md`.
