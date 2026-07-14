# Timesheet Tracker

Admin-only employee check-in/check-out tracker. Vanilla HTML/JS + Firebase (Firestore + Auth). No build step.

## Setup (one time)

1. Go to [Firebase console](https://console.firebase.google.com) → **Add project** (Analytics not needed).
2. **Build → Authentication → Get started → Email/Password → Enable.**
   Then **Users → Add user**: create your admin email + password.
3. **Build → Firestore Database → Create database** (production mode).
   In the **Rules** tab, paste the contents of `firestore.rules` and publish.
4. **Project settings (gear icon) → Your apps → Web app (`</>`)** → register app → copy the `firebaseConfig` object into `firebase-config.js`.

## Run

Any static file server works (ES modules don't load from `file://`):

```
cd timesheet-tracker
npx serve .
```

Open the printed URL and sign in with the admin account.

## Use

- **Employees**: add name + position.
- **Record entry**: pick employee, adjust the time if needed, hit Check In or Check Out. Multiple per day is fine.
- **Timesheet**: filter Daily / Weekly (Mon–Sun) / Monthly. Hours per day = last check-out − first check-in. Totals per employee below. Mistakes can be deleted under "Raw entries in range".
- **Export PDF**: uses the browser print dialog → choose "Save as PDF".
