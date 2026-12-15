// Parser tests — chalao: node test-parser.mjs
// Rule verify hota hai: jo mention ho wahi bhare, jo na ho EMPTY, kuch invent na ho.
import { parseMessage, fingerprint } from "./parser.js";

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
  check("full: facing/corner", p.facing === "West" && p.corner === "Corner", p);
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
  check("adhoora: facing/corner EMPTY", p.facing === "" && p.corner === "", p);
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
