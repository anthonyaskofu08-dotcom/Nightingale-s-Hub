# Consolidation checkpoint — 17 December 2026

> This is the current repository status. Earlier dated checkpoints below are retained as historical implementation notes.

- The single source branch is now `main`.
- PR #13 was squash-merged as `28286766ef71d22f02a41fde0e6a657b7da5ca78`. This includes the corrected Global Admin direct school-creation workflow and the consolidated application work.
- PR #3 was retargeted to `main` and squash-merged as `aa7c4375de67db956ce7edc5bd6f84348d4223b0`. Its read-only live-schema audit, migration ledger and reconciliation notes are now in the same project.
- Superseded PRs #1 and #2 were closed without merging. The old branch history is not being treated as a second active application.
- The consolidated PR #13 CI passed before merge. CI for the new `main` commits is running separately; do not treat the earlier PR check as proof that the post-merge run has completed.
- No Supabase migration, Edge Function, Auth/SMTP setting, secret, production record, or Netlify deployment was changed by this consolidation.
- Production rollout remains blocked pending full schema/object reconciliation, migration dependency validation, required secrets (including LiveKit), and explicit deployment approval.

## Remaining rollout work

1. Complete column, constraint, index, RLS, grant, trigger, function-body and storage-policy parity checks against production; do not use `supabase db push` or replay migrations solely because the remote migration ledger is empty.
2. Produce and validate a forward-only migration set in dependency order against a disposable database.
3. Review and approve the exact migration and Edge Function deployment plan before touching production.
4. Configure required service secrets and verify real user workflows after deployment.
5. Complete email-delivery/SMTP verification and account-lifecycle testing before relying on public institution registration.

---

# Current completion checkpoint — 15 December 2026

> This section supersedes the older recovery notes below. Those notes describe an earlier local branch and are retained as historical context.

- Working branch: codex/completion-polish-20261215, created directly from the latest inspected main baseline.
- Baseline main commit at branch creation: 984d04c2fad5ed58ae9553392fd81eeb5ff20959.
- Latest verified branch commit: e8af0dd479def54e5e08f3d3d66e527d645af4bc.
- GitHub Actions run 359 passed: production build, Vitest suite, and Deno type checks for the changed Supabase Edge Functions, including Assignment Research.
- No merge, production deployment, Supabase migration, Edge Function deployment, secret change, or pseudo-school record creation has been performed.

## Completion work in this branch

- Study Material processing now creates both simplified notes and a separate practice-question set. Each automatic response has its own generation key so worker retries are idempotent.
- Shorts upload now shows immediate and inline upload/moderation feedback; the video feed remains the primary page content and upload controls remain below it.
- Student navigation matches the approved nine destinations; My Profile remains in the top-right account menu.
- Added lecturer My Subscription access, configurable platform plans, user subscription requests, manual payment-reference submission, Global Admin verification, and atomic payment verification/activation.
- Central Library notes are subscription-gated for lecturer/tutor roles in both the Library UI and a forward-only RLS migration. Institution teaching materials remain under their existing institution-scoped access rules.
- Independent lecturer classes now use the embedded LiveKit classroom instead of requiring Google Meet. Invited students can see eligible classes in Timetable and Classroom, join the same in-app room, use realtime chat, and have attendance recorded. Camera and microphone start off.
- Added forward-only migrations for lecturer Library subscription access, atomic subscription payment review, and independent-class LiveKit attendance/chat/invite access.
- Added Deno type checks to CI for the changed Edge Functions. A Deno 2 nodeModulesDir auto config resolves the existing pdfjs-dist npm dependency used by document processing.

## Remaining real-world dependencies and verification

