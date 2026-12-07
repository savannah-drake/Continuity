// lib/rateLimit.ts: simple fixed-window limits kept in Postgres, so they hold across Vercel instances.
// Needs the rate_limits table from db/v7-hardening.sql.
import { query } from "./db";

export async function allow(key: string, limit: number, windowSec: number) {
  const [row] = await query<{ hits: number }>(
`INSERT INTO rate_limits (rate_key, window_start, hits)
VALUES ($1, to_timestamp(floor(extract(epoch FROM now()) / $2) * $2), 1)
ON CONFLICT (rate_key, window_start) DO UPDATE SET hits = rate_limits.hits + 1
RETURNING hits`, [key, windowSec]);
  return (row?.hits ?? 0) <= limit;
}

export const tooMany = () => Response.json({ error: "too_many_requests" }, { status: 429 });

// Best-effort client IP (Vercel sets x-forwarded-for)
export const clientIp = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
