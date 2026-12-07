// lib/pharmacySearch.ts: walk-in pharmacies near you.
// 1) Postgres pharmacy_cache table (db/v7-hardening.sql): closest first within 25 miles, with name/street search
//    (pg_trgm, so small typos still match) and distances.
// 2) If that area isn't cached yet: live CMS NPI Registry lookup by ZIP, closest ZIPs first, then saved to the cache.
import { query } from "./db";

export type PharmacyHit = { npi: string; name: string; address: string; phone: string | null; zip: string; miles?: number };

// NUCC taxonomy codes for pharmacies a person can walk into (skips mail-order, long-term care, nuclear, infusion)
const WALK_IN = new Set(["3336C0003X", "333600000X", "3336C0004X", "3336C0002X"]);

const title = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase())
  .replace(/\b(Cvs|Llc|Inc|Rx|Ii|Iii|Us|Usa)\b/g, (w) => w.toUpperCase()).replace(/\bOf\b/g, "of");
const phoneFmt = (p?: string) => {
  const d = (p ?? "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : null;
};

async function fetchNpi(params: Record<string, string>) {
  const url = new URL("https://npiregistry.cms.hhs.gov/api/");
  url.search = new URLSearchParams({ version: "2.1", taxonomy_description: "Pharmacy", enumeration_type: "NPI-2", limit: "200", ...params }).toString();
  const res = await fetch(url, { next: { revalidate: 24 * 3600 } } as RequestInit).catch((e) => { console.error("pharmacy search failed", e); return null; });
  if (!res?.ok) { if (res) console.error("pharmacy search failed", res.status); return null; }
  return res.json().catch(() => null);
}

// Every walk-in pharmacy whose store ZIP starts with this prefix (the registry allows "303*"; up to 600 here)
async function npiArea(prefix: string): Promise<PharmacyHit[]> {
  const out: PharmacyHit[] = [];
  for (let skip = 0; skip <= 400; skip += 200) {
    const data = await fetchNpi({ postal_code: `${prefix}*`, skip: String(skip) });
    if (data?.Errors) { console.error("pharmacy search rejected", JSON.stringify(data.Errors).slice(0, 200)); break; }
    const results = data?.results ?? [];
    for (const r of results) {
      const tax = (r.taxonomies ?? []).find((t: any) => t.primary) ?? r.taxonomies?.[0];
      if (!tax || !WALK_IN.has(tax.code)) continue;
      const loc = (r.addresses ?? []).find((a: any) => a.address_purpose === "LOCATION");
      if (!loc || loc.country_code !== "US") continue;
      const zip = String(loc.postal_code ?? "").slice(0, 5);
      if (!zip.startsWith(prefix)) continue; // the store itself has to be in the area
      const dba = (r.other_names ?? []).find((o: any) => /business as/i.test(o.type ?? "") && o.organization_name)?.organization_name;
      const name = title(dba || r.basic?.organization_name || "");
      if (!name) continue;
      out.push({
        npi: String(r.number), name, zip, phone: phoneFmt(loc.telephone_number),
        address: title([loc.address_1, loc.address_2].filter(Boolean).join(" ")) + `, ${title(loc.city ?? "")}, ${loc.state} ${zip}`,
      });
    }
    if (results.length < 200) break;
  }
  return out;
}

// Center of a ZIP code (free lookup, cached for a month)
const zipCoords = async (zip: string): Promise<[number, number] | null> => {
  const z = await fetch(`https://api.zippopotam.us/us/${zip}`, { next: { revalidate: 30 * 24 * 3600 } } as RequestInit).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  const p = z?.places?.[0];
  return p ? [Number(p.latitude), Number(p.longitude)] : null;
};
const milesBetween = (a: [number, number], b: [number, number]) => {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return Math.round(3958.8 * 2 * Math.asin(Math.sqrt(h)) * 10) / 10;
};

// An area Typesense doesn't have yet: ask the registry, place each store at its ZIP's center, list closest first,
// and save the area into Typesense (when the admin key is set) so the next search there is instant.
async function npiNear(zip: string, center: [number, number] | null, max = 25) {
  const area = await npiArea(zip.slice(0, 3));
  const zips = [...new Set(area.map((p) => p.zip))].slice(0, 40);
  const coords = new Map(await Promise.all(zips.map(async (z) => [z, await zipCoords(z)] as const)));
  for (const p of area) {
    const c = coords.get(p.zip);
    if (c && center) p.miles = milesBetween(center, c);
  }
  cacheArea(area, coords).catch(() => {});
  return area
    .sort((a, b) => (a.miles ?? Math.abs(Number(a.zip) - Number(zip))) - (b.miles ?? Math.abs(Number(b.zip) - Number(zip))) || a.name.localeCompare(b.name))
    .slice(0, max);
}

async function cacheArea(area: PharmacyHit[], coords: Map<string, [number, number] | null>) {
  const rows = area.filter((p) => coords.get(p.zip)).map((p) => {
    const [street, city, stateZip] = p.address.split(", ");
    const [lat, lng] = coords.get(p.zip)!;
    return [p.npi, p.name, street ?? "", city ?? "", (stateZip ?? "").split(" ")[0], p.zip, p.phone, lat, lng];
  });
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    const values = chunk.map((_, r) => `(${Array.from({ length: 9 }, (_, c) => `$${r * 9 + c + 1}`).join(", ")})`).join(", ");
    await query(
`INSERT INTO pharmacy_cache (npi, pharmacy_name, street, city, state, zip, phone, lat, lng)
VALUES ${values}
ON CONFLICT (npi) DO UPDATE SET pharmacy_name = EXCLUDED.pharmacy_name, street = EXCLUDED.street, city = EXCLUDED.city, state = EXCLUDED.state, zip = EXCLUDED.zip, phone = EXCLUDED.phone, lat = EXCLUDED.lat, lng = EXCLUDED.lng, updated_at = now()`,
      chunk.flat());
  }
}

