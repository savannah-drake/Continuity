// lib/support.ts: find the right help line for what someone describes. Searched in the app (lib/fuzzy.ts),
// so it keeps working with no search service. Safety rule enforced here, not left to search:
// anything crisis-related always includes 988 first.
import vetted from "../db/seed/support-resources.json";
import { score } from "./fuzzy";

export type Resource = {
  id: string; name: string; name_es: string; description: string; description_es: string;
  how: string; how_es: string; call?: string; text_to?: string; text_body?: string; web?: string;
  needs: string[]; audience: string[]; languages: string[]; available_24_7: boolean; crisis: boolean; priority: number;
  keywords?: string;
};

const ALL = vetted as unknown as Resource[];
function byPriority(): Resource[] {
  return [...ALL].sort((a, b) => b.priority - a.priority);
}

const CRISIS_WORDS = /suicid|kill (my|him|her)self|want to die|end (my|it)|don'?t want to (be here|live)|can'?t go on|self[- ]?harm|cutting|hurt (my|him|her)self|overdose|too many pills|morir|matarme|hacerme daño|no quiero vivir/i;

export async function findSupport(opts: { q?: string; language?: "en" | "es"; student?: boolean; limit?: number }) {
  const q = (opts.q || "").trim();
  const limit = opts.limit ?? 4;
  const allowed = byPriority().filter((x) =>
    x.audience.includes("everyone") || x.audience.includes("lgbtq_youth") || (opts.student && x.audience.includes("emory_students")));

  let hits: Resource[];
  let topScore = 0;
  if (!q) {
    hits = allowed;
  } else {
    const text = (r: Resource) => [r.name, r.keywords ?? "", r.needs.join(" ").replace(/_/g, " "), r.description,
      opts.language === "es" ? `${r.name_es} ${r.description_es}` : ""].join(" ");
    const ranked = allowed
      .map((r) => ({ r, s: score(q, text(r)) }))
      .filter((x) => x.s >= 0.45)
      .sort((a, b) => b.s - a.s || b.r.priority - a.r.priority);
    topScore = ranked[0]?.s ?? 0;
    hits = ranked.map((x) => x.r);
  }

  // Always lead with 988 when the words suggest a crisis, or when nothing matched
  // Crisis = the words say so, or the best match is a crisis line and matched strongly
  const top = hits[0];
  const isCrisis = CRISIS_WORDS.test(q) || (!!q && topScore >= 0.8 && !!top && (top.needs?.includes("suicidal") || top.needs?.includes("self_harm")));
  if (isCrisis || hits.length === 0) {
    const nine88 = ALL.find((x) => x.id === "988")!;
    hits = [nine88, ...hits.filter((h) => h.id !== "988")];
    if (/overdose|too many pills|sobredosis/i.test(q)) {
      const er = ALL.filter((x) => x.id === "911" || x.id === "poison-control");
      hits = [...er, ...hits.filter((h) => h.id !== "911" && h.id !== "poison-control")];
    }
  }
  if (hits.length < limit && q) hits = [...hits, ...allowed.filter((r) => !hits.includes(r))]; // fill with the vetted list
  return { crisis: isCrisis, resources: hits.slice(0, limit) };
}
