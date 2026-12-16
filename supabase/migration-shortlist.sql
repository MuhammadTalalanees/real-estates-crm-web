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
