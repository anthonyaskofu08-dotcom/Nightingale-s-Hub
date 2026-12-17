# Migration-by-migration reconciliation ledger

Target: Supabase project `qiclldqchadsmbjgudif`  
Source branch: `codex/accounting-live-classroom-completion-20261214`  
Prepared on: 2026-12-15  
Scope: repository object inventory compared with the live public table inventory (48 tables, 476 columns, 273 constraints, 134 indexes, 63 RLS policies, 46 public functions, 6 non-internal public triggers; Supabase migration history currently reports 0 entries).

## Interpretation and safety

This is a **table-footprint reconciliation**, not a claim that a migration's complete effects are installed. A table marked **present** still requires column, constraint, index, RLS, grant, trigger and function-body comparison before that migration can be marked complete. A table marked **absent** is a confirmed dependency gap from the live table inventory. Policy-only/function-only migrations are marked **object diff required**.

Do not replay migrations merely because the migration ledger is empty. Do not insert synthetic migration-history rows. Do not upload or apply this package until each migration has been classified as complete, partial, absent or drifted by comparing all of its effects.

## Confirmed existing live table names

`assignment_reviews`, `assignment_submissions`, `assignments`, `audit_events`, `auth_rate_limit_buckets`, `auth_request_limits`, `institution_memberships`, `institution_programme_offerings`, `institution_registrations`, `institution_tutor_id_counters`, `institution_tutor_id_settings`, `institution_verification_records`, `institutional_account_tokens`, `institutional_import_batches`, `institutional_import_rows`, `institutional_invitations`, `institutional_provisioning_reservations`, `institutional_record_change_log`, `institutional_records`, `institutional_recovery_requests`, `institutions`, `knowledge_engine_claim_evidence`, `knowledge_engine_claims`, `knowledge_engine_concept_evidence`, `knowledge_engine_concepts`, `knowledge_engine_drafts`, `knowledge_engine_evidence`, `knowledge_engine_review_audit`, `knowledge_engine_runs`, `knowledge_library_resources`, `knowledge_processing_queue`, `learning_levels`, `nightingale_short_saves`, `nightingale_shorts`, `nightingale_shorts_admin_audit`, `platform_question_bank`, `profiles`, `programmes`, `role_assignments`, `student_enrolments`, `student_learning_responses`, `student_materials`, `student_tutor_conversations`, `student_tutor_messages`, `student_tutor_rate_limits`, `study_workspace_notes`, `tutor_authorizations`.

## Migration ledger

