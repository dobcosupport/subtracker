This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

### Project Lifecycle 1A (local prototype; production migration not applied)

The Projects detail view includes **Active Contractors / Completed Work / All
History**, an administrator-confirmed **Close Project** review, **Mark Work
Complete**, and separate Procore/myCOI current-designation detachment. Internal
`Inactive` remains the closed project status. The Closed Projects directory also
retains legacy non-active statuses; legacy Inactive rows are not retroactively
closed or given fabricated closeout metadata.

Proposed migration `supabase\20261206_project_lifecycle.sql` adds close actor/time,
assignment end actor/time/reason, accumulated original sources, per-period
designation detachment metadata and an append-only-to-API project event ledger.
Service-only RPCs return authoritative review data and execute atomic,
administrator/permission-checked actions with a stale-review token. Install the
migration only with separate production approval, before deploying this UI.
Until installed, lifecycle controls show an explicit backend error, not invented
status. Existing Procore operation-health objects are unchanged.

Closeout ends every active period, preserves business/history records and invokes
the existing NJ PWC eligibility reconciliation for affected contractors. Another
Active qualifying Public Works assignment retains eligibility; Material Only
remains excluded. No credential records, NJ/NY BRC expiration behavior, email
automation or Dashboard metrics are changed. Current project compliance and
exports exclude ended assignments and closed projects while retaining history.

Detachment hides only the current designation, retaining source ownership,
original provenance and who/when metadata. Source reconciliation cannot restore
that badge on the same period. Ending work clears current ownership but retains
original sources and events. An explicit import into an Active project can create
a new period; imports into a newly closed project fail with non-retryable PT409.
Reopening newly closed projects is intentionally not implemented; legacy
reactivation does not reopen new closeout records. Contractor-side ownership
checkboxes remain ownership controls, not this designation prototype.

Run `node scripts\test-project-lifecycle.mjs` for isolated PGlite migration,
transaction, permission, actual-route and NJ PWC authority tests. Set
`TEST_APP_URL` and `PLAYWRIGHT_MODULE` to additionally exercise the real local UI,
with all production network access intercepted and backed by isolated SQL.
`TEST_PREVIEW_PORT` optionally leaves a localhost-only, in-memory synthetic
backend available for a separately configured local preview. It never uses a
production database connection; stopping it discards all fixture edits.

Deployment requires separate approval. Use a short coordinated window for project
status/assignment changes and Procore/myCOI assignment imports; apply only this
migration, verify its objects/privileges and PostgREST schema reload, then deploy
the application and refresh old project clients before enabling closeout.
The old application's direct Inactive updates will be refused with PT409 after
the guard is installed; its ordinary reads remain compatible. The new lifecycle
API requires the migration, so do not deploy it first. Do not remove lifecycle
columns/events or restore an old status-toggle UI after closeouts have occurred;
any rollback must preserve newly recorded history and closed-project safeguards.

The provenance backfill uses the existing private Company Merge authorization
capability for the current backend/transaction inside one migration-only block.
It updates only `original_sources` from existing `ownership_sources`, including
archived predecessor assignments, then removes the capability immediately.
Company Merge guards, identities, assignment state and merge history are unchanged;
no API role receives a new privilege or reusable bypass.

### Public Works and PWC Missing

`supabase\20261114_project_public_works.sql` adds nullable `projects.public_works`
with no default, backfill or historical-data changes. It was manually applied to
shared Supabase on 2026-10-26. Do not rerun it there. Other environments require
separate approval and installation before deploying dependent code.
NULL means Unclassified, not No. New manual projects and full Project edits
require an explicit Yes/No choice; neither is preselected. Database triggers
enforce manual inserts and edits of number/name/classification, including
same-value form submissions. Status-only Deactivate/Reactivate and status
metadata updates still work on unclassified legacy projects.

The existing generic Projects worksheet uses a permission-checked
`import_project_without_classification` RPC to preserve its import behavior:
new imported projects remain NULL and updates retain any existing classification.
The RPC requires existing Import view and Project add/edit permissions and
cannot accept a guessed classification. Procore and myCOI do not create projects;
their code and database functions are unchanged.

PWC Missing is an additional dashboard filter with a **company count** and one
company row listing every affected project. It reads active assignments on Active
projects explicitly marked Public Works = Yes, excluding inactive contractors and
the existing contractor-level `material_vendor_only` flag. NULL and No projects
are excluded. It uses the shared compliance-history service and
`calculateComplianceStatus`, including active/current record selection and
registry-confirmed expiration. Active/90/60/30 Day current NJ PWC records qualify;
otherwise results distinguish Missing, Expired and Invalid and retain available
expiration dates. Historical-only records do not qualify and are not called
Missing when a record exists. This filter does not alter existing compliance
statuses, dashboard filters, sync, assignments or ownership. Read errors appear
explicitly in the new filter without disabling existing dashboard filters.

Local tests: `node scripts\test-public-works.mjs` (isolated PGlite and service
fixtures) and `TEST_APP_URL=http://localhost:3000 node scripts\test-public-works-ui.mjs`
(intercepted localhost browser fixtures; no shared data writes).

### Company Merge (production migration installed; application rollout pending)

Administration > Company Merge uses the dedicated `company_merge.manage`
permission. Choose distinct Primary and Secondary companies, generate a read-only
preview, choose Primary/Secondary company fields and explicitly select the current
compliance record to retain for every affected type. Choose one active primary
contact where required, acknowledge the irreversible operation, then confirm.
Only the server-derived actor and stored company/record values are used.

`supabase\20261121_company_merge.sql` was manually applied to production. It
installs permissions, lineage, guards and atomic preview/execute RPCs, but
does not perform a merge or backfill existing business rows. The production
catalog and permissions were verified with SELECT-only checks; contractor IDs
are generated by `contractors_id_seq` through the identity column, and merge
INSERTs omit the ID without resetting or reusing the sequence. Deploying the
application does not execute a merge.

The execute RPC locks and rechecks the full preview/dependency snapshot. A
changed preview, already archived predecessor, unknown contractor foreign-key
dependency, open registry/review/exception work, affected unfinished import,
draft/queued/sending correspondence, open follow-up or unsent reminder blocks
execution. Newly introduced tier cycles also block. Locks time out after five
seconds with a refresh/retry error instead of waiting indefinitely. An exact
operation UUID/actor/payload replay returns the original successor; changed
replays are rejected. All changes and audit evidence commit together or roll back.

Each merge creates a third/new contractor ID, permanently archives both original
identities and records predecessor-to-successor history. Ordinary selectors and
import reference readers exclude merged predecessors; database guards prevent
reactivation, identity changes and stale operational writes. Company Cards
provide successor links and predecessor history, including recursive ancestry.
Historical documents, completed queue snapshots, correspondence, import evidence,
legacy Manual Insurance and activity stay associated with their original identity.

Overlapping active project assignments become one live assignment per project.
Original MYCOI/PROCORE/MANUAL sources are retained with an explicit MERGE
preservation source, never relabelled as Manual. Removing an import's ownership
does not erase the preserved merge membership. Both directions of tiered-sub
relationships are unioned; duplicates are consolidated and collapsed internal
edges are retired with lineage rather than turned into self-links.

Contacts retain UUIDs, consent, phone fields and Communications references.
The existing ownership trigger is extended only for a private transaction
capability unavailable to browser/API roles; setting a session flag cannot bypass
it. Separate contact identities are not destructively deduplicated, even when
their addresses coincide. Exactly one chosen active contact is primary.

Current compliance conflicts require explicit record selection. The chosen row
keeps its ID and evidence while moving to the successor; other current rows are
history-closed, not deleted. Existing history and administrative unlink exclusions
remain intact. Selected current NJ/NY registrations control the successor's card
identifiers; selected company-field identifiers are fallback values only where
no current record exists. No registry search or approval is triggered by merging.

MyCOI vendor mappings are deactivated without breaking composite policy/division
foreign keys. Procore authoritative contractor mappings are removed only after
their full before-images are permanently captured. Historical imports and source
rows are unchanged. Both integrations must explicitly rematch the new contractor;
old mappings and verification state are not promoted to the successor.

Focused synthetic regressions are in `scripts\test-company-merge-db.mjs`,
`scripts\test-company-merge-api.mjs`, `scripts\test-company-merge-ui.mjs` and
`scripts\test-company-merge-history.mjs`. The database fixture contains installed
schema/function definitions only, not production rows. Production migration,
example merges, commit, push and deployment require separate approval.

### Company Contacts import

Prepared migration: `supabase\20261120_company_contacts_import.sql`. Apply manually
in the Supabase SQL editor only after approval, before deploying this feature.
It requires the existing DOBCO Contacts, user-management/audit and import-history
schema. It is independent of the pending NJ PWC and Add Contractor migrations.
No existing contacts are changed and no upload is performed by the migration.

Import / Export -> Company Contacts stages XLSX rows, saves explicit row decisions,
and applies only resolved rows to the existing `dobco_contacts` table. Contacts
remain editable under Email Communications -> Dobco Contacts; Communications keeps the same
contact IDs. No users, contractor contacts, assignments, recipient enrollment,
SMS consent, or communication logs are created. New contacts use the established
active/default settings; updates preserve all fields outside Name, Cell and Email.

Download Blank Template generates a single `Company Contacts` worksheet with
exactly `Name | Cell | Email`, using the same column definition as parsing. Uploads
are limited to 3 MB, 2,000 data rows and 4 MB expanded staging JSON. Header matching
is trimmed/case-insensitive; additional columns/sheets are ignored with notices.
Missing required headers, formulas/error cells or unreadable files reject the
entire upload. Blank rows are ignored. Invalid contact values remain reviewable
and can be corrected in proposed values or resolved to Keep/Skip. Original cells
are never rewritten or parenthetical notes silently interpreted.

Exact normalized email matches are linked for review, not silently applied.
Normalized name and digit-only cell matches are suggestions only. Blank email and
any domain are supported. Each Add/Update/Keep requires an explicit UI confirmation;
possible duplicates additionally require acknowledgment for Add/Update. A duplicate
email must be resolved to its existing contact or skipped. Rows already applied
in the same batch cannot create the same person twice. Blank proposed values never
erase populated existing fields. Select Existing Contact and Keep Existing Values
preserve the existing identity and optional user/communications relationships.

The service-only RPC rechecks active-actor Import View/Add/Edit and Settings
View/Manage permissions. Read-only access requires Import View and Settings View.
Staging tables have RLS enabled and no direct API-role grants. Contact-import
writes serialize and lock the existing contact table during revalidation; saved
contact snapshots and batch revisions reject stale reviews. Per-row savepoints
retain successful rows while exposing failed rows for a new decision/retry.
Successfully processed rows are read-only and repeated Apply does not replay them.

Content fingerprints reopen an existing batch for repeated workbooks, including
renamed files, reordered rows and display-only phone/email normalization. Each
batch links to existing `import_history`; immutable source cells, normalized values,
decision events, approvals, before/after contacts and errors remain in isolated row
staging/history. Existing `administration_audit_log` records staging, decisions and
successful contact actions transactionally. Procore/myCOI staging is not reused
because it is domain-specific; their behavior and history schemas are unchanged.

Local tests: `node --test scripts\test-company-contacts-import.mjs
scripts\test-company-contacts-import-db.mjs` (isolated PGlite), and
`TEST_APP_URL=http://localhost:3000 node scripts\test-company-contacts-import-ui.mjs`
(all data/API requests intercepted). The UI uses existing 28px import controls and
expandable rows, tested at desktop and 390px available content width. The existing
fixed-width application sidebar is unchanged.

### NJ PWC Public Works monitoring eligibility

Migration: `supabase\20261119_nj_pwc_public_works_monitoring_eligibility.sql`.
Manually installed and verified in production on 2026-10-28; do not rerun it
automatically. Installation does not backfill, enqueue searches, or modify
compliance records. Existing function owners and ACLs are retained.

Scheduled nightly sync, Run Now, and automatic worker processing use
`nj_pwc_daily_contractor_eligible`: an active contractor with a nonblank company
name, not classified Material Only, and actively assigned to an Active project
where Public Works is Yes. A later qualifying assignment makes the contractor
eligible at the next selection/recheck without a manual eligibility flag.
Registration history and current compliance records do not substitute for a
qualifying assignment, and are not deleted or changed when monitoring is not
required. The Project Public Works compliance requirement remains separate.

During scheduled enqueue, Run Now, worker claim/start/completion, and finalization,
reconciliation retains open exceptions as `monitoring_not_required` with a
reason, cancels stale pending automatic requests, rejects stale claimed/in-flight
results before applying compliance changes, and withholds pending expirations
without changing compliance records. User-initiated searches are not governed by
nightly eligibility. The Compliance Sync page displays retained dispositions
without open-exception actions or open-blocker counts.

An unfinished automatic run remains active across midnight and later scheduled
occurrences. A due occurrence is skipped while any daily/Run Now run is Running;
the next configured occurrence is retained without an immediate catch-up run.
Direct scheduled enqueue and Run Now also refuse an overlapping active run.
Finalization, including force, cannot discard pending/claimed/processing work
solely because time passed. Explicit Stop Run still permits the existing graceful
cancellation after in-flight work finishes. Genuine terminal search failures still
finish as failures and do not become endless pending work.

Workers continue sequentially past morning with no total contractor-count cap.
Pending requests survive interruption. Claimed/processing requests remain owned;
lost workers still require the existing explicit orphan recovery, rather than
unsafe automatic replay. Worker availability, registry/network failures, and
higher-priority user/retry work can still delay completion. There is no throughput
or completion-time guarantee.

Local tests: `node scripts\test-nj-pwc-all-active-nightly.mjs` uses isolated PGlite
for strict eligibility, re-entry, exception retention, queued/stale request
cancellation, expiration safety, preservation of compliance records, scheduled/
Run Now parity, restart/recovery, Stop Run, normal finalization and a 606-contractor
drain fixture. `node --test scripts\test-nj-pwc-auto-approval.mjs` covers the
worker/API behavior and retained exception display data. No shared-data writes or
registry searches are made.

### NJ PWC exception Select Match

Migration: `supabase\20261118_nj_pwc_exception_select_match.sql`.
Manually applied successfully in Supabase before the Select Match release.
It adds two service-role-only functions; no backfill or worker, nightly,
Run Now, or retry policy changes are included.

Open Multiple Matches exceptions with usable stored results offer Select Match
alongside the unchanged Run Search Again. The compact dialog loads the linked
completed request's stored candidates, starts unselected, and requires one
registration plus explicit confirmation. No registry search is triggered.
The API requires Compliance Sync Manage and Contractors Manage, derives the
actor from the authenticated profile, and accepts only request/exception IDs,
stored-candidate identity, snapshot, and confirmation. Candidate fields are
reloaded from storage inside the transaction, never trusted from the browser.

The RPC locks settings, contractor, exception, request and current compliance;
checks the latest linked completed request and snapshot; and rejects missing,
duplicate, stale or altered selections. An exact same-actor replay returns an
audit receipt without applying twice. Existing certificate, expiration, name
and current-registration safeguards and global Review Required mode remain
active. NJ and New Jersey are not treated as exact normalized names.

Application uses the existing importer, certificate/versioning, success-state
and audit helpers. Same-certificate/date refreshes retain the record; accepted
changed versions history-close the prior record without deleting Compliance
History. Successful application closes the exception through the success helper.
Sent to PWC Review links the review and leaves the exception open until the
existing approval workflow completes. Rejection/errors never claim resolution.
An attended confirmation of Test Mode results is explicitly warned as a live
import, consistent with existing manual registry acceptance.

Local regression scripts: `scripts\test-nj-pwc-select-match-db.mjs` (isolated
PGlite), `scripts\test-nj-pwc-select-match-api.mjs`, and
`scripts\test-nj-pwc-select-match-ui.mjs` (set `TEST_APP_URL=http://localhost:3000`;
all API and database requests intercepted). The exception action group and
related dialogs use compact 28px buttons; unrelated page buttons are unchanged.

### Add Contractor selected NJ PWC import

Prepared migration: `supabase\20261116_nj_pwc_add_contractor_approval.sql`.
Apply manually only after approval, before deploying the dependent route/UI.
No backfill or existing compliance-data update is included.

Add Contractor -> Search NJ PWC -> Select Match -> Create NJ PWC Synced
Compliance Record -> Save uses `import_nj_pwc_add_contractor_candidate`.
The server requires both Contractor Manage and Add permission and supplies the
authenticated actor. The database requires a live `origin = 'user'` request
by that actor's stored display name, created no later than the new contractor,
and validates the certificate against stored registry results. The request may
not belong to another contractor. Existing anomaly, expiration, name-mismatch
and current-certificate-conflict review safeguards still apply. Missing or
unrecognized certificate selections remain errors, never approvals.

Only this attended Add Contractor path can apply a validated selection while
global NJ PWC mode is `review_required`. Existing imports, nightly sync, Run Now,
worker, review and retry policies remain unchanged. Both import entry points use
one transactional implementation and the existing certificate/versioning,
state, run, request and audit helpers. The entry points are service-role-only;
the shared implementation is not executable by API roles. Actor UUIDs in audit
remain authoritative; the legacy search-request ownership field is a display
name, not a UUID, so it is an additional guard rather than independent identity
proof. The API's authenticated permission checks remain mandatory.

Applied records appear in current Compliance and Compliance History. Matching
certificate/dates refresh without duplication; changed dates create a new current
version and retain history. Conflicting certificates still need manual review
before versioning. Request replay is idempotent. Save and tracking retry report
applied/refreshed, sent to PWC Review, or contractor-created-but-tracking-failed
outcomes distinctly; retry does not create another contractor.

Local tests: `node scripts\test-nj-pwc-add-contractor-db.mjs`,
`node --test scripts\test-nj-pwc-auto-approval.mjs`, and
`TEST_APP_URL=http://localhost:3000 node scripts\test-nj-pwc-add-contractor-ui.mjs`.
Database tests use isolated PGlite; browser tests intercept all API/database
requests. Neither contacts production registries or writes shared data.

### Project detail exports

The opened Project Details header has compact Export and Close buttons matching
the Contractor card action sizing. Export offers PDF and XLSX directly, without
a confirmation screen. Both formats load read-only, paginated source records
independently of visible/collapsed sections. Both contain only Project Details
(the original eight metadata fields), Current Compliance, Compliance History, and Contractor
History (the five on-screen columns). Current Compliance uses only records marked
both active and current, the same authoritative saved-record relationship used by
the compliance system, not the latest expiration or informational synced fields.
It includes Compliance Type, Contractor, Registration Number, Effective Date,
Expiration Date, and Current Status. Historical records remain in Compliance
History, with archived/superseded statuses explicitly labeled. NJ BRC and NY BRC
are non-expiring. The Project page and both exports share these compliance rows
and status calculations.
Assignment Status retains the displayed ownership sources. Internal IDs, raw
import metadata and unrelated extra fields are excluded. PDF mirrors the compact
two-column details and history tables, with colored compliance statuses, repeated
table headers and rows kept together across pages. XLSX has four matching sheets.
Export errors are displayed rather than downloading a partial report.

### Procore Import

Procore Import was developed from production baseline
`4efa2b4206993960842c5ba9c36fcf0a0de16bbe`. It is a separate card
directly below myCOI Insurance Import on the existing Import / Export page.
Existing myCOI tables, functions and workflow are not repurposed.

`supabase\20261110_procore_import_workflow.sql` was manually applied to shared
Supabase on 2026-10-23 and verified with controlled synthetic data. Do not rerun
it there. Other environments require separate review and installation before
using the live-backed Procore workflow or saving the new Business Phone field.
It requires the existing contact schema and applied ownership migrations.
It adds nullable `contractor_contacts.business_phone`, Procore run/mapping/lineage
tables, and service-only reference/review/import/finalize/history functions.
It wraps the existing contact-save RPC while preserving its validation,
permissions, primary-contact handling and compatibility with callers omitting
business_phone. Omitted business_phone preserves the existing value.
Installation performs no imports, backfill, reconciliation, ownership changes,
or contact phone conversion.

