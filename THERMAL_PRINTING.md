# Thermal Receipt Printing

This Android integration uses RawBT with a 58mm ESC/POS Bluetooth printer.
It runs locally in the existing Next.js PWA; no print server, Cloud Function,
new dependency, Firestore collection, permission change or financial write exists.

## Setup and daily use

1. Pair the printer in Android Bluetooth settings. Open RawBT, select the printer
   and ESC/POS driver, and confirm RawBT's own test works.
2. Open **Menu → Printer Settings** using the account/device that will print.
   Enable thermal printing. Start with 30 Font A characters per line at normal height; the supported
   adjustment is 24–30, within a margin-protected 384-dot head. Paper is 58mm, printable width about 48mm.
3. Confirm the company header, optional company phone, and footer. Defaults reuse
   Chaudhary Traders branding; overrides are account/device-local, not company-wide.
   No company contact number is invented when one is not configured.
4. Choose **Test Print**, review the preview, then **Print via RawBT**. That final
   click launches RawBT synchronously, preserving Android user activation.
5. After saving a sale/recovery, use **Print Invoice / Print Receipt** beside
   **Share image**. The same receipt viewer in account/activity history supports
   reprints. Historical copies default to **COPY / REPRINT**. After requesting a
   copy, subsequent requests in the preview are marked as copies too.
6. Retailer **Account history → Print statement** supports a date range, totals
   only or up to 60 individual entries. Choose smaller ranges for longer ledgers.

Printer selection/pairing remains in RawBT. Desktop and unsupported devices can
use **Browser print / PDF**. The browser fallback creates a local text-only window;
no customer data is sent to a print service. Allow its popup if blocked.

## Accounting, privacy and offline behavior

Amounts use saved integer paisa and existing discount, combined-visit and ledger
logic. Credit and cash sales remain distinct; cash sales never add retailer debt.
Saved customer balance snapshots take precedence, matching the existing invoice
policy. If an older receipt lacks balance snapshots, it says **not recorded**;
today's balance is never substituted. Backdated entries show their business date
without inventing an original time. Actual matching-day times use Asia/Karachi.
Master names/header contacts use the current authorized records because historical
name/contact snapshots do not exist. No costs, private IDs, tokens or passwords print.

Receipt preparation checks existing SDK document-cache metadata only: no server
read is performed. A locally pending or unconfirmed transaction is marked
**AWAITING SYNC – LOCAL COPY** rather than presented as a finalized saved invoice.
Internal salesman verification does not introduce a customer approval label when
its entry is already synchronized. Statement totals include provisional entries,
matching the account screen; an unsynced ledger produces the same local-copy label.
Failed/cancelled receipts cannot print. Printing never saves or repeats a sale,
recovery, adjustment, transfer, stock movement or approval.

All printer preferences are scoped by account (and isolated test-workspace scope).
Only authorized transaction/retailer props already supplied by the app are used.
No receipt content or Base64 payload is logged or stored as a duplicate record.

## Transport and formatting

`lib/printing/` separates local configuration, formatting, receipt preparation,
ESC/POS generation and RawBT transport. `app/thermal-print.tsx` handles preparation,
preview and explicit print actions; settings and statements have separate screens.
`app/transaction-receipt.tsx`, navigation, menu and retailer history expose them.

The primary URI is `intent:base64,...#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`.
**Try RawBT link manually** is a separately initiated `rawbt:base64,...` fallback.
There are no automatic retries/fallbacks. A shared three-second launch lock prevents
rapid repeats. Requests are limited to 24,000 raw bytes; shorten a statement if needed.
Every receipt resets the printer/font, uses alignment/emphasis, restores normal
formatting, and feeds three lines for manual tearing. No cutter or drawer commands
are sent. Raw bytes are Base64 encoded directly, never passed through UTF-8.

Text is sanitized to printable ASCII before it becomes printer data. Long words
wrap, amounts stay intact and move to a separate right-aligned line if needed.
Unsupported characters are warned in preview and become `?`; accents normalize.
Urdu/Unicode raster printing is not enabled without physical verification. The
existing invoice image remains available for those names; a future locally rendered
384-dot monochrome raster mode can be added behind this transport after hardware
acceptance. Preview text demonstrates wrapping; printer fonts must be checked on paper.

