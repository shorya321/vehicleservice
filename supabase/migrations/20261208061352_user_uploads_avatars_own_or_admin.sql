-- user-uploads avatars: a user may write only their own avatar file; admins any avatar
-- (vendor audit 2026-12-04, #10b). Before this, any signed-in user could delete or
-- overwrite ANY file in the bucket (other users' avatars, site logos) and upload an
-- avatar under someone else's id. Own file = avatars/{auth.uid()}-<anything>, no subfolder,
-- which is the only name the app writes (lib/storage/avatar.ts newAvatarPath).
-- Admin > Users > photo uploads/removes another user's avatar with the admin's own login.
-- Site logos keep their own admin policies; settings, business avatars use the service key.
-- Undo: see UNDO file beside the mirrored migration.

drop policy if exists "Authenticated users can delete avatar images" on storage.objects;
drop policy if exists "Authenticated users can update avatar images" on storage.objects;
drop policy if exists "Authenticated users can upload avatar images" on storage.objects;

create policy "Users manage own avatar, admins any: insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'user-uploads'
    and (storage.foldername(name))[1] = 'avatars'
    and array_length(storage.foldername(name), 1) = 1
    and (
      starts_with(storage.filename(name), auth.uid()::text || '-')
      or exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'::user_role)
    )
  );

create policy "Users manage own avatar, admins any: update"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'user-uploads'
    and (storage.foldername(name))[1] = 'avatars'
    and array_length(storage.foldername(name), 1) = 1
    and (
      starts_with(storage.filename(name), auth.uid()::text || '-')
      or exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'::user_role)
    )
  )
  with check (
    bucket_id = 'user-uploads'
    and (storage.foldername(name))[1] = 'avatars'
    and array_length(storage.foldername(name), 1) = 1
    and (
      starts_with(storage.filename(name), auth.uid()::text || '-')
      or exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'::user_role)
    )
  );

create policy "Users manage own avatar, admins any: delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'user-uploads'
    and (storage.foldername(name))[1] = 'avatars'
    and array_length(storage.foldername(name), 1) = 1
    and (
      starts_with(storage.filename(name), auth.uid()::text || '-')
      or exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'::user_role)
    )
  );