Procore accepts one XLSX/CSV worksheet, up to 3 MB and 20,000 source rows
(expanded source JSON up to 4 MB). The eleven supplied headings may be flattened
(`Company (Vendor) > Name`, etc.) or two-row grouped headings. Values-only cells
are required; displayed numeric formatting is preserved for project/ZIP values.
Review shows paginated unique companies/projects/contacts/assignments, not raw
spreadsheet rows. Full source evidence stays server-side.
Active contractor review uses 20 companies per page, with Previous/Next and a
compact page-number field (Go or Enter). Refreshing the same review preserves
its page and other local selections; pages clamp if results shrink. Opening a
different import starts on page 1. Page position is component-local, not retained
after a full browser reload. No Show All mode is provided.

Company grouping and duplicate prevention use the existing shared normalized
contractor-name helper. Exact/normalized candidates still require explicit
Match Contractor approval; prior accepted Procore mappings can be reused.
When exactly one normalized-name candidate exists, the review offers a preferred
Accept Match button that saves MATCH to that candidate's exact ID. The saved row
shows MATCHED and its SubTracker company name, and repeat acceptance is disabled.
No candidate is accepted automatically. Multiple candidates require an intentional
dropdown selection; the matching algorithm is unchanged.
Add Contractor is staged until Import and populates supported company address,
city/state/ZIP and company phone fields. Conflicting company values prevent an
Add; existing company information is never overwritten. Leave Unmatched does
not prevent importing/finalizing the valid portion.
Saving ADD immediately marks the contractor decision resolved and disables the
Add button as "ADD saved"; Match Contractor and Leave Unmatched remain available
to change the decision deliberately. Each company shows its import-ready row and
assignment counts, unmatched exact project numbers and other remaining issues.
A resolved company decision is not necessarily an import-ready assignment:
at least one unprocessed row must reference an exact existing Project Number or
an explicitly approved Procore project mapping.
The refreshed preview enables Import for any eligible portion without requiring
every review candidate to be resolved. Review saves never create contractors.

Separate-contractor override changes require
`supabase\20261113_procore_contractor_match_override.sql`, manually applied to
shared Supabase on 2026-10-25. Do not rerun it there. Other environments require
separate approval and installation before deploying dependent code.
It replaces review-save/import RPC bodies
and adds a service-internal approval validator, without adding tables or changing
project mapping, lineage structure or ownership rules.

Add Contractor remains available when a single suggestion exists, but opens a
confirmation naming the existing contractor. Cancel saves nothing. Only Create
Separate Contractor saves ADD with `duplicateOverride` containing that existing
contractor's ID and exact company name. The save RPC independently verifies the
single normalized candidate and absence of a permanent vendor mapping, requires
contractor Add permission, and stamps the authenticated approval actor/time.
Unrelated decision saves preserve the original approval rather than restamping it.
The row shows "Duplicate-name override approved" and disables repeat Add; Accept
Match, the manual dropdown and Leave Unmatched remain available before Import.
Stale approvals show an explicit blocker and permit intentional Add re-review.
Multiple normalized candidates cannot use this single-candidate override.

Import still rejects ordinary duplicate ADD decisions. An override must match
the current single candidate's ID/name and an actual review-save audit for that
run/actor/time. Renamed, missing, ambiguous or tampered contexts fail closed;
an existing vendor mapping also prevents another creation. The atomic import
records `PROCORE_SEPARATE_CONTRACTOR_CREATED` with vendor identity, suggested
existing contractor ID/name, new contractor ID, original approval, importing actor,
run/history and timestamp. Audit failure rolls back creation, contacts, mapping,
assignment/ownership and lineage. Saved contractor choices never approve an
unmatched project or create any contractor before Import.

Project-mapping changes require the additive migration
`supabase\20261112_procore_project_mappings.sql`, manually applied to shared
Supabase on 2026-10-25. Do not rerun it there. Other environments require separate
approval and installation before deploying dependent code.
It adds a Procore-only persistent mapping table, audited mapping
save RPC, mapping-aware reference token and import validation. It does not
change entity lineage or existing projects.

Project resolution first uses an explicit approved Procore project decision,
otherwise the trimmed exact Project > Number matching exactly one existing
project, otherwise Unmatched. The Projects review offers an existing-project
selector, Match Project and Leave Unmatched. Saved mappings show the original
number and destination number, disable repeat Match until the selection changes,
and immediately rebuild readiness without resetting review pages or other
selections. Decisions persist across future Procore imports; Leave Unmatched is
also an explicit persistent decision and suppresses exact fallback until changed.
Mapping saves require current revision/reference and write permissions; they
never import or add ownership. Mappings for rows already imported in the current
review cannot be edited there. Import retains original source numbers and mapping
approval evidence in assignment lineage. Finalized reviews remain frozen.
Project names, punctuation stripping, numeric conversion and partial numbers
never auto-match; YYNNN is not reformatted to YY-NNN. No project is created or
renumbered. For example, 25-900 resolves to 25900 only after explicit approval.
This mapping makes A&A's assignment eligible without an entity-only lineage
migration; genuinely project-independent importing remains paused and unsupported.
Blank user fields do not
block contractor/project ownership. Contact identity uses normalized email
within a contractor, or normalized name if email is absent. A unique name-only
source can join the same person's email-bearing source. Ambiguous or invalid
contacts are explicitly reported and skipped without blocking assignments.
Existing matching contacts, inactive status, phones and communication/consent
preferences remain unchanged; differences must be edited deliberately in Contacts.
New contacts receive neither communication consent nor primary-contact status.
User Business Phone maps only to business_phone; User Cell Phone only to
mobile_phone. Neither modifies the contractor's company phone.

Import checks actor permissions, saved revision and a reference token under
transaction locks. Approved company creation, accepted mappings, new contacts,
PROCORE ownership, original-row lineage, import history, audits and assignment
activity commit together or all roll back. Repeating an already-processed
revision is rejected; imported rows are not processed twice. MYCOI and MANUAL
ownership are never removed. Finalize closes any working file, even one with
unmatched companies/projects or unexecuted Adds, and freezes its review without
importing additional data. Finalized files are read-only in collapsed,
paginated Procore Import History. No Procore absence-reconciliation operation
is provided: a future separately authorized reconciliation may remove PROCORE
only, never MYCOI or MANUAL.

The timeout correction uses
`supabase\20261117_procore_import_source_lookup.sql`, manually applied to shared
Supabase on 2026-10-26. Do not rerun it there. The installed function body,
signature and security settings were verified with a SELECT-only catalog check;
GET-only baseline comparisons confirmed no application-data changes.
It replaces only `procore_apply_import`, retaining its signature, execution
permissions, locks, revision/reference guards and single atomic transaction.
The server still plans only ready, unprocessed rows. The RPC now builds one
source-row lookup from the retained spreadsheet instead of expanding the whole
spreadsheet for every new lineage row. Duplicate row-number buckets retain the
existing strict vendor/project/source validation rather than silently choosing
one row. No tables, persistent indexes, batching, background work or timeout
settings are added. Review decisions, contact deduplication, exact project
mappings, MANUAL/MYCOI/PROCORE ownership, history and audits are unchanged.
An explicit PostgreSQL statement-timeout response from the apply RPC reports
atomic rollback and retained review; network errors or failures loading the
post-import response do not claim that the import rolled back. Failed Import
does not reset review pages, saved decisions/mappings or unsaved selections.
Other environments require separate approval and migration installation before
deploying dependent application changes.

Local-only validation:
`scripts\test-procore-import.mjs` (PGlite + parser/preview),
`scripts\test-procore-add-readiness.mjs` (saved ADD / exact-project readiness diagnostics),
`scripts\test-procore-project-mappings.mjs` (isolated migration, mapping and atomic import),
`scripts\test-procore-import-performance.mjs` (synthetic 5,996-row run,
761 previously imported / 3,314 ready rows, legacy-versus-indexed timing,
real ownership helper/audits, late-failure rollback and safe/idempotent retries),
`scripts\test-procore-import-api.mjs` (mocked route dependencies), and
`scripts\test-procore-import-ui.mjs` (all writes intercepted on localhost).
The existing myCOI/ownership/archive tests remain separate regression gates.
No Procore migration, import, push or deployment is authorized by these tests.

#### Initialization and NJ PWC retry health checkpoint

Bootstrap preserves Company Merge's existing View/Manage-only permission model:
Administrator Add/Edit/Delete flags for that module are false. The database
constraint is unchanged. `node scripts\test-admin-bootstrap.mjs` executes the
actual handler repeatedly against that constraint in an isolated database.

Follow-up candidate, not yet deployed: normal application navigation no longer
invokes administrator bootstrap. The existing Initial Setup page requires an
explicit Start setup action; repeated setup is read-only for an initialized
administrator. First-time setup and missing-profile recovery insert only missing
Administrator permission rows without changing existing role settings. Existing
accounts are not unbanned, reactivated, or rewritten; inconsistent accounts
require authorized recovery. A new Auth invitation is permitted only when the
installation has no existing profiles; a missing administrator in an existing
installation requires authorized recovery rather than silently recreating the
account. Password recovery remains the separate existing flow. Synthetic checks
cover initialization, recovery, repeat calls, existing role settings and
concurrent profile creation.

An explicit successful NJ PWC tracking retry refreshes the authoritative
Contractors directory before closing Add Contractor, just like normal Save.
It does not create another contractor or introduce polling/automatic retries.
`scripts\test-contractor-contacts-ui.mjs` verifies one failed attempt, one
user-triggered retry, one directory refresh, and the resulting Edit action.

Checkpoint validation uses a health-only source snapshot, excluding unfinished
local work. TypeScript, production build, Procore/Bootstrap/Contractor Contacts
regressions and navigation/communications browser suites pass. Full-file ESLint
still reports three pre-existing `react-hooks/set-state-in-effect` errors in
Contractors initialization and an existing unused bootstrap `request` warning.
These match HEAD exactly; the local checkpoint was approved with those baseline
exceptions and zero new lint findings. No lint rules were disabled or unrelated
effect behavior changed.

#### Procore operation health (local checkpoint; not installed in production)

`supabase\20261205_procore_operation_health.sql` is a proposed, transactional
migration. Do not apply it or deploy dependent code without release approval.
It preserves the installed apply implementation, replacing only the enumerated
permanent business conflicts inside `procore_apply_import` from SQLSTATE
`40001` to `PT409` (HTTP 409). Unknown remaining `40001` sites make installation
fail closed. Review/finalize and unrelated functions are not broadly rewritten.

Each apply attempt now registers a durable `procore_import_operations` UUID in
a separate committed request, then invokes `procore_execute_operation`. The
wrapper binds that ID to the server actor, run and revision, excludes concurrent
execution/replay, and performs the existing import inside one rollback boundary.
Its final stop/deadline check is serialized against Stop requests before commit.
Business conflict, genuine serialization failure and timeout become recorded,
terminal outcomes, not retryable database exceptions. Staging, decisions,
prior imports and mappings remain committed outside that boundary.

Lifecycle: `running` -> `succeeded`, `failed`, `timed_out`, or `stopping` ->
`stopped`. An expired request with no confirmed outcome is shown as Attention;
a later begin can close it as `unknown` before registering a new attempt.
Never infer rollback from a lost HTTP response: reload the saved review and
Import Status first. Operations retain start/activity/finish timestamps,
run/revision, actor, safe error state, stop requester/time and audit history.
No progress percentage is fabricated.

Administrators with Procore write permissions see a compact panel directly in
Procore Import. Database snapshots determine Healthy (no outstanding activity),
Import Running (identified executing wrapper), Attention (unconfirmed/failed
outcome), Abnormal Processing (untracked Procore RPC or an identified execution
over the explicit 60-second review threshold), and Stopping. A saved Partial
file alone is not a running import. Idle health does not poll; outstanding
requests refresh every 15 seconds with one in-flight status request at a time.

Stop is **cooperative**, never `pg_terminate_backend` or `pg_cancel_backend`.
The server accepts only a confirmed Operation ID, requires Administrator plus
Procore write permission, and rechecks the durable record, active wrapper,
operation-specific transaction lock and application marker. Only identified
over-threshold executions may receive Stop. Duplicate requests retain the
original requester/time and create one audit. Untracked activity has no stop
button. Stop confirmation explains preservation of committed/staged data and
that a bounded transaction must return/reach its checked boundary. No true
immediate Cancel Import capability exists or is displayed.

The RPC has `statement_timeout=120s` (hoisted by PostgREST 14's default
`db-hoisted-tx-settings`), a five-second lock timeout and a persisted 120-second
deadline. Function-local timeout settings alone do not time-limit a direct SQL
call: production readiness must verify PostgREST's hoisted setting remains
enabled. API roles cannot invoke the unbounded underlying apply or update the
operation table. No global role timeout or Supabase configuration is changed.
Coordinate migration and deployment: the migration removes the old direct
apply grant, so old application code cannot continue importing between those
steps. Rollback requires coordinating restoration of that grant and old API;
do not rerun an older function-replacement migration over this checkpoint.

Local validation includes `scripts\test-procore-operation-health.mjs`, which
starts **only its own temporary loopback PostgreSQL cluster/PostgREST 14.5**.
It requires test-only `embedded-postgres`, `pg`, and a PostgREST executable
(`TEST_POSTGREST_BIN`); on elevated Windows use PostgreSQL's supported
`pg_ctl.exe` launcher via `TEST_PG_CTL`. Tools may be restored outside the
repository and resolved with `NODE_PATH`. The test verifies real HTTP conflict
semantics, serialization containment, concurrent stop isolation and a real
hoisted timeout (shortened only in the isolated fixture). Existing API/UI,
parser, mapping, identity and atomic-import regressions remain required.
No production import, migration or process stop is part of these tests.

Assigned Projects checkboxes control MANUAL ownership. Unchecking a MANUAL-only
assignment requires confirmation identifying the project and warning that the
contractor/project assignment will be removed. Cancel saves nothing. If MYCOI,
PROCORE or another ownership source remains, no removal confirmation is shown
because the relationship stays active. Ownership rules are unchanged.

### Administrative NJ PWC / NJ BRC unlink

Administration -> Compliance Sync -> NJ PWC or NJ BRC includes a searchable
all-contractor correction tool for users with Compliance Sync Manage permission.
It shows active/current and historical registration identities, which record
supplies the saved Contractor Card number, and retained source evidence.
There are no new Contractor Card controls.

`supabase\20261105_administrative_registration_unlink.sql` and
`supabase\20261104_mycoi_insurance_project_ownership.sql` are **ALREADY APPLIED**
to shared Supabase. The operator confirmed manual execution of both migrations
on 2026-10-21, with Success reported for the unlink migration. Do not rerun either.
This supersedes the UNKNOWN myCOI status recorded at checkpoint
`02f603f752c418255a1eb8e9c86e80d1503b845f` and the unlink checkpoint's unapplied
status. Post-migration checks use shared read-only queries and cancelled UI
confirmations; mutation/rollback tests run only in isolated fixtures.

Unlink requires a selected record, non-whitespace reason, explicit confirmation,
and an unchanged record timestamp/card identifier. The server-derived active
administrator must have Compliance Sync Manage permission; the service-only RPC
checks it again. One transaction locks the contractor then its registration
records, records the retired relationship, deactivates only the selected record,
recalculates the identifier using active/current complete registrations ordered
by updated_at DESC/id DESC, and writes administration audit plus activity history.
No remaining qualifying record clears the saved identifier. Any failure,
including audit/activity failure, rolls back the whole transaction.

The original compliance record and contractor foreign key remain intact for
historical correspondence and review references; `compliance_record_unlinks`
marks the relationship as explicitly retired. Nothing is deleted. The display
query restricts Contractor Card -> Synced Compliance Records to active/current
relationships. Old inactive records, including records unlinked before this
display fix, remain in Company History -> Compliance History. Administrative
entries show the retained company, dates, registry/sync status, source evidence,
unlink timestamp, administrator, reason and audited identifier transition.
History metadata is read through a Contractors View-protected endpoint using
the existing unlink and administration audit records; no new history store,
data backfill or migration is required.

A database guard covers all existing writers, including already-pending manual approvals
and worker imports. It rejects reactivation/reassignment of the retired record
and blocks a new active/current registration with the same normalized identifier
for that contractor/type. It does not globally block the registration or another
contractor, and a corrected/new identifier can use normal review/import. Rejected
reattachment returns an explicit error; this feature does not override exclusions
or change worker code, matching rules, queues, schedules, or approval functions.

Missing NJ PWC/NJ BRC dashboard items are derived from current compliance records,
never a manual missing flag. A valid later rescan/import removes them normally.
NJ BRC stays non-expiring (no date/expiration buckets). No scan starts during
unlink. The success state says "Record unlinked and archived. Rescan this
contractor to locate and review the correct registration." It offers the existing
attended search actions, requiring
Contractors Manage permission and a second deliberate confirmation. Existing
worker availability/lookup-validation errors are surfaced. PWC search results
continue through the existing search/import review workflow.

Validation: `scripts\test-registration-unlink-db.mjs`,
`scripts\test-registration-unlink-api.mjs`,
`scripts\test-registration-archive.mjs`,
`scripts\test-registration-unlink-ui.mjs`, and the dashboard/PWC/BRC/myCOI
regressions. Browser tests intercept every mutation and do not operate on shared
contractors or start real searches. AMEC was inspected read-only: legacy
certificate 621916 preceded the current sync; daily results flagged AMEC Electric
as Name Mismatch, then review #45 manually approved it on 2026-10-16. All retained
records were inactive at the initial inspection, but the card still held the certificate
because the existing inactive-record trigger does not clear it. The original
2026-10-05 legacy record does not retain enough provenance to attribute its
initial association to a particular import or user.
Read-only post-unlink inspection on 2026-10-21 confirms records 273 and 275 were
administratively unlinked, their reasons and actor retained, and AMEC's PWC
identifier cleared. Record 64 remains ordinary inactive history without an
administrative unlink event. No shared data cleanup or rescan is needed to hide
these inactive records from the current synced display.

### myCOI-only insurance and project ownership

This supersedes the legacy calculation/assignment notes in myCOI Steps 1/2 below.
`supabase\20261104_mycoi_insurance_project_ownership.sql` is **ALREADY APPLIED**
to shared Supabase, as confirmed by the operator on 2026-10-21. Do not rerun it.
Read-only readiness validation checks the existing application schema and RPC
contracts; it must not recreate or repair objects without a specific identified
deficiency and separate approval. The first real COMPLETE portfolio import
remains a separate controlled operation. The administrative unlink migration is
also already applied; both application features are included in the controlled
rollout. Actual unlink, rescan, contractor creation and COMPLETE portfolio import
must not be used as deployment smoke tests.

General Liability and Workers Compensation use only active/current myCOI policies
with an expiration and an active vendor mapping to the same contractor. The latest
qualifying expiration per coverage controls the existing Active/90/60/30/Expired
thresholds. No qualifying policy means Missing Information. Dashboard, company
status and master/custom exports share this rule. Individual policies, imported
source flags and policy/division links are not merged or removed by aggregation.
Standalone Certificate Of Insurance is retired: no certificate boolean is inferred.

Manual Insurance is no longer editable/importable or used by current UI/status/
exports. Old Insurance worksheets are rejected explicitly; new workbook templates
omit them. `contractor_insurance` remains archival; verification history is labelled
Archived Manual Insurance in Company History. Historical correspondence links
remain readable, but their FK now points to contractors rather than retired tracking
rows. Existing COI follow-ups retain a retired/historical label; new follow-ups offer
only GL/WC. Generic historical types, audit/RLS migrations and test-contractor cleanup
still mention the retired tables. **Do not delete archived records**: a separately
approved retention/recovery/export plan is required before any future cleanup.

