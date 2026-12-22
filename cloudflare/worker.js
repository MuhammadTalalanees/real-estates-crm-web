// ============================================================================
// Cloudflare Worker: real-estates (share link) — 22 Dec 2026
//
// Talal ki requirement: share link saaf suthra normal wala ho, Supabase
// wala ajeeb link nahi. Is worker ka link aisa hoga:
//   https://real-estates.<account>.workers.dev/<share-token>
// (account subdomain Cloudflare khud deta hai, deploy ke waqt pata chalega)
//
// Kaam:
//   * Crawler bots (WhatsApp/Facebook/Twitter/Telegram waghera) ko OG
//     tags wala HTML milta hai — preview mein asli property image ka
//     thumbnail + title/location/price aata hai.
//   * Asal insaan/browser ko seedha 302 redirect bina-login view-only
//     shared page par (GitHub Pages ?share=<token>) — wahan sirf wahi
//     shared property/properties dikhti hain, kuch aur nahi. Code
//     kabhi nazar nahi aata.
//   * /<token>/img pehli property image ke bytes deta hai (og:image),
//     taaki signed URL expiry ka masla na ho.
//
// Security:
//   * Koi secret nahi. Neeche wala anon key publishable hai (dashboard
//     ke config.js mein bhi yahi hai); asal protection database ki RLS
//     hai. Service-role key yahan kabhi mat dalna.
//   * Data wahi public RPC get_shared_properties(token) se aata hai —
//     sirf usi share ki properties, contact/videos wahi gating jo
//     share banate waqt thi. Poori inventory public nahi hoti.
//   * Env vars SUPABASE_URL / SUPABASE_ANON_KEY set kar do to ye
//     constants override ho jate hain (zaroori nahi).
//
// Deploy (browser se, Cloudflare dashboard):
//   Workers & Pages -> Create -> Worker -> naam "real-estates" ->
//   Deploy -> Edit code -> purana code hata kar ye poora file paste ->
//   Deploy. Koi setting/secret nahi chahiye.
//   Ya CLI: npx wrangler deploy (wrangler.toml isi folder mein hai).
// Deploy ke baad worker ka URL dashboard config.js ke SHARE_LINK_BASE
// aur APK ke SHARE_LINK_BASE mein dalna hai — tab share link is saaf
// link se jayega. Us se pehle purana link fallback chalta rahega.
// ============================================================================

const DEFAULT_SUPABASE_URL = "https://tipiurzontgcblsqzbkz.supabase.co";
// Publishable anon key (config.js wali hi) — secret nahi hai.
const DEFAULT_ANON_KEY = "sb_publishable_-P0LnHUPghGm0IVf0T9L0g_vAInto4c";
const SITE = "https://muhammadtalalanees.github.io/real-estates-crm-web/";
const FALLBACK_IMAGE = SITE + "icon-512.png";
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

// Link-preview crawlers: inko OG HTML chahiye (thumbnail/title ke liye).
// Baaki sab (asal browsers, WhatsApp ke andar khulne wala browser bhi)
// insaan hain — unko 302 redirect asal shared page par milta hai.
const CRAWLER_RE =
  /facebookexternalhit|facebot|meta-external|twitterbot|telegrambot|linkedinbot|slackbot|slack-imgproxy|discordbot|pinterest|googlebot|bingbot|applebot|embedly|redditbot|quora link preview|skypeuripreview|vkshare|viber|kakaotalk|line-poker|snapchat|bot|crawler|spider|preview/i;

