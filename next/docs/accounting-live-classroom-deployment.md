# Accounting and Live Classroom deployment notes

This branch adds the first implementation layer for institutional fees, bank reconciliation, finance reports and embedded LiveKit classes.

## Frontend dependency

The LiveKit browser SDK is declared in `package.json`. After checking out this branch, run:

```powershell
npm.cmd install
npm.cmd run build
npm.cmd test
```

This regenerates `package-lock.json` for the new `livekit-client` dependency. Keep the generated lockfile in the same commit.

## LiveKit secrets

Create a LiveKit Cloud project (or configure a compatible self-hosted LiveKit server), then set these Supabase Edge Function secrets. Never put these values in frontend environment variables or commit them.

- `LIVEKIT_URL`: secure WebSocket URL beginning with `wss://`
- `LIVEKIT_API_KEY`
- `LIVEKIT_API_SECRET`

Set them from the project directory:

```powershell
npx.cmd supabase secrets set LIVEKIT_URL="wss://YOUR-LIVEKIT-HOST" LIVEKIT_API_KEY="YOUR-API-KEY" LIVEKIT_API_SECRET="YOUR-API-SECRET" --project-ref qiclldqchadsmbjgudif
npx.cmd supabase functions deploy create-live-classroom-token --project-ref qiclldqchadsmbjgudif
```

The Edge Function issues short-lived room-scoped participant tokens after checking the class session, active institution membership, student unit enrolment or lecturer allocation. The API secret stays server-side.

## Database prerequisites and order

Do not use `supabase db push` against the current production project while the remote migration history is blank. The existing production schema was created through a mixture of earlier deployments and manual SQL, so blindly applying every local migration is unsafe.

The new finance migrations depend on the finance foundation:

1. `20261211320000_institution_finance_foundation.sql`
2. `20261214120000_student_fees_invoicing_and_receipts.sql`
3. `20261214130000_finance_bank_reconciliation_and_reports.sql`

The classroom migrations depend on the institutional academic catalogue and class-session tables. Those dependencies include the earlier clinical case-study/publication migrations and the institutional academic catalogue migration:

1. `20261211190000_clinical_case_studies.sql`
2. `20261211200000_academic_publications.sql`
3. `20261211210000_institution_academic_catalogue.sql`
4. `20261211290000_timetable_class_sessions.sql`
5. `20261211300000_timetable_notifications.sql`
6. `20261214110000_live_classroom_presence_chat_and_recordings.sql`

Before running any of these against production, compare each migration's prerequisites with the actual production schema and apply only missing migrations in dependency order. In particular, the production inventory previously lacked the institutional academic catalogue tables required by the timetable and classroom migrations.

## Current integration boundaries

- Fee payments can be recorded with M-Pesa, bank-transfer, cash, card or cheque references and are posted through the double-entry journal approval workflow. This is not an automated Safaricom STK Push integration; Daraja credentials and a verified callback workflow are still required for online M-Pesa collection.
- Live video, microphone, screen sharing, class chat and attendance use LiveKit and Supabase. LiveKit project credentials are required before joining a real class.
- The recording metadata table is present, but LiveKit Egress start/stop, participant recording consent, private recording storage and retention controls are not yet wired. Do not advertise class recording as available until those controls are implemented and tested.
- Production database migrations, Edge Function deployment, browser media permissions and two-user classroom testing remain separate activation steps. A successful frontend build alone does not prove a live video session works.