Effective contractor/project membership exists while `ownership_sources` contains
ANY source. A source registry currently includes MANUAL, MYCOI and PROCORE; the
private source-aware mutation helper only adds/removes its specified source.
The manual/myCOI/Procore booleans are read-only generated projections, not the
ownership model. Additional sources do not require another independent write path.
All pre-existing active assignments are backfilled as protected MANUAL ownership;
unknown provenance is never invented as MYCOI. Inactive history remains inactive.
Manual checkboxes control MANUAL ownership, including retaining a MYCOI project as
BOTH. Unchecking removes only MANUAL ownership. Master Project Assignments imports
use the same permission-checked, transactional RPC; they cannot remove MYCOI.
Direct authenticated assignment mutation is revoked. PROCORE is reserved for
future use, not an implemented importer. MYCOI removals preserve PROCORE ownership.

The Contractor Card project checklist uses natural project-number ordering and
a compact container-responsive grid: five to six columns when space permits,
reducing to a single column in narrow panels. Checklist badges display actual
ownership sources as MAN (MANUAL), COI (MYCOI), and PRO (PROCORE), joined with
` / ` for overlapping owners. Full source names remain in badge tooltips;
database values, Project History labels, and MANUAL checkbox behavior are unchanged.
After separately applying `supabase\20261107_mycoi_import_project_ownership.sql`,
Import atomically adds MYCOI ownership for every successfully imported resolved
contractor/project pair, including mapped divisions without policies. It preserves
MANUAL and PROCORE and never removes ownership for absent or unresolved records.
Approving a match/Add only stages it; Import commits it. No extra commit step exists.
Finalize only closes the review; COMPLETE alone authorizes absence-based removal.
Legacy protected MANUAL assignments are not proof of an individual manual selection.
After a production build,
`scripts\test-contractor-project-layout.mjs` validates the actual component with
synthetic frozen records and network-blocked browser layout checks.

Unmapped vendors offer Match Existing Contractor or Add Contractor; taking no
action leaves them unresolved. A contextual Clear staged choice resets a staged
match/Add without creating an ignored/unmatched business marker.
Add Contractor is an explicit staged decision, not an
automatic consequence of being unmatched. Creation occurs only during execution
of a ready reviewed vendor, in the same transaction as mapping/policies/acceptance.
Contractors Add permission is required in both the API and SQL. Preview uses the
shared normal company-name duplicate matcher (including inactive contractors and
legal-suffix/formatting differences); SQL repeats that check under a contractor
write lock before insertion. Duplicate candidates must be matched, never merged
or silently replaced. No company is created during upload or review.

The myCOI company name is the only reliable company-master field supplied by this
report; it becomes the new company name. Vendor Email/Phone remain vendor mapping
contacts, not invented personal Contractor Contacts or copied company fields.
Unprovided registration, address, trade and other business values remain unset
(normal database defaults still apply). The exact raw name, contact selections,
mapping, original source rows and import_history remain preserved. New companies
record immutable `creation_source=MYCOI` and `creation_import_history_id`, plus a
creation audit with user/run/time/raw identity. Future ordinary creates default
to MANUAL; pre-existing creation provenance remains unknown (NULL), not fabricated.
The same match/add/defer and source/provenance contract is intended for Procore
companies, contacts, projects and relationships; no Procore importer is built here.

Uploading/reviewing does not change ownership. Import Ready Vendors adds MYCOI
only for its successful batch; it does **not** reconcile portfolio-wide absence.
**Accept COMPLETE Portfolio Snapshot** requires deliberate confirmation that the
file is the entire portfolio. The server revalidates every source row, including
rows already imported from that run. Ignored/unresolved rows and empty reports
cannot be accepted as snapshots. A contractor/project appears in the snapshot only
when source insurance links it to that mapped division/project. The snapshot's union
across aliases is authoritative globally: absent pairs (including wholly absent
contractors) lose MYCOI ownership only. MANUAL always survives. Accumulated old
policy links are not used to invent membership in the new snapshot.

Snapshot acceptance, policy import, project changes and audit writes commit in one
transaction. Failed/incomplete/unaccepted imports never remove project ownership.
Manual and automatic ownership changes serialize on the same transaction lock;
repeated/older accepted runs are rejected. `project_source_snapshots` retains source/run,
import_history, actor, timestamp and accepted pairs. Each source ADDED/REMOVED is
recorded in existing administration audit and contractor/project activity history,
with source, contractor/project, time, user and automatic import_history identity.
Current source labels include MANUAL, MYCOI, BOTH (manual + myCOI), and other
source combinations such as MYCOI + PROCORE.

#### Prospective Import-time project ownership

`supabase\20261107_mycoi_import_project_ownership.sql` is a new, **NOT APPLIED**
migration requiring a separately controlled rollout. It extends the service-only
import transaction: the current API, match/Add workflow and server-built resolved
plan are unchanged. The existing source helper adds MYCOI for
distinct imported contractor/project pairs after record persistence, within the same
transaction and locks. Source audit/activity retains actor and import-history ID.
Ownership or audit failure rolls back contractors, policies, mappings, run metrics,
and history too. Repeated pairs do not emit duplicate source-added events.

Unresolved/ignored/previously imported rows are not added by an ordinary batch.
Resolved divisions without policy lines still establish an imported relationship.
COMPLETE retains its existing policy-linked authoritative pair rule and is the
only operation that removes absent MYCOI ownership; it preserves MANUAL/PROCORE.
Finalize remains only a close-out operation and may contain unresolved vendors.

The migration performs no data backfill. Already-finalized imports, including
Compliance(3), remain immutable/read-only; deploying this does not repair their
ownership retroactively. Do not rerun the file, unfinalize it, or accept COMPLETE
merely to repair ownership. A future historical repair requires separate approval,
a fresh read-only comparison against retained successful imports/current mappings,
an explicit reviewed pair list, and a scoped additive-only transaction with
actor/original-import provenance and rollback checks. Preserve all existing owners;
do not infer ownership from unimported close-out rows or convert protected MANUAL
to MYCOI-only. No automatic reconciliation or user-facing repair endpoint is added.

#### Retained Compliance(3) additive correction (execution pending)

`supabase\20261108_compliance3_ownership_correction.sql` was manually applied.
The historical correction has not committed.
It defines service-only proposal/correction functions and a retry receipt table;
installing it does not run a correction. It depends on the applied ownership and
Finalize schema, not on executing any ordinary import or COMPLETE snapshot.
The prospective Import rule remains separate and unchanged.

The separate `supabase\20261109_compliance3_proposal_token_timezone.sql` patch
is **NOT APPLIED**. It sets UTC only within the installed proposal function,
making timestamp serialization and its token independent of the caller's
session timezone. It neither executes the correction nor changes the approved
pair scope, ownership, function body, grants, or database-wide timezone.
The read-only preview installs this patch only in its isolated local database.
The UTC proposal token is `5a94fecc5b6c909cf30fa22f25ded505`; the earlier
`26d643bfbdd0809cd9d589dd149191f3` token hashed the equivalent finalized timestamp
at UTC-05:00. Do not rerun earlier migrations or bypass the token guard.

The scope is fixed to finalized `Compliance(3).xlsx`, run
`d621b20f-109b-432e-b5c4-6739b80d02b1`, import history `10`. For each original row
the proposal requires successful imported-row/vendor-key ledgers, same-run Import
audit, exact frozen contractor/project identities, and matching persisted active
vendor/division relationship with that run/history provenance. Conflicting
accepted-mapping audits or later mapping changes exclude the row. It never uses
company-name similarity or treats unimported close-out choices as accepted.
Current policy links distinguish evidence types but are not required for resolved
division-only membership, consistent with prospective ordinary Import.

`scripts\preview-compliance3-ownership-correction.mjs` makes paginated **GET-only**
Supabase reads, mirrors the required evidence into local PGlite, and executes the
actual proposal SQL there. It rereads every prerequisite and refuses to publish if
anything changed. Pass an absolute local output directory; use the existing
`.env.local` server credentials internally (`node --env-file=.env.local`) and the
test environment's `NODE_PATH` for PGlite. It has no apply/RPC/network-write mode.
It generates a full JSON proposal, eligible-pair/exclusion/unchanged CSVs, and a
B&B before/after report, without exporting contacts or policy numbers.

After explicit separate execution approval, an active authorized administrator
must be attributed to the service-only `mycoi_correct_compliance3_ownership`
call with the reviewed proposal token. Under import/source and table locks it
recomputes proof/current ownership and refuses drift. A later accepted COMPLETE
snapshot blocks historical repair rather than resurrecting intentionally removed
ownership. Only missing MYCOI sources are added with the existing source helper;
already-MYCOI pairs are not updated. Inactive history, MANUAL and PROCORE remain.
Every addition receives ordinary source audit/activity and a detailed correction
audit: contractor/project, prior/result sources, MYCOI, original run/history,
actor/time, evidence IDs, and the earlier-Import-omission reason. Any write,
audit/activity or receipt failure rolls back the entire correction.
One fixed correction receipt makes an identical token retry a no-write replay;
a different token after successful application is rejected. This does not
unfinalize, reimport, alter retained insurance data, or accept COMPLETE.

`scripts\test-mycoi-project-ownership.mjs` also runs the isolated
`scripts\test-compliance3-ownership-correction.mjs` fixture: exact proof gates,
29/20/9 B&B-shaped comparison, all source overlaps, approved versus unexecuted Add,
exclusions, drift/authority/role guards, atomic failures, unrelated-data
preservation, and second-run idempotency. No shared correction is a smoke test.

#### Manual rollout order and correction execution gate

Checkpoint the complete validated work locally before any shared schema change.
Do not push/deploy or combine installation with correction execution.

1. In Supabase SQL Editor execute the entire
   `supabase\20261107_mycoi_import_project_ownership.sql` file, including its
   BEGIN/COMMIT. It requires the existing seven-argument `mycoi_apply_import`
   function and source helper from the applied ownership schema. It renames the
   old transaction and installs the prospective additive wrapper.
2. After success execute the entire
   `supabase\20261108_compliance3_ownership_correction.sql` file. It requires the
   existing ownership/Finalize tables, source helper, and audit infrastructure.
   It does not call or replace the 20261107 wrapper: that migration is independent,
   but installing prospective prevention first avoids leaving new imports with
   the old omission while the historical repair is prepared. This file creates
   definitions/permissions and an empty receipt table only; it does not call
   `mycoi_correct_compliance3_ownership` or change assignment data.
3. Stop for read-only post-migration validation. Verify installed functions/grants,
   the empty correction receipt table, retained finalized revision/history,
   unchanged assignments/myCOI records, and a fresh server proposal. Recheck the
   full approved evidence/token, not counts alone: 605 pairs / 225 contractors,
   524 MANUAL additions, 81 new MYCOI assignments, zero already-correct pairs,
   zero removals, 553 policy-linked / 52 division-only pairs. B&B must still have
   20 proposed MANUAL + MYCOI overlaps and nine untouched MANUAL assignments.
4. If anything differs, stop. If everything matches, report ready and stop for
   separate authorization of the actual one-transaction correction. Installing
   both migrations is not correction-execution authorization.

Neither migration is idempotent installation SQL: do not rerun an already
installed file. Supabase SQL Editor can definitively inspect installation markers
read-only with `to_regprocedure` for `public.mycoi_apply_import_transaction(uuid,integer,text,jsonb,jsonb,uuid,jsonb)`,
`public.mycoi_compliance3_ownership_proposal()`, and
`public.mycoi_correct_compliance3_ownership(uuid,text)`, plus `to_regclass` for
`public.mycoi_ownership_correction_receipts`. All four markers are absent before
installation and present afterward. API schema metadata is a useful corroboration
but can lag catalog changes; do not treat cached absence alone as definitive.

Isolated regressions: `scripts\test-mycoi-project-ownership.mjs`,
`scripts\test-dashboard-mycoi.mjs`, existing myCOI import/API/UI, custom-export and
tiered-sub relationship suites. Browser fixtures intercept database/API mutations;
they do not import into production, contact the NJ PWC worker, or send Email/SMS.

### myCOI working imports, Finalize and retention

**Pending migration:** `supabase\20261106_mycoi_import_finalization.sql` is local
and unapplied. It must be applied, following approval, before deploying this
application revision. It depends on the existing myCOI workflow and ownership
schema. Do not rerun the already-applied `20261104` or `20261105` migrations.
No shared migration, real import, contractor creation or deployment is part of
this implementation validation.

Current / Working Import shows open files prominently, newest upload first, with
20-row pagination. Every upload creates its own run; older unfinished files are
never silently replaced or aged out. Review and Finalize are compact actions.
The previous Leave Unmatched / Review Later action only cleared a staged choice;
it did not persist a unique defer/ignore decision and is removed.

**Finalize** means "finished working with this file." A fresh server-calculated
close-out dialog requires deliberate confirmation and explicitly warns:
"Unmatched companies will remain recorded in this import history. Finalizing
does not create or match them." Unresolved and ignored vendors do not block it.
Staged Adds are retained as decisions, not executed; Finalize never calls the
import/snapshot RPC or changes policies, contractors, mappings or project
ownership. **Accept COMPLETE Portfolio Snapshot** remains a separate red,
deliberately confirmed action; only it reconciles global MYCOI ownership, while
MANUAL and PROCORE ownership remain protected.

Close-out statistics cover the **whole source**, including imported/ignored rows,
not just the remaining preview: total vendors; source-vendor groups matched to
existing contractors; actual contractors created by this run's immutable MYCOI
provenance; unmatched vendors (including unexecuted Adds); staged Adds not created;
matched/unresolved source project/division mappings; and actual cumulative
imported policy IDs. Project counts are distinct source mapping groups, not
necessarily unique SubTracker projects. Contractor creation counts and matched
vendor-group counts have different units if source aliases exist.

Finalization atomically saves `finalized_at`, `finalized_by`, immutable close-out
statistics and a full-source preview/reference-label snapshot, increments the
revision, and writes an administration audit. Existing progress status
(Review/Partial/Complete) remains separate from the Finalized lifecycle state.
The API and database reject subsequent decision/import/COMPLETE mutations.
Historical review uses frozen details rather than today's mappings. Original
decisions/source and unresolved vendors remain available, read-only, until
approved artifact cleanup.

Import History is collapsed by default, paged at 20 compact finalized rows,
newest finalization first. It automatically excludes files older than **12 calendar
months from finalized_at**, not upload date. This visibility rule does not erase
audit/provenance metadata or downstream business records.

**Cleanup is service-only and deliberately unscheduled.** There is no browser
cleanup action, HTTP cleanup endpoint, cron job or enabled shared/production
physical deletion schedule. `mycoi_purge_import_artifacts` is an explicit,
transactional, audited, idempotent operation for finalized files beyond 12 months:

- Removed/redacted: parsed `source_rows`, `imported_rows` review bookkeeping,
  staged `decisions`, and the frozen `finalized_review` payload. Original workbook
  bytes were never persisted in a storage bucket; there is no stored file to
  delete. Generated `source_row_count` becomes zero after payload redaction;
  the original count survives in immutable `closeout.totalRows`.
- Retained: the import run row/ID, filename, uploader/finalizer, upload/import/
  finalization timestamps, revision, progress status, close-out statistics,
  actual import metrics, imported vendor keys/policy IDs, `import_history_id`,
  and cleanup timestamp/audit. `updated_at` records the cleanup update.
- Never deleted or modified: contractors, Contractor Contacts, current/historical
  policies, vendor/company/division mappings, insurance status/history, project
  relationships/ownership/snapshots, creation provenance, `import_history`,
  compliance history, administration audit or activity records.

The function locks the run/table and checks inbound FK dependencies on the
payload/generated columns before redaction; an unsafe dependency fails closed.
References to the retained run ID and import_history stay intact. It performs
no row deletion or cascading deletion. Audit failure rolls back the entire
operation. Future dependency/schema changes require renewed retention review;
no downstream record is disposable simply because its source file aged out.

Buttons reuse the existing workflow styles with Contractor Card action sizing:
28px height, 4px/8px padding, 6px radius, 12px type. Normal actions are blue;
secondary actions light-blue; ignored-source and COMPLETE ownership-removal
actions red; disabled controls remain distinct with keyboard focus and AA text
contrast.

Validation uses isolated route adapters, a real in-memory PostgreSQL migration/
transaction suite (`scripts\test-mycoi-project-ownership.mjs` invokes
`scripts\test-mycoi-lifecycle-db.mjs`), and an intercepted localhost browser suite
(`scripts\test-mycoi-import-ui.mjs`). No shared records are changed or cleanup
schedule enabled by these tests.

### Step 6F: Microsoft 365 Email through the shared Vercel OIDC identity

This supersedes Step 6D's Microsoft client-secret placeholder. Microsoft Email
no longer retrieves a Key Vault client secret or shows Configure/Replace secret
controls. ACS credential storage and SMS behavior are unchanged.
The existing OIDC assertion helper is shared by Key Vault and Microsoft Graph:
no second OIDC implementation, token file, client secret or certificate is added.
Use the same server `AZURE_KEY_VAULT_AUTH_MODE=vercel_oidc`, `AZURE_TENANT_ID` and
`AZURE_CLIENT_ID`. Saved Microsoft Tenant/Client IDs must match that deployment
identity; mismatch blocks testing/sending rather than using another application.
Email From/Reply-To and application IDs remain administrator-configurable.

Apply `supabase\20261102_microsoft_email_oidc_tests.sql` after Step 6E before
deploying Step 6F. Development has not applied it to production. It adds a
server-only, revision-bound authentication/test-state table and Settings Manage
RPCs, plus atomic reserve/finalize RPCs for deliberate manual Email sends. Test
messages and regular Compose messages/recipient snapshots use the existing
authoritative Communications tables. No tokens or credentials are stored. Any
saved settings revision change invalidates prior authentication/readiness.
Existing messages are not rewritten.

Administration -> Email -> Microsoft 365 presents distinct layers:

- Authentication: Microsoft Entra / Vercel OIDC; no stored client secret required.
- Authentication Status: Not Tested, Verified or Test Failed. Test Connection
  obtains only a short-lived Graph `.default` token through the shared assertion
  callback. It makes no Graph mailbox request, sends nothing, creates no Draft
  and persists only a sanitized category/status/time/actor. It does not test
  Exchange RBAC. Tokens remain ephemeral and server-only.
- Mailbox Authorization: Configured externally / Exchange RBAC, explicitly
  administrator-reported, not verified by SubTracker. Operators must configure
  Exchange scope for the saved sender and revisit scope when changing mailboxes.
  No Graph read/admin permission or scope expansion is requested by this code.
- Delivery: Not Tested until an explicit administrator test, then In Progress,
  Accepted by Graph, Test Failed or Outcome Unknown.
- Overall Connection: Not Verified until authentication succeeds, then Ready for
  Test Email; Verified only after an explicit test gets Graph HTTP 202.
  Verified means the configured send request was accepted, **not** that a
  recipient received/read it. No Delivered status is fabricated.

Send Test Email requires Settings Manage, saved enabled Microsoft Email with
matching Tenant/Client IDs and sender, and successful authentication for that
settings revision. The administrator must enter a recipient and explicitly
confirm a real Email. Graph always uses the saved sender, From Name and Reply-To;
the browser cannot supply an arbitrary mailbox. Plain-text test content is
fixed and appears identically in authoritative Communication snapshots.
Recipient receipt is never inferred from Graph acceptance.

The unique test request ID reserves a Sending Communication before dispatch;
replayed IDs cannot dispatch again. Concurrent in-progress tests are blocked,
including after settings changes and reauthentication.
Graph failures are sanitized and recorded; transport uncertainty is recorded as
Outcome Unknown with no automatic retry. A crash/finalization failure can leave
a Sending record: inspect Logs and the mailbox before any further manual action.