| # | Migration | Table-footprint result | Deployment disposition |
|---:|---|---|---|
| 1 | `202611090001_stage1_identity_and_institutional_records.sql` | All 19 created tables present | Existing baseline; exact column/policy/function/grant parity required. Never replay wholesale. |
| 2 | `202611100001_stage1_hardening.sql` | All 5 created tables present | Existing baseline; exact function/policy/constraint parity required. |
| 3 | `202611110001_stage1_completion_hardening.sql` | `auth_request_limits` present | Existing baseline; function-body and constraint parity required. |
| 4 | `202611120001_stage1_recovery_linking_and_rate_cleanup.sql` | Alters existing recovery table | Object diff required; do not replay until exact function definitions are compared. |
| 5 | `20261112131032_assignment_management.sql` | 3 assignment tables present | Existing baseline; compare columns, indexes, RLS, triggers and RPCs. |
| 6 | `20261113052933_assignment_management_fixes.sql` | Alters existing assignment tables | Object diff required; compare trigger/function definitions. |
| 7 | `20261118110000_student_study_library.sql` | Both created tables present | Existing baseline; compare storage bucket/policies and queue function. |
| 8 | `20261127120000_knowledge_engine_foundation.sql` | All 3 created tables present | Existing baseline; compare columns, constraints, indexes, RLS and job-claim function. |
| 9 | `20261127123000_knowledge_concept_review.sql` | Audit table present | Later privacy migration retires review workflow; compare final intended state, not replay history. |
| 10 | `20261127130000_knowledge_engine_automatic_reuse.sql` | Alters existing `student_materials` | Object diff required. |
| 11 | `20261127140000_knowledge_library_resources.sql` | Both created tables present | Existing baseline; compare policies, grants and constraints. |
| 12 | `20261127150000_knowledge_evidence_intelligence.sql` | All 3 created tables present | Existing baseline; compare columns, indexes, constraints and RLS. |
| 13 | `20261127153000_knowledge_concept_evidence_links.sql` | Created table present | Existing baseline; compare foreign keys and indexes. |
| 14 | `20261127160000_student_learning_responses.sql` | Created table present | Existing baseline; compare owner policies, grants and queue integration. |
| 15 | `20261127170000_nightingale_shorts.sql` | All 3 created tables present | Existing baseline; compare moderation functions/triggers, uploader columns, bucket settings and storage policies. |
| 16 | `20261127174500_nightingale_shorts_registered_uploaders.sql` | Policy-only | Exact policy definition comparison required. |
| 17 | `20261127180000_nightingale_shorts_uploader_role.sql` | Alters existing Shorts table | Compare uploader-role constraint. |
| 18 | `20261127183000_nightingale_shorts_moderation_recovery.sql` | Alters existing Shorts table | Compare moderation constraint and recovery state. |
| 19 | `20261130100000_assignment_access_boundary.sql` | Policy-only | Exact assignment/storage policy comparison required. |
| 20 | `20261130110000_learning_privacy_and_shorts_roles.sql` | Alters existing Shorts table and changes policies/functions | Compare final privacy state, retired RPC and all affected policies. |
| 21 | `20261130120000_private_upload_automation.sql` | Alters existing learning-response table | Compare job-claim RPC and private-storage configuration. |
| 22 | `20261211120000_student_saved_resources.sql` | `student_saved_knowledge_resources` absent | Missing feature foundation. |
| 23 | `20261211130000_student_research_projects.sql` | `student_research_projects` absent | Missing feature foundation. |
| 24 | `20261211140000_assessments.sql` | All 9 assessment tables absent | Missing critical dependency; deploy before assessment extensions. |
| 25 | `20261211150000_student_ai_tutor.sql` | All 3 AI-tutor tables present | Existing baseline; compare columns, policies, quotas and RPCs. |
| 26 | `20261211160000_notifications.sql` | `user_notifications` absent | Missing dependency for downstream notification migrations. |
| 27 | `20261211170000_assignment_brief_storage.sql` | Storage-policy changes only | Compare bucket and object policies; do not recreate bucket blindly. |
| 28 | `20261211180000_knowledge_targeted_retry.sql` | Function-only on existing queue | Compare function body and execute grants. |
| 29 | `20261211190000_clinical_case_studies.sql` | Both case-study tables absent | Missing feature foundation. |
| 30 | `20261211200000_academic_publications.sql` | Both publication tables absent | Missing feature foundation. |
| 31 | `20261211210000_institution_academic_catalogue.sql` | All 5 academic catalogue tables absent | Critical dependency for unit enrolment, lecturer allocations, assignments and assessment scope. |
| 32 | `20261211220000_assignment_unit_offerings.sql` | Alters existing assignments | Depends on academic catalogue; apply after #31 and verify existing assignments. |
| 33 | `20261211230000_assessment_unit_offerings.sql` | Alters absent assessment tables | Depends on #24 and #31; do not apply before both. |
| 34 | `20261211240000_notification_sis_scopes.sql` | Function-only notification changes | Depends on notification foundation and relevant academic/assessment functions. |
| 35 | `20261211250000_student_learning_activity.sql` | `student_learning_activity` absent | Missing feature foundation; depends on linked student-resource/assessment events. |
| 36 | `20261211260000_sis_progression.sql` | Function-only; target unit-enrolment table absent | Depends on #31. |
| 37 | `20261211270000_historical_academic_records.sql` | `historical_academic_results` absent | Missing feature foundation; required by staff migration. |
| 38 | `20261211280000_atomic_assessment_question_sets.sql` | Function-only; assessment tables absent | Depends on #24 and question-set schema. |
| 39 | `20261211290000_timetable_class_sessions.sql` | `institution_class_sessions` absent | Missing critical dependency for classroom, notifications and delegated timetable coordinator. |
| 40 | `20261211300000_timetable_notifications.sql` | Alters absent `user_notifications` | Depends on #26 and #39. |
| 41 | `20261211310000_institution_announcements.sql` | `institution_announcements` absent | Missing feature foundation; also alters notification table, so depends on #26. |
| 42 | `20261211320000_institution_finance_foundation.sql` | All 6 finance foundation tables absent | Missing critical dependency for fees, reconciliation and staff finance roles. |
| 43 | `20261213100000_platform_question_bank_and_tutor_capture.sql` | Question bank and tutor tables present | Existing baseline; compare schema, question-capture functions, policies and grants. |
| 44 | `20261214110000_live_classroom_presence_chat_and_recordings.sql` | All 3 live-classroom tables absent | Depends on #39 and live-session permission functions. |
| 45 | `20261214120000_student_fees_invoicing_and_receipts.sql` | All 6 fee tables absent | Depends on #42; finance journal functions must be reconciled first. |
| 46 | `20261214130000_finance_bank_reconciliation_and_reports.sql` | Both bank statement tables absent | Depends on #42 and #45. |
| 47 | `20261214140000_student_admission_numbers_and_profile_summary.sql` | `student_admission_numbers` absent | Missing feature foundation; inspect role model and profile RPC dependencies. |
| 48 | `20261214150000_student_institutional_update_notifications.sql` | Notification table absent | Depends on #26 plus timetable, finance, academic, assignment and assessment dependencies. |
| 49 | `20261214160000_platform_student_subscriptions.sql` | All 3 subscription tables absent | Missing feature foundation; also alters notifications, so depends on #26. |
| 50 | `20261214170000_independent_lecturer_registration.sql` | Alters existing role table; required lecturer role/check expansion is absent | Must be reconciled with #51's consolidated role model; do not apply independently before role constraint design is finalized. |
| 51 | `20261215090000_institution_staff_delegation.sql` | All 8 new staff/hostel/class tables absent | Blocked by missing academic catalogue, assessments, historical results, timetable and finance foundations; requires consolidated role/school-code forward migration. |

