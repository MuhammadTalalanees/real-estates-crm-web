-- ============================================================================
-- Real Estate CRM — Supabase Database Schema
-- ============================================================================
-- Talal ka model:
--   * Frontend: GitHub Pages (static) + Supabase backend/database.
--   * Ek shared MASTER INVENTORY hai. Properties sirf master_admin add karta
--     hai (APK usi ke paas hai, WhatsApp groups se properties aati hain).
--   * Users dashboard link se login karte hain (subscriber).
--   * FREE plan    : roz sirf AAJ ki latest 20 properties,
--                    contact / owner / original message / source group HIDDEN,
--                    videos NAHI milti.
--   * STANDARD     : roz sirf AAJ ki latest 100 properties, contact VISIBLE,
--                    lekin owner / original message / source group HIDDEN,
--                    videos NAHI milti.
--   * PREMIUM      : sab properties (purani bhi), sab fields, videos + alerts.
--   * Signup par default: plan 'free', lekin pehle 7 din PREMIUM-level trial
--     (profiles.trial_ends_at). Trial khatam hote hi user khud FREE ho jata
--     hai — koi cron / manual downgrade nahi chahiye, my_plan() har query
--     par effective plan nikaalta hai.
--   * Purana 'light' plan ab 'free' hai. Jo database pehle se live hai us par
--     ye file dobara chalane ke bajaye migration-plans.sql chalao (wahi
--     purane users ko free par le jata hai, un ko naya trial NAHI milta).
--
-- Istemaal: Supabase Dashboard -> SQL Editor -> ye poori file paste karke Run.
-- File idempotent hai jahan mumkin ho (dobara chalane se data delete nahi hota,
-- tables/policies dobara ban jati hain, purana data mehfooz rehta hai).
--
-- SECURITY NOTE: Is file mein koi secret / key nahi hai. Frontend mein sirf
-- Supabase ka anon (publishable) key use hoga — asal hifazat neeche wali
-- Row Level Security (RLS) policies se hoti hai, key chhupane se nahi.
-- ============================================================================

-- gen_random_uuid() ke liye (Supabase par aam tor par pehle se hota hai)
create extension if not exists pgcrypto;


-- ============================================================================
-- SECTION 1: TABLES
-- ============================================================================

-- ----------------------------------------------------------------------------
-- profiles: har login user ki profile (auth.users se 1-to-1)
--   role: 'master_admin' (Talal/APK wala) ya 'subscriber' (dashboard user)
--   plan: 'free' / 'standard' / 'premium' — ye PAID plan hai. plan_expiry
--         guzar jaye to effective plan auto 'free' samjha jata hai.
--   trial_ends_at: signup par now() + 7 din. Jab tak ye waqt baaki hai,
--         effective plan 'premium' hai chahe plan 'free' hi kyun na ho.
--         Effective plan hamesha my_plan() se nikaalo (Section 3), plan
--         column ko direct parh kar faisla mat karo.
--   daily_limit: sirf display/mirror column (free 20, standard 100,
--         premium 1000000). Asal limit my_daily_limit() deta hai, taaki
--         trial shuru/khatam ya plan expire hone par column update kiye
--         baghair limit khud badal jaye.
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  email          text,
  full_name      text,
  role           text not null default 'subscriber'
                 check (role in ('master_admin', 'subscriber')),
  plan           text not null default 'free'
                 check (plan in ('free', 'standard', 'premium')),
  plan_expiry    timestamptz,
  trial_ends_at  timestamptz,
  daily_limit    int  not null default 20 check (daily_limit >= 0),
  created_at     timestamptz not null default now()
);

-- Agar profiles table pehle se maujood thi (purani schema) to naya column
-- yahan add ho jata hai. NOTE: purane live database par plan values /
-- check constraint badalne ke liye migration-plans.sql chalana hai,
-- sirf ye file dobara chalana kaafi nahi.
alter table public.profiles
  add column if not exists trial_ends_at timestamptz;