1. **Database reconciliation and approval:** the production migration history/schema is not yet reconciled with the repository migration chain. The new migrations are source files only. Do not apply them with db push or otherwise until the full live-schema comparison, dependency validation, and explicit approval are complete.
2. **Edge Function deployment:** production currently has older versions of process-knowledge-material and generate-student-learning-response; the new manage-platform-subscriptions and create-live-classroom-token functions are not deployed. Deploy only after their migrations and secrets are ready and the user approves.
3. **LiveKit configuration:** configure LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET in Supabase before enabling the in-app classrooms. LiveKit Egress recording, recording consent, and recording storage are not wired yet.
4. **Payments:** the subscription workflow currently supports M-Pesa/bank/other transaction-reference submission and manual Global Admin verification. Automated Safaricom STK Push/card-provider processing is not connected. Plan amounts are configurable by Global Admin; no prices are hardcoded.
5. **Institutional licensing:** lecturer central Library access currently requires an individual active subscription. Institution-wide licence exceptions and pricing rules remain to be designed before launch.
6. **Pseudo-school verification:** create the pseudo-school later to verify institution membership, programme/unit offerings, lecturer allocations, student enrolment, timetable visibility, assessments, physical marks, result release, notifications, and institutional finance end to end. No pseudo-school data has been created.
7. **Live user acceptance:** after migrations/functions/secrets are approved and configured, verify the complete upload, payment, classroom, academic, and role-specific workflows using real test accounts. Current CI does not replace these live workflow checks.

## Production observations from the read-only audit

- Production has independent_lecturer_classes, but its current meeting URL constraint requires a Google Meet URL; the new migration changes this to allow native in-app classes.
- Production knowledge_library_resources currently has one published-resource SELECT policy; the new lecturer subscription policy replaces that policy rather than adding a permissive policy beside it.
- Production does not yet have platform_subscription_plans or student_platform_subscriptions.
- Production Edge Functions include the older knowledge-processing functions but do not yet include manage-platform-subscriptions or create-live-classroom-token.
- These are read-only observations. No production data or configuration was modified.

---

# Nightingale's Hub Implementation Status

Updated: 2026-12-15
Branch: codex/completion-polish-20261215


## Recovery checkpoint

- The active branch is the local recovery branch `codex/full-implementation-20261211`; the original branch remains unchanged.
- No commit, stash, reset, clean, or destructive Git operation was run. Existing modified files, untracked files, backups, ignored `.env.local`, `dist`, `node_modules`, and Supabase temporary files remain preserved.
- Root-level untracked `public/`, `src/`, and `supabase/` outside `next/` were left untouched.
- No remote database, Edge Function, authentication setting, secret, storage bucket, or deployment was changed. All new migrations remain local source files.
- There is no known partial remote operation. A previous PowerShell route-edit parse error occurred before execution; the corrected route edit is present.

## Implemented locally

