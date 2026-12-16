-- WhatsApp Deal Inbox for all plans (Free/Standard/Premium/Trial/Master Admin)
-- Every signed-in user can ADD a property (created_by = themselves).
-- Update/delete of properties stays Master Admin only.
-- A user can read back only properties they added themselves (for insert
-- returning + duplicate check on their own rows); everyone else's data
-- still comes through the gated properties_for_me view.

begin;

-- Duplicate check without exposing other users' property rows.
create or replace function public.property_duplicate_exists(
  p_fingerprint text,
  p_size numeric,
  p_category text,
  p_contact text,
  p_location text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.properties pr
    where (p_fingerprint is not null and pr.fingerprint = p_fingerprint)
       or (
         p_contact is not null and p_size is not null and p_category is not null
         and pr.contact = p_contact
         and pr.size = p_size
         and lower(coalesce(pr.category, '')) = lower(p_category)
         and (
           p_location is null or pr.location is null
           or lower(pr.location) like '%' || lower(p_location) || '%'
           or lower(p_location) like '%' || lower(pr.location) || '%'
         )
       )
  );
$$;

revoke all on function public.property_duplicate_exists(text, numeric, text, text, text)
  from public, anon;
grant execute on function public.property_duplicate_exists(text, numeric, text, text, text)
  to authenticated;

-- Properties: split the old master-only ALL policy.
drop policy if exists properties_master_all on public.properties;
drop policy if exists properties_select on public.properties;
drop policy if exists properties_insert on public.properties;
drop policy if exists properties_update on public.properties;
drop policy if exists properties_delete on public.properties;

create policy properties_select on public.properties
  for select to authenticated
  using (public.is_master_admin() or created_by = auth.uid());

create policy properties_insert on public.properties
  for insert to authenticated
  with check (public.is_master_admin() or created_by = auth.uid());

create policy properties_update on public.properties
  for update to authenticated
  using (public.is_master_admin())
  with check (public.is_master_admin());

create policy properties_delete on public.properties
  for delete to authenticated
  using (public.is_master_admin());

-- Property media rows: insert only for a property you added (or master);
-- update/delete stays Master Admin only.
drop policy if exists property_media_write on public.property_media;
drop policy if exists property_media_insert on public.property_media;
drop policy if exists property_media_update on public.property_media;
drop policy if exists property_media_delete on public.property_media;

create policy property_media_insert on public.property_media
  for insert to authenticated
  with check (
    public.is_master_admin()
    or exists (
      select 1 from public.properties pr
      where pr.id = property_id and pr.created_by = auth.uid()
    )
  );

create policy property_media_update on public.property_media
  for update to authenticated
  using (public.is_master_admin())
  with check (public.is_master_admin());

create policy property_media_delete on public.property_media
  for delete to authenticated
  using (public.is_master_admin());

-- Storage upload: only into the folder of a property you added (or master).
-- Path format: properties/<property_id>/images|videos/<file>
drop policy if exists property_media_objects_insert on storage.objects;
create policy property_media_objects_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'property-media'
    and (
      public.is_master_admin()
      or exists (
        select 1 from public.properties pr
        where pr.created_by = auth.uid()
          and name like 'properties/' || pr.id::text || '/%'
      )
    )
  );

commit;