## Confirmed missing created-table inventory

- Saved resources: `student_saved_knowledge_resources`.
- Research: `student_research_projects`.
- Assessments: `assessments`, `assessment_questions`, `assessment_question_keys`, `assessment_items`, `assessment_attempts`, `assessment_attempt_items`, `assessment_attempt_keys`, `assessment_attempt_responses`, `assessment_audit_events`.
- Notifications: `user_notifications`.
- Clinical learning: `clinical_case_studies`, `student_case_study_work`.
- Publications: `academic_publications`, `student_saved_publications`.
- Academic catalogue: `academic_units`, `institution_academic_terms`, `institution_unit_offerings`, `student_unit_enrolments`, `lecturer_unit_allocations`.
- Learning activity: `student_learning_activity`.
- Historical records: `historical_academic_results`.
- Timetable: `institution_class_sessions`.
- Announcements: `institution_announcements`.
- Finance foundation: `institution_finance_permissions`, `institution_finance_periods`, `institution_finance_accounts`, `institution_finance_journals`, `institution_finance_journal_lines`, `institution_finance_audit`.
- Live classroom: `institution_class_messages`, `institution_class_attendance`, `institution_class_recordings`.
- Fees: `institution_finance_settings`, `institution_fee_structures`, `institution_fee_invoices`, `institution_fee_invoice_lines`, `institution_fee_payments`, `institution_fee_payment_allocations`.
- Bank reconciliation: `institution_finance_bank_statements`, `institution_finance_bank_statement_lines`.
- Admission: `student_admission_numbers`.
- Subscriptions: `platform_subscription_plans`, `student_platform_subscriptions`, `student_platform_subscription_payments`.
- Staff/hostel/independent classes: `institution_staff_access`, `institution_staff_counters`, `institution_staff_directory`, `institution_hostel_blocks`, `institution_hostels`, `institution_hostel_allocations`, `institution_hostel_condition_logs`, `independent_lecturer_classes`.

## Identity mismatch confirmed