- Fixed the app-shell enrolment year TypeScript error and passed the authenticated user ID to the app shell.
- Student display-name profile updates persist through Supabase Auth and expose save feedback.
- Added owner-scoped saved Knowledge Library resources, service access, and a student catalogue/saved-resource screen.
- Added owner-scoped research project persistence and a writing screen with outline, basic formatting, word count, manually entered APA reference data, citations, Word-compatible `.doc` export, and browser print-to-PDF.
- Connected formal Assignments separately from Assignment Research; research drafts can reference a published assignment.
- Repaired assignment repository mappings for submission filenames, file sizes and review maximum marks to match the existing database columns.
- Replaced raw lecturer institution/programme/level IDs with live teaching authorizations and active catalogue choices; rubric criteria now persist and display.
- Added a local assessment migration with RLS, isolated answer keys and attempt snapshots, server-time attempt lifecycle RPCs, autosave, objective marking, manual marks, result release and published answer review.
- Tightened assessment updates to drafts, blocked post-release mark changes, constrained status transitions and made result release one-time.
- Added student and lecturer Examination Centre screens for assessment authoring, question banks, timed attempts, marking, released marks and configured answer review.
- Added a source-grounded AI Nursing Tutor Edge Function with owner-scoped conversation history, trusted resource provenance, and per-user request throttling. It requires isolated deployment and provider configuration to verify.
- Added event-backed owner-scoped notifications for assignment publication/submission/feedback and assessment publication/submission/results.
- Connected Progress Centre to released assessment results and assignment reviews.
- Added SQL security contracts for assessment, tutor history/rate limits and notification ownership.
- Added owner-scoped targeted Knowledge Engine retry for failed/stalled items, retaining the existing attempt cap and avoiding fabricated responses.
- Added private assignment brief storage policies and brief upload/download operations. Linked research drafts can now be submitted through the formal assignment repository as a Word-compatible document.
- Added Clinical Case Studies persistence: global-admin authoring/publication, published case reading, and private student reflection save/completion.
- Added a persistent Publications catalogue and private student reading lists, with bibliographic metadata, editorial drafts, publication controls and access-scoped reads.
- Added institutional terms, academic unit offerings, student unit enrolments, and lecturer allocations connected to the existing programme, learning-level, student and staff records. The global catalogue now supports unit authoring; institution administration supports term/offer management and student/staff allocation.
- Added restricted academic membership validation and audit triggers for academic structure, enrolment, teaching allocation, case-study and publication changes.
- Connected lecturer subject and student-activity views to allocated unit offerings. Class roster data is returned by an authenticated server-side RPC limited to the lecturer's allocated class and exposes names/admission numbers only.
- Linked formal assignments to lecturer-allocated unit offerings. Student visibility and submission require enrolment in the linked offering; unlinked historical assignments retain their previous programme/year access path.
- Linked assessments and question-bank entries to lecturer-allocated unit offerings through nullable foreign keys, preserving legacy records. Assessment authoring now requires a selected allocation and derives the programme, level, year and term from SIS; question selection is limited to the same offering.
- Updated assessment RLS, item scope validation and the server-side attempt-start RPC so linked assessments require an active SIS unit enrolment and institutional student membership. Legacy assessments retain the previous programme/year access path.
- Examination Centre now loads and displays students' enrolled units. Released assessment results now carry offering identity and Progress Centre labels them with the student's academic year and semester.
- Progress Centre now maps assignment submissions back to their allocated unit offering and term when available, with legacy programme/year fallback labels.
- Nursing Catalogue now offers subject, programme-level, resource-type and concept filters; search includes the stored catalogue path, which is also shown while browsing resources.
- Institutional invitation, setup and password-recovery link generation now requires a validated `APP_ORIGIN`; no request-supplied origin is used to construct account links.
- Assignment and assessment publication notifications target SIS-enrolled students for linked coursework and check active institutional membership; legacy programme/year delivery is preserved. Migration: `20261211240000_notification_sis_scopes.sql`.
- Research export and research-to-assignment submission now generate a real OpenXML `.docx` package using the directly declared `fflate` dependency; PDF print and the existing secured assignment upload remain available.
- Added private student Learning Activity history: published resource opens use a validated RPC, while assignment submissions, released feedback, assessment submissions and results are recorded by transactional triggers. Client-side event writes are denied. Migration: `20261211250000_student_learning_activity.sql`.
- SIS progression now permits institution administrators to transition enrolled unit records once to completed or withdrawn through an audited RPC. Authenticated direct updates/deletes are revoked, preserving historical enrolments. Migration: `20261211260000_sis_progression.sql`.
- Progress Centre shows enrolled, completed and withdrawn unit history alongside term, programme, level and year.
- Added a local assessment/SIS security contract for nullable legacy links, server-side enrolment checks, private result access and SIS identity in result records.
- Added institution-managed historical transcript records with verified-student scoping, offering-to-catalogue validation, source references, append-only corrections, administrator audit events and student-owned transcript access. Migration: `20261211270000_historical_academic_records.sql`.
- Changed assessment question-set replacement to a single transactional RPC with author/draft ownership, duplicate selection, question publication/draft ownership and unit-offering scope validation. Migration: `20261211280000_atomic_assessment_question_sets.sql`.
- Added a persistent timetable/classroom schedule tied to active SIS unit offerings, with lecturer allocation and administrator controls, enrolled-student reads, HTTPS meeting-link validation, audit events and schedule/cancellation notifications. Student, lecturer and institution-admin navigation now opens the timetable workspace. Migrations: `20261211290000_timetable_class_sessions.sql`, `20261211300000_timetable_notifications.sql`.
- Added institution announcements with draft-to-published workflow, audience-scoped RLS, active membership/role checks, audit events and owner-only notifications. Student, lecturer and institution-admin navigation now opens the announcements workspace. Migration: `20261211310000_institution_announcements.sql`.

## Verification

