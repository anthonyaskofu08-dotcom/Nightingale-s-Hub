-- Central platform question bank and privacy-screened capture of AI Tutor questions.
-- This migration is additive. Apply only after local review and approval.

begin;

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
grant all on public.platform_question_bank to service_role;


-- Tutor persistence is created independently of question capture. The Edge Function
-- enriches each eligible question with an AI model answer and marking scheme before
-- the authenticated persistence RPC writes the exchange and bank record.
alter table public.platform_question_bank
  alter column review_status set default 'published';

alter table public.platform_question_bank
  add column if not exists published_at timestamptz;

update public.platform_question_bank
set review_status = 'published',
    published_at = coalesce(published_at, created_at)
where review_status in ('review', 'approved');

create table if not exists public.student_tutor_conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Nursing study conversation'
    check (length(trim(title)) between 1 and 180),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.student_tutor_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.student_tutor_conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (length(trim(content)) between 1 and 20000),
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  created_at timestamptz not null default now()
);

create index if not exists student_tutor_conversations_owner_updated_idx
  on public.student_tutor_conversations(owner_id, updated_at desc);
create index if not exists student_tutor_messages_conversation_created_idx
  on public.student_tutor_messages(conversation_id, created_at);

alter table public.student_tutor_conversations enable row level security;
alter table public.student_tutor_messages enable row level security;

drop policy if exists student_tutor_conversations_owner_read
  on public.student_tutor_conversations;
create policy student_tutor_conversations_owner_read
  on public.student_tutor_conversations for select to authenticated
  using (owner_id = auth.uid());

drop policy if exists student_tutor_messages_owner_read
  on public.student_tutor_messages;
create policy student_tutor_messages_owner_read
  on public.student_tutor_messages for select to authenticated
  using (exists (
    select 1 from public.student_tutor_conversations c
    where c.id = conversation_id and c.owner_id = auth.uid()
  ));

revoke all on public.student_tutor_conversations, public.student_tutor_messages
  from anon, authenticated;
grant select on public.student_tutor_conversations, public.student_tutor_messages
  to authenticated;
grant all on public.student_tutor_conversations, public.student_tutor_messages
  to service_role;

-- Preserve the existing five-requests-per-minute counter schema. The earlier
-- tutor migration already created this table; create-if-missing also supports fresh installs.
drop function if exists public.reserve_student_tutor_request();

create table if not exists public.student_tutor_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count between 0 and 5)
);
alter table public.student_tutor_rate_limits enable row level security;
revoke all on public.student_tutor_rate_limits from public, anon, authenticated;
grant all on public.student_tutor_rate_limits to service_role;

create or replace function public.reserve_student_tutor_request()
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  reserved_count integer;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;

  insert into public.student_tutor_rate_limits(user_id, window_started_at, request_count)
  values (auth.uid(), now(), 1)
  on conflict (user_id) do update set
    window_started_at = case
      when student_tutor_rate_limits.window_started_at <= now() - interval '1 minute' then now()
      else student_tutor_rate_limits.window_started_at
    end,
    request_count = case
      when student_tutor_rate_limits.window_started_at <= now() - interval '1 minute' then 1
      else student_tutor_rate_limits.request_count + 1
    end
  where student_tutor_rate_limits.window_started_at <= now() - interval '1 minute'
     or student_tutor_rate_limits.request_count < 5
  returning request_count into reserved_count;

  return reserved_count is not null;
end;
$$;

revoke all on function public.reserve_student_tutor_request() from public, anon;
grant execute on function public.reserve_student_tutor_request() to authenticated;

