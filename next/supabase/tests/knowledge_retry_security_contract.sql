-- Read-only contract for owner-targeted retries; run in isolated local/staging DB.
begin;
do $$
begin
  if not has_function_privilege('service_role','public.claim_knowledge_processing_jobs(integer,uuid,uuid)','execute') then
    raise exception 'Only the trusted processing worker may claim targeted jobs';
  end if;
  if has_function_privilege('authenticated','public.claim_knowledge_processing_jobs(integer,uuid,uuid)','execute')
     or has_function_privilege('anon','public.claim_knowledge_processing_jobs(integer,uuid,uuid)','execute') then
    raise exception 'Clients must not claim queue records directly';
  end if;
  if not (select prosecdef from pg_proc where oid='public.claim_knowledge_processing_jobs(integer,uuid,uuid)'::regprocedure) then
    raise exception 'Queue claims must execute through the controlled worker RPC';
  end if;
end $$;
rollback;
