-- Allow all registered account types to upload Nightingale Shorts.
-- Uploader role is descriptive metadata, not an upload permission.

alter table public.nightingale_shorts
  drop constraint if exists nightingale_shorts_uploader_role_check;