- TypeScript check passed: `node_modules/.bin/tsc.cmd --noEmit -p tsconfig.app.json`.
- Vitest passed: 15 tests across 3 files.
- Vite production build passed to `.verify-build-20261211-7`; existing `dist/` was not overwritten. Earlier isolated verification builds are retained.
- Deno type-check passed for `supabase/functions/student-nursing-tutor/index.ts` and `supabase/functions/process-knowledge-material/index.ts` before dependency restoration.
- Recovery verified lockfile-pinned Vitest 5.1.0 after offline dependency restoration; the lockfile was not changed.
- Post-Publications TypeScript check passed, Vitest passed 15/15, and Vite build passed to `.verify-build-20261211-8`.
- Institutional academic UI TypeScript check passed, Vitest passed 15/15, and Vite build passed to `.verify-build-20261211-10`.
- Lecturer roster UI and academic membership/audit updates passed TypeScript, Vitest 15/15, and Vite build to `.verify-build-20261211-11`.
- Assignment-to-unit-offering changes passed TypeScript, Vitest 15/15, and Vite build to `.verify-build-20261211-12`.
- Assignment compatibility guard retains existing lecturer workflows when the SIS migration has not yet been applied.
- Assessment/SIS UI, answer-key authorization, result mapping and Progress Centre changes passed `node_modules/.bin/tsc.cmd --noEmit -p tsconfig.app.json` with no reported errors.
- Assessment/SIS UI and Progress Centre passed a Vite production build to `.verify-build-20261211-13`; existing `dist/` was not overwritten.
- Assignment-to-SIS Progress Centre mapping passed TypeScript and a Vite production build to `.verify-build-20261211-14`; existing `dist/` was not overwritten.
- Catalogue facet and path navigation passed TypeScript and a Vite production build to `.verify-build-20261211-15`; existing `dist/` was not overwritten.
- DOCX generation/submission changes passed TypeScript and a Vite production build to `.verify-build-20261211-16`; existing `dist/` was not overwritten.
- Learning Activity UI and service changes passed TypeScript and a Vite production build to `.verify-build-20261211-17`; existing `dist/` was not overwritten.
- SIS progression management UI passed TypeScript and a Vite production build to `.verify-build-20261211-18`; existing `dist/` was not overwritten.
- Full current TypeScript check and Vite build passed after adding withdrawn-unit history; output is in `.verify-build-20261211-19` and existing `dist/` was not overwritten.
- Invitation, setup and recovery Edge Functions passed `deno check`; none were deployed.
- SIS-aware assignment and assessment notification triggers/contracts are prepared locally and have not been run against a database.
- Assessment/SIS SQL migration and security contract are prepared locally; they have not been run because local PostgreSQL/Docker is unavailable. No remote database was contacted.
- SQL migration execution and SQL contract tests have not run: local PostgreSQL/Docker is unavailable. No remote database was contacted.
- No authenticated workflow or browser integration test has run.
- Historical transcript, atomic question-set, timetable and announcement UI changes passed the TypeScript check in this recovery turn; their SQL and authenticated workflows have not been verified against an isolated database.
- Recovery continuation TypeScript check passed: `node_modules/.bin/tsc.cmd --noEmit -p tsconfig.app.json`.
- Recovery Vitest passed: 15 tests across 3 files using `npm.cmd test -- --reporter=dot`.
- Recovery production Vite build passed to `.verify-build-20261211-20`; after the announcement institution-selector fix, typecheck passed again and Vite build passed to `.verify-build-20261211-21`. Existing `dist/` was not overwritten.
- `git diff --check` passed without whitespace errors (Git printed existing LF/CRLF normalization warnings only).

## Known limits

