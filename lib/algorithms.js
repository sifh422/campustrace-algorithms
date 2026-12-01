// ---------------------------------------------------------------------------
// Algorithms used by CampusTrace, each with its time / space complexity.
// (Introduction to Analysis of Algorithms — UCS26M3001)
// ---------------------------------------------------------------------------

/**
 * Levenshtein edit distance — Dynamic Programming.
 * dp[i][j] = min(dp[i-1][j] + 1, dp[i][j-1] + 1, dp[i-1][j-1] + (a[i] != b[j]))
 * Time  O(m · n)   Space O(min(m, n))  (two rolling rows)
 * `limit` lets the caller stop early once every cell in a row exceeds it.
 */
function editDistance(a, b, limit = Infinity) {
  if (a === b) return 0;
  if (a.length < b.length) [a, b] = [b, a];          // keep the shorter string in the row
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  let cur = new Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > limit) return limit + 1;             // early termination
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

/** Full DP table, used only by the Algorithms page to visualise the recurrence. */
function editDistanceTable(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp;
}

/** Tokeniser: lower-case words of length ≥ 3, minus stop words. Time O(L) for L characters. */
const STOP = new Set(('the and with for from has have was are this that its near inside some very like one two small big new old '
  + 'item lost found colour color left kept back front side cover my our your got').split(' '));
function tokens(...texts) {
  return new Set(texts.join(' ').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(t => t.length >= 3 && !STOP.has(t)));
}

/**
 * Fuzzy token overlap — Hashing + DP.
 * Exact matches are found with a hash set in O(1) each; the remaining tokens are compared with
 * edit distance ≤ 1 (typos like "samsng" ↔ "samsung"), only against tokens of similar length.
 * Time O(|A| + |B|) for exact, plus O(|A'| · |B'| · w²) for the few unmatched tokens (w = word length).
 */
function fuzzyOverlap(A, B) {
  const exact = [], fuzzy = [];
  const restB = [];
  for (const t of B) if (!A.has(t)) restB.push(t);
  for (const t of A) {
    if (B.has(t)) { exact.push(t); continue; }
    if (t.length < 5) continue;                        // short words: typos are too ambiguous
    const hit = restB.find(u => Math.abs(u.length - t.length) <= 1 && editDistance(t, u, 1) <= 1);
    if (hit) fuzzy.push(`${t}≈${hit}`);
  }
  return { exact, fuzzy };
}

/** Jaccard similarity |A ∩ B| / |A ∪ B| using hash sets. Time O(|A| + |B|). */
function jaccard(A, B) {
  if (!A.size && !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Great-circle distance in metres — haversine formula. Time O(1). */
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Binary min-heap. push / pop O(log n), peek O(1). */
class MinHeap {
  constructor(key = x => x) { this.a = []; this.key = key; }
  get size() { return this.a.length; }
  peek() { return this.a[0]; }
  push(v) {
    const a = this.a; a.push(v);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.key(a[p]) <= this.key(a[i])) break;
      [a[p], a[i]] = [a[i], a[p]]; i = p;
    }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && this.key(a[l]) < this.key(a[m])) m = l;
        if (r < a.length && this.key(a[r]) < this.key(a[m])) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

/** Top-K largest by key with a size-K min-heap. Time O(n log k), Space O(k). */
function topK(items, k, key) {
  const h = new MinHeap(key);
  for (const it of items) {
    if (h.size < k) h.push(it);
    else if (key(it) > key(h.peek())) { h.pop(); h.push(it); }
  }
  const out = [];
  while (h.size) out.push(h.pop());
  return out.reverse();                                // highest first
}

/** Stable merge sort. Time O(n log n), Space O(n). */
function mergeSort(arr, cmp = (x, y) => x - y) {
  if (arr.length <= 1) return arr.slice();
  const mid = arr.length >> 1;
  const L = mergeSort(arr.slice(0, mid), cmp), R = mergeSort(arr.slice(mid), cmp);
  const out = [];
  let i = 0, j = 0;
  while (i < L.length && j < R.length) out.push(cmp(L[i], R[j]) <= 0 ? L[i++] : R[j++]);
  while (i < L.length) out.push(L[i++]);
  while (j < R.length) out.push(R[j++]);
  return out;
}

/** First index whose key ≥ target in a sorted array (lower bound). Time O(log n). */
function lowerBound(arr, target, key = x => x) {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (key(arr[mid]) < target) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Spatial grid hashing: map a point to a cell of `size` metres. Neighbour lookup O(1). */
function gridCell(lat, lng, size = 150) {
  const y = Math.floor((lat * 111320) / size);
  const x = Math.floor((lng * 111320 * Math.cos(lat * Math.PI / 180)) / size);
  return `${x}:${y}`;
}

module.exports = { editDistance, editDistanceTable, tokens, fuzzyOverlap, jaccard, haversine, MinHeap, topK, mergeSort, lowerBound, gridCell };