After a test Email is accepted by Graph, an administrator with Communications
Delivery Manage may deliberately send a saved outbound Email Draft. Compose
requires a saved Draft, current OIDC authentication and accepted test Email,
Email Enabled, and an explicit confirmation for each send. The server reserves
the Draft and uses its authoritative saved recipient snapshots; it uses only
the current configured From Email and Reply-To, never a browser-selected sender.
Graph HTTP 202 is logged as Sent / accepted for processing, not Delivered.
Definite failures and uncertain outcomes are recorded; uncertain sends are not
retried automatically, so inspect Logs and the mailbox before any further
manual action. Automated Email remains independently OFF; no queue, scheduled
or automatic compliance send is enabled. Email Enabled may deliberately be ON
while Automated Email remains OFF. These flows never toggle SMS flags, carrier
verification or contact preferences.

Validation: `node scripts\test-microsoft-email.mjs` exercises actual server
adapter/routes with synthetic identity/Graph/database boundaries only;
Communications SQL tests exercise the real migration and atomic lifecycle.
Browser regressions intercept all network calls and use a synthetic Graph-send
response to verify saved-Draft confirmation and Sent/not-Delivered history; they
never contact Microsoft Graph or submit a real test Email. No live provider
authentication, Email/SMS send, production migration, deployment or permission
change is performed during implementation.

### Vercel production OIDC -> Azure Key Vault

The existing server-only Key Vault provider supports explicit
`AZURE_KEY_VAULT_AUTH_MODE=vercel_oidc`. Official `@vercel/oidc` supplies
`getVercelOidcToken()` to Azure Identity's `ClientAssertionCredential` callback.
The callback obtains the current request's token when Azure needs an assertion;
no token is cached in application settings, written to a file, logged or returned.
The same SecretClient and credential get/set/status interface remain authoritative.

Configure these **server-only Production environment variables** in Vercel:

| Variable | Value |
| --- | --- |
| `SUBTRACKER_KEY_VAULT_ENABLED` | `true` |
| `AZURE_KEY_VAULT_URL` | `https://subtracker-keyvault.vault.azure.net` (confirm the vault URI in Azure) |
| `AZURE_KEY_VAULT_AUTH_MODE` | `vercel_oidc` |
| `AZURE_TENANT_ID` | Directory/Tenant ID for the server identity |
| `AZURE_CLIENT_ID` | Application/Client ID of SubTracker Server |

Do not prefix these with NEXT_PUBLIC. Vercel production does **not** need
AZURE_CLIENT_SECRET, certificate/token files, an ACS connection-string environment
variable, or any stored Azure authentication password. Enable Vercel OIDC token
availability with the **team issuer** in the project's OIDC settings. Vercel
provides/refreshes its runtime token; do not manually copy it into configuration.
The default audience is retained: no custom audience option and no
`api://AzureADTokenExchange` override.

For this installation, the provisioned Entra federated credential must match:
issuer `https://oidc.vercel.com/dobco`, subject
`owner:dobco:project:subtracker:environment:production`, audience
`https://vercel.com/dobco`. These deployment identifiers are documentation,
not application business logic. Entra validates the assertion. The server
identity needs vault RBAC secret get/set access and network reachability.
Preview/development deployments need their own deliberately provisioned federation;
the Production federation does not authorize them.

Official package `@vercel/oidc` is a runtime dependency. Deploy the build and
Production environment configuration together when authorized; this task does
not deploy or perform a real token exchange. Live identity/RBAC/network success
must be verified after deployment without exposing tokens or secret values.
Key Vault availability is not ACS connectivity or carrier approval. Configure/
Replace still accepts ACS credentials only through the protected Administration
endpoint; SMS/automation stay OFF unless deliberately enabled separately.
Test Connection and Send Test SMS remain disabled.

### Step 6E: ACS SMS configuration and verification

Administration -> Text Messaging retains ACS and future/alternative Twilio.
The ACS-only informational notice reads: "Azure Communication Services SMS retires
September 30, 2028." It does not disable configuration or alter message status.
SMS Sender Phone Number remains an installation setting; no production sender,
endpoint, resource, credential or carrier status is seeded.

`supabase\20261101_acs_sms_verification_configuration.sql` follows the Step 6D
migration. The operator confirmed it successfully applied to production during
the OIDC continuation. Do not reapply it; this authentication change needs no
additional migration and does not execute production SQL.
It adds only `sms_verification_status` to existing channel settings and a
Settings Manage/revision-protected writer wrapper. Existing settings audit
conventions record the changed field names. Status defaults to Not Recorded,
with Not Submitted, Submitted / Under Review, Approved and Rejected available.
These are administrator-recorded carrier/toll-free states, not live ACS results.
Save a changed sender before recording its status; changing the sender invalidates
the old status at the server boundary, including for older clients.

The connection panel shows the saved verification separately from unsaved edits.
Pending/rejected/unknown verification never appears Ready for Testing. A saved,
enabled ACS provider, E.164 sender, administrator-recorded approval and available
credential establish configuration readiness only, never Verified or production
readiness. No live SMS adapter, connection test or dispatch is implemented:
Test Connection and Send Test SMS remain disabled even with complete settings.
Future delivery must additionally enforce Settings Manage, real connection
verification, current carrier eligibility and existing recipient/consent rules.

Credentials still use the server-only Key Vault abstraction, never normal
settings or credential responses. No ACS page-load verification request is added.
Configure/Replace accepts a one-time password input submitted only to the
Settings Manage-protected credential endpoint. The input is cleared before the
request completes and is never populated with a stored credential. SMS Enabled
and Automated SMS Enabled may both remain OFF while credentials are Configured
and carrier verification is Submitted / Under Review (or Approved). Credential
storage and carrier status changes never enable either switch.

Credential entry requires operator-provisioned Key Vault access:
`SUBTRACKER_KEY_VAULT_ENABLED=true`, `AZURE_KEY_VAULT_URL`, and
`AZURE_KEY_VAULT_AUTH_MODE` with a server Entra identity. Environment mode uses
`AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and a securely provisioned client secret or
certificate; workload identity uses tenant/client IDs and a deployment-managed
`AZURE_FEDERATED_TOKEN_FILE`; managed identity requires a supported Azure host.
The identity needs secret get/set permission and network access to the vault.
Without these prerequisites the UI truthfully shows Unavailable and disables
credential entry; no database/browser/plaintext fallback is provided. Deployment
identity credentials and the ACS connection string must be configured through
their secure operator/application flows, never chat or tracked files.
Email, contacts/consent, authoritative Communications, Compose/Templates,
invitations and notification automation behavior are unchanged.

### Step 6D: Microsoft 365 / Office 365 Email foundation

Historical foundation notes below are superseded by the active Step 6F
implementation at the top of this file, including its OIDC authentication,
Graph test/send behavior and migration requirement.

Administration -> Email recognizes `microsoft_365` (Microsoft 365 / Office 365)
and `azure_communication_services` (ACS). SMS choices remain ACS and future
Twilio; Microsoft 365 is rejected for SMS in API, credential and database paths.
Provider switching uses the same authoritative Communications, snapshots,
permissions and Logs. It does not rewrite existing Draft/sent provider or sender
snapshots, reset notification master flags or change invitation delivery.

Apply `supabase\20261031_microsoft_365_email_foundation.sql` after the preceding
Communications migrations, including Steps 6A/6C. At the Step 6 checkpoint,
read-only production REST schema inspection confirmed the expected objects from
all three Step 6 migrations (20261029, 20261030, 20261031). This verifies exposed
schema signatures, not a migration execution ledger; development did not apply
production SQL. It adds nullable non-secret installation
`microsoft_tenant_id` and `microsoft_client_id` fields and an Email-only provider
option. Tenant/client IDs accept Entra UUIDs or blank during configuration.
The service-only Settings Manage writer keeps revision checks and preserves
hidden provider-specific configuration when switching providers. Existing
sender/Reply-To fields remain shared installation Email configuration.

The initial Step 6D foundation added the Email-only Microsoft provider and
configurable Entra Tenant/Client ID fields through
`supabase\20261031_microsoft_365_email_foundation.sql`. Its original credential
and adapter description is superseded by Step 6F above: production Microsoft
Email uses the shared Vercel OIDC identity, has no stored Microsoft client
secret, and supports authentication-only Test Connection and deliberate Graph
email sends. Do not follow older Step 6D credential instructions.

Application Email Provider invitations remain provider-independent and may
eventually use whichever Email provider is selected. Current Supabase Auth
invitation/re-invite behavior is unchanged. Compose/Templates work without
Microsoft or Azure infrastructure. No reminder scan, generated communication,
queue, Email or SMS transmission is introduced.

The existing synthetic Communications API/database/UI suites cover Microsoft
configuration, Email-only validation, permission/revision checks, independent
vault references, sanitized failures, server adapter preparation, readiness
gates and unchanged historical snapshots. No live Microsoft, Graph, ACS,
Twilio or Key Vault credentials/calls are used.

### Step 6C: manual Draft composition, preview, and templates

Apply the new forward-only
`supabase\20261030_communication_templates_compose.sql` **after** the Step 5
migrations and `20261029_notification_configuration.sql`. Its expected production
schema objects were confirmed read-only at the Step 6 checkpoint; development
did not execute production SQL. It adds a server-only template
table, optional template references on existing Communications and reminder
rules, and guarded wrappers around the established atomic mutation functions.
Historical migrations and contact tables are unchanged. No templates are seeded,
no messages are generated, and automation master settings are not reset.

Administration -> Logs -> Communication Logs now provides **New Message** for
Communications Content Add and **Edit Draft** / direct Draft ID lookup for
Content Edit. These permissions do not imply Summary View, Content View, or
Delivery View. The editor-only read endpoint exposes only manual outbound
Drafts, never Sent/non-Draft records. Existing Content/Delivery detail readers
retain their independent permission checks.

Compose supports Email, SMS, or both; choose one/multiple contractors and their
contacts, one/multiple Dobco Contacts, related contractors for internal alerts,
and optional projects/compliance context. Existing source permissions remain:
Contractors View for contractor contacts/relationships, Projects View for
projects, Compliance View for compliance context, Settings View for Dobco
Contacts. Dobco Contacts never require an account/user link. Source endpoints
return minimal explicit columns, not contact notes, consent notes or user
identity fields; paged directory reads are fully collected before Select All.

Active contact, channel destination and channel receive preference are required
for selection. SMS additionally requires recorded consent. Select All Eligible
Dobco Contacts evaluates the chosen channel, never silently includes inactive
contacts, and explicitly rejects more than 100 recipients. Contractor receive
preferences are the existing Receive Compliance Email/SMS flags; internal
preferences are Receive Internal Email/SMS. Database mutation guards recheck
live eligibility and exact snapshots for newly selected contacts so a client
cannot forge a destination/name or bypass consent. Future sending must recheck
eligibility again; a frozen Draft snapshot is not delivery authorization.

**Preview -> Save Draft** is manual and cannot send. Each new recipient/channel
gets a separate existing authoritative Communication, allowing exact per-person
template resolution and separate Email/SMS text without a second history
system. Preview shows destinations, relationships, subject where applicable,
exact editable final plain text, intended provider and sender. Every save is
explicit and individually reports its authoritative ID. A failed/uncertain save
is not automatically retried; check Communication Logs before composing again.
No batch atomicity or idempotent replay is claimed.

Draft recipient snapshots do not refresh when a contact changes. Edit retains
those values and the existing sender/provider snapshot for the same channel.
The explicit reselect/refresh control loads current contacts and requires a new
eligible selection. Revision checks and existing Draft/manual/outbound-only
database restrictions remain authoritative. Unsent Drafts still appear as
Draft in Communication Logs but are excluded **before pagination** from the
operational Contractor Activity Log; Activity and Follow-Up composition is
otherwise unchanged.

Administration -> Templates supports add/edit/activate/deactivate with Settings
Manage, Settings View for administration reads, revision checks and existing
administration audit conventions. There is no permanent-delete workflow or
delete grant. Template wording, names, channels and categories are configuration,
not production constants; no company-specific wording is seeded. Templates are
plain text (not HTML or executable code). Applying a template copies resolved
text into the Draft; later template edits do not rewrite stored message content.
Referenced template channels cannot change; deactivation preserves history and
existing references while excluding the template from new selections.

Supported literal merge fields are listed in the template editor. Contact data
has a single `contact_name`: first/last names are deliberately not guessed.
Contractor name comes from authoritative `company_name`; projects use existing
project number/name; optional compliance fields use the existing
`contractor_compliance_status` view without new status/expiration calculations.
Organization/Application names reuse saved installation configuration.
Missing/ambiguous context leaves the exact placeholder and a visible unresolved
warning. Manual users can edit final preview text before saving. No fabricated
names, dates, compliance statuses or days-until-expiration are supplied.
Unresolved Drafts may be saved as unfinished work but are not ready for future
sending. Future automated use must reject unresolved or malformed fields.

Reminder configuration now has separate Email/SMS template foreign keys with
channel validation; the legacy optional free-text reference is preserved.
Inactive template references remain visible when already saved. These are
configuration references only: no expiration scans, reminder rendering,
automatic Drafts, queue, workers or sending. Channel/master safety gates remain.

No Azure infrastructure is needed for Draft/template workflows. Existing Key
Vault unavailable state and disabled ACS Test/Send controls remain truthful.
Twilio remains Connector Not Implemented. Supabase invitations are unchanged.

Validation: `scripts\test-communications.mjs` covers permissions/source
projections/merges/eligibility/API failures; `scripts\test-communications-db.mjs`
adds isolated Step 6C migration, lifecycle, references, consent and snapshot
tests. `scripts\test-communication-compose-ui.mjs` runs intercepted localhost
multi-channel compose/preview/save/edit/template scenarios. The existing
Notifications UI suite also verifies channel-specific template persistence.
All fixtures are synthetic; provider/queue/invitation calls are blocked.

### Step 6B: Azure Key Vault credential boundary (infrastructure gated)

ACS Email and SMS credentials use the same server-only provider on every host:
`src\lib\server-provider-credentials.ts`. Its get/set/status operations use official
Azure Identity and Key Vault Secrets libraries. Stable secret names are
`subtracker-acs-email` and `subtracker-acs-sms`; provision a separate vault for
each installation/environment to prevent cross-installation replacement.
Replacing a connection creates a new vault secret version. No secret is stored
in Supabase, application logs, audit payloads, browser storage, or settings.
Only the transient password input and authenticated HTTPS submission carry
the entered value; the field is cleared before awaiting the save response.
Saved values are never returned to the browser.

Required **server-only infrastructure**, not configured by this change:

- Node.js 22 or newer, as required by the installed Azure SDK dependencies.
- An Azure Key Vault URL in `AZURE_KEY_VAULT_URL` (HTTPS public Azure vault).
- `AZURE_KEY_VAULT_AUTH_MODE`: `vercel_oidc`, `environment`, `workload_identity`, or
  `managed_identity`. No developer-login credential fallback is used.
- For `environment`, provision an Entra application/service principal with
  `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, and `AZURE_CLIENT_SECRET` (or the
  certificate configuration supported by Azure EnvironmentCredential).
  This mode is for separately provisioned server identities, not Vercel production;
  never use `NEXT_PUBLIC` variables for identity credentials.
- For `workload_identity`, provision federation and the Azure SDK's
  `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_FEDERATED_TOKEN_FILE`.
  The deployment must supply and refresh that token file; this change does not
  use Vercel runtime tokens. Vercel production uses `vercel_oidc` instead.
- For `managed_identity`, provision an Azure-hosted server identity; optional
  `AZURE_CLIENT_ID` selects a user-assigned identity. A Windows machine outside
  Azure must use a separately provisioned supported identity, not assume a
  managed identity exists.
- Grant the server identity secret get/set access to the two named secrets,
  with least-privilege vault RBAC/access policy and appropriate network access.
  Enable vault soft delete/purge protection and review retained secret versions.
- After infrastructure/access is verified, explicitly set
  `SUBTRACKER_KEY_VAULT_ENABLED=true`. Keep it unset until provisioned. The same
  Administration interface applies to Vercel and in-house deployments.

`GET /api/admin/communication-settings/:channel/credential` requires Settings
View and returns only a configured boolean. `PUT` requires Settings Manage and
a saved ACS provider; it accepts only `{ credential }` and returns only status.
Both use no-store responses and sanitized errors. A missing secret is Not
Configured; missing infrastructure or denied vault access is explicitly
Unavailable, never a misleading successful status. Failed replacement does not
delete the prior version. Hosting/APM request-body capture must be disabled for
this secret endpoint; do not enable Azure SDK HTTP body logging.

No vault/identity access has been supplied or live-tested. Consequently
Configure/Replace is unavailable without a successful vault status read.
ACS connection testing and test sending are deliberately **not implemented**
under the infrastructure stop condition; controls remain disabled even after a
credential is stored. A stored credential is never labeled Verified. Future
test adapters must persist non-secret test status/time and authoritative
Communication/sender/recipient snapshots before controlled sending, and must
never infer Delivered from provider acceptance. Twilio remains Not Implemented.
No automation, reminder generation, or master-toggle changes occur here.

`node scripts\test-communications.mjs` tests real authorization and credential
operations using synthetic Azure adapters only; it cannot contact Key Vault or
ACS. The intercepted Communications UI regression verifies unavailable controls.

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open the URL configured by `APP_URL` with your browser to see the result.

### Restarting the local environment on Windows

After a server reboot, double-click [Start SubTracker.cmd](./Start%20SubTracker.cmd).
It starts the repository's `npm run dev` host and verifies the SubTracker page
title at `http://localhost:3000` before checking and starting the existing NJ
PWC and NJ BRC worker scripts in separate titled PowerShell windows. If the
host does not become ready, neither worker is started. Existing worker
processes are left running.

During the BRC step only (after host readiness and the PWC check), the coordinator
inspects `worker\nj-brc\worker.lock`. A verified live BRC Node process keeps its
lock and is reported RUNNING. A dead PID, positively identified unrelated reused
PID, or invalid JSON/PID allows removal of **only that lock file**, followed by
the existing BRC startup script. Before removal, all visible Node processes are
checked for another possible BRC owner. Unreadable process information, ambiguous
relative `worker.js` identity, inconsistent live ownership, or lock access errors
retain the lock and explicitly block BRC startup. Absolute BRC entry-point paths
and the launcher's absolute startup-script parent identify the BRC worker;
a PID plus the generic name `worker.js` alone is not sufficient.

The coordinator protects the inspected file against writes/replacement and
marks that same open file for deletion only after verification. It does not
kill processes or change queued work. The BRC worker remains the sole authority
for exclusive lock acquisition and owner-token release; its standalone startup
still refuses existing locks. Recovery does not run during PWC checks or host
failure, and does not alter the worker's queue/business logic.

Use the same normal Windows account for local startup rather than alternating
between elevated and non-elevated hosts. An elevated host can leave generated
`.next` logs/cache writable only by Administrators, causing `EPERM` or Turbopack
access-denied errors on the next normal startup. The launcher checks generated
output write access before opening a new host and never deletes caches or
changes permissions automatically. If a repair is needed, an administrator
should grant that startup account Modify access only to the generated `.next`
directory and its descendants; application files and secrets do not need changed
permissions.

An occupied port 3000 is allowed time to serve SubTracker instead of starting a
competing host. If Windows hides an existing Node process's command line (for
example, an elevated process viewed from a normal shell), worker startup fails
explicitly rather than risking duplicate workers. Stop those existing components
in their own windows before switching to normal-user startup. The launcher does
not terminate them. Safe isolated regression checks run with
`powershell -NoProfile -ExecutionPolicy Bypass -File scripts\test-start-subtracker.ps1`;
they do not start hosts/workers or contact Supabase.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## COI / myCOI Insurance - Step 1

The contractor card's **COI / myCOI Insurance** section is read-only. It shows
separate myCOI vendor contacts, project-specific imported status, policies, and
source/timestamp details. Empty contacts are omitted. Raw division names and
superseded records remain available under **myCOI Details / History**; the
compact display uses the existing SubTracker project number/name.
**Legacy / Manual Insurance** and existing Company History retain legacy values.
Legacy dashboard, compliance, follow-up, export, and general workbook-import
behavior is unchanged. Imported status does not replace legacy calculations.

