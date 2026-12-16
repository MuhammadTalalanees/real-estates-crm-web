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
    sector: "", block: "", blockSector: "", landmark: "", buildingName: "",
    utilities: "", liftAvailable: "", size: "", sizeUnit: "", price: null,
    contact: "" };

  const catMap = [
    ["Commercial Plots", /commercial\s+plot/],
    ["Residential Plots", /\b(plot|residential\s+plot)\b/],
    ["Houses", /\b(house|home|bungalow|villa|portion)\b/],
    ["Apartments / Flats", /\b(flat|apartment|penthouse)\b/],
    ["Commercial Shops", /\b(shop|showroom)\b/],
    ["Offices", /\boffice\b/],
    ["Industrial Properties", /\b(factory|warehouse|industrial|godown)\b/],
  ];
  // Earliest clear category word wins, so "120 sq yard plot ... house
  // nearby" stays a plot and "house for sale, plot rate par" stays a house.
  let bestCat = null;
  for (const [c, r] of catMap) {
    const mm = t.match(r);
    if (mm && (bestCat === null || mm.index < bestCat.index ||
        (mm.index === bestCat.index && c === "Commercial Plots")))
      bestCat = { c, index: mm.index };
  }
  if (bestCat) out.category = bestCat.c;

  // Deal type: a sale message must never become Rent just because the word
  // "rent" appears somewhere. Rent only on a clear rent signal
  // (for rent / kiraya / rent amount / per month); a clear sale signal
  // (for sale, or demand/price in crore) always wins.
  const saleSignal = /\b(for sale|urgent sale|bechna|for purchase)\b/.test(t) ||
    /\b(demand|price|asking)\b[^\n]{0,24}\b(crore|karor)\b/.test(t);
  const rentSignal = /\b(for rent|kiraya|kiraye|kiraaye|per month|monthly|rent par)\b/.test(t) ||
    /\brent\s*[:\-]?\s*(rs\.?|pkr|\d)/.test(t) ||
    /\d[\d,]*\s*(rs\.?|pkr)?\s*rent\b/.test(t);
  if (saleSignal) out.dealType = "Sale";
  else if (rentSignal) out.dealType = "Rent";
  else if (/\bsale\b/.test(t)) out.dealType = "Sale";

  for (const a of AREAS) if (t.includes(a.toLowerCase())) { out.location = a; break; }

  let m = t.match(/\b(phase|precinct|sector)\s*[- ]?(\d+[a-z]?)\b/);
  if (m) out.sector = m[1][0].toUpperCase() + m[1].slice(1) + " " + m[2].toUpperCase();
  m = t.match(/\bblock\s*[- ]?([a-z0-9]+)\b/);
  if (m) out.block = "Block " + m[1].toUpperCase();
  // One combined field in the UI: "Block / Sector / Phase / Precinct".
  out.blockSector = [out.sector, out.block].filter(Boolean).join(", ");

  // Landmark: only when the message says near/opposite/landmark etc.
  // Capture from the original text so the name keeps its spelling.
  const orig = text || "";
  m = orig.match(/\blandmark\s*[:\-]\s*([^,.;\n]+)/i)
    || orig.match(/\b(?:near|nearby|opposite|adjacent to|next to|qareeb|samne|saamne)\s+(?:the\s+)?([^,.;\n]+)/i);
  if (m) {
    let lm = m[1].trim()
      .replace(/\s+(demand|price|asking|rent|kiraya|contact|call|rabta)\b.*$/i, "")
      .replace(/\s+$/, "").trim();
    if (lm && lm.length <= 80 && !/^(sale|rent|available)$/i.test(lm))
      out.landmark = lm.replace(/^\w/, c => c.toUpperCase());
  }

  // Building name / number: "building name: X", "Building No. 12",
  // "Tower 3", or a named "... Tower/Plaza/Residency/Heights/Building".
  m = orig.match(/\bbuilding\s*(?:name)?\s*[:\-]\s*([^,.;\n]+)/i)
    || orig.match(/\bbuilding\s*(?:no\.?|number|#)\s*([a-z0-9\-]+)/i)
    || orig.match(/\btower\s*(?:no\.?|number|#)?\s*([a-z0-9\-]+)/i)
    || orig.match(/\b([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,3}\s+(?:Tower|Plaza|Residency|Heights|Building|Apartments|Arcade))\b/);
  if (m) {
    let b = m[1].trim().replace(/\s+(demand|price|rent|contact)\b.*$/i, "").trim();
    if (/^building\s*(?:no|number|#)/i.test(m[0])) b = "Building " + b.toUpperCase();
    else if (/^tower\b/i.test(m[0]) && !/tower/i.test(b)) b = "Tower " + b.toUpperCase();
    if (b && b.length <= 80) out.buildingName = b;
  }

  // Lift: clear yes/no only; not mentioned stays EMPTY.
  if (/\b(no lift|without lift|lift\s*(?:nahi|nahin|not available|unavailable))\b/.test(t))
    out.liftAvailable = "No";
  else if (/\b(lift available|lift hai|with lift|lift facility|lift\s*[:\-]\s*(?:yes|available|hai))\b/.test(t))
    out.liftAvailable = "Yes";

  // Utilities: all-utilities mention, or the specific ones named
  // (a utility said to be absent is not listed).
  if (/\b(all utilities|tamam utilities|utilities available|utilities\s*[:\-]\s*available)\b/.test(t))
    out.utilities = "All utilities available";
  else {
    const utils = [];
    const utilMap = [["Electricity", /\b(bijli|electricity|electric)\b/],
      ["Gas", /\bgas\b/], ["Water", /\b(pani|water)\b/],
      ["Sewerage", /\bsewerage\b/], ["Generator", /\bgenerator\b/]];
    for (const [label, r] of utilMap) {
      const mm = t.match(r);
      if (!mm) continue;
      const around = t.slice(Math.max(0, mm.index - 18), mm.index + mm[0].length + 18);
      if (/\b(no|nahi|nahin|not|without)\b[^,.;]{0,14}$/.test(t.slice(Math.max(0, mm.index - 18), mm.index))
          || new RegExp("^" + mm[0] + "\\s*(nahi|nahin|not available|unavailable)\\b").test(t.slice(mm.index)))
        continue;
      if (around) utils.push(label);
    }
    // Only call it utilities when at least two are named together, or the
    // message frames them as utilities/facilities — a lone "gas" in some
    // other sense must not invent a utilities value.
    if (utils.length >= 2 || (utils.length === 1 && /\b(utilit|facilit|sahulat|sahoolat)/.test(t)))
      out.utilities = utils.join(", ");
  }

  const sizeMap = [
    [/(\d+(?:\.\d+)?)\s*(sq\.?\s*(?:yd|yard|yards|gaz)|square yards?)/, "Sq. Yards"],
    [/(\d+(?:\.\d+)?)\s*(sq\.?\s*(?:ft|feet)|square feet)/, "Sq. Ft."],
    [/(\d+(?:\.\d+)?)\s*marla/, "Marla"],
    [/(\d+(?:\.\d+)?)\s*kanal/, "Kanal"],
    [/(\d+(?:\.\d+)?)\s*acres?/, "Acres"],
  ];
  for (const [r, unit] of sizeMap) { m = t.match(r); if (m) { out.size = m[1]; out.sizeUnit = unit; break; } }

  m = t.match(/(?:demand|price|asking|rent|kiraya|kiraye)?\s*[:\-]?\s*(?:rs\.?|pkr)?\s*(\d+(?:\.\d+)?)\s*(crore|cr|karor)/);
  if (m) out.price = Math.round(parseFloat(m[1]) * 1e7);
  else if (m = t.match(/(?:demand|price|asking|rent|kiraya|kiraye)?\s*[:\-]?\s*(?:rs\.?|pkr)?\s*(\d+(?:\.\d+)?)\s*(lakh|lac)/))
    out.price = Math.round(parseFloat(m[1]) * 1e5);
  else if (m = t.match(/(?:demand|price|asking|rent|kiraya|kiraye)\s*[:\-]?\s*(?:rs\.?|pkr)?\s*(\d+(?:\.\d+)?)\s*(hazar|hazaar|thousand|k)\b/))
    out.price = Math.round(parseFloat(m[1]) * 1e3);
  else if (m = t.match(/(\d+(?:\.\d+)?)\s*(hazar|hazaar)\b/))
    out.price = Math.round(parseFloat(m[1]) * 1e3);
  else if (m = t.match(/(?:demand|price|asking|rent|kiraya|kiraye)\s*[:\-]?\s*(?:rs\.?|pkr)?\s*([\d,]{4,})/))
    out.price = parseInt(m[1].replace(/,/g, ""), 10);
  else if (m = t.match(/([\d,]{4,})\s*(?:rs\.?|pkr)?\s*(?:per month|monthly|rent|kiraya)\b/))
    out.price = parseInt(m[1].replace(/,/g, ""), 10);
  else if (m = t.match(/(?:rs\.?|pkr)\s*([\d,]{4,})/))
    out.price = parseInt(m[1].replace(/,/g, ""), 10);

  m = (text || "").match(/(?:\+92|0)3\d{2}[- ]?\d{7}/);
  if (m) out.contact = m[0];


  const parts = [];
  if (out.size) parts.push(out.size + " " + out.sizeUnit);
  if (out.category) parts.push(out.category.replace(/s$/, ""));
  if (out.location) parts.push(out.location);
  if (out.blockSector) parts.push(out.blockSector);
  out.title = parts.join(", ");

  const fields = [out.category, out.dealType, out.location, out.size,
    out.price ? "1" : "", out.contact];
  const filled = fields.filter(Boolean).length;
  const confidence = Math.round((filled / fields.length) * 100) / 100;
  return { parsed: out, confidence };
}

// ---- Duplicate detection by PROPERTY identity, not message wording ----
// The same plot reposted with different wording/title must not duplicate.
// Identity: normalized location + sector/block + size + unit + category +
// deal type, confirmed by contact and/or price compatibility.
const LOC_ALIASES = { "bahria town karachi": "bahria town",
  "dha karachi": "dha", "clifton karachi": "clifton",
  "tariq road karachi": "tariq road" };
export function normLocation(v) {
  const n = (v || "").toLowerCase().replace(/\s+/g, " ").trim();
  return LOC_ALIASES[n] || n;
}
export function normContact(v) {
  let d = (v || "").replace(/\D/g, "");
  if (d.startsWith("92")) d = "0" + d.slice(2);
  return d;
}
const normText = v => (v || "").toLowerCase().replace(/\s+/g, " ").trim();
const compat = (a, b) => !a || !b || a === b;

export function hasIdentity(p) {
  return !!(p && normLocation(p.location) && Number(p.size) && p.category);
}

// a, b: {location, sector, block, size, sizeUnit, category, dealType, price, contact}
export function isSameProperty(a, b) {
  if (!hasIdentity(a) || !hasIdentity(b)) return false;
  if (Number(a.size) !== Number(b.size)) return false;
  if (!compat(normText(a.sizeUnit), normText(b.sizeUnit))) return false;
  if (normText(a.category) !== normText(b.category)) return false;
  const ca = normContact(a.contact), cb = normContact(b.contact);
  // STRONG rule: same contact + same size + same category = same property,
  // even if precinct/block or deal-type wording differs between reposts
  // (live miss: Precinct 27/Sale vs Precinct 10 Block H/Rent, same
  // contact/size/price, duplicated). Location must still agree when both
  // mention it, so a dealer with plots in two areas is not merged.
  if (ca && cb && ca === cb)
    return compat(normLocation(a.location), normLocation(b.location));
  if (normLocation(a.location) !== normLocation(b.location)) return false;
  if (!compat(normText(a.dealType), normText(b.dealType))) return false;
  if (!compat(normText(a.sector), normText(b.sector))) return false;
  if (!compat(normText(a.block), normText(b.block))) return false;
  if (ca && cb) return ca === cb;
  const pa = a.price ? Number(a.price) : null, pb = b.price ? Number(b.price) : null;
  if (pa && pb && pa === pb) return true;
  if (!pa || !pb) return true;
  // Price changed and no contact to confirm: same only when sector/block
  // match exactly, otherwise it may be a different property.
  const sectorMatch = normText(a.sector) && normText(a.sector) === normText(b.sector);
  const blockMatch = normText(a.block) && normText(a.block) === normText(b.block);
  return !!(sectorMatch || blockMatch);
}

export function propertyKey(p) {
  // With a contact, identity is contact+size+category (sector/block/deal
  // wording must not change the fingerprint). Without one, keep the
  // location/sector/block/price key.
  const contact = normContact(p.contact);
  if (contact)
    return [normLocation(p.location), Number(p.size) || "",
      normText(p.sizeUnit), normText(p.category), contact].join("|");
  return [normLocation(p.location), normText(p.sector), normText(p.block),
    Number(p.size) || "", normText(p.sizeUnit), normText(p.category),
    p.price ? Number(p.price) : ""]
    .join("|");
}

async function sha256(text) {
  const buf = await globalThis.crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Fingerprint stored on the row: property identity when we have it,
// otherwise the exact-message hash (old behaviour for vague messages).
export async function fingerprint(message, sourceGroup, sender, parsed) {
  if (hasIdentity(parsed)) return sha256("prop|" + propertyKey(parsed));
  const norm = (message || "").toLowerCase().replace(/\s+/g, " ").trim()
    + "|" + (sourceGroup || "").toLowerCase().trim()
    + "|" + (sender || "").toLowerCase().trim();
  return sha256(norm);
}

// Also attach to window for non-module usage (browser only).
if (typeof window !== "undefined") {
  window.RealEstateParser = { parseMessage, fingerprint, isSameProperty, hasIdentity };
}
