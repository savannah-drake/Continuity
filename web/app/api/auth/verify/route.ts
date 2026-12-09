// GET /api/auth/verify?token=…: the "confirm your email" link from sign-up.
import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { useToken } from "@/lib/passwords";
import { siteOrigin } from "@/lib/origin";

export async function GET(req: NextRequest) {
  const userId = await useToken(req.nextUrl.searchParams.get("token") ?? "", "verify");
  if (userId) await query(
`UPDATE users
SET email_verified_at = coalesce(email_verified_at, now())
WHERE user_id = $1`, [userId]);
  return NextResponse.redirect(`${siteOrigin(req)}/?email=${userId ? "confirmed" : "link_expired"}`);
}
