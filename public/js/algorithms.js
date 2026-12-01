/* CampusTrace — Algorithms page (Introduction to Analysis of Algorithms) */
'use strict';

const ALGOS = [
  ['Edit distance (Levenshtein)', 'Dynamic programming', 'O(m·n)', 'O(min(m,n))', 'Typo-tolerant matching of words, colours and brands (“samsng” ≈ “samsung”)'],
  ['Hash-set token overlap / Jaccard', 'Hashing', 'O(a + b)', 'O(a + b)', 'Finding words shared by a lost and a found description'],
  ['Haversine distance', 'Mathematical (trigonometric)', 'O(1)', 'O(1)', 'Metres between two GPS pins — also computed inside SQL'],
  ['Top-K with a min-heap', 'Heap / priority queue', 'O(n log k)', 'O(k)', 'Keeping only the 10 best candidates for every report'],
  ['Merge sort', 'Divide and conquer', 'O(n log n)', 'O(n)', 'Sorting each category bucket by date before searching'],
  ['Binary search (lower bound)', 'Divide and conquer', 'O(log n)', 'O(1)', 'Jumping to the start of the date window in a sorted bucket'],
  ['Category hashing + B-tree indexes', 'Hashing / indexing', 'O(1) / O(log n) lookup', 'O(n)', 'Comparing a report only with items of the same category'],
  ['Fake-claim risk rules', 'Rule-based (greedy sum)', 'O(r)', 'O(r)', 'Adding the points of the r = 10 risk rules for each claim'],
];

async function pageAlgorithms(v) {
  const bench = await api('/algorithms/benchmark');
  const rows = bench.rows || [];
  const maxMs = Math.max(1, ...rows.map(r => r.naive_ms));
  v.innerHTML = `
    <div class="page-head"><div><div class="eyebrow">${icon('binary', 'sm')}Introduction to Analysis of Algorithms · UCS26M3001</div>
      <h1>Algorithms behind CampusTrace</h1>
      <p>Every match, distance and ranking in the app is produced by one of these algorithms. Complexities are for the worst case.</p></div></div>

    <div class="card"><div class="card-head"><h3>${icon('workflow', 'sm')}Matching pipeline for one new report</h3></div>
      <div class="card-pad"><div class="grid-2" style="grid-template-columns:repeat(4,minmax(0,1fr))">
        ${[['1', 'Filter', 'SQL uses indexes on status, category and date to fetch only open items in the ±45-day window'], ['2', 'Score', 'For each candidate: category, haversine distance, date gap and fuzzy keyword overlap'], ['3', 'Rank', 'A size-10 min-heap keeps the best candidates in O(n log 10)'], ['4', 'Notify', 'Pairs scoring 55+ are saved and the owner is notified']].map(([n, h, d]) => `
          <div style="background:var(--surface-2);border:1px solid var(--line);border-radius:12px;padding:14px"><div class="mono" style="font-size:22px;font-weight:600;color:var(--brand)">${n}</div><b>${h}</b><p class="muted small" style="margin-top:4px">${d}</p></div>`).join('')}
      </div></div></div>

    <div class="card" style="margin-top:16px"><div class="card-head"><h3>${icon('table-2', 'sm')}Algorithms and their complexity</h3></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Algorithm</th><th>Technique</th><th>Time</th><th>Space</th><th>Used for</th></tr></thead><tbody>
      ${ALGOS.map(([n, t, ti, sp, u]) => `<tr><td><b style="font-weight:600">${esc(n)}</b></td><td class="muted">${esc(t)}</td><td class="mono">${esc(ti)}</td><td class="mono">${esc(sp)}</td><td class="small">${esc(u)}</td></tr>`).join('')}
      </tbody></table></div></div>

    <div class="grid-2" style="margin-top:16px;align-items:start">
      <div class="card"><div class="card-head"><h3>${icon('grid-3x3', 'sm')}Try it: edit distance DP table</h3></div>
        <form class="card-pad row wrap" id="edf" style="border-bottom:1px solid var(--line)">
          <input class="input" name="a" value="samsung" maxlength="14" style="flex:1;min-width:120px">
          <input class="input" name="b" value="samsng" maxlength="14" style="flex:1;min-width:120px">
          <button class="btn primary">Compute</button></form>
        <div class="card-pad" id="edout"></div></div>
      <div class="card"><div class="card-head"><h3>${icon('chart-column', 'sm')}Measured: naive O(n²) vs indexed matching</h3>
          <div class="legend"><span><i style="background:var(--lost)"></i>Naive all-pairs</span><span><i style="background:var(--found)"></i>Indexed (CampusTrace)</span></div></div>
        <div class="card-pad stack" style="gap:12px">
          ${rows.map(r => `<div><div class="row between small"><b>n = ${r.n}</b><span class="mono muted">${r.naive_ms} ms → ${r.indexed_ms} ms · ×${r.speedup}</span></div>
            <div class="bar" style="height:10px;margin-top:5px"><i style="width:${(r.naive_ms / maxMs) * 100}%;background:var(--lost)"></i></div>
            <div class="bar" style="height:10px;margin-top:3px"><i style="width:${Math.max(0.5, (r.indexed_ms / maxMs) * 100)}%;background:var(--found)"></i></div></div>`).join('') || '<p class="muted">Run <span class="mono">npm run bench</span> to generate results.</p>'}
          <p class="muted small">Pairs compared still grow ≈ 4× when n doubles, so both are Θ(n²) — indexing divides the constant by ≈ 66 (15 categories × date window). Measured on ${esc(bench.node || '')}.</p>
        </div></div>
    </div>`;

  const run = async () => {
    const fd = Object.fromEntries(new FormData($('#edf')));
    try {
      const r = await api('/algorithms/edit-distance', { body: fd });
      const cell = (val, i, j) => {
        const last = i === r.a.length && j === r.b.length;
        return `<td style="text-align:center;padding:4px 6px;${last ? 'background:var(--brand);color:var(--brand-ink);font-weight:700' : i === 0 || j === 0 ? 'color:var(--muted)' : ''}">${val}</td>`;
      };
      $('#edout').innerHTML = `<p style="margin-bottom:10px">Distance between <b class="mono">${esc(r.a)}</b> and <b class="mono">${esc(r.b)}</b> = <b style="font-size:20px">${r.distance}</b>
          <span class="muted small">· ${(r.a.length + 1) * (r.b.length + 1)} cells filled in ${r.us.toFixed(1)} µs</span></p>
        <div class="table-wrap"><table class="mono" style="border-collapse:collapse;font-size:12px"><tr><td></td><td></td>${[...r.b].map(ch => `<th style="padding:4px 6px">${esc(ch)}</th>`).join('')}</tr>
        ${r.table.map((row, i) => `<tr><th style="padding:4px 6px">${i ? esc(r.a[i - 1]) : ''}</th>${row.map((val, j) => cell(val, i, j)).join('')}</tr>`).join('')}</table></div>
        <p class="muted small" style="margin-top:10px">dp[i][j] = min(dp[i−1][j] + 1, dp[i][j−1] + 1, dp[i−1][j−1] + cost) — CampusTrace treats distance ≤ 1 as the same word.</p>`;
    } catch (e) { toast(e.message, true); }
  };
  $('#edf').onsubmit = e => { e.preventDefault(); run(); };
  run();
}
