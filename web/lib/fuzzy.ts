// lib/fuzzy.ts: small typo-tolerant search with no outside service (replaces Typesense for short lists).
// Trigram similarity, the same idea as Postgres pg_trgm: "zolfot" still finds "Zoloft".

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

function grams(word: string) {
  const w = `  ${word} `;
  const out = new Set<string>();
  for (let i = 0; i < w.length - 2; i++) out.add(w.slice(i, i + 3));
  return out;
}

// 0..1, how alike two words are
export function similarity(a: string, b: string) {
  const ga = grams(a), gb = grams(b);
  let shared = 0;
  for (const g of ga) if (gb.has(g)) shared++;
  return shared / (ga.size + gb.size - shared || 1);
}

// Optimal string alignment distance (counts a swap of two neighbours as one edit)
function editDistance(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// Score one document's text against a query: prefix matches count most, then close spellings.
export function score(query: string, text: string) {
  const qWords = norm(query).split(" ").filter(Boolean);
  const tWords = norm(text).split(" ").filter(Boolean);
  if (!qWords.length || !tWords.length) return 0;
  let total = 0;
  for (const q of qWords) {
    let best = 0;
    for (const t of tWords) {
      if (t === q) { best = 1; break; }
      if (q.length >= 2 && t.startsWith(q)) best = Math.max(best, 0.9);
      else {
        best = Math.max(best, similarity(q, t));
        // Swapped or missed letters ("zolfot", "wellbutin"): close by edit distance counts too
        if (q.length >= 5 && Math.abs(q.length - t.length) <= 2 && editDistance(q, t) <= 2) best = Math.max(best, 0.75);
      }
    }
    total += best;
  }
  return total / qWords.length;
}

export const normalize = norm;
