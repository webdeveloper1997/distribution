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
Retailer coverage appears at the top for every role and uses the synced ledger for the selected dates. Each active retailer is counted once across sale only, recovery only, both or no activity. Merged accounts count under their current retailer.
Analytics opens Results, Team, Litres and Credit for management. Profit & Loss opens the same operating report. Use Apply or Refresh for a new server snapshot (up to 93 days). Approved sales include invoice discounts. Date-less return costs join by entry ID. Missing or mismatched costs block profit. Adjustments and supplier credit estimates remain outside operating profit. Customer-account sales default to Imran. Other sales and recoveries use recorder identity. Staff see personal monthly activity, with ZIC product filtering for the brand representative. Receipts are unallocated by brand. Family financing and imports require admin access, while accountants can manage bank facilities. Deploy rules and Hosting together.

### Management reports and business lines
Use Analytics → Targets to configure a dated ZIC agreement per supplier. Admins set the exact target, qualifying event, excluded packs, rate windows and optional additional rate. Earlier volume and waiver are for missing invoices only. Sales-based schemes use all eligible ZIC sales by transaction date. Keep prior credit notes separate. The profit bridge estimates benefits on qualifying sold lots only. A supplier confirmation must reconcile to the scheme before its matched amount enters the adjusted view. No scheme or forecast posts cash, inventory, vendor or expense transactions.

Open **Supply Business** from the menu to create or edit orders. On a customer or vendor page, admins can set the business tag to Oil, Supply or Both. Reports use the current tag for transactions without a saved allocation. Supply-only parties report under Supply, and Oil or Both report under Oil. Use **Supply Business Expenses** when posting direct Supply expenses. Existing manually allocated transactions retain their division, except expenses deliberately placed in the Supply category. **Analytics → Results → Supply** shows the separate P&L, and Company combines both divisions. Balances use the shared ledger.

Stock uses current priced inventory, last available sale and selected-period non-wholesale demand. The Customers screen shows selected-period contribution alongside current full-ledger exposure. Cash combines cash and bank balances, receivables, inventory and supplier advances less trade liabilities. Its 7/15/30/60-day forecast includes outstanding dated bank maturities plus open planning entries. Mark receipts and payments settled manually and avoid re-entering maturities.

Versioned analyticsPlans records are separate from all financial journals. Admins control agreements and prior claims. Accountants may update operational tags, orders and forecasts. Sales staff cannot read or write planning records. Server versions prevent stale replacements. Unknown permission grants default to deny. Redundant always-false grants were removed from the production rules and their generated isolated equivalents to conserve compiled size. Test the generated rules and verify acceptance by Firebase before publishing Hosting.

The management Team view respects previously saved staff attribution overrides. Personal activity remains based on staff-recorded documents. Results show a separate, conditional supplier bridge for qualifying sales or sold FIFO lots. Use non-overlapping schemes and keep unconfirmed benefits outside the accounts.

### Accountant approvals

Imran submits new sales, recoveries, adjustments, stock purchases and location moves, expenses, bank payments, transfers and cash movements for admin review. Admins use **Transaction approvals** for these submissions and accountant returns. Accountants see pending amounts in red on the existing screens, then green after approval. Both admins retain their existing posting permissions. Imran can confirm staff cash receipts directly in **Cash handovers**, including DSR cash verified by an admin. Confirmation credits Cash in Hand once and requires no further approval. The DSR remains the staff review workflow.

Red figures include requests awaiting approval. Green figures reflect confirmed amounts. A pending credit cannot fund a withdrawal. Rejecting a request removes its projection. The admin posting transaction rechecks balances and inventory, assigns final document numbers and records the review atomically. The request retains the submitter UID and the approved sale or recovery carries it for attribution. Sale returns use the existing pending return records. Only admins can edit posted records. Connect to submit requests and to review them.

