# Nightingale's Hub — live Supabase schema reconciliation

**Target project:** `qiclldqchadsmbjgudif`  
**Repository branch reviewed:** `codex/accounting-live-classroom-completion-20261214`  
**Reconciliation patch branch:** `codex/supabase-live-schema-reconciliation-20261215`  
**Review date:** 2026-12-15  
**Scope:** Read-only discovery and deployment planning. No live database changes or Edge Function deployments were performed.

## Executive decision

**Do not replay all repository migrations and do not apply the staff-delegation migration directly yet.**

The live project is not an empty database. Its migration-history endpoint currently reports zero rows, while the public schema already contains a substantial application schema. Migration history therefore cannot be used as the source of truth for what is installed.

The current database must be reconciled by comparing actual object definitions—not merely table names—with the definitions and changes expected by the repository migrations.

## Live baseline observed

The Supabase metadata tools reported:

| Object | Live observation |
|---|---:|
| Public base tables | 48 |
| Public RLS policies | 63 |
| Public functions | 46 |
| Public non-internal triggers | 6 |
| Recorded Supabase migrations | 0 |
| Storage buckets | 3 |

Existing private buckets:

- `assignment-files`
- `nightingale-shorts`
- `student-study-library`

The live schema includes the identity/institution foundation, assignments, study materials, knowledge-engine objects, Shorts, the platform question bank, and student AI-tutor objects.

Examples of existing core tables include `profiles`, `institutions`, `institution_memberships`, `role_assignments`, `institutional_records`, `assignments`, `assignment_submissions`, `assignment_reviews`, `student_materials`, `knowledge_processing_queue`, `nightingale_shorts`, and `student_tutor_conversations`.

### Confirmed identity drift

The live `role_assignments.role` check constraint currently permits only:

- `independent_student`
- `institutional_student`
- `tutor`
- `lecturer`
- `institution_admin`
- `global_admin`

The new staff model also needs additional role/scope values, including independent staff/lecturer and institution staff/finance assignments. The live `institutions` table does not currently expose `school_code`.

This is a concrete schema mismatch, not simply a missing table.

### Confirmed missing feature foundations

The following tables required by later migrations were not present in the live inventory:

- Academic catalogue: `academic_units`, `institution_academic_terms`, `institution_unit_offerings`, `student_unit_enrolments`, `lecturer_unit_allocations`.
- Assessment engine: `assessments`, `assessment_questions`, `assessment_question_keys`, `assessment_items`, `assessment_attempts`, `assessment_attempt_items`, `assessment_attempt_keys`, `assessment_attempt_responses`, `assessment_audit_events`.
- Timetable: `institution_class_sessions`.
- Historical results: `historical_academic_results`.
- Announcements: `institution_announcements`.
- Finance: finance permissions, periods, accounts, journals, journal lines, audit, fee structures, invoices, payments, allocations, settings and bank reconciliation tables.
- New staff/hostel/class model: `institution_staff_access`, `institution_staff_counters`, `institution_staff_directory`, `institution_hostel_blocks`, `institution_hostels`, `institution_hostel_allocations`, `institution_hostel_condition_logs`, `independent_lecturer_classes`.

Other migrations add saved resources, research projects, notifications, case studies, publications, learning activity, student admission numbers and subscriptions. Their full object-level state must be checked before classifying each migration.

## Repository migration inventory

There are 51 SQL migration files in the reviewed branch. Their filenames and order are:

### Identity, security and assignments

1. `202611090001_stage1_identity_and_institutional_records.sql`
2. `202611100001_stage1_hardening.sql`
3. `202611110001_stage1_completion_hardening.sql`
4. `202611120001_stage1_recovery_linking_and_rate_cleanup.sql`
5. `20261112131032_assignment_management.sql`
6. `20261113052933_assignment_management_fixes.sql`

### Student library, knowledge engine and Shorts

