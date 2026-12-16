-- Premium/Standard user jiska plan_expiry date-only save hone ki wajah se
-- din ke start par expire ho gaya tha, usay usi date ke end (Karachi) tak
-- theek karo. Pehle check:
-- select email, plan, plan_expiry, trial_ends_at from public.profiles;
update public.profiles
set plan_expiry = ((plan_expiry at time zone 'Asia/Karachi')::date + time '23:59:59')
                    at time zone 'Asia/Karachi'
where plan in ('standard','premium')
  and plan_expiry is not null
  and plan_expiry <= now()
  and (plan_expiry at time zone 'Asia/Karachi')::date
      >= (now() at time zone 'Asia/Karachi')::date;
