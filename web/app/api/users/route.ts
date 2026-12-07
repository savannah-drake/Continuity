// app/api/users/route.ts
// POST /api/users: saves onboarding for the signed-in user (profile + optional medication) and returns the timeline.
// PATCH /api/users: Profile edits for the signed-in user.
import { pool } from "@/lib/db";
import { isLang } from "@/lib/copy";
import { getSessionUserId, unauthorizedJson } from "@/lib/session";
import { upsertMedication, syncMedReminders, cleanMed } from "@/lib/medications";
import { importVisits } from "@/lib/importVisits";
import { computeTimeline, computeTherapyTimeline } from "@/lib/engine";
import { allow, tooMany } from "@/lib/rateLimit";

const CARE_TYPES = ["psychiatry", "therapy", "both"] as const;
const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const isDate = (v: unknown): v is string => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; // rejects 2026-02-31
};
const coord = (v: unknown, lim: number) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= lim ? v : null);

const todayET = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }); // YYYY-MM-DD

type Body = {
  displayName?: string;
  phone?: string;
  insurancePlan: string;
  careType: "psychiatry" | "therapy" | "both";
  preferredLanguage?: "en" | "es" | "zh";
  homeZip?: string;
  homeLat?: number;
  homeLng?: number;
  medication?: {
    label: string;
    daysSupplyRemaining: number;
    refillsRemaining: number;
    rxExpiresOn?: string | null;
    requiresAppointmentForRenewal: boolean;
    bookingLeadDays: number;
  };
  therapy?: { lastSessionDate: string; cadenceDays: number };
};

// ZIP -> lat/lng with the free Zippopotam.us API (no key). Falls back to Emory's campus.
const EMORY = { lat: 33.7925, lng: -84.324 };
async function zipToCoords(zip?: string) {
  if (!zip || !/^\d{5}$/.test(zip)) return null;
  try {
    const res = await fetch(`https://api.zippopotam.us/us/${zip}`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const place = (await res.json()).places?.[0];
    return place ? { lat: Number(place.latitude), lng: Number(place.longitude) } : null;
  } catch { return null; }
}

export async function POST(req: Request) {
  const sessionUser = await getSessionUserId();
  if (!sessionUser) return unauthorizedJson();
  const raw = await req.json().catch(() => null);
  if (!raw || typeof raw !== "object") return Response.json({ error: "bad_request" }, { status: 400 });
  const b = raw as Body;
  const insurancePlan = str(b.insurancePlan, 80);
  if (!insurancePlan || !CARE_TYPES.includes(b.careType)) {
    return Response.json({ error: "missing_fields" }, { status: 400 });
  }
  b.insurancePlan = insurancePlan;
  b.displayName = str(b.displayName, 60) ?? undefined;
  b.phone = str(b.phone, 30)?.replace(/[^\d+()\-. ]/g, "") || undefined;
  b.homeZip = typeof b.homeZip === "string" && /^\d{5}$/.test(b.homeZip) ? b.homeZip : undefined;
  b.homeLat = coord(b.homeLat, 90) ?? undefined;
  b.homeLng = coord(b.homeLng, 180) ?? undefined;
  if (!isLang(b.preferredLanguage)) b.preferredLanguage = "en";
  if (b.therapy) {
    const cadence = Math.round(Number(b.therapy.cadenceDays));
    if (!isDate(b.therapy.lastSessionDate) || !Number.isFinite(cadence) || cadence < 1 || cadence > 180) {
      return Response.json({ error: "bad_therapy" }, { status: 400 });
    }
    b.therapy = { lastSessionDate: b.therapy.lastSessionDate, cadenceDays: cadence };
  }
  if (b.homeZip && b.homeLat == null && !(await allow(`zip:${sessionUser}`, 20, 3600))) return tooMany();

  const today = todayET();
  const coords = (b.homeLat != null && b.homeLng != null)
    ? { lat: b.homeLat, lng: b.homeLng }
    : (await zipToCoords(b.homeZip)) ?? EMORY;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const u = await client.query(
`UPDATE users
SET phone = coalesce($2, phone), display_name = coalesce($3, display_name), insurance_plan = $4, care_type = $5, last_therapy_session = $6, therapy_cadence_days = $7, preferred_language = $8, home_zip = $9, home_lat = $10, home_lng = $11
WHERE user_id = $1
RETURNING user_id`,
      [sessionUser, b.phone || null, b.displayName || null, b.insurancePlan, b.careType,
       b.therapy?.lastSessionDate ?? null, b.therapy?.cadenceDays ?? null,
       b.preferredLanguage ?? "en", b.homeZip ?? null, coords.lat, coords.lng],
    );
    if (!u.rowCount) { await client.query("ROLLBACK"); return Response.json({ error: "not_found" }, { status: 404 }); }
    const userId: number = u.rows[0].user_id;

    let timeline = null;
    if (b.medication && b.careType !== "therapy") {
      const m = cleanMed(b.medication);
      if (!m) { await client.query("ROLLBACK"); return Response.json({ error: "bad_medication" }, { status: 400 }); }
      await upsertMedication(userId, m, client);
      timeline = computeTimeline(
        { daysSupplyRemaining: m.daysSupplyRemaining, supplyAsOf: today,
          refillsRemaining: m.refillsRemaining, rxExpiresOn: m.rxExpiresOn || null,
          requiresAppointmentForRenewal: m.requiresAppointmentForRenewal,
          bookingLeadDays: m.bookingLeadDays },
        today,
      );
    }

    let therapyTimeline = null;
    if (b.therapy && b.careType !== "psychiatry") {
      therapyTimeline = computeTherapyTimeline(
        { lastSessionDate: b.therapy.lastSessionDate, cadenceDays: b.therapy.cadenceDays }, today,
      );
    }

    await client.query("COMMIT");
    await syncMedReminders(userId).catch((e) => console.error("reminder sync failed", e));
    return Response.json({ userId, timeline, therapyTimeline });
  } catch (e) {
    await client.query("ROLLBACK");
    console.error("onboarding save failed", e);
    if ((e as { code?: string })?.code === "23505") return Response.json({ error: "phone_taken" }, { status: 409 });
    return Response.json({ error: "save_failed" }, { status: 500 });
  } finally {
    client.release();
  }
}

