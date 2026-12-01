// Correctness tests for lib/algorithms.js — each algorithm is checked against a known answer
// or a simple brute-force version on random inputs.   Run: npm test
const A = require('../lib/algorithms');
let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); };

let seed = 99;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const randWord = () => Array.from({ length: 1 + Math.floor(rnd() * 8) }, () => 'abcde'[Math.floor(rnd() * 5)]).join('');
const randArr = n => Array.from({ length: n }, () => Math.floor(rnd() * 1000));

// edit distance
check('edit distance: kitten → sitting = 3', A.editDistance('kitten', 'sitting') === 3);
check('edit distance: samsung → samsng = 1', A.editDistance('samsung', 'samsng') === 1);
check('edit distance: empty string → abc = 3', A.editDistance('', 'abc') === 3);
let okEd = true;
for (let i = 0; i < 500; i++) { const a = randWord(), b = randWord(); const t = A.editDistanceTable(a, b); if (A.editDistance(a, b) !== t[a.length][b.length]) okEd = false; }
check('edit distance: 2-row version = full DP table on 500 random pairs', okEd);
let okEarly = true;
for (let i = 0; i < 500; i++) { const a = randWord(), b = randWord(); const d = A.editDistance(a, b); if ((A.editDistance(a, b, 1) <= 1) !== (d <= 1)) okEarly = false; }
check('edit distance: early termination gives the same ≤ 1 answer', okEarly);

// hashing / jaccard / fuzzy
check('jaccard {a,b,c} vs {b,c,d} = 0.5', A.jaccard(new Set(['a', 'b', 'c']), new Set(['b', 'c', 'd'])) === 0.5);
const fz = A.fuzzyOverlap(A.tokens('black samsung phone'), A.tokens('blak samsng phone charger'));
check('fuzzy overlap finds exact "phone" and typo "samsung≈samsng"', fz.exact.includes('phone') && fz.fuzzy.includes('samsung≈samsng'));

// haversine
const d = A.haversine(30.781156, 76.617657, 30.774985, 76.619988);
check(`haversine: campus centre → hospital ≈ 721 m (got ${Math.round(d)})`, Math.abs(d - 721) < 5);
check('haversine: same point = 0', A.haversine(30.78, 76.61, 30.78, 76.61) === 0);

// sorting
let okSort = true, okStable = true;
for (let i = 0; i < 200; i++) { const a = randArr(Math.floor(rnd() * 300)); if (JSON.stringify(A.mergeSort(a)) !== JSON.stringify([...a].sort((x, y) => x - y))) okSort = false; }
const recs = randArr(300).map((k, i) => ({ k: k % 10, i }));
const ms = A.mergeSort(recs, (x, y) => x.k - y.k);
for (let i = 1; i < ms.length; i++) if (ms[i - 1].k === ms[i].k && ms[i - 1].i > ms[i].i) okStable = false;
check('merge sort = built-in sort on 200 random arrays', okSort);
check('merge sort is stable', okStable);

// binary search
let okBs = true;
for (let i = 0; i < 300; i++) { const a = randArr(200).sort((x, y) => x - y), t = Math.floor(rnd() * 1000); const lin = a.findIndex(x => x >= t); if (A.lowerBound(a, t) !== (lin === -1 ? a.length : lin)) okBs = false; }
check('binary search lower bound = linear scan on 300 random cases', okBs);

// heap / top-k
let okTop = true;
for (let i = 0; i < 200; i++) { const a = randArr(500), k = 1 + Math.floor(rnd() * 20); if (JSON.stringify(A.topK(a, k, x => x)) !== JSON.stringify([...a].sort((x, y) => y - x).slice(0, k))) okTop = false; }
check('top-K with min-heap = sort-and-slice on 200 random arrays', okTop);
const h = new A.MinHeap(); randArr(100).forEach(x => h.push(x)); const popped = []; while (h.size) popped.push(h.pop());
check('min-heap pops in non-decreasing order', popped.every((x, i) => i === 0 || popped[i - 1] <= x));

// grid hashing
check('grid hashing: points 10 m apart share a cell', A.gridCell(30.7811, 76.6176) === A.gridCell(30.78115, 76.61765));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
