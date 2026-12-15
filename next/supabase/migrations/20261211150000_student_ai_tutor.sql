-- Private, account-scoped tutor conversations and atomic exchange recording.
-- Apply only after review in an isolated non-production database.
create table if not exists public.student_tutor_conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 160),
  resource_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists student_tutor_conversations_owner_idx
  on public.student_tutor_conversations(owner_id, updated_at desc);

create table if not exists public.student_tutor_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.student_tutor_conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null check (length(trim(content)) between 1 and 20000),
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources)='array'),
  created_at timestamptz not null default now()
);
create index if not exists student_tutor_messages_conversation_idx
  on public.student_tutor_messages(conversation_id, created_at);

create table if not exists public.student_tutor_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count between 0 and 5)
);
alter table public.student_tutor_rate_limits enable row level security;
revoke all on public.student_tutor_rate_limits from public, anon, authenticated;

create or replace function public.reserve_student_tutor_request()
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare reserved_count integer;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  insert into public.student_tutor_rate_limits(user_id,window_started_at,request_count)
  values(auth.uid(),now(),1)
  on conflict(user_id) do update set
    window_started_at=case when student_tutor_rate_limits.window_started_at<=now()-interval '1 minute' then now() else student_tutor_rate_limits.window_started_at end,
    request_count=case when student_tutor_rate_limits.window_started_at<=now()-interval '1 minute' then 1 else student_tutor_rate_limits.request_count+1 end
  where student_tutor_rate_limits.window_started_at<=now()-interval '1 minute' or student_tutor_rate_limits.request_count<5
  returning request_count into reserved_count;
  return reserved_count is not null;
end;
$$;
revoke all on function public.reserve_student_tutor_request() from public,anon;
grant execute on function public.reserve_student_tutor_request() to authenticated;

alter table public.student_tutor_conversations enable row level security;
alter table public.student_tutor_messages enable row level security;
create policy student_tutor_conversations_owner_read on public.student_tutor_conversations
  for select to authenticated using (owner_id=auth.uid());
create policy student_tutor_messages_owner_read on public.student_tutor_messages
  for select to authenticated using (exists (
    select 1 from public.student_tutor_conversations c
    where c.id=conversation_id and c.owner_id=auth.uid()
  ));
revoke all on public.student_tutor_conversations, public.student_tutor_messages from anon, authenticated;
grant select on public.student_tutor_conversations, public.student_tutor_messages to authenticated;

create or replace function public.record_student_tutor_exchange(
  p_conversation_id uuid,
  p_question text,
  p_answer text,
  p_resource_ids uuid[]
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare conversation uuid; question text:=trim(coalesce(p_question,'')); answer text:=trim(coalesce(p_answer,'')); trusted_sources jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if length(question) not between 1 and 5000 or length(answer) not between 1 and 20000 then raise exception 'Tutor exchange is invalid'; end if;
  if p_resource_ids is null or cardinality(p_resource_ids)<1 or cardinality(p_resource_ids)>5 then raise exception 'Choose one to five learning resources'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'subject',r.subject,'published_at',r.published_at) order by r.title),'[]'::jsonb)
    into trusted_sources from public.knowledge_library_resources r
    where r.id=any(p_resource_ids) and r.publication_status='published';
  if jsonb_array_length(trusted_sources)<>cardinality(p_resource_ids) then raise exception 'A selected learning resource is unavailable'; end if;
  if p_conversation_id is null then
    insert into public.student_tutor_conversations(owner_id,title,resource_ids)
    values(auth.uid(),left(question,160),coalesce(p_resource_ids,'{}')) returning id into conversation;
  else
    update public.student_tutor_conversations set updated_at=now(),resource_ids=coalesce(p_resource_ids,'{}')
      where id=p_conversation_id and owner_id=auth.uid() returning id into conversation;
    if conversation is null then raise exception 'Conversation access denied'; end if;
  end if;
  insert into public.student_tutor_messages(conversation_id,role,content,sources)
  values(conversation,'user',question,'[]'::jsonb),(conversation,'assistant',answer,trusted_sources);
  return conversation;
end;
$$;
revoke all on function public.record_student_tutor_exchange(uuid,text,text,uuid[]) from public,anon;
grant execute on function public.record_student_tutor_exchange(uuid,text,text,uuid[]) to authenticated;