7. `20261118110000_student_study_library.sql`
8. `20261127120000_knowledge_engine_foundation.sql`
9. `20261127123000_knowledge_concept_review.sql`
10. `20261127130000_knowledge_engine_automatic_reuse.sql`
11. `20261127140000_knowledge_library_resources.sql`
12. `20261127150000_knowledge_evidence_intelligence.sql`
13. `20261127153000_knowledge_concept_evidence_links.sql`
14. `20261127160000_student_learning_responses.sql`
15. `20261127170000_nightingale_shorts.sql`
16. `20261127174500_nightingale_shorts_registered_uploaders.sql`
17. `20261127180000_nightingale_shorts_uploader_role.sql`
18. `20261127183000_nightingale_shorts_moderation_recovery.sql`
19. `20261130100000_assignment_access_boundary.sql`
20. `20261130110000_learning_privacy_and_shorts_roles.sql`
21. `20261130120000_private_upload_automation.sql`

### Student academic services and academic catalogue

22. `20261211120000_student_saved_resources.sql`
23. `20261211130000_student_research_projects.sql`
24. `20261211140000_assessments.sql`
25. `20261211150000_student_ai_tutor.sql`
26. `20261211160000_notifications.sql`
27. `20261211170000_assignment_brief_storage.sql`
28. `20261211180000_knowledge_targeted_retry.sql`
29. `20261211190000_clinical_case_studies.sql`
30. `20261211200000_academic_publications.sql`
31. `20261211210000_institution_academic_catalogue.sql`
32. `20261211220000_assignment_unit_offerings.sql`
33. `20261211230000_assessment_unit_offerings.sql`
34. `20261211240000_notification_sis_scopes.sql`
35. `20261211250000_student_learning_activity.sql`
36. `20261211260000_sis_progression.sql`
37. `20261211270000_historical_academic_records.sql`
38. `20261211280000_atomic_assessment_question_sets.sql`
39. `20261211290000_timetable_class_sessions.sql`
40. `20261211300000_timetable_notifications.sql`
41. `20261211310000_institution_announcements.sql`
42. `20261211320000_institution_finance_foundation.sql`

### Question bank, live classroom and finance

43. `20261213100000_platform_question_bank_and_tutor_capture.sql`
44. `20261214110000_live_classroom_presence_chat_and_recordings.sql`
45. `20261214120000_student_fees_invoicing_and_receipts.sql`
46. `20261214130000_finance_bank_reconciliation_and_reports.sql`
47. `20261214140000_student_admission_numbers_and_profile_summary.sql`
48. `20261214150000_student_institutional_update_notifications.sql`
49. `20261214160000_platform_student_subscriptions.sql`
50. `20261214170000_independent_lecturer_registration.sql`

### Latest staff and hostel extension

51. `20261215090000_institution_staff_delegation.sql`

## Why replaying the migration folder is unsafe

1. The live database already has objects from multiple parts of the migration history, but the migration ledger is empty.
2. Several early migrations create policies without first dropping an existing policy of the same name. Replaying them can stop with duplicate-policy errors.
3. `CREATE TABLE IF NOT EXISTS` does not reconcile existing columns, constraints, indexes, grants, triggers or RLS policies.
4. The existing `role_assignments` check constraint is narrower than the latest staff/lecturer model.
5. The latest staff migration references academic, assessment, historical-record, timetable and finance objects that are absent.
6. The latest migration also redefines functions and policies from earlier migration generations. Their exact live signatures and bodies must be checked before replacement.
7. A failed multi-statement migration may leave the database with a partial state depending on how it is executed. Each deployment unit needs a clear transaction and recovery plan.

## Reconciliation patch contents

This branch adds:

- `next/supabase/diagnostics/live_schema_audit.sql`

The audit script is read-only. It inventories:

- public tables and every column;
- constraints and foreign keys;
- indexes;
- RLS enablement and complete policy expressions;
- public function signatures, security mode, volatility and grants;
- triggers and trigger functions;
- storage buckets and limits;
- installed extensions;
- the critical identity and staff-delegation columns/constraints.

Run the SQL in the Supabase SQL Editor against the intended project and preserve all result sets as the schema baseline. The final migration-history query is deliberately separate and should be run only if the history table exists.

## Remaining object-level reconciliation work