- Research sources and APA details are entered by students and not externally verified; authenticated DOCX submission remains unverified.
- Catalogue currently reads published central Knowledge Library resources; institution-specific publication of programmes, units and semester catalogue management remains incomplete.
- Timed attempts use server-recorded deadlines; expiry is submitted when the client reaches the deadline or reconnects and invokes the server RPC. There is no deployed background expiration worker.
- Assignment brief storage policies are prepared locally; student submission attachments and true DOCX handling remain incomplete.
- Publication and clinical-case migrations and live authenticated workflows are unverified because no isolated database test environment is available.
- SIS term/unit/allocation migration and RLS contract are prepared but have not been applied or executed; lecturer and student assignment workflows require isolated verification.
- Tutor calls require the local migration, Edge Function deployment in an isolated environment, and configured approved-provider secrets.
- Notifications cover assignments and assessments for legacy and SIS-linked coursework, timetable class sessions, and institution announcements; finance and other institutional events remain unconnected.
- Historical transcript entry currently uses single-record administration; bulk validated import, exportable official transcript generation and registrar approval workflow remain outstanding.
- Timetable supports scheduling and cancellation with an optional HTTPS meeting link; provider API integration, attendance, recurring sessions, room conflict detection and institutional timezone policy remain outstanding.
- Announcements support one-time publication to students, teaching staff or all institution members; scheduling, acknowledgement tracking, attachments and platform-wide announcements remain outstanding.
- Assessment, tutor and notification changes are not production-ready until local SQL execution/security review and non-production workflow testing succeed.

## Next task

Next: continue with the institutional finance foundation checkpoint below: isolated SQL validation, then fee structures/invoices and verified payments. Keep this separate from platform subscription billing. Also find or create an approved isolated PostgreSQL/Supabase environment to execute all pending local migrations and security contracts; never connect to production for this verification.

## Remaining scope

Assessment completeness and verification; Knowledge Engine retry/error verification; clinical-case, publication, SIS, historical transcript, timetable and announcement isolated workflow verification; institutional finance invoices, fee schedules, student balances, verified payment lifecycle, allocations, expenses, budgets and reports; platform subscription entitlements; broader granular permissions; Live Classroom provider decision/integration; bulk historical transcript operations; cross-module integration; responsive and end-to-end/security verification; final branding.

## Latest recovery point

- Last completed task: added audited, append-only SIS progression transitions and exposed all enrolment outcomes in student history. Verification: TypeScript passed and Vite output is in `.verify-build-20261211-19`; account-link Edge Functions passed `deno check`. SQL execution and full integration tests remain pending an isolated database environment.
- Recovery continuation: added historical transcript schema, secured RPC and student/institution administration UI; made assessment question-set replacement atomic; and added SIS-scoped timetable/classroom scheduling and audience-scoped announcements with notifications. Vitest (15/15), TypeScript and Vite production builds passed; no database was contacted. SQL and authenticated workflows still need isolated validation.
- No migration was applied to any database. No production operation was partially applied.

### Institutional finance foundation · 2026-12-11

- Added a tenant-specific finance permission map and `institution_finance` role. Institution administrators grant/revoke permissions through audited RPCs and cannot grant themselves access. Finance authorization requires an active institution membership, active finance role, and specific permission; global-admin status is not a finance-data bypass.
- Added tenant chart of accounts, open/closed periods, double-entry journals/lines, isolated financial audit rows, balanced-draft creation, distinct-person approval, ledger posting, period close, and append-only reversal journals. Direct client writes are revoked; privileged transitions are RPC-only and run transactionally.
- Added server-calculated dashboard totals for posted ledger income, expenditure and balances of explicitly designated cash-equivalent asset accounts; added real chart, period, journal, approval/posting UI and finance personnel assignment UI. Existing platform subscription billing remains separate.
- Payment confirmation/integration, student fee schedules/invoices/balances, scholarships, receipts, cash collection, expenses, budgets, reconciliation reports, trial balance/export and campus/programme reporting are not implemented. No payment provider was fabricated or activated.
- Files added: `src/modules/shared/InstitutionFinanceWorkspace.tsx`, `src/services/finance/ledgerMath.ts`, `src/services/finance/ledgerMath.test.ts`, `supabase/migrations/20261211320000_institution_finance_foundation.sql`, `supabase/tests/institution_finance_security_contract.sql`.
- Existing files also changed for finance routing/identity: `src/data/models.ts`, `src/components/Sidebar.tsx`, `src/components/Topbar.tsx`, `src/app/App.tsx`, `src/modules/shared/ModuleWorkspace.tsx`.
- Finance-specific Vitest coverage checks balanced journal math, invalid lines, and actual-ledger summary calculations. Combined suite now passes 18 tests across 4 files.
- Current TypeScript check passed: `node_modules/.bin/tsc.cmd --noEmit -p tsconfig.app.json`.
- Current production Vite build passed to `.verify-build-20261211-22`; pre-existing `dist/` remains untouched.
- SQL security contract and all SQL runtime paths remain unexecuted because no isolated PostgreSQL/Supabase instance is available. The migration must receive SQL/security review before any non-production application.
- Known database-review points: verify existing `role_assignments` constraint names against the live schema in an isolated clone; confirm PostgreSQL support for the JSONB field-difference expressions and RLS/security-definer behavior; run two-user approval/post/reversal and cross-institution access tests. No production action is approved.