Customer balance and overdue analytics use the complete retailer history through the shared credit ledger, including older entries without a status field. Pending and cancelled transactions remain excluded from confirmed aging. These current balances also feed receivables and working capital, independently of the selected sales reporting period.

Approved DSR reports are shared with admins, the accountant and both sales roles. The admin publishes a saved report copy for the approved version. All roles use the same PDF/image export screen on that date. Confirmed DSR cash receipts update handed-over cash and reduce awaiting receipt without changing the approved sales and expense snapshot. The shared report grants no access to bank balances, private customer invoices, family financing or assets. Existing matched approvals can be published again by opening their date as admin.

For an approved date, DSR opens directly to the shared PDF/image report with its date selector. The preapproval totals, stock summary, expense form and transaction panels are hidden. Admins can explicitly reopen the review workflow.

### Oil channel reporting

Analytics → Results → Oil opens Combined. Distribution covers retailers and Wholesale covers customer accounts. The transaction's wholesale override takes priority, then the original invoice override on a linked return. Channel figures show approved net sales, net litres and gross profit using FIFO costs and restored return costs. Shared expenses and the supplier credit impact stay at the combined Oil and Company levels. Supply allocations remain separate. The report picker and date button switch views and periods without changing role permissions.

### Assets and financial statements

Only admins can add assets, edit their names and current values, or confirm a sale. A sale is final. It moves the asset to sale history at zero current worth and retains its previous value, proceeds, payment destination and sale date. Selecting a bank or cash account posts one deposit in the same transaction. No account entry records the sale without affecting recorded balances. Sales of assets are separate from operating sales and profit. The P&L statement shows PKR to two decimal places with deductions shown as negative figures.

### Analytics read scope

Expense analytics uses the current category name for historical and new transactions. Renaming a category invalidates saved analytics summaries, while the original expense records retain their recorded names.
Select a category in Results to expand the approved expenses behind it. The amounts follow the selected period and business division, including split Oil and Supply expenses.

Each dashboard mount, account or role change, and each Apply or Refresh starts a separate in-memory report session. The initial management report reads six collections plus the existing invoice cost batches. Vendor dates cover the selected dates and extend to the earliest start and latest end of saved purchase schemes. Targets also reads all purchases once for arbitrary edits, merging them by document ID. Team loads staff names. Supply, Targets and Cash share vendor details. Cash alone loads cash and bank accounts. Switching views reuses the session. The separate live ledger still supplies historical aging. Use Refresh for a new server snapshot after external changes. No persistent summary cache or extra Firestore writes are required.

### Verified shared summaries

Results, Team and Litres now share a verified, admin-published copy for each selected range. This supersedes the session-only behavior for those three views. An unchanged copy can be reused by either admin or the accountant. A new or invalidated copy uses the full calculation. Select the same date range and press Refresh to force a source read. The active ledger and pending balances remain separate. See [analytics design, reconciliation and limitations](docs/analytics-summaries.md).

### Adjustments, incentives and archived retailers

Starting 17 December 2026 (Karachi), new receivable and payable adjustments require a choice in the form. Only approved, explicitly marked postings on or after that date enter net profit. A receivable increase or payable reduction is a gain. The opposite direction is a loss. Balance-only corrections, linked offsets and old adjustments including DIS stay outside P&L. An edit retains the original treatment. Invoice discounts are already included in the posted net invoice amount.

In Analytics → Targets, record supplier-confirmed credit in the quarterly agreement. Full recognition uses the deadline. The three-month option uses the first two calendar month ends and the deadline, with the last share absorbing any remaining paisa. Estimates, redemption and prior claims do not create a second gain. Use balance only when adjusting a vendor for a credit already recognized in Targets.

Archived retailers retain their ledgers separately. Their transactions leave recalculated business reports, including channel, volume, salesperson, credit and new DSR reports. Posted bank movements and previously approved PDF snapshots retain their audit history. Archiving asks whether to charge the positive confirmed receivable to Oil and Company as a loss on the archive date. The choice commits with the archive after a version check. Restoration brings the account back and removes that archive loss from recalculated results. Resolve pending postings before archiving.

