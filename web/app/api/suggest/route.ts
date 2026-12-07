// GET /api/suggest?q=zolo -> up to 6 medication suggestions as you type (prefix + typo tolerance, searched in the app).
// Nothing typed is saved.
import { NextRequest } from "next/server";
import meds from "@/db/seed/medications.json";
import { score } from "@/lib/fuzzy";

type Med = { id: string; name: string; brands: string[]; kind: string };

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 40);
  if (q.length < 2) return Response.json({ suggestions: [] });
  const found = (meds as Med[])
    .map((m) => ({ m, s: score(q, [m.name, ...m.brands].join(" ")) }))
    .filter((x) => x.s >= 0.3)
    .sort((a, b) => b.s - a.s || a.m.name.localeCompare(b.m.name))
    .slice(0, 6)
    .map((x) => x.m);
  return Response.json({ suggestions: found.map((m) => ({ id: m.id, label: m.name, detail: `${m.brands.join(", ")} · ${m.kind}` })) });
}
