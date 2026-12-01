// Empirical analysis of the matching algorithm.
//   node bench/benchmark.js            → prints a table and writes docs/benchmark.json + docs/benchmark.md
//
// Compares two ways of finding match candidates for n lost and n found reports:
//   A. Naive all-pairs       — score every (lost, found) pair                       O(n²)
//   B. Indexed (CampusTrace) — hash by category, sort each bucket by date, binary
//                              search the date window, keep Top-K with a min-heap   O(n log n + n·c·log K)
//                              (c = candidates inside the same category and date window)
// The synthetic data is generated with a fixed seed, so every run is reproducible.
const fs = require('fs');
const path = require('path');
const A = require('../lib/algorithms');

const CENTER = [30.781156, 76.617657];
const CATS = ['phone', 'wallet', 'keys', 'id card', 'laptop charger', 'earbuds', 'backpack', 'notebook', 'watch', 'spectacles', 'hoodie', 'bottle', 'calculator', 'umbrella', 'pen drive'];
const COLORS = ['black', 'blue', 'red', 'grey', 'white', 'brown', 'silver', 'green'];
const BRANDS = ['samsung', 'oneplus', 'apple', 'boat', 'casio', 'milton', 'wildcraft', 'sandisk', 'titan', 'lenovo', 'redmi', 'realme'];
const WORDS = ['cover', 'sticker', 'cracked', 'case', 'strap', 'zip', 'pocket', 'scratch', 'cable', 'leather', 'steel', 'name', 'tag', 'keychain', 'spiral'];
const DAY = 86400000, WINDOW_BEFORE = 1, WINDOW_AFTER = 45, K = 10, MIN = 45;

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];
const typo = w => (w.length > 4 && rnd() < 0.15 ? w.slice(0, 2) + w.slice(3) : w);

function makeItem(i) {
  const cat = Math.floor(rnd() * CATS.length);
  const words = [CATS[cat], pick(WORDS), pick(WORDS)].map(typo).join(' ');
  return {
    id: i, cat, color: pick(COLORS), brand: typo(pick(BRANDS)),
    date: Math.floor(rnd() * 180),                                    // day number
    lat: CENTER[0] + (rnd() - 0.5) * 0.01, lng: CENTER[1] + (rnd() - 0.5) * 0.01,
    tok: A.tokens(words),
  };
}

// same scoring as lib/matching.js, written over in-memory objects
function score(l, f) {
  const dd = f.date - l.date;
  if (dd < -WINDOW_BEFORE || dd > WINDOW_AFTER) return 0;
  const cat = l.cat === f.cat ? 35 : 0;
  const d = A.haversine(l.lat, l.lng, f.lat, f.lng);
  const loc = d <= 100 ? 20 : d <= 300 ? 12 : d <= 600 ? 8 : 0;
  const date = dd <= 1 ? 20 : dd <= 3 ? 15 : dd <= 7 ? 10 : dd <= 14 ? 6 : 2;
  let kw = 0;
  if (l.color === f.color) kw += 6;
  if (l.brand === f.brand || A.editDistance(l.brand, f.brand, 1) <= 1) kw += 6;
  const { exact, fuzzy } = A.fuzzyOverlap(l.tok, f.tok);
  kw = Math.min(20, kw + Math.min(8, exact.length * 2 + fuzzy.length * 1.5));
  if (cat === 0 && kw < 12) return 0;
  return cat + loc + date + kw;
}

function naive(lost, found) {
  let comparisons = 0, matches = 0;
  for (const l of lost) {
    const scored = [];
    for (const f of found) { comparisons++; const s = score(l, f); if (s >= MIN) scored.push({ f, s }); }
    matches += A.topK(scored, K, x => x.s).length;
  }
  return { comparisons, matches };
}

