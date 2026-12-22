// Parser tests — chalao: node test-parser.mjs
// Rule verify hota hai: jo mention ho wahi bhare, jo na ho EMPTY, kuch invent na ho.
import { parseMessage, fingerprint, isSameProperty } from "./parser.js";

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, detail ? JSON.stringify(detail) : ""); }
}

// 1) Full parse — sab fields mention hain
{
  const { parsed: p, confidence } = parseMessage(
    "Urgent sale: 240 sq yards residential plot in Bahria Town Karachi, Precinct 12, " +
    "Block C, west facing corner. Demand 1.25 crore. Contact 0300-1234567");
  check("full: category", p.category === "Residential Plots", p);
  check("full: dealType", p.dealType === "Sale", p);
  check("full: location", p.location === "Bahria Town Karachi", p);
  check("full: sector", p.sector === "Precinct 12", p);
  check("full: block", p.block === "Block C", p);
  check("full: size", p.size === "240" && p.sizeUnit === "Sq. Yards", p);
  check("full: price 1.25 crore", p.price === 12500000, p);
  check("full: contact", p.contact === "0300-1234567", p);
  check("full: blockSector combined", p.blockSector === "Precinct 12, Block C", p);
  check("full: no facing/corner fields", !("facing" in p) && !("corner" in p), p);
  check("full: locationFeatures west facing corner",
    p.locationFeatures === "West Facing, Corner", p);
  check("full: confidence 1", confidence === 1, confidence);
}

// 2) Adhoora message — jo mention nahi wo EMPTY / null, kuch invent nahi
{
  const { parsed: p } = parseMessage("Ek house available hai, details call par");
  check("adhoora: category Houses", p.category === "Houses", p);
  check("adhoora: dealType EMPTY", p.dealType === "", p);
  check("adhoora: location EMPTY", p.location === "", p);
  check("adhoora: size EMPTY", p.size === "" && p.sizeUnit === "", p);
  check("adhoora: price null", p.price === null, p);
  check("adhoora: contact EMPTY", p.contact === "", p);
  check("adhoora: landmark/rooms/utilities/lift EMPTY",
    p.landmark === "" && p.rooms === "" && p.utilities === "" && p.liftAvailable === "", p);
  check("adhoora: locationFeatures EMPTY", p.locationFeatures === "", p);
}

// 3) Rent — kiraya lakh mein
{
  const { parsed: p } = parseMessage(
    "2 bed flat for rent in Gulshan-e-Iqbal Block 13. Rent 85 lakh? nahi, kiraya 65000 demand");
  check("rent: dealType Rent", p.dealType === "Rent", p);
  check("rent: category flat", p.category === "Apartments / Flats", p);
  check("rent: location", p.location === "Gulshan-e-Iqbal", p);
  check("rent: block", p.block === "Block 13", p);
}
{
  const { parsed: p } = parseMessage("Shop for rent, Tariq Road, rent 2.5 lakh");
  check("rent: 2.5 lakh = 250000", p.price === 250000, p);
  check("rent: shop category", p.category === "Commercial Shops", p);
}

// 4) Marla / Kanal size
{
  const { parsed: p } = parseMessage("10 marla house for sale in North Nazimabad, demand 3 crore");
  check("marla: size", p.size === "10" && p.sizeUnit === "Marla", p);
  check("marla: price 3 crore", p.price === 30000000, p);
}
{
  const { parsed: p } = parseMessage("1 kanal residential plot, DHA Karachi Phase 8, demand 9.5 crore");
  check("kanal: size", p.size === "1" && p.sizeUnit === "Kanal", p);
  check("kanal: sector Phase 8", p.sector === "Phase 8", p);
  check("kanal: location DHA Karachi", p.location === "DHA Karachi", p);
}

// 5) Contact formats + fingerprint duplicate check
{
  const a = parseMessage("Plot for sale Scheme 33, call +923211234567");
  check("contact: +92 format", a.parsed.contact === "+923211234567", a.parsed);
  const b = parseMessage("Office available Clifton, rabta 0333 9876543");
  check("contact: space format", b.parsed.contact === "0333 9876543", b.parsed);

  const fp1 = await fingerprint("Plot for sale  Scheme 33", "Karachi Plots Group", "Ali");
  const fp2 = await fingerprint("plot for sale scheme 33", "karachi plots group", "ali");
  const fp3 = await fingerprint("Plot for sale Scheme 33, demand 80 lakh", "Karachi Plots Group", "Ali");
  check("fingerprint: same msg same hash (case/spacing ignore)", fp1 === fp2, { fp1, fp2 });
  check("fingerprint: different msg different hash", fp1 !== fp3, { fp1, fp3 });
  check("fingerprint: sha256 hex 64 chars", /^[0-9a-f]{64}$/.test(fp1), fp1);
}


