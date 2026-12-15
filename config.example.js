// Supabase config — is file ko copy karke config.js banao aur values bharo.
// Supabase Dashboard -> Project Settings -> API se milengi:
//   SUPABASE_URL      = Project URL        (maslan https://xxxx.supabase.co)
//   SUPABASE_ANON_KEY = publishable / anon key
//
// SECURITY: Yahan SIRF publishable anon key dalni hai. Ye key public hoti hai
// aur Row Level Security (RLS) ke saath safe hai — asal protection RLS
// policies deti hain. service_role key KABHI yahan mat dalna: wo RLS bypass
// kar deti hai aur GitHub Pages par public ho jayegi = poora database khula.
window.SUPABASE_URL = "https://YOUR-PROJECT-REF.supabase.co";
window.SUPABASE_ANON_KEY = "YOUR-PUBLISHABLE-ANON-KEY";
