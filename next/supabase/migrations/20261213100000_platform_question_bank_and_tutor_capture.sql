-- Central platform question bank and privacy-screened capture of AI Tutor questions.
-- This migration is additive. Apply only after local review and approval.

create table if not exists public.platform_question_bank (
  id uuid primary key default gen_random_uuid(),
  prompt text not null check (length(trim(prompt)) between 10 and 5000),
  question_type text not null default 'short_answer'
    check (question_type in ('multiple_choice','multiple_select','true_false','short_answer','structured','essay','clinical_scenario')),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options)='array'),
  correct_answer jsonb,
  model_answer text,
  marking_scheme jsonb not null default '[]'::jsonb check (jsonb_typeof(marking_scheme)='array'),
  explanation text,
  subject text,
  unit_name text,
  topic text,
  programme_level text,
  difficulty text not null default 'moderate' check (difficulty in ('introductory','moderate','advanced')),
  marks numeric(8,2) not null default 1 check (marks > 0 and marks <= 1000),
  origin text not null check (origin in ('student_tutor','ai_generated','admin_created','lecturer_contribution')),
  generation_provider text,
  generation_model text,
  source_owner_id uuid references auth.users(id) on delete set null,
  source_message_id uuid unique,
  question_fingerprint text not null unique,
  review_status text not null default 'review'
    check (review_status in ('draft','review','approved','published','rejected','retired')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists platform_question_bank_status_idx
  on public.platform_question_bank(review_status, created_at desc);
create index if not exists platform_question_bank_taxonomy_idx
  on public.platform_question_bank(subject, unit_name, topic, difficulty);
alter table public.platform_question_bank enable row level security;

drop policy if exists platform_question_bank_global_admin_read
  on public.platform_question_bank;
create policy platform_question_bank_global_admin_read
  on public.platform_question_bank for select to authenticated
  using (public.is_global_admin());

revoke all on public.platform_question_bank from anon, authenticated;
grant select on public.platform_question_bank to authenticated;
grant all on public.platform_question_bank to service_role;

-- Capture only question-shaped tutor prompts. The source message and owner remain
-- restricted fields; the Global Admin interface never displays student identity.
create or replace function public.capture_tutor_question_to_platform_bank()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  owner_user uuid;
  clean_prompt text;
  fingerprint text;
begin
  if new.role <> 'user' then return new; end if;

  select c.owner_id into owner_user
  from public.student_tutor_conversations c
  where c.id = new.conversation_id;

  if owner_user is null then return new; end if;

  clean_prompt := trim(regexp_replace(new.content, '\\s+', ' ', 'g'));
  if length(clean_prompt) < 10 or length(clean_prompt) > 5000 then return new; end if;
  if clean_prompt !~ '[?]' and clean_prompt !~* '^(what|why|how|when|where|which|who|explain|describe|define|compare|discuss|outline|list)\\b' then
    return new;
  end if;

  -- Exclude obvious identifiers and patient-record prompts rather than copying them.
  if clean_prompt ~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}'
     or clean_prompt ~* '(\\+?254|0)(7|1)[0-9]{8}'
     or clean_prompt ~* '(patient|client) (name|number|id|record)[:# ]'
     or clean_prompt ~* '(national id|passport|medical record number|mrn)[:# ]' then
    return new;
  end if;

  fingerprint := md5(lower(clean_prompt));
  insert into public.platform_question_bank(
    prompt, origin, source_owner_id, source_message_id,
    question_fingerprint, review_status
  ) values (
    clean_prompt, 'student_tutor', owner_user, new.id,
    fingerprint, 'review'
  )
  on conflict do nothing;

  return new;
end;
$$;

drop trigger if exists capture_tutor_question_to_platform_bank
  on public.student_tutor_messages;
create trigger capture_tutor_question_to_platform_bank
after insert on public.student_tutor_messages
for each row execute function public.capture_tutor_question_to_platform_bank();

revoke all on function public.capture_tutor_question_to_platform_bank() from public, anon, authenticated;