## Contact approvals

The admin menu collects new retailers, retailer contact and notes changes, and accountant customer and vendor edits. Staff can create zero-opening retailers and post sales immediately. The existing financial approval process runs independently. Admin edits are direct. Staff can submit one pending request per account at a time.

The account document carries a temporary `contactReview` field. The app displays pending details in red and reads approved data for financial reports. New shops use the same ID through review. An admin transaction checks the submitted version and applies only validated contact fields, or dismisses an edit. Existing note entries retain their original review path. New note requests create no DSR entry.

Staff sales analytics includes monthly Combined, Distribution and Wholesale views. Hassan sees ZIC, and Tajammul sees Oil with recoveries by staff member. The admin app publishes summaries from the synchronized ledger. Each staff view reads one document per selected month.

Retailer contact requests can include existing areas. The approval checks the current area catalog before saving. The location field supports manual entry and shows GPS progress, success and permission guidance.

Hassan can split a staff handover between cash and the recipient’s wallet. The recipient confirms the whole handover. Only the cash portion enters their physical cash balance. The accepted handover shows the wallet amount held until an admin confirms the company deposit. That confirmation credits the selected company account once and links the movement to the handover. Received split handovers are locked.

Hassan submits his staff handovers from his own account. Admins confirm company deposits and can review handover history.

My wallet shows money held from accepted split handovers. Staff can record that they sent a wallet portion to an existing company payment account. The request leaves the company balance unchanged until an admin confirms receipt under Cash handovers.

New recoveries can be recorded as My wallet. The recovery keeps its usual approval and receivable effects. Wallet receipts stay out of physical cash and company bank balances. Wallet recoveries are available as soon as recorded. Staff can send them to a company account from My wallet. Admins confirm receipt under Cash handovers, independently of retailer recovery approval. Wallet recoveries are immutable so later edits cannot change an amount already held or deposited.

For a standalone recovery into a staff wallet, choose Online, then My wallet.

Wallet deposit confirmations require an independently checked amount and payment reference. The same reference in the same company account can only be used once across both wallet deposit flows. Reject only when the payment did not arrive. Rejection releases the staff wallet portion while preserving the original recovery and company balance.

DSR excludes the wallet portion of a received split handover from physical cash. Admins can verify the deposit in DSR’s Online step, and approved PDFs show the transfer separately from retailer collections. My wallet displays physical cash, available wallet funds and their total. Test resets restore fresh staff cash and a pending split-handover example.

Cash handovers display as cards across staff handovers, DSR cash receipts and wallet deposit reviews. Split handovers show the cash and wallet amounts separately.

Cash handovers, DSR cash receipt requests and wallet deposits share one list sorted by business date and recording time.

The Test view picker displays the real role equivalents by name. These are previews of an isolated test account. Use the preloaded incoming Hassan handover to practise accepting a transfer as Tajammul.

In the test workspace, the Tajammul and Imran previews can receive handovers addressed to their seeded counterparts. The special recipient mapping is confined to the isolated test run.

My wallet previews pending incoming cash and wallet portions in red. Only accepted wallet amounts appear in the company transfer selector. The app-generated deposit record ID is separate from the receiving provider’s transaction reference, which prevents repeated credits for one payment.

Retailer cards are light red while their saved location lacks a valid latitude and longitude. Use Retailer filters → Location → GPS coordinates to find shops with or without coordinates. The Add coordinates shortcut opens a GPS-only dialog with current-location capture and manual entry. Edit contact opens the full form. Cards turn amber when coordinates are awaiting approval. View status identifies the submitter and prevents duplicate submissions.

Admins can record a refundable registration fee or security deposit from a Supply customer’s account under **Refundable deposits**. Record the actual paying account and use **Record refund** when money comes back, including partial refunds. The amount awaiting refund is included in Assets and stays separate from sales, recoveries, and P&L.