-- ----------------------------------------------------------------------------
-- properties: MASTER INVENTORY (shared). Sirf master_admin likh sakta hai,
-- subscribers ko is table ka direct access bilkul NAHI hai — woh sirf
-- properties_for_me view se gated data dekhte hain (Section 3).
-- Jo cheez WhatsApp message mein nahi thi, woh column EMPTY (null) rahega —
-- kuch invent nahi karna.
-- fingerprint: duplicate pehchan ke liye unique hash (parser banata hai).
-- ----------------------------------------------------------------------------
create table if not exists public.properties (
  id               uuid primary key default gen_random_uuid(),
  title            text,
  category         text,            -- maslan Plot / House / Flat / Shop (free text)
  deal_type        text,            -- maslan Sale / Rent (free text)
  location         text,
  sector           text,
  block            text,
  size             numeric,
  size_unit        text,            -- maslan Sq Yd / Marla / Kanal / Sq Ft
  price            bigint,          -- PKR mein poori qeemat (maslan 12500000)
  contact          text,            -- FREE se hidden; STANDARD + PREMIUM ko visible
  owner_name       text,            -- sirf PREMIUM ko visible
  facing           text,
  corner           boolean,
  status           text not null default 'Available',
  source_group     text,            -- sirf PREMIUM ko visible (kis WhatsApp group se aaya)
  original_message text,            -- sirf PREMIUM ko visible (asli WhatsApp message)
  fingerprint      text unique,     -- duplicate check; null ho to multiple chal sakte hain
  maps_url         text,
  location_features text,           -- Location Features / Attributes (corner,
                                    -- facing park, near school waghera).
                                    -- NOTE: is mein contact number na likho,
                                    -- ye sab plans ko dikhta hai. Purana naam
                                    -- notes tha; live DB par rename ke liye
                                    -- migration-location-features.sql chalao.
  landmark         text,            -- near landmark (sab plans ko visible)
  block_sector     text,            -- combined Block / Sector / Phase / Precinct
  utilities        text,            -- utilities available (jo mention ho wahi)
  lift_available   boolean,         -- Yes/No; null = mention nahi hua
  building_name    text,            -- purana field, data mehfooz (UI mein nahi)
  rooms            text,            -- Rooms (2 Bed Lounge / 3 Bed / 4 Rooms)
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- Purane live database par naye columns ke liye
-- migration-property-fields.sql chalana hai.

-- ----------------------------------------------------------------------------
-- property_media: property ki images/videos. Asli file Storage bucket
-- 'property-media' mein hoti hai (Section 6), yahan sirf us ka path hai.
-- Videos sirf premium ko milti hain (trial wala user bhi effective premium
-- hai; master_admin bhi). Free/standard ko kabhi nahi (policy Section 5).
-- ----------------------------------------------------------------------------
create table if not exists public.property_media (
  id           uuid primary key default gen_random_uuid(),
  property_id  uuid not null references public.properties (id) on delete cascade,
  media_type   text not null check (media_type in ('image', 'video')),
  storage_path text,                -- bucket ke andar ka path
  url          text,                -- agar kahin aur host ho to direct URL
  created_at   timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Neeche wali tables har subscriber ki APNI hain (owner_id = us ki apni id).
-- Ek subscriber doosre ka data kabhi nahi dekh sakta. Master_admin sab
-- dekh sakta hai (support/admin ke liye).
-- ----------------------------------------------------------------------------

-- leads: customer requirements
create table if not exists public.leads (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references public.profiles (id) on delete cascade,
  name             text,
  contact          text,
  category         text,
  location         text,
  budget_min       bigint,
  budget_max       bigint,
  size             numeric,
  size_unit        text,
  requirement_type text,            -- maslan Buy / Rent
  source           text,
  priority         text not null default 'Warm'
                   check (priority in ('Hot', 'Warm', 'Cold')),
  status           text not null default 'New',
  assigned_to      uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now()
);

-- followups: lead ke follow-up reminders
create table if not exists public.followups (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  lead_id    uuid not null references public.leads (id) on delete cascade,
  title      text,
  due_at     timestamptz,
  notes      text,
  status     text not null default 'Pending',   -- Pending / Done / ...
  created_at timestamptz not null default now()
);

-- deals: pipeline (stage fixed list mein se hoga)
create table if not exists public.deals (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid not null references public.profiles (id) on delete cascade,
  title               text,
  client_name         text,
  client_contact      text,
  property_id         uuid references public.properties (id) on delete set null,
  deal_value          bigint,
  expected_commission bigint,
  stage               text not null default 'New Lead'
                      check (stage in ('New Lead', 'Contacted', 'Site Visit',
                                       'Negotiation', 'Token-Booking',
                                       'Closed Won', 'Closed Lost')),
  expected_close_date date,
  notes               text,
  created_at          timestamptz not null default now()
);

-- dealers: dealer/agent contacts
create table if not exists public.dealers (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  name       text,
  contact    text,
  areas      text,
  notes      text,
  created_at timestamptz not null default now()
);

-- commissions: deal par commission (due / paid / pending)
create table if not exists public.commissions (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  deal_id    uuid references public.deals (id) on delete set null,
  amount     bigint,
  percent    numeric,
  status     text not null default 'pending'
             check (status in ('due', 'paid', 'pending')),
  due_date   date,
  paid_at    timestamptz,
  notes      text,
  created_at timestamptz not null default now()
);

-- shortlist: user ki pasandeeda properties (ek property ek dafa hi)
create table if not exists public.shortlist (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  created_at  timestamptz not null default now(),
  unique (user_id, property_id)
);

-- matching_config: property matching ke weights (har user ki ek row)
create table if not exists public.matching_config (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null unique
                      references public.profiles (id) on delete cascade,
  location_weight     numeric not null default 40,
  size_weight         numeric not null default 25,
  budget_weight       numeric not null default 25,
  features_weight     numeric not null default 10,
  min_score           numeric not null default 60,
  max_price_variance  numeric not null default 20   -- percent
);

-- audit_log: kis ne kya kiya (sirf parhna + naya likhna; edit/delete nahi)
create table if not exists public.audit_log (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references public.profiles (id) on delete set null,
  action     text,
  entity     text,
  entity_id  uuid,
  detail     jsonb,
  created_at timestamptz not null default now()
);


-- ============================================================================
-- SECTION 2: INDEXES (search/filter tez karne ke liye)
-- fingerprint par unique index table definition mein hi ban gaya hai.
-- ============================================================================
create index if not exists idx_properties_created_at on public.properties (created_at desc);
create index if not exists idx_properties_category   on public.properties (category);
create index if not exists idx_properties_location   on public.properties (location);
create index if not exists idx_properties_price      on public.properties (price);
create index if not exists idx_property_media_property on public.property_media (property_id);
create index if not exists idx_leads_owner       on public.leads (owner_id);
create index if not exists idx_followups_owner   on public.followups (owner_id);
create index if not exists idx_followups_lead    on public.followups (lead_id);
create index if not exists idx_deals_owner       on public.deals (owner_id);
create index if not exists idx_dealers_owner     on public.dealers (owner_id);
create index if not exists idx_commissions_owner on public.commissions (owner_id);
create index if not exists idx_shortlist_user    on public.shortlist (user_id);
create index if not exists idx_audit_log_user    on public.audit_log (user_id);
create index if not exists idx_audit_log_created on public.audit_log (created_at desc);


-- ============================================================================
-- SECTION 3: HELPER FUNCTIONS
-- Ye SECURITY DEFINER hain: ye RLS bypass karke profiles parhte hain, warna
-- profiles ki apni policy in ko rok deti aur infinite recursion ho jata.
-- search_path khaali rakha hai aur har naam fully-qualified hai — ye Supabase
-- ki recommended secure practice hai (koi doosra schema beech mein nahi aa
-- sakta). auth.uid() = abhi login user ki id (login na ho to null).
-- ============================================================================

-- Kya abhi wala user master_admin hai?
create or replace function public.is_master_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'master_admin'
  );
$$;

-- Abhi wale user ka EFFECTIVE plan — gating ka har faisla isi se hota hai:
--   * master_admin hamesha 'premium' (us par koi pabandi nahi)
--   * trial chal raha ho (trial_ends_at > now()) to 'premium' — chahe paid
--     plan 'free' ho ya 'standard' (trial premium-level hai)
--   * paid plan 'standard'/'premium' aur plan_expiry null ya future mein ho
--     to wahi plan
--   * warna 'free' (trial khatam, ya paid plan expire — auto downgrade,
--     koi cron nahi chahiye)
--   * profile na mile / login na ho to 'free' (sab se mehfooz default)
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


-- ============================================================================
-- SECTION 4: GATED VIEW — properties_for_me
-- Subscribers properties table ko DIRECT kabhi nahi parhte (Section 5 ki
-- policy sirf master ko ijazat deti hai). Woh hamesha is view se parhte hain.
--
-- Ye view security_invoker = false hai, matlab ye view ke owner (postgres)
-- ke haq se properties parhta hai aur table ki RLS bypass karta hai — LEKIN
-- gating ye khud karta hai:
--   * login na ho            -> koi row nahi
--   * premium (trial/master) -> sab rows, sab fields
--   * standard               -> sirf AAJ ki latest 100 rows; contact visible,
--                               lekin owner_name / original_message /
--                               source_group hamesha NULL
--   * free                   -> sirf AAJ ki latest 20 rows, aur contact /
--                               owner_name / original_message / source_group
--                               hamesha NULL
-- Frontend query maslan:
--   supabase.from('properties_for_me').select('*').order('created_at', ...)
-- ============================================================================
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


-- ============================================================================
-- SECTION 5: ROW LEVEL SECURITY (RLS) — asal hifazat yahan hai
-- Har table par RLS ON. Policy na mile to access band (default deny).
-- Policies dobara chalane ke qabil hain: pehle drop if exists, phir create.
-- ============================================================================
alter table public.profiles        enable row level security;
alter table public.properties      enable row level security;
alter table public.property_media  enable row level security;
alter table public.leads           enable row level security;
alter table public.followups       enable row level security;
alter table public.deals           enable row level security;
alter table public.dealers         enable row level security;
alter table public.commissions     enable row level security;
alter table public.shortlist       enable row level security;
alter table public.matching_config enable row level security;
alter table public.audit_log       enable row level security;

-- Table-level grants: anon (bina login) ko kuch nahi; authenticated ko
-- sirf woh operations jo policies phir row-by-row check karti hain.
-- (Grant akela kuch nahi kholta — RLS policy bhi pass karni padti hai.)
revoke all on public.profiles, public.properties, public.property_media,
              public.leads, public.followups, public.deals, public.dealers,
              public.commissions, public.shortlist, public.matching_config,
              public.audit_log
  from public, anon;

grant select, update, delete
  on public.profiles to authenticated;          -- insert signup trigger karta hai
grant select, insert, update, delete
  on public.properties, public.property_media,
     public.leads, public.followups, public.deals, public.dealers,
     public.commissions, public.shortlist, public.matching_config
  to authenticated;
grant select, insert
  on public.audit_log to authenticated;         -- audit edit/delete nahi hota

-- ----------------------------------------------------------------------------
-- profiles policies
--   parhna : apni profile, ya master sab ki
--   update : apni profile (sirf full_name waghera — plan/role trigger rokta
--            hai, Section 6), ya master kisi ki bhi (plan assign karne ke liye)
--   insert : koi nahi (signup trigger banata hai)
--   delete : sirf master
-- ----------------------------------------------------------------------------
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_master_admin());

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_master_admin())
  with check (id = auth.uid() or public.is_master_admin());