function indexed(lost, found) {
  // build: hash by category, sort each bucket by date (merge sort)  → O(n log n)
  const buckets = new Map();
  for (const f of found) { if (!buckets.has(f.cat)) buckets.set(f.cat, []); buckets.get(f.cat).push(f); }
  for (const [k, v] of buckets) buckets.set(k, A.mergeSort(v, (x, y) => x.date - y.date));
  let comparisons = 0, matches = 0;
  for (const l of lost) {
    const b = buckets.get(l.cat) || [];
    const from = A.lowerBound(b, l.date - WINDOW_BEFORE, x => x.date);   // binary search  O(log n)
    const scored = [];
    for (let i = from; i < b.length && b[i].date <= l.date + WINDOW_AFTER; i++) {
      comparisons++;
      const s = score(l, b[i]);
      if (s >= MIN) scored.push({ f: b[i], s });
    }
    matches += A.topK(scored, K, x => x.s).length;                       // min-heap  O(c log K)
  }
  return { comparisons, matches };
}

function time(fn) {
  const t = process.hrtime.bigint();
  const r = fn();
  return { ...r, ms: Number(process.hrtime.bigint() - t) / 1e6 };
}

const sizes = (process.argv[2] || '250,500,1000,2000,4000').split(',').map(Number);
const rows = [];
for (const n of sizes) {
  seed = 7 + n;
  const lost = Array.from({ length: n }, (_, i) => makeItem(i));
  const found = Array.from({ length: n }, (_, i) => makeItem(i));
  const a = time(() => naive(lost, found));
  const b = time(() => indexed(lost, found));
  rows.push({ n, naive_ms: +a.ms.toFixed(1), indexed_ms: +b.ms.toFixed(1), naive_comparisons: a.comparisons, indexed_comparisons: b.comparisons,
    speedup: +(a.ms / b.ms).toFixed(1), naive_matches: a.matches, indexed_matches: b.matches });
  console.log(`n=${String(n).padStart(5)}  naive ${a.ms.toFixed(1).padStart(9)} ms (${a.comparisons} pairs)   indexed ${b.ms.toFixed(1).padStart(8)} ms (${b.comparisons} pairs)   speed-up ×${(a.ms / b.ms).toFixed(1)}`);
}

// micro-benchmarks of the individual algorithms
function micro(label, complexity, fn, reps) {
  const t = process.hrtime.bigint();
  for (let i = 0; i < reps; i++) fn(i);
  return { label, complexity, us_per_op: +(Number(process.hrtime.bigint() - t) / 1e3 / reps).toFixed(3) };
}
const arr = Array.from({ length: 100000 }, () => Math.floor(rnd() * 1e6));
const sorted = A.mergeSort(arr);
const micros = [
  micro('Edit distance (10-letter words)', 'O(m·n)', () => A.editDistance('wildcrafts', 'wildcraft2'), 20000),
  micro('Haversine distance', 'O(1)', i => A.haversine(30.78, 76.61, 30.78 + i * 1e-7, 76.62), 200000),
  micro('Binary search in 100 000 sorted values', 'O(log n)', i => A.lowerBound(sorted, i * 7), 200000),
  micro('Top-10 of 100 000 values (min-heap)', 'O(n log k)', () => A.topK(arr, 10, x => x), 5),
  micro('Merge sort of 100 000 values', 'O(n log n)', () => A.mergeSort(arr), 3),
];

const out = { generated: new Date().toISOString(), node: process.version, k: K, window_days: [WINDOW_BEFORE, WINDOW_AFTER], rows, micros };
fs.writeFileSync(path.join(__dirname, '..', 'docs', 'benchmark.json'), JSON.stringify(out, null, 2));
const md = ['| n (lost = found) | Naive O(n²) | Indexed | Speed-up | Pairs compared (naive → indexed) |', '|---|---|---|---|---|',
  ...rows.map(r => `| ${r.n} | ${r.naive_ms} ms | ${r.indexed_ms} ms | ×${r.speedup} | ${r.naive_comparisons.toLocaleString()} → ${r.indexed_comparisons.toLocaleString()} |`),
  '', '| Algorithm | Complexity | Time per operation |', '|---|---|---|', ...micros.map(m => `| ${m.label} | ${m.complexity} | ${m.us_per_op} µs |`)];
fs.writeFileSync(path.join(__dirname, '..', 'docs', 'benchmark.md'), md.join('\n') + '\n');
console.log('\n' + md.join('\n'));
