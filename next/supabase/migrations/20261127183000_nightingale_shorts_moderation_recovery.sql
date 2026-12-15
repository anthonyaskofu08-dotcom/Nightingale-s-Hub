-- Track the beginning of automated Shorts moderation.
alter table public.nightingale_shorts
  add column if not exists moderation_started_at timestamptz;

create index if not exists nightingale_shorts_stale_processing_idx
  on public.nightingale_shorts(moderation_started_at)
  where moderation_status = 'processing';