Official references:
- [RawBT developer example](https://github.com/402d/rawbt.402d.ru/blob/master/app2/index.php)
- [RawBT ESC/POS connector](https://github.com/mike42/escpos-php/blob/development/src/Mike42/Escpos/PrintConnectors/RawbtPrintConnector.php)
- [Chrome Android Intents](https://developer.chrome.com/docs/android/intents)
- [RawBT on Google Play](https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter)

## Troubleshooting and physical acceptance

A launched Intent is only a request, not proof of printing. The app cannot reliably
detect installation, Bluetooth connection, battery, paper or completed output.
Check RawBT and the printer before manually retrying; otherwise a duplicate copy
can print. These physical checks must be completed on the actual Android/printer:

- Android Chrome and installed PWA: Test Print, then sales invoice and recovery.
- Check the 30-character ruler, 384-dot head width, center/bold/large text, amounts and tearing.
- Credit sale, cash sale, discount and combined sale/recovery: match the saved bill.
- Historical reprint: original amount/snapshots; missing snapshots explicitly omitted.
- Partial/full payment, advance/negative balance and zero balance.
- Statement totals/range/merged lineage: match the full account ledger.
- Offline cached receipt and locally queued receipt: check the local-copy label.
- Printer off, Bluetooth disabled, no paper, low battery and RawBT unavailable.
- Cancel the external app; verify the transaction remains saved once.
- Double-tap Print; confirm one launch, then deliberately request another copy.
- Desktop: browser print/PDF and hostile text treated as text, never HTML/commands.
- Unsupported names: inspect the `?` warning; use the invoice image when necessary.

Hardware acceptance is pending; automated tests cannot prove physical printer output.
Run `npm test`, `npm run typecheck`, and `npm run build`. Dedicated coverage is in
`tests/thermal-printing.test.ts`; role/menu/receipt checks are in the existing layout
suite. Fixture-only checks never use live financial records.

## Changed files and validation

New modules:
- `lib/printing/config.ts`, `formatter.ts`, `escpos.ts`, `rawbt.ts`,
  `receipt-builder.ts`: preferences, safe layout, binary commands, launch transport,
  and transaction/statement/test receipt preparation.
- `app/thermal-print.tsx`, `printer-settings.tsx`, `retailer-statement.tsx`:
  preview/printing, device setup and ranged statements.
- `tests/thermal-printing.test.ts`: transport, layout, financial snapshots and
  merged-ledger printing regressions.

Integration changes: `app/page.tsx`, `app/transaction-receipt.tsx`,
`app/admin-menu.tsx`, `app/app-navigation.tsx`, `app/globals.css`, `package.json`,
`tests/tag-layout.test.mjs`, `tests/firestore-double.ts`, `README.md` and this guide.

Validation on 2 December 2026: 252 automated unit/render/interaction checks passed,
including 14 dedicated thermal-printing checks. TypeScript and production export
passed. Existing security rules remain unchanged. No physical printer was used;
Android Chrome/PWA and actual paper acceptance remain pending. Deployed on 2 December 2026 as Hosting `eaae0e4237f91c64`; all 20 hosted cached
files and matching active rules were verified. No physical print jobs or live
financial writes were made by the coding agent.

## Earlier clarity profile after the PT-210 paper review (superseded)

The original formatter incorrectly collapsed padding spaces, so rates and item
amounts ran together. Padding now survives both preview and ESC/POS encoding.
The clear profile is 24 columns, single-width/double-height Font A, explicit
60-dot line spacing and zero added character spacing. Standard text remains
available with 36-dot spacing. Jobs reset native text modes and use an 8-dot left
margin plus a 368-dot print area; the allowed maximum is 30 columns to retain
physical room at the edges. No image resizing or vendor-specific heating command
is introduced. Existing v1 preferences automatically acquire the clear profile,
preserving printing enablement, company name, phone and footer.

Products are numbered and separated, with quantity, carton packing, bottle size,
unit rate and item total on labelled lines. Important names/totals remain bold;
long names and amounts wrap without truncation. The receipt may be longer.
Test Print uses exactly the same font/spacing profile as real receipts.

The app cannot guarantee paper darkness: battery, thermal paper, head condition
and RawBT/printer density settings still require an actual print check. Use a
charged printer and its RawBT/native controls when output remains faint. The
printer's built-in self-test is a useful hardware comparison, not an app receipt.

Command references: [character size](https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/gs_exclamation.html),
[line spacing](https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/esc_3.html),
[left margin](https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/gs_cl.html),
[print area](https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/gs_cw.html).

Clarity release: deployed and verified 2 December 2026, Hosting
`6f27f6dd6f0702f4`. All 257 automated checks passed, including 19 dedicated
printing checks. Preserved padding, printer mode/spacing/margins, old preference
migration, labelled item blocks and separate date/time lines are covered. The
user-supplied photos informed the correction; the coding agent did not perform a
physical print. Refresh the PWA and verify a new Test Print and invoice on paper.

## Selected commercial POS layout (current default)

After reviewing actual 58mm POS samples, the current layout uses normal-height
native Font A (12×24 dots, approximately 8.5 pt cell height at 203 dpi), 30 columns
and 30-dot line spacing. Bold is reserved for company/title, product names and
important totals. This replaces the previous tall, 24-column clarity profile.
Profile version 3 automatically migrates older layouts while preserving enablement
and header/footer details. Double height remains an explicit accessibility option.

Items use a full-width name followed by `quantity × saved rate` and a right-aligned
amount under an `AMOUNT (Rs)` heading. Whole-carton quantities use cartons. Loose
quantities sold at a carton rate explicitly show piece count and
saved carton rate; no rounded piece price is invented. Bottle size and pieces per carton are not printed as separate fields; the full
product name supplies those details. The account summary separates previous
balance, credit sale, payment received, payment method and final balance due.

References researched for the selection:
- [Smaregi commercial 58mm sales receipt samples](https://help.smaregi.jp/hc/ja/articles/360043637193)
- [Epson Font A/Font B dot specifications](https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/esc_ampersand.html)
- [58mm/384-dot thermal layout examples](https://www.elysano.com/templates)

The sample preview uses synthetic data generated by the actual receipt builder:
`node --import tsx scripts/preview-thermal-receipt.ts <output.json>`.
`docs/printing/58mm-pos-template.png` is the enlarged review image;
`58mm-pos-template-native.png` uses the 384-dot head width. Preview glyphs use a
local monospace approximation in equivalent cells; actual shapes come from the
printer's native Font A. These are layout previews, not photographs or proof of
physical output. No AI-generated financial text or live transactions are used.

Current POS release: deployed and verified 2 December 2026 as Hosting
`2d36b2b5ce6e83d0`. Passed 259 automated checks, including 21 dedicated printing
checks, TypeScript and production export. Verified 20 hosted cached files and
matching active rules. The template image was shared before implementation; its
final sample PNG was regenerated from the implemented receipt builder. No physical
print was performed by the coding agent and no live financial records changed.

## Customer copy, office copy or both

Before the final Print click, choose **Customer copy**, **Office copy** or **Both**.
One customer copy is the default for each newly opened preview. A labelled copy
appears in the preview; Both shows two labelled receipts. The final button says
which choice will be sent. The same choices apply to sales, recoveries and retailer
statements for all authorized roles. Test Print is a single diagnostic job.

Both is sent as one RawBT request containing two complete ESC/POS receipts, each
with its own initialization and manual-tear feed. The two roles have identical
saved financial content and public references; no office-only costs or additional
private data are exposed. No financial transaction is duplicated. **Mark as
reprint** is independent of the customer/office destination label.

If only one receipt physically emerges from a Both request, check paper and the
RawBT queue before retrying. You can explicitly select the missing copy rather
than reprinting both. Software cannot confirm that either physical receipt printed.
Manual acceptance: test each single choice and Both, check both role labels and
identical references/balances, tear at the gap, test offline, and verify that a
rapid second click sends no additional job. Combined payloads above 24,000 bytes
are rejected before launch, so choose a single copy or a shorter statement.

Customer/office-copy implementation validated locally on 3 December 2026: 263
unit/render/interaction checks, including 24 dedicated printing checks, passed.
TypeScript and production export passed. No deployment, live financial writes or
physical two-copy printer test was performed for this change.
