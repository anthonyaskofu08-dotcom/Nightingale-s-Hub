-- Course-wide fee schedules: programme-specific semester matrix, totals and audit history.
begin;

create table if not exists public.institution_course_fee_schedules (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  programme_offering_id uuid not null,
  programme_id uuid not null references public.programmes(id),
  title text not null check (length(btrim(title)) between 2 and 160),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  version integer not null default 1 check (version > 0),
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (programme_offering_id,institution_id,programme_id)
    references public.institution_programme_offerings(id,institution_id,programme_id) on delete restrict,
  unique (id,institution_id),
  check ((status='published' and published_at is not null) or status<>'published')
);
create index if not exists institution_course_fee_schedules_lookup_idx
  on public.institution_course_fee_schedules(institution_id,programme_id,status,updated_at desc);
create unique index if not exists institution_course_fee_one_schedule_per_offering_idx
  on public.institution_course_fee_schedules(institution_id,programme_offering_id);

create table if not exists public.institution_course_fee_semesters (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null,
  institution_id uuid not null,
  academic_term_id uuid not null,
  year_of_study smallint not null check (year_of_study between 1 and 10),
  display_order smallint not null default 1 check (display_order between 1 and 20),
  foreign key (schedule_id,institution_id)
    references public.institution_course_fee_schedules(id,institution_id) on delete cascade,
  foreign key (academic_term_id,institution_id)
    references public.institution_academic_terms(id,institution_id) on delete restrict,
  unique (schedule_id,academic_term_id),
  unique (id,schedule_id,institution_id)
);
create index if not exists institution_course_fee_semesters_schedule_idx
  on public.institution_course_fee_semesters(schedule_id,year_of_study,display_order);

create table if not exists public.institution_course_fee_items (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null,
  institution_id uuid not null,
  code text not null check (length(btrim(code)) between 2 and 40),
  name text not null check (length(btrim(name)) between 2 and 160),
  display_order smallint not null default 1 check (display_order between 1 and 200),
  foreign key (schedule_id,institution_id)
    references public.institution_course_fee_schedules(id,institution_id) on delete cascade,
  unique (schedule_id,code),
  unique (id,schedule_id,institution_id)
);
create index if not exists institution_course_fee_items_schedule_idx
  on public.institution_course_fee_items(schedule_id,display_order);

create table if not exists public.institution_course_fee_amounts (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null,
  semester_id uuid not null,
  item_id uuid not null,
  institution_id uuid not null,
  amount numeric(14,2) not null default 0 check (amount >= 0 and amount = round(amount,2)),
  foreign key (semester_id,schedule_id,institution_id)
    references public.institution_course_fee_semesters(id,schedule_id,institution_id) on delete cascade,
  foreign key (item_id,schedule_id,institution_id)
    references public.institution_course_fee_items(id,schedule_id,institution_id) on delete cascade,
  unique (semester_id,item_id)
);
create index if not exists institution_course_fee_amounts_schedule_idx
  on public.institution_course_fee_amounts(schedule_id,semester_id,item_id);

create table if not exists public.institution_course_fee_audit (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  schedule_id uuid not null,
  actor_id uuid not null references auth.users(id),
  action text not null check (action in ('created','updated','published')),
  before_record jsonb,
  after_record jsonb not null,
  created_at timestamptz not null default now(),
  foreign key (schedule_id,institution_id)
    references public.institution_course_fee_schedules(id,institution_id) on delete cascade
);
create index if not exists institution_course_fee_audit_schedule_idx
  on public.institution_course_fee_audit(schedule_id,created_at desc);

alter table public.institution_course_fee_schedules enable row level security;
alter table public.institution_course_fee_semesters enable row level security;
alter table public.institution_course_fee_items enable row level security;
alter table public.institution_course_fee_amounts enable row level security;
alter table public.institution_course_fee_audit enable row level security;

revoke all on public.institution_course_fee_schedules,public.institution_course_fee_semesters,
  public.institution_course_fee_items,public.institution_course_fee_amounts,
  public.institution_course_fee_audit from public,anon,authenticated;