drop policy if exists profiles_delete on public.profiles;
create policy profiles_delete on public.profiles
  for delete to authenticated
  using (public.is_master_admin());

-- ----------------------------------------------------------------------------
-- properties policies — SAB SE SAKHT
-- Direct table sirf master_admin ke liye hai (parhna bhi, likhna bhi).
-- Subscriber direct query kare to use 0 rows milengi; us ka rasta sirf
-- properties_for_me view hai jahan gating hoti hai.
-- ----------------------------------------------------------------------------
drop policy if exists properties_master_all on public.properties;
create policy properties_master_all on public.properties
  for all to authenticated
  using (public.is_master_admin())
  with check (public.is_master_admin());

-- ----------------------------------------------------------------------------
-- property_media policies
--   parhna : images us property ki jo user ko dikh sakti hai;
--            videos sirf premium ko (trial/master bhi premium hain).
--            (Free/standard ko locked property ki image bhi nahi milti, aur
--            video row to bilkul nahi — chahe property aaj ki hi kyun na ho.)
--   likhna : sirf master_admin (APK se upload wahi karta hai)
-- ----------------------------------------------------------------------------
drop policy if exists property_media_select on public.property_media;
create policy property_media_select on public.property_media
  for select to authenticated
  using (
    public.is_master_admin()
    or (
      public.property_visible_to_me(property_id)
      and (media_type = 'image' or public.my_plan() = 'premium')
    )
  );

