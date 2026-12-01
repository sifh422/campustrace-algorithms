# CampusTrace — Algorithms Edition

**Smart Lost & Found Matching System** for Rayat Bahra University. This edition is the project for **UCS26M3001 — Introduction to Analysis of Algorithms**.

**Harish Kumar** (24011010100) · B.Tech CSE, Section Silver · Department of Computer Science & Engineering, Rayat Bahra University
**Guide:** Ghanshyam Madhusudan Chavan, Dept. of CSE

📑 [Presentation](docs/CampusTrace_Algorithms_Presentation.pptx) · 📄 [Project synopsis](docs/CampusTrace_Synopsis.docx) · 📊 [Benchmark results](docs/benchmark.md)

---

## What it does
A student who loses something reports it with photos and a GPS pin. Someone who finds an item lists it. CampusTrace **matches** the two automatically, scoring each pair out of 100, and the lost & found desk hands the item back only to the verified owner (secret detail + pickup code + ID).

## Algorithms used

| Algorithm | Technique | Time | Used for | File |
|---|---|---|---|---|
| Edit distance (Levenshtein) | Dynamic programming | O(m·n) | Typo-tolerant word / brand / colour matching | `lib/algorithms.js` |
| Token overlap / Jaccard | Hashing | O(a + b) | Shared words between two descriptions | `lib/algorithms.js` |
| Haversine distance | Trigonometry | O(1) | Metres between two GPS pins (also in SQL) | `lib/algorithms.js`, `lib/matching.js` |
| Top-K (min-heap) | Priority queue | O(n log k) | Keep the 10 best candidates per report | `lib/algorithms.js` |
| Merge sort | Divide & conquer | O(n log n) | Sort category buckets by date | `lib/algorithms.js` |
| Binary search | Divide & conquer | O(log n) | Jump to the date window | `lib/algorithms.js` |
| Category hashing + indexes | Hashing / B-tree | O(1) / O(log n) | Compare only same-category items | `bench/benchmark.js`, `db/schema.sql` |
| Fake-claim rules | Rule-based sum | O(r) | 10-rule risk score for every claim | `lib/fraud.js` |

The app also has an **Algorithms** page (`/#/algorithms`). It lists these algorithms, draws a live edit-distance DP table, and shows the benchmark below.

## Measured performance

`npm run bench` compares naive all-pairs matching with the indexed version (category hash + sorted buckets + binary search + Top-K heap):

| n lost = n found | Naive O(n²) | Indexed | Speed-up |
|---|---|---|---|
| 1 000 | 1 365 ms | 84 ms | ×16 |
| 2 000 | 6 143 ms | 255 ms | ×24 |
| 4 000 | 27 130 ms | 1 418 ms | ×19 |

The pairs compared in both versions grow about 4× each time n doubles, so both are still Θ(n²). Indexing divides the constant by about 66 (15 categories × the date window). Full results: [`docs/benchmark.md`](docs/benchmark.md).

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
| Algorithms | http://localhost:3000/#/algorithms | after sign-in | |

## Project structure
```
lib/algorithms.js   all algorithms with complexity notes
lib/matching.js     matching engine (SQL pre-filter → scoring → Top-K)
lib/fraud.js        fake-claim risk rules
bench/benchmark.js  empirical complexity analysis
server.js           Express REST API
db/schema.sql       15 tables, triggers, views, indexes
public/             frontend (HTML, CSS, JavaScript, Leaflet map)
docs/               presentation, synopsis, benchmark results, screenshots
```
