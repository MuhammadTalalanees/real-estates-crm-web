# Real Estate CRM — Supabase + GitHub Pages Deploy Guide

Static frontend (GitHub Pages) + Supabase backend (Auth, Postgres + RLS, Storage).
Model: ek shared **master inventory** hai — properties sirf master admin add
karta hai (WhatsApp groups se), subscribers dashboard link se login karte hain.

- **Light plan:** roz sirf latest `daily_limit` (default 20) properties,
  contact / owner / original message / source group **hidden**, videos nahi.
- **Premium plan:** sab properties, sab fields, videos bhi.
- Gating database se hoti hai (RLS + `properties_for_me` view) — frontend sirf
  jo DB de wahi dikhata hai. Bucket private hai, media signed URL se khulta hai.

## Files

| File | Kaam |
|---|---|
| `index.html` | Poori web app (12 modules, mobile responsive, light theme) |
| `parser.js` | WhatsApp message parser (browser + Node dono) |
| `config.js` | Supabase Project URL + publishable anon key (deploy par bharna hai) |
| `config.example.js` | Config ki misal |
| `supabase/schema.sql` | Poora database schema + RLS + storage bucket (source of truth) |
| `test-parser.mjs` | Parser tests — chalao: `node test-parser.mjs` |
| `.gitignore` | `.env`, `*.db` waghera ignore (`config.js` jaan-boojh kar ignore NAHI) |

---

## Deploy — step by step

### Step 1: Supabase project banao (free)

