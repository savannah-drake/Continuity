// POST /api/alerts/test (signed in): send a test alert to this person's phones and email.
import { getSessionUserId, unauthorizedJson } from "@/lib/session";
import { runAlerts } from "@/lib/alerts";
import { allow, tooMany } from "@/lib/rateLimit";

export async function POST() {
  const userId = await getSessionUserId();
  if (!userId) return unauthorizedJson();
  if (!(await allow(`alert-test:${userId}`, 5, 3600))) return tooMany(); // 5 test alerts an hour
  return Response.json(await runAlerts(userId, { test: true }));
}
