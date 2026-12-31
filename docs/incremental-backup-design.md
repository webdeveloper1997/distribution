# Incremental Firestore backups to Google Drive

Status: live. Matching capture-enabled app and rules were deployed on 31 December 2026. The initial 5,131-document Drive snapshot and a live incremental reconstruction/source comparison passed. The daily schedule now uses incremental mode at 21:00 UTC (02:00 Pakistan time), with no recurring full-scan mode or automatic full-scan fallback.

## Capture and permissions

`lib/firestore.ts` exports the capture adapter for all ordinary SDK write operations. `lib/test-workspace.ts` uses the same adapter for its unscoped initialization and cleanup. With `NEXT_PUBLIC_INCREMENTAL_CAPTURE=true`, each transaction or batch atomically updates its business documents, `backupDirty/{uid}~{UTC-day}`, and `backupActive/{uid}`. Direct set, update, add and delete operations use the same batch mechanism. The adapter preserves transaction retry behavior, SDK overloads, offline batches and fluent write chaining.

Dirty markers retain unique Firestore document references. Daily shards keep one actor's tracking history from accumulating in a single document. They contain no duplicate financial posting: existing quantities, balances, status fields and money calculations are unchanged. All marker history is retained; the backup service remains read-only in Firestore.

The build applies `scripts/backup-capture-rules.mjs` before reversible rules compaction. Equivalent write branches are consolidated only within the same request methods. Argument-only field/default getters and shorter local bindings reduce the compiled executable; every rewrite verifies its exact inverse, and a value-preservation test exercises missing optional fields. A disposable unused release confirmed a 254,636-byte executable against the 256,000-byte limit; the app release was unchanged during that measurement. Every existing write authorization also requires the exact business path in the active operation record changed in that atomic operation. Its authorization requires all those paths in the daily marker, and a fresh marker nonce. Read permissions remain unchanged. The active pointer and marker nonce bind metadata writes together. Requiring a different marker nonce prevents an earlier marker from being reused even when timestamps coincide. The active record stores the exact marker reference and the current operation paths to keep rule evaluation small; the retained daily markers remain the incremental discovery source. Root and generated test-workspace writes are covered. For completed practice runs, the active pointer also proves the real admin owns the current generation; that proof and path capture are checked together at the successful write boundary. Read checks and fixture/reset fencing remain unchanged. No client may delete marker history or remove tracked paths.

SDK mutation imports are restricted by the boundary test. Privileged IAM/REST writes bypass Security Rules and must use `scripts/journaled-commit.py` to append the same tracking writes to their commit. Direct console edits are outside this capture mechanism. Never silently change business documents through an unjournaled privileged script.

## Snapshot and archive protocol

`scripts/drive-incremental.py --preflight` checks the existing metadata namespace and Drive compatibility without changing data. After the matching app and rules are deployed, explicitly initialize once with `--initialize`. The baseline includes root documents and nested test-workspace runs at one server-issued snapshot time. Collection discovery and document reads use that read time.

A normal run recovers the verified Drive chain, reads dirty markers at a new server snapshot, compares their exact Firestore `updateTime` strings with the previous checkpoint, and reads only paths in changed markers. Repeated changes are coalesced. A missing document becomes a deletion tombstone. Late offline commits and backdated business entries are detected through marker versions, without depending on client clocks or filtering by request timestamps. A previously observed missing marker fails closed.

Each increment contains typed documents, tombstones, marker versions, the prior archive hash, snapshot boundaries and a payload checksum. Archive upload starts as `staging-v1`, verifies remote size/checksum and downloads the bytes, then promotes the file to its final archive class. Only published objects participate in recovery. The shared GitHub concurrency group serializes all writers; duplicate identical uploads are harmless, while corruption, forks and missing ancestors stop recovery. There is no mutable Drive checkpoint or reliance on unavailable Drive media ETags.

A job interrupted after publication recovers from the immutable chain on its next run. Failure never advances an independent Firestore checkpoint or clears tracking history. Normal scheduled runs refuse to create a missing baseline and cannot silently fall back to full database scans.