// PATCH /api/users: Profile edits. Only these fields; anything else in the body is ignored.
// { displayName?, insurancePlan?, preferredLanguage?, homeZip? }  (ZIP -> lat/lng like onboarding)
export async function PATCH(req: Request) {
  const userId = await getSessionUserId();
  if (!userId) return unauthorizedJson();
  const b = await req.json().catch(() => ({}));
  const sets: string[] = [];
  const vals: unknown[] = [userId];
  const add = (col: string, v: unknown) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  if (typeof b.displayName === "string" && b.displayName.trim()) add("display_name", b.displayName.trim().slice(0, 60));
  if (typeof b.insurancePlan === "string" && b.insurancePlan.trim()) add("insurance_plan", b.insurancePlan.trim().slice(0, 80));
  if (isLang(b.preferredLanguage)) add("preferred_language", b.preferredLanguage);
  if (typeof b.homeZip === "string" && /^\d{5}$/.test(b.homeZip)) {
    if (!(await allow(`zip:${userId}`, 20, 3600))) return tooMany();
    const c = await zipToCoords(b.homeZip);
    if (!c) return Response.json({ error: "zip_not_found" }, { status: 400 });
    add("home_zip", b.homeZip); add("home_lat", c.lat); add("home_lng", c.lng);
  }
  if (typeof b.autoImportVisits === "boolean") add("auto_import_visits", b.autoImportVisits);
  if (typeof b.alertEmail === "boolean") add("alert_email", b.alertEmail);
  if (!sets.length) return Response.json({ error: "nothing_to_update" }, { status: 400 });
  const r = await pool.query(
`UPDATE users SET ${sets.join(", ")}
WHERE user_id = $1
RETURNING user_id`, vals);
  if (!r.rowCount) return Response.json({ error: "not_found" }, { status: 404 });
  if (b.autoImportVisits === true) {
    // Look right away instead of waiting for the next calendar refresh
    const found: { imported: number; checked?: number; matched?: number; skipped?: string } =
      await importVisits(userId).catch((e) => { console.error("visit import failed", e); return { imported: 0, skipped: "error" }; });
    if (found.imported) await syncMedReminders(userId).catch(() => {});
    return Response.json({ ok: true, ...found });
  }
  return Response.json({ ok: true });
}