Apply `supabase\20261021_mycoi_foundation.sql` after the existing schema and
user-management migrations, before deploying the card change. This additive
migration does not update, relabel, backfill, or delete existing data. It adds:

- `mycoi_vendor_mappings`: exact source vendor names and separate email/phone,
  contractor references, import provenance, and unique active trimmed/case-folded
  vendor-name keys. Multiple vendor aliases may reference one contractor.
- `mycoi_division_mappings`: exact division names, generated leading-number
  hints, and nullable references to existing projects. Multiple naming
  variations may reference one project. NULL means unresolved; never infer
  the project relationship from the hint alone.
- `mycoi_contractor_divisions`: vendor/division-specific compliance status,
  provenance, and current/historical state, without changing project assignments.
- `mycoi_policies`: policy line/number, nullable expiration and source-supplied
  expired flag, provenance, and current/historical state. No issue/effective
  date is manufactured. Complete current policy identities are unique by
  contractor, whitespace-normalized/case-folded line, trimmed/case-folded
  number, and expiration. Missing identity values require review, not
  type-only deduplication. Multiple legitimate policies per line are allowed.
- `mycoi_policy_divisions`: many-to-many policy/division relationships,
  constrained to the same vendor mapping.

All new tables use existing insurance View/Add/Edit permissions and RLS through
`public.user_has_module_permission(text, text) RETURNS boolean`.
No generic audit triggers are installed: production does not provide the
repository's `audit_application_change` function. Existing server actions write
`administration_audit_log` through `writeAdministrationAudit`; the existing
workbook importer separately writes `import_history`. Step 2 must use those
application-level patterns for import/mapping audit events and history, with
explicit error handling. No myCOI audit-write workflow exists in Step 1, and
direct table writes do not automatically create audit entries. The specialized
NJ PWC audit helper is not used.
Authenticated hard deletes are disabled: retire mappings with `active=false`; supersede imported status/policy
rows with `active=false,is_current=false` before inserting their replacements.
Future import execution must preserve old policy/status values, use transactions,
record source references, and retain raw mappings used by historical rows.
Company Name remains authoritative in SubTracker under the accepted NJ PWC
workflow; myCOI must never update it or general company contact fields.
Mapping review controls are not on the contractor card.

Step 2 extends the existing Import / Export area, as documented below,
for the exact headings **Division Name**, **Vendor Name**, **Vendor Email**,
**Vendor Phone**, **Compliance Status**, and **Policy Expiration Dates**.
No myCOI parser, upload, mapping review, exception workflow, or import execution
was included in Step 1. The existing general Insurance template remains legacy,
not a myCOI import.

Validation uses synthetic data only:
`node scripts\test-mycoi-db.mjs`,
`node scripts\test-mycoi-service.mjs`, and
`TEST_APP_URL` with `node scripts\test-mycoi-ui.mjs` against an isolated localhost
preview. The UI test intercepts database/auth requests and blocks mutations.
PGlite and Playwright must be available, like the existing database/UI tests.
The migration is not automatically applied to a live database.

## COI / myCOI Insurance - Step 2

**Import / Export > myCOI Insurance Import** is a dedicated, manual workflow;
the contractor card remains read-only. Upload a values-only XLSX (one worksheet)
or CSV with exactly the six headings above, once each, in any order. Limits:
3 MB upload, 5,000 source rows, 4 MB expanded review JSON. Unknown/missing/extra
headings, nontext values, formulas, and error cells are rejected explicitly.
Source strings are preserved, including punctuation, whitespace and HTML
entities. The real source workbook is ignored by Git; fixtures in tests are synthetic.

### Observed policy serialization

The supplied local report was inspected read-only: 1,099 data rows, all 1,099
policy cells strings, 120 blank cells, 979 populated cells, 4,250 policy entries,
and no populated policy cells containing valid JSON. A synthetic equivalent:

```text
policyNumber: SYN-1 (AZ, MA); expirationDate: 06/01/2027; isExpired: false; policyLines: General Liability, Rigger's Liability, policyNumber: SYN-2 &amp;; expirationDate: 06/01/2025; isExpired: true; policyLines: General Liability
```

Only comma + optional whitespace + `policyNumber:` starts another entry.
Fields occur in the exact observed semicolon-delimited order. Commas inside
policy numbers are preserved. `policyLines` is a comma-separated scalar list,
not an array; split it only after recognizing the complete policy entry.
Policy numbers containing literal `&amp;` remain literal (not HTML-decoded).
Dates must be real `MM/DD/YYYY` calendar dates and become SQL `date` values;
expired flags must be literal lowercase `true`/`false`. Apostrophes in coverage
names are valid. Blank cells contain no policies; they never erase stored data.
JSON/array syntax, literal null, malformed/truncated entries, ambiguous fragments,
and invalid dates/flags require review, without evaluation or guessed repairs.
Every staged row retains all six exact source strings and its original row
number for reviewing unsupported variants. No issue/effective date is created.

### Review, persistence and execution

- Vendors group by space-trimmed, case-folded exact source name, matching the
  foundation's generated PostgreSQL keys (raw tabs are not silently discarded). Active saved mappings
  are reused; otherwise punctuation-normalized name suggestions show their
  reason, but require the solid **Accept Match** button. Case-insensitive exact
  names take priority over punctuation-normalized suggestions and show **Exact Name Match**;
  ambiguous exact names require contractor selection. Contractor choices sort by
  case-insensitive Company Name, then ID; project choices sort naturally by Project
  Number, then Project Name and ID. Neither ordering changes the stored names.
  **Choose Different
  Contractor** selects an existing contractor without accepting it; **Accept
  Match** stages that selection. **Leave Unmatched** keeps the vendor unresolved
  without blocking ready vendors. No fuzzy auto-acceptance or contractor creation.
- Divisions retain their full raw name; a leading project number automatically
  stages a project only when exactly one existing `project_number` matches
  exactly. If no exact candidate exists, exactly five leading digits may match
  the unique `YY-NNN` equivalent (`22002` to `22-002`). No project-name similarity,
  numeric coercion or broader punctuation normalization is used. Duplicate exact
  candidates block fallback. Saved active mappings take precedence and are reused. Unknown,
  missing or ambiguous numbers require explicit review. No master renames,
  new projects, contractor assignments, or automatic contractor creation.
- Contacts remain on vendor mappings only. Nonblank useful values can update
  them; blanks preserve them. Placeholder email (including
  `VendorAsAgent@mycoitracking.com`), conflicting contacts and malformed phone
  values require choosing an exact safe source value or retaining existing
  contacts. Phone strings are not split, repaired, or reformatted.
- Preview shows row/vendor/division/policy/contact/change counts, Ready to
  Import, Vendor Review Required, Project Review Required and Policy Parse
  Errors, plus explicit contact/source issues. Edit mappings, fix a source
  value in a replacement report, leave unresolved, or explicitly ignore a
  source record with its raw context. Ignored rows can be restored before
  execution. Review actions automatically save staged decisions and refresh the
  server preview. Each vendor shows Matched/Ready to Import and its remaining
  project, contact, policy or source blockers. No manual mark-ready step is needed.
  Import Ready Vendors shows the ready-vendor count and is disabled at zero.
  Failed saves remain explicit and prevent import until retried or reloaded.
  Buttons and badges use a local CSS module with explicit colors, spacing,
  font weight, hover/focus and disabled states. Primary actions are solid blue,
  alternate-selection controls slate, and neutral actions filled light gray.
  Vendor/project matching actions share an equal-height horizontal flex row
  with consistent gaps, wrapping only when the available width cannot fit them.
  Vendor actions appear in the card header beside the identity/contact summary,
  before blockers, projects and insurance. Accepted staged matches show compact
  confirmation and Change Contractor; saved mappings retain their read-only confirmation.
  Automatically matched projects show compact green confirmations without
  review buttons; their permanent mappings are saved only by import execution.
  Every unresolved division is shown directly inside its vendor card with the
  full source division, detected number and existing-project suggestions.
  Choosing another project is local selection only; Accept Project Match is
  required to stage it. Accepted divisions collapse to confirmed project lines.
  Browser regression tests assert computed colors, AA text contrast and visible
  keyboard focus, not just utility-class presence.
  Per-source-row insurance tables show the existing parser's policy lines,
  numbers, expiration dates and Current/Expired source flags, even before
  mappings are accepted. The preview exposes those already-computed parser
  results; the UI does not reparse raw strings. Complete original rows and
  parser errors remain in collapsed Source Details disclosures. Parse failures
  are prominent outside the disclosure and still block readiness as before.
- A vendor is ready only when all its nonignored rows are safe. Import Ready
  Vendors commits just ready vendors; other vendors remain durable exceptions.
  Resume an earlier run from myCOI Import History. No supported workflow silently
  discards exceptions. Mapping acceptance becomes permanent on execution.
- Policies aggregate across every eligible vendor row, not just its first row.
  Multiple numbers per line, multiple lines per policy and multiple divisions
  are supported. Identity is vendor mapping + normalized line + normalized
  number + real expiration. Exact repeats share one policy and retain their
  division links. Distinct expirations are retained when explicitly reported.
  Same-number/line replacements absent from the new report become historical;
  flag/status changes retain the old values. Missing coverage never causes a
  blanket deletion. Nonexpired policies sort first; source flags are preserved.
- Status remains vendor + division-specific, using existing compact project
  names on the card; no contractor-level compliance status is derived.

### Migration, audit and permissions

Apply `supabase\20261022_mycoi_import_workflow.sql` after the deployed
`20261021_mycoi_foundation.sql`, before deploying Step 2 code. It creates
`mycoi_import_runs` (raw rows, decisions, revision, actual cumulative metrics,
imported row/vendor/policy identities, actor, timestamps and import-history FK).
It adds no columns to existing tables and migrates/deletes no legacy data.
One blocking Step 1 edge case is corrected: current policy uniqueness now
uses **vendor_mapping_id**, not contractor_id. The composite policy/division
FKs require vendor ownership, so contractor-wide uniqueness could not represent
two source aliases sharing a contractor without inventing vendor statuses.
Only that partial unique index is replaced; the five foundation tables and all
their constraints/FKs/RLS remain. Multiple vendor aliases safely retain their
own source/project associations.

The migration adds service-only `mycoi_import_reference()` and
`mycoi_apply_import(uuid,integer,text,jsonb,jsonb,uuid)` RPCs. The server
authenticates the active user and requires imports/insurance/contractors/projects
View plus imports/insurance Add and Edit for changes (existing system-admin
override). SQL rechecks the actor's active status and permissions. Authenticated
staging reads require imports and insurance View; staging mutation/deletion and
both RPCs are denied to ordinary authenticated/anonymous clients. No foundation
RLS is weakened. Service-role access is server-only.

The server recomputes plans and actor-labelled application audit payloads;
it never trusts client mutation plans. Atomic execution uses a per-run row
lock, advisory importer lock, revision and reference snapshot checks. Data,
`import_history`, stored counts and `administration_audit_log` events commit
together or all roll back. Audit actions are `MYCOI_MAPPINGS_ACCEPTED` and
`MYCOI_IMPORT_APPLIED`, using the existing application audit fields. The RPC
inserts the application-generated events transactionally rather than calling
the standalone nontransactional `writeAdministrationAudit` wrapper.
No generic audit triggers, invented audit function, or NJ PWC audit helper.

History shows original source row count, last actual import time (Not imported
for staging only), distinct imported vendor keys/policy IDs, actual meaningful
changes, unresolved source-row count and stored status. Counts reflect the
last applied execution, not staged decisions. Timestamp/provenance refreshes
are not counted as changes. Ignored counts/raw decisions remain stored;
`import_history.notes` also records actual metrics and the run reference.
Reimporting an identical report adds an intentional import-history run, but no
duplicate current mappings/policies or artificial change count.

### Deployment and manual acceptance

1. Back up production; apply only the Step 2 SQL in Supabase. Do not rerun the
   already-applied foundation migration. Verify the new table/RPC permissions.
2. Commit/review/push the application, migration, tests and docs when authorized;
   allow the normal Vercel production deployment. No worker restart is needed.
3. Confirm existing contractor names, ordinary contacts, project names/numbers,
   legacy insurance/history and compliance values are unchanged.
4. Upload the real report in Import / Export; verify the six headers, 1,099 rows,
   4,250 parsed policy entries and zero policy syntax errors for the inspected
   report. Review actual vendor/division matches and contact exceptions before
   accepting anything. Parsed source entries and unique policy-line identities
   are different metrics and need not match.
5. Accept a known vendor/project, retain useful contacts when placeholders are
   present, import only ready vendors, and verify unresolved vendors survive
   reload/resume. Check history, import_history and administration audit events.
6. Verify multiple policies/lines, expired history, ISO expiry dates and compact
   project-specific statuses on that contractor's read-only card. Reimport the
   same report: reuse mappings, verify zero meaningful changes and no duplicates.
7. Verify blank contacts retain prior values, a new expiration retains history,
   and an imports/insurance viewer cannot upload, save review or execute imports.
8. Exercise the existing general import/export templates and contractor workflows.

Run `node scripts\test-mycoi-import.mjs` (isolated PGlite), and
`node scripts\test-mycoi-import-api.mjs` (real handlers with isolated adapters).
With an isolated localhost production preview, set `TEST_APP_URL` and run
`node scripts\test-mycoi-import-ui.mjs` and `node scripts\test-mycoi-ui.mjs`.
Browser tests intercept external requests and writes; no production mutations.
The parser test optionally reads the supplied local workbook and verifies its
SHA256 is unchanged without printing source values. No real workbook is committed.
No 90/60/30 reminders, schedules, mailbox/watchers or worker jobs are added.

The contractor COI / myCOI panel groups current policies by their existing mapped
project relationships. Shared policies appear under each linked project; unassigned
current policies remain in Other / Unassigned Insurance. Attention-required projects
expand by default; Compliant Finalized projects without expired source policies collapse.
Raw divisions, provenance and available superseded records are shown only in the
collapsed myCOI Import History subsection of Company History. No new history is inferred.

## Dashboard Custom Export

The Dashboard **Export** button opens Custom Export. Choose the current
Dashboard results (the current card and search), or all accessible contractors,
including inactive contractors. Select fields and download Excel or CSV.
Exports have one row per contractor. Dates are `YYYY-MM-DD`; repeated project
names and numbers are semicolon-separated. Project assignments and tiered-sub
relationships include active relationships only.

Compliance numbers, dates, and statuses use active, current compliance records
and active compliance types, never synced records or contractor master
registration numbers. Conflicting active/current records do not block export:
the affected compliance fields are blank, and the default-selected **Data Warning**
field in **Data Quality** describes each conflict, separated by semicolons.
The completion message counts affected contractors, not individual conflicts.
When Data Warning is deselected, a warning and explicit download confirmation
are shown before downloading a file that omits the warnings. The dialog stays
open after download to show the completion message. Latest follow-up uses follow-up date
descending, then creation date descending, matching the contractor detail page.

All retrieval uses the signed-in Supabase client and Row Level Security.
Additional row data is loaded only when Export is confirmed; the dialog loads
only an exact contractor count on opening. Active/current compliance is checked
on every export, even when compliance fields are deselected, so warnings are
not silently missed. Closing aborts pending requests.
Excel uses one `Contractors` worksheet, text-preserving cells, and bounded
column widths. CSV includes a UTF-8 BOM and protects formula-like text.
Header freezing is not supported by the installed SheetJS export API.

DBA, EIN, Website, insurance carriers/policy numbers, Automobile/Umbrella
coverage, and a next follow-up date are omitted because they are not available
in the verified contractor/export models. Stable field IDs and the export
configuration support future presets; no templates or schema changes are
implemented.

Run the isolated export tests with `node scripts\test-custom-export.mjs`.
These tests use synthetic data and do not access Supabase.

## Saved Export Templates

Apply `supabase\20261008_saved_export_templates.sql` after the existing user
management migrations. It creates template storage, RLS, personal preferences,
and two protected system templates: **Contractor Master Export** (26 fields,
Contractors category) and **Insurance Expiration Export** (10 fields, Insurance
category). Both default to Excel, All Contractors, and company-name order.
No existing contractor, compliance, insurance, or import records are changed.

Manage templates in the **Saved Export Templates** section of Import / Export.
Create, edit, duplicate, and delete use the existing imports Add/Edit/Delete
permissions; ownership is also enforced by RLS. System templates can only be
duplicated. Only administrators may publish shared templates. Category organizes
templates (Contractors, Compliance, Insurance, Projects, Executive, Personal);
it does not grant access. Personal category is independent of private visibility.
Favorites and the single default template are per user.

Dashboard Export lists templates grouped/filterable by category and offers
**Run**, **Review settings**, and **Create Custom Export**. Reviewing changes
settings for that run only; save permanent changes in Import / Export.
Current Dashboard Results uses the current visible IDs, never saved IDs.
All Contractors ignores Dashboard filters. Additional filters narrow the export
scope only: status/vendor equality, case-insensitive state equality, and
case-insensitive city/name contains, combined with AND.
Sorting supports company name, Sage ERP ID, city, state, and ZIP; contractor ID
breaks ties. Column order is saved with stable field IDs, independent of labels.
Invalid/retired fields or unsupported versions require explicit review/repair
before execution; they are never silently omitted.

New templates default-select Data Warning. Deliberate removal is preserved, and
the pre-download warning confirmation remains in place. Compliance stays
active/current-authoritative, ambiguous fields stay blank, and one contractor's
conflict does not block other rows. Templates do not elevate source-data access.
A missing migration shows an explicit loading error while ad hoc export remains
available.

Run `node scripts\test-custom-export.mjs` and
`node scripts\test-export-templates.mjs` for synthetic unit tests.
Run `supabase\tests\saved_export_templates.sql` only against an isolated test
database with the migration installed; its synthetic fixtures are rolled back.

## Contractor Taxpayer ID

Contractor master records store Taxpayer ID (FEIN) in nullable text
`federal_tax_id`, separately from `nj_brc_number` (Business Entity ID) and
`brc_name_control`. Apply `supabase\20261009_contractor_federal_tax_id.sql`
before deploying the FEIN forms/imports/exports. It performs no backfill.
The contractor import header is `Taxpayer ID (FEIN)` in the Contractors
worksheet, immediately after `BRC Name Control` and before `Sage ERP ID`.
The generated workbook formats the entire FEIN column as Excel Text. Values
such as `001234567` and `12-3456789` are imported as entered; do not append the
NJ BRC worker's three lookup zeros in the workbook. The column is optional,
older workbooks without it import normally, and blank cells preserve existing
FEIN values.
Regenerate the published workbook with
`node scripts\generate-import-template.js`; the output is
`public\SubTracker_Import_Template.xlsx`, served by the Import / Export page.
Contractor master exports include FEIN; custom exports offer it as an optional,
not default-selected field. Handle these exports as sensitive business data.
Existing contractor audit triggers include the field in their changed-field
tracking. FEIN is not used for duplicate matching, compliance status,
expiration, or reminders, and is not sent to workers by this change.

Validate with `node --test scripts\test-contractor-fein.mjs` (requires PGlite
through `PGLITE_MODULE` or the module path). The tests use an isolated database
and the existing audit trigger definition. For mocked browser save/reopen tests,
run `scripts\test-contractor-fein-ui.mjs` with a localhost `TEST_APP_URL` and
Playwright on the module path or through `PLAYWRIGHT_MODULE`; no live writes occur.

## NJ BRC Worker: Approved Mapping and Deployment Gates

Target: https://www1.state.nj.us/TYTR_BRC/jsp/BRCLoginJsp.jsp

| SubTracker field | Database field | NJ BRC website field |
| --- | --- | --- |
| NJ BRC # | `nj_brc_number` | Business Entity ID |
| BRC Name Control | `brc_name_control` | Name Control |
| Taxpayer ID (FEIN) | `federal_tax_id` | Taxpayer ID |

These are three distinct identifiers. Neither FEIN nor a separately returned
certificate number may replace Business Entity ID or Name Control.