## Retention, cost and automation

Keep the initial baseline and every dependent increment. The old seven-day full-backup retention must never select these files. Published archives use `ctIncrementalBaseline=v1` or `ctIncremental=v1`; old legacy full backups use a different class. Only incomplete staged uploads older than seven days are removed automatically. Required chain files remain necessary even when old; deleting an arbitrary older increment breaks restoration.

Normal runs read the marker documents, changed business paths and one server-clock lookup. The job logs an estimate of these document reads, excluding app activity and optional one-time verification. Marker counts grow by active user/day, rather than with every invoice. SDK capture adds two atomic metadata writes and associated rule checks per write operation; this overhead must be included when monitoring the project's free quota. Drive inventory caching avoids repeatedly downloading unchanged archives during one run. No paid Firebase trigger, scheduled Cloud Function, Supabase service or mobile backup storage is used.

The GitHub workflow runs independently of ChatGPT and the Cloud workspace. Production secrets remain in GitHub. The public repository's workflow re-enables its own schedule through the GitHub API to address the inactivity suspension policy. GitHub cron remains a best-effort schedule and may run late. Required archive chains grow incrementally; daily Firestore full scans and periodic Firestore full snapshots are not part of the final schedule.

## Validation and recovery

The capture-enabled settlement suite passes 23 available scenarios, including an eight-product sale, partial receipts, double-spend protection, custody, retries, expenses, approvals and DSR behavior. Four optional tests refer to private one-time maintenance scripts absent from this checkout and are explicitly skipped. Their absence is not evidence that those scripts support capture.

Customer-sale coverage uses the reserved device-number ranges used by the current app. An older synthetic manual-name/legacy-reference fixture exceeded the rule budget under the unchanged rules too; the test now exercises the actual UI workflow.

The isolated cutover drill uses real SDK creation, editing and deletion under the candidate rules, builds a baseline and increment, compares reconstructed business fields with a separate source snapshot, writes the result into a separate emulator project, and confirms every field and the deletion. Tracking metadata is not restored as business state. Internal Firestore reference values are remapped when restoring to another project. The drill explicitly includes a document whose workspace owner and run parents do not exist. The emulator rejects historical timestamps on `showMissing` listings, so only that local test uses stable unpinned discovery; production keeps all discovery requests pinned, and live preflight verifies the real listing API.

`--verify-source` performs an explicit one-time full source comparison for cutover validation; it is never scheduled. Default daily operation never uses it. Existing archive-format, planner, reader, crash recovery, staged-upload, retention and privileged-commit tests run with `npm test`. CI also verifies capture-enabled financial flows, purchases, the test workspace and an actual isolated restore before a production release.

Initialization must occur after capture enforcement is active. Before cutover, synchronize old pending writes and update the app. Older app versions cannot submit untracked writes under the new rules; reopen or refresh each device before entering new transactions. New-version offline batches retain their original business dates and acquire server tracking metadata when they synchronize.

Backups cover Firestore document data. Firebase Authentication accounts, Security Rules, indexes and external files require separate protection. The repository preserves the app and rule sources. Restore only with explicitly authorized write credentials into a verified target; the backup credential is intentionally read-only. A restored database must start a new capture baseline and archive chain.

## Production cutover evidence

- [Matching app and rules deployment](https://github.com/webdeveloper1997/distribution/actions/runs/52982994336): build, types, unit tests, 78 available financial/workspace cases and isolated restoration passed.
- [Initial Drive snapshot](https://github.com/webdeveloper1997/distribution/actions/runs/52983577866): 5,131 documents uploaded and verified.
- [Live incremental source comparison](https://github.com/webdeveloper1997/distribution/actions/runs/52983870342): reconstructed business fields matched all 5,131 source documents. Its zero-change incremental portion used an estimated two document reads; the explicit one-time source comparison adds a full read and is never scheduled.

The workflow records the verified capture deployment directly in version control. Repository-variable editing was unavailable through the connector; no extra permissions or credentials were added.