drop policy if exists property_media_write on public.property_media;
create policy property_media_write on public.property_media
  for all to authenticated
  using (public.is_master_admin())
  with check (public.is_master_admin());

-- ----------------------------------------------------------------------------
-- Apne-data wali tables: leads / deals / dealers / commissions
-- Sirf apna data (owner_id = auth.uid()); master sab dekh/badhal sakta hai.
-- Subscriber kisi aur ke naam par row nahi bana sakta (with check).
-- ----------------------------------------------------------------------------
drop policy if exists leads_own on public.leads;
create policy leads_own on public.leads
  for all to authenticated
  using (owner_id = auth.uid() or public.is_master_admin())
  with check (owner_id = auth.uid() or public.is_master_admin());

drop policy if exists deals_own on public.deals;
create policy deals_own on public.deals
  for all to authenticated
  using (owner_id = auth.uid() or public.is_master_admin())
  with check (owner_id = auth.uid() or public.is_master_admin());

drop policy if exists dealers_own on public.dealers;
create policy dealers_own on public.dealers
  for all to authenticated
  using (owner_id = auth.uid() or public.is_master_admin())
  with check (owner_id = auth.uid() or public.is_master_admin());

-- commissions: deal_id diya ho to woh deal bhi usi owner ki honi chahiye
drop policy if exists commissions_own on public.commissions;
create policy commissions_own on public.commissions
  for all to authenticated
  using (owner_id = auth.uid() or public.is_master_admin())
  with check (
    (owner_id = auth.uid() or public.is_master_admin())
    and (
      deal_id is null
      or exists (
        select 1 from public.deals d
        where d.id = commissions.deal_id
          and d.owner_id = commissions.owner_id
      )
    )
  );

