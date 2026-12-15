drop policy if exists nightingale_shorts_contributor_insert
on public.nightingale_shorts;

create policy nightingale_shorts_contributor_insert
on public.nightingale_shorts
for insert to authenticated
with check (
  owner_id = auth.uid()
  and moderation_status = 'pending'
  and published_at is null
  and removed_at is null
);