function isCrawler(request) {
  const ua = (request.headers.get("user-agent") || "").trim();
  // WhatsApp ka preview crawler "WhatsApp/2.x ..." se shuru hota hai.
  // WhatsApp ke andar link kholne wala asal browser Mozilla wala UA
  // bhejta hai — wo insaan hai, use redirect milna chahiye.
  if (/^whatsapp\//i.test(ua)) return true;
  return CRAWLER_RE.test(ua);
}

// Title/description mein sirf simple ASCII punctuation — em dash waghera
// preview mein mojibake ban kar dikhta tha.
function cleanText(s) {
  return String(s == null ? "" : s)
    .replace(/[—–]/g, "-")
    .replace(/[·•]/g, "|")
    .replace(/…/g, "...")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function fmtPrice(n) {
  if (n == null || n === "") return "";
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  const full = v.toLocaleString("en-PK");
  const trim = (x) => String(Math.round(x * 100) / 100);
  if (v >= 10000000) return "Rs " + trim(v / 10000000) + " Crore (" + full + ")";
  if (v >= 100000) return "Rs " + trim(v / 100000) + " Lakh (" + full + ")";
  return "Rs " + full;
}

function sizeText(p) {
  if (p.size == null || p.size === "") return "";
  return (p.size + " " + (p.size_unit || "")).trim();
}

async function getShared(env, id) {
  try {
    const r = await fetch(env.url + "/rest/v1/rpc/get_shared_properties", {
      method: "POST",
      headers: {
        "apikey": env.key,
        "Authorization": "Bearer " + env.key,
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

function firstImage(data) {
  const media = Array.isArray(data && data.media) ? data.media : [];
  return media.find((m) =>
    m.media_type !== "video" && (m.storage_path || m.url)
  ) || null;
}

function htmlPage(opts) {
  const title = opts.title, description = opts.description,
    image = opts.image, target = opts.target, canonical = opts.canonical;
  return "<!DOCTYPE html>\n" +
    '<html lang="en">\n<head>\n' +
    '<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    "<title>" + esc(title) + " | Real Estate CRM</title>\n" +
    '<meta name="description" content="' + esc(description) + '">\n' +
    '<link rel="canonical" href="' + esc(canonical) + '">\n' +
    '<meta property="og:type" content="website">\n' +
    '<meta property="og:site_name" content="Real Estate CRM">\n' +
    '<meta property="og:title" content="' + esc(title) + '">\n' +
    '<meta property="og:description" content="' + esc(description) + '">\n' +
    '<meta property="og:image" content="' + esc(image) + '">\n' +
    '<meta property="og:url" content="' + esc(canonical) + '">\n' +
    '<meta name="twitter:card" content="summary_large_image">\n' +
    '<meta name="twitter:title" content="' + esc(title) + '">\n' +
    '<meta name="twitter:description" content="' + esc(description) + '">\n' +
    '<meta name="twitter:image" content="' + esc(image) + '">\n' +
    '<meta http-equiv="refresh" content="0; url=' + esc(target) + '">\n' +
    "<script>location.replace(" + JSON.stringify(target) + ");</script>\n" +
    "</head>\n" +
    '<body style="font-family:system-ui,sans-serif;text-align:center;' +
    'padding:48px 16px;color:#1f2937">\n' +
    "<p>Opening shared property...</p>\n" +
    '<p><a href="' + esc(target) +
    '">Tap here if it does not open automatically</a></p>\n' +
    "</body>\n</html>";
}

export default {
  async fetch(request, env) {
    const cfg = {
      url: String((env && env.SUPABASE_URL) || DEFAULT_SUPABASE_URL)
        .replace(/\/$/, ""),
      key: (env && env.SUPABASE_ANON_KEY) || DEFAULT_ANON_KEY,
    };
    if (request.method === "OPTIONS") {
      return new Response("ok", { headers: CORS });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: CORS });
    }

    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);
    // Saaf link: /<token> aur /<token>/img. Purana ?id=<token> bhi chalega.
    let id = url.searchParams.get("id") || "";
    let wantImg = url.searchParams.has("img");
    if (!id && parts.length && UUID_RE.test(parts[0])) id = parts[0];
    if (parts.length > 1 && parts[1] === "img") wantImg = true;
    const valid = UUID_RE.test(id);
    const target = SITE + (valid ? "?share=" + id : "");
    const canonical = url.origin + "/" + id;

    // Asal insaan/browser: seedha 302 redirect view-only shared page par
    // (sirf shared property, kuch aur nahi). Cache bilkul nahi — warna
    // ye redirect crawler ko cache se mil sakta hai aur thumbnail
    // ghayab ho jayega.
    if (!wantImg && !isCrawler(request)) {
      return new Response(null, {
        status: 302,
        headers: Object.assign({}, CORS, {
          "Location": target,
          "Cache-Control": "no-store",
          "Vary": "User-Agent",
        }),
      });
    }

    const data = valid ? await getShared(cfg, id) : null;

    // /<token>/img — og:image yahin se: pehli property image ke bytes.
    if (wantImg) {
      const img = data ? firstImage(data) : null;
      if (img && img.storage_path) {
        try {
          const path = String(img.storage_path)
            .split("/").map(encodeURIComponent).join("/");
          const r = await fetch(
            cfg.url + "/storage/v1/object/property-media/" + path,
            {
              headers: {
                "apikey": cfg.key,
                "Authorization": "Bearer " + cfg.key,
              },
            },
          );
          if (r.ok && r.body) {
            return new Response(request.method === "HEAD" ? null : r.body, {
              headers: Object.assign({}, CORS, {
                "Content-Type": r.headers.get("content-type") || "image/jpeg",
                "Cache-Control": "public, max-age=86400",
              }),
            });
          }
        } catch { /* neeche fallback */ }
      }
      if (img && img.url) return Response.redirect(String(img.url), 302);
      return Response.redirect(FALLBACK_IMAGE, 302);
    }

    let title = "Shared Property - Real Estate CRM";
    let description = "View shared property photos, videos and full details.";
    let image = FALLBACK_IMAGE;

    if (data) {
      const props = data.properties;
      const p = props[0];
      const price = fmtPrice(p.price);
      title = [p.title || "Property", p.location, price]
        .filter(Boolean).map(cleanText).filter(Boolean).join(" - ");
      if (props.length > 1) title += " (+" + (props.length - 1) + " more)";
      const bits = [
        p.category,
        p.deal_type ? "For " + p.deal_type : "",
        sizeText(p),
        p.rooms,
        p.block_sector,
        p.landmark ? "Near " + p.landmark : "",
        p.location_features || p.notes || "",
        p.status,
      ].filter(Boolean);
      description = (bits.map(cleanText).filter(Boolean).join(" | ") ||
        "View shared property photos, videos and full details.") +
        " - tap to view photos & full details.";
      if (firstImage(data)) image = canonical + "/img";
    }

    return new Response(
      request.method === "HEAD"
        ? null
        : htmlPage({ title, description, image, target, canonical }),
      {
        headers: Object.assign({}, CORS, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          "Vary": "User-Agent",
        }),
      },
    );
  },
};
