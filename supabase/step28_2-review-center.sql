-- Mil Abbr Tools — Step 28.2
-- Review Center metadata.
--
-- This migration does NOT modify Full Form, Abbreviation, aliases, search_terms,
-- categories or active status. It only adds review-tracking columns.

begin;

alter table public.abbreviations
  add column if not exists reviewed_at timestamptz;

alter table public.abbreviations
  add column if not exists reviewed_by uuid;

create index if not exists abbreviations_reviewed_at_idx
  on public.abbreviations (reviewed_at);

comment on column public.abbreviations.reviewed_at is
  'When an admin manually confirmed/reviewed this record.';

comment on column public.abbreviations.reviewed_by is
  'Authenticated admin user id that last manually confirmed/reviewed this record.';

commit;

-- Verification
select
  column_name,
  data_type,
  is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'abbreviations'
  and column_name in ('reviewed_at', 'reviewed_by')
order by column_name;
