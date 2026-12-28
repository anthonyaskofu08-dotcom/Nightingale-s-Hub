-- Enforce official student contact fields at the database boundary as well as in the UI.
CREATE OR REPLACE FUNCTION public.create_institutional_record(p_actor_id uuid, p_institution_id uuid, p_account_type text, p_identifier text, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'private'
AS $function$
declare record_id uuid; norm text; programme_id uuid; level_id uuid; required_permission text; official_email text; official_phone text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' and p_actor_id is distinct from auth.uid() then raise exception 'forbidden'; end if;
  if p_account_type not in ('student','tutor') or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'invalid record'; end if;
  required_permission := case when p_account_type='student' then 'students.manage' else 'staff.manage' end;
  if not private.has_institution_permission_for_actor(p_actor_id,p_institution_id,required_permission) then raise exception 'forbidden'; end if;
  norm := lower(regexp_replace(normalize(trim(coalesce(p_identifier,'')),NFKC),'[-[:space:]]+','','g'));
  if norm='' or length(norm)>100 or length(trim(coalesce(p_data->>'full_name',''))) not between 1 and 200 then raise exception 'invalid record'; end if;
  if p_account_type='student' then
    official_email := lower(trim(coalesce(p_data->>'official_email','')));
    official_phone := coalesce(public.normalize_institution_phone(nullif(trim(coalesce(p_data->>'official_phone','')),'')),'');
    if official_email='' and official_phone='' then raise exception 'official email or phone is required'; end if;
    if length(official_email)>254 or (official_email<>'' and official_email !~* '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+ (p_data->>'programme_id')::uuid;
    level_id := (p_data->>'learning_level_id')::uuid;
    if not exists(
      select 1 from public.programmes p
      join public.institution_programme_offerings o on o.programme_id=p.id
      where p.id=programme_id and p.active and o.institution_id=p_institution_id and o.status='active'
    ) or not exists(select 1 from public.learning_levels where id=level_id and active) then
      raise exception 'academic assignment unavailable';
    end if;
  end if;
  insert into public.institutional_records(
    institution_id,account_type,identifier,original_data,current_data,verification_status,source,created_by,updated_by
  )
  values(p_institution_id,p_account_type,trim(p_identifier),p_data,p_data,'pending','manual',p_actor_id,p_actor_id)
  returning id into record_id;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(
    p_actor_id,p_institution_id,'institutional_record_created','institutional_record',record_id::text,
    jsonb_build_object('account_type',p_account_type,'identifier_suffix',right(trim(p_identifier),3),'source','manual')
  );
  return record_id;
end;
$function$
) then raise exception 'invalid official email'; end if;
    if length(official_phone)>32 or (official_phone<>'' and official_phone !~ '^\\+[1-9][0-9]{7,14} (p_data->>'programme_id')::uuid;
    level_id := (p_data->>'learning_level_id')::uuid;
    if not exists(
      select 1 from public.programmes p
      join public.institution_programme_offerings o on o.programme_id=p.id
      where p.id=programme_id and p.active and o.institution_id=p_institution_id and o.status='active'
    ) or not exists(select 1 from public.learning_levels where id=level_id and active) then
      raise exception 'academic assignment unavailable';
    end if;
  end if;
  insert into public.institutional_records(
    institution_id,account_type,identifier,original_data,current_data,verification_status,source,created_by,updated_by
  )
  values(p_institution_id,p_account_type,trim(p_identifier),p_data,p_data,'pending','manual',p_actor_id,p_actor_id)
  returning id into record_id;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(
    p_actor_id,p_institution_id,'institutional_record_created','institutional_record',record_id::text,
    jsonb_build_object('account_type',p_account_type,'identifier_suffix',right(trim(p_identifier),3),'source','manual')
  );
  return record_id;
end;
$function$
) then raise exception 'invalid official phone'; end if;
    p_data := jsonb_set(p_data,'{official_email}',coalesce(to_jsonb(nullif(official_email,'')),'null'::jsonb),true);
    p_data := jsonb_set(p_data,'{official_phone}',coalesce(to_jsonb(nullif(official_phone,'')),'null'::jsonb),true);
    programme_id := (p_data->>'programme_id')::uuid;
    level_id := (p_data->>'learning_level_id')::uuid;
    if not exists(
      select 1 from public.programmes p
      join public.institution_programme_offerings o on o.programme_id=p.id
      where p.id=programme_id and p.active and o.institution_id=p_institution_id and o.status='active'
    ) or not exists(select 1 from public.learning_levels where id=level_id and active) then
      raise exception 'academic assignment unavailable';
    end if;
  end if;
  insert into public.institutional_records(
    institution_id,account_type,identifier,original_data,current_data,verification_status,source,created_by,updated_by
  )
  values(p_institution_id,p_account_type,trim(p_identifier),p_data,p_data,'pending','manual',p_actor_id,p_actor_id)
  returning id into record_id;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(
    p_actor_id,p_institution_id,'institutional_record_created','institutional_record',record_id::text,
    jsonb_build_object('account_type',p_account_type,'identifier_suffix',right(trim(p_identifier),3),'source','manual')
  );
  return record_id;
end;
$function$

revoke all on function public.create_institutional_record(uuid,uuid,text,text,jsonb) from public,anon;
grant execute on function public.create_institutional_record(uuid,uuid,text,text,jsonb) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.update_institutional_record(p_actor_id uuid, p_record_id uuid, p_next_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'private'
AS $function$
declare rec record; next_status text; fields jsonb; required_permission text; official_email text; official_phone text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' and p_actor_id is distinct from auth.uid() then raise exception 'forbidden'; end if;
  select * into rec from public.institutional_records where id=p_record_id for update;
  if not found then raise exception 'record unavailable'; end if;
  required_permission := case when rec.account_type='student' then 'students.manage' else 'staff.manage' end;
  if not private.has_institution_permission_for_actor(p_actor_id,rec.institution_id,required_permission) then raise exception 'forbidden'; end if;
  if p_next_data is null or jsonb_typeof(p_next_data) is distinct from 'object' or nullif(trim(p_next_data->>'full_name'),'') is null then raise exception 'invalid record data'; end if;
  if p_next_data ?| array['identifier','institution_id','account_user_id','account_type','verification_status','verified_data'] then raise exception 'protected record field'; end if;
  if rec.account_type='student' then
    official_email := lower(trim(coalesce(p_next_data->>'official_email','')));
    official_phone := coalesce(public.normalize_institution_phone(nullif(trim(coalesce(p_next_data->>'official_phone','')),'')),'');
    if official_email='' and official_phone='' then raise exception 'official email or phone is required'; end if;
    if length(official_email)>254 or (official_email<>'' and official_email !~* '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+ case when rec.account_user_id is null then 'pending' else 'needs_review' end;
  select coalesce(jsonb_agg(key order by key),'[]'::jsonb) into fields
  from (
    select keys.key
    from jsonb_object_keys(rec.current_data || p_next_data) as keys(key)
    where rec.current_data->keys.key is distinct from p_next_data->keys.key
  ) changed;
  if fields='[]'::jsonb then
    return jsonb_build_object('updated',false,'verificationStatus',rec.verification_status,'changedFields',fields);
  end if;
  update public.institutional_records
     set current_data=p_next_data,verification_status=next_status,updated_by=p_actor_id,updated_at=now()
   where id=rec.id;
  insert into public.institutional_record_change_log(record_id,actor_id,changed_fields,previous_data,next_data)
  values(rec.id,p_actor_id,fields,rec.current_data,p_next_data);
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(
    p_actor_id,rec.institution_id,'institutional_record_corrected','institutional_record',rec.id::text,
    jsonb_build_object('fields',fields,'linked_account',rec.account_user_id is not null)
  );
  return jsonb_build_object('updated',true,'verificationStatus',next_status,'changedFields',fields);
end;
$function$
) then raise exception 'invalid official email'; end if;
    if length(official_phone)>32 or (official_phone<>'' and official_phone !~ '^\\+[1-9][0-9]{7,14} case when rec.account_user_id is null then 'pending' else 'needs_review' end;
  select coalesce(jsonb_agg(key order by key),'[]'::jsonb) into fields
  from (
    select keys.key
    from jsonb_object_keys(rec.current_data || p_next_data) as keys(key)
    where rec.current_data->keys.key is distinct from p_next_data->keys.key
  ) changed;
  if fields='[]'::jsonb then
    return jsonb_build_object('updated',false,'verificationStatus',rec.verification_status,'changedFields',fields);
  end if;
  update public.institutional_records
     set current_data=p_next_data,verification_status=next_status,updated_by=p_actor_id,updated_at=now()
   where id=rec.id;
  insert into public.institutional_record_change_log(record_id,actor_id,changed_fields,previous_data,next_data)
  values(rec.id,p_actor_id,fields,rec.current_data,p_next_data);
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(
    p_actor_id,rec.institution_id,'institutional_record_corrected','institutional_record',rec.id::text,
    jsonb_build_object('fields',fields,'linked_account',rec.account_user_id is not null)
  );
  return jsonb_build_object('updated',true,'verificationStatus',next_status,'changedFields',fields);
end;
$function$
) then raise exception 'invalid official phone'; end if;
    if rec.account_user_id is not null and (
      lower(coalesce(rec.current_data->>'official_email','')) is distinct from official_email
      or coalesce(public.normalize_institution_phone(rec.current_data->>'official_phone'),'') is distinct from official_phone
    ) then raise exception 'verified contact change workflow required'; end if;
    p_next_data := jsonb_set(p_next_data,'{official_email}',coalesce(to_jsonb(nullif(official_email,'')),'null'::jsonb),true);
    p_next_data := jsonb_set(p_next_data,'{official_phone}',coalesce(to_jsonb(nullif(official_phone,'')),'null'::jsonb),true);
  end if;
  next_status := case when rec.account_user_id is null then 'pending' else 'needs_review' end;
  select coalesce(jsonb_agg(key order by key),'[]'::jsonb) into fields
  from (
    select keys.key
    from jsonb_object_keys(rec.current_data || p_next_data) as keys(key)
    where rec.current_data->keys.key is distinct from p_next_data->keys.key
  ) changed;
  if fields='[]'::jsonb then
    return jsonb_build_object('updated',false,'verificationStatus',rec.verification_status,'changedFields',fields);
  end if;
  update public.institutional_records
     set current_data=p_next_data,verification_status=next_status,updated_by=p_actor_id,updated_at=now()
   where id=rec.id;
  insert into public.institutional_record_change_log(record_id,actor_id,changed_fields,previous_data,next_data)
  values(rec.id,p_actor_id,fields,rec.current_data,p_next_data);
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(
    p_actor_id,rec.institution_id,'institutional_record_corrected','institutional_record',rec.id::text,
    jsonb_build_object('fields',fields,'linked_account',rec.account_user_id is not null)
  );
  return jsonb_build_object('updated',true,'verificationStatus',next_status,'changedFields',fields);
end;
$function$

revoke all on function public.update_institutional_record(uuid,uuid,jsonb) from public,anon;
grant execute on function public.update_institutional_record(uuid,uuid,jsonb) to authenticated,service_role;