-- followups: lead bhi usi owner ki honi chahiye
drop policy if exists followups_own on public.followups;
create policy followups_own on public.followups
  for all to authenticated
  using (owner_id = auth.uid() or public.is_master_admin())
  with check (
    (owner_id = auth.uid() or public.is_master_admin())
    and exists (
      select 1 from public.leads l
      where l.id = followups.lead_id
        and l.owner_id = followups.owner_id
    )
  );

-- shortlist: sirf apni; aur sirf woh property jo user ko dikh sakti hai
-- (free/standard user locked property shortlist karke us ka data nahi
--  nikaal sakta; pehle se shortlist ki hui property plan expire hone par
--  bhi list mein rehti hai lekin us ki tafseel view se nahi milegi jab
--  tak woh dobara visible na ho)
drop policy if exists shortlist_select on public.shortlist;
create policy shortlist_select on public.shortlist
  for select to authenticated
  using (user_id = auth.uid() or public.is_master_admin());

drop policy if exists shortlist_insert on public.shortlist;
create policy shortlist_insert on public.shortlist
  for insert to authenticated
  with check (
    (user_id = auth.uid() or public.is_master_admin())
    and public.property_visible_to_me(property_id)
  );

drop policy if exists shortlist_delete on public.shortlist;
create policy shortlist_delete on public.shortlist
  for delete to authenticated
  using (user_id = auth.uid() or public.is_master_admin());

