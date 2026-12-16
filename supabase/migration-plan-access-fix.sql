-- ============================================================================
-- Plan access fix (16 Dec 2026): re-assert gating functions + views exactly
-- as in schema.sql, idempotent. Premium (plan='premium', expiry future/null)
-- must get ALL properties + contact + videos; Standard 100/day + contact;
-- Free 20/day, contact hidden. Safe to run repeatedly in SQL Editor.
-- ============================================================================
begin;

create or replace function public.my_plan()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select case
               when p.role = 'master_admin' then 'premium'
               when p.trial_ends_at is not null
                    and p.trial_ends_at > now() then 'premium'
               when p.plan in ('standard', 'premium')
                    and (p.plan_expiry is null or p.plan_expiry > now())
                 then p.plan
               else 'free'
             end
      from public.profiles p
      where p.id = auth.uid()
    ),
    'free'
  );
$$;

-- Roz kitni properties milengi — EFFECTIVE plan se (my_plan()):
--   premium (trial/master bhi) -> 1000000 (amlan unlimited; asal mein view
--                                  premium ko sab rows deta hai, ye limit
--                                  sirf free/standard par lagti hai)
--   standard -> 100 (AAJ ki latest 100)
--   free     -> 20  (AAJ ki latest 20)
-- profiles.daily_limit column par bharosa nahi karte, warna trial khatam /
-- plan expire hone par limit purani reh jati.
create or replace function public.my_daily_limit()
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select case public.my_plan()
           when 'premium'  then 1000000
           when 'standard' then 100
           else 20
         end;
$$;

-- Kya ye property abhi wale user ko dikh sakti hai?
--   premium (trial/master bhi): har property.
--   free/standard: sirf AAJ ki (Asia/Karachi date) latest my_daily_limit()
--                  properties (free 20, standard 100).
-- Ye function property_media / shortlist / storage policies mein use hota hai,
-- taaki free/standard user locked property ki tasaveer bhi na nikaal sake.
create or replace function public.property_visible_to_me(p_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then false
    when public.my_plan() = 'premium' then exists (
      select 1 from public.properties pr where pr.id = p_property_id
    )
    else p_property_id in (
      select pr.id
      from public.properties pr
      where (pr.created_at at time zone 'Asia/Karachi')::date
            = (now() at time zone 'Asia/Karachi')::date
      order by pr.created_at desc, pr.id desc
      limit public.my_daily_limit()
    )
  end;
$$;

-- Storage object parh sakta hai ya nahi (Section 7 ki policy use karti hai):
--   premium (trial/master bhi): bucket ki har file.
--   free/standard: sirf woh IMAGE jo us ko dikhne wali property ki ho.
-- Is se video files free/standard user ke liye storage level par bhi band hain,
-- chahe us ko file ka path kahin se mil bhi jaye.
create or replace function public.can_read_property_media_object(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then false
    when public.my_plan() = 'premium' then true
    else exists (
      select 1
      from public.property_media m
      where m.storage_path = p_object_name
        and m.media_type = 'image'
        and public.property_visible_to_me(m.property_id)
    )
  end;
$$;

-- RPC: free/standard user ke liye kitni properties LOCKED hain
-- (dashboard par "X aur properties Premium mein" dikhane ke liye).
-- premium (trial/master bhi) ke liye hamesha 0.
-- Locked = kul properties - dikhne wali.
create or replace function public.locked_property_count()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then 0::bigint
    when public.my_plan() = 'premium' then 0::bigint
    else greatest(
      (select count(*) from public.properties)
      - (
          select count(*)
          from (
            select pr.id
            from public.properties pr
            where (pr.created_at at time zone 'Asia/Karachi')::date
                  = (now() at time zone 'Asia/Karachi')::date
            order by pr.created_at desc, pr.id desc
            limit public.my_daily_limit()
          ) visible_today
        ),
      0::bigint
    )
  end;
$$;

-- In functions ko sirf login (authenticated) users chala saken.
-- (Policies ke andar bhi yehi permission chahiye hoti hai.)
revoke all on function public.is_master_admin() from public, anon;
revoke all on function public.my_plan() from public, anon;
revoke all on function public.my_daily_limit() from public, anon;
revoke all on function public.property_visible_to_me(uuid) from public, anon;
revoke all on function public.can_read_property_media_object(text) from public, anon;
revoke all on function public.locked_property_count() from public, anon;
grant execute on function public.is_master_admin() to authenticated;
grant execute on function public.my_plan() to authenticated;
grant execute on function public.my_daily_limit() to authenticated;
grant execute on function public.property_visible_to_me(uuid) to authenticated;
grant execute on function public.can_read_property_media_object(text) to authenticated;
grant execute on function public.locked_property_count() to authenticated;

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
  r.updated_at
from ranked r
cross join me
where me.uid is not null
  and (
    me.plan = 'premium'
    or (r.is_today and r.rn_today <= me.lim)
  );

-- View sirf login users ke liye; anon/public ko bilkul nahi.
revoke all on public.properties_for_me from public, anon;
grant select on public.properties_for_me to authenticated;

-- Shortlisted properties hamesha dikhen, plan ki daily limit ke bawajood.
-- User ne jo property shortlist ki hai, wo usay Matching mein nazar aani
-- chahiye chahe wo aaj ki Free/Standard limit se bahir ho ya purani ho.
-- Contact/owner gating properties_for_me jaisi hi hai.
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
  s.created_at as shortlisted_at
from public.shortlist s
join public.properties pr on pr.id = s.property_id
where s.user_id = auth.uid();

revoke all on public.shortlisted_properties_for_me from public, anon;
grant select on public.shortlisted_properties_for_me to authenticated;

commit;
