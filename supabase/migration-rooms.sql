-- ============================================================================
-- Migration: Rooms field (21 Dec 2026)
-- Talal ka change: "Building Name / Number" field ki jagah "Rooms"
-- (masalan 2 Bed Lounge, 3 Bed, 4 Rooms).
-- building_name column aur uska purana data MEHFOOZ rehta hai, delete
-- kuch nahi hota — sirf UI se Building hata kar Rooms aa gaya hai.
-- Rooms sab plans ko visible hai (contact jaisi private maloomat nahi).
-- Idempotent hai — dobara chalane se nuqsan nahi.
-- ============================================================================

begin;

alter table public.properties
  add column if not exists rooms text;

-- Views dobara: rooms column AAKHIR mein add hai taaki create-or-replace
-- chal sake (purane columns ki jagah/order nahi badli). Gating wahi hai:
-- free = aaj ki 20, contact hidden; standard = aaj ki 100, contact
-- visible; premium/trial/master = sab.
create or replace view public.properties_for_me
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
  r.notes,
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

create or replace view public.shortlisted_properties_for_me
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
  pr.notes,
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

commit;