1. [supabase.com](https://supabase.com) par account banao / login karo.
2. **New project** dabao, organization chuno, project ka naam rakho
   (maslan `real-estate-crm`).
3. **Database password** mazboot rakho aur kahin mehfooz jagah save karo —
   ye password kisi ke saath share nahi karna, GitHub par bhi nahi.
4. Region qareebi chuno (maslan Singapore), plan **Free** rakho, project banao.
5. Project tayyar hone mein 1–2 minute lag sakte hain, intezaar karo.

### Step 2: SQL Editor mein schema.sql chalao

1. Supabase Dashboard mein left menu se **SQL Editor** kholo → **New query**.
2. Is repo ki file `supabase/schema.sql` ka **poora** content copy karke paste karo.
3. **Run** dabao. "Success" aana chahiye.
4. Verify karo:
   - **Table Editor** mein tables nazar aayein: `profiles`, `properties`,
     `property_media`, `leads`, `followups`, `deals`, `dealers`,
     `commissions`, `shortlist`, `matching_config`, `audit_log`.
   - **Storage** mein bucket `property-media` bana ho aur **Private** ho
     (schema khud banata hai — haath se public bucket mat banana, warna
     videos bina login khul jayengi aur gating khatam ho jayegi).
5. File idempotent hai: dobara chalane se purana data delete nahi hota.

### Step 3: Authentication settings

1. Dashboard → **Authentication → Providers → Email**: enabled rakho.
2. **Confirm email** wala option:
   - **Testing ke liye OFF** kar sakte ho — signup karte hi foran login ho jayega.
   - **Public launch par ON rakho** — user ko email confirm karna padega,
     fake accounts nahi banenge. ON ho to signup ke baad app message degi
     "email confirm karke login karo".
3. **Authentication → URL Configuration**:
   - **Site URL** mein apna GitHub Pages wala address dalo (Step 5 ke baad
     milega, maslan `https://USERNAME.github.io/REPO-NAME/`).
   - Wahi address **Redirect URLs** mein bhi add karo.

### Step 4: config.js mein URL + anon key dalo

1. Dashboard → **Project Settings → API** kholo.
2. Wahan se **Project URL** aur **publishable / anon key** copy karo.
3. Is repo ki `config.js` file mein dono values dalo:

   ```js
   window.SUPABASE_URL = "https://TUMHARA-PROJECT-REF.supabase.co";
   window.SUPABASE_ANON_KEY = "TUMHARI-PUBLISHABLE-ANON-KEY";
   ```

4. ⚠️ **service_role / secret key KABHI nahi** — na `config.js` mein, na
   GitHub par, kahin bhi nahi. Wo key RLS bypass kar deti hai; public ho gayi
   to poora database khula samjho.
5. `config.js` git mein jaati hai aur ye theek hai: anon key publishable hoti
   hai, asal protection database ki RLS policies deti hain. Isi liye
   `.gitignore` mein `config.js` ignore nahi ki gayi.

### Step 5: GitHub repo + Pages on karo

1. GitHub par naya repo banao (maslan `real-estate-crm`).
2. Is folder ki saari files repo ke **root** mein push/upload karo
   (`index.html`, `parser.js`, `config.js`, `config.example.js`,
   `test-parser.mjs`, `README.md`, `.gitignore`, `supabase/schema.sql`).
   `index.html` root mein hona lazmi hai, warna Pages app nahi kholega.
3. Repo → **Settings → Pages** kholo.
4. **Build and deployment → Source:** `Deploy from a branch` chuno.
5. **Branch:** `main` (ya agar files `gh-pages` branch par hain to `gh-pages`)
   aur folder `/ (root)` chuno → **Save**.
6. 1–2 minute baad site live hogi:
   `https://USERNAME.github.io/REPO-NAME/`
7. Yehi address Step 3 ki URL Configuration mein dalna hai (agar reh gaya tha).

### Step 6: Pehla signup karke master_admin banao

1. Live site kholo, **apne asal email** se signup karo
   (confirm email ON hai to pehle email confirm karo, phir login karo).
   Signup par profile khud ban jati hai: role `subscriber`, plan `light`,
   14 din trial.
2. Supabase Dashboard → **SQL Editor → New query** mein ye query chalao
   (apna asal email likh kar):

   ```sql
   update public.profiles
   set role = 'master_admin', plan = 'premium', plan_expiry = null
   where email = 'apna-email@example.com';
   ```

3. Verify karo:

   ```sql
   select email, role, plan, plan_expiry, daily_limit
   from public.profiles;
   ```

4. Site par **logout karke dobara login** karo (ya hard refresh) — ab
   "Master Admin" badge aur WhatsApp Deal Inbox / User Management khule milenge.

Kisi customer ko Premium dena ho to dashboard ke **User Management** se plan +
expiry + daily limit assign karo, ya SQL se:

```sql
update public.profiles
set plan = 'premium', plan_expiry = now() + interval '30 days'
where email = 'customer@example.com';
```

`plan_expiry` guzarte hi user khud Light par wapas chala jata hai —
kuch aur karne ki zaroorat nahi.

### Step 7: Test checklist

Deploy ke baad ye sab ek ek karke check karo:

- [ ] **Master inbox add:** Master admin se WhatsApp Deal Inbox mein ek
      property message paste karke Extract → fields check karke Save karo.
      Property Inventory mein nazar aaye.
- [ ] **Duplicate check:** Wahi message dobara save karne ki koshish karo —
      "duplicate pehle se hai" aaye, price badla ho to update ka poochhe.
- [ ] **Media:** Ek property ke saath image + video upload karo — dono
      master ko Detail mein khulein (signed URL se).
- [ ] **Light gating:** Doosre email se naya account banao (Light plan).
      Check karo: sirf **aaj ki** latest 20 properties dikhein, contact /
      owner / original message / source group hidden ho, video na dikhe,
      locked count banner mein aaye. (Note: Light ko sirf aaj add hui
      properties milti hain, purani nahi.)
- [ ] **Light ka apna data:** Light user se lead, follow-up, deal, dealer,
      commission banao — doosre user ko ye nazar na aayein.
- [ ] **Shortlist + matching:** Property shortlist karo, Matching mein lead
      chuno, score aaye; Settings mein weights save hon.
- [ ] **Premium:** User Management se us Light user ko Premium + aane wali
      expiry do; logout/login ke baad sab properties, contact aur video
      dikhein. Phir expiry guzri hui date kar do — user wapas Light ho jaye.
- [ ] **Parser tests:** Local par `node test-parser.mjs` — sab PASS hon.

### Step 8: Domain baad mein add karna

Jab apna domain lagana ho:

1. Repo → **Settings → Pages → Custom domain** mein domain likho
   (maslan `crm.tumharadomain.com`) → **Save**.
   Repo mein `CNAME` file khud ban jayegi — use delete mat karna.
2. Apne DNS provider (jahan domain liya tha) ke DNS settings mein record banao:
   - Subdomain ke liye (`crm.` wala): **CNAME** record —
     Name: `crm`, Value: `USERNAME.github.io`
   - Root domain (`tumharadomain.com`) ke liye CNAME nahi chalta; wahan
     GitHub Pages ke **A records** lagte hain — taaza IPs GitHub Docs ke
     "Managing a custom domain for your GitHub Pages site" page se confirm
     karke dalo.
3. DNS phailne mein kuch minute se kuch ghante lag sakte hain. Pages settings
   mein "DNS check successful" aane ke baad **Enforce HTTPS** on kar do.
4. Supabase → **Authentication → URL Configuration** mein Site URL aur
   Redirect URLs naye domain se update kar do.

### Step 9: APK ke baare mein note (zaroori)

⚠️ **Maujooda Android APK (floating button wala) abhi purane Node backend ke
liye hai** — wo is Supabase version se connected nahi hai, aur APK mein is
site ka URL dalne se wo Supabase par kaam nahi karega.

Supabase version ke liye APK ko **baad mein Supabase API par shift karna
hoga**: APK master admin ke login se Supabase Auth se sign-in karega, phir
`properties` table mein insert aur `property-media` bucket mein upload karega
(anon key + RLS ke saath, bilkul is web app ki tarah — service_role key APK
mein bhi kabhi nahi dalni). Jab tak wo shift nahi hota, properties web app ke
WhatsApp Deal Inbox se add hongi.

---

## Security notes (hamesha yaad rakho)

- Sirf **publishable anon key** frontend/`config.js` mein jayegi.
  `service_role` key aur database password kabhi GitHub par nahi.
- Asal hifazat **RLS policies** hain (`supabase/schema.sql`) — schema chalaye
  baghair site live mat karo.
- Bucket `property-media` **private** rakho; media signed URL se khulta hai.
- Property ke **Location Features / Attributes mein contact number na likho** — ye field sab plans ko
  bhi dikhta hai. Contact sirf `contact` field mein rakho (wo hidden rehta hai).
- Jo cheez WhatsApp message mein mention na ho, wo field EMPTY rehta hai —
  kuch invent nahi hota.

## Schema ke column names (frontend inhi se aligned hai)

- `profiles`: id, email, full_name, role, plan, plan_expiry, daily_limit
- `properties`: title, category, deal_type, location, sector, block, size,
  size_unit, price, contact, owner_name, facing, corner (boolean), status,
  source_group, original_message, fingerprint, maps_url, location_features, created_by
- `property_media`: property_id, media_type, storage_path, url
- `leads`: owner_id, name, contact, category, location, budget_min,
  budget_max, size, size_unit, requirement_type, source, priority,
  assigned_to, status
- `followups`: owner_id, lead_id, title, due_at, notes, status
  (`Pending` / `Done`)
- `deals`: owner_id, title, client_name, client_contact, property_id,
  deal_value, expected_commission, stage, expected_close_date, notes
  (stages: New Lead / Contacted / Site Visit / Negotiation / Token-Booking /
  Closed Won / Closed Lost)
- `dealers`: owner_id, name, contact, areas, notes
- `commissions`: owner_id, deal_id, amount, percent, status
  (`pending` / `due` / `paid`), due_date, paid_at, notes
- `shortlist`: user_id, property_id
- `matching_config`: user_id (unique), location_weight, size_weight,
  budget_weight, features_weight, min_score, max_price_variance
- View `properties_for_me` + RPC `locked_property_count()` Light gating ke liye.