### Finance continuation tasks, in order

1. Validate migration and security contract in a disposable isolated Supabase database, including no implicit global-admin access, no self-grant, institution boundaries, balanced posting, duplicate idempotency key, approval separation, posted immutability and reversal.
2. Add institutional fee structures/schedules and student-specific invoices linked to active/historical academic identity without editing academic records; implement invoice totals, discounts/scholarships/adjustments and clearance state server-side.
3. Add pending/unallocated payment records with channel/reference uniqueness, independent verification, invoice allocation, receipt generation, refunds/reversals and reconciliation. No entered reference or uploaded document may mark a payment as successful.
4. Implement expenses/payees/supporting documents, two-person approvals, income, budget periods, opening balances and full trial balance/general ledger/financial statements.
5. Add student-owner financial statement UI, finance reports/filters, notifications and broader granular finance role/access workflows. Add isolated DB tests for all requested cases; only integrate payment APIs after provider and credentials are explicitly configured.

## Comprehensive recovery checkpoint · 2026-12-11

### State and preservation

- Continue in `C:\Nightingale-Working-20261205\next`, branch `codex/full-implementation-20261211`.
- This checkpoint supplements all completed-feature bullets above; they describe the existing local implementation through SIS progression plus this recovery continuation.
- No Git reset/clean/stash/commit was run. All existing tracked modifications, untracked files, backups, `.env.local`, `dist`, `node_modules`, and `.verify-build-20261211*` directories are preserved.
- Root-level `..\public`, `..\src`, and `..\supabase` are outside `next/` and were left untouched.
- No local or remote database was contacted. No migration, Edge Function, secret, storage, auth setting, production data, or deployment was changed.

### Recovery continuation features and files

- Historical transcript: `src/services/supabase/institutionAcademic.ts`, `src/modules/institution-admin/InstitutionAcademicManagement.tsx`, `src/modules/student/StudentProgressWorkspace.tsx`, `supabase/migrations/20261211270000_historical_academic_records.sql`.
- Atomic assessment question set: `src/modules/shared/ExaminationWorkspace.tsx`, `supabase/migrations/20261211280000_atomic_assessment_question_sets.sql`.
- Timetable/classroom and notifications: `src/data/models.ts`, `src/components/Sidebar.tsx`, `src/app/App.tsx`, `src/modules/shared/ModuleWorkspace.tsx`, `src/modules/shared/TimetableWorkspace.tsx`, `supabase/migrations/20261211290000_timetable_class_sessions.sql`, `supabase/migrations/20261211300000_timetable_notifications.sql`.
- Institution announcements: `src/modules/shared/AnnouncementsWorkspace.tsx`, `src/modules/shared/ModuleWorkspace.tsx`, `src/components/Sidebar.tsx`, `supabase/migrations/20261211310000_institution_announcements.sql`.
- Recovery tracking: `IMPLEMENTATION_STATUS.md`.

### Full existing modified-file inventory