// 6) Talal ke 3 testing messages
{
  const a = parseMessage("250 sq yard residential plot for sale\nBahria Town Karachi Precinct 10\nDemand 1.5 crore\nContact 0300-1234567").parsed;
  check("test1: plot category", a.category === "Residential Plots", a);
  check("test1: price 1.5cr", a.price === 15000000, a);
  const b = parseMessage("120 sq yard plot available\nNorth Nazimabad Block H\nDemand 85 lakh").parsed;
  check("test2: PLOT not house", b.category === "Residential Plots", b);
  check("test2: price 85 lakh", b.price === 8500000, b);
  check("test2: contact EMPTY", b.contact === "", b);
  const c = parseMessage("3 bed apartment for rent\nGulshan-e-Iqbal Block 13\nRent 60,000 per month\nContact 0321-9876543").parsed;
  check("test3: flat category", c.category === "Apartments / Flats", c);
  check("test3: RENT price 60000", c.price === 60000, c);
  check("test3: dealType Rent", c.dealType === "Rent", c);
}
// 7) Rent price variants
for (const [msg, want] of [
  ["Flat for rent Gulshan-e-Iqbal, rent 60k", 60000],
  ["Flat kiraye par hai, kiraya 60 hazar", 60000],
  ["House for rent North Nazimabad, kiraya 45000", 45000],
  ["Shop for rent Tariq Road, Rs 75,000 per month", 75000],
  ["Apartment rent par, 55,000 rent", 55000],
]) {
  const p = parseMessage(msg).parsed;
  check("rent variant: " + msg.slice(0, 32), p.price === want, p);
}
// 8) Category: earliest clear word wins
{
  const a = parseMessage("120 sq yard plot for sale North Nazimabad, samne house bhi hai, demand 85 lakh").parsed;
  check("cat: plot before house = plot", a.category === "Residential Plots", a);
  const b = parseMessage("House for sale North Nazimabad 120 sq yard, plot rate par, demand 2 crore").parsed;
  check("cat: house before plot = house", b.category === "Houses", b);
  const c = parseMessage("Commercial plot for sale Scheme 33, 200 sq yard, demand 3 crore").parsed;
  check("cat: commercial plot", c.category === "Commercial Plots", c);
}
// 9) DUPLICATE: same property, different wording/title = same
{
  const a = parseMessage("250 sq yard residential plot for sale, Bahria Town Karachi Precinct 10, demand 1.5 crore, contact 0300-1234567").parsed;
  const b = parseMessage("Plot for sale in Bahria Town, Precinct 10, 250 sq yd corner, demand 1.45 crore. Rabta: 03001234567").parsed;
  check("dup: reworded + price change = SAME", isSameProperty(a, b), { a, b });
  const c = parseMessage("Bahria Town Karachi 250 sq yard plot available, Precinct 10, demand 1.5 crore").parsed;
  check("dup: no contact, same price = SAME", isSameProperty(a, c), { a, c });
  const d = parseMessage("250 sq yard plot Bahria Town Karachi Precinct 27, demand 1.6 crore, contact 0333-1112223").parsed;
  check("dup: diff precinct+contact = DIFFERENT", !isSameProperty(a, d), { a, d });
  const e = parseMessage("500 sq yard plot Bahria Town Karachi Precinct 10, demand 3 crore, contact 0300-1234567").parsed;
  check("dup: diff size = DIFFERENT", !isSameProperty(a, e), { a, e });
  const f = parseMessage("250 sq yard house for sale Bahria Town Karachi Precinct 10, demand 4 crore, contact 0300-1234567").parsed;
  check("dup: house vs plot = DIFFERENT", !isSameProperty(a, f), { a, f });
  const fpA = await fingerprint("msg one wording", "G1", "Ali", a);
  const fpB = await fingerprint("bilkul alag wording", "G2", "Ahmed",
    parseMessage("250 sq yard residential plot, Bahria Town Karachi Precinct 10, demand 1.5 crore, contact 0300-1234567").parsed);
  check("dup: property fingerprint wording-independent", fpA === fpB, { fpA, fpB });
}

