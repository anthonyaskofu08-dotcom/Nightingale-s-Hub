-- Generate permanent, sequential institutional school codes.
-- Existing institutions are numbered in creation order; future inserts receive the next code.
create sequence if not exists public.institution_school_code_seq;

lock table public.institutions in access exclusive mode;

with numbered as (
  select id, row_number() over (order by created_at asc, id asc) as sequence_number
  from public.institutions
)
update public.institutions as institution
set school_code = 'N' || lpad(numbered.sequence_number::text, 4, '0')
from numbered
where institution.id = numbered.id;

select setval(
  'public.institution_school_code_seq',
  greatest((select count(*) from public.institutions), 1),
  (select count(*) > 0 from public.institutions)
);

alter table public.institutions
  alter column school_code
  set default ('N' || lpad(nextval('public.institution_school_code_seq')::text, 4, '0'));

create unique index if not exists institutions_school_code_unique
  on public.institutions (upper(trim(school_code)));