-- matching_config: sirf apni config
drop policy if exists matching_config_own on public.matching_config;
create policy matching_config_own on public.matching_config
  for all to authenticated
  using (user_id = auth.uid() or public.is_master_admin())
  with check (user_id = auth.uid() or public.is_master_admin());

-- audit_log: apna log parho, apne naam se naya likho; edit/delete kisi ko nahi
drop policy if exists audit_log_select on public.audit_log;
create policy audit_log_select on public.audit_log
  for select to authenticated
  using (user_id = auth.uid() or public.is_master_admin());

drop policy if exists audit_log_insert on public.audit_log;
create policy audit_log_insert on public.audit_log
  for insert to authenticated
  with check (user_id = auth.uid() or public.is_master_admin());


-- ============================================================================
-- SECTION 6: TRIGGERS
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 6a. Signup trigger: auth.users mein naya user bane to profiles row khud
--     ban jaye — role subscriber, paid plan 'free', plan_expiry null, aur
--     trial_ends_at = now() + 7 din (pehle 7 din premium-level access,
--     phir khud FREE — my_plan() dekho).
--     full_name signup metadata se aata hai agar frontend ne bheja ho.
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

-- Jo users is schema se PEHLE signup kar chuke hain aur jin ki profile abhi
-- tak nahi bani, un ki profile bhi bana do — bilkul naye signup jaisi
-- (free + 7 din trial). Dobara chalane par maujooda profiles ko haath nahi
-- lagta (on conflict do nothing), is liye purane users ko is se naya trial
-- nahi milta.
insert into public.profiles
  (id, email, full_name, role, plan, plan_expiry, trial_ends_at, daily_limit)
select
  u.id,
  u.email,
  coalesce(u.raw_user_meta_data ->> 'full_name',
           u.raw_user_meta_data ->> 'name'),
  'subscriber',
  'free',
  null,
  now() + interval '7 days',
  20
from auth.users u
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 6b. Plan/role protection: aam user apni profile mein sirf full_name jaisi
--     cheezein badal sakta hai. role / plan / plan_expiry / trial_ends_at /
--     daily_limit / email / id badalne ki koshish ho to update ruk jayegi
--     (warna user khud apna trial barha kar hamesha premium reh sakta tha).
--     Master_admin ye sab badal sakta hai (plan assign karna usi ka kaam hai).
--     SQL Editor se chalayi gayi query (auth.uid() null) bhi chalegi — isi
--     liye pehle master ko promote karna neeche wali comment wali query se
--     mumkin hai.
-- ----------------------------------------------------------------------------
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_master_admin() then
    if new.id          is distinct from old.id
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

-- ----------------------------------------------------------------------------
-- 6c. properties.updated_at har update par khud fresh ho jaye
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

drop trigger if exists properties_set_updated_at on public.properties;
create trigger properties_set_updated_at
  before update on public.properties
  for each row execute function public.set_updated_at();