grant select on public.institution_course_fee_schedules,public.institution_course_fee_semesters,
  public.institution_course_fee_items,public.institution_course_fee_amounts,
  public.institution_course_fee_audit to authenticated;

create or replace function private.has_institution_course_fee_schedule_access(target_institution uuid,target_programme uuid)
returns boolean
language sql stable security definer
set search_path=pg_catalog,public,private,auth
as $function$
  select (select auth.uid()) is not null and (
    public.has_institution_finance_permission(target_institution,'view')
    or exists (
      select 1 from public.institution_memberships m
      join public.role_assignments r on r.user_id=m.user_id and r.institution_id=m.institution_id
      join public.student_enrolments e on e.user_id=m.user_id and e.institution_id=m.institution_id
      where m.user_id=(select auth.uid()) and m.institution_id=target_institution
        and e.programme_id=target_programme and e.status='active'
        and m.status='active' and r.status='active' and r.role='institutional_student'
    )
    or exists (
      select 1 from public.institution_memberships m
      join public.institution_staff_access a on a.user_id=m.user_id and a.institution_id=m.institution_id
      where m.user_id=(select auth.uid()) and m.institution_id=target_institution
        and m.status='active' and a.status='active'
        and a.access_profile in ('registrar','principal','deputy_principal')
    )
  );
$function$;
revoke all on function private.has_institution_course_fee_schedule_access(uuid,uuid) from public,anon;
grant execute on function private.has_institution_course_fee_schedule_access(uuid,uuid) to authenticated;

drop policy if exists institution_course_fee_schedules_read on public.institution_course_fee_schedules;
create policy institution_course_fee_schedules_read on public.institution_course_fee_schedules
  for select to authenticated using (
    private.has_institution_course_fee_schedule_access(institution_id,programme_id)
    and (status='published' or public.has_institution_finance_permission(institution_id,'record'))
  );
drop policy if exists institution_course_fee_semesters_read on public.institution_course_fee_semesters;
create policy institution_course_fee_semesters_read on public.institution_course_fee_semesters
  for select to authenticated using (exists (
    select 1 from public.institution_course_fee_schedules s where s.id=institution_course_fee_semesters.schedule_id
      and s.institution_id=institution_course_fee_semesters.institution_id and s.status='published'
      and private.has_institution_course_fee_schedule_access(s.institution_id,s.programme_id)
  ) or exists (
    select 1 from public.institution_course_fee_schedules s where s.id=institution_course_fee_semesters.schedule_id
      and s.institution_id=institution_course_fee_semesters.institution_id and public.has_institution_finance_permission(s.institution_id,'record')
  ));
drop policy if exists institution_course_fee_items_read on public.institution_course_fee_items;
create policy institution_course_fee_items_read on public.institution_course_fee_items
  for select to authenticated using (exists (
    select 1 from public.institution_course_fee_schedules s where s.id=institution_course_fee_items.schedule_id
      and s.institution_id=institution_course_fee_items.institution_id and s.status='published'
      and private.has_institution_course_fee_schedule_access(s.institution_id,s.programme_id)
  ) or exists (
    select 1 from public.institution_course_fee_schedules s where s.id=institution_course_fee_items.schedule_id
      and s.institution_id=institution_course_fee_items.institution_id and public.has_institution_finance_permission(s.institution_id,'record')
  ));
drop policy if exists institution_course_fee_amounts_read on public.institution_course_fee_amounts;
create policy institution_course_fee_amounts_read on public.institution_course_fee_amounts
  for select to authenticated using (exists (
    select 1 from public.institution_course_fee_schedules s where s.id=institution_course_fee_amounts.schedule_id
      and s.institution_id=institution_course_fee_amounts.institution_id and s.status='published'
      and private.has_institution_course_fee_schedule_access(s.institution_id,s.programme_id)
  ) or exists (
    select 1 from public.institution_course_fee_schedules s where s.id=institution_course_fee_amounts.schedule_id
      and s.institution_id=institution_course_fee_amounts.institution_id and public.has_institution_finance_permission(s.institution_id,'record')
  ));
drop policy if exists institution_course_fee_audit_read on public.institution_course_fee_audit;
create policy institution_course_fee_audit_read on public.institution_course_fee_audit
  for select to authenticated using (
    public.has_institution_finance_permission(institution_id,'record')
  );