create or replace function public.record_student_tutor_exchange(
  p_conversation_id uuid,
  p_question text,
  p_answer text,
  p_resource_ids uuid[],
  p_question_type text default 'short_answer',
  p_subject text default null,
  p_unit_name text default null,
  p_topic text default null,
  p_difficulty text default 'moderate',
  p_marks numeric default 5,
  p_model_answer text default null,
  p_marking_scheme jsonb default '[]'::jsonb,
  p_explanation text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  requester uuid := auth.uid();
  conversation uuid;
  question_message uuid;
  clean_question text := trim(p_question);
  clean_answer text := trim(p_answer);
  conversation_title text;
  privacy_text text;
  safe_type text := case when p_question_type in ('short_answer','structured','essay','clinical_scenario') then p_question_type else 'short_answer' end;
  safe_difficulty text := case when p_difficulty in ('introductory','moderate','advanced') then p_difficulty else 'moderate' end;
  safe_marks numeric := case when p_marks > 0 and p_marks <= 100 then p_marks else 5 end;
  safe_rubric jsonb := case when jsonb_typeof(p_marking_scheme) = 'array' then p_marking_scheme else '[]'::jsonb end;
begin
  if requester is null then raise exception 'authentication required'; end if;
  if not exists (
    select 1 from public.role_assignments ra
    where ra.user_id = requester
      and ra.role in ('independent_student', 'institutional_student')
      and ra.status = 'active'
  ) then
    raise exception 'an active student account is required';
  end if;
  if clean_question is null or length(clean_question) not between 5 and 5000 then
    raise exception 'invalid question';
  end if;
  if clean_answer is null or length(clean_answer) not between 1 and 20000 then
    raise exception 'invalid answer';
  end if;
  privacy_text := concat_ws(' ',
    clean_question,
    clean_answer,
    coalesce(p_model_answer, ''),
    coalesce(p_explanation, ''),
    safe_rubric::text
  );
  if privacy_text ~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}'
     or privacy_text ~* '(\+?254|0)(7|1)[0-9]{8}'
     or privacy_text ~* '(patient|client)\s+(name|number|id|record)\s*[:#]'
     or privacy_text ~* '(national id|passport|medical record number|mrn)\s*[:#]'
     or privacy_text ~* 'date of birth\s*[:#]' then
    raise exception 'remove patient-identifying information before saving';
  end if;
  if coalesce(array_length(p_resource_ids, 1), 0) not between 1 and 5 then
    raise exception 'invalid resource selection';
  end if;
  if exists (
    select 1 from unnest(p_resource_ids) requested(id)
    where not exists (
      select 1 from public.knowledge_library_resources r
      where r.id = requested.id and r.publication_status = 'published'
    )
  ) then
    raise exception 'selected resource unavailable';
  end if;

  if p_conversation_id is null then
    conversation_title := left(regexp_replace(clean_question, '\s+', ' ', 'g'), 100);
    insert into public.student_tutor_conversations(owner_id, title)
    values (requester, conversation_title)
    returning id into conversation;
  else
    update public.student_tutor_conversations
    set updated_at = now()
    where id = p_conversation_id and owner_id = requester
    returning id into conversation;
    if conversation is null then raise exception 'conversation access denied'; end if;
  end if;

  insert into public.student_tutor_messages(conversation_id, role, content)
  values (conversation, 'user', clean_question)
  returning id into question_message;

  insert into public.student_tutor_messages(conversation_id, role, content, sources)
  values (
    conversation, 'assistant', clean_answer,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'title', r.title, 'subject', r.subject, 'published_at', r.published_at
      ))
      from public.knowledge_library_resources r
      where r.id = any(p_resource_ids)
    ), '[]'::jsonb)
  );

  -- The question is available in the central bank immediately with its AI-generated
  -- model answer and marking scheme. No administrator approval is required.
  if length(clean_question) >= 10 and jsonb_array_length(safe_rubric) > 0 then
    insert into public.platform_question_bank(
      prompt, question_type, model_answer, marking_scheme, explanation,
      subject, unit_name, topic, difficulty, marks,
      origin, source_owner_id, source_message_id, question_fingerprint,
      review_status, published_at
    ) values (
      clean_question, safe_type,
      coalesce(nullif(trim(p_model_answer), ''), clean_answer),
      safe_rubric, nullif(trim(p_explanation), ''),
      nullif(trim(p_subject), ''), nullif(trim(p_unit_name), ''), nullif(trim(p_topic), ''),
      safe_difficulty, safe_marks,
      'student_tutor', requester, question_message,
      md5(lower(regexp_replace(clean_question, '\s+', ' ', 'g'))),
      'published', now()
    )
    on conflict do nothing;
  end if;

  return conversation;
end;
$$;

revoke all on function public.record_student_tutor_exchange(uuid, text, text, uuid[], text, text, text, text, text, numeric, text, jsonb, text)
  from public, anon;
grant execute on function public.record_student_tutor_exchange(uuid, text, text, uuid[], text, text, text, text, text, numeric, text, jsonb, text)
  to authenticated;

commit;