-- ============================================================================
-- SECTION 7: STORAGE — bucket 'property-media' (PRIVATE)
-- ----------------------------------------------------------------------------
-- Bucket private rakho (public = false). Public bucket hota to jis ke paas
-- bhi file ka URL hota woh bina login video dekh leta — gating khatam.
-- Sahi tareeqa: frontend property_media rows parhta hai (videos free/
-- standard ko milti hi nahi), phir har file ke liye SIGNED URL banata hai:
--   supabase.storage.from('property-media').createSignedUrl(path, 3600)
-- Signed URL bhi neeche wali select policy se guzarta hai, aur policy
-- can_read_property_media_object() se check karti hai: free/standard user
-- sirf apni dikhne wali property ki IMAGE ka signed URL bana sakta hai,
-- video ka nahi — chahe use path maloom bhi ho.
-- Upload / delete sirf master_admin (APK wala).
-- Path ka mashwara: properties/<property_id>/images/<file> aur
--                   properties/<property_id>/videos/<file>
-- (property_media.storage_path mein bilkul yehi path save karna hai.)
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('property-media', 'property-media', false)
on conflict (id) do update set public = false;

-- parhna (signed URL banana bhi isi policy se check hota hai)
drop policy if exists property_media_objects_select on storage.objects;
create policy property_media_objects_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'property-media'
    and public.can_read_property_media_object(name)
  );

-- upload sirf master
drop policy if exists property_media_objects_insert on storage.objects;
create policy property_media_objects_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'property-media'
    and public.is_master_admin()
  );

-- replace/rename sirf master
drop policy if exists property_media_objects_update on storage.objects;
create policy property_media_objects_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'property-media'
    and public.is_master_admin()
  )
  with check (
    bucket_id = 'property-media'
    and public.is_master_admin()
  );

-- delete sirf master
drop policy if exists property_media_objects_delete on storage.objects;
create policy property_media_objects_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'property-media'
    and public.is_master_admin()
  );


-- ============================================================================
-- SECTION 8: PEHLA MASTER_ADMIN BANANA (ek dafa, haath se)
-- ----------------------------------------------------------------------------
-- 1. Pehle dashboard se apne email se signup karo (profile auto ban jayegi).
-- 2. Phir Supabase SQL Editor mein neeche wali query chalao
--    (apna asal email likh kar, -- hata kar):
--
-- update public.profiles
-- set role = 'master_admin', plan = 'premium', plan_expiry = null,
--     trial_ends_at = null, daily_limit = 1000000
-- where email = 'apna-email@example.com';
--
-- Is ke baad master_admin kisi bhi user ka paid plan badal sakta hai:
--
-- STANDARD (30 din, roz 100, contact visible, videos nahi):
-- update public.profiles
-- set plan = 'standard', plan_expiry = now() + interval '30 days',
--     daily_limit = 100
-- where email = 'customer@example.com';
--
-- PREMIUM (30 din, sab kuch, videos + alerts):
-- update public.profiles
-- set plan = 'premium', plan_expiry = now() + interval '30 days',
--     daily_limit = 1000000
-- where email = 'customer@example.com';
--
-- FREE par wapas (trial bhi khatam karna ho to trial_ends_at = null):
-- update public.profiles
-- set plan = 'free', plan_expiry = null, trial_ends_at = null,
--     daily_limit = 20
-- where email = 'customer@example.com';
--
-- plan_expiry ya trial_ends_at guzarte hi user khud FREE ho jata hai,
-- kuch aur nahi karna. daily_limit sirf mirror hai — asal limit
-- my_daily_limit() effective plan se deta hai.
-- ============================================================================

-- ============================================================================
-- SECTION 9: PROPERTY SHARE LINKS (22 Dec 2026)
-- Single/multiple property share: bina login sirf shared properties
-- view-only. Poori tafseel migration-share-links.sql mein hai; ye section
-- usi ka sync hai taaki repo schema aur live database ek jaise rahen.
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
