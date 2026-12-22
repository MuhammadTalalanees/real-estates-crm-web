-- ============================================================================
-- Migration: Property share links (22 Dec 2026)
-- Talal ka feature: single property ya multiple selected properties share
-- karna (WhatsApp / Copy Link / device share sheet). Link khulne par
-- WITHOUT login sirf wahi shared properties view-only nazar aayen —
-- poora dashboard nahi, poori inventory public nahi.
--
-- Security design:
--   * property_shares table: har share ka apna unguessable UUID token,
--     sirf usi share ki property_ids. Table anon ko bilkul band hai.
--   * Public parhna sirf get_shared_properties(share_id) RPC se hota hai
--     (security definer): token sahi ho to sirf unhi ids ki properties,
--     warna khali. Contact tabhi jab share banane wale ka plan contact
--     dekh sakta tha (Standard/Premium/Master); videos tabhi jab banane
--     wala Premium/Master tha. Ye dono flags insert policy database level
--     par check karti hai — Free user chahe to bhi contact/video wala
--     share nahi bana sakta.
--   * Share sirf un properties ka ban sakta hai jo banane wale ko khud
--     dikhti hain (property_visible_to_me) — locked property share karke
--     us ka data nahi nikaala ja sakta.
--   * Media files: bucket PRIVATE hi rehta hai. Anon ko sirf un files ka
--     signed URL ban sakta hai jo kisi share mein shamil property ki hon
--     (video sirf tab jab share mein videos shamil hon). Baaki files anon
--     ke liye band hain. Koi secret/key public nahi hota — anon key pehle
--     se hi frontend mein hai, asal hifazat ye policies hain.
--   * Owner/dealer naam sirf Premium share mein; source group aur original
--     WhatsApp message share mein KABHI nahi jata.
-- Idempotent hai — dobara chalane se nuqsan nahi.
-- ============================================================================

begin;

create table if not exists public.property_shares (
  id              uuid primary key default gen_random_uuid(),
  property_ids    uuid[] not null,
  include_contact boolean not null default false,
  include_videos  boolean not null default false,
  created_by      uuid not null references public.profiles(id) on delete cascade,
  created_at      timestamptz not null default now(),
  constraint property_shares_not_empty
    check (array_length(property_ids, 1) between 1 and 100)
);

alter table public.property_shares enable row level security;

revoke all on public.property_shares from public, anon;
grant select, insert, delete on public.property_shares to authenticated;

-- Apne shares parho / delete karo; master sab ke.
drop policy if exists property_shares_select on public.property_shares;
create policy property_shares_select on public.property_shares
  for select to authenticated
  using (created_by = auth.uid() or public.is_master_admin());

drop policy if exists property_shares_delete on public.property_shares;
create policy property_shares_delete on public.property_shares
  for delete to authenticated
  using (created_by = auth.uid() or public.is_master_admin());

-- Share banana: sirf apne naam par, sirf woh properties jo khud ko
-- dikhti hain, contact sirf Standard/Premium plan par, videos sirf
-- Premium par (trial/master bhi premium hain — my_plan()).
drop policy if exists property_shares_insert on public.property_shares;
create policy property_shares_insert on public.property_shares
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and (not include_contact or public.my_plan() in ('standard', 'premium'))
    and (not include_videos or public.my_plan() = 'premium')
    and not exists (
      select 1
      from unnest(property_ids) as pid
      where not public.property_visible_to_me(pid)
    )
  );

-- ----------------------------------------------------------------------------
-- Public shared view RPC. Token (share id) sahi ho to sirf usi share ki
-- properties + un ki media list; warna null. Anon aur authenticated dono
-- chala sakte hain — yehi bina-login wala rasta hai.
-- ----------------------------------------------------------------------------
create or replace function public.get_shared_properties(p_share_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when s.id is null then null else jsonb_build_object(
    'share_id', s.id,
    'created_at', s.created_at,
    'properties', coalesce((
      select jsonb_agg(prop order by ord)
      from (
        select ord, jsonb_build_object(
          'id', pr.id,
          'title', pr.title,
          'category', pr.category,
          'deal_type', pr.deal_type,
          'location', pr.location,
          'sector', pr.sector,
          'block', pr.block,
          'block_sector', pr.block_sector,
          'landmark', pr.landmark,
          'rooms', pr.rooms,
          'size', pr.size,
          'size_unit', pr.size_unit,
          'price', pr.price,
          'contact', case when s.include_contact then pr.contact else null end,
          'owner_name', case when s.include_videos then pr.owner_name else null end,
          'utilities', pr.utilities,
          'lift_available', pr.lift_available,
          'status', pr.status,
          'notes', pr.notes,
          'maps_url', pr.maps_url,
          'created_at', pr.created_at
        ) as prop
        from unnest(s.property_ids) with ordinality as u(pid, ord)
        join public.properties pr on pr.id = u.pid
      ) t
    ), '[]'::jsonb),
    'media', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'property_id', m.property_id,
        'media_type', m.media_type,
        'url', m.url,
        'storage_path', m.storage_path,
        'created_at', m.created_at
      ) order by m.created_at, m.id)
      from public.property_media m
      where m.property_id = any (s.property_ids)
        and (m.media_type = 'image' or s.include_videos)
    ), '[]'::jsonb)
  ) end
  from (select 1) dummy
  left join public.property_shares s on s.id = p_share_id;
$$;

revoke all on function public.get_shared_properties(uuid) from public;
grant execute on function public.get_shared_properties(uuid) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- Shared media files anon ke liye: sirf woh file jo kisi share mein
-- shamil property ki ho (video sirf videos-wale share mein). Is se share
-- page bina login signed URL bana kar image/video dikha sakta hai, lekin
-- baaki private bucket anon ke liye band rehta hai.
-- ----------------------------------------------------------------------------
create or replace function public.shared_media_object_readable(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.property_media m
    join public.property_shares s
      on m.property_id = any (s.property_ids)
    where m.storage_path = p_object_name
      and (m.media_type = 'image' or s.include_videos)
  );
$$;

revoke all on function public.shared_media_object_readable(text) from public;
grant execute on function public.shared_media_object_readable(text) to anon, authenticated;

drop policy if exists property_media_objects_shared_select on storage.objects;
create policy property_media_objects_shared_select on storage.objects
  for select to anon
  using (
    bucket_id = 'property-media'
    and public.shared_media_object_readable(name)
  );

commit;
