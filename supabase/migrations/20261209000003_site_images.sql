-- תמונת הדמיה לכל אתר (מוצגת במסך הראשי במקום האימוג'י)
alter table public.sites add column if not exists image_path text;

-- תיקייה נפרדת לתמונות האתרים. קריאה – כל משתמש מחובר. העלאה ומחיקה – רק מנהל פרויקט.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-images', 'site-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy site_images_read on storage.objects for select to authenticated
  using (bucket_id = 'site-images' and public.is_active());
create policy site_images_write on storage.objects for insert to authenticated
  with check (bucket_id = 'site-images' and public.is_pm());
create policy site_images_update on storage.objects for update to authenticated
  using (bucket_id = 'site-images' and public.is_pm());
create policy site_images_remove on storage.objects for delete to authenticated
  using (bucket_id = 'site-images' and public.is_pm());
