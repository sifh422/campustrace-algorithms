// ---------------------------------------------------------------------------
// Features built on lib/algorithms.js — each one is used by a real screen:
//   rankSearch      → typo-tolerant search on Found / Lost items        (hashing + edit distance + merge sort)
//   Trie            → search-box autocomplete                           (trie + top-K min-heap)
//   didYouMean      → "Did you mean …" when a word is misspelt         (edit distance with early stop)
//   similarReports  → duplicate-report warning before submitting       (Jaccard + fuzzy overlap)
//   proofMatch      → claim review: proof vs finder's secret detail     (fuzzy overlap)
//   nearest         → nearest hand-in desk / "nearest to me" sorting    (haversine + top-K / merge sort)
//   hotspots        → lost-item hotspots on the campus map             (spatial grid hashing)
// ---------------------------------------------------------------------------
const A = require('./algorithms');

const itemText = it => [it.title, it.description, it.brand, it.color, it.category, it.location, it.building].filter(Boolean).join(' ');

/**
 * Relevance of one item for a query, per query word:
 *   exact word 3 · prefix of a word 2 · one typo (≤ 1 edit, ≥ 4 letters) 1.5 · two typos (≥ 7 letters) 1
 *   + 1 bonus when the word is in the title, + 5 for an exact reference code.
 * Exact lookups use a hash set: O(1). Typo checks run edit distance only on words of similar length.
 * Time per item O(q · w · L²) worst case (q query words, w item words, L word length) — small in practice.
 */
function relevance(qTokens, item) {
  const words = A.tokens(itemText(item));
  const title = A.tokens(item.title || '');
  const list = [...words];
  let score = 0, hits = 0;
  for (const q of qTokens) {
    let s = 0;
    if (words.has(q)) s = 3;
    else if (q.length >= 3 && list.some(w => w.startsWith(q))) s = 2;
    else if (q.length >= 4) {
      const lim = q.length >= 7 ? 2 : 1;
      const best = list.reduce((m, w) => (Math.abs(w.length - q.length) <= lim ? Math.min(m, A.editDistance(q, w, lim)) : m), lim + 1);
      if (best <= lim) s = best === 1 ? 1.5 : 1;
    }
    if (s) { hits++; if (title.has(q) || [...title].some(t => t.startsWith(q))) s += 1; }
    score += s;
  }
  return { score, hits };
}

/** Ranks rows for a query. Items must match at least half of the query words. Sorted by merge sort: O(n log n). */
function rankSearch(query, rows) {
  const raw = String(query || '').trim();
  const code = raw.toUpperCase();
  const qTokens = [...A.tokens(raw)];
  const scored = [];
  for (const r of rows) {
    if (r.ref_code && r.ref_code.toUpperCase() === code) { scored.push({ ...r, relevance: 100 }); continue; }
    if (!qTokens.length) continue;
    const { score, hits } = relevance(qTokens, r);
    if (hits >= Math.ceil(qTokens.length / 2)) scored.push({ ...r, relevance: +score.toFixed(1) });
  }
  return A.mergeSort(scored, (a, b) => b.relevance - a.relevance || String(b.created_at).localeCompare(String(a.created_at)));
}

/** Prefix tree for autocomplete. insert O(L); suggest O(p + m log k) for m words under the prefix. */
class Trie {
  constructor() { this.root = { c: new Map(), w: 0, word: null }; this.size = 0; }
  insert(word, weight = 1) {
    let n = this.root;
    for (const ch of word) { if (!n.c.has(ch)) n.c.set(ch, { c: new Map(), w: 0, word: null }); n = n.c.get(ch); }
    if (!n.word) this.size++;
    n.word = word; n.w += weight;
  }
  suggest(prefix, k = 6) {
    let n = this.root;
    for (const ch of prefix) { n = n.c.get(ch); if (!n) return []; }
    const found = [];
    const stack = [n];
    while (stack.length) { const x = stack.pop(); if (x.word) found.push(x); for (const ch of x.c.values()) stack.push(ch); }
    return A.topK(found, k, x => x.w).map(x => x.word);
  }
  has(word) { let n = this.root; for (const ch of word) { n = n.c.get(ch); if (!n) return false; } return !!n.word; }
  words() { const out = []; const st = [this.root]; while (st.length) { const x = st.pop(); if (x.word) out.push(x); for (const c of x.c.values()) st.push(c); } return out; }
}

/** Builds the vocabulary trie from open items (titles weigh more than descriptions). */
function buildTrie(rows) {
  const t = new Trie();
  for (const r of rows) {
    for (const w of A.tokens(r.title || '', r.brand || '')) t.insert(w, 3);
    for (const w of A.tokens(r.description || '', r.color || '', r.category || '', r.location || '')) t.insert(w, 1);
  }
  return t;
}