The table-footprint comparison against all 51 migration files is now recorded in `MIGRATION_RECONCILIATION_LEDGER.md`. The remaining work is to compare each migration's exact object definitions. For each migration, complete and verify:

- migration filename and timestamp;
- tables/columns added or altered;
- constraints, indexes, policies, functions and triggers changed;
- required predecessor objects;
- current live status: complete, partial, absent, or drifted;
- whether it can safely run as-is, needs a forward-only repair migration, or must be superseded;
- verification queries and rollback/recovery notes.

**Do not insert synthetic rows into Supabase's migration ledger merely to make it look complete.** Only record a migration as applied after its full effects have been verified or after a documented equivalent forward migration has been deployed and the migration-history approach has been explicitly decided.

## Proposed deployment groups (not yet approved or executable)

1. **Identity reconciliation:** compare the existing baseline and hardening functions/policies; repair the role/scope model and institution columns without rebuilding existing records.
2. **Student and knowledge services:** classify the saved-resource, research, notification, case-study, publication, learning activity and related migrations against existing objects.
3. **Academic and assessment foundation:** deploy the missing assessment, academic catalogue, offering, progression, historical-result and timetable dependencies in verified dependency order.
4. **Institutional and finance foundation:** deploy announcements, finance base, fees, payments, bank reconciliation, admission and subscription components only after prerequisite verification.
5. **Live classroom and independent lecturer:** restore class session dependencies and independent lecturer role registration; verify all existing timetable and class data.
6. **Staff, hostel and school-code model:** reconcile and apply the latest staff delegation migration only after all referenced objects and role constraints are ready.
7. **Edge Function rollout:** deploy the staff-aware `institutional-login` only after the schema is live; preserve the current JWT setting and test all account types.

This is a proposed order, not a statement that every migration should be run unmodified.

## Edge Function status

The live `institutional-login` function is version 4. The repository version that accepts `accountType: 'staff'` has not been deployed. Do not deploy it before the school-code column, staff directory, normalized staff-number matching and active delegated-role checks exist.

The intended staff login is institution-scoped and must continue to require the staff member's own password. A staff number is an identifier, not a credential.

## Safety boundary

This branch contains documentation and read-only diagnostics only. It does **not**:

- apply any migration;
- change the migration ledger;
- alter tables, roles, policies, functions or triggers;
- modify storage buckets;
- deploy or change Edge Functions;
- modify user accounts or existing records.

A separate reviewed forward-only migration set should be prepared after the audit result sets have been saved and the per-migration object comparison is complete.


## Updated live read-only verification (2026-12-15)

Direct read-only catalog queries confirmed the following more detailed baseline:

| Object | Verified count |
|---|---:|
| Public base tables | 48 |
| Public columns | 476 |
| Public constraints | 273 |
| Public indexes | 134 |
| Public RLS policies | 63 |
| Public functions | 46 |
| Public non-internal triggers | 6 |
| Migration history rows | 0 |

All 48 public base tables have RLS enabled. None currently has FORCE ROW LEVEL SECURITY enabled.

The six public triggers are:
- `assignment_submission_prepare` and `assignment_submission_updated_at` on `assignment_submissions`;
- `nightingale_shorts_admin_audit_delete`, `nightingale_shorts_admin_audit_update`, and `protect_nightingale_short_moderation_fields` on `nightingale_shorts`;
- `student_material_enqueue_processing` on `student_materials`.

The three private storage buckets were verified:
- `assignment-files`: 10 MiB; PDF, DOC and DOCX.
- `nightingale-shorts`: 100 MiB; MP4, WebM and QuickTime.
- `student-study-library`: 25 MiB; PDF, DOC, DOCX, PPT, PPTX and plain text.

The live `role_assignments` table has two separate checks:
- role allowlist currently contains only `independent_student`, `institutional_student`, `tutor`, `lecturer`, `institution_admin`, `global_admin`;
- scope check requires independent_student/global_admin to have NULL `institution_id`, and all other roles to have a non-NULL `institution_id`.

