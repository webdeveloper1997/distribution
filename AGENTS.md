# Repository Guidelines

## Project Structure & Module Organization

Statically exported Next.js app backed by Firestore.

- `app/`: screens, navigation, forms, and global CSS.
- `lib/`: accounting logic, validation, Firebase configuration, caching, and query helpers. Separate calculations from UI.
- `tests/`: Node tests, Firestore doubles, and browser regression scripts.
- `scripts/`: imports, maintenance, preview tooling, rule validation, and service-worker generation.
- `public/`: icons and installable-app assets.
- `data/` and root spreadsheets: private imports and backups; never publish them.
- `firestore.rules`: database permissions. Generated `.next/` and `out/` directories are ignored.

## Build, Test, and Development Commands

- `npm ci`: install locked dependencies.
- `npm run dev:local`: start local Auth/Firestore emulators and the development server.
- `npm run typecheck`: check TypeScript without emitting files.
- `npm test`: run accounting, synchronization, pagination, and authentication unit tests.
- `npm run test:auth`: verify permissions and offline writes against local emulators.
- `npm run build`: export the production app to `out/` and generate its service worker.
- `node scripts/preview-test.mjs`: build a browser preview under `/tmp/recovery-qa` using fake Firestore data.
- Push work to `dev`, then merge and push `main`. GitHub Actions checks the code and deploys Hosting and Firestore rules from `main`.

## Coding Style & Naming Conventions

Use TypeScript, functional components, single quotes, and semicolons. Match nearby compact formatting and one-space indentation per nesting level. Use kebab-case filenames, PascalCase component names, camelCase functions, and `@/` imports for repository modules. No formatter or lint command is configured.

## Testing Guidelines

Tests use `node:test` and strict assertions; TypeScript tests run through `tsx`. Use `*.test.ts`/`*.test.mjs`; browser flows use `*.browser.js`. Register new test files in `npm test`. No coverage threshold exists. Cover financial invariants, stale edits, concurrency, offline recovery, and query boundaries. Run tests, type checking, and build before review. Use isolated fixtures, never live financial records, for workflow testing.

## Commit & Pull Request Guidelines

Git history is unavailable; commit conventions cannot be verified. Use imperative subjects, e.g. `Reduce report reads with cursor pagination`. PRs should explain behavior, validation, relevant issues, and deployment requirements. Include screenshots for UI changes.

## Accounting & Deployment Constraints

Store money as integer paisa and use Asia/Karachi business dates. Preserve opening balances, FIFO aging, and correction history. Merges are admin-only; retain source accounts and entry IDs, count each lineage once, and accept late offline source writes. Salesman entries require pending verification; cancellation excludes their financial effects without deleting history. Only admins review entries or edit retailer master data. Every entry creation, correction or review must atomically update its retailer's `ledgerUpdatedAt` signal. Display pagination must preserve complete financial totals. Deploy matching app code and rules together. Scope caches and drafts by account. Keep credentials outside the repository; document changes in `README.md`.

## Backup integrity

All app mutations must use the write exports of `lib/firestore.ts`; the unscoped test-workspace initializer uses `lib/backup-capture.ts`. Do not introduce raw SDK business writes. The capture adapter and transformed Security Rules must be released together with `NEXT_PUBLIC_INCREMENTAL_CAPTURE=true`. Privileged IAM/REST maintenance bypasses client rules: use `scripts/journaled-commit.py` to include dirty-path and active-pointer writes in the same commit. Never delete or clear `backupDirty` history independently. Keep the initial Drive baseline and all dependent increments; the old seven-day full-backup retention must never select this chain. A restored database starts a new capture baseline and chain.
