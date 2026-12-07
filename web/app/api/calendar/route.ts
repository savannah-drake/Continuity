// /api/calendar: PB-27. Add your schedule so Continuity only offers times you're free.
// All for the signed-in user. Google Calendar is connected through /api/auth/google?calendar=1 instead.
// POST { ics?: string (file contents), url?: string (Apple/Outlook "secret iCal address") }
// GET  -> { connected, upcomingBusy, google }      GET ?days=7 -> + busy: [{start, end}] for the week view
// DELETE -> remove the uploaded calendar
// Only busy start/end times are saved. Titles, places, notes and attendees are never stored.
import { NextRequest } from "next/server";
import { saveCalendar, clearCalendar, calendarSummary, busyBetween } from "@/lib/busy";
import { fetchCalendar } from "@/lib/calendar";
import { allow, tooMany } from "@/lib/rateLimit";
import { getSessionUserId, unauthorizedJson } from "@/lib/session";

const MAX_BYTES = 2_000_000;

export async function GET(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return unauthorizedJson();
  const days = Math.min(Number(req.nextUrl.searchParams.get("days")) || 0, 14);
  const summary = await calendarSummary(userId);
  if (!days) return Response.json(summary);
  const from = new Date(Date.now() - 24 * 3600 * 1000);
  const to = new Date(from.getTime() + days * 24 * 3600 * 1000);
  const busy = (await busyBetween(userId, from, to)).map((b) => ({ start: b.starts_at, end: b.ends_at }));
  return Response.json({ ...summary, busy });
}

export async function DELETE(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return unauthorizedJson();
  await clearCalendar(userId);
  return Response.json({ connected: false });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const userId = await getSessionUserId();
  if (!userId) return unauthorizedJson();

  let ics: string = typeof body.ics === "string" ? body.ics : "";
  if (!ics && typeof body.url === "string" && body.url.trim()) {
    if (!(await allow(`calendar-link:${userId}`, 10, 3600))) return tooMany();
    try {
      ics = await fetchCalendar(body.url, MAX_BYTES);
    } catch (e) {
      const why = (e as Error)?.message === "bad_host" ? "unsupported_calendar_link" : "link_failed";
      return Response.json({ error: why }, { status: 400 });
    }
  }
  if (!ics || ics.length > MAX_BYTES || !ics.includes("BEGIN:VCALENDAR")) {
    return Response.json({ error: "not_a_calendar" }, { status: 400 });
  }
  try {
    const { count, next } = await saveCalendar(userId, ics);
    return Response.json({ connected: count > 0, busyBlocks: count, nextBusy: next });
  } catch (e) {
    console.error("calendar save failed", e);
    return Response.json({ error: "save_failed" }, { status: 500 });
  }
}
