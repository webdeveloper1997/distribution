# Analytics summaries and reconciliation

## Decision

Use a validated, shared report per selected date range for Results, Team and Litres. A combined range can include multiple months. A period is at most 93 days. Keep personal sales views, cash, aging, stock, supplier configuration and Supply order work on their existing sources. A customer can age into the next overdue bucket at midnight without a write. FIFO returns, edited expenses, retroactive allocations and mergers can invalidate earlier periods.

The project has billing disabled. Firestore-triggered Cloud Functions require deploying on Blaze. No billing change is required here. A trigger-based alternative would need idempotency for duplicate and out-of-order delivery, monitoring, and a backfill mechanism. Adding a counter to every posting transaction would require upgrading all writers, including offline clients. A single counter also concentrates contention. Grouping by month alone would lose arbitrary dates, retrospective scheme qualification and details of FIFO attribution.

## Data flow

1. The underlying app synchronizes the ledger. Management waits for sync. A request for a period reads analyticsSummaries/{from}_{to} plus small server probes. The fingerprint includes the date range, format revision, local ledger facts, customer classifications, staff names, latest server ledger signal, latest sale and return cost timestamps, counts of entries and vendor records and counts plus sums of inventory, expense and plan versions. The checks cover other periods too. This trades extra rebuilds for safer invalidation.
2. A matching SHA-256 digest, valid schema, approved ledger references, matching invoice totals, channel and division reconciliation, gross profit and expense checks are required for reuse. The app resolves invoice and adjustment IDs against the synchronized ledger. Raw ledger notes and cost lots are not copied. The digest detects accidental corruption. It does not authenticate against a malicious administrator.
3. On a miss, run the detailed report reader with approved transactions and the complete purchase incentive window. Compare the source fingerprint before and after. A detected concurrent change stops publication. A failed verification uses direct calculation without saving. An explicit same-period Refresh bypasses the stored copy.
4. Only an admin can publish a revision. A transaction checks the prior version before replacing the copy. A racing publication cannot overwrite an already advanced version. Copies over 700,000 UTF-8 bytes stay on the direct path. Readers can still calculate when publishing fails. Accountants can read and calculate. Sales staff have no access to shared summary documents.
5. Results, Team and Litres share one checked copy. Recheck on range selection, entering this group, ledger changes, tab visibility restoration and refresh. There is no continuous server worker. With no viewer a stored document can be stale. Changes such as expense edits without a ledger signal need a new check. The displayed time is the last check in Pakistan time. No scheduled scans or extra writes on every posting.

## Accounting checks

- Reconcile every non-merged account against its original lineage. Confirmed balances exclude pending entries. A separate delta explains the provisional account balance. Archived accounts and merged sources under archived roots leave all active credit, aging and management reports. The archived ledger is preserved separately.
- Reconstruct vendor balances from opening entries, non-cash purchases, payments, offsets, reclassifications and signed adjustments. Cash purchases do not increase vendor debt. Supplier advances and liabilities remain separate. Pending accountant activity is shown alongside confirmed balances.
- Compare channel totals with Oil, and Oil plus Supply with Company. Confirmed supplier credits enter net profit below operating profit on their recognition dates. Count approved expense shares once. Purchase totals must exclude payments.
- Withhold profit when source revenue, entry identity or costs disagree. For item margins, require matching allocation totals. A returned item restores only its recorded reversal. Reconcile net product profit with gross profit where all products have reliable data.
- Compare an encoded and decoded summary with a full source calculation. Test edits, cancellation, invalid copies, permissions and partial reads in the emulator. Live checks are point-in-time checks. They do not verify original invoices against external paperwork.

## Operations

A hit still incurs server probes, aggregation index reads and any security-rule reads. A miss can cost more than a direct report. Measure the ratio of repeat opens to rebuilds before extending this approach. No record-level reads are avoided on the app's independent initial ledger synchronization. Direct imports that bypass the normal version or timestamp contract require a same-period Refresh and a format revision bump after bulk corrections. Bump the fingerprint format revision after any change to accounting semantics.

## Firebase references

- [Write-time aggregations](https://firebase.google.com/docs/firestore/solutions/aggregation)
- [Aggregation queries](https://firebase.google.com/docs/firestore/query-data/aggregation-queries)
- [Pricing and index reads](https://firebase.google.com/docs/firestore/pricing)
- [Transactions and concurrent edits](https://firebase.google.com/docs/firestore/manage-data/transactions)
- [Firestore trigger delivery](https://firebase.google.com/docs/functions/firestore-events)
- [Function deployment prerequisites](https://firebase.google.com/docs/functions/get-started)
- [Document size and rules limits](https://firebase.google.com/docs/firestore/quotas)
- [Contention and write best practices](https://firebase.google.com/docs/firestore/best-practices)
