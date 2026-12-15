-- ============================================================================
-- Real Estate CRM — Plans Migration (purana LIGHT/PREMIUM -> FREE/STANDARD/PREMIUM)
-- ============================================================================
-- Ye file SIRF us database par chalani hai jo pehle se LIVE hai (purani
-- schema.sql se bana hua). Naye/fresh database ke liye schema.sql hi kaafi
-- hai, ye migration wahan chalane ki zaroorat nahi (chal jaye to nuqsan bhi
-- nahi — file idempotent hai, dobara chalane se data kharab nahi hota).
--
-- Istemaal: Supabase Dashboard -> SQL Editor -> ye poori file paste karke Run.
-- Poori file ek transaction mein hai: beech mein koi error aaya to kuch bhi
-- apply nahi hoga, database purani halat mein hi rahega.
--
-- Kya hota hai:
--   * FREE     : roz AAJ ki latest 20 properties, contact HIDDEN, videos nahi.
--   * STANDARD : roz AAJ ki latest 100 properties, contact VISIBLE,
--                owner / original message / source group HIDDEN, videos nahi.
--   * PREMIUM  : sab properties, sab fields, videos + alerts.
--   * Naya signup: plan 'free' + 7 din PREMIUM-level trial
--     (profiles.trial_ends_at = signup + 7 din), phir khud FREE.
--   * Purane 'light' users -> 'free'. Un ko NAYA trial NAHI milta
--     (trial_ends_at null rehta hai) aur un ki purani plan_expiry saaf ho
--     jati hai (purani schema mein wohi 7-din trial ki date thi, jo asal
--     mein kabhi premium deti hi nahi thi).
--   * Purane 'premium' users premium hi rehte hain, plan_expiry jaisi thi
--     waisi rehti hai (guzar chuki ho to effective plan khud 'free').
--   * master_admin hamesha premium rehta hai.
--
-- Videos ki gating pehle se my_plan() = 'premium' par hai (property_media
-- policy + can_read_property_media_object storage helper), is liye naye
-- my_plan() ke saath free/standard ko videos band aur trial/premium ko
-- khuli khud ho jati hain — un policies ko chherne ki zaroorat nahi.
--
-- SECURITY NOTE: Is file mein koi secret / key nahi hai.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Naya column: trial_ends_at
--    (purane users ke liye null rahega = koi trial nahi)
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists trial_ends_at timestamptz;

-- ----------------------------------------------------------------------------
-- 2. Plan par laga purana check constraint hatao
--    Constraint ka naam jo bhi ho (profiles_plan_check ya kuch aur), plan
--    column wala har check constraint yahan gir jata hai. Role / daily_limit
--    wale checks ko haath nahi lagta. Dobara chalane par naya constraint
--    (step 4 wala) gir kar dobara ban jata hai — is liye file idempotent hai.
-- ----------------------------------------------------------------------------
do $$
declare
  c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.profiles'::regclass
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%plan%'
      and pg_get_constraintdef(con.oid) not ilike '%plan_expiry%'
  loop
    execute format('alter table public.profiles drop constraint %I', c.conname);
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Maujooda users ko naye plans par le jao
--    trial_ends_at ko yahan bilkul haath nahi lagaya gaya: purane users ko
--    naya trial nahi milta, aur agar file dobara chale to jin naye users ka
--    trial chal raha hai un ka trial bhi mehfooz rehta hai.
-- ----------------------------------------------------------------------------

-- purana light -> free (koi aur ajeeb value ho to woh bhi free, taaki
-- step 4 ka naya check constraint fail na ho)
update public.profiles
set plan = 'free'
where plan not in ('free', 'standard', 'premium');

-- master_admin hamesha premium, koi expiry / trial nahi
update public.profiles
set plan = 'premium',
    plan_expiry = null,
    trial_ends_at = null,
    daily_limit = 1000000
where role = 'master_admin';

-- free: purani plan_expiry saaf (woh purane nakam trial ki date thi),
-- daily_limit mirror 20
update public.profiles
set plan_expiry = null,
    daily_limit = 20
where plan = 'free';

-- standard: plan_expiry jaisi hai waisi (paid muddat), mirror 100
update public.profiles
set daily_limit = 100
where plan = 'standard';