/** "Did you mean": replaces each unknown word with the closest vocabulary word (edit distance ≤ 2). */
function didYouMean(query, trie) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  let changed = false;
  const vocab = trie.words();
  const out = words.map(w => {
    if (w.length < 4 || trie.has(w)) return w;
    const lim = w.length >= 7 ? 2 : 1;
    let best = null, bestD = lim + 1;
    for (const v of vocab) {
      if (Math.abs(v.word.length - w.length) > lim) continue;
      const d = A.editDistance(w, v.word, lim);
      if (d < bestD || (d === bestD && best && v.w > best.w)) { bestD = d; best = v; }
    }
    if (best && bestD <= lim) { changed = true; return best.word; }
    return w;
  });
  return changed ? out.join(' ') : null;
}

/** Similarity of two reports in [0, 1]: fuzzy Jaccard on words + colour/brand bonus. */
function reportSimilarity(a, b) {
  const A1 = A.tokens(a.title || '', a.description || ''), B1 = A.tokens(b.title || '', b.description || '');
  const { exact, fuzzy } = A.fuzzyOverlap(A1, B1);
  const inter = exact.length + fuzzy.length;
  const union = A1.size + B1.size - inter;
  let s = union ? inter / union : 0;
  const same = (x, y) => x && y && (x.toLowerCase() === y.toLowerCase() || A.editDistance(x.toLowerCase(), y.toLowerCase(), 1) <= 1);
  if (same(a.color, b.color)) s += 0.1;
  if (same(a.brand, b.brand)) s += 0.15;
  return Math.min(1, s);
}

/** Possible duplicates of a new report among existing ones, best first (min-heap top-K). */
function similarReports(draft, existing, threshold = 0.45, k = 3) {
  const scored = existing.map(e => ({ ...e, similarity: +reportSimilarity(draft, e).toFixed(2) })).filter(e => e.similarity >= threshold);
  return A.topK(scored, k, x => x.similarity);
}

/** How much of the finder's secret detail the claimant's proof covers (exact or one-typo words). */
function proofMatch(proof, secret) {
  const S = A.tokens(secret || ''), P = A.tokens(proof || '');
  if (!S.size) return null;
  const { exact, fuzzy } = A.fuzzyOverlap(S, P);
  return { percent: Math.round(((exact.length + fuzzy.length) / S.size) * 100), words: [...exact, ...fuzzy.map(f => f.split('≈')[0])], total: S.size };
}

/** The k nearest points to (lat, lng) by haversine distance. O(n log k). */
function nearest(lat, lng, points, k = 3) {
  const withD = points.filter(p => p.latitude != null).map(p => ({ ...p, distance_m: Math.round(A.haversine(lat, lng, p.latitude, p.longitude)) }));
  return A.topK(withD, k, x => -x.distance_m);
}

/** Sorts rows by distance from (lat, lng) with merge sort. O(n log n). */
function sortByDistance(lat, lng, rows) {
  const withD = rows.map(r => ({ ...r, distance_m: r.latitude != null ? Math.round(A.haversine(lat, lng, r.latitude, r.longitude)) : null }));
  return A.mergeSort(withD, (a, b) => (a.distance_m ?? 1e12) - (b.distance_m ?? 1e12));
}

/**
 * Hotspots: hash every report into a grid cell of `size` metres, then merge each cell with its
 * 8 neighbours so a cluster on a cell border is not split. O(n) hashing + O(cells) merging.
 */
function hotspots(points, size = 120, minCount = 3) {
  const cells = new Map();
  for (const p of points) {
    if (p.latitude == null) continue;
    const y = Math.floor((p.latitude * 111320) / size);
    const x = Math.floor((p.longitude * 111320 * Math.cos(p.latitude * Math.PI / 180)) / size);
    const key = `${x}:${y}`;
    if (!cells.has(key)) cells.set(key, { x, y, pts: [] });
    cells.get(key).pts.push(p);
  }
  const out = [];
  for (const c of cells.values()) {
    const group = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const n = cells.get(`${c.x + dx}:${c.y + dy}`); if (n) group.push(...n.pts); }
    // keep a cell only if it is the densest in its neighbourhood (local maximum) to avoid duplicates
    const isPeak = [...Array(9).keys()].every(i => { const n = cells.get(`${c.x + (i % 3) - 1}:${c.y + Math.floor(i / 3) - 1}`); return !n || n.pts.length <= c.pts.length; });
    if (group.length >= minCount && isPeak) {
      const lat = group.reduce((s, p) => s + p.latitude, 0) / group.length, lng = group.reduce((s, p) => s + p.longitude, 0) / group.length;
      const cats = new Map(); group.forEach(p => cats.set(p.category, (cats.get(p.category) || 0) + 1));
      out.push({ latitude: +lat.toFixed(6), longitude: +lng.toFixed(6), count: group.length, lost: group.filter(p => p.kind === 'lost').length, top_category: A.topK([...cats], 1, e => e[1])[0]?.[0] || '' });
    }
  }
  return A.mergeSort(out, (a, b) => b.count - a.count);
}

module.exports = { rankSearch, Trie, buildTrie, didYouMean, reportSimilarity, similarReports, proofMatch, nearest, sortByDistance, hotspots };
