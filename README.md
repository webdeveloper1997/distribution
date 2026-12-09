# Chaudhary Traders Distribution

Mobile distribution and accounting app built with Next.js, Firebase Authentication and Cloud Firestore. It manages retailers and customers, sales, recoveries, returns, FIFO stock, vendors, expenses, daily sales reports, cash accounts, financing and assets. Staff can record transactions for review. Accountants and administrators reconcile collections and approve the daily report.

## Local setup

Install Node.js 22 or newer and Java 21 for the Firebase emulators. From the repository root run:

```sh
cp lib/firebase-config.example.json lib/firebase-config.json
npm ci
npm run dev:local
```

The local server prints the emulator sign-in details. For a production build, supply the intended Firebase project's web client configuration in the ignored `lib/firebase-config.json`. Use Firebase CLI authentication separately for deployment.

## Checks and deployment

- `npm test` runs the unit and regression tests.
- `npm run typecheck` checks TypeScript.
- `npm run test:auth` checks access and accounting against local emulators.
- `npm run build` exports the app to `out/` and prepares its service worker and Firestore rules.
- To release a tested build, run `npx firebase deploy --only hosting,firestore:rules --project YOUR_PROJECT_ID` with an authorized Firebase account.

The application lives in `app/`, accounting logic and database access in `lib/`, and tests in `tests/`. Private financial records, production configuration, local backups and one-time financial corrections stay outside this public repository.
