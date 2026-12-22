// Deploy ke waqt yahan Supabase Project URL + publishable anon key bharni hai
// (Supabase Dashboard -> Project Settings -> API). Jab tak khali hai, app
// setup message dikhayegi.
//
// NOTE: Ye file jaan-boojh kar .gitignore mein NAHI hai — GitHub Pages par
// chahiye, aur anon key publishable hoti hai; asal protection database ki
// Row Level Security (RLS) policies deti hain.
// service_role key KABHI yahan mat dalna — wo RLS bypass kar deti hai.
window.SUPABASE_URL = "https://tipiurzontgcblsqzbkz.supabase.co";
window.SUPABASE_ANON_KEY = "sb_publishable_-P0LnHUPghGm0IVf0T9L0g_vAInto4c";
// Saaf share link ka base (Cloudflare Worker, cloudflare/worker.js).
// Worker deploy hone ke baad yahan uska URL dalo, jaise
// "https://real-estates.<account>.workers.dev" — phir share link
// <base>/<token> wala saaf link jayega. Khali ho to purana link
// (Edge Function, warna direct) fallback chalta hai.
window.SHARE_LINK_BASE = "https://real-estates.realestates.workers.dev";
