// WhatsApp property message parser — JS port of ../app/src/parser.ts
// Rule: fill only what is mentioned; anything not mentioned stays EMPTY.
// Nothing is invented. Messages may be in English or Roman Urdu.
// Used by both the browser (ES module import) and Node (test-parser.mjs).

const AREAS = ["Bahria Town Karachi", "Bahria Town", "DHA Karachi", "DHA",
  "Clifton Karachi", "Clifton", "Gulshan-e-Iqbal", "North Nazimabad",
  "Nazimabad", "PECHS", "Bahadurabad", "Tariq Road Karachi", "Tariq Road",
  "Scheme 33", "Malir", "Korangi", "Federal B Area", "Gulistan-e-Johar",
  "Johar", "Surjani Town", "North Karachi", "Gulberg", "Liaquatabad",
  "Shah Faisal", "Landhi", "Orangi Town", "Baldia Town", "SITE Area"];

export function parseMessage(text) {
  const t = " " + (text || "").toLowerCase() + " ";
  const out = { title: "", category: "", dealType: "", location: "",
    sector: "", block: "", size: "", sizeUnit: "", price: null, contact: "",
    facing: "", corner: "" };

  const catMap = [
    ["Commercial Plots", /commercial\s+plot/],
    ["Residential Plots", /\b(plot|residential\s+plot)\b/],
    ["Houses", /\b(house|home|bungalow|villa|portion)\b/],
    ["Apartments / Flats", /\b(flat|apartment)\b/],
    ["Commercial Shops", /\b(shop|showroom)\b/],
    ["Offices", /\boffice\b/],
    ["Industrial Properties", /\b(factory|warehouse|industrial|godown)\b/],
  ];
  for (const [c, r] of catMap) if (r.test(t)) { out.category = c; break; }

  if (/\b(for rent|rent|kiraya|kiraye|kiraaye)\b/.test(t)) out.dealType = "Rent";
  else if (/\b(for sale|sale|urgent sale|bechna|for purchase)\b/.test(t)) out.dealType = "Sale";

  for (const a of AREAS) if (t.includes(a.toLowerCase())) { out.location = a; break; }

  let m = t.match(/\b(phase|precinct|sector)\s*[- ]?(\d+[a-z]?)\b/);
  if (m) out.sector = m[1][0].toUpperCase() + m[1].slice(1) + " " + m[2].toUpperCase();
  m = t.match(/\bblock\s*[- ]?([a-z0-9]+)\b/);
  if (m) out.block = "Block " + m[1].toUpperCase();

  const sizeMap = [
    [/(\d+(?:\.\d+)?)\s*(sq\.?\s*(?:yd|yard|yards|gaz)|square yards?)/, "Sq. Yards"],
    [/(\d+(?:\.\d+)?)\s*(sq\.?\s*(?:ft|feet)|square feet)/, "Sq. Ft."],
    [/(\d+(?:\.\d+)?)\s*marla/, "Marla"],
    [/(\d+(?:\.\d+)?)\s*kanal/, "Kanal"],
    [/(\d+(?:\.\d+)?)\s*acres?/, "Acres"],
  ];
  for (const [r, unit] of sizeMap) { m = t.match(r); if (m) { out.size = m[1]; out.sizeUnit = unit; break; } }

  m = t.match(/(?:demand|price|asking|rent|kiraya)?\s*[:\-]?\s*(?:rs\.?|pkr)?\s*(\d+(?:\.\d+)?)\s*(crore|cr|karor)/);
  if (m) out.price = Math.round(parseFloat(m[1]) * 1e7);
  else if (m = t.match(/(?:demand|price|asking|rent|kiraya)?\s*[:\-]?\s*(?:rs\.?|pkr)?\s*(\d+(?:\.\d+)?)\s*(lakh|lac)/))
    out.price = Math.round(parseFloat(m[1]) * 1e5);
  else if (m = t.match(/(?:demand|price|asking)\s*[:\-]?\s*(?:rs\.?|pkr)?\s*([\d,]{6,})/))
    out.price = parseInt(m[1].replace(/,/g, ""), 10);

  m = (text || "").match(/(?:\+92|0)3\d{2}[- ]?\d{7}/);
  if (m) out.contact = m[0];

  m = t.match(/\b(north|south|east|west)[- ]?facing\b/) || t.match(/\bfacing\s*[:\-]?\s*(north|south|east|west)\b/);
  if (m) out.facing = m[1][0].toUpperCase() + m[1].slice(1);
  if (/\bcorner\b/.test(t)) out.corner = "Corner";

  const parts = [];
  if (out.size) parts.push(out.size + " " + out.sizeUnit);
  if (out.category) parts.push(out.category.replace(/s$/, ""));
  if (out.location) parts.push(out.location);
  if (out.sector) parts.push(out.sector);
  if (out.block) parts.push(out.block);
  out.title = parts.join(", ");

  const fields = [out.category, out.dealType, out.location, out.size,
    out.price ? "1" : "", out.contact];
  const filled = fields.filter(Boolean).length;
  const confidence = Math.round((filled / fields.length) * 100) / 100;
  return { parsed: out, confidence };
}

// Dedupe key: SHA-256 hex of normalized text + group + sender.
// Browser: Web Crypto (async). Node 18+: globalThis.crypto.subtle is available.
// Normalization matches parser.ts exactly so fingerprints align.
export async function fingerprint(message, sourceGroup, sender) {
  const norm = (message || "").toLowerCase().replace(/\s+/g, " ").trim()
    + "|" + (sourceGroup || "").toLowerCase().trim()
    + "|" + (sender || "").toLowerCase().trim();
  const buf = await globalThis.crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(norm));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Also attach to window for non-module usage (browser only).
if (typeof window !== "undefined") {
  window.RealEstateParser = { parseMessage, fingerprint };
}
