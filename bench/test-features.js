// End-to-end tests of the algorithm-powered features through the real API.
// Start the app first (npm start), then: npm run test:features   — it adds test data, so run
// `npm run setup -- --reset` afterwards to get a clean database.
const BASE = process.env.BASE || 'http://localhost:3000';
function client() {
  let cookie = '';
  return async (p, body, method) => {
    const r = await fetch(BASE + p, { method: method || (body ? 'POST' : 'GET'), headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { s: r.status, d: await r.json().catch(() => null) };
  };
}
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  (' + x + ')' : ''}`); };
(async () => {
  const admin = client(), harish = client(), finder = client(), other = client();
  await admin('/api/auth/login', { email: 'harish@admin.campustrace', password: 'Harish@123' });
  await harish('/api/auth/login', { email: 'harish@student.campustrace', password: 'Harish@123' });
  await finder('/api/auth/register', { full_name: 'Feature Finder', email: 'ff@example.com', roll_no: 'F001', password: 'secret12' });
  await other('/api/auth/register', { full_name: 'Feature Other', email: 'fo@example.com', roll_no: 'F002', password: 'secret12' });
  const meta = (await admin('/api/meta')).d;
  const cat = n => meta.categories.find(c => c.name === n).category_id;
  const loc = meta.locations.find(l => l.name === 'Main Campus');
  const t = new Date().toISOString().slice(0, 10);
  const near = (dn, de) => ({ latitude: +(loc.latitude + dn / 111320).toFixed(6), longitude: +(loc.longitude + de / 96000).toFixed(6) });

  // a few found items close together (hotspot) and one far away
  const f1 = (await finder('/api/found', { title: 'Black Samsung Galaxy earbuds', description: 'white charging case', category_id: cat('Audio & Earphones'), location_id: loc.location_id, found_date: t, color: 'Black', brand: 'Samsung', hidden_detail: 'name sticker RK inside the lid and a scratch on the left bud', custody: 'me', ...near(10, 0) })).d;
  await finder('/api/found', { title: 'Brown leather wallet', description: 'metro card inside', category_id: cat('Wallets & Purses'), location_id: loc.location_id, found_date: t, color: 'Brown', brand: 'Woodland', hidden_detail: 'photo of a dog', custody: 'me', ...near(30, 20) });
  await finder('/api/found', { title: 'Casio scientific calculator', description: 'grey fx-991', category_id: cat('Calculators & Stationery'), location_id: loc.location_id, found_date: t, color: 'Grey', brand: 'Casio', hidden_detail: 'initials KS', custody: 'me', ...near(-20, 15) });
  await finder('/api/found', { title: 'Blue umbrella', description: 'folding umbrella', category_id: cat('Umbrellas'), location_id: loc.location_id, found_date: t, color: 'Blue', hidden_detail: 'wooden handle', custody: 'me', ...near(900, 900) });

  // 1. typo-tolerant search + relevance order
  const s1 = (await harish('/api/found?q=samsng%20earbud')).d;
  ok('search “samsng earbud” finds the Samsung earbuds first', s1[0]?.found_id === f1.found_id, `${s1.length} result(s), top relevance ${s1[0]?.relevance}`);
  const s2 = (await harish('/api/found?q=walet')).d;
  ok('search “walet” finds the wallet', s2.some(r => /wallet/i.test(r.title)));
  const s3 = (await harish('/api/found?q=xylophone')).d;
  ok('search for an unrelated word returns nothing', s3.length === 0);

  // 2. did-you-mean + autocomplete (trie)
  const dym = (await harish('/api/search/suggest?q=samsng%20walet')).d;
  ok('did-you-mean corrects “samsng walet”', dym.didYouMean === 'samsung wallet', dym.didYouMean);
  const ac = (await harish('/api/search/suggest?q=calc')).d;
  ok('autocomplete “calc” → calculator', ac.suggestions.includes('calculator'), ac.suggestions.join(', '));

  // 3. nearest-to-me sort
  const n1 = (await harish(`/api/found?sort=near&lat=${loc.latitude}&lng=${loc.longitude}`)).d;
  const ds = n1.map(r => r.distance_m);
  ok('nearest-to-me returns items sorted by distance', ds.every((d, i) => i === 0 || ds[i - 1] <= d), ds.join(' ≤ '));

  // 4. nearest desk
  const nd = (await harish(`/api/desks/nearest?lat=${loc.latitude}&lng=${loc.longitude}`)).d;
  ok('nearest desk returned with distance', nd.length >= 1 && nd[0].distance_m != null, nd[0] && `${nd[0].name} ${nd[0].distance_m} m`);

  // 5. duplicate detection
  const lostA = (await harish('/api/lost', { title: 'Black Samsung earbuds', description: 'Galaxy buds in white case', category_id: cat('Audio & Earphones'), location_id: loc.location_id, lost_date: t, color: 'Black', brand: 'Samsung' })).d;
  const dupL = (await harish('/api/reports/similar', { kind: 'lost', title: 'Samsng black earbuds', description: 'galaxy buds white case', color: 'black', brand: 'samsung' })).d;
  ok('duplicate lost report detected (own reports)', dupL.some(d => d.id === lostA.lost_id), dupL[0] && `${Math.round(dupL[0].similarity * 100)}% similar`);
  const dupF = (await other('/api/reports/similar', { kind: 'found', title: 'Samsung earbuds black', description: 'charging case white', category_id: cat('Audio & Earphones'), date: t, color: 'Black', brand: 'Samsung', ...near(15, 5) })).d;
  ok('already-listed found item detected (nearby, same category)', dupF.some(d => d.id === f1.found_id), dupF[0] && `${Math.round(dupF[0].similarity * 100)}% similar, ${dupF[0].distance_m} m`);
  const noDup = (await other('/api/reports/similar', { kind: 'found', title: 'Red water bottle', description: 'steel', category_id: cat('Bottles & Tiffins'), date: t })).d;
  ok('different item is not flagged as duplicate', noDup.length === 0);

  // 6. proof vs secret detail + fraud rule R11
  const good = (await harish('/api/claims', { found_id: f1.found_id, lost_id: lostA.lost_id, claim_description: 'My black Samsung Galaxy buds with a white case', proof_details: 'There is a sticker with RK inside the lid, left bud has a scratch' })).d;
  const bad = (await other('/api/claims', { found_id: f1.found_id, claim_description: 'these black earbuds are mine for sure', proof_details: 'they are black' })).d;
  const g = (await admin(`/api/admin/claims/${good.claim_id}`)).d, b = (await admin(`/api/admin/claims/${bad.claim_id}`)).d;
  ok('real owner: high secret-detail match', g.proof_match.percent >= 50, `${g.proof_match.percent}% (${g.proof_match.words.join(', ')})`);
  ok('fake claimant: low match and rule R11 raised', b.proof_match.percent < 20 && b.flags.some(f => f.code === 'R11'), `${b.proof_match.percent}%, risk ${b.risk_score}`);
  ok('real owner does not trigger R11', !g.flags.some(f => f.code === 'R11'));

  // 7. hotspots
  const map = (await harish('/api/map')).d;
  ok('hotspot found where 3+ reports are close together', map.hotspots.length >= 1 && map.hotspots[0].count >= 3, map.hotspots[0] && `${map.hotspots[0].count} reports`);
  const ov = (await admin('/api/admin/overview')).d;
  ok('admin overview lists GPS hotspots by nearest place', ov.hotspots.length >= 1 && ov.hotspots[0].name, ov.hotspots[0] && `${ov.hotspots[0].name}: ${ov.hotspots[0].n}`);

  // 8. old algorithm page removed
  ok('separate /api/algorithms endpoints removed', (await harish('/api/algorithms/benchmark')).s === 404);
  console.log(`\n${pass} passed, ${fail} failed`);
})().catch(e => { console.error(e); process.exit(1); });