The live `institutions` table has no `school_code` column. The live `role_assignments.role` check constraint currently allows only `independent_student`, `institutional_student`, `tutor`, `lecturer`, `institution_admin`, and `global_admin`. The current staff/independent-lecturer model needs additional roles/scopes. This must be solved as one forward-only identity reconciliation, preserving existing rows and ensuring no account gains privileges merely because a new role string is permitted.

## Deployment order after exact object comparison

1. Baseline and identity hardening: verify existing stage-1/assignment/library/knowledge/Shorts schema; prepare one forward-only repair for real drift only.
2. Student services: saved resources, research, notifications, case studies, publications, learning activity; compare the existing AI tutor and knowledge engine instead of replaying.
3. Academic and assessment foundation: academic catalogue; assessments; assignment/assessment offerings; SIS progression; historical records; atomic question sets.
4. Timetable and institutional communications: class sessions; notification extensions; announcements.
5. Finance: finance foundation, fee invoicing, payments, bank statements/reconciliation and reports.
6. Admission, subscriptions and live classroom.
7. Consolidated independent lecturer + staff/hostel role/school-code extension.
8. Deploy the updated staff-aware `institutional-login` Edge Function only after database verification; retain its existing `verify_jwt=false` setting and test all account types.

## Remaining pre-upload verification gates

- Compare all 476 live columns against the migration definitions and inspect every altered existing table.
- Compare all 273 constraints and 134 indexes with migration definitions, especially role checks, unique constraints and composite foreign keys.
- Compare all 63 live RLS policies (including storage policies) against the final intended policies.
- Compare all 46 public function definitions and execute grants; pay special attention to SECURITY DEFINER functions, search_path, auth checks and functions replaced by later migrations.
- Compare all 6 public triggers and trigger definitions.
- Verify the exact storage bucket limits, MIME allowlists and storage.objects policies.
- Validate migration execution transaction boundaries and create an ordered, idempotent forward-only deployment set; no synthetic migration ledger.
- Run static SQL checks and application build/tests against a disposable local/test database before uploading anything.

## Current deployment decision

**Not ready to upload.** The table-level comparison is now complete. Exact object-level equivalence is still a required gate; the deployment package must not be represented as fully validated until those checks pass. No live database or Edge Function changes have been made.


## Additional exact live observations and blockers

- All 48 public tables currently have RLS enabled; FORCE RLS is off on all of them.
- The 6 live public triggers are two assignment-submission triggers, three Shorts triggers and one student-material enqueue trigger. Compare their complete definitions before altering any of these tables.
- Existing bucket policy definitions were inspected. Preserve the current private bucket and ownership/approved-content controls.
- The Supabase security advisor reports two exposed SECURITY DEFINER trigger callbacks (`audit_nightingale_short_admin_change()` and `enqueue_student_material()`). Their direct RPC execution should be revoked in a forward-only security patch after confirming no client calls them; trigger callbacks must continue working.
- Twelve no-policy RLS tables were confirmed to have only `service_role` table grants (no `anon` or `authenticated` grants), so they are currently internal/service-only. Do not add client policies to them without a real feature requirement.
- Ten SECURITY DEFINER routines are callable by authenticated users (two are also callable by anon); review each actor-scope check individually and do not blanket revoke intended authenticated business RPCs.
- Supabase Auth leaked-password protection is disabled and needs a separate dashboard setting change before production launch.
- Supabase performance advisors report 47 unindexed foreign keys, 8 multiple-permissive-policy combinations and 40 unused indexes. Treat these as review items, not automatic schema edits.

## What is and is not ready

**Ready:** table-footprint ledger, live schema inventory, RLS/grant/storage snapshot, trigger inventory, security/performance advisor snapshot, and the source-vs-live `institutional-login` version comparison.

**Not ready for upload:** exact 476-column parity across all altered existing tables; all 273 constraint and 134 index definitions compared against every migration; full policy and function-body equivalence sign-off; complete security review of authenticated-callable SECURITY DEFINER routines; and the resulting ordered forward-only SQL migration set with validation on a disposable database.

The branch is intentionally still a draft. No SQL has been applied, no migration history has been modified, and no Edge Function has been deployed.