The cash handover inbox checks confirmed staff cash balances before offering an outstanding DSR receipt. Cash reserved for a pending staff handover or already transferred cannot be offered again through a stale DSR request. Received handovers remain visible for history; receipt posting still validates the business date and current balance transactionally.

Hassan can select products from every brand for retailer sales and view all inventory quantities, like Tajammul. Staff inventory remains read-only and excludes purchase costs and valuation. Catalogue editing and approval permissions are unchanged.

Col Abdul Waheed EasyPaisa (03200550101) is a company payment account alongside Muhammad Easypaisa. All roles can select it for online recoveries and mixed cash/online recoveries; company wallet deposits, DSR confirmation, account history and balances use the same accounting and approval flow as the existing company accounts.

When an admin/accountant opens the menu or Cash handovers, confirmed zero-cash staff accounts are reconciled with accepted staff transfers. Outstanding sender receipt requests become `forwarded`, with the transfer reference, actor and timestamp retained. Transactions and rules recheck zero confirmed/pending/reserved cash and absence of a company receipt. Forwarding closes the sender request without marking a company receipt or changing balances; approved PDF overlays also remove forwarded amounts from awaiting receipt without increasing company cash. Partial or unaccepted handovers never close a request this way.

Admin and accountant can record partial DSR cash receipts. The original request total stays fixed; `receivedAmount` accumulates actual receipts and the card shows total, received and remaining. Every instalment atomically updates the request, staff cash, company cash and immutable handover/movement records. Receipt IDs include the previous cumulative amount to make retries idempotent; stale screens, excessive amounts and unconfirmed staff cash are rejected. Approve receives only the remainder, and Reject never reverses previously received cash. PDF overlays count actual received cash once, and DSR reapproval detects concurrent instalments before superseding an older request.

Purchase invoice images use the sales invoice layout with vendor, payment/advance, purchase-total and payable labels. Purchase forms and unfinished product-price selections save account/vendor-scoped local drafts, including carton/piece/line-total mode, raw rate, quantities and stock location. Drafts survive backgrounding and reload; explicit cancellation or a successful submission clears only that draft. Run `node tests/purchase-ui.browser.mjs` with Playwright and Chromium for the isolated mobile invoice/draft regression.

Transaction approvals use responsive review cards, separate pending/reviewed tabs, party/reference search, transaction-type filters and expandable product details. Combined sale/recovery submissions retain separate amounts; split recoveries show their recovery total. Approval handlers, readiness checks, role restrictions and Firestore queries are unchanged. Run `node tests/transaction-approvals.browser.mjs` for the isolated mobile/desktop and action-contract regression.

DSR cash custody uses the original transfer date for the sender and the actual acceptance date in Asia/Karachi for the recipient. Date-scoped reads include both dates. A late acceptance changes the recipient day's expected cash and makes an older approved cash request require re-verification; the next approval supersedes the previous request instead of adding a duplicate. Company receipt validation uses the same calculation. The `staffCashTransfers` collection requires a COLLECTION composite index on `date ASC, receivedAt ASC` (created in production for this release).

### Incremental backups

Daily backups now store one initial Firestore snapshot followed by verified incremental archives in Google Drive, around 02:00 Pakistan time. Scheduled runs read tracking records and changed paths; they never fall back to a full scan. The initial 5,131-document backup and a live reconstruction/source comparison passed on 31 December 2026. See [the architecture and recovery procedure](docs/incremental-backup-design.md). Keep the initial snapshot and all dependent increments; only incomplete uploads older than seven days are automatically removed. Manual modes include read-only `preflight`, isolated `drive-probe`, idempotent `initialize-incremental`, `incremental`, and explicit one-time `verify-incremental`. Business writes must use the SDK boundary; privileged maintenance must use the journaled commit helper.