// 10) LIVE duplicate miss (15 Dec 16:37): same contact/size/price/category,
// different precinct/block and wrong Rent wording must NOT duplicate.
{
  const old = parseMessage("250 sq yard residential plot for sale, Bahria Town Karachi Precinct 27, demand 1.5 crore, contact 0300-1234567").parsed;
  const repost = parseMessage("250 sq yard residential plot, Bahria Town Karachi Precinct 10 Block H, demand 1.5 crore, contact 0300-1234567").parsed;
  check("live-dup: old is Sale", old.dealType === "Sale", old);
  check("live-dup: repost sector/block differ", repost.sector === "Precinct 10" && repost.block === "Block H", repost);
  check("live-dup: same contact+size+category = SAME despite precinct/block",
    isSameProperty(old, repost), { old, repost });
  // Even if a stored row / form says Rent, identity still matches.
  const rentRow = { ...repost, dealType: "Rent" };
  check("live-dup: Sale vs Rent wording = SAME", isSameProperty(old, rentRow), { old, rentRow });
  const fpOld = await fingerprint("old wording", "G1", "Ali", old);
  const fpNew = await fingerprint("new wording", "G2", "Ahmed", repost);
  check("live-dup: fingerprint same despite precinct/block", fpOld === fpNew, { fpOld, fpNew });
  // Different contact still different property.
  const other = parseMessage("250 sq yard residential plot, Bahria Town Karachi Precinct 10, demand 1.5 crore, contact 0333-9998887").parsed;
  check("live-dup: diff contact = DIFFERENT", !isSameProperty(old, other), { old, other });
}
// 11) Deal type: sale/demand-crore never Rent; rent only on clear signal
{
  const a = parseMessage("250 sq yard plot for sale Bahria Town Karachi, demand 1.5 crore, rent wala area hai, contact 0300-1234567").parsed;
  check("deal: for sale + demand crore + rent word = Sale", a.dealType === "Sale", a);
  const b = parseMessage("Plot available Bahria Town Karachi 250 sq yard, demand 1.5 crore, nearby rent 60,000 chal raha hai").parsed;
  check("deal: demand crore wins over rent mention = Sale", b.dealType === "Sale", b);
  const c = parseMessage("3 bed flat Gulshan-e-Iqbal, rent 60,000 per month, contact 0321-9876543").parsed;
  check("deal: clear rent = Rent", c.dealType === "Rent", c);
  const d = parseMessage("House North Nazimabad kiraye par, kiraya 85 hazar").parsed;
  check("deal: kiraya = Rent", d.dealType === "Rent", d);
  const e = parseMessage("250 sq yard plot Bahria Town Karachi, demand 1.5 crore").parsed;
  check("deal: demand crore alone = Sale", e.dealType === "Sale", e);
}


// 12) Naye fields: landmark / rooms / lift / utilities (16-21 Dec 2026)
{
  const a = parseMessage("Apartment for sale Block 02 Gulistan-e-Johar near Main University Road, demand 1.06 crore").parsed;
  check("new: landmark near", a.landmark === "Main University Road", a);
  check("new: blockSector Block 02", a.blockSector === "Block 02", a);
  check("new: price 1.06cr", a.price === 10600000, a);
  const b = parseMessage("3 bed flat in Karachi Heights, Gulshan-e-Iqbal Block 13, lift available, bijli gas pani available, rent 85000").parsed;
  check("new: rooms 3 Bed", b.rooms === "3 Bed", b);
  check("new: lift Yes", b.liftAvailable === "Yes", b);
  check("new: utilities list", b.utilities === "Electricity, Gas, Water", b);
  const c = parseMessage("Flat for rent Clifton, no lift, rent 60000").parsed;
  check("new: lift No", c.liftAvailable === "No", c);
  check("new: utilities EMPTY when not mentioned", c.utilities === "", c);
  const d = parseMessage("Shop Tariq Road opposite Dolmen Mall, demand 2 crore, contact 0300-1234567").parsed;
  check("new: landmark opposite", d.landmark === "Dolmen Mall", d);
  const e = parseMessage("Flat Gulshan-e-Iqbal, all utilities available, lift hai, rent 70000").parsed;
  check("new: all utilities", e.utilities === "All utilities available", e);
  check("new: lift hai = Yes", e.liftAvailable === "Yes", e);
  const f = parseMessage("2 bed flat North Nazimabad Block H, gas nahi hai, bijli pani hai, rent 50000").parsed;
  check("new: gas absent not listed", f.utilities === "Electricity, Water", f);
}

