# CampusTrace — Algorithms Edition

**Smart Lost & Found Matching System** for Rayat Bahra University. This edition is the project for **UCS26M3001 — Introduction to Analysis of Algorithms**.

**Harish Kumar** (24011010100) · B.Tech CSE, Section Silver · Department of Computer Science & Engineering, Rayat Bahra University
**Guide:** Ghanshyam Madhusudan Chavan, Dept. of CSE

📑 [Presentation](docs/CampusTrace_Algorithms_Presentation.pptx) · 📄 [Project synopsis](docs/CampusTrace_Synopsis.docx) · 📊 [Benchmark](docs/benchmark.md)

---

## What it does
A student who loses something reports it with photos and a GPS pin. Someone who finds an item lists it. CampusTrace matches the two automatically, and the lost & found desk hands the item back only to the verified owner.

## Where the algorithms do real work in the app

| Problem a student or staff member faces | What CampusTrace does | Algorithm | Time |
|---|---|---|---|
| Searching “samsng walet” finds nothing | **Smart search**: typo-tolerant results, best match first, “Did you mean *samsung wallet*?” | Edit distance (DP) + hash sets, merge sort | O(n·q·L²), O(n log n) |
| Not sure how to spell an item | **Autocomplete** while typing | Trie + Top-K min-heap | O(p + m log k) |
| A lost report must find its found item | **Matching engine** scores every candidate out of 100 and keeps the 10 best | Haversine, fuzzy keyword overlap, Top-K heap | O(c log k) |
| The same item gets reported twice | **Duplicate warning** before saving (“You may have reported this already — 92% similar”) | Fuzzy Jaccard similarity | O(n·w) |
| Someone claims an item that isn’t theirs | **Secret-detail match %** shown to staff, plus risk rule R11 when the proof doesn’t match | Fuzzy token overlap (edit distance) | O(s·p·L²) |
| A finder doesn’t know where to hand an item in | **Nearest desk** suggested and pre-selected on the form | Haversine + Top-K | O(d log k) |
| “Is anything lost near me?” | **Nearest to me** sort on the Found / Lost lists | Haversine + merge sort | O(n log n) |
| Where should the university put a new desk? | **Hotspots** on the campus map and admin overview | Spatial grid hashing | O(n) |

All algorithms are written from scratch in [`lib/algorithms.js`](lib/algorithms.js) and used by [`lib/search.js`](lib/search.js), [`lib/matching.js`](lib/matching.js) and [`lib/fraud.js`](lib/fraud.js).

## Measured performance
`npm run bench` compares naive all-pairs matching with the indexed version (hash by category + merge-sorted buckets + binary search on the date window + Top-K heap):

| n lost = n found | Naive O(n²) | Indexed | Speed-up |
|---|---|---|---|
| 1 000 | 1 365 ms | 84 ms | ×16 |
| 2 000 | 6 143 ms | 255 ms | ×24 |
| 4 000 | 27 130 ms | 1 418 ms | ×19 |

Both are still Θ(n²): the number of pairs compared grows about 4× each time n doubles. Indexing cuts the constant by about 66 (15 categories × the date window).

## Tests

| Command | What it checks | Result |
|---|---|---|
| `npm test` | Every algorithm vs. known answers and brute force on random inputs | 15 / 15 |
| `npm run test:features` | Smart search, did-you-mean, autocomplete, nearest, duplicates, proof match, hotspots (app must be running) | 16 / 16 |

---

## Run it
Needs Node.js 22.13 or newer.

```powershell
npm install
npm run setup
npm start
```

| | URL | Email | Password |
|---|---|---|---|
| Student | http://localhost:3000/#/login | `harish@student.campustrace` | `Harish@123` |
| Admin | http://localhost:3000/#/admin-login | `harish@admin.campustrace` | `Harish@123` |

## Project structure
```
lib/algorithms.js   edit distance, Jaccard, haversine, min-heap / Top-K, merge sort, binary search, grid hashing
lib/search.js       smart search, trie autocomplete, did-you-mean, duplicates, proof match, nearest, hotspots
lib/matching.js     matching engine (SQL pre-filter → scoring → Top-K)
lib/fraud.js        fake-claim risk rules (R1–R11)
bench/              benchmark and tests
server.js           Express REST API
db/schema.sql       15 tables, triggers, views, indexes
public/             frontend (HTML, CSS, JavaScript, Leaflet map)
docs/               presentation, synopsis, benchmark, screenshots
```
