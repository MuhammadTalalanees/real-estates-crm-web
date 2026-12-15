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