// 13) Real-style lambi details + price shorthand (Talal ki shikayat, 16 Dec)
// Screenshot case: Gulistan-e-Johar apartment, price sirf "1.06" likha tha.
{
  const a = parseMessage(
    "Apartment for Sale\nBlock 02 Gulistan-e-Johar, Main University Road\n" +
    "2 bed lounge, lift available, bijli gas pani available\nDemand 1.06\n" +
    "Waseem Bhai 0300-1234567").parsed;
  check("real1: location poori Gulistan-e-Johar", a.location === "Gulistan-e-Johar", a);
  check("real1: landmark Main University Road", a.landmark === "Main University Road", a);
  check("real1: blockSector Block 02", a.blockSector === "Block 02", a);
  check("real1: demand 1.06 = 10600000", a.price === 10600000, a);
  check("real1: deal Sale", a.dealType === "Sale", a);
  check("real1: lift Yes + utilities", a.liftAvailable === "Yes" && a.utilities === "Electricity, Gas, Water", a);
  check("real1: owner Waseem + contact", a.ownerName === "Waseem" && a.contact === "0300-1234567", a);
}
{
  // Sirf "106" lakh context mein, aur bare decimal bina demand word ke
  const a = parseMessage("Flat for sale Gulistan Johar Block 5, price in lakh 106, contact 0321-5556667").parsed;
  check("real2: 106 lakh context = 10600000", a.price === 10600000, a);
  check("real2: Gulistan Johar variant = poora naam", a.location === "Gulistan-e-Johar", a);
  const b = parseMessage("Apartment for sale, Block 02 Gulistan-e-Johar, Main University Road, 1.06, call 0300-1234567").parsed;
  check("real2: bare 1.06 sale context = crore", b.price === 10600000, b);
  const c = parseMessage("Plot for sale Scheme 33, dem 85, rabta 0333-1112223").parsed;
  check("real2: dem 85 = 85 lakh", c.price === 8500000, c);
}
{
  const a = parseMessage(
    "DHA Karachi Phase 6, 500 sq yards residential plot for sale, near Khayaban-e-Ittehad, " +
    "demand 12.5 crore, owner: Ahmed Raza, contact 0301-2345678").parsed;
  check("real3: DHA plot price/size/sector", a.price === 125000000 && a.size === "500" && a.sector === "Phase 6", a);
  check("real3: owner Ahmed Raza", a.ownerName === "Ahmed Raza", a);
  const b = parseMessage("Bahria Town Karachi Precinct 11, 10 marla house for sale, final 2.8, contact 0345-9998887").parsed;
  check("real4: final 2.8 = 2.8 crore", b.price === 28000000, b);
  check("real4: house + precinct", b.category === "Houses" && b.blockSector === "Precinct 11", b);
  const c = parseMessage("Ghar farokht hai North Nazimabad Block H, 240 gaz, qeemat ek crore chhe lakh, rabta 0300-7654321").parsed;
  check("real5: ek crore chhe lakh = 10600000", c.price === 10600000, c);
  check("real5: ghar=Houses, gaz=Sq Yards, farokht=Sale",
    c.category === "Houses" && c.sizeUnit === "Sq. Yards" && c.dealType === "Sale", c);
}
{
  const a = parseMessage(
    "3 bed flat kiraye par, Al-Noor Residency, Gulshan-e-Iqbal Block 13-D, lift mojood hai, " +
    "all utilities available, kiraya 85, dealer: Imran Sheikh 0322-4445556").parsed;
  check("real6: rent 85 = 85000", a.price === 85000 && a.dealType === "Rent", a);
  check("real6: rooms 3 Bed", a.rooms === "3 Bed", a);
  check("real6: lift mojood = Yes, all utilities",
    a.liftAvailable === "Yes" && a.utilities === "All utilities available", a);
  check("real6: dealer Imran Sheikh", a.ownerName === "Imran Sheikh", a);
  const b = parseMessage("Shop for sale Tariq Road, 400 sq ft, rate 45000 per sq ft, contact 0300-1119999").parsed;
  check("real7: rate per sqft x size = total", b.price === 18000000, b);
  const c = parseMessage("Shop for sale Tariq Road, rate 45000 per sq ft, contact 0300-1119999").parsed;
  check("real7: rate bina size = price EMPTY (invent nahi)", c.price === null, c);
}
{
  const a = parseMessage("Commercial plot Scheme 33, 200 sq yard, asking 1 crore 25 lakh, call 0331-2223334").parsed;
  check("real8: 1 crore 25 lakh composite", a.price === 12500000, a);
  const b = parseMessage("120 gaz plot for sale Surjani Town Sector 7-A, demand 85 lakh 50 hazar, contact 0312-3334445").parsed;
  check("real9: 85 lakh 50 hazar composite", b.price === 8550000, b);
  check("real9: sector 7-A", b.sector === "Sector 7-A", b);
  const c = parseMessage("Office for rent Shahrah-e-Faisal, 1200 sq ft, rent Rs 1.5 lakh per month, lift available, contact 0302-5557778").parsed;
  check("real10: office rent 1.5 lakh", c.price === 150000 && c.category === "Offices" && c.dealType === "Rent", c);
  const d = parseMessage("Flat available hai, details call par milengi").parsed;
  check("real11: adhoora message price/location EMPTY", d.price === null && d.location === "", d);
}