create or replace function public.save_institution_course_fee_schedule(
  p_institution_id uuid,
  p_schedule_id uuid,
  p_programme_offering_id uuid,
  p_title text,
  p_semesters jsonb,
  p_items jsonb,
  p_publish boolean default false
) returns uuid
language plpgsql security definer
set search_path=pg_catalog,public,private,auth
as $function$
declare
  actor uuid := auth.uid();
  v_schedule_id uuid := p_schedule_id;
  programme_id uuid;
  existing public.institution_course_fee_schedules%rowtype;
  old_snapshot jsonb;
  new_snapshot jsonb;
  semester_item jsonb;
  fee_item jsonb;
  amount_entry record;
  semester_row_id uuid;
  fee_item_id uuid;
  term_id uuid;
  item_code text;
  item_name text;
  action_name text;
  item_count integer := 0;
  semester_count integer := 0;
begin
  if actor is null or not public.has_institution_finance_permission(p_institution_id,'record')
    or not exists (
      select 1 from public.institution_staff_access a
      where a.institution_id=p_institution_id and a.user_id=actor
        and a.access_profile='finance_officer' and a.status='active'
    ) then
    raise exception 'Only the appointed Accountant can maintain course fee structures';
  end if;
  if length(btrim(coalesce(p_title,''))) not between 2 and 160 then
    raise exception 'Enter a fee schedule title';
  end if;
  if coalesce(jsonb_typeof(p_semesters),'')<>'array' or coalesce(jsonb_array_length(p_semesters),0)=0
    or coalesce(jsonb_typeof(p_items),'')<>'array' or coalesce(jsonb_array_length(p_items),0)=0 then
    raise exception 'Add at least one semester and one fee item';
  end if;
  select o.programme_id into programme_id
  from public.institution_programme_offerings o
  where o.id=p_programme_offering_id and o.institution_id=p_institution_id and o.status='active';
  if programme_id is null then raise exception 'Choose an active programme offered by this institution'; end if;

  if v_schedule_id is null then
    insert into public.institution_course_fee_schedules(
      institution_id,programme_offering_id,programme_id,title,status,version,created_by,updated_by
    ) values(p_institution_id,p_programme_offering_id,programme_id,btrim(p_title),'draft',1,actor,actor)
    returning id into v_schedule_id;
    action_name := 'created';
  else
    select * into existing from public.institution_course_fee_schedules
      where id=v_schedule_id and institution_id=p_institution_id for update;
    if not found then raise exception 'Fee schedule not found'; end if;
    if existing.programme_offering_id<>p_programme_offering_id or existing.programme_id<>programme_id then
      raise exception 'A fee schedule cannot be moved to another course';
    end if;
    select jsonb_build_object(
      'title',existing.title,'status',existing.status,'version',existing.version,
      'semesters',coalesce((select jsonb_agg(jsonb_build_object('academic_term_id',s.academic_term_id,'year_of_study',s.year_of_study) order by s.year_of_study,s.display_order)
        from public.institution_course_fee_semesters s where s.schedule_id=v_schedule_id),'[]'::jsonb),
      'items',coalesce((select jsonb_agg(jsonb_build_object('code',i.code,'name',i.name,'amounts',
        coalesce((select jsonb_object_agg(t.academic_term_id::text,a.amount) from public.institution_course_fee_amounts a
          join public.institution_course_fee_semesters t on t.id=a.semester_id where a.item_id=i.id),'{}'::jsonb))
        order by i.display_order) from public.institution_course_fee_items i where i.schedule_id=v_schedule_id),'[]'::jsonb)
    ) into old_snapshot;
    update public.institution_course_fee_schedules set title=btrim(p_title),status='draft',
      published_at=null,version=version+1,updated_by=actor,updated_at=now()
      where id=v_schedule_id;
    action_name := 'updated';
  end if;

  delete from public.institution_course_fee_semesters where schedule_id=v_schedule_id;
  delete from public.institution_course_fee_items where schedule_id=v_schedule_id;

  for semester_item in select value from jsonb_array_elements(p_semesters)
  loop
    term_id := nullif(semester_item->>'academic_term_id','')::uuid;
    if term_id is null or not exists (
      select 1 from public.institution_academic_terms t
      where t.id=term_id and t.institution_id=p_institution_id
    ) then raise exception 'Each semester must belong to this institution'; end if;
    insert into public.institution_course_fee_semesters(
      schedule_id,institution_id,academic_term_id,year_of_study,display_order
    ) values(v_schedule_id,p_institution_id,term_id,
      (semester_item->>'year_of_study')::smallint,
      coalesce(nullif(semester_item->>'display_order','')::smallint,semester_count+1));
    semester_count := semester_count+1;
  end loop;

  for fee_item in select value from jsonb_array_elements(p_items)
  loop
    item_code := left(btrim(coalesce(fee_item->>'code','')),40);
    item_name := left(btrim(coalesce(fee_item->>'name','')),160);
    if length(item_code)<2 or length(item_name)<2 then raise exception 'Every fee item needs a code and name'; end if;
    insert into public.institution_course_fee_items(schedule_id,institution_id,code,name,display_order)
      values(v_schedule_id,p_institution_id,item_code,item_name,
        coalesce(nullif(fee_item->>'display_order','')::smallint,item_count+1))
      returning id into fee_item_id;
    if jsonb_typeof(coalesce(fee_item->'amounts','{}'::jsonb))<>'object' then
      raise exception 'Fee item semester amounts must be an object';
    end if;
    for amount_entry in select key,value from jsonb_each_text(coalesce(fee_item->'amounts','{}'::jsonb))
    loop
      term_id := amount_entry.key::uuid;
      select id into semester_row_id from public.institution_course_fee_semesters
        where schedule_id=v_schedule_id and academic_term_id=term_id;
      if semester_row_id is null then raise exception 'A fee amount refers to a semester outside this schedule'; end if;
      if amount_entry.value::numeric<0 or amount_entry.value::numeric<>round(amount_entry.value::numeric,2) then
        raise exception 'Fee amounts must be zero or a positive amount with at most two decimal places';
      end if;
      insert into public.institution_course_fee_amounts(schedule_id,semester_id,item_id,institution_id,amount)
        values(v_schedule_id,semester_row_id,fee_item_id,p_institution_id,amount_entry.value::numeric);
    end loop;
    item_count := item_count+1;
  end loop;

  if p_publish then
    update public.institution_course_fee_schedules set status='published',published_at=now(),
      updated_by=actor,updated_at=now() where id=v_schedule_id;
    action_name := 'published';
  end if;

  select jsonb_build_object(
    'title',s.title,'status',s.status,'version',s.version,
    'programme_offering_id',s.programme_offering_id,
    'semesters',coalesce((select jsonb_agg(jsonb_build_object('academic_term_id',x.academic_term_id,'year_of_study',x.year_of_study) order by x.year_of_study,x.display_order)
      from public.institution_course_fee_semesters x where x.schedule_id=s.id),'[]'::jsonb),
    'items',coalesce((select jsonb_agg(jsonb_build_object('code',i.code,'name',i.name,'amounts',
      coalesce((select jsonb_object_agg(t.academic_term_id::text,a.amount) from public.institution_course_fee_amounts a
        join public.institution_course_fee_semesters t on t.id=a.semester_id where a.item_id=i.id),'{}'::jsonb))
      order by i.display_order) from public.institution_course_fee_items i where i.schedule_id=s.id),'[]'::jsonb)
  ) into new_snapshot from public.institution_course_fee_schedules s where s.id=v_schedule_id;

  insert into public.institution_course_fee_audit(institution_id,schedule_id,actor_id,action,before_record,after_record)
  values(p_institution_id,v_schedule_id,actor,action_name,old_snapshot,new_snapshot);
  return v_schedule_id;
end;
$function$;
revoke all on function public.save_institution_course_fee_schedule(uuid,uuid,uuid,text,jsonb,jsonb,boolean) from public,anon;
grant execute on function public.save_institution_course_fee_schedule(uuid,uuid,uuid,text,jsonb,jsonb,boolean) to authenticated;

commit;