The `institutions` table currently has no `school_code` column. These constraints mean the independent lecturer/staff role model must be introduced with a deliberate role + scope redesign, not just by appending values to one check constraint.

### Security review flags

- The live function inventory contains SECURITY DEFINER routines with restricted ACLs, which is the expected pattern for service-only privileged RPCs.
- Two trigger functions, `audit_nightingale_short_admin_change()` and `enqueue_student_material()`, currently show PUBLIC execute in their ACLs. They return `trigger` and are used as trigger callbacks, but the final forward-only security patch should explicitly revoke direct EXECUTE from PUBLIC/anon/authenticated after verifying that no RPC caller depends on them. Keep trigger execution intact.
- The assignment trigger helper functions have an empty search_path setting and restricted execute grants; preserve and verify this intentionally.
- Every SECURITY DEFINER function must be reviewed for explicit actor authorization, safe `search_path`, and least-privilege execute grants before any replacement.

### Migration ledger

The detailed 51-migration table-footprint matrix is now in [`MIGRATION_RECONCILIATION_LEDGER.md`](./MIGRATION_RECONCILIATION_LEDGER.md). It distinguishes confirmed missing table foundations from migrations whose created tables already exist but whose complete object effects still need verification.

**Important:** the matrix is not a completed function/policy/column parity sign-off. A present table does not prove that the corresponding migration is fully installed.


## Supabase advisor review (read-only)

The live project's database advisors were also run on 2026-12-15.

### Security findings

- **12 internal tables have RLS enabled but no policies.** A direct grants check showed these tables grant client access to neither `anon` nor `authenticated`; they are restricted to `service_role`. This appears intentional for rate-limit buckets, provisioning reservations, evidence/provenance, audit and tutor rate-limit internals. Keep that service-only boundary; do not add broad client policies just to silence the INFO finding.
- **Two SECURITY DEFINER trigger functions are exposed as callable RPCs:** `audit_nightingale_short_admin_change()` and `enqueue_student_material()`. The advisor reports both are executable by anon and authenticated. They are trigger callbacks and should not be exposed as RPC endpoints. Prepare a forward-only grant repair to revoke direct EXECUTE from PUBLIC/anon/authenticated while retaining trigger behaviour; verify no direct RPC caller exists before upload.
- The advisor flags 10 SECURITY DEFINER functions callable by authenticated users (including the two trigger callbacks also exposed to anon), including identity helper/RPCs and assignment/tutor functions. These need function-body/actor-scope review; do not blanket-revoke them because some are intended authenticated workflows. Confirm each checks the authenticated actor or otherwise constrains its target records.
- Leaked-password protection is disabled in Supabase Auth. This is a dashboard Auth setting, not a SQL migration; enable it before production launch.

### Performance findings

- 47 foreign keys lack covering indexes. Review the actual workload and add only useful indexes in forward-only migrations; do not automatically index every FK without checking overlap and write cost.
- 8 table/action pairs have multiple permissive policies. These are currently intentional layered access paths in assignments and Shorts; consolidate only if equivalent semantics can be proven.
- 40 indexes are currently unused. The project has low/early traffic, so do not drop them based on this snapshot alone.
- RLS advisor flags several policies that call `auth.uid()` without scalar-subquery wrapping. The later staff migration already contains some initplan cleanup, but a complete policy optimization pass should be prepared after policy parity is known.

### Existing storage policy state

The three private buckets and their storage-object policies were confirmed. Assignment uploads are owner-scoped and linked to published assignment/enrolment checks; student library files are owner-scoped; Shorts uploads/read/update/delete are contributor/admin-scoped with approved-public playback. Preserve these controls when preparing any bucket or policy repair.

## Edge Function comparison

The live `institutional-login` is ACTIVE version 4 with `verify_jwt=false`. Its code accepts only student/tutor account types and resolves institutional records by institution ID. The repository source accepts `accountType: 'staff'`, resolves school code and normalized staff number, and requires active membership plus an active teaching or delegated responsibility. The repository version is not deployed. It must remain staged until the schema prerequisites are uploaded and verified; retain `verify_jwt=false` for the function's custom password-grant flow.