// 14) Rooms field Building Name ki jagah (21 Dec 2026)
{
  const a = parseMessage("2 bed lounge flat Gulistan-e-Johar, demand 85, contact 0300-1234567").parsed;
  check("rooms: 2 bed lounge", a.rooms === "2 Bed Lounge", a);
  const b = parseMessage("3 BHK apartment Clifton, rent 90 hazar").parsed;
  check("rooms: 3 BHK = 3 Bed", b.rooms === "3 Bed", b);
  const c = parseMessage("4 kamre wala ghar North Nazimabad, demand 2 crore").parsed;
  check("rooms: 4 kamre = 4 Rooms", c.rooms === "4 Rooms", c);
  const d = parseMessage("240 sq yard plot Bahria Town, demand 1.25 crore").parsed;
  check("rooms: plot par EMPTY (invent nahi)", d.rooms === "", d);
  const e = parseMessage("2 bed drawing dining flat DHA Phase 6, rent 120000").parsed;
  check("rooms: 2 Bed Drawing Dining", e.rooms === "2 Bed Drawing Dining", e);
}


// 15) Location Features / Attributes (22 Dec 2026, Notes ki jagah)
{
  const a = parseMessage("240 sq yard plot Bahria Town corner near school, demand 1.25 crore, contact 0300-1234567").parsed;
  check("features: corner + near school", a.locationFeatures === "Corner, Near School", a);
  check("features: contact field mein nahi", !a.locationFeatures.includes("0300"), a);
  const b = parseMessage("Flat Gulshan facing park, boundary wall, developed area, rent 60000").parsed;
  check("features: facing park/boundary/developed",
    b.locationFeatures === "Facing Park, Boundary Wall, Developed Area", b);
  const c = parseMessage("House North Nazimabad main road par, market ke qareeb, masjid qareeb, demand 2 crore").parsed;
  check("features: main road/market/masjid roman urdu",
    c.locationFeatures === "On Main Road, Near Market, Near Masjid", c);
  const d = parseMessage("Plot Scheme 33, 200 sq yard, demand 85 lakh").parsed;
  check("features: mention na ho to EMPTY", d.locationFeatures === "", d);
  const e = parseMessage("Location Features: corner, 40 ft wide road, contact 0300-1234567\nPlot for sale, demand 1 crore").parsed;
  check("features: explicit label, contact hata",
    e.locationFeatures === "corner, 40 ft wide road", e);
  const f = parseMessage("Plot for sale Scheme 33, not corner, no boundary wall, demand 85 lakh").parsed;
  check("features: negated mention nahi bharta", f.locationFeatures === "", f);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
