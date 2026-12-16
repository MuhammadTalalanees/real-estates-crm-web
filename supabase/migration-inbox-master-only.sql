-- WhatsApp Deal Inbox sirf Master Admin ke paas.
-- migration-inbox-all-plans.sql ko ulta karta hai:
--   properties direct table  : sirf master_admin (parhna + likhna)
--   property_media likhna    : sirf master_admin
--   storage upload           : sirf master_admin
--   property_duplicate_exists: drop (ab zaroorat nahi)
-- Subscriber ka rasta sirf properties_for_me view hai (plan gating wahan hai).
-- Idempotent hai, dobara chalane se nuqsan nahi.

begin;

-- properties: aam user ka insert/select band, wapas master-only
drop policy if exists properties_select on public.properties;
drop policy if exists properties_insert on public.properties;
drop policy if exists properties_update on public.properties;
drop policy if exists properties_delete on public.properties;
drop policy if exists properties_master_all on public.properties;

create policy properties_master_all on public.properties
  for all to authenticated
  using (public.is_master_admin())
  with check (public.is_master_admin());

-- property_media: likhna sirf master_admin (select policy waisi hi rehti hai)
drop policy if exists property_media_insert on public.property_media;
drop policy if exists property_media_update on public.property_media;
drop policy if exists property_media_delete on public.property_media;
drop policy if exists property_media_write on public.property_media;

create policy property_media_write on public.property_media
  for all to authenticated
  using (public.is_master_admin())
  with check (public.is_master_admin());

-- storage upload sirf master_admin
drop policy if exists property_media_objects_insert on storage.objects;
create policy property_media_objects_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'property-media'
    and public.is_master_admin()
  );

-- duplicate RPC ab istemal nahi hota (dashboard se bhi hata diya hai)
drop function if exists public.property_duplicate_exists(text, numeric, text, text, text);

commit;
