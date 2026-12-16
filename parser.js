// WhatsApp property message parser — JS port of ../app/src/parser.ts
// Rule: fill only what is mentioned; anything not mentioned stays EMPTY.
// Nothing is invented. Messages may be in English or Roman Urdu.
// Used by both the browser (ES module import) and Node (test-parser.mjs).
//
// Price shorthand understood (Karachi WhatsApp style):
//   demand 1.06 / asking 1.25 / final 2   -> crore (sale context)
//   demand 106 / final 85 / dem 250       -> lakh  (sale context)
//   rent 85 / kiraya 60                   -> thousand (rent context)
//   1 crore 6 lakh, 1.06 cr, Rs 106 lac, ek crore chhe lakh, 85 lakh 50 hazar
//   rate 15000 per sq ft (x size when size is mentioned)

const AREAS = [
  ["Bahria Town Karachi", ["bahria town karachi", "bahria town", "btk"]],
  ["DHA Karachi", ["dha karachi", "defence housing authority", "dha", "defence"]],
  ["Clifton Karachi", ["clifton karachi", "clifton"]],
  ["Gulistan-e-Johar", ["gulistan e johar", "gulistan johar", "gulistan e jauhar", "johar"]],
  ["Gulshan-e-Iqbal", ["gulshan e iqbal", "gulshan iqbal", "gulshan"]],
  ["Gulshan-e-Maymar", ["gulshan e maymar", "maymar"]],
  ["Gulshan-e-Hadeed", ["gulshan e hadeed", "hadeed"]],
  ["North Nazimabad", ["north nazimabad", "n nazimabad"]],
  ["Nazimabad", ["nazimabad"]],
  ["North Karachi", ["north karachi", "new karachi"]],
  ["Federal B Area", ["federal b area", "fb area", "f b area"]],
  ["PECHS", ["pechs", "p e c h s"]],
  ["Bahadurabad", ["bahadurabad"]],
  ["Tariq Road Karachi", ["tariq road karachi", "tariq road"]],
  ["Scheme 33", ["scheme 33"]],
  ["Malir", ["malir cantt", "malir"]],
  ["Model Colony", ["model colony"]],
  ["Shah Faisal Colony", ["shah faisal colony", "shah faisal"]],
  ["Korangi", ["korangi"]],
  ["Landhi", ["landhi"]],
  ["Surjani Town", ["surjani town", "surjani"]],
  ["Buffer Zone", ["buffer zone"]],
  ["Gulberg Town", ["gulberg town", "gulberg"]],
  ["Liaquatabad", ["liaquatabad"]],
  ["Azizabad", ["azizabad"]],
  ["Karimabad", ["karimabad"]],
  ["Hyderi", ["hyderi", "haidery"]],
  ["Sakhi Hassan", ["sakhi hassan"]],
  ["Saddar", ["saddar"]],
  ["Garden East", ["garden east"]],
  ["Garden West", ["garden west"]],
  ["Shahrah-e-Faisal", ["shahrah e faisal", "shara e faisal"]],
  ["Mehmoodabad", ["mehmoodabad"]],
  ["Manzoor Colony", ["manzoor colony"]],
  ["Qayyumabad", ["qayyumabad"]],
  ["Orangi Town", ["orangi town", "orangi"]],
  ["Baldia Town", ["baldia town", "baldia"]],
  ["SITE Area", ["site area", "site"]],
  ["Gadap Town", ["gadap town", "gadap"]],
  ["Bin Qasim", ["bin qasim", "port qasim"]],
];

const normWords = s => (s || "").toLowerCase().replace(/[-_/]+/g, " ")
  .replace(/\s+/g, " ").trim();
const titleCase = s => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

