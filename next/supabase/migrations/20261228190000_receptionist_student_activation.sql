-- Receptionist-managed student register and one-time-code account activation.
create or replace function public.normalize_institution_phone(p_value text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select case
    when nullif(trim(p_value),'') is null then null
    when regexp_replace(trim(p_value),'[()[:space:]-]','','g') ~ '^0[17][0-9]{8}$'
      then '+254' || substr(regexp_replace(trim(p_value),'[()[:space:]-]','','g'),2)
    when regexp_replace(trim(p_value),'[()[:space:]-]','','g') ~ '^254[17][0-9]{8}$'
      then '+' || regexp_replace(trim(p_value),'[()[:space:]-]','','g')
    else regexp_replace(trim(p_value),'[()[:space:]-]','','g')
  end;
$$;
revoke all on function public.normalize_institution_phone(text) from public,anon,authenticated;
grant execute on function public.normalize_institution_phone(text) to service_role;

CREATE OR REPLACE FUNCTION public.create_institutional_import_chunk(p_actor_id uuid, p_institution_id uuid, p_account_type text, p_import_name text, p_client_import_id uuid, p_chunk_index integer, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare v_batch_id uuid; item jsonb; row_no integer:=0; ident text; norm text; full_name text; proposed jsonb; existing public.institutional_records%rowtype; status_value text; reason text; seen text[]:='{}'; programme_key uuid; level_key uuid; counts jsonb; official_email text; official_phone text;
begin
  if not public.has_institution_permission_for_actor(p_actor_id,p_institution_id,case when p_account_type='student' then 'students.manage' else 'staff.manage' end) then raise exception 'forbidden'; end if;
  if p_account_type not in ('student','tutor') or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 or p_chunk_index<0 then raise exception 'invalid import chunk'; end if;
  insert into public.institutional_import_batches(institution_id,import_name,account_type,created_by,client_import_id,chunk_index)
    values(p_institution_id,left(coalesce(p_import_name,'Institution register'),255),p_account_type,p_actor_id,p_client_import_id,p_chunk_index)
    on conflict(institution_id,created_by,client_import_id,chunk_index) where client_import_id is not null and chunk_index is not null do nothing
    returning id into v_batch_id;
  if v_batch_id is null then
    select ib.id into v_batch_id from public.institutional_import_batches ib where ib.institution_id=p_institution_id and ib.created_by=p_actor_id and ib.client_import_id=p_client_import_id and ib.chunk_index=p_chunk_index;
    select jsonb_build_object('batchId',v_batch_id,'rows',count(*),'new',count(*) filter(where r.review_status='new'),'changed',count(*) filter(where r.review_status='changed'),'unchanged',count(*) filter(where r.review_status='unchanged'),'conflicts',count(*) filter(where r.review_status='conflict'),'reused',true)
      into counts from public.institutional_import_rows r where r.batch_id=v_batch_id;
    return counts;
  end if;
  for item in select value from jsonb_array_elements(p_rows) with ordinality as rows(value,ordinality) order by ordinality loop
    row_no:=row_no+1; ident:=trim(coalesce(item->>'identifier','')); norm:=lower(regexp_replace(normalize(ident,NFKC),'[-[:space:]]+','','g')); full_name:=trim(coalesce(item->>'fullName',''));
    reason:=null; existing:=null; programme_key:=null; level_key:=null; official_email:=lower(trim(coalesce(item->>'officialEmail',''))); official_phone:=coalesce(public.normalize_institution_phone(nullif(trim(coalesce(item->>'officialPhone','')),'')),'');
    if coalesce(item->>'accountType',p_account_type)<>p_account_type then reason:='Account type differs from this import batch.';
    elsif norm='' or length(norm)>100 or full_name='' or length(full_name)>200 then reason:='Name or identifier is missing or too long.';
    elsif p_account_type='student' and official_email='' and official_phone='' then reason:='Student record needs an official email address or phone number.';
    elsif official_email<>'' and official_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then reason:='Official email address is invalid.';
    elsif official_phone<>'' and official_phone !~ '^\+[1-9][0-9]{7,14}$' then reason:='Official phone number must use international format.';
    elsif norm=any(seen) then reason:='Identifier is repeated in this file.';
    elsif length(coalesce(item->>'programme',''))>500 or length(coalesce(item->>'academicLevel',''))>500 or length(coalesce(item->>'yearOfStudy',''))>500 or length(coalesce(item->>'subjects',''))>500 or length(official_email)>254 or length(official_phone)>32 then reason:='A field exceeds its permitted length.';
    end if;
    seen:=array_append(seen,norm);
    proposed:=jsonb_build_object('full_name',full_name,'programme',nullif(trim(coalesce(item->>'programme','')),''),'academic_level',nullif(trim(coalesce(item->>'academicLevel','')),''),'year_of_study',nullif(trim(coalesce(item->>'yearOfStudy','')),''),'subjects',nullif(trim(coalesce(item->>'subjects','')),''),'official_email',nullif(official_email,''),'official_phone',nullif(official_phone,''));
    if reason is null and p_account_type='student' then
      select p.id into programme_key from public.programmes p where p.active and lower(p.name)=lower(trim(coalesce(item->>'programme','')));
      select ll.id into level_key from public.learning_levels ll where ll.active and lower(ll.name)=lower(trim(coalesce(item->>'academicLevel','')));
      if programme_key is null or level_key is null then reason:='Programme or academic level does not match the active catalogue.';
      elsif not exists(select 1 from public.institution_programme_offerings o where o.institution_id=p_institution_id and o.programme_id=programme_key and o.status='active') then reason:='Programme is not offered by this institution.';
      else proposed:=proposed||jsonb_build_object('programme_id',programme_key,'learning_level_id',level_key); end if;
    end if;
    if reason is null then
      select * into existing from public.institutional_records r where r.institution_id=p_institution_id and r.account_type=p_account_type and r.normalized_identifier=norm;
      if found and existing.account_user_id is not null then reason:='Identifier is already linked to an account and cannot be bulk changed.';
    end if;
    end if;
    if reason is not null then status_value:='conflict';
    elsif existing.id is null then status_value:='new';
    elsif existing.current_data is distinct from proposed then status_value:='changed';
    else status_value:='unchanged'; end if;
    insert into public.institutional_import_rows(batch_id,row_number,proposed_data,matched_record_id,matched_data,review_status,conflict_reason)
      values(v_batch_id,row_no+1,proposed||jsonb_build_object('identifier',ident),existing.id,case when existing.id is null then null else existing.current_data end,status_value,reason);
  end loop;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(p_actor_id,p_institution_id,'official_register_import_staged','institutional_import_batch',v_batch_id::text,jsonb_build_object('rows',row_no,'account_type',p_account_type,'chunk',p_chunk_index));
  select jsonb_build_object('batchId',v_batch_id,'rows',count(*),'new',count(*) filter(where r.review_status='new'),'changed',count(*) filter(where r.review_status='changed'),'unchanged',count(*) filter(where r.review_status='unchanged'),'conflicts',count(*) filter(where r.review_status='conflict'),'reused',false)
    into counts from public.institutional_import_rows r where r.batch_id=v_batch_id;
  return counts;
end $function$
 then reason:='Official email address is invalid.';
    elsif official_phone<>'' and official_phone !~ '^\+[1-9][0-9]{7,14}
    elsif norm=any(seen) then reason:='Identifier is repeated in this file.';
    elsif length(coalesce(item->>'programme',''))>500 or length(coalesce(item->>'academicLevel',''))>500 or length(coalesce(item->>'yearOfStudy',''))>500 or length(coalesce(item->>'subjects',''))>500 then reason:='A field exceeds the 500-character limit.';
    end if;
    seen:=array_append(seen,norm);
    proposed:=jsonb_build_object('full_name',full_name,'programme',nullif(trim(coalesce(item->>'programme','')),''),'academic_level',nullif(trim(coalesce(item->>'academicLevel','')),''),'year_of_study',nullif(trim(coalesce(item->>'yearOfStudy','')),''),'subjects',nullif(trim(coalesce(item->>'subjects','')),''));
    if reason is null and p_account_type='student' then
      select p.id into programme_key from public.programmes p where p.active and lower(p.name)=lower(trim(coalesce(item->>'programme','')));
      select ll.id into level_key from public.learning_levels ll where ll.active and lower(ll.name)=lower(trim(coalesce(item->>'academicLevel','')));
      if programme_key is null or level_key is null then reason:='Programme or academic level does not match the active catalogue.';
      elsif not exists(select 1 from public.institution_programme_offerings o where o.institution_id=p_institution_id and o.programme_id=programme_key and o.status='active') then reason:='Programme is not offered by this institution.';
      else proposed:=proposed||jsonb_build_object('programme_id',programme_key,'learning_level_id',level_key); end if;
    end if;
    if reason is null then
      select * into existing from public.institutional_records r where r.institution_id=p_institution_id and r.account_type=p_account_type and r.normalized_identifier=norm;
      if found and existing.account_user_id is not null then reason:='Identifier is already linked to an account and cannot be bulk changed.';
    end if;
    end if;
    if reason is not null then status_value:='conflict';
    elsif existing.id is null then status_value:='new';
    elsif existing.current_data is distinct from proposed then status_value:='changed';
    else status_value:='unchanged'; end if;
    insert into public.institutional_import_rows(batch_id,row_number,proposed_data,matched_record_id,matched_data,review_status,conflict_reason)
      values(v_batch_id,row_no+1,proposed||jsonb_build_object('identifier',ident),existing.id,case when existing.id is null then null else existing.current_data end,status_value,reason);
  end loop;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(p_actor_id,p_institution_id,'official_register_import_staged','institutional_import_batch',v_batch_id::text,jsonb_build_object('rows',row_no,'account_type',p_account_type,'chunk',p_chunk_index));
  select jsonb_build_object('batchId',v_batch_id,'rows',count(*),'new',count(*) filter(where r.review_status='new'),'changed',count(*) filter(where r.review_status='changed'),'unchanged',count(*) filter(where r.review_status='unchanged'),'conflicts',count(*) filter(where r.review_status='conflict'),'reused',false)
    into counts from public.institutional_import_rows r where r.batch_id=v_batch_id;
  return counts;
end $function$
 then reason:='Official phone number must use international format.';
    elsif norm=any(seen) then reason:='Identifier is repeated in this file.';
    elsif length(coalesce(item->>'programme',''))>500 or length(coalesce(item->>'academicLevel',''))>500 or length(coalesce(item->>'yearOfStudy',''))>500 or length(coalesce(item->>'subjects',''))>500 then reason:='A field exceeds the 500-character limit.';
    end if;
    seen:=array_append(seen,norm);
    proposed:=jsonb_build_object('full_name',full_name,'programme',nullif(trim(coalesce(item->>'programme','')),''),'academic_level',nullif(trim(coalesce(item->>'academicLevel','')),''),'year_of_study',nullif(trim(coalesce(item->>'yearOfStudy','')),''),'subjects',nullif(trim(coalesce(item->>'subjects','')),''));
    if reason is null and p_account_type='student' then
      select p.id into programme_key from public.programmes p where p.active and lower(p.name)=lower(trim(coalesce(item->>'programme','')));
      select ll.id into level_key from public.learning_levels ll where ll.active and lower(ll.name)=lower(trim(coalesce(item->>'academicLevel','')));
      if programme_key is null or level_key is null then reason:='Programme or academic level does not match the active catalogue.';
      elsif not exists(select 1 from public.institution_programme_offerings o where o.institution_id=p_institution_id and o.programme_id=programme_key and o.status='active') then reason:='Programme is not offered by this institution.';
      else proposed:=proposed||jsonb_build_object('programme_id',programme_key,'learning_level_id',level_key); end if;
    end if;
    if reason is null then
      select * into existing from public.institutional_records r where r.institution_id=p_institution_id and r.account_type=p_account_type and r.normalized_identifier=norm;
      if found and existing.account_user_id is not null then reason:='Identifier is already linked to an account and cannot be bulk changed.';
    end if;
    end if;
    if reason is not null then status_value:='conflict';
    elsif existing.id is null then status_value:='new';
    elsif existing.current_data is distinct from proposed then status_value:='changed';
    else status_value:='unchanged'; end if;
    insert into public.institutional_import_rows(batch_id,row_number,proposed_data,matched_record_id,matched_data,review_status,conflict_reason)
      values(v_batch_id,row_no+1,proposed||jsonb_build_object('identifier',ident),existing.id,case when existing.id is null then null else existing.current_data end,status_value,reason);
  end loop;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(p_actor_id,p_institution_id,'official_register_import_staged','institutional_import_batch',v_batch_id::text,jsonb_build_object('rows',row_no,'account_type',p_account_type,'chunk',p_chunk_index));
  select jsonb_build_object('batchId',v_batch_id,'rows',count(*),'new',count(*) filter(where r.review_status='new'),'changed',count(*) filter(where r.review_status='changed'),'unchanged',count(*) filter(where r.review_status='unchanged'),'conflicts',count(*) filter(where r.review_status='conflict'),'reused',false)
    into counts from public.institutional_import_rows r where r.batch_id=v_batch_id;
  return counts;
end $function$

revoke all on function public.create_institutional_import_chunk(uuid,uuid,text,text,uuid,integer,jsonb) from public,anon;
grant execute on function public.create_institutional_import_chunk(uuid,uuid,text,text,uuid,integer,jsonb) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.apply_institutional_import(p_actor_id uuid, p_batch_id uuid, p_accept_row_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare b record; r record; existing_record public.institutional_records%rowtype; created_count integer:=0; updated_count integer:=0; skipped_count integer:=0; accepted boolean; prior jsonb;
begin
  select * into b from public.institutional_import_batches where id=p_batch_id for update;
  if not found then raise exception 'import batch unavailable'; end if;
  if not public.has_institution_permission_for_actor(p_actor_id,b.institution_id,case when b.account_type='student' then 'students.manage' else 'staff.manage' end) then raise exception 'forbidden'; end if;
  if b.status='applied' then
    select metadata into prior from public.audit_events where action='official_register_import_applied' and target_id=b.id::text order by created_at desc limit 1;
    return coalesce(prior,jsonb_build_object('created',0,'updated',0,'skipped',0))||jsonb_build_object('alreadyApplied',true);
  end if;
  if b.status<>'review' then raise exception 'import batch unavailable'; end if;
  for r in select * from public.institutional_import_rows where batch_id=p_batch_id and review_status in ('new','changed','unchanged','conflict') order by row_number for update loop
    accepted:=r.id=any(coalesce(p_accept_row_ids,'{}'::uuid[]));
    if accepted and r.review_status='new' then
      insert into public.institutional_records(institution_id,account_type,identifier,original_data,current_data,verification_status,source,created_by,updated_by)
        values(b.institution_id,b.account_type,r.proposed_data->>'identifier',r.proposed_data-'identifier',r.proposed_data-'identifier','pending','spreadsheet',p_actor_id,p_actor_id);
      created_count:=created_count+1;
      update public.institutional_import_rows set review_status='accepted' where id=r.id;
    elsif accepted and r.review_status='changed' then
      select * into existing_record from public.institutional_records where id=r.matched_record_id and institution_id=b.institution_id and account_type=b.account_type for update;
      if not found or existing_record.account_user_id is not null or existing_record.current_data is distinct from r.matched_data or existing_record.normalized_identifier<>lower(regexp_replace(normalize(trim(r.proposed_data->>'identifier'),NFKC),'[-[:space:]]+','','g')) then raise exception 'record changed since import review; stage it again'; end if;
      update public.institutional_records set current_data=r.proposed_data-'identifier',verification_status='pending',updated_by=p_actor_id,updated_at=now() where id=existing_record.id;
      insert into public.institutional_record_change_log(record_id,actor_id,changed_fields,previous_data,next_data)
        values(existing_record.id,p_actor_id,'["bulk_register_update"]'::jsonb,existing_record.current_data,r.proposed_data-'identifier');
      updated_count:=updated_count+1;
      update public.institutional_import_rows set review_status='accepted' where id=r.id;
    else
      update public.institutional_import_rows set review_status='skipped' where id=r.id;
      skipped_count:=skipped_count+1;
    end if;
  end loop;
  update public.institutional_import_batches set status='applied',applied_at=now() where id=p_batch_id;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(p_actor_id,b.institution_id,'official_register_import_applied','institutional_import_batch',b.id::text,jsonb_build_object('created',created_count,'updated',updated_count,'skipped',skipped_count));
  return jsonb_build_object('created',created_count,'updated',updated_count,'skipped',skipped_count,'alreadyApplied',false);
end $function$

revoke all on function public.apply_institutional_import(uuid,uuid,uuid[]) from public,anon;
grant execute on function public.apply_institutional_import(uuid,uuid,uuid[]) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.verify_institutional_record_and_issue_setup(p_actor_id uuid, p_record_id uuid, p_token_hash text, p_expires_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'private'
AS $function$
declare rec record; required_permission text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' and p_actor_id is distinct from auth.uid() then raise exception 'forbidden'; end if;
  select * into rec from public.institutional_records where id=p_record_id for update;
  if not found then raise exception 'record unavailable'; end if;
  required_permission := case when rec.account_type='student' then 'students.manage' else 'staff.manage' end;
  if not private.has_institution_permission_for_actor(p_actor_id,rec.institution_id,required_permission) then raise exception 'forbidden'; end if;
  if rec.verification_status not in ('pending','needs_review','verified') then raise exception 'record requires review'; end if;
  if rec.verification_status<>'verified' then
    update public.institutional_records
       set verification_status='verified',verified_data=rec.current_data,updated_by=p_actor_id,updated_at=now()
     where id=rec.id;
    insert into public.institutional_record_change_log(record_id,actor_id,changed_fields,previous_data,next_data)
    values(
      rec.id,p_actor_id,'["verification_status","verified_data"]'::jsonb,
      jsonb_build_object('verification_status',rec.verification_status,'verified_data',rec.verified_data),
      jsonb_build_object('verification_status','verified','verified_data',rec.current_data)
    );
  end if;
  if rec.account_type='student' and rec.account_user_id is null then
    insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(p_actor_id,rec.institution_id,'official_student_record_authorized_for_activation','institutional_record',rec.id::text,
      jsonb_build_object('activation_method','verified_official_email_or_phone'));
    return jsonb_build_object('verified',true,'setupIssued',false,'studentActivationAuthorized',true);
  end if;
  if rec.account_user_id is null then
    update public.institutional_account_tokens set revoked_at=now()
    where record_id=rec.id and consumed_at is null and revoked_at is null and expires_at<=now();
    insert into public.institutional_account_tokens(institution_id,record_id,token_hash,expires_at,created_by)
    values(rec.institution_id,rec.id,p_token_hash,p_expires_at,p_actor_id);
    insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(
      p_actor_id,rec.institution_id,'official_record_verified_and_setup_link_issued',
      'institutional_record',rec.id::text,jsonb_build_object('expires_at',p_expires_at)
    );
    return jsonb_build_object('verified',true,'setupIssued',true);
  end if;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id)
  values(p_actor_id,rec.institution_id,'linked_official_record_reverified','institutional_record',rec.id::text);
  return jsonb_build_object('verified',true,'setupIssued',false);
end;
$function$

revoke all on function public.verify_institutional_record_and_issue_setup(uuid,uuid,text,timestamptz) from public,anon;
grant execute on function public.verify_institutional_record_and_issue_setup(uuid,uuid,text,timestamptz) to authenticated,service_role;

CREATE OR REPLACE FUNCTION private.manage_institution_staff_access(p_action text, p_institution_id uuid, p_user_id uuid, p_access_profile text, p_role_title text DEFAULT NULL::text, p_programme_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'private'
AS $function$
declare
  actor_id uuid := auth.uid();
  clean_title text;
  staff_sequence bigint;
  existing_staff_number text;
  affected_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_active_institution_admin(p_institution_id) then
    raise exception 'Only the institution administrator can delegate staff access';
  end if;

  if p_action is null or p_action not in ('grant','revoke') then
    raise exception 'Unsupported staff access action';
  end if;

  if p_programme_id is not null then
    raise exception 'Programme-specific delegation is not enabled yet';
  end if;

  if p_access_profile is null or p_access_profile not in ('registrar','head_of_department','examinations_officer','finance_officer','student_affairs_officer','matron','timetable_coordinator') then
    raise exception 'Choose a supported institutional responsibility';
  end if;

  if p_action = 'grant' then
    if p_user_id is null or not exists (
      select 1 from auth.users u
      where u.id = p_user_id and u.email_confirmed_at is not null
    ) then
      raise exception 'Choose a verified staff account';
    end if;

    if exists (
      select 1 from public.role_assignments r
      where r.user_id = p_user_id and r.status = 'active'
        and (
          r.role in ('global_admin','independent_student')
          or r.role in ('institution_admin','institution_finance')
          or (r.institution_id=p_institution_id and r.role='institutional_student')
        )
    ) then
      raise exception 'Student, finance and platform administrator accounts cannot be assigned a delegated school staff role';
    end if;

    if exists (
      select 1 from public.institution_staff_access a
      where a.user_id=p_user_id and a.status='active' and a.institution_id<>p_institution_id
    ) then
      raise exception 'This staff account already has delegated responsibilities at another institution. Revoke those first before assigning a new institution.';
    end if;

    if not (
      exists (
        select 1 from public.role_assignments r
        where r.user_id = p_user_id and r.role in ('independent_staff','independent_lecturer')
          and r.institution_id is null and r.status = 'active'
      )
      or exists (
        select 1 from public.role_assignments r
        where r.user_id = p_user_id
          and r.institution_id = p_institution_id
          and r.role in ('lecturer','tutor','institution_staff')
          and r.status = 'active'
      )
    ) then
      raise exception 'The person needs a verified independent lecturer or school staff account, or an active lecturer/tutor account at this institution';
    end if;

    insert into public.institution_memberships(institution_id,user_id,status)
    values(p_institution_id,p_user_id,'active')
    on conflict (institution_id,user_id) do update set status='active';

    -- An independent lecturer keeps one login and gains an institution-scoped
    -- lecturer role so the school can allocate teaching units to that account.
    if exists (
      select 1 from public.role_assignments r
      where r.user_id=p_user_id and r.role='independent_lecturer'
        and r.institution_id is null and r.status='active'
    ) then
      insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
      values(p_user_id,'lecturer',p_institution_id,'active',actor_id)
      on conflict do nothing;
    end if;

    update public.role_assignments
       set status='active',granted_by=actor_id
     where user_id=p_user_id and institution_id=p_institution_id and role='institution_staff';
    if not found then
      insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
      values(p_user_id,'institution_staff',p_institution_id,'active',actor_id)
      on conflict do nothing;
    end if;

    if p_access_profile='finance_officer' then
      if to_regprocedure('public.grant_institution_finance_access(uuid,uuid,text[])') is null then
        raise exception 'The institution finance backend must be deployed before assigning a Finance Officer';
      end if;
      perform public.grant_institution_finance_access(p_institution_id,p_user_id,array['view','record','reconcile']);
    end if;

    if p_programme_id is not null and not exists (
      select 1
      from public.institution_programme_offerings o
      where o.institution_id = p_institution_id
        and o.programme_id = p_programme_id
        and o.status = 'active'
    ) then
      raise exception 'Choose a programme offered by this institution';
    end if;

    clean_title := coalesce(
      nullif(left(trim(coalesce(p_role_title,'')),80),''),
      case p_access_profile
        when 'registrar' then 'Receptionist'
        when 'head_of_department' then 'Head of Department'
        when 'examinations_officer' then 'Examinations Officer'
        when 'finance_officer' then 'Finance Officer'
        when 'student_affairs_officer' then 'Student Affairs Officer'
        when 'matron' then 'Matron / Hostel Warden'
        when 'timetable_coordinator' then 'Timetable Coordinator'
      end
    );

    select d.staff_number into existing_staff_number
    from public.institution_staff_directory d
    where d.institution_id=p_institution_id and d.user_id=p_user_id
    for update;

    if existing_staff_number is null then
      insert into public.institution_staff_counters(institution_id,next_value)
      values(p_institution_id,1)
      on conflict(institution_id) do nothing;
      update public.institution_staff_counters
         set next_value=next_value+1
       where institution_id=p_institution_id
       returning next_value-1 into staff_sequence;

      insert into public.institution_staff_directory(
        institution_id,user_id,staff_number,normalized_staff_number,full_name,job_title,status,created_by
      )
      select p_institution_id,p_user_id,
        'STF-' || lpad(staff_sequence::text,4,'0'),
        'stf' || lpad(staff_sequence::text,4,'0'),
        coalesce(nullif(trim(pr.display_name),''),nullif(trim(u.raw_user_meta_data->>'display_name'),''),u.email),
        clean_title,'active',actor_id
      from auth.users u left join public.profiles pr on pr.id=u.id
      where u.id=p_user_id
      on conflict(institution_id,user_id) do update
        set full_name=excluded.full_name,job_title=excluded.job_title,status='active',updated_at=now()
      returning staff_number into existing_staff_number;
    else
      update public.institution_staff_directory d
      set full_name=coalesce(nullif(trim(pr.display_name),''),nullif(trim(u.raw_user_meta_data->>'display_name'),''),u.email),
          job_title=case when d.job_title is null or trim(d.job_title)='' or d.job_title='School staff member' then clean_title else d.job_title end,
          status='active',updated_at=now()
      from auth.users u left join public.profiles pr on pr.id=u.id
      where d.institution_id=p_institution_id and d.user_id=p_user_id and u.id=p_user_id;
    end if;

    insert into public.institution_staff_access(
      institution_id,user_id,access_profile,role_title,programme_id,status,granted_by,revoked_at,updated_at
    )
    values (
      p_institution_id,p_user_id,p_access_profile,clean_title,p_programme_id,'active',actor_id,null,now()
    )
    on conflict (institution_id,user_id,access_profile)
    do update set
      role_title = excluded.role_title,
      programme_id = excluded.programme_id,
      status = 'active',
      granted_by = actor_id,
      revoked_at = null,
      updated_at = now()
    returning id into affected_id;

    insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values (
      actor_id,p_institution_id,'institution_staff_access_granted',
      'institution_staff_access',affected_id::text,
      jsonb_build_object('user_id',p_user_id,'access_profile',p_access_profile,'role_title',clean_title,'programme_id',p_programme_id)
    );

    return jsonb_build_object('status','granted','id',affected_id);
  end if;

  update public.institution_staff_access
     set status = 'revoked', revoked_at = now(), updated_at = now()
   where institution_id = p_institution_id
     and user_id = p_user_id
     and access_profile = p_access_profile
     and status = 'active'
  returning id into affected_id;

  if affected_id is null then
    raise exception 'No active delegated responsibility was found';
  end if;

  if p_access_profile='finance_officer'
    and to_regprocedure('public.revoke_institution_finance_access(uuid,uuid,text[])') is not null then
    perform public.revoke_institution_finance_access(p_institution_id,p_user_id,array['view','record','reconcile']);
  end if;

  if not exists (
    select 1 from public.institution_staff_access
    where institution_id=p_institution_id and user_id=p_user_id and status='active'
  ) then
    update public.institution_staff_directory
       set status='inactive',updated_at=now()
     where institution_id=p_institution_id and user_id=p_user_id
       and not exists (
         select 1 from public.role_assignments r
         where r.institution_id=p_institution_id and r.user_id=p_user_id
           and r.role in ('lecturer','tutor') and r.status='active'
       );
    update public.role_assignments
       set status='revoked'
     where institution_id=p_institution_id and user_id=p_user_id and role='institution_staff' and status='active';
    if not exists (
      select 1 from public.role_assignments
      where institution_id=p_institution_id and user_id=p_user_id
        and role in ('lecturer','tutor') and status='active'
    ) then
      update public.institution_memberships
         set status='ended'
       where institution_id=p_institution_id and user_id=p_user_id and status='active';
    end if;
  end if;

  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values (
    actor_id,p_institution_id,'institution_staff_access_revoked',
    'institution_staff_access',affected_id::text,
    jsonb_build_object('user_id',p_user_id,'access_profile',p_access_profile)
  );

  return jsonb_build_object('status','revoked','id',affected_id);
end;
$function$

revoke all on function private.manage_institution_staff_access(text,uuid,uuid,text,text,uuid) from public,anon;
grant execute on function private.manage_institution_staff_access(text,uuid,uuid,text,text,uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.list_available_institution_staff_profiles(p_institution_id uuid)
 RETURNS TABLE(access_profile text, label text, description text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
begin
  if not public.is_active_institution_admin(p_institution_id) then raise exception 'forbidden'; end if;

  if to_regclass('public.institutional_records') is not null
    and to_regclass('public.institutional_invitations') is not null
    and to_regclass('public.institutional_account_tokens') is not null then
    return query select
      'registrar'::text,'Receptionist'::text,
      'Maintain the official student register, admissions, corrections, bulk imports and student activation authorisation.'::text;
  end if;

  if to_regclass('public.institutional_records') is not null
    and to_regclass('public.institution_programme_offerings') is not null
    and to_regclass('public.tutor_authorizations') is not null
    and to_regclass('public.assignments') is not null
    and to_regclass('public.assignment_submissions') is not null
    and to_regclass('public.assignment_reviews') is not null then
    return query select
      'head_of_department'::text,'Head of Department'::text,
      'Programme offerings, lecturer and tutor records, staff invitations and assignments.'::text;
  end if;

  if to_regclass('public.assessments') is not null
    and to_regclass('public.assessment_questions') is not null
    and to_regclass('public.assessment_attempts') is not null
    and to_regclass('public.assessment_attempt_responses') is not null
    and to_regprocedure('public.publish_assessment(uuid)') is not null
    and to_regprocedure('public.grade_assessment_response(uuid,uuid,numeric,text)') is not null
    and to_regprocedure('public.publish_assessment_results(uuid)') is not null then
    return query select
      'examinations_officer'::text,'Examinations Officer'::text,
      'Examination administration, marking oversight and results workflows.'::text;
  end if;

  if to_regclass('public.institution_finance_permissions') is not null
    and to_regclass('public.institution_finance_periods') is not null
    and to_regclass('public.institution_finance_accounts') is not null
    and to_regclass('public.institution_finance_journals') is not null
    and to_regprocedure('public.grant_institution_finance_access(uuid,uuid,text[])') is not null then
    return query select
      'finance_officer'::text,'Finance Officer'::text,
      'Institution finance viewing, recording and reconciliation. Approval and posting remain separately controlled.'::text;
  end if;

  if to_regclass('public.institution_announcements') is not null
    and to_regclass('public.user_notifications') is not null then
    return query select
      'student_affairs_officer'::text,'Student Affairs Officer'::text,
      'Student directory visibility and institution-wide announcements and updates.'::text;
  end if;

  if to_regclass('public.institution_hostel_blocks') is not null
    and to_regclass('public.institution_hostels') is not null
    and to_regclass('public.institution_hostel_allocations') is not null
    and to_regclass('public.institution_hostel_condition_logs') is not null then
    return query select
      'matron'::text,'Matron / Hostel Warden'::text,
      'Manage hostel blocks, room capacity, student accommodation and inspection records.'::text;
  end if;

  if to_regclass('public.institution_unit_offerings') is not null
    and to_regclass('public.institution_class_sessions') is not null
    and to_regprocedure('public.can_manage_class_session(uuid,uuid)') is not null then
    return query select
      'timetable_coordinator'::text,'Timetable Coordinator'::text,
      'Prepare the school timetable, schedule classes and coordinate room or online session details.'::text;
  end if;
end;
$function$

revoke all on function public.list_available_institution_staff_profiles(uuid) from public,anon;
grant execute on function public.list_available_institution_staff_profiles(uuid) to authenticated;

drop policy if exists imports_read_admin on public.institutional_import_batches;
create policy imports_read_admin on public.institutional_import_batches
for select to authenticated
using (
  public.is_global_admin()
  or private.has_institution_permission(institution_id,
    case when account_type='student' then 'students.manage' else 'staff.manage' end)
);

drop policy if exists import_rows_read_admin on public.institutional_import_rows;
create policy import_rows_read_admin on public.institutional_import_rows
for select to authenticated
using (
  exists (
    select 1 from public.institutional_import_batches b
    where b.id=institutional_import_rows.batch_id
      and (public.is_global_admin() or private.has_institution_permission(
        b.institution_id,case when b.account_type='student' then 'students.manage' else 'staff.manage' end))
  )
);

update public.institution_staff_access set role_title='Receptionist',updated_at=now()
where access_profile='registrar' and role_title='Academic Registrar';

create or replace function public.activate_institutional_student_from_otp(
  p_record_id uuid,
  p_user_id uuid,
  p_channel text,
  p_token_hash text,
  p_display_name text
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  rec public.institutional_records%rowtype;
  auth_user auth.users%rowtype;
begin
  if current_setting('request.jwt.claim.role',true) <> 'service_role' then
    raise exception 'forbidden';
  end if;
  if p_channel not in ('email','phone') or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid activation proof';
  end if;
  select * into rec from public.institutional_records where id=p_record_id for update;
  if not found or rec.account_type<>'student' or rec.verification_status<>'verified' then
    raise exception 'official student record is not authorised for activation';
  end if;
  if rec.account_user_id is not null then
    raise exception 'official student record is already linked';
  end if;
  if not exists(select 1 from public.institutions where id=rec.institution_id and status in ('published','approved')) then
    raise exception 'institution is unavailable';
  end if;
  select * into auth_user from auth.users where id=p_user_id;
  if not found then raise exception 'verified account is unavailable'; end if;

  if p_channel='email' then
    if auth_user.email_confirmed_at is null
      or lower(coalesce(auth_user.email,'')) <> lower(coalesce(rec.current_data->>'official_email','')) then
      raise exception 'verified email does not match the official student record';
    end if;
  else
    if auth_user.phone_confirmed_at is null
      or auth_user.phone <> public.normalize_institution_phone(rec.current_data->>'official_phone') then
      raise exception 'verified phone does not match the official student record';
    end if;
  end if;

  if exists (
    select 1 from public.role_assignments r
    where r.user_id=p_user_id and r.status='active'
      and (r.role in ('global_admin','institution_admin','institution_finance','institutional_student'))
  ) then
    raise exception 'This account already has an incompatible institutional role';
  end if;
  if exists (
    select 1 from public.institutional_records other
    where other.account_user_id=p_user_id and other.id<>rec.id and other.account_type='student'
  ) then raise exception 'This account is already linked to another official student record'; end if;

  insert into public.institutional_account_tokens(institution_id,record_id,token_hash,expires_at,created_by)
  values(rec.institution_id,rec.id,p_token_hash,now()+interval '10 minutes',p_user_id);
  perform public.finalize_institutional_provision(p_token_hash,p_user_id,coalesce(nullif(trim(p_display_name),''),rec.current_data->>'full_name'));
  return true;
end;
$$;
revoke all on function public.activate_institutional_student_from_otp(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.activate_institutional_student_from_otp(uuid,uuid,text,text,text) to service_role;
