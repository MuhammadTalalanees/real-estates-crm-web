-- ============================================================================
-- Migration: property "notes" column -> "location_features" (22 Dec 2026)
-- Talal: Notes field ka naam "Location Features / Attributes" hai, aur
-- database column bhi notes se location_features rename ho.
--
-- Data preserve hota hai: ye asal RENAME hai, naya khali column nahi —
-- purani values waisi ki waisi location_features mein rehti hain.
-- Views (properties_for_me, shortlisted_properties_for_me) dobara bante
-- hain location_features ke saath, aur "notes" alias bhi dete hain taaki
-- purana dashboard/APK code bhi na tootay. Share RPC
-- get_shared_properties bhi dono keys (location_features + notes) deta hai.
-- Naya code migration se pehle bhi chalta hai (notes parhta/likhta hai)
-- aur baad mein bhi (location_features).
--
-- Chalao: Supabase Dashboard -> project real-estates-crm -> SQL Editor ->
-- New query -> ye poora paste -> Run. Dobara chalana safe hai (idempotent).
-- Sirf properties.notes rename hota hai; followups/deals/dealers/
-- commissions ke apne notes columns waisay hi rehte hain.
-- ============================================================================

begin;

-- 0) Dependent views/function pehle hatao (neeche dobara bante hain),
--    warna column rename/drop dependency par ruk sakta hai.
drop view if exists public.properties_for_me;
drop view if exists public.shortlisted_properties_for_me;
drop function if exists public.get_shared_properties(uuid);

-- 1) Column rename (data preserve). Halat jo bhi ho, sahi natija:
--    sirf notes hai        -> rename kar do
--    dono hain             -> notes ki value location_features mein
--                             merge karke (khali ho to) notes hata do
--    sirf location_features-> kuch nahi (pehle se ho chuka)
--    dono nahi             -> location_features add kar do
do $$
declare
  has_notes boolean;
  has_features boolean;
begin
  select exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'properties'
                   and column_name = 'notes'),
         exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'properties'
                   and column_name = 'location_features')
    into has_notes, has_features;

  if has_notes and not has_features then
    alter table public.properties rename column notes to location_features;
  elsif has_notes and has_features then
    update public.properties
       set location_features = coalesce(location_features, notes)
     where notes is not null;
    alter table public.properties drop column notes;
  elsif not has_notes and not has_features then
    alter table public.properties add column location_features text;
  end if;
end $$;

comment on column public.properties.location_features is
  'Location Features / Attributes (corner, facing park, near school waghera). Sab plans ko visible — contact number is mein na likho.';

-- 2) Views dobara: location_features asal naam, notes alias purane code
--    ke liye. Grants bhi dobara diye hain.

create view public.properties_for_me
with (security_invoker = false)
as
with me as (
  select auth.uid() as uid,
         public.my_plan() as plan,
         public.my_daily_limit() as lim
),
ranked as (
  select
    pr.*,
    row_number() over (
      partition by (pr.created_at at time zone 'Asia/Karachi')::date
      order by pr.created_at desc, pr.id desc
    ) as rn_today,
    ((pr.created_at at time zone 'Asia/Karachi')::date
      = (now() at time zone 'Asia/Karachi')::date) as is_today
  from public.properties pr
)
select
  r.id,
  r.title,
  r.category,
  r.deal_type,
  r.location,
  r.sector,
  r.block,
  r.size,
  r.size_unit,
  r.price,
  case when me.plan in ('standard', 'premium')
       then r.contact else null end                                    as contact,
  case when me.plan = 'premium' then r.owner_name else null end       as owner_name,
  r.facing,
  r.corner,
  r.status,
  case when me.plan = 'premium' then r.source_group else null end     as source_group,
  case when me.plan = 'premium' then r.original_message else null end as original_message,
  r.fingerprint,
  r.maps_url,
  r.location_features,
  r.location_features as notes,  -- purane code ke liye alias
  r.created_by,
  r.created_at,
  r.updated_at,
  r.landmark,
  r.block_sector,
  r.utilities,
  r.lift_available,
  r.building_name,
  r.rooms
from ranked r
cross join me
where me.uid is not null
  and (
    me.plan = 'premium'
    or (r.is_today and r.rn_today <= me.lim)
  );

revoke all on public.properties_for_me from public, anon;
grant select on public.properties_for_me to authenticated;

create view public.shortlisted_properties_for_me
with (security_invoker = false)
as
select
  pr.id,
  pr.title,
  pr.category,
  pr.deal_type,
  pr.location,
  pr.sector,
  pr.block,
  pr.size,
  pr.size_unit,
  pr.price,
  case when public.my_plan() in ('standard', 'premium')
       then pr.contact else null end                                    as contact,
  case when public.my_plan() = 'premium' then pr.owner_name else null end as owner_name,
  pr.facing,
  pr.corner,
  pr.status,
  case when public.my_plan() = 'premium' then pr.source_group else null end     as source_group,
  case when public.my_plan() = 'premium' then pr.original_message else null end as original_message,
  pr.fingerprint,
  pr.maps_url,
  pr.location_features,
  pr.location_features as notes,  -- purane code ke liye alias
  pr.created_by,
  pr.created_at,
  pr.updated_at,
  s.id         as shortlist_id,
  s.created_at as shortlisted_at,
  pr.landmark,
  pr.block_sector,
  pr.utilities,
  pr.lift_available,
  pr.building_name,
  pr.rooms
from public.shortlist s
join public.properties pr on pr.id = s.property_id
where s.user_id = auth.uid();

revoke all on public.shortlisted_properties_for_me from public, anon;
grant select on public.shortlisted_properties_for_me to authenticated;

-- 3) Share RPC: location_features key, saath notes alias purane code ke liye.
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
          'location_features', pr.location_features,
          'notes', pr.location_features,  -- purane code ke liye alias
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

commit;
