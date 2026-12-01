| n (lost = found) | Naive O(n²) | Indexed | Speed-up | Pairs compared (naive → indexed) |
|---|---|---|---|---|
| 250 | 158.1 ms | 7.6 ms | ×20.9 | 62,500 → 921 |
| 500 | 404.5 ms | 27.2 ms | ×14.9 | 250,000 → 3,866 |
| 1000 | 1365.2 ms | 84.4 ms | ×16.2 | 1,000,000 → 14,929 |
| 2000 | 6143.2 ms | 254.7 ms | ×24.1 | 4,000,000 → 60,372 |
| 4000 | 27129.5 ms | 1418.4 ms | ×19.1 | 16,000,000 → 243,182 |

| Algorithm | Complexity | Time per operation |
|---|---|---|
| Edit distance (10-letter words) | O(m·n) | 5.109 µs |
| Haversine distance | O(1) | 0.114 µs |
| Binary search in 100 000 sorted values | O(log n) | 0.287 µs |
| Top-10 of 100 000 values (min-heap) | O(n log k) | 7903.96 µs |
| Merge sort of 100 000 values | O(n log n) | 107424.4 µs |
