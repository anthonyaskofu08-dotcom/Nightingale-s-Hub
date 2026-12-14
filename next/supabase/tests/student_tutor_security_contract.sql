-- Run in an isolated local/staging database after applying the local tutor migration.
-- This contract is read-only and aborts the test transaction.
begin;

do $$
begin
  if not (select relrowsecurity from pg_class where oid='public.student_tutor_conversations'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.student_tutor_messages'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.student_tutor_rate_limits'::regclass) then
    raise exception 'Tutor data and rate-limit tables require RLS';
  end if;
  if has_table_privilege('authenticated','public.student_tutor_rate_limits','select')
     or has_table_privilege('authenticated','public.student_tutor_rate_limits','insert') then
    raise exception 'Tutor rate-limit storage must not be directly readable or writable';
  end if;
  if has_table_privilege('authenticated','public.student_tutor_messages','insert')
     or has_table_privilege('authenticated','public.student_tutor_messages','update')
     or has_table_privilege('authenticated','public.student_tutor_messages','delete') then
    raise exception 'Tutor history must be written through the atomic exchange RPC';
  end if;
  if not has_function_privilege('authenticated','public.record_student_tutor_exchange(uuid,text,text,uuid[],text,text,text,text,text,numeric,text,jsonb,text)','execute')
     or not has_function_privilege('authenticated','public.reserve_student_tutor_request()','execute') then
    raise exception 'Tutor exchange and request reservation RPCs must be available';
  end if;
  if to_regprocedure('public.record_student_tutor_exchange(uuid,text,text,uuid[])') is not null then
    raise exception 'The legacy tutor RPC must not remain callable';
  end if;
  if not (select prosecdef from pg_proc where oid='public.record_student_tutor_exchange(uuid,text,text,uuid[],text,text,text,text,text,numeric,text,jsonb,text)'::regprocedure)
     or not (select prosecdef from pg_proc where oid='public.reserve_student_tutor_request()'::regprocedure) then
    raise exception 'Tutor RPCs must enforce ownership and throttling with controlled privileges';
  end if;
end $$;

rollback;