Primary NJ BRC search inputs are Business Entity ID (NJ BRC #), Name Control,
and Taxpayer ID (FEIN), using the source-supported lookup path described below.
NJ BRC # is not the Certificate Number. The state-returned Certificate Number
is a separate output, stored as the Compliance Record Registration Number only
after approval. Never substitute one identifier for the other in lookup inputs,
result staging, review comparisons, or approved write-through.

The future worker must use one dedicated helper,
`normalizeFederalTaxIdForNjBrcLookup()`, as the only location for FEIN
transformation. At website submission time only, remove formatting to obtain
digits, preserve leading zeros using string/text handling (never numeric
conversion), and append exactly three zeros. Validate that the normalized
base FEIN has nine digits before submission; invalid inputs must produce an
explicit input error, not a guessed identifier.

Queued requests snapshot the lookup submission value using that same
worker-owned helper during request preparation; the worker revalidates the
snapshot before submission. This exception is limited to operational request
storage, never contractor master storage, imports, exports, or calculations.

| Stored FEIN | Normalized base | Submitted Taxpayer ID |
| --- | --- | --- |
| `12-3456789` | `123456789` | `123456789000` |
| `001234567` | `001234567` | `001234567000` |
| `00-1234567` | `001234567` | `001234567000` |

Never save the transformed value to `federal_tax_id` or update contractor
records with it. Do not change imports, exports, compliance calculations,
reminders, NJ BRC #, or BRC Name Control. Keep identifiers out of operational
logs and use the transformed value only for submission to the official site.

NJ BRC is non-expiring: expiration remains NULL, no expiration date is required,
no reminders or 90/60/30-day follow-ups are generated, and missing expiration
must not cause a compliance penalty. Lookup failures, challenges, and No Match
must never remove existing NJ BRC information. Initial production mode is
Review Required; Auto Approve remains unverified and must not be enabled.

The worker implementation is separate under `worker\nj-brc`; see its README
for install/start, attended capture mode, manual human verification, and
sanitized local evidence. Deploy the new BRC migration only after approval,
then deploy the application, configure a distinct `NJ_BRC_WORKER_KEY` on
server and worker, and start a single visible BRC worker. Do not run duplicate
instances or start this worker before its queue and health endpoints exist.

### NJ BRC deployment gate and acceptance

**Reliability repair (local implementation; production application requires approval):**
the forward-only [NJ BRC reliability migration](supabase/20261130_nj_brc_reliability.sql)
repairs result exceptions, transactional approval markers/audit fields and
non-expiring SQL status, and adds a database-backed single-active-worker lease.
Deploy it only with BRC stopped, followed by the matching API/UI deployment and
a separate update of [the local worker files](worker/nj-brc/README.md).
Do not rerun the historical migrations below on an existing installation.
Current lookup inputs are Name Control and the prepared Taxpayer ID; the
Business Entity control is not filled. This repair preserves the installed
October 12 certificate-to-NJ-BRC-number output mapping and current-registration
authority guards. It does not implement the earlier proposed future mapping
contract elsewhere in this section.

New defaults are 30-second normal polling, bounded idle backoff to 300 seconds,
transient-error backoff to 120 seconds, and one atomic lease/health RPC every
20 seconds. Work resets the idle delay immediately. A 90-second database lease
and 80-second local renewal deadline fence stale workers. New diagnostics keep
sanitized iframe metadata and response classifications, not raw HTML/screenshots.
SIGINT/SIGTERM drain work and release ownership; no Windows service is installed.
See the worker README for exact settings and controlled validation steps.

1. Back up production and review `supabase\20261009_nj_brc_worker.sql`.
   Prerequisites include the existing compliance-sync schema, Worker Health
   migration, Contractor FEIN column, granular module permissions, and
   administration audit table. Apply the exact transactional SQL only after
   explicit approval using the Supabase SQL Editor or the project's approved
   SQL deployment process. No production deployment was performed by this work.
2. Verify the private request table, service-only claim/report RPCs,
   authenticated approval/rejection RPCs, restrictive review-write policies,
   review guard, and enabled `nj-brc` health row. Existing NJ PWC queue writes
   must still work. Restart the application after deploying the matching code.
3. Configure the dedicated shared worker key separately from NJ PWC. Install
   dependencies/browser using the BRC worker instructions, then start one
   visible process. Do not enable Auto Approve.
4. Use an approved known contractor for an attended request. Complete any
   challenge manually. Verify masked snapshot/evidence, Certificate Number and
   Effective Date, Review Required, and readiness acknowledgement.
5. With explicit authorization, approve one result and verify the new current
   compliance record, NULL expiration, retained prior history, decision audit,
   and unchanged three contractor identifiers. Verify rejection preserves all
   authoritative data. Synthetic tests do not claim this production acceptance.

For rollback, stop the BRC worker with Ctrl+C, stop creating BRC requests, and
disable only the `nj-brc` health row through the approved operational process.
Keep queue/evidence/history tables and completed approval records; do not drop
the migration or delete records as a rollback shortcut. Restore application
code only after checking compatibility with the BRC review-write restrictions.
Any abandoned claimed request requires an authorized investigation of its
owner and source submission before recovery; there is no blind automatic
reclaim or resubmission.

Synthetic validation commands are `node --test scripts\test-nj-brc-api.mjs
scripts\test-nj-brc-application.mjs scripts\test-worker-health.mjs`,
`node scripts\test-nj-brc-db.mjs`, and the worker's `npm run test:synthetic`.
Database tests run only in an isolated PGlite fixture (configure
`PGLITE_MODULE` if installed separately); browser UI tests use
`scripts\test-nj-brc-ui.mjs` and `scripts\test-worker-health-ui.mjs` with
`TEST_APP_URL` pointing at localhost and all data/write calls intercepted.

Contractor Detail provides Search NJ BRC; Compliance Sync exposes masked
request/certificate evidence and routes NJ BRC approval through a transactional
server operation. The NJ PWC adapter is unchanged. Three planned worker cards
remain placeholders. No schedules or reminder jobs are introduced.

Non-expiring validation found the live NJ BRC type active with
`requires_expiration=false` and zero NJ BRC rows in expiration-warning states
on October 9, 2026. Client-side NJ BRC status ignores legacy expiration values.
New approved records always use NULL expiration. The reliability migration also
corrects the SQL view to ignore legacy BRC expiration dates without rewriting
records or changing expiring types. No expiration-reminder generator is added;
approved BRC records and SQL date buckets remain non-expiring.

### Approved NJ BRC Approval Mapping

After manual approval of a validated source certificate, populate the NJ BRC
Compliance Record only:

| Compliance Record field | Approved source value |
| --- | --- |
| `registration_number` | Certificate Number |
| `effective_date` | Certificate Effective Date |
| `expiration_date` | NULL (non-expiring) |

Approval must leave all contractor master identifiers unchanged:
`nj_brc_number` (Business Entity ID), `federal_tax_id` (stored FEIN), and
`brc_name_control`. Do not copy Certificate Number into `nj_brc_number` or
the transformed website Taxpayer ID into `federal_tax_id`. This is the approved
future write-through contract, not a claim that the current approval code
already implements it.

### Attended Source Validation: Form Observed October 9, 2026

Read-only inspection of the shared browser confirmed:

- Lookup form: `form[action="/TYTR_BRC/servlet/common/BRCLogin"]`, method POST.
- Name Control: `input[name="pinnctl"]`, maximum length 4.
- Taxpayer ID: `input[name="pinidnum"]`, maximum length 12.
- Business Entity ID: `input[name="pincorpid"]`, maximum length 10.
- Separate certificate-number input: `input[name="pincasinoid"]`, maximum
  length 7; do not populate it from FEIN or Business Entity ID.
- Submit: `input[type="submit"][name="submit"]`.

The page instructs users to enter Name Control and either Taxpayer ID or
Business Entity ID for registration lookup. Certificate validation is a
separate Name Control plus certificate-number path. Do not assume all three
identifiers must be submitted together.

Source instructions require a ten-digit Business Entity ID including leading
zeros, without spaces/dashes/slashes; it is not applicable to general
partnerships or proprietorships. Name Control uses the first four characters
of the business/trade name, with hyphen padding for shorter names; spaces,
slashes, and special characters other than ampersand/hyphen are disallowed.
Keep the stored Name Control unchanged; the approved mapping is direct.

Taxpayer ID instructions require twelve digits: nine digits followed by 000
or a source-specific three-digit suffix. The approved SubTracker rule uses
000 only; do not infer a different suffix or append 000 to a twelve-digit input.

An approved human-submitted ABCO ELECTRIC LLC lookup returned a certificate.
Read-only result inspection confirmed Taxpayer Name, blank Trade Name, Address
with a continuation row, Certificate Number, Effective Date, Date of Issuance,
and a separate For Office Use Only section. Business Entity ID, FEIN, expiration,
and a separate registration-status value were not displayed on that certificate.
The result URL was `/TYTR_BRC/servlet/common/BRCLogin`.

Result selectors use exact accessible cell labels (`Taxpayer Name:`,
`Trade Name:`, `Address:`, `Certificate Number:`, `Effective Date:`,
`Date of Issuance:`) and their same-row value cells. The address continuation
belongs to the next row. For Office Use Only is separate source evidence,
never a certificate identifier. Sanitized label-only screenshot evidence was
captured locally outside source control. No source session data was exported.

Live invalid-input messages, explicit No Match wording, and challenge transitions
remain unverified. Synthetic fixtures are not proof of those live states.
Unknown/protected pages must fail explicitly, not become No Match. Do not bypass
CAPTCHA, Incapsula, or challenges.

## Compliance Sync Worker Health

Worker Health appears directly below the Compliance Sync heading, above existing
content. It shows liveness, server-received heartbeat, last successful search,
historical last error, process start time, worker-file modification time, and
Restart Required. No host secrets, PID-based controls, or raw filesystem logs are
exposed. Four cards share the same layout: NJ PWC Worker uses live telemetry;
NY Worker, Reminder Automation Worker, and Email Notification Worker are UI-only
placeholders marked Planned with a neutral status indicator and excluded from overall status. Their test
and log actions are disabled. No jobs, reminder schedules, or email sending are
implemented for these planned workers.

Overall health is green (Healthy) when all enabled workers are online/current, amber when
degraded or restart is required, and red when a required worker is offline.
Heartbeat boundaries are 60 seconds (fresh) and 120 seconds (offline beyond that).
Explicit shutdown is offline immediately. A long search retains online status
with fresh independent heartbeats and connected Chromium. Missing/stale queue
polls outside a search or disconnected Chromium make new searches unavailable.
Stopped describes telemetry expiry or shutdown, not an OS process inspection.
Successful Search includes completed No Match Found lookups; recovered errors
remain visible as history, without permanently degrading health.

Telemetry uses the existing RPA key on a dedicated server endpoint and stores
summary metadata in `compliance_sync_workers`; operational events are retained
in `compliance_sync_worker_events` (200 per worker, 50 shown). Browser roles cannot
access these tables directly. Health/log API reads require `compliance_sync/view`;
Test Worker requires `compliance_sync/manage`, is audited and rate-limited to
one request per worker per 30 seconds. The worker acknowledges readiness without
searching the registry or touching compliance records. A missing acknowledgement
times out explicitly. No direct restart or remote command execution is provided.

NJ PWC search creation is server-guarded: unavailable workers return HTTP 503
with **NJ PWC Worker Offline**, without inserting a search. Contractor Detail and
Add Contractor show the same feedback, including when resuming pending work.
Existing requests are not deleted and completed results remain readable offline.
A running worker needing restart remains usable with a warning. Health lookup
failure is an explicit error, not a silent healthy fallback.

Deployment order:
1. Review/apply `supabase\20261009_compliance_worker_health.sql` once; it adds only
   operational tables, grants, and a server-only atomic ingestion function.
   It does not alter existing compliance/follow-up policies or calculations.
2. Deploy the application endpoints and UI. Until the upgraded worker reports,
   health is unreported/offline and new search creation is blocked.
3. Stop the existing NJ PWC worker terminal with Ctrl+C, then run
   `powershell -ExecutionPolicy Bypass -File "D:\subtracker\worker\nj-pwc\start-worker.ps1"`.
   Alternatively, run `Set-Location -LiteralPath 'D:\subtracker\worker\nj-pwc'`
   followed by `npm start`. Bypass applies only to the new PowerShell process
   and avoids unsigned-script execution-policy failures; enforced organizational
   policies may still take precedence. Do not run multiple worker instances.
   Monitoring history begins with this upgraded instance; old local log entries
   are not imported and an old running process cannot supply the new telemetry.
4. Verify initial telemetry, Test Worker acknowledgement, recent logs, and an
   authorized known-match lookup. Editing worker files requires another restart;
   file timestamps and code hashes are reported by the worker host, not read by
   the web server. Keep the host clock synchronized.

Run `node --test scripts\test-worker-health.mjs` for synthetic health/API/worker
tests, and `node scripts\test-worker-health-db.mjs` with PGlite on the test module
path (`PGLITE_MODULE` may point to an existing isolated installation). The database
runner uses an in-memory fixture and `supabase\tests\compliance_worker_health.sql`.
Never run that acceptance SQL against production.
Run `node scripts\test-worker-health-ui.mjs` with `TEST_APP_URL` pointing to an
isolated localhost production preview and Playwright available through the module
path or `PLAYWRIGHT_MODULE`. Authentication, API responses, and test requests are
intercepted synthetic fixtures; this validation performs no live database writes.

## Navigation structure

The operational sidebar is Dashboard, Contractors, Projects, Documents,
Compliance, Follow-Ups, Email Communications, and Reports. Administration is
User Management, Roles & Permissions, Company Merge, Import / Export, Logs,
Compliance Sync, and Settings. Existing letter icons, colors, button classes,
hover states, and selected states are unchanged.

Logs contains Audit Logs, Communication Logs, and Activity Log, each gated by
its existing permissions. Activity View alone opens Logs without granting audit
or communication access. Activity Log reuses its existing contractor timeline,
search, paging, APIs, and detail permissions. `/activity-log` remains compatible
and opens the same Logs container with Activity selected; the sidebar has no
separate Activity Log entry.

Follow-Ups at `/followups` reuses the Dashboard's existing queue, source records,
sort order, refresh behavior, and company links. Both Follow-Ups View and
Contractors View remain required. Import / Export still opens `/imports` with
its unchanged Import permissions. No database or email execution changes.

## Email Communications 1A - Navigation foundation

The primary sidebar includes Email Communications at `/email-communications`,
with Overview, Scheduled, Sent, Templates, Dobco Contacts, Notifications, and
Settings areas. Dobco Contacts and Notifications reuse their existing
panels, APIs, data, and Settings View/Manage permissions. Their former Application
Settings tabs are removed. Contractor Contacts remain on contractor/company cards.

Overview, Scheduled and Sent reuse the authoritative history panel (see 1B
below). The local 1C work reuses the template editor and links Settings to
Administration rather than duplicating configuration. The legacy
`/communications` redirect to Logs is also unchanged.

Existing Communications permission holders or Settings viewers may open the new
section; only Settings viewers may open the two moved panels. Each history,
content, delivery and Draft action still requires its existing independent
Communications permission. The navigation foundation did not change database,
scheduler, provider or email automation behavior.

Browser regression: `node scripts\test-email-communications-ui.mjs` against an
intercepted localhost preview, plus the existing Dobco Contacts, Notifications,
and Settings/Communications browser suites.

### Email Communications 1B - local data foundation (not applied to production)

The proposed `supabase\20261207_communication_data_foundation.sql` extends the
existing Communications model; it does not introduce another message, contact,
Follow-Up, template, insurance or compliance authority.

- `communication_messages` continues to own the UUID, channel, source,
  subject/exact final body, creator, delivery state/times and failure information.
- Existing `communication_recipients` retains recipient contact references,
  optional Dobco recipients and the exact recipient name/address snapshots.
- Existing contractor, project, compliance-record, myCOI-policy and insurance-item
  joins remain authoritative. New `communication_followups` and
  `communication_requirements` joins link existing Follow-Up IDs and requirement
  types, including missing requirements without a compliance record.
- Linking a Follow-Up requires its contractor to be linked. Its existing
  record/requirement/insurance relationship is included and validated in the
  same Draft transaction. Existing contact eligibility and independent
  Contractors/Projects/Compliance/Insurance/Follow-Ups permissions apply.
  Legacy insurance-item keys remain requirement/history links only; no retired
  Manual Insurance records are read or revived. Current insurance record
  snapshots use the existing myCOI policy links.
- Message additions: `communication_type` (existing template categories),
  `scheduled_at`, `template_revision`, and `context_snapshot`. Snapshots capture
  company/DBA, project labels, related records/items, Follow-Up wording, creator
  name and the actual selected template/version/content when saving a Draft.
  Final rendered subject/body remain the existing message columns. An unchanged
  saved template version is preserved across later template edits; selecting a
  stale new version returns an explicit conflict. Older clients omitting the new
  fields retain known versions and links. If a client did not record the rendered
  template version, it remains unknown rather than being attributed to the latest
  editable template.
- New Scheduled and Skipped states supplement, rather than replace, existing
  Draft/Queued/Sending/Sent/Delivered/Failed/Cancelled states. Scheduled is a
  retained plan only; no scheduler, provider connection, reminder dispatch or
  automatic 90/60/30 notice is installed or enabled.
- Draft business context can change through the existing validated save RPC.
  Once non-Draft, message content, contact snapshots and relationship joins
  cannot be rewritten or deleted. Existing guarded delivery RPCs can still
  finalize delivery metadata. Existing connection-test reservation remains
  compatible. Previously sent records are not backfilled with invented historical
  labels or template versions; the UI explicitly identifies legacy context.

Existing POST/PATCH Draft APIs accept optional `followup_ids`,
`compliance_type_ids`, `communication_type`, and `template_revision`. Existing
content GET includes saved context and links. Existing summary GET accepts
`view=Overview|Scheduled|Sent`, scopes to email before pagination and projects
only frozen company/project labels plus safe type/scheduled/sent metadata, never
template contents, Follow-Up notes, recipient addresses or provider errors.
Summary/content/delivery permissions remain separate.

#### Requirement notification configuration (local only)

The proposed `supabase\20261208_requirement_notification_rules.sql` adds
per-requirement rules and intervals, plus explicit approval of individual Email
template revisions. It seeds existing compliance types from `compliance_types`
and uses the existing General Liability and Workers Compensation insurance
Related Items; Certificate of Insurance remains retired/historical. New
compliance types appear from the existing authority and acquire a rule when
first configured. All seeded automatic rules are disabled.

Settings managers can configure expiration-based intervals, approved templates
and optional future sender/internal contacts under Email Communications >
Notifications. Non-expiring requirements cannot use expiration intervals;
notification configuration does not alter compliance validation. An active
System Administrator, or an Administrator with Settings Manage, must approve
the current active Email template revision. Editing or deactivating a template
invalidates configuration readiness until the current revision is approved
and active. Manual messages remain independent and need no template.

The readiness view checks the current requirement and current template
revisions, but does not check the existing global master controls. A future
dispatcher must recheck readiness, master controls and all delivery permissions
at execution time. This release adds no scheduler, sending trigger or automatic
notice execution and does not change existing master/reminder settings.
Production installation requires approval: apply the Communication 1B
migration first, then the requirement-rule migration, then deploy the
corresponding application checkpoint.

#### Email Communications 1C (local work in progress)

Email Communications reuses the existing template editor and deliberately
confirmed Microsoft manual-send path. A manually entered Email recipient can be
used without creating or changing a contact. A send requires the reviewed Draft
revision; `supabase\20261209_communication_reviewed_send.sql` must be applied
before deploying the updated application. Older send requests without a reviewed
revision are rejected by the updated application and must be reloaded.
The reservation checks the revision while locking the Draft, then uses the
existing delivery safeguards. Graph acceptance does not confirm delivery.

`supabase\20261210_notification_eligibility_authority.sql` adds configurable
eligibility authority to requirement rules and must also precede the updated
application. It seeds the existing NJ PWC rule to the existing monitoring
authority; changing the association does not itself generate a notice.

Manual Email can be used independently of the automatic master. Global delivery
controls remain in Administration Settings; Notifications shows their state
without duplicating controls. Scheduled plans can be created or cancelled with
Delivery Manage permission and never execute automatically. An experimental,
personalized notice preview rechecks the rule, selected authority,
current requirement, exact interval, contact, and approved template. It uses
the current database date. A deliberate notice Draft may be reviewed and
manually sent, with its immutable identity and intended contact captured.
Test Drafts are marked and redirected to the authorized test mailbox; they do
not reserve a real notice identity. A transaction-scoped identity lock prevents
simultaneous non-test reservations. Definite failures permit a new reviewed
attempt; unknown outcomes remain blocked for investigation. Graph acceptance
does not establish mailbox delivery. Missing first names are not inferred.
Company Merge preserves original notice snapshots and carries duplicate
protection forward only through recorded company and contact-transfer lineage.
Incomplete relevant contact lineage requires review instead of an inferred match.
Notice creation and reservation serialize with Company Merge.

The local notice implementation and its migrations
`supabase\20261211_requirement_notice_preview.sql`,
`supabase\20261212_requirement_notice_reservation.sql` and
`supabase\20261213_company_merge_requirement_notices.sql` remain under validation;
do not apply them until the complete Email 1C regression suite and deployment
preflight have passed. No notice scheduler or unattended delivery is added.

`POST /api/communications/:id/plan` requires Communications Delivery Manage,
an optimistic `revision`, and either `{action:"schedule",scheduled_at:...}` with
an explicit time zone/future date, or `{action:"cancel"}`. This performs only
Draft-to-Scheduled or Draft/Scheduled-to-Cancelled state persistence. It cannot
send, queue delivery or reactivate a completed communication.

Overview/Scheduled/Sent reuse the existing paginated history/content panels.
At the 1B checkpoint the composer was data-only, with no send controls or SMS
composition. The local 1C changes described above enable deliberate Email
sending while retaining the Email-only restriction.

For Email 1C deployment, apply migrations 20261209 through 20261213 in order
after the existing Communications, template, Microsoft configuration,
contact/DBA, Follow-Up Related Item and Company Merge migrations, then deploy
the corresponding application code. Do not deploy the code first. The notice
and Company Merge migrations must be installed as one coordinated release.
No provider setup or automation is part of this proposal.

Isolated SQL/API coverage: `node scripts\test-communications-db.mjs` (includes
`scripts\test-communication-foundation-db.mjs`) and
`node scripts\test-communications.mjs`. Intercepted browser coverage:
`node scripts\test-email-communications-ui.mjs`, plus existing Communications,
Compose, contact, Follow-Up, notification, project/compliance and navigation
regressions. No test should send email or write production records.

Known unchanged baseline limitation: `scripts\test-insurance-retirement.mjs`
uses a query mock without `.is()`, although the deployed imports service already
filters merged contractors with `.is("merged_into_contractor_id", null)`. The
unmodified test therefore fails before its retirement assertions. This checkpoint
does not change that mock or unrelated insurance/import functionality. Current
myCOI insurance database, service and project-ownership regressions are run
separately; the 1B migration does not read retired Manual Insurance records.

## Contractor Contacts and Add Contractor

Contractor Contacts are external company contacts in `contractor_contacts`, not
internal Dobco Contacts. Add Contractor includes optional First Name, Last Name,
Title / Role, Email, Phone, Primary Contact, and Receive Compliance Email fields
for users with Contractors Manage access. Names are joined into the existing
`contact_name` field; existing full names are not split or rewritten. Phone is
stored as `business_phone`, never inferred to be a mobile number. No contact is
created if the optional section is empty. The first contact is not automatically
primary: the existing save RPC and single-active-primary constraint remain authoritative.

Dashboard Add Contractor links to `/contractors?add=1`, opening the existing
Contractors-page workflow rather than a second implementation. Add Contractor uses
the company-card compact button dimensions and keeps its 960px responsive modal;
Contact Information precedes Assign Projects. Edit Contractor sizing is unchanged.

Contractor creation retains its duplicate-identity checks, then creates the contact
through `save_contractor_contact`. These are separate existing operations, not a
new database transaction. Contact failures explicitly retain the saved contractor
and offer a contact-only retry; an identical already-saved contact is recognized
after a lost response. NJ PWC retries do not recreate the contact.

Contractor contact forms expose only Primary Contact and Receive Compliance Email
as designation/communication options; name, title, both phone fields, and Active
status remain supported. Existing hidden Compliance Contact values are retained.
Contractors are excluded from SMS composition and contractor SMS draft submissions
are rejected. Dobco employee SMS fields, consent, preferences, and eligibility remain
separate and unchanged.

No schema change is made. Until a controlled database cleanup changes the installed
RPC contract, the contact service must still send fixed false/NULL legacy SMS keys.
Normal contractor contact reads/types no longer use them. The legacy columns/index,
RPC, trigger, communications database functions, and rollback fixtures must be
reviewed together before any physical removal; they are not safe to drop alone.

Tests: `node --test scripts\test-contractor-contacts.mjs` and, with an intercepted
localhost preview, `node scripts\test-contractor-contacts-ui.mjs`.

## Contractor Active Follow-Ups

Dashboard **Follow-Ups** is the ninth summary card, after PWC Missing, with a lavender
background and the live open-item count. It replaces the unused New Review action and shows a read-only
queue of the same Open and Waiting Response company follow-ups. Each item links to
its existing company card; Closed and Resolved items remain in company history.
The action count comes from the queue's complete, paginated result, not a separate
count query. The queue refreshes on dashboard load, window focus, opening the view,
or Refresh (no polling). It requires Follow-Ups and Contractors view access.
Items are sorted oldest follow-up date first; this is the existing recorded date,
not a due date (the current model has no due-date field). No schema change is needed.
Run `node --test scripts\test-dashboard-followups.mjs` for the queue regressions.

The right side of Contractor Detail lists **Active Follow-Ups** with Open or
Waiting Response status. Each keyboard-accessible card opens the existing
follow-up editor, including date, method, Related Item, optional specific record, subject,
notes, and status. Confirmed saves update the list immediately; Closed and
Resolved items leave the active list but remain in Follow-Up History.
Failed saves leave the editor open and the active item unchanged.
**Related Item** supports None / General Follow-Up, active compliance registry
types (NJ PWC, NJ BRC, NY PWC, NY BRC, W9, Safety Certification), and Certificate
of Insurance, General Liability, and Workers Compensation. A specific record
is not required. Insurance selections use category metadata only, without an
insurance-record foreign key or a required insurance tracking row.

Compliance selections show **Specific Compliance Record (Optional)** with
matching active/current and historical contractor records, registration numbers,
and expiration dates. Empty option groups are hidden. Changing category with a
selected record requires confirmation; cancelling leaves the editor unchanged.
No specific record retains the type. None / General clears all relationships
only when explicitly saved.

`compliance_type_id` stores an optional type FK; `insurance_item_key` stores an
optional insurance category. Existing `compliance_record_id` values are retained.
Legacy record-only follow-ups display their linked record's type without a
backfill. Historical/inactive and unavailable links stay visible and selectable.
Legacy insurance compliance records are not converted to insurance keys.
Subject and Notes never determine Related Item.

The Follow-Ups import keeps its exact **Related Compliance Type** header and
preserves that type even without a record. It no longer auto-selects the latest
record, and does not match or create records. Insurance import headers are not
added in this phase. Related Item appears on active cards and in History.
Successful updates do not require a returned row: the edited values
update local state, followed by the existing database reload. Zero-row updates
are reported as errors, rather than displaying a successful local edit.
Existing history filters and database audit behavior are preserved.

If production has only the original development SELECT/INSERT policies,
apply `supabase\20261008_contractor_followups_update_policy.sql` after verifying
the granular user-management permission function is installed. This transactional,
re-runnable repair restores only the authenticated UPDATE policy, using
`user_has_module_permission('followups', 'edit')` for both USING and WITH CHECK.
It changes no records, relationship fields, other policies, or audit triggers.
Live status-transition verification succeeded after the repair. The live audit
query returned no entries for those test updates; production audit recording
remains an outstanding verification item, not a claimed result of this repair.

Run `node scripts\test-active-followups.mjs` for synthetic tests without
database access.

### Related Item deployment and validation

Do not run the new UI or importer against the old schema. Keep the development
server stopped until database approval and deployment are complete.

1. Back up and inspect production follow-up policies and `audit_followup_changes`.
   The prior live audit query found no entries, so verify the trigger/function
   before claiming production audit coverage; this feature does not repair it.
2. Review and approve `supabase\20261008_followup_related_items.sql`, then apply
   it once. It is transactional, adds two nullable columns and constraints plus
   an invoker-rights validation trigger, and does not update existing rows.
   It does not alter RLS, grants, the audit trigger, or the repaired UPDATE policy.
   Do not reapply the UPDATE-policy repair as part of this deployment.
3. Verify new columns, constraints, trigger, unchanged policies and audit trigger.
   Then build/deploy the UI and importer, or restart development.
4. Perform authorized live create/reopen/category/record/status tests and confirm
   corresponding audit rows, including relationship changes. Commit/push only
   after migration and live workflows are verified.

Run `node --test scripts\test-active-followups.mjs` for editor/service regression
tests. Run `node scripts\test-followup-related-items-db.mjs` with PGlite available
on the test module path (or `PGLITE_MODULE` pointing to an existing isolated
installation). The runner creates an in-memory synthetic fixture, loads the
existing granular permission function, repaired policy, and unchanged production
audit function, applies the new migration, and runs
`supabase\tests\followup_related_items.sql`. Never run that acceptance SQL in
production. Test transactions roll back; no production data is accessed.
Run `node scripts\test-followup-related-items-ui.mjs` with `TEST_APP_URL` set to
an isolated localhost production preview and Playwright on the test module path
(or `PLAYWRIGHT_MODULE` pointing to an existing isolated installation).
Authentication, API data, and every follow-up write are intercepted synthetic
fixtures; the test never writes to Supabase.

### Future reminder automation rules (documentation only)

- NJ BRC and NY BRC do not expire, must not require expiration dates, must not
  generate 90/60/30-day reminders, and missing expiration dates must not
  negatively affect their compliance status.
- Future automation must create follow-ups and send reminder emails 90, 60,
  and 30 days before expiration for applicable expiring compliance and insurance
  items. No reminder scheduling or email automation is implemented here.
- Existing compliance/insurance calculations are unchanged in this feature.

## Tiered Sub Relationships

Contractor Detail displays active parent/sub relationships on the right.
Contractor names link to Contractor Detail. **Shared Assigned Projects** are
the intersection of the parent's and sub's active project assignments, regardless
of project status; they do not establish project-specific subcontracting.
Project numbers link to the existing Projects detail modal using `projectId`.
Manage Tiered Subs retains assignment/removal controls, and Tiered Subs History
remains unchanged.

Supplemental Compliant/Expiring/Non-Compliant badges reuse the Dashboard's
existing compliance and insurance record-building and company-status logic.
The panel batches compliance, insurance, and project-assignment reads for all
displayed subs; there are no per-row requests. Large batches are chunked and
multi-row results are paginated. Status failures do not block relationship
navigation or project links and display an explicit unavailable message.
No synced compliance records are used and no schema changes are required.

Run `node scripts\test-tiered-sub-relationships.mjs` for synthetic tests.

## Communications Step 4 - Dobco Contacts

**Email Communications > Dobco Contacts** is a separate internal address book,
not User Management. Apply `supabase\20261024_dobco_contacts.sql` before using it.
The migration creates only `dobco_contacts`, its indexes, RLS, and an updated-at
trigger. It does not copy users, change `user_profiles`, or depend on a generic
database audit function. It is not automatically applied to production.

Contacts have independently maintained name, optional email/mobile, Active status,
internal email/SMS preferences, and explicit SMS consent/date/note. Preferences and
consent default to false. A phone number never enables SMS or manufactures consent.
The optional `user_profile_id` link does not synchronize identity or account status;
contacts without any login are fully supported. Removing an account clears its
optional link, not the contact.

The compact list shows names and permission-controlled Edit actions. Add (`+`),
settings, consent, activation/deactivation, and the optional user link use the
Add/Edit form. Inactive contacts remain listed. No delete operation is exposed.
Edit includes compact Save Contact, Deactivate/Activate, and Cancel actions.
Deactivate/Activate changes only the saved contact's status; use Save Contact
to persist other form edits.

Existing `settings:view` allows reading; `settings:manage` authorizes creating and
updating contacts through server-only administration APIs. Assigning a new user
link additionally requires `users:view` and an existing profile. The existing
system-administrator override is preserved. Authenticated database clients have
RLS-controlled SELECT only; there are no client write grants or policies. Only
the server service role has contact INSERT/UPDATE access, behind API permission
checks, strict field allowlisting, contact-ID validation, and optional FK checks.
Administration audit events use the existing `writeAdministrationAudit` helper;
as in existing User Management, those application-level audit writes are separate
from the contact mutation. Audit failures surface as errors, not success.

Future email eligibility is active + nonblank email + internal email preference.
Future SMS eligibility is active + nonblank mobile + internal SMS preference +
recorded consent. These rules are informational recipient checks only; future
delivery must recheck current settings. No compose, Select All, recipient groups,
delivery/history tables, automation, email/SMS sending, or ACS configuration exists.
User Management, Contractor Contacts, and other operational systems are unchanged.

Synthetic checks: `node scripts\test-dobco-contacts.mjs` and
`node scripts\test-dobco-contacts-db.mjs` (requires PGlite, or `PGLITE_MODULE`).
The database test runs the real migration in an isolated in-memory database;
it never applies SQL to Supabase.
For browser checks, use `TEST_APP_URL=http://localhost:<port>` with
`node scripts\test-dobco-contacts-ui.mjs` (Playwright or `PLAYWRIGHT_MODULE`).
The browser uses a separate synthetic session and intercepts all API/auth
requests; it never writes live contacts or users.

## Communications Step 5 - Configuration and authoritative history foundation

Step 5 adds **installation-level**, not multi-tenant, configuration. Another
installation can maintain its provider, sender name/address, reply-to, domain,
SMS number, enablement, and automation intent through **Application Settings >
Email / Text Messaging**, without editing source. Email and SMS persist
independently. No sender/domain/phone/Azure-resource values are seeded.
General, Notifications, and both address books retain their previous behavior.
The Step 5 Notifications schedule was display-only; Step 6A replaces it with
the persisted configuration foundation documented below. There is still no
Communications engine or runtime reminder scheduler.

The new forward-only migrations, in order, are:

1. `supabase\20261025_communications_permissions.sql`
2. `supabase\20261026_communications_foundation.sql`
3. `supabase\20261027_sms_twilio_provider_option.sql`
4. `supabase\20261028_user_invitation_email_configuration.sql`

All four migrations are **confirmed applied to production Supabase** by the
installation administrator at Step 5 finalization. Read-only production REST
checks also verified the Communications permission modules, tables and public
RPC availability, including invitation configuration. The Twilio constraint's
application is administrator-confirmed; REST does not expose CHECK constraints
or exact migration execution history. Each script is transactional.
They require the existing role/administration tables and the completed Contractor
Contacts, Dobco Contacts, and myCOI foundations. They neither alter business-record
tables nor depend on a generic database audit function. Existing roles receive
denied Communications rows, except the repository's established Administrator
bootstrap. The existing system-administrator override is unchanged.

### Permission and API boundaries

| API | Required permission | Returned data |
| --- | --- | --- |
| `GET /api/communications` | Communications Summary - View | Date, channel, direction, source, status, contractor/project labels, recipient count, generated non-sensitive description; optional validated `contractor_id` filters parent messages before pagination |
| `GET /api/communications/:id` | Communications Content - View | Exact body, subject, sender and recipient snapshots, related record IDs; no delivery/provider fields |
| `POST /api/communications` | Communications Content - Add | Creates manual outbound Draft; returns ID/status/revision only |
| `PATCH /api/communications/:id` | Communications Content - Edit | Replaces an existing manual outbound Draft only; returns ID/status/revision only |
| `GET /api/communications/:id/delivery` | Communications Delivery - View | Provider, provider identifiers, status/timestamps/failure details; no body, subject, sender address or recipient destinations |
| `GET /api/admin/communication-settings/:channel` | Settings - View | Nonsecret saved configuration and derived status |
| `PATCH /api/admin/communication-settings/:channel` | Settings - Manage | Saves nonsecret configuration; no Communications Content access implied |

Roles & Permissions exposes Summary View, Content View/Add/Edit, and Delivery
View separately. Content Add/Edit do not select or require Content View.
Communications delete is unavailable. Existing unrelated permission-grid
behavior is preserved. Cloning the protected Administrator role preserves all
applicable Communications actions without copying its unused delete flags.
Contractor or Settings access never implies message
history/content access. Navigation permits independently authorized capabilities;
without Summary View, authorized content/delivery viewers can look up a known
communication ID without requesting history rows.

All new tables have RLS enabled and **no anon/authenticated grants or policies**.
There is no client-readable full-message view. Server APIs authenticate Active
accounts, enforce the specific module/action, and use explicit field projections.
Only the service role may SELECT these tables. Mutations go through
service-role-only, fixed-search-path database functions which independently
validate the verified actor, module/action, IDs and related-record ownership.
The actor ID is taken from the authenticated server context, never client input.
Direct service-role INSERT/UPDATE/DELETE grants are also withheld.

### Configuration and credentials

Enablement flags record intent, not an operational delivery capability. All
connection/send tests and Replace Credential remain disabled.
**Credential Configured: No** is always truthful: there is no credential writer,
secret column, ACS SDK, connection, endpoint, key or client-visible secret.
Status is derived from persisted settings: untouched rows are **Not Configured**;
partially or fully entered administrative fields are **Configuration Incomplete**
because credentials/connector testing are unavailable. **Ready for Connection
Testing** is reserved for a future secure connector and is unreachable in Step 5.
The UI never claims Connected, Authenticated, Verified or Operational.

The future connector must use an approved server-side secret store, write-only
Administration replacement action and a server-only secret reference resolver.
It must not add plaintext client-readable credential columns, expose values
through APIs, or use `NEXT_PUBLIC` credentials. No fake secret-reference facility
is implemented here.

Settings saves use revision checks to reject stale writes and the existing
administration audit helper, recording field names only. As with existing
administration mutations, audit insertion is a separate transaction: a failed
audit returns an error even if configuration persisted. Reload before retrying.

### Authoritative messages and snapshots

Messages support email/SMS, inbound/outbound, manual/automated, exact body,
nullable subject, sender snapshot, provider metadata, creator/sender references,
all lifecycle timestamps, revision, and database-constrained
Draft/Queued/Sending/Sent/Delivered/Failed/Cancelled status.
Recipients are separate snapshots with explicit destinations, nullable contact
references, independent delivery state/provider identifiers and timestamps.
Changing either address book or current sender configuration never rewrites
stored messages/recipients. No contact preferences, consent or identities are
changed by this foundation.

Separate FK-backed relationship tables support multiple contractors/projects,
compliance records, myCOI policies, and legacy insurance item references without
copying business records. Compliance/myCOI/insurance items must belong to linked
contractors; contractor-contact references must belong to a linked contractor.
Creating those links additionally requires View access to the relevant existing
business module; Dobco contact links require Settings View. Contact records are
not required for explicitly supplied external destination snapshots.

Draft creation/update takes `channel`, nullable `subject`, exact `body`,
`recipients`, `contractor_ids`, `project_ids`, `compliance_record_ids`,
`mycoi_policy_ids`, and `insurance_items`. Arrays are required, may be empty
except recipients, and are limited to 100 entries each. Recipient fields are
`recipient_type` (`contractor_contact`, `dobco_contact`, `external`),
`recipient_name`, nullable `email`/`mobile_phone`, and nullable matching
`contractor_contact_id`/`dobco_contact_id`. Insurance references use
`contractor_id` and existing `item_key`. Updates also require the current
`revision`. Unknown fields, spoofed actor/status/provider IDs/timestamps,
invalid IDs, mismatched ownership and stale revisions fail explicitly.
Each save is atomic across message, recipients and relationships.

Draft saves never queue/send, generate provider IDs or populate delivery
timestamps. Only Draft records may be edited, and there is no send/status/delete
endpoint. A future sender must recheck then-current recipient eligibility and
SMS consent and freeze exact final body, sender and destination snapshots before
leaving Draft. Drafts are not proof of delivery eligibility.
Future reminder occurrences can link to the authoritative message ID through
a dedicated FK relationship when that occurrence model is approved. No fake
occurrences, unvalidated reminder IDs, existing reminder migration, schedules
or automation are introduced.

**Administration > Logs** contains **Audit Logs** and **Communication Logs** tabs.
Audit search, action filters and data remain unchanged. Tabs and data requests
are independently permission controlled: Audit View does not grant Communications
access, and Communications access does not grant Audit View. The existing
`/admin/audit` URL hosts Logs; `/communications` redirects to its Communication
Logs tab for compatibility. There is no standalone Communications sidebar item.
Communication Logs reuses the authoritative Step 5 history with pagination,
channel/source/status filters and permission-specific Content and Delivery details.
No duplicate log table or backend change is involved.

Email/Text Messaging provider selection displays the selected provider's
configuration below it. Saved provider selection restores that presentation.
Azure Communication Services fields are grouped into General, Sender,
SMS-only Messaging, and Connection. Connection shows **Credential Status:
Not Configured** and the status derived from saved settings, even while form
edits are unsaved. Provider controls request no credentials; Replace Credential,
Test Connection and test sending remain disabled.

Twilio is a recognized future **SMS-only** provider. Its selection persists through
the same authorized, revision-checked settings API and RPC. The additional
transactional migration changes only the channel-settings provider constraint:
ACS remains available to both channels; Twilio is accepted only for SMS.
No existing values, permissions, message records, snapshots, or RLS are changed.
The UI reports **Connector Status: Not Implemented** and **Credential Status:
Not Configured**. Switching providers preserves non-sensitive sender/messaging
settings; enablement is configuration intent, never delivery capability.
No Twilio SDK, credentials, credential inputs, or provider calls exist.

### User Management invitation email boundary

The Email tab includes a separate **User Management Email** configuration form.
These settings are installation-level future intent, not overrides of external
Auth settings. Account administration remains in User Management.
Communications Email Enabled and sender/provider configuration do **not**
currently control authentication invitations.

The existing invitation path is:

1. Administration > User Management > Add User > Send Invitation calls
   `POST /api/admin/users`, requiring `users:manage`.
2. The server validates input/role and uses its Supabase admin client to call
   `auth.admin.inviteUserByEmail(email, { data, redirectTo })`. The installed SDK
   sends this request to Supabase Auth `/auth/v1/invite`, not ACS or Twilio.
3. Metadata contains name, role, optional Entra identifiers/group, and
   authentication source. The redirect is `new URL("/invite", APP_URL)`.
4. After Auth succeeds, the server creates the Active user profile and writes
   the existing administration audit record. Profile creation failure invokes
   the existing Auth-user cleanup.
5. Re-Invite > Send calls `POST /api/admin/users/:id/re-invite`, under the same
   permission. It verifies existing Active/pending-or-never-logged-in eligibility,
   updates user metadata, invokes the same Auth invitation method/redirect,
   updates invitation counters/timestamp, and audits.
6. `/invite` consumes the Supabase session, lets the user set a password through
   Supabase Auth, signs out, then redirects to `/login`. This flow is unchanged.

Server configuration uses `NEXT_PUBLIC_SUPABASE_URL`, the server-only
`SUPABASE_SERVICE_ROLE_KEY` (Auth admin authorization, not an SMTP credential),
and `APP_URL`. Browser Auth uses the existing public Supabase URL and anonymous
key. No invitation sender, Reply-To, SMTP password, or email-provider credential
is passed by these invitation routes or returned in Communications settings.

Supabase Auth owns actual delivery, sender/from address, Reply-To behavior,
sending domain, SMTP/provider credentials, URL allowlisting and deployed email
templates. The repository does not establish which SMTP provider or sender is
currently configured in the hosted project; these must be verified by its
administrator, without exposing secrets. Supabase may use its configured mailer
or an externally configured mail integration; selecting ACS here does not
replace that path.

`supabase/config.toml` supplies the invitation subject
**You're Invited to Access SubTracker** and references
`supabase/templates/invite.html`. This repository template contains SubTracker
product text, **Dobco Group** company wording/logo alt text, and the hard-coded
logo URL `https://subtracker-one-pied.vercel.app/Logo.png`; its activation link
uses Supabase's `{{ .ConfirmationURL }}`. The `/invite` landing page also contains
Dobco Group branding, independently of the email. No sender/from or Reply-To is
hard-coded in either invitation API. The deployed hosted template may differ
from the repository copy.

**Stop boundary:** do not reroute invitations, substitute sender values, expose
SMTP secrets, or pretend Administration settings override Supabase Auth.
Another installation must configure its sender/domain (including verification),
Reply-To where supported by its mailer, organization wording/logo and invitation
subject/body in the secure Supabase Auth/template deployment boundary, and set
`APP_URL`, Auth Site URL and allowed redirects for its host. This requires
provider/template deployment configuration, not changes to invitation API
source. The existing company-specific landing-page branding remains outside
this email-configuration refinement. No new Administration setting changes
invitation identity or delivery behavior.

### Provider-independent invitation configuration foundation

`user_invitation_email_settings` is a singleton, non-secret installation
configuration table, independent of recipient/message history. Its
forward migration adds no authentication/user-profile changes and modifies no
existing Communications permissions. Like channel settings, it has server-only
reads, no anonymous/authenticated grants or RLS access, and service-only
revision-checked mutations that independently verify an Active actor with
Settings Manage permission.

`GET /api/admin/invitation-email-settings` requires Settings View.
`PATCH` requires Settings Manage, validates a strict field allowlist, and audits
changed field names (not template contents/values). No provider secret or
credential property is accepted or projected. Save/audit failures surface errors;
because audit is a separate transaction, reload before retrying a failed save.

The form persists:

- Invitation Email Enabled (future intent, initially true to represent the
  existing invitation capability; not an operational kill switch in Step 5).
- Invitation Delivery Mode: `supabase_auth` (default) or
  `application_email_provider`.
- Organization Name, Application Name, Invitation Subject.
- Application Base URL (HTTP/HTTPS origin) and local absolute Invitation Path.
- Non-sensitive Invitation Template, Sender and Reply-To references.
- Optional editable Invitation Template Draft (up to 10,000 characters).

All installation-specific text, URLs and references start unset, not seeded
with company names, hosts, subject text, sender addresses or reply-to values.
Saving future mode or disabling the intent flag **does not change** the active
Send Invitation/Re-Invite actions; they still call the existing Supabase Auth
path described above. The form makes this distinction explicit in both modes.
Main Email channel enablement and invitation enablement remain independent.

`invitationDeliveryPlan` is a pure configuration/adapter-planning boundary.
It identifies the configured adapter and truthful status (Supabase:
Externally Managed; Application Email: Not Implemented), while reporting
`active_delivery_mode: supabase_auth` and `configuration_only: true` in Step 5.
It performs no I/O or dispatch. Current invitation handlers intentionally do not
consume these settings yet, so configuration cannot accidentally reroute or
disable the approved production flow.

Future integration point: after User Management performs its existing
authorization, input validation and invitation eligibility checks, a delivery
dispatcher can select a **Supabase Auth Adapter** or **Application Email
Adapter** using the saved mode. The latter will use the main Administration
Email provider and resolved non-secret references, with credentials remaining
server-side. A trusted identity-provider boundary must supply the invitation
URL; a template must not generate authentication tokens. That dispatcher,
adapter implementation, enablement enforcement, identity lifecycle coordination
and rollout are future work, not operational Step 5 functionality. No call to
`inviteUserByEmail` has been replaced or wrapped.

Template draft convention reserves `{{organization_name}}`, `{{invitee_name}}`,
`{{invitation_url}}`, and `{{application_name}}`. Drafts are stored verbatim,
never interpreted as HTML, rendered, previewed or sent. A future renderer must
define escaping and URL validation before use. The template reference allows a
future installation-managed template instead of an inline draft; resolution
precedence is deliberately not implemented.

The current Supabase template's company wording/fixed logo host and the
invitation landing page's company branding are legacy/current-installation
branding, not defaults for this new architecture. They remain unchanged and
must become installation-configurable when the future deployment path is
implemented. The existing invitation APIs contain no company sender/domain
constants. Application delivery will not require Supabase as its email mailer;
this foundation does **not** provide non-Supabase authentication or abstract the
identity provider itself.

New Message is visibly disabled: draft persistence is API-only foundation, not
a compose screen. No sending, template rendering, Select All, bulk messaging, incoming
webhooks, retries, Follow-Up integration, ACS, or background worker exists.
User Management/authentication, contact-book behavior, compliance, COI/myCOI,
Compliance Sync, and PWC/BRC workers are unchanged.

### Contractor-centric operational timeline

**Operations > Contractor Activity Log** reuses `/activity-log` with contractor
search/selection and a newest-first timeline composed at read time from
`activity_log`, `contractor_followups`, and the existing Communications summary
projection. No records are copied, created, or synchronized between sources.
No migration or history table is added.

`GET /api/activity-log/contractors` requires `activity:view` and exposes only
contractor ID/name for selection, including inactive contractors; it does not
grant access to contractor master/contact details. Search and pagination are
server-side. `GET /api/activity-log?contractor_id=<id>` requires `activity:view`;
it independently checks `followups:view` and `communications_summary:view`
before querying those sources. Activity access alone never returns Follow-Ups
or Communications. Source read failures are explicit errors, not empty success.

The timeline reads existing Follow-Up ID, date, method, subject, status and
related-item label without notes or new management controls. A Follow-Up whose
method is Email or Text is not proof that SubTracker sent a message. The
Contractor Card remains the place to Add/Edit, change status, resolve/close,
work Active Follow-Ups and view Follow-Up History; none of that workflow changes.

Communication entries reference their authoritative message ID and include
only the approved safe summary fields. Filtering uses an inner
`communication_contractors` embed before pagination, while retaining complete
contractor/project labels from the ordinary summary projection. The shared
summary reader enforces Communications Summary View for both administrative
history and the operational timeline. View Details/Delivery Details call the
existing independently authorized Content/Delivery APIs. No recipient
destinations, message body, provider IDs or failures appear in summary responses.
Administration > Logs remains unchanged.

Activity/Follow-Up dates are date-only; their timeline position is midnight UTC
on the recorded date, with creation timestamp and stable source/ID tie-breaks.
Communication position is its creation timestamp. Each page merges up to 51
rows per authorized source and returns the newest 50. Per-source positions
advance only for returned entries, so Load Older Entries does not skip records
from another source. As with ordinary offset pagination, refresh the timeline
after concurrent source edits or inserts.

### Synthetic validation

- `node scripts\test-communications.mjs`: real server authentication/permission
  guards with synthetic clients, API projections, independent capabilities,
  request validation, configuration errors and permission-grid persistence.
- `node scripts\test-communications-db.mjs`: real migrations and database
  functions in isolated PGlite, rollback, denied defaults, grants/RLS, ownership,
  revisions, atomic failures, statuses and immutable historical snapshots.
- `$env:TEST_APP_URL='http://localhost:<port>'; node scripts\test-communications-ui.mjs`:
  Playwright with a separate synthetic browser session, intercepted APIs/auth,
  configuration persistence, saved status, view-only/error states, history
  filters and independent Content/Delivery/role-grid behavior.
- `node scripts\test-communications.mjs` also tests activity source authorization,
  contractor-scoped Communications queries before pagination, and multi-source
  pagination without gaps/duplicates or writes.
- `$env:TEST_APP_URL='http://localhost:<port>'; node scripts\test-contractor-activity-ui.mjs`:
  intercepted contractor selection/search, timeline source visibility,
  chronological paging, permission-specific details, errors and contractor changes.
- Existing `node scripts\test-active-followups.mjs` and the intercepted
  `scripts\test-followup-related-items-ui.mjs` exercise Contractor Card
  Add/Edit/status/Active/History behavior without changing live Follow-Ups.

Use existing PGlite/Playwright installations or `PGLITE_MODULE` /
`PLAYWRIGHT_MODULE`. Tests never apply migrations to Supabase, send messages,
configure Azure or mutate live contacts/users.

## Step 6A - Notifications configuration foundation

Email Communications > Notifications persists installation-level reminder
rules and displays the independent **Automated Email** / **Automated SMS** master
states. Controls are in Administration Settings. It does not scan expiration dates, generate Communications drafts,
create queue items, dispatch messages, start workers, or contact providers.

Apply `supabase\20261029_notification_configuration.sql` after the four Step 5
migrations. Its expected production schema objects were confirmed read-only at
the Step 6 checkpoint; development did not execute production SQL. It creates
only reminder configuration and two
service-only configuration functions. It does not alter compliance, non-expiring
NJ/NY BRC handling, contact books, Follow-Ups, Activity/Communication Logs,
invitation behavior, permissions, existing workers, or message tables.

Initial 90/60/30 offsets are seeded as database configuration rows with both
Email and SMS **false**. They are not application/runtime constants and are
never recreated by page loads. Installations can edit, add or remove intervals,
including removing every rule. Days Before Expiration must be a positive int32.
There is **no Active column, checkbox, or independent activation state**:

- Email OFF + SMS OFF = **Inactive**.
- Either channel ON = **Active configuration**, not operational delivery.
- Clear both channels to deactivate while preserving the rule; removal requires
  confirmation and deletes configuration only, never Communications/history.
- A partial unique index prevents duplicate **active** expiration offsets,
  including simultaneous conflicting saves. Inactive duplicates are allowed.

Rules have revision, created/updated timestamps and optional non-secret template
reference. References are future identifiers only; the invitation-specific
template draft is not reused as a reminder renderer. No rendering, recipient
lists, provider choice, company template or generated message is stored here.

Master flags reuse `communication_channel_settings.automated_enabled`: the
Email/Text Messaging tabs and Notifications edit the **same saved controls**,
not competing copies. Step 5 defaults are OFF; the migration leaves any
explicitly saved values intact. Saving masters changes only those flags,
revisions and update metadata, atomically across both channels; sender,
provider and other configuration remain unchanged. Concurrent changes from
another tab cause an explicit revision conflict requiring reload.

`reminderIsActive` and `reminderChannelConfigured` are pure configuration checks.
The latter requires both a rule channel and that channel's master ON. Neither
is a send authorization or delivery implementation. All API loads explicitly
return `execution_enabled: false`. Future Email/SMS execution must additionally
check channel enablement, an operational/configured provider, eligible
recipients, valid required message data, and SMS consent/eligibility where
applicable. There is no path from configuration saves to message generation.

API boundaries:

- `GET /api/admin/notifications`: Settings View; persisted rules and minimal
  automation flags/revisions only. Missing migration/read failures are errors,
  not display defaults or empty-success fallbacks.
- `PATCH /api/admin/notifications`: Settings Manage; atomic master flags.
- `POST /api/admin/notifications/reminders`: Settings Manage; create rule.
- `PATCH /api/admin/notifications/reminders/:id`: Settings Manage; edit with revision.
- `DELETE /api/admin/notifications/reminders/:id`: Settings Manage; confirmed
  configuration removal with revision.

Reminder tables have RLS enabled and no anon/authenticated access; service role
has SELECT but no direct mutation grants. SECURITY DEFINER functions use a fixed
search path, independently verify the Active actor's Settings Manage permission,
validate inputs and enforce revisions. APIs take actor IDs from verified
sessions, not request bodies. Administration audit entries record actions/field
names; audit failures are explicit even if the separate configuration transaction
persisted. Reload configuration before retrying any failed save.

Validation:

- `node scripts\test-communications.mjs` includes Notifications API access,
  validation, error handling and the full master/channel configuration truth table.
- `node scripts\test-notifications-db.mjs` uses isolated PGlite for the real
  migration/functions, rollback, defaults, preservation, CRUD, duplicate active
  offsets, concurrent-revision protection, grants/RLS and unchanged history.
- `$env:TEST_APP_URL='http://localhost:<port>'; node scripts\test-notifications-ui.mjs`
  intercepts every auth/API request and rejects draft/queue/invitation/provider
  calls while exercising configuration, permissions, persistence and errors.

## Style 3 Dashboard

The Dashboard's assigned-contractor population consists of active contractors
with an active assignment on an active project. Overall contractor categories
count contractors, while diagnostic requirement assessments remain separate and
are not used as the overall denominator. The NJ PWC monitoring authority is
selected through the existing eligibility configuration; the Dashboard does
not infer applicability from a current record. Other active requirements and
current insurance lines remain outside the initial overall scope until an
applicability authority is available. Retired COI is excluded.

The paginated, read-only `dashboard_nj_pwc_eligibility` projection delegates to
the existing monitoring function and is executable only by `service_role`.
The authenticated Dashboard endpoint additionally checks Dashboard,
Contractors, Projects and Compliance access. The migration
`supabase\20261214_style3_dashboard_eligibility.sql` was installed in production
with explicit approval for local validation. If the projection is unavailable,
the Dashboard displays an unavailable state rather than inferred data.
Project work types, company-wide open follow-ups, recent Email Communications
and primary contacts use their respective existing data sources and permissions.
Recent email subjects and recipient names use the existing content-protected
history endpoint (up to three messages); users with summary-only access see
restricted placeholders and no content requests are made.
Overall contractor compliance uses one contractor-level denominator: active
contractors with an active assignment on an active project. The initial,
explicitly scoped calculation covers FEIN, NJ BRC, and applicable NJ PWC only.
Unknown state or eligibility is Needs Review; it is not inferred as compliant
or non-compliant. The KPI and donut use the same compliant-contractor rate and
show counts and percentages for all four mutually exclusive categories. This
is not an all-requirements compliance rate.
Follow-up dates are not modeled as due dates, so the Dashboard shows past dates
and dates in the current local calendar week rather than claiming overdue tasks.
KPI cards and panel View All controls navigate to their corresponding
application sections. The status filters, PWC Missing project drill-down, known
exceptions and assigned-contractor directory are available from the secondary
Review Details control on the Compliance Rate KPI. Expiring Soon links to Compliance without a filter:
that page does not currently expose an authoritative expiration URL filter.
The Active Contractors KPI uses the live count of all active contractors and
separately shows active contractors assigned to active projects. The expiration
preview shows up to three current, applicable items from the selected cumulative
1–30, 1–60 or 1–90 day window; Compliance remains the full workflow.

Contractor Growth is a keyboard-accessible link to Contractors and shows the
live current-month counts of active contractors and active contractors with
active assignments on active projects. It does not use imported creation dates
to reconstruct historical populations. A future,
separately approved snapshot checkpoint should capture both counts atomically at
an explicitly defined monthly cutoff. A service-only, idempotent capture should record the actual
capture time and definition version, make missed months visible rather than
backfill them, and expose read-only results under Dashboard permissions. If
activation events are unavailable, omit any new-contractor series. Design, scheduler,
permissions, merge handling and production installation require separate review;
no snapshots or scheduled jobs are created by this Dashboard.

Focused validation: `node --test scripts\test-style3-eligibility-db.mjs`,
`node scripts\test-style3-eligibility-api.mjs`,
`node scripts\test-style3-dashboard-compliance.mjs`,
`node scripts\test-style3-project-metrics.mjs`, and the intercepted browser test
`node scripts\test-style3-dashboard-ui.mjs`. The database test uses isolated
PGlite and does not apply the migration to Supabase.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