// Center point for a ZIP: from a pharmacy we already have in that ZIP, else the free ZIP lookup
async function zipCenter(zip: string): Promise<[number, number] | null> {
  try {
    const [row] = await query<{ lat: number; lng: number }>(
`SELECT pc.lat, pc.lng
FROM pharmacy_cache pc
WHERE pc.zip = $1
LIMIT 1`, [zip]);
    if (row) return [row.lat, row.lng];
  } catch { /* table not created yet */ }
  return zipCoords(zip);
}

// Closest cached pharmacies within ~25 miles. A box first (uses the index), then exact distance.
async function cachedNear(lat: number, lng: number, q: string, max: number): Promise<PharmacyHit[] | null> {
  try {
    const rows = await query<{ npi: string; pharmacy_name: string; street: string; city: string; state: string; zip: string; phone: string | null; miles: number }>(
`SELECT pc.npi, pc.pharmacy_name, pc.street, pc.city, pc.state, pc.zip, pc.phone, round((3958.8 * 2 * asin(sqrt(power(sin(radians(pc.lat - $1) / 2), 2) + cos(radians($1)) * cos(radians(pc.lat)) * power(sin(radians(pc.lng - $2) / 2), 2))))::numeric, 1)::float AS miles
FROM pharmacy_cache pc
WHERE pc.lat BETWEEN $1 - 0.37 AND $1 + 0.37
AND pc.lng BETWEEN $2 - 0.45 AND $2 + 0.45
AND ($3 = '' OR pc.pharmacy_name ILIKE '%' || $3 || '%' OR pc.street ILIKE '%' || $3 || '%' OR similarity(pc.pharmacy_name, $3) > 0.3)
ORDER BY miles, pc.pharmacy_name
LIMIT $4`, [lat, lng, q, max]);
    return rows.map((r) => ({ npi: r.npi, name: r.pharmacy_name, zip: r.zip, phone: r.phone, address: `${r.street}, ${r.city}, ${r.state} ${r.zip}`, miles: r.miles }));
  } catch (e) {
    console.error("pharmacy search: cache unavailable", (e as Error)?.message);
    return null;
  }
}

export async function pharmaciesNear(opts: { zip?: string | null; lat?: number | null; lng?: number | null; q?: string }, max = 25) {
  const q = (opts.q ?? "").trim().slice(0, 60);
  const zip = opts.zip && /^\d{5}$/.test(opts.zip) ? opts.zip : null;
  const center = zip ? await zipCenter(zip) : opts.lat != null && opts.lng != null ? [opts.lat, opts.lng] as [number, number] : null;
  if (center) {
    const hits = await cachedNear(center[0], center[1], q, max);
    if (hits && hits.length) return hits;
  }
  // Nothing loaded for this area yet: ask the registry directly (by ZIP), filtering by the search words here
  if (!zip) return [];
  const words = q.toLowerCase();
  return (await npiNear(zip, center as [number, number] | null, 200)).filter((p) => !words || p.name.toLowerCase().includes(words) || p.address.toLowerCase().includes(words)).slice(0, max);
}