-- premium: plan_expiry jaisi hai waisi, mirror 1000000 (amlan unlimited)
update public.profiles
set daily_limit = 1000000
where plan = 'premium';

-- ----------------------------------------------------------------------------
-- 4. Naya plan check constraint + default 'free'
-- ----------------------------------------------------------------------------
alter table public.profiles
  alter column plan set default 'free';

alter table public.profiles
  add constraint profiles_plan_check
  check (plan in ('free', 'standard', 'premium'));

-- ----------------------------------------------------------------------------
-- 5. my_plan() — EFFECTIVE plan, gating ka har faisla isi se hota hai:
--      master_admin -> premium
--      trial chal raha ho (trial_ends_at > now()) -> premium
--      paid standard/premium, expiry null/future -> wahi plan
--      warna -> free (trial khatam / paid plan expire, auto downgrade)
--      profile na mile / login na ho -> free
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 6. my_daily_limit() — EFFECTIVE plan se roz ki limit:
--      premium (trial/master bhi) -> 1000000 (amlan unlimited)
--      standard -> 100, free -> 20
--    profiles.daily_limit column sirf mirror hai; asal limit yahan se aati
--    hai taaki trial/expiry par column update kiye baghair limit badal jaye.
-- ----------------------------------------------------------------------------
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

revoke all on function public.my_plan() from public, anon;
revoke all on function public.my_daily_limit() from public, anon;
grant execute on function public.my_plan() to authenticated;
grant execute on function public.my_daily_limit() to authenticated;

-- ----------------------------------------------------------------------------
-- 7. properties_for_me view — gated data
--      premium (trial/master) -> sab rows, sab fields
--      standard               -> AAJ ki latest 100 rows; contact visible,
--                                owner / source / original NULL
--      free                   -> AAJ ki latest 20 rows; contact / owner /
--                                source / original sab NULL
--      login na ho            -> koi row nahi
--    Column names/order bilkul purane walay hain (create or replace view
--    ki shart), sirf contact ki gating badli hai.
-- ----------------------------------------------------------------------------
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

revoke all on public.properties_for_me from public, anon;
grant select on public.properties_for_me to authenticated;

-- ----------------------------------------------------------------------------
-- 8. Signup trigger — naya user: plan 'free', plan_expiry null,
--    trial_ends_at = now() + 7 din (7 din premium-level, phir khud free),
--    daily_limit mirror 20.
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles
    (id, email, full_name, role, plan, plan_expiry, trial_ends_at, daily_limit)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name',
             new.raw_user_meta_data ->> 'name'),
    'subscriber',
    'free',
    null,
    now() + interval '7 days',
    20
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 9. Plan/role protection — aam user apna role / plan / plan_expiry /
--    trial_ends_at / daily_limit / email / id nahi badal sakta (warna khud
--    apna trial barha kar hamesha premium reh sakta tha). Master_admin aur
--    SQL Editor (auth.uid() null) badal sakte hain.
-- ----------------------------------------------------------------------------
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_master_admin() then
    if new.id            is distinct from old.id
       or new.email       is distinct from old.email
       or new.role        is distinct from old.role
       or new.plan        is distinct from old.plan
       or new.plan_expiry   is distinct from old.plan_expiry
       or new.trial_ends_at is distinct from old.trial_ends_at
       or new.daily_limit   is distinct from old.daily_limit
       or new.created_at  is distinct from old.created_at then
      raise exception 'Plan/role sirf master_admin badal sakta hai';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.protect_profile_fields() from public, anon, authenticated;

drop trigger if exists profiles_protect_fields on public.profiles;
create trigger profiles_protect_fields
  before update on public.profiles
  for each row execute function public.protect_profile_fields();

commit;

-- ============================================================================
-- Migration ke baad check (chaaho to ye queries alag se chalao):
--
--   -- har plan ke kitne users hain ('light' bilkul nahi hona chahiye):
--   select plan, role, count(*) from public.profiles group by plan, role;
--
--   -- purane users ka trial null hona chahiye, master premium:
--   select email, role, plan, plan_expiry, trial_ends_at, daily_limit
--   from public.profiles order by created_at;
-- ============================================================================
