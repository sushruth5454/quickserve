-- WP8: category imagery foundation (forward-only).
-- Adds nullable categories.image_path, a public read-only bucket for category photos
-- (writes restricted to admins), and the default-OFF `category_images` switch.
-- No rows are seeded: images are uploaded by admins later, and the app falls back to the icon when image_path is null.
--
-- ROLLBACK (manual, only if the feature is abandoned; do not run automatically):
--   delete from storage.objects where bucket_id = 'category-images';
--   drop policy if exists category_images_public_read on storage.objects;
--   drop policy if exists category_images_admin_insert on storage.objects;
--   drop policy if exists category_images_admin_update on storage.objects;
--   drop policy if exists category_images_admin_delete on storage.objects;
--   delete from storage.buckets where id = 'category-images';
--   alter table public.categories drop column if exists image_path;
--   delete from public.feature_flags where key = 'category_images';

alter table public.categories
  add column if not exists image_path text null
    constraint categories_image_path_shape
      check (image_path is null or (length(image_path) between 1 and 300 and image_path ~ '^[a-z0-9][a-z0-9/_.-]*\.(webp|jpe?g)$'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('category-images', 'category-images', true, 204800, array['image/webp', 'image/jpeg']::text[])
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists category_images_public_read on storage.objects;
drop policy if exists category_images_admin_insert on storage.objects;
drop policy if exists category_images_admin_update on storage.objects;
drop policy if exists category_images_admin_delete on storage.objects;

create policy category_images_public_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'category-images');
create policy category_images_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'category-images' and public._is_admin());
create policy category_images_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'category-images' and public._is_admin())
  with check (bucket_id = 'category-images' and public._is_admin());
create policy category_images_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'category-images' and public._is_admin());

insert into public.feature_flags (key, enabled, label, description, group_name, sort_order)
values
  ('category_images', false, 'Category photos', 'Show photos on category tiles. Off: category tiles show the existing icon.', 'Customer experience', 66)
on conflict (key) do nothing;
