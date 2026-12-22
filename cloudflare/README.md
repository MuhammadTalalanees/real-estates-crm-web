# Saaf Share Link — Cloudflare Worker

Share link Supabase wala ajeeb link nahi, saaf normal link hoga:

```
https://real-estates.<account>.workers.dev/<share-token>
```

- WhatsApp/Facebook crawler ko OG HTML milta hai — preview mein property
  image ka thumbnail + title/location/price.
- Insaan ko seedha bina-login view-only shared page milta hai — sirf wahi
  shared property/properties, kuch aur nahi. Code kabhi nahi dikhta.
- Koi secret nahi; data public RPC `get_shared_properties(token)` se.

## Deploy (browser se)

1. Cloudflare Dashboard → **Workers & Pages** → **Create** → **Worker**.
2. Naam: `real-estates` → **Deploy** (pehle sample code deploy ho jayega).
3. **Edit code** → purana code hata kar `worker.js` ka poora code paste:
   https://raw.githubusercontent.com/MuhammadTalalanees/real-estates-crm-web/master/cloudflare/worker.js
4. **Deploy** dabao. Koi setting, variable ya secret nahi chahiye.
5. Worker ka URL note karo, jaise
   `https://real-estates.<account>.workers.dev`.

## Deploy ke baad (link on karna)

Worker URL milte hi do jagah dalna hai, tab share link saaf wala jayega
(us se pehle purana link fallback chalta hai, share tootta nahi):

1. Dashboard: `config.js` mein `window.SHARE_LINK_BASE = "https://real-estates.<account>.workers.dev";`
2. APK: `MainActivity.kt` mein `SHARE_LINK_BASE` constant wahi URL,
   phir APK rebuild + Download App update.

## Test

1. Naya share link banao (dashboard hard-refresh ke baad) — link
   `real-estates...workers.dev/...` wala aana chahiye.
2. Link WhatsApp par bhejo — preview mein property image + title/price.
   (WhatsApp purane link ka preview cache karta hai, test naye link se.)
3. Link kholo — seedha sirf shared property, view only, bina login.