- Modified tracked files: `package.json`, `package-lock.json`, `src/app/App.tsx`, `src/components/Sidebar.tsx`, `src/components/Topbar.tsx`, `src/data/models.ts`, `src/modules/global-admin/GlobalAdminScreens.tsx`, `src/modules/institution-admin/InstitutionAdministration.tsx`, `src/modules/lecturer/LecturerAccountScreens.tsx`, `src/modules/shared/AssignmentWorkspace.tsx`, `src/modules/shared/ModuleWorkspace.tsx`, `src/modules/shared/moduleNavigation.test.ts`, `src/modules/student/StudentAccountScreens.tsx`, `src/modules/student/StudentMaterialsWorkspace.tsx`, `src/services/repositories/assignmentRepository.ts`, `src/services/supabase/studentMaterials.ts`, `src/styles/global.css`, `src/styles/module-workspace.css`, `supabase/functions/_shared/core.ts`, `supabase/functions/create-institutional-invitation/index.ts`, `supabase/functions/institutional-recovery-link/index.ts`, `supabase/functions/process-knowledge-material/index.ts`, `supabase/functions/verify-institutional-record/index.ts`.
- Added implementation files: `IMPLEMENTATION_STATUS.md`, `change-supabase-password.ps1`, `src/modules/institution-admin/InstitutionAcademicManagement.tsx`, `src/modules/shared/AnnouncementsWorkspace.tsx`, `src/modules/shared/ClinicalCaseWorkspace.tsx`, `src/modules/shared/ExaminationWorkspace.tsx`, `src/modules/shared/NotificationsWorkspace.tsx`, `src/modules/shared/PublicationsWorkspace.tsx`, `src/modules/shared/TimetableWorkspace.tsx`, `src/modules/student/StudentLibraryWorkspace.tsx`, `src/modules/student/StudentProgressWorkspace.tsx`, `src/modules/student/StudentResearchWorkspace.tsx`, `src/modules/student/StudentTutorWorkspace.tsx`, `src/services/docx/researchExport.ts`, `src/services/identity/auth.ts.before-redirect-fix.bak`, `src/services/supabase/clinicalCases.ts`, `src/services/supabase/institutionAcademic.ts`, `src/services/supabase/learningActivity.ts`, `src/services/supabase/publications.ts`, `src/services/supabase/studentLibrary.ts`, `src/services/supabase/studentResearch.ts`, `supabase/functions/student-nursing-tutor/index.ts`.
- Preserved untracked backups: `src/app/App.tsx.before-text-only-interface.bak`, `src/components/Sidebar.tsx.before-text-only-interface.bak`, `src/components/Topbar.tsx.before-text-only-interface.bak`, `src/modules/dashboard/Dashboard.tsx.before-text-only-interface.bak`, `src/modules/global-admin/GlobalAdminScreens.tsx.before-text-only-interface.bak`, `src/modules/identity/AuthScreens.tsx.before-text-only-interface.bak`, `src/modules/shared/ShortsWorkspace.tsx.before-text-only-interface.bak`, `src/modules/student/StudentScreens.tsx.before-text-only-interface.bak`, `src/services/supabase/studentMaterials.ts.before-idempotency-repair.bak`, `src/services/supabase/studentMaterials.ts.before-private-automation.bak`, `supabase/functions/complete-independent-registration/index.ts.before-localhost-cors.bak`, `supabase/functions/generate-student-learning-response/index.ts.before-idempotency-repair.bak`, `supabase/functions/generate-student-learning-response/index.ts.before-private-automation.bak`, `supabase/functions/process-knowledge-material/index.ts.before-private-automation.bak`.

### Full locally added migration inventory

`20261211120000_student_saved_resources.sql`, `20261211130000_student_research_projects.sql`, `20261211140000_assessments.sql`, `20261211150000_student_ai_tutor.sql`, `20261211160000_notifications.sql`, `20261211170000_assignment_brief_storage.sql`, `20261211180000_knowledge_targeted_retry.sql`, `20261211190000_clinical_case_studies.sql`, `20261211200000_academic_publications.sql`, `20261211210000_institution_academic_catalogue.sql`, `20261211220000_assignment_unit_offerings.sql`, `20261211230000_assessment_unit_offerings.sql`, `20261211240000_notification_sis_scopes.sql`, `20261211250000_student_learning_activity.sql`, `20261211260000_sis_progression.sql`, `20261211270000_historical_academic_records.sql`, `20261211280000_atomic_assessment_question_sets.sql`, `20261211290000_timetable_class_sessions.sql`, `20261211300000_timetable_notifications.sql`, `20261211310000_institution_announcements.sql`. All remain local and unapplied.

### Local SQL security-contract files

