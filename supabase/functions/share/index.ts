// ============================================================================
// Edge Function: share (22 Dec 2026)
// Talal ka feature: share link par WhatsApp/Facebook preview mein asli
// property image ka thumbnail aaye (Instagram reel ki tarah).
//
// Masla: dashboard GitHub Pages par static hai, WhatsApp crawler
// JavaScript nahi chalata, is liye wahan og:image hamesha app icon rehta
// tha. Ye function server-side HTML deta hai sahi OG tags ke saath:
//   og:title       property title — location — price
//   og:description category / deal / size / rooms waghera
//   og:image       pehli property image (isi function ke ?img=1 se,
//                  taaki signed URL expire honay ka masla na ho)
// Insaan (browser) ko JavaScript se asal shared page par bhej diya jata
// hai; crawler JS nahi chalata, use sirf OG tags milte hain.
//
// Security:
//   * Koi secret code mein nahi. SUPABASE_URL aur SUPABASE_ANON_KEY
//     Supabase khud function ke env mein deta hai. Service-role key
//     istemal hi nahi hoti.
//   * Data wahi public RPC get_shared_properties(token) se aata hai jo
//     bina-login shared page use karta hai — sirf usi share ki
//     properties, contact/videos wahi gating jo share banate waqt thi.
//   * Image bhi anon key se storage se parhi jati hai; anon policy
//     sirf shared property ki files deti hai. Baaki bucket band hai.
//   * Function public hai (verify_jwt = false, config.toml dekho) —
//     crawler ke paas koi login/token nahi hota, share token hi
//     pehchan hai (unguessable UUID).
//
// Deploy:
//   supabase functions deploy share --no-verify-jwt \
//     --project-ref tipiurzontgcblsqzbkz
// ya Supabase Dashboard -> Edge Functions -> Deploy new function ->
// Via Editor -> naam "share", ye poora code paste, Deploy; phir
// function ki Settings mein "Verify JWT" OFF kar do.
// ============================================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SITE = "https://muhammadtalalanees.github.io/real-estates-crm-web/";
const FALLBACK_IMAGE = SITE + "icon-512.png";
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function fmtPrice(n: unknown): string {
  if (n == null || n === "") return "";
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  const full = v.toLocaleString("en-PK");
  const trim = (x: number) => String(Math.round(x * 100) / 100);
  if (v >= 10000000) return `Rs ${trim(v / 10000000)} Crore (${full})`;
  if (v >= 100000) return `Rs ${trim(v / 100000)} Lakh (${full})`;
  return `Rs ${full}`;
}

function sizeText(p: Record<string, unknown>): string {
  if (p.size == null || p.size === "") return "";
  return `${p.size} ${p.size_unit ?? ""}`.trim();
}

// deno-lint-ignore no-explicit-any
async function getShared(id: string): Promise<any | null> {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_shared_properties`, {
      method: "POST",
      headers: {
        "apikey": ANON_KEY,
        "Authorization": `Bearer ${ANON_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_share_id: id }),
    });
    if (!r.ok) return null;
    const data = await r.json();
    if (!data || !Array.isArray(data.properties) || !data.properties.length) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

// deno-lint-ignore no-explicit-any
function firstImage(data: any): any | null {
  const media = Array.isArray(data?.media) ? data.media : [];
  return media.find((m: Record<string, unknown>) =>
    m.media_type !== "video" && (m.storage_path || m.url)
  ) ?? null;
}

function htmlPage(opts: {
  title: string;
  description: string;
  image: string;
  target: string;
  canonical: string;
}): string {
  const { title, description, image, target, canonical } = opts;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | Real Estate CRM</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Real Estate CRM">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:url" content="${esc(canonical)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">
<script>location.replace(${JSON.stringify(target)});</script>
</head>
<body style="font-family:system-ui,sans-serif;text-align:center;padding:48px 16px;color:#1f2937">
<p>Opening shared property…</p>
<p><a href="${esc(target)}">Tap here if it does not open automatically</a></p>
</body>
</html>`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: CORS });
  }

  const url = new URL(req.url);
  // Token ?id=<uuid> se bhi, aur /functions/v1/share/<uuid> path se bhi.
  const pathId = url.pathname.split("/").filter(Boolean).pop() ?? "";
  const id = url.searchParams.get("id") ??
    (UUID_RE.test(pathId) ? pathId : "");
  const target = SITE + (UUID_RE.test(id) ? `?share=${id}` : "");
  const canonical = `${SUPABASE_URL}/functions/v1/share?id=${id}`;

  const data = UUID_RE.test(id) ? await getShared(id) : null;

  // ?img=1 — og:image yahin se aata hai: pehli property image ke bytes
  // stream kar do (signed URL expiry ka jhanjhat nahi, thumbnail hamesha
  // chalega). Image na ho to app icon par redirect.
  if (url.searchParams.has("img")) {
    const img = data ? firstImage(data) : null;
    if (img?.storage_path) {
      try {
        const path = String(img.storage_path)
          .split("/").map(encodeURIComponent).join("/");
        const r = await fetch(
          `${SUPABASE_URL}/storage/v1/object/property-media/${path}`,
          {
            headers: {
              "apikey": ANON_KEY,
              "Authorization": `Bearer ${ANON_KEY}`,
            },
          },
        );
        if (r.ok && r.body) {
          return new Response(req.method === "HEAD" ? null : r.body, {
            headers: {
              ...CORS,
              "Content-Type": r.headers.get("content-type") ?? "image/jpeg",
              "Cache-Control": "public, max-age=86400",
            },
          });
        }
      } catch { /* neeche fallback */ }
    }
    if (img?.url) {
      return Response.redirect(String(img.url), 302);
    }
    return Response.redirect(FALLBACK_IMAGE, 302);
  }

  let title = "Shared Property — Real Estate CRM";
  let description = "View shared property photos, videos and full details.";
  let image = FALLBACK_IMAGE;

  if (data) {
    const props = data.properties;
    const p = props[0];
    const price = fmtPrice(p.price);
    title = [p.title || "Property", p.location, price]
      .filter(Boolean).join(" — ");
    if (props.length > 1) title += ` (+${props.length - 1} more)`;
    const bits = [
      p.category,
      p.deal_type ? `For ${p.deal_type}` : "",
      sizeText(p),
      p.rooms,
      p.block_sector,
      p.landmark ? `Near ${p.landmark}` : "",
      p.location_features || p.notes || "",
      p.status,
    ].filter(Boolean);
    description = (bits.join(" · ") ||
      "View shared property photos, videos and full details.") +
      " — tap to view photos & full details.";
    if (firstImage(data)) image = `${canonical}&img=1`;
  }

  return new Response(
    req.method === "HEAD"
      ? null
      : htmlPage({ title, description, image, target, canonical }),
    {
      headers: {
        ...CORS,
        "Content-Type": "text/html; charset=utf-8",
        // Crawler ko taaza mile, lekin har hit par database na mare.
        "Cache-Control": "public, max-age=300",
      },
    },
  );
});
