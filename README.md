# Chaudhary Traders Distribution

Mobile distribution and accounting app built with Next.js, Firebase Authentication and Cloud Firestore. It manages retailers and customers, sales, recoveries, returns, FIFO stock, vendors, expenses, daily sales reports, cash accounts, financing and assets. Staff can record transactions for review. Accountants and administrators reconcile collections and approve the daily report.

## Local setup

Install Node.js 24 and Java 21 for the Firebase emulators. From the repository root run:

```sh
cp lib/firebase-config.example.json lib/firebase-config.json
npm ci
npm run dev:local
```

The local server prints the emulator sign-in details. The application lives in `app/`, accounting logic and database access in `lib/`, and checks in `tests/`. Private records, production web configuration, backups and one-time corrections are kept outside this repository.

## Checks and deployment

- `npm test` runs the unit and regression checks.
- `npm run typecheck` checks TypeScript.
- `npm run test:auth` checks access and accounting against local emulators.
- `npm run build` exports the app to `out/` and generates its service worker and deployable Firestore rules.

Push changes to `dev`, then merge and push `main`. The Firebase CI/CD workflow checks pushes and pull requests targeting `main`. A successful push to `main` automatically publishes the matching Firestore rules and Firebase Hosting build. The workflow verifies that Hosting serves the build it released.

Production uses the GitHub repository secret `FIREBASE_WEB_CONFIG` for the Firebase web-client configuration. The `production` environment supplies `FIREBASE_WIF_PROVIDER` and `FIREBASE_DEPLOY_SERVICE_ACCOUNT`. Google Cloud Workload Identity Federation grants short-lived credentials to the production workflow on `main`.

## Retailer credit review

Credit sales are due one calendar month after the sale date. All signed-in roles can view Good, Medium and Bad counts in Analytics and use those tags in retailer filters. Admins can refresh grades on demand and view the score and reasoning under **Settings → Retailer Credit Review**. The review uses confirmed Firestore transactions and saves an admin-only audit record.

### Family and Friends payables

Choose **Record payment → Paid from → No cash or bank** to reduce a payable without moving funds. **Increase payable** adds borrowing to principal and outstanding, including on settled accounts. Both actions appear in transaction history and leave cash and bank balances unchanged. Deploy the matching Firestore rules with the app.

### Analytics
Analytics opens Results, Team, Litres and Credit for management. Profit & Loss opens the same operating report. Use Apply or Refresh for a new server snapshot (up to 93 days). Approved sales include invoice discounts. Date-less return costs join by entry ID. Missing or mismatched costs block profit. Adjustments and supplier credit estimates remain outside operating profit. Customer-account sales default to Imran. Other sales and recoveries use recorder identity. Staff see personal monthly activity, with ZIC product filtering for the brand representative. Receipts are unallocated by brand. Family financing and imports require admin access, while accountants can manage bank facilities. Deploy rules and Hosting together.