`supabase/tests/academic_catalogue_security_contract.sql`, `supabase/tests/assessment_security_contract.sql`, `supabase/tests/assessment_unit_offering_security_contract.sql`, `supabase/tests/assignment_unit_offerings_security_contract.sql`, `supabase/tests/knowledge_retry_security_contract.sql`, `supabase/tests/notification_security_contract.sql`, `supabase/tests/sis_progression_security_contract.sql`, `supabase/tests/student_learning_activity_security_contract.sql`, `supabase/tests/student_tutor_security_contract.sql`. These are untracked local contracts and have not executed; they predate this continuation.

### Verification results and resume commands

- Passed: `node_modules/.bin/tsc.cmd --noEmit -p tsconfig.app.json` (latest run after the final UI fix).
- Passed: `npm.cmd test -- --reporter=dot` → 3 files, 15 tests.
- Passed: `node_modules/.bin/vite.cmd build --outDir .verify-build-20261211-21` (latest build; `.verify-build-20261211-20` also passed before the final selector fix).
- Passed: `git diff --check` (only existing line-ending normalization warnings).
- Resume the same checks from the project root with the commands above. Use a new `.verify-build-20261211-22` output directory for the next build to preserve all prior artifacts and `dist/`.
- SQL verification remains blocked by the lack of an approved isolated PostgreSQL/Supabase environment. No SQL, authenticated workflow, or browser integration tests have run.

### Known bugs, security limits, and unfinished production functionality

- Every migration created in this implementation remains unexecuted. SQL grants, RLS policy interactions, trigger behavior and transactional workflows are not runtime-verified; the new historical transcript, atomic question-set, timetable, and announcements migrations especially require isolated SQL execution and security contracts.
- No authenticated or browser end-to-end workflow has run. TypeScript and Vite builds do not validate RLS or provider integration.
- Assessment completeness remains in progress: timeout finalization needs a reliable server-side worker/reconnect path; marking and attempt workflows need isolated multi-role testing; answer release/role revocation paths need security review.
- Historical transcripts support single-record entry/correction only; bulk import, registrar approval and official export remain unfinished.
- Timetable supports one-off scheduling/cancellation and optional HTTPS links only; provider integration, attendance, recurring schedules, room conflict detection and timezone policy remain unfinished.
- Announcements are institution-scoped and one-time publish only; scheduling, acknowledgement, attachments and platform-wide messages remain unfinished.
- Subscription entitlements, payment integrations, finance notifications and school accounting remain unfinished; do not invent prices, currencies or payment providers.
- Granular permission actions remain unfinished. Existing role-level authorization should not be weakened to shortcut this work.
- Live Classroom provider choice/integration is unresolved. Do not add provider secrets or external calls without an agreed provider and isolated configuration.
- Also unfinished: Knowledge Engine retry/error verification; clinical-case/publication/SIS isolated workflows; full institutional catalogue management; cross-module integration; responsive/browser/security review; final branding.
- No production deployments, remote migrations, production data changes, Edge Function deployments, secret changes, or auth/storage configuration changes are authorized by this checkpoint. Obtain explicit user approval before any such operation.

### Exact next tasks, in priority order

1. Obtain/confirm a disposable isolated Supabase/PostgreSQL environment; run all local migrations in order and every SQL security contract there, fix failures, and exercise student/lecturer/admin isolation. Never point at production.
2. Complete assessment server-side expiry, active authorization checks for publish/grade/release, and lecturer identity-safe attempt review; add isolated workflow coverage.
3. Finish SIS timetable conflict/timezone handling and test session notifications, cancellation, and audience visibility; decide whether the optional meeting URL is sufficient or a provider integration is required.
4. Implement granular permission actions with a reviewed role/action matrix, then retrofit high-impact management RPCs.
5. Define subscription/entitlement rules and finance data model with the user before implementing payment processing; continue school accounting only after its ledger/workflow requirements are defined.
6. Implement bulk validated historical transcript import/export and registrar approval, then finish Knowledge Engine verification, cross-module workflows, responsive/security review, and branding.

### Operations needing explicit approval

- Any remote database migration or production data change.
- Any Edge Function deployment, production deployment, secret/provider/auth/storage change.
- Any paid/external infrastructure setup or payment provider configuration.
- Use isolated non-production credentials only after their target and disposable data boundary are confirmed; never reuse production credentials for validation.