export function parseMessage(text) {
  const orig = text || "";
  const t = " " + orig.toLowerCase() + " ";
  const tn = " " + normWords(orig) + " ";
  const out = { title: "", category: "", dealType: "", location: "",
    sector: "", block: "", blockSector: "", landmark: "", buildingName: "",
    utilities: "", liftAvailable: "", size: "", sizeUnit: "", price: null,
    contact: "", ownerName: "" };

  const catMap = [
    ["Commercial Plots", /commercial\s+plot/],
    ["Residential Plots", /\b(plot|residential\s+plot|zameen)\b/],
    ["Houses", /\b(house|home|bungalow|bunglow|villa|portion|ghar|makan)\b/],
    ["Apartments / Flats", /\b(flat|apartment|appartment|penthouse)\b/],
    ["Commercial Shops", /\b(shop|showroom|dukan|dukkan)\b/],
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

  // Location: longest area name wins, so "Gulistan-e-Johar" is never cut
  // down to "Johar" and "North Nazimabad" never to "Nazimabad".
  let bestArea = null;
  for (const [canonical, variants] of AREAS)
    for (const v of variants)
      if (tn.includes(" " + v + " ") || tn.includes(" " + v + ",") ||
          tn.includes(" " + v + "."))
        if (!bestArea || v.length > bestArea.len)
          bestArea = { canonical, len: v.length };
  if (bestArea) out.location = bestArea.canonical;
  if (!out.location) {
    // Unknown area: take an explicit "Location:/Address:" value as written.
    const lm = orig.match(/\b(?:location|address|area)\s*[:\-]\s*([^,.;\n]+)/i);
    if (lm) {
      const v = lm[1].trim()
        .replace(/^(block|sector|phase|precinct)\s*[-# ]?[a-z0-9]+\s+/i, "").trim();
      if (v && v.length <= 60) out.location = titleCase(v);
    }
  }

  const roman = { I: "1", II: "2", III: "3", IV: "4", V: "5", VI: "6",
    VII: "7", VIII: "8", IX: "9", X: "10" };
  let m = t.match(/\b(phase|precinct|sector)\s*[-# ]?(\d+[a-z]?(?:-[a-z])?|i{1,3}|iv|v|vi{1,3}|ix|x)\b/);
  if (m) {
    const num = /^\d/.test(m[2]) ? m[2].toUpperCase() : roman[m[2].toUpperCase()];
    out.sector = m[1][0].toUpperCase() + m[1].slice(1) + " " + num;
  }
  m = t.match(/\b(?:block|blk)\s*[-# ]?([a-z0-9]+)\b/);
  if (m) out.block = "Block " + m[1].toUpperCase();
  // One combined field in the UI: "Block / Sector / Phase / Precinct".
  out.blockSector = [out.sector, out.block].filter(Boolean).join(", ");

  // Landmark: near/opposite wording, or a named road the message mentions
  // ("Main University Road") when that road is not the location itself.
  m = orig.match(/\blandmark\s*[:\-]\s*([^,.;\n]+)/i)
    || orig.match(/\b(?:near|nearby|opposite(?:\s+to)?|adjacent to|next to|qareeb|samne|saamne|barabar)\s+(?:the\s+)?([^,.;\n]+)/i);
  if (m) {
    let lm = m[1].trim()
      .replace(/\s+(demand|dem|price|rate|asking|final|rent|kiraya|contact|call|rabta)\b.*$/i, "")
      .trim();
    if (lm && lm.length <= 80 && !/^(sale|rent|available|demand|price|area)\b/i.test(lm))
      out.landmark = titleCase(lm);
  }
  if (!out.landmark) {
    const road = orig.match(/\b((?:Main\s+)?[A-Z][\w.'-]*(?:\s+[A-Z][\w.'-]*){0,2}\s+(?:Road|Avenue|Boulevard|Highway))\b/);
    if (road && !normWords(out.location).startsWith(normWords(road[1])))
      out.landmark = road[1].trim();
  }

  // Building name / number: "building name: X", "Building No. 12",
  // "Tower 3", or a named "... Tower/Plaza/Residency/Heights/Building".
  m = orig.match(/\bbuilding\s*(?:name)?\s*[:\-]\s*([^,.;\n]+)/i)
    || orig.match(/\bbuilding\s*(?:no\.?|number|#)\s*([a-z0-9\-]+)/i)
    || orig.match(/\btower\s*(?:no\.?|number|#)\s*([a-z0-9\-]+)/i)
    || orig.match(/\b([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,3}\s+(?:Tower|Plaza|Residency|Heights|Building|Apartments|Arcade))\b/)
    || orig.match(/\b((?:[a-z][\w&.'-]*\s+){1,2}(?:tower|plaza|residency|heights|building|apartments|arcade))\b/i);
  if (m) {
    let b = m[1].trim().replace(/\s+(demand|dem|price|rate|rent|contact)\b.*$/i, "").trim();
    if (/^building\s*(?:no|number|#)/i.test(m[0])) b = "Building " + b.toUpperCase();
    else if (/^tower\b/i.test(m[0]) && !/tower/i.test(b)) b = "Tower " + b.toUpperCase();
    else {
      // Drop lead-in words ("bed flat in karachi heights" -> "Karachi Heights").
      const stop = /^(bed|bath|flat|apartment|house|plot|shop|in|at|near|the|for|sale|rent|available|hai|mein)$/i;
      const words = b.split(/\s+/);
      while (words.length > 2 && stop.test(words[0])) words.shift();
      b = titleCase(words.join(" "));
      if (stop.test(words[0])) b = "";
    }
    // A bare area name + "Apartments" is the area, not a building name.
    if (b && b.length <= 80 && normWords(b) !== normWords(out.location + " apartments"))
      out.buildingName = b;
  }

  // Lift: clear yes/no only; not mentioned stays EMPTY.
  if (/\b(no lift|without lift|lift\s*(?:nahi|nahin|not available|unavailable)|lift\s*[:\-]\s*no)\b/.test(t))
    out.liftAvailable = "No";
  else if (/\b(lift|elevator)\s*(available|hai|mojood|facility)?\b/.test(t) &&
      /\b(lift|elevator)\b[^,.;\n]{0,20}\b(available|hai|mojood|yes|facility)\b|\bwith lift\b|\blift\s*[:\-]\s*(?:yes|available|hai)\b/.test(t))
    out.liftAvailable = "Yes";

  // Utilities: all-utilities mention, or the specific ones named
  // (a utility said to be absent is not listed).
  if (/\b(all utilities|tamam utilities|utilities available|utilities\s*[:\-]\s*(?:available|all)|bijli[ ,]+gas[ ,]+pani sab)\b/.test(t))
    out.utilities = "All utilities available";
  else {
    const utils = [];
    const utilMap = [["Electricity", /\b(bijli|electricity|electric|ke meter)\b/],
      ["Gas", /\b(gas|ssgc)\b/], ["Water", /\b(pani|water|sweet water)\b/],
      ["Sewerage", /\bsewerage\b/], ["Generator", /\bgenerator\b/]];
    for (const [label, r] of utilMap) {
      const mm = t.match(r);
      if (!mm) continue;
      if (/\b(no|nahi|nahin|not|without)\b[^,.;]{0,14}$/.test(t.slice(Math.max(0, mm.index - 18), mm.index))
          || new RegExp("^" + mm[0] + "\\s*(nahi|nahin|not available|unavailable)\\b").test(t.slice(mm.index)))
        continue;
      utils.push(label);
    }
    if (utils.length >= 2 || (utils.length === 1 && /\b(utilit|facilit|sahulat|sahoolat)/.test(t)))
      out.utilities = utils.join(", ");
  }

  const sizeMap = [
    [/(\d+(?:\.\d+)?)\s*(sq\.?\s*(?:yd|yard|yards|gaz)|square yards?|gaz|yards?)\b/, "Sq. Yards"],
    [/(\d+(?:\.\d+)?)\s*(sq\.?\s*(?:ft|feet)|square feet|sft)\b/, "Sq. Ft."],
    [/(\d+(?:\.\d+)?)\s*marla\b/, "Marla"],
    [/(\d+(?:\.\d+)?)\s*kanal\b/, "Kanal"],
    [/(\d+(?:\.\d+)?)\s*acres?\b/, "Acres"],
  ];
  for (const [r, unit] of sizeMap) { m = t.match(r); if (m) { out.size = m[1]; out.sizeUnit = unit; break; } }

  // ---- Deal type signals (price shorthand needs the rent/sale context) ----
  const explicitSale = /\b(for sale|urgent sale|bechna|for purchase|sale par|farokht)\b/.test(t);
  const rentSignal = /\b(for rent|kiraya|kiraye|kiraaye|kiraaya|per month|monthly|rent par|kiraye par)\b/.test(t) ||
    /\brent\s*[:\-]?\s*(rs\.?|pkr|\d)/.test(t) ||
    /\d[\d,]*\s*(rs\.?|pkr)?\s*rent\b/.test(t);
  const rentContext = rentSignal && !explicitSale;

  // ---- Price ----
  const KW = "(?:demand|dem|price|rate|asking|final|expected|offer|qeemat|kimat|rent|kiraya|kiraye|kiraaya)";
  const NUM = "(\\d[\\d,]*(?:\\.\\d+)?)";
  const num = s => parseFloat(String(s).replace(/,/g, ""));
  let price = null, priceKeyword = false, priceInCrore = false, rateOnly = false;

  // Rate per sq ft / sq yard / marla: total only when the size is mentioned
  // in the same unit — never invent a total from a rate alone.
  m = t.match(new RegExp(KW + "?\\s*[:\\-]?\\s*(?:rs\\.?|pkr)?\\s*" + NUM +
    "\\s*(?:per|\\/)\\s*(sq\\.?\\s*(?:ft|feet)|sq\\.?\\s*(?:yd|yard|gaz)|marla)\\b"));
  if (m) {
    priceKeyword = true; rateOnly = true;
    const rateUnit = /ft|feet/.test(m[2]) ? "Sq. Ft." : /marla/.test(m[2]) ? "Marla" : "Sq. Yards";
    if (out.size && out.sizeUnit === rateUnit)
      price = Math.round(num(m[1]) * parseFloat(out.size));
  }
  // Composite: 1 crore 6 lakh / 1.06 crore / ek crore chhe lakh
  const wordNum = { ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5,
    chhe: 6, che: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12 };
  if (price === null && !rateOnly && (m = t.match(new RegExp(
      "(?:" + KW + "\\s*[:\\-]?\\s*(?:rs\\.?|pkr)?\\s*)?" + NUM +
      "\\s*(?:crore|cr|karor)\\b(?:\\s*(?:and|aur)?\\s*" + NUM + "\\s*(?:lakh|lac)\\b)?")))) {
    price = Math.round(num(m[1]) * 1e7 + (m[2] ? num(m[2]) * 1e5 : 0));
    priceKeyword = true; priceInCrore = true;
  } else if (price === null && !rateOnly && (m = t.match(
      /\b(ek|do|teen|char|paanch|panch|chhe|che|saat|aath|nau|das|gyarah|barah)\s+(?:crore|karor)\b(?:\s*(?:and|aur)?\s*(ek|do|teen|char|paanch|panch|chhe|che|saat|aath|nau|das|gyarah|barah|\d+(?:\.\d+)?)\s+(?:lakh|lac)\b)?/))) {
    const lakhPart = m[2] ? (wordNum[m[2]] ?? parseFloat(m[2])) : 0;
    price = Math.round(wordNum[m[1]] * 1e7 + lakhPart * 1e5);
    priceKeyword = true; priceInCrore = true;
  }
  // Composite lakh + hazar: 85 lakh 50 hazar
  if (price === null && !rateOnly && (m = t.match(new RegExp(
      "(?:" + KW + "\\s*[:\\-]?\\s*(?:rs\\.?|pkr)?\\s*)?" + NUM +
      "\\s*(?:lakh|lac)\\b(?:\\s*(?:and|aur)?\\s*" + NUM + "\\s*(?:hazar|hazaar)\\b)?")))) {
    price = Math.round(num(m[1]) * 1e5 + (m[2] ? num(m[2]) * 1e3 : 0));
    priceKeyword = true;
  }
  // Keyword + hazar/k: rent 60k, kiraya 60 hazar, demand 500 hazar
  if (price === null && !rateOnly && (m = t.match(new RegExp(
      KW + "\\s*[:\\-]?\\s*(?:rs\\.?|pkr)?\\s*" + NUM + "\\s*(?:hazar|hazaar|thousand|k)\\b")))) {
    price = Math.round(num(m[1]) * 1e3); priceKeyword = true;
  }
  if (price === null && !rateOnly && (m = t.match(/(\d+(?:\.\d+)?)\s*(?:hazar|hazaar)\b/)))
    price = Math.round(parseFloat(m[1]) * 1e3);
  // Keyword + plain full amount: demand 10600000, rent 60,000, price Rs 1,06,00,000
  if (price === null && !rateOnly && (m = t.match(new RegExp(
      KW + "\\s*[:\\-]?\\s*(?:rs\\.?|pkr)?\\s*([\\d,]{4,})\\b")))) {
    price = parseInt(m[1].replace(/,/g, ""), 10); priceKeyword = true;
  }
  if (price === null && !rateOnly && (m = t.match(/([\d,]{4,})\s*(?:rs\.?|pkr)?\s*(?:per month|monthly|rent|kiraya)\b/)))
    price = parseInt(m[1].replace(/,/g, ""), 10);
  if (price === null && !rateOnly && (m = t.match(/(?:rs\.?|pkr)\s*([\d,]{4,})\b/)))
    price = parseInt(m[1].replace(/,/g, ""), 10);
  // "in lakh: 106" / "106 (lakh)" style
  if (price === null && !rateOnly && (m = t.match(/\b(?:in lakh|lakh mein|figures in lakh)\b[^\d]{0,14}(\d{2,3})\b/)
      || t.match(/\b(\d{2,3})\s*\(\s*lakh\s*\)/))) {
    price = parseInt(m[1], 10) * 1e5; priceKeyword = true;
  }
  // Keyword + bare shorthand number — the WhatsApp way:
  //   sale: demand 1.06 = 1.06 crore, demand 106 / final 85 = lakh
  //   rent: rent 85 / kiraya 60 = thousand
  if (price === null && !rateOnly && (m = t.match(new RegExp(
      KW + "\\s*[:\\-]?\\s*(?:rs\\.?|pkr)?\\s*(\\d+(?:\\.\\d+)?)\\b(?!\\s*(?:sq|marla|kanal|acre|gaz|yard|bed|bath|floor|%))")))) {
    const v = parseFloat(m[1]);
    priceKeyword = true;
    if (rentContext) price = v < 1000 ? Math.round(v * 1e3) : Math.round(v);
    else if (v < 10) price = Math.round(v * 1e7);        // 1.06 / 2 / 2.5 crore
    else if (v < 1000) price = Math.round(v * 1e5);      // 85 / 106 / 250 lakh
    else price = Math.round(v);
  }
  // Bare decimal in a sale message: "Apartment for sale ... 1.06" = crore.
  // (Not a size/bed/block number — those carry their own words.)
  if (price === null && !rateOnly && !rentContext && (explicitSale || out.category) &&
      (m = t.match(/(?<!\b(?:block|phase|sector|precinct|bed|bath|floor)\s*[-# ]?)\b(\d+\.\d{1,2})\b(?!\s*(?:sq|marla|kanal|acre|gaz|yard|bed|bath|floor|lakh|crore|cr|%))/))) {
    const v = parseFloat(m[1]);
    if (v >= 0.3 && v < 30) price = Math.round(v * 1e7);
  }
  out.price = price;

  // Deal type: explicit sale always wins; clear rent next; a demand/price
  // shorthand with no rent signal is a sale.
  const explicitRent = /\b(for rent|kiraya|kiraye|kiraaye|per month|kiraye par)\b/.test(t);
  if (explicitSale) out.dealType = "Sale";
  else if (explicitRent) out.dealType = "Rent";
  else if (priceInCrore) out.dealType = "Sale";
  else if (rentSignal) out.dealType = "Rent";
  else if (priceKeyword || /\bsale\b/.test(t)) out.dealType = "Sale";

  m = orig.match(/(?:\+92|0)3\d{2}[- ]?\d{7}/);
  if (m) out.contact = m[0];

  // Owner / dealer name: explicit label, or a name right before the number
  // ("Waseem Bhai 0300-1234567"). Nothing guessed beyond that.
  m = orig.match(/\b(?:owner|dealer|contact person|rabta|name)\s*(?:name)?\s*[:\-]\s*([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){0,2})/i)
    || orig.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\s+(?:bhai\s+)?(?:\+92|0)3\d{2}[- ]?\d{7}/);
  if (m) {
    const name = m[1].trim().replace(/\s+(bhai|sb|sahab)$/i, "").trim();
    if (name && !/^(contact|call|rabta|demand|price|for|the)$/i.test(name) &&
        normWords(name) !== normWords(out.location))
      out.ownerName = titleCase(name);
  }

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
