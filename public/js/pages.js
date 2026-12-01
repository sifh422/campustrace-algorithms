/* CampusTrace — student-facing pages */
'use strict';

// ---------------- auth ----------------
async function authPage(mode) {
  let stats = null; try { stats = await api('/public/stats'); } catch { /* offline */ }
  const campusName = stats?.campus_name || 'Smart Lost & Found';
  $('#app').innerHTML = `<div class="auth">
    <section class="auth-art">
      <div class="row between wrap"><div class="brand"><img src="/img/mark.svg" alt=""><div><b>CampusTrace</b><small>${esc(campusName)}</small></div></div>
        <img src="/img/rbu-logo.png" alt="Rayat Bahra University" style="height:46px;background:#fff;padding:6px 10px;border-radius:10px"></div>
      <div class="tags-demo" aria-hidden="true">
        <div class="demo-tag t1"><span class="k">Lost report</span><b>Photos · map pin · date</b><small>${icon('map-pin', 'sm')}Pinned on the campus map</small></div>
        <div class="demo-link">${icon('sparkles', 'sm')}Automatic match</div>
        <div class="demo-tag t2"><span class="k">Found item</span><b>Handed in at the desk</b><small>${icon('shield-check', 'sm')}Owner verified before hand-over</small></div>
      </div>
      <h1>Everything lost on campus deserves <em>a way back.</em></h1>
      <p class="lead">Report it once — with photos and a map pin. CampusTrace compares every lost report with every found item, tracks who is holding it, and the lost & found desk verifies the owner before hand-over.</p>
      <div class="auth-stats">${stats ? `<div><b>${stats.returned}</b><small>items returned</small></div><div><b>${stats.in_custody}</b><small>waiting for owners</small></div><div><b>${stats.matches}</b><small>matches suggested</small></div>` : ''}</div>
      ${stats?.campus_address ? `<p class="lead" style="font-size:13px;margin-top:14px">${icon('map-pin', 'sm')} ${esc(stats.campus_address)}</p>` : ''}
    </section>
    <section class="auth-form"><div class="auth-box">
      <div class="mobile-brand brand"><img src="/img/mark.svg" alt=""><div><b>CampusTrace</b><small>${esc(campusName)}</small></div></div>
      ${mode !== 'register' ? `
        ${mode === 'admin' ? `<div class="chip info" style="margin-bottom:10px">${icon('shield-check', 'sm')}Staff & admin</div>` : ''}
        <h2>${mode === 'admin' ? 'Lost & found desk sign in' : 'Sign in'}</h2><p>${mode === 'admin' ? 'For desk staff and the administrator.' : 'Students: report and claim lost items.'}</p>
        <form id="f" class="stack">
          <label class="field"><span>Email</span><input class="input" name="email" type="email" required autocomplete="username" placeholder="you@example.com"></label>
          <label class="field"><span>Password</span><input class="input" name="password" type="password" required autocomplete="current-password" placeholder="••••••••"></label>
          <button class="btn primary lg block">Sign in</button>
          ${mode === 'admin' ? '<p class="muted" style="text-align:center">Student? <a class="link" href="#/login">Use the student sign in</a></p>'
            : '<p class="muted" style="text-align:center">New here? <a class="link" href="#/register">Create an account</a></p>'}
        </form>
        <div class="row between wrap" style="margin-top:22px;padding-top:16px;border-top:1px solid var(--line)">
          <a class="link" href="#/help">${icon('circle-help', 'sm')} How does it work?</a>
          ${mode === 'admin' ? '' : `<a class="link" href="#/admin-login">${icon('shield-check', 'sm')} Staff / admin sign in</a>`}
        </div>` : `
        <h2>Create your account</h2><p>Students and staff can list, search and claim items.</p>
        <form id="f" class="stack">
          <label class="field"><span>Full name</span><input class="input" name="full_name" required minlength="2"></label>
          <div class="grid-2">
            <label class="field"><span>University roll number</span><input class="input" name="roll_no" required placeholder="As on your ID card"></label>
            <label class="field"><span>Phone</span><input class="input" name="phone" inputmode="numeric" placeholder="10 digits" pattern="[0-9]{10,13}"></label>
          </div>
          <div class="grid-2">
            <label class="field"><span>Department</span><input class="input" name="department" placeholder="Computer Science"></label>
            <label class="field"><span>Hostel <em>(optional)</em></span><input class="input" name="hostel" placeholder="e.g. Boys Hostel"></label>
          </div>
          <label class="field"><span>College email</span><input class="input" name="email" type="email" required></label>
          <label class="field"><span>Password</span><input class="input" name="password" type="password" required minlength="6"><small>At least 6 characters.</small></label>
          <button class="btn primary lg block">Create account</button>
          <p class="muted" style="text-align:center">Already registered? <a class="link" href="#/login">Sign in</a></p>
        </form>`}
    </div></section>
  </div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const btn = $('button.primary', e.target); btn.disabled = true;
    try {
      const r = await api(mode === 'register' ? '/auth/register' : '/auth/login', { body: Object.fromEntries(new FormData(e.target)) });
      S.me = r.user; await boot();
      if (mode === 'admin' && !isStaff()) toast('This account is a student account');
      go(mode === 'admin' && isStaff() ? '#/admin' : '#/home');
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}

// ---------------- home ----------------
async function pageHome(v) {
  const d = await api('/dashboard');
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const t = d.totals, m = d.mine;
  v.innerHTML = `
    <section class="hero">
      <div>
        <div class="eyebrow" style="color:#9fc0b1">${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <h1>${greet}, ${esc(firstName(S.me.full_name))}.<br>What are you looking for?</h1>
        <p>Search ${t.in_custody} items waiting at desks and with finders across campus.</p>
        <form class="search" id="hsearch">${icon('search', 'sm')}<input name="q" placeholder="Try “wallet”, “earbuds”, “library”…"><button class="btn primary sm">Search</button></form>
      </div>
      <div class="hero-actions">
        <a class="lost" href="#/report/lost">${icon('search-x', 'lg')}<b>I lost<br>something</b><small>Report with photos & map pin</small></a>
        <a class="found" href="#/report/found">${icon('hand-heart', 'lg')}<b>I found<br>something</b><small>List it — keep it or hand it in</small></a>
      </div>
    </section>
    <div class="kpis" style="margin-top:18px">
      <div class="kpi"><label>${icon('search-x', 'sm')}Open lost reports</label><b>${t.open_lost}</b><div class="sub">waiting for a match</div></div>
      <div class="kpi"><label>${icon('archive', 'sm')}Items waiting</label><b>${t.in_custody}</b><div class="sub">at desks or with finders</div></div>
      <div class="kpi"><label>${icon('package-check', 'sm')}Returned</label><b>${t.returned}</b><div class="sub">${t.pending_claims} claims under review</div></div>
      <div class="kpi"><label>${icon('trending-up', 'sm')}Recovery rate</label><b>${t.recovery_rate ?? 0}<small>%</small></b><div class="sub">of all lost reports</div></div>
    </div>
    ${m.holding ? `<div class="alert warn" style="margin-top:16px">${icon('hand', 'sm')}<div>You are holding <b>${m.holding}</b> found item${m.holding > 1 ? 's' : ''}. Hand ${m.holding > 1 ? 'them' : 'it'} in at a desk so the owner can collect. <a class="link" href="#/mine?tab=found">View</a></div></div>` : ''}
    <div class="grid-2 wl" style="margin-top:18px;align-items:start">
      <div class="card"><div class="card-head"><h3>${icon('sparkles', 'sm')}Possible matches for you</h3><a class="link" href="#/matches">View all</a></div>
        ${d.matches.length ? d.matches.map(x => matchRow(x, { compact: true })).join('') : emptyState('radar', 'No matches yet', 'When a found item looks like something you lost, it shows up here.')}</div>
      <div class="card"><div class="card-head"><h3>${icon('map', 'sm')}Campus map</h3><a class="link" href="#/map">Open map</a></div>
        <div style="padding:10px"><div class="map-box" id="hmap"></div></div>
        <div class="legend" style="padding:0 16px 14px"><span><i style="background:#b9461d"></i>Lost</span><span><i style="background:#0d7360"></i>Found</span><span><i style="background:#1b4332"></i>Desk</span></div></div>
    </div>
    <div class="section-title"><span>Recently found on campus</span><a class="link" href="#/browse/found">See all →</a></div>
    ${d.recentFound.length ? `<div class="items">${d.recentFound.map(i => itemCard(i, 'found')).join('')}</div>` : `<div class="card">${emptyState('package-search', 'Nothing handed in yet', 'Found something on campus? List it so the owner can find it.', '<a class="btn found" href="#/report/found">List a found item</a>')}</div>`}
    <div class="section-title"><span>People are looking for</span><a class="link" href="#/browse/lost">See all →</a></div>
    ${d.recentLost.length ? `<div class="items">${d.recentLost.map(i => itemCard(i, 'lost')).join('')}</div>` : `<div class="card">${emptyState('search-x', 'No open lost reports', 'Lost something? Report it and matching starts right away.', '<a class="btn lost" href="#/report/lost">Report a lost item</a>')}</div>`}
    <div class="section-title"><span>Your activity</span><a class="link" href="#/mine">My listings →</a></div>
    <div class="kpis"><div class="kpi"><label>Lost reports</label><b>${m.lost}</b></div><div class="kpi"><label>Found listings</label><b>${m.found}</b></div><div class="kpi"><label>Recovered</label><b>${m.recovered}</b></div><div class="kpi"><label>Trust score</label><b>${S.me.trust_score}<small>/100</small></b></div></div>`;
  $('#hsearch').onsubmit = e => { e.preventDefault(); go('#/browse/found' + qs({ q: e.target.q.value.trim() })); };
  attachSuggest($('#hsearch input'), w => go('#/browse/found' + qs({ q: w })));
  const map = makeMap($('#hmap'), { scroll: false, zoom: 15 });
  if (map) {
    const pts = [];
    d.pins.forEach(p => { L.marker([p.latitude, p.longitude], { icon: pinIcon(p.kind) }).addTo(map).bindPopup(pinPopup(p)); pts.push([p.latitude, p.longitude]); });
    S.meta.storagePoints.forEach(sp => sp.latitude && L.marker([sp.latitude, sp.longitude], { icon: pinIcon('desk') }).addTo(map).bindPopup(`<b>${esc(sp.name)}</b><br><small>${esc(sp.open_hours)}</small>`));
    if (pts.length) map.fitBounds(pts, { padding: [20, 20], maxZoom: 16 });
  }
}

// ---------------- browse ----------------
async function pageBrowse(v, kind, q) {
  const statuses = kind === 'lost' ? ['open', 'matched', 'recovered', 'closed'] : ['available', 'claim_pending', 'returned', 'disposed'];
  const rows = await api(`/${kind}` + qs(q));
  const dym = q.q ? (await api('/search/suggest' + qs({ q: q.q })).catch(() => ({}))).didYouMean : null;
  const view = S.view;
  v.innerHTML = `
    <div class="page-head"><div><div class="eyebrow">${icon(kind === 'lost' ? 'search-x' : 'package-search', 'sm')}${kind === 'lost' ? 'Lost items' : 'Found items'}</div>
      <h1>${kind === 'lost' ? 'Things people are looking for' : 'Things handed in on campus'}</h1>
      <p>${kind === 'lost' ? 'Seen one of these? Leave a sighting or list it as found — the owner is notified instantly.' : 'Recognise something? Open it, check where it is kept, and file a claim.'}</p></div>
      <div class="seg"><a href="#/browse/found" class="${kind === 'found' ? 'on' : ''}">Found</a><a href="#/browse/lost" class="${kind === 'lost' ? 'on' : ''}">Lost</a></div>
    </div>
    <form class="toolbar" id="filters">
      <div class="search">${icon('search', 'sm')}<input name="q" placeholder="Title, brand, colour, ref code…" value="${esc(q.q || '')}"></div>
      <button type="button" class="btn filters-toggle" id="ft">${icon('sliders-horizontal', 'sm')}Filters</button>
      <div class="filters">
        <select class="input" name="category"><option value="">All categories</option>${categoryOptions(q.category)}</select>
        <select class="input" name="location"><option value="">All places</option>${locationOptions(q.location)}</select>
        <select class="input" name="zone"><option value="">All zones</option>${S.meta.zones.map(z => `<option ${q.zone === z ? 'selected' : ''}>${z}</option>`).join('')}</select>
        <select class="input" name="status"><option value="">Open only</option>${statuses.map(s => `<option value="${s}" ${q.status === s ? 'selected' : ''}>${label(s)}</option>`).join('')}</select>
        <input class="input" type="date" name="from" value="${esc(q.from || '')}" title="From" max="${today()}">
        <input class="input" type="date" name="to" value="${esc(q.to || '')}" title="To" max="${today()}">
        <label class="check" style="padding:8px 11px"><input type="checkbox" name="photos" value="1" ${q.photos ? 'checked' : ''}>With photos</label>
        <button class="btn ghost sm" type="button" id="clear">${icon('x', 'sm')}Clear</button>
      </div>
    </form>
    ${dym ? `<p class="dym">${icon('sparkles', 'sm')} Did you mean <a class="link" href="#/browse/${kind}${qs({ ...q, q: dym })}"><b>${esc(dym)}</b></a>?</p>` : ''}
    <div class="result-bar"><span class="muted">${rows.length} ${rows.length === 1 ? 'item' : 'items'}${q.q ? ' · best match first (typos allowed)' : ''}${q.sort === 'near' ? ' · nearest first' : ''}</span>
      <div class="row"><select class="input" id="sort" style="height:34px;width:auto">${[['newest', q.q ? 'Best match' : 'Newest first'], ['near', 'Nearest to me'], ['oldest', 'Oldest first'], ['title', 'A → Z'], ['viewed', 'Most viewed']].map(([k, t]) => `<option value="${k}" ${q.sort === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <div class="seg"><button data-view="grid" class="${view === 'grid' ? 'on' : ''}" title="Grid">${icon('layout-grid', 'sm')}</button><button data-view="list" class="${view === 'list' ? 'on' : ''}" title="List">${icon('list', 'sm')}</button></div>
      <a class="btn sm" href="#/map${qs({ kind })}">${icon('map', 'sm')}Map</a></div></div>
    ${rows.length ? (view === 'grid' ? `<div class="items">${rows.map(i => itemCard(i, kind)).join('')}</div>` : `<div class="card rows">${rows.map(i => itemRow(i, kind)).join('')}</div>`)
      : `<div class="card">${emptyState('search', 'Nothing matches these filters', 'Try a wider date range or another category.', kind === 'lost' ? '' : '<a class="btn lost" href="#/report/lost">Report it as lost</a>')}</div>`}`;
  const form = $('#filters');
  const base = `#/browse/${kind}`;
  const apply = (extra = {}) => { const fd = Object.fromEntries(new FormData(form)); fd.sort = $('#sort').value === 'newest' ? '' : $('#sort').value; if (fd.sort === 'near') { fd.lat = q.lat; fd.lng = q.lng; } go(base + qs({ ...fd, ...extra })); };
  form.addEventListener('change', e => { if (e.target.name !== 'q') apply(); });
  form.addEventListener('submit', e => { e.preventDefault(); apply(); });
  attachSuggest($('input[name=q]', form), () => apply());
  $('#clear').onclick = () => go(base);
  $('#ft').onclick = () => form.classList.toggle('open');
  if (Object.keys(q).some(k => !['q', 'sort'].includes(k))) form.classList.add('open');
  $('#sort').onchange = () => {
    if ($('#sort').value !== 'near') return apply();
    // nearest-first: the server sorts by haversine distance from the student's GPS position
    if (!navigator.geolocation) { toast('Location is not available — using the campus centre', true); const [lat, lng] = campusCenter(); return apply({ lat, lng }); }
    navigator.geolocation.getCurrentPosition(p => apply({ lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) }),
      () => { toast('Location permission denied — using the campus centre'); const [lat, lng] = campusCenter(); apply({ lat, lng }); }, { timeout: 8000 });
  };
  $$('[data-view]').forEach(b => b.onclick = () => { S.view = b.dataset.view; localStorage.setItem('ct_view', S.view); route(); });
}

// ---------------- campus map ----------------
async function pageMap(v, q) {
  const d = await api('/map');
  const show = { lost: q.kind !== 'found', found: q.kind !== 'lost', desk: true, hot: true };
  v.innerHTML = `<div class="page-head"><div><div class="eyebrow">${icon('map', 'sm')}Campus map</div><h1>Where things were lost & found</h1>
      <p>Every open report is pinned by its GPS coordinates. Tap a pin to open it, or get directions to a desk in Google Maps.</p></div>
      <div class="seg" id="layers">${[['lost', 'Lost'], ['found', 'Found'], ['desk', 'Desks'], ['hot', 'Hotspots']].map(([k, t]) => `<button data-k="${k}" class="${show[k] ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    <div class="card" style="padding:8px"><div class="map-full" id="bigmap"></div></div>
    <div class="row wrap" style="margin-top:12px"><button class="btn sm" id="locate">${icon('locate-fixed', 'sm')}Show my location</button><span class="muted small">${d.pins.length} open reports · ${d.desks.length} desks · ${d.hotspots.length} hotspot${d.hotspots.length === 1 ? '' : 's'} · map data © OpenStreetMap</span></div>
    ${d.hotspots.length ? `<div class="card" style="margin-top:14px"><div class="card-head"><h3>${icon('flame', 'sm')}Where things get lost most</h3><span class="muted small">areas with 3+ reports within ~120 m</span></div>${d.hotspots.slice(0, 5).map(h => `<div class="desk"><div class="ic" style="background:var(--lost-soft);color:var(--lost)">${icon('flame')}</div><div><b>${h.count} reports</b><div class="muted small">mostly ${esc(h.top_category || 'mixed items')} · ${h.lost} lost</div></div><a class="btn sm" target="_blank" rel="noopener" href="${gmaps(h.latitude, h.longitude)}">Google Maps ↗</a></div>`).join('')}</div>` : ''}`;
  const map = makeMap($('#bigmap'));
  if (!map) return;
  const layers = { lost: L.layerGroup(), found: L.layerGroup(), desk: L.layerGroup(), hot: L.layerGroup() };
  // hotspots come from spatial grid hashing on the server (lib/search.js → hotspots)
  d.hotspots.forEach(h => L.circle([h.latitude, h.longitude], { radius: 90, color: '#b9461d', weight: 1.5, fillColor: '#b9461d', fillOpacity: 0.18 }).bindPopup(`<b>Hotspot: ${h.count} reports</b><br><small>mostly ${esc(h.top_category || 'mixed items')} · ${h.lost} lost</small>`).addTo(layers.hot));
  const pts = [];
  d.pins.forEach(p => { L.marker([p.latitude, p.longitude], { icon: pinIcon(p.kind, p.icon) }).bindPopup(pinPopup(p)).addTo(layers[p.kind]); pts.push([p.latitude, p.longitude]); });
  d.desks.forEach(sp => L.marker([sp.latitude, sp.longitude], { icon: pinIcon('desk') }).bindPopup(`<b>${esc(sp.name)}</b><br><small>${esc(sp.location)} · ${esc(sp.open_hours)}</small><br><small>${sp.items_held} items held</small><br><a href="${gdir(sp.latitude, sp.longitude)}" target="_blank" rel="noopener">Directions in Google Maps ↗</a>`).addTo(layers.desk));
  Object.entries(layers).forEach(([k, g]) => show[k] && g.addTo(map));
  if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 17 });
  $$('#layers button').forEach(b => b.onclick = () => {
    const k = b.dataset.k; b.classList.toggle('on');
    if (b.classList.contains('on')) layers[k].addTo(map); else map.removeLayer(layers[k]);
  });
  $('#locate').onclick = () => {
    if (!navigator.geolocation) return toast('Location is not available in this browser', true);
    navigator.geolocation.getCurrentPosition(pos => {
      const ll = [pos.coords.latitude, pos.coords.longitude];
      L.circleMarker(ll, { radius: 8, color: '#2453a6', fillOpacity: .8 }).addTo(map).bindPopup('You are here').openPopup();
      map.setView(ll, 17);
    }, () => toast('Could not get your location', true), { enableHighAccuracy: true, timeout: 8000 });
  };
}

// ---------------- report / edit ----------------
async function pageReport(v, kind, editId) {
  const lost = kind === 'lost';
  const it = editId ? await api(`/${kind}/${editId}`) : null;
  if (it && !(it.can_manage || it.is_finder || it.is_staff)) { v.innerHTML = `<div class="card">${emptyState('lock', 'Not allowed', 'Only the person who listed this item can edit it.')}</div>`; return; }
  const val = (k, d = '') => esc(it ? it[k] ?? d : d);
  v.innerHTML = `
    <div class="crumbs"><a href="#/home">Home</a>/${it ? `<a href="#/${kind}/${editId}">${esc(it.ref_code)}</a>/<span>Edit</span>` : `<span>${lost ? 'Report lost item' : 'List found item'}</span>`}</div>
    <div class="page-head"><div><h1>${it ? `Edit ${esc(it.ref_code)}` : lost ? 'Report a lost item' : 'List a found item'}</h1>
      <p>${lost ? 'Be specific — photos, a map pin and a clear description raise the match score.' : 'Thank you for helping! Describe it, pin where you found it, and tell us who is holding it now.'}</p></div></div>
    <form id="rf" class="form-layout" novalidate>
      <div class="card">
        <div class="form-section"><h3><span class="n">1</span>What is it?</h3><p>Name it the way the owner would.</p>
          <div class="stack">
            <label class="field"><span>Item title</span><input class="input" name="title" required minlength="3" maxlength="100" value="${val('title')}" placeholder="${lost ? 'e.g. Black OnePlus Nord phone' : 'e.g. Brown leather wallet'}"></label>
            <div class="grid-3">
              <label class="field"><span>Category</span><select class="input" name="category_id" required><option value="">Choose…</option>${categoryOptions(it?.category_id)}</select></label>
              <label class="field"><span>Colour</span><input class="input" name="color" value="${val('color')}" placeholder="Black"></label>
              <label class="field"><span>Brand <em>(optional)</em></span><input class="input" name="brand" value="${val('brand')}" placeholder="OnePlus"></label>
            </div>
            <label class="field"><span>Description</span><textarea class="input" name="description" required placeholder="${lost ? 'Size, cover, stickers, what was inside…' : 'Condition, what is inside, anything notable (keep the secret detail for step 4)'}">${val('description')}</textarea></label>
          </div></div>
        <div class="form-section"><h3><span class="n">2</span>Photos</h3><p>${lost ? 'Old photos of the item help a lot (even from your gallery).' : 'Photograph the item from a couple of angles — avoid showing private contents like card numbers.'}</p>
          <div id="photos"></div></div>
        <div class="form-section"><h3><span class="n">3</span>Where and when?</h3><p>Pick the place, then tap the map to drop an exact pin (optional). Coordinates work with Google Maps.</p>
          <div class="stack">
            <div class="grid-2">
              <label class="field"><span>Place on campus</span><select class="input" name="location_id" required><option value="">Choose…</option>${locationOptions(it?.location_id)}</select></label>
              <label class="field"><span>Exact spot <em>(optional)</em></span><input class="input" name="location_detail" value="${val('location_detail')}" placeholder="e.g. window table, row 4"></label>
            </div>
            <div class="map-box tall" id="pick"></div>
            <div class="row wrap between"><span class="coords" id="coords">${it?.exact_pin ? `Pin: ${Number(it.latitude).toFixed(6)}, ${Number(it.longitude).toFixed(6)}` : 'No exact pin — the place’s coordinates will be used'}</span>
              <div class="row"><button type="button" class="btn sm" id="gps">${icon('locate-fixed', 'sm')}Use my location</button><button type="button" class="btn sm ghost" id="clearpin">Clear pin</button></div></div>
            <input type="hidden" name="latitude" value="${it?.exact_pin ? it.latitude : ''}"><input type="hidden" name="longitude" value="${it?.exact_pin ? it.longitude : ''}">
            <div class="grid-2">
              <label class="field"><span>Date ${lost ? 'lost' : 'found'}</span><input class="input" type="date" name="${kind}_date" required max="${today()}" value="${val(kind + '_date', today())}"></label>
              <label class="field"><span>Approx. time <em>(optional)</em></span><input class="input" type="time" name="${kind}_time" value="${val(kind + '_time')}"></label>
            </div>
          </div></div>
        ${!lost && !it ? `<div class="form-section"><h3><span class="n">4</span>Who has it now?</h3><p>We track the item’s custody so the owner knows exactly where to collect it.</p>
          <div class="choice">
            <label><input type="radio" name="custody" value="desk" checked><div><b>I handed it in at a desk</b><small>Security office, library counter, department office…</small></div></label>
            <label><input type="radio" name="custody" value="me"><div><b>I’m keeping it for now</b><small>You can hand it in later from the item page</small></div></label>
          </div>
          <label class="field" id="deskf" style="margin-top:14px"><span>Desk</span><select class="input" name="storage_point_id">${deskOptions()}</select><small id="deskhint" style="color:var(--brand)"></small><small>Staff at the desk will confirm they received it.</small></label>
        </div>` : ''}
        <div class="form-section"><h3><span class="n">${lost ? 4 : it ? 4 : 5}</span>${lost ? 'Proof of ownership & reward' : 'Secret verification detail'}</h3>
          <p>${lost ? 'Private — only the security desk sees this when verifying your claim.' : 'Private — something only the true owner would know. Staff compare claims against it.'}</p>
          <div class="stack">
            <label class="field"><span>${lost ? 'Identifying marks' : 'Hidden detail'}</span><textarea class="input" name="${lost ? 'identifying_marks' : 'hidden_detail'}" ${lost ? '' : 'required'} placeholder="${lost ? 'Scratches, engraving, wallpaper, serial number…' : 'e.g. lock-screen wallpaper, name inside, contents of a pocket'}">${val(lost ? 'identifying_marks' : 'hidden_detail')}</textarea></label>
            ${lost ? `<label class="field" style="max-width:240px"><span>Reward offered <em>(optional)</em></span><div class="prefix"><b>₹</b><input class="input" type="number" min="0" max="100000" step="50" name="reward_amount" value="${val('reward_amount', '')}" placeholder="0"></div></label>` : ''}
          </div></div>
        <div class="form-section row between wrap"><span class="muted small">${icon('lock', 'sm')} Private fields are never shown publicly.</span>
          <div class="row"><a class="btn" href="${it ? `#/${kind}/${editId}` : '#/home'}">Cancel</a><button class="btn ${lost ? 'lost' : 'found'}" id="submit">${icon(it ? 'save' : 'send', 'sm')}${it ? 'Save changes' : 'Submit report'}</button></div></div>
      </div>
      <aside class="stack">
        <div class="card aside-note"><h4>${icon('radar', 'sm')}How matching works</h4>
          <ol><li>Your report gets a reference code.</li><li>It is scored against every ${lost ? 'found item' : 'open lost report'}.</li><li>${lost ? 'You are' : 'The owner is'} notified at a score of 55+.</li></ol>
          <div class="weights"><div><span>Same category</span><b>35</b></div><div><span>Same place / ≤100 m / building / ≤300 m / zone</span><b>25·20·15·12·8</b></div><div><span>Dates close together</span><b>≤ 20</b></div><div><span>Colour, brand & keywords</span><b>≤ 20</b></div></div>
        </div>
        <div class="card aside-note"><h4>${icon('shield-check', 'sm')}Verification</h4><p class="muted small">Items are never handed over on a claim alone. Staff check the university ID and compare the claimant’s answers with the ${lost ? 'finder’s secret detail' : 'detail you enter here'}.</p></div>
      </aside>
    </form>`;

  const photos = photoPicker($('#photos'), { existing: it?.images || [], onDeleteExisting: id => api(`/images/${id}`, { method: 'DELETE' }) });
  const form = $('#rf');
  // found items: pick the nearest hand-in desk to where the item was found (haversine, server side)
  let deskTouched = false;
  const suggestDesk = async (lat, lng) => {
    if (lost || it || !form.storage_point_id) return;
    try {
      const near = await api('/desks/nearest' + qs({ lat, lng }));
      if (!near.length) return;
      if (!deskTouched) form.storage_point_id.value = near[0].point_id;
      $('#deskhint').innerHTML = `${icon('navigation', 'sm')} Nearest desk: <b>${esc(near[0].name)}</b> — ${fmtDist(near[0].distance_m)} away${near[1] ? ` · next: ${esc(near[1].name)} (${fmtDist(near[1].distance_m)})` : ''}`;
    } catch { /* ignore */ }
  };
  const setPin = ll => {
    form.latitude.value = ll ? ll.lat.toFixed(6) : ''; form.longitude.value = ll ? ll.lng.toFixed(6) : '';
    $('#coords').innerHTML = ll ? `Pin: ${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)} · <a class="link" target="_blank" rel="noopener" href="${gmaps(ll.lat.toFixed(6), ll.lng.toFixed(6))}">View in Google Maps ↗</a>` : 'No exact pin — the place’s coordinates will be used';
    if (ll) suggestDesk(ll.lat, ll.lng);
  };
  const startLoc = S.meta.locations.find(l => String(l.location_id) === String(it?.location_id));
  const picker = mapPicker($('#pick'), { lat: it?.exact_pin ? it.latitude : null, lng: it?.exact_pin ? it.longitude : null, onPick: setPin });
  if (startLoc && !it?.exact_pin) picker.center?.([startLoc.latitude, startLoc.longitude]);
  form.location_id.onchange = () => { const l = S.meta.locations.find(x => String(x.location_id) === form.location_id.value); if (l) { picker.center?.([l.latitude, l.longitude]); if (!form.latitude.value) suggestDesk(l.latitude, l.longitude); } };
  if (form.storage_point_id) form.storage_point_id.addEventListener('change', () => { deskTouched = true; });
  $('#gps').onclick = () => {
    if (!navigator.geolocation) return toast('Location is not available in this browser', true);
    navigator.geolocation.getCurrentPosition(p => picker.setPlace(L.latLng(p.coords.latitude, p.coords.longitude)), () => toast('Could not get your location — tap the map instead', true), { enableHighAccuracy: true, timeout: 8000 });
  };
  $('#clearpin').onclick = () => { setPin(null); route(); };
  $$('input[name=custody]').forEach(r => r.onchange = () => $('#deskf').classList.toggle('hide', form.custody.value !== 'desk'));

  form.onsubmit = async e => {
    e.preventDefault();
    const bad = $$('[required]', form).find(f => !f.value.trim());
    if (bad) { bad.focus(); bad.scrollIntoView({ block: 'center' }); return toast(`Please fill “${bad.closest('.field')?.querySelector('span')?.textContent || 'required field'}”`, true); }
    const btn = $('#submit'); btn.disabled = true;
    try {
      const body = Object.fromEntries(new FormData(form)); body.images = photos.get();
      if (!it) {
        // duplicate check (fuzzy Jaccard similarity) before creating a new report
        const dups = await api('/reports/similar', { body: { kind, title: body.title, description: body.description, color: body.color, brand: body.brand, category_id: body.category_id, date: body[`${kind}_date`], latitude: body.latitude, longitude: body.longitude } });
        if (dups.length && !(await duplicateDialog(kind, dups))) { btn.disabled = false; return; }
      }
      const r = await api(it ? `/${kind}/${editId}` : `/${kind}`, { method: it ? 'PUT' : 'POST', body });
      toast(it ? 'Changes saved' : r.matches ? `Report saved — ${r.matches} possible match${r.matches > 1 ? 'es' : ''} found` : 'Report saved. We will notify you when something matches.');
      go(`#/${kind}/${it ? editId : r.lost_id || r.found_id}`);
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}

// Asks the user whether to continue when similar reports already exist. Resolves true = submit anyway.
function duplicateDialog(kind, dups) {
  return new Promise(resolve => {
    const mine = kind === 'lost';
    modal(`<div class="modal-head"><h3>${mine ? 'You may have reported this already' : 'This item may already be listed'}</h3>
        <p>${mine ? 'One of your open lost reports looks very similar. Editing it keeps matching in one place.' : 'Someone listed a very similar item nearby in the last few days. If it is the same item, there is no need to list it again.'}</p></div>
      <div class="modal-body stack" style="gap:10px">${dups.map(d => `<a class="item-row card" style="grid-template-columns:minmax(0,1fr) auto" href="#/${d.kind}/${d.id}" data-close>
        <div><b>${esc(d.title)}</b><small><span class="mono">${esc(d.ref_code)}</span> · ${esc(d.location || '')} · ${fmtDate(d.item_date, { day: 'numeric', month: 'short' })}${d.distance_m != null ? ` · ${fmtDist(d.distance_m)} away` : ''}</small></div>
        ${chip(d.similarity >= 0.7 ? 'high' : 'medium', `${Math.round(d.similarity * 100)}% similar`)}</a>`).join('')}</div>
      <div class="modal-foot"><button class="btn" id="dupno" data-close>Cancel</button><button class="btn primary" id="dupyes">It’s different — submit</button></div>`,
    (m, close) => {
      $('#dupyes', m).onclick = () => { close(); resolve(true); };
      $$('[data-close]', m).forEach(b => b.addEventListener('click', () => resolve(false)));
    });
  });
}

// ---------------- detail helpers ----------------
function galleryHtml(it, kind, canEdit) {
  const imgs = it.images || [];
  return `<div class="gallery">
    <div class="main-img" id="mainimg">${imgs.length ? `<img src="${esc(imgs[0].file_path)}" alt="">` : `<div class="media ph-${kind}">${icon(it.icon, 'xl')}</div>`}<span class="kind ${kind}">${kind}</span></div>
    ${imgs.length > 1 || canEdit ? `<div class="thumbs">${imgs.map((p, i) => `<div class="thumb ${i === 0 ? 'on' : ''}" data-i="${i}"><img src="${esc(p.file_path)}" alt="">${canEdit ? `<button class="x" data-del="${p.image_id}" title="Delete photo">${icon('x')}</button>` : ''}</div>`).join('')}
      ${canEdit && imgs.length < 6 ? `<label class="thumb add" title="Add photos">${icon('image-plus')}<input type="file" accept="image/*" multiple hidden id="addimg"></label>` : ''}</div>` : ''}
  </div>`;
}
function bindGallery(it, kind) {
  const imgs = (it.images || []).map(p => p.file_path);
  let cur = 0;
  $$('.thumb[data-i]').forEach(t => t.onclick = e => {
    if (e.target.closest('.x')) return;
    cur = Number(t.dataset.i);
    $('#mainimg img').src = imgs[cur];
    $$('.thumb').forEach(x => x.classList.toggle('on', x === t));
  });
  $('#mainimg img')?.addEventListener('click', () => lightbox(imgs, cur));
  $$('[data-del]').forEach(b => b.onclick = async () => {
    if (!await confirmBox('Delete this photo?', 'It will be removed permanently.', 'Delete', true)) return;
    try { await api(`/images/${b.dataset.del}`, { method: 'DELETE' }); toast('Photo deleted'); route(); } catch (e) { toast(e.message, true); }
  });
  $('#addimg')?.addEventListener('change', async e => {
    const files = [...e.target.files].slice(0, 6 - imgs.length);
    const images = []; for (const f of files) images.push(await resizeImage(f));
    try { await api(`/${kind}/${kind === 'lost' ? it.lost_id : it.found_id}/images`, { body: { images } }); toast(`${images.length} photo(s) added`); route(); } catch (err) { toast(err.message, true); }
  });
}
function mapCard(it, title) {
  const lat = Number(it.latitude).toFixed(6), lng = Number(it.longitude).toFixed(6);
  return `<div class="card"><div class="card-head"><h3>${icon('map-pin', 'sm')}${title}</h3><a class="link" target="_blank" rel="noopener" href="${gmaps(lat, lng)}">Google Maps ↗</a></div>
    <div style="padding:10px"><div class="map-box" id="dmap"></div></div>
    <div class="card-pad" style="padding-top:4px"><b>${esc(it.location)}, ${esc(it.building)}</b>${it.location_detail ? `<div class="small">${esc(it.location_detail)}</div>` : ''}
      <div class="coords" style="margin-top:4px">${lat}, ${lng} ${it.exact_pin ? '· exact pin' : '· place centre'}</div></div></div>`;
}
function drawDetailMap(it, kind) {
  const map = makeMap($('#dmap'), { center: [it.latitude, it.longitude], zoom: 17, scroll: false });
  if (!map) return;
  L.marker([it.latitude, it.longitude], { icon: pinIcon(kind, it.icon) }).addTo(map).bindPopup(`<b>${esc(it.title)}</b><br><small>${esc(it.location)}</small>`);
  if (it.desk_latitude) {
    L.marker([it.desk_latitude, it.desk_longitude], { icon: pinIcon('desk') }).addTo(map).bindPopup(`<b>${esc(it.storage_point)}</b><br><small>Item is kept here</small>`);
    map.fitBounds([[it.latitude, it.longitude], [it.desk_latitude, it.desk_longitude]], { padding: [30, 30], maxZoom: 17 });
  }
}
function commentsCard(it, kind) {
  return `<div class="card"><div class="card-head"><h3>${icon('messages-square', 'sm')}Comments & sightings <span class="chip outline">${it.comments.length}</span></h3></div>
    <div class="card-pad" style="padding-top:6px">
      ${it.comments.length ? it.comments.map(c => `<div class="comment"><div class="avatar sm">${initials(c.full_name)}</div><div>
        <div class="head"><b>${esc(c.full_name)}</b>${c.role !== 'student' ? chip(c.role) : ''}${c.is_sighting ? chip('info', 'sighting') : ''}<span class="faint">${ago(c.created_at)}</span>
          ${c.user_id === S.me.user_id || isStaff() ? `<button class="btn ghost sm" style="height:24px;padding:0 6px;margin-left:auto" data-dc="${c.comment_id}">${icon('trash-2', 'sm')}</button>` : ''}</div>
        <p>${esc(c.body)}</p></div></div>`).join('') : '<p class="muted small" style="padding:8px 0 12px">No comments yet. Seen this item somewhere? Let the owner know.</p>'}
      <form id="cform" class="stack" style="gap:10px;margin-top:8px">
        <textarea class="input" name="body" placeholder="${kind === 'lost' ? 'I think I saw this near…' : 'Add a note for the finder or desk…'}" style="min-height:70px" required></textarea>
        <div class="row between wrap">${kind === 'lost' ? '<label class="row small" style="gap:6px"><input type="checkbox" name="is_sighting" value="1" style="accent-color:var(--brand)">This is a sighting</label>' : '<span></span>'}<button class="btn sm primary">${icon('send', 'sm')}Post</button></div>
      </form>
    </div></div>`;
}
function bindComments(it, kind) {
  const id = kind === 'lost' ? it.lost_id : it.found_id;
  $('#cform').onsubmit = async e => {
    e.preventDefault();
    try { await api(`/${kind}/${id}/comments`, { body: Object.fromEntries(new FormData(e.target)) }); toast('Comment posted'); route(); } catch (err) { toast(err.message, true); }
  };
  $$('[data-dc]').forEach(b => b.onclick = async () => { try { await api(`/comments/${b.dataset.dc}`, { method: 'DELETE' }); route(); } catch (e) { toast(e.message, true); } });
}
async function deleteReport(kind, id) {
  if (!await confirmBox('Delete this report?', 'The report, its photos, comments and matches are removed permanently.', 'Delete report', true)) return;
  try { await api(`/${kind}/${id}`, { method: 'DELETE' }); toast('Report deleted'); go('#/mine'); } catch (e) { toast(e.message, true); }
}

// ---------------- lost detail ----------------
async function pageLost(v, id) {
  const it = await api(`/lost/${id}`);
  v.innerHTML = `
    <div class="crumbs"><a href="#/browse/lost">Lost items</a>/<span class="mono">${esc(it.ref_code)}</span></div>
    <div class="detail">
      <div class="detail-main">
        <div class="card">${galleryHtml(it, 'lost', it.can_manage)}
          <div class="info-body">
            <div class="row between wrap"><span class="mono muted">${esc(it.ref_code)} · ${it.view_count} views</span><div class="row">${it.reward_amount ? chip('reward', money(it.reward_amount) + ' reward') : ''}${chip(it.status)}</div></div>
            <h2>${esc(it.title)}</h2>
            <p class="muted">${esc(it.description)}</p>
            <div class="facts">
              <div class="fact"><label>${icon('tag', 'sm')}Category</label><div>${esc(it.category)}</div></div>
              <div class="fact"><label>${icon('calendar', 'sm')}Date lost</label><div>${fmtDate(it.lost_date)}${it.lost_time ? ' · ' + esc(it.lost_time) : ''}</div></div>
              <div class="fact"><label>${icon('palette', 'sm')}Colour / brand</label><div>${esc(it.color || '—')} · ${esc(it.brand || '—')}</div></div>
              <div class="fact"><label>${icon('user', 'sm')}Listed by</label><div>${esc(it.owner_name)}</div></div>
              <div class="fact"><label>${icon('phone', 'sm')}Contact</label><div>${it.owner_phone ? `<a class="link" href="tel:${esc(it.owner_phone)}">${esc(it.owner_phone)}</a>` : 'Via comments'}</div></div>
              <div class="fact"><label>${icon('clock', 'sm')}Listed</label><div>${ago(it.created_at)}</div></div>
            </div>
            ${it.identifying_marks ? `<div class="secret"><b>${icon('lock', 'sm')}Identifying marks · private</b>${esc(it.identifying_marks)}</div>` : ''}
            <div class="action-bar">
              ${it.can_manage ? `<a class="btn sm" href="#/edit/lost/${it.lost_id}">${icon('pencil', 'sm')}Edit</a>
                ${['open', 'matched'].includes(it.status) ? `<button class="btn sm" id="rematch">${icon('refresh-cw', 'sm')}Re-run matching</button><button class="btn sm" id="close">${icon('archive-x', 'sm')}Close</button><button class="btn sm" id="found-it">${icon('party-popper', 'sm')}I found it myself</button>` : ''}
                ${it.status === 'closed' ? `<button class="btn sm" id="reopen">${icon('rotate-ccw', 'sm')}Reopen</button>` : ''}` : `<a class="btn sm found" href="#/report/found">${icon('hand-heart', 'sm')}I found this</a>`}
              <button class="btn sm" id="share">${icon('share-2', 'sm')}Share</button>
              <a class="btn sm" href="#/poster/lost/${it.lost_id}">${icon('printer', 'sm')}Poster</a>
              ${it.can_manage ? `<button class="btn sm danger" id="del">${icon('trash-2', 'sm')}Delete</button>` : ''}
            </div>
          </div>
        </div>
        ${it.can_manage ? `<div class="card"><div class="card-head"><h3>${icon('sparkles', 'sm')}Suggested found items</h3><span class="muted small">${it.matches.length} candidate${it.matches.length === 1 ? '' : 's'}</span></div>
          ${it.matches.length ? it.matches.map(m => `<div class="cand">
            ${scoreRing(m.score, true)}
            <a class="side f" href="#/found/${m.found_id}"><div class="ic">${m.image_path ? `<img src="${esc(m.image_path)}" alt="">` : icon(m.icon)}</div><div style="min-width:0"><b>${esc(m.found_title)}</b>
              <small><span class="mono">${esc(m.found_ref)}</span> · ${esc(m.found_location)} · ${fmtDate(m.found_date, { day: 'numeric', month: 'short' })}</small>
              <small>${m.storage_point ? `${icon('archive', 'sm')} ${esc(m.storage_point)}` : 'With the finder'}</small>
              <div class="terms" style="margin-top:6px">${(m.matched_terms || '').split(',').filter(Boolean).map(t => `<span>${esc(t)}</span>`).join('')}</div></div></a>
            ${breakdown(m)}
            <div class="stack" style="gap:6px">${m.match_status === 'confirmed' ? chip('confirmed') : `<a class="btn sm primary" href="#/found/${m.found_id}">Review & claim</a><button class="btn sm ghost" data-dismiss="${m.match_id}">Not mine</button>`}</div>
          </div>`).join('') : emptyState('radar', 'No candidates yet', 'We re-check every time a new item is listed. You will get a notification.')}
        </div>` : ''}
        ${commentsCard(it, 'lost')}
      </div>
      <aside class="detail-side">
        ${mapCard(it, 'Last seen here')}
        <div class="card card-pad"><h3 style="font-size:15px;margin-bottom:14px">Status history</h3>${timeline(it.history)}</div>
      </aside>
    </div>`;
  bindGallery(it, 'lost'); drawDetailMap(it, 'lost'); bindComments(it, 'lost');
  const act = async (fn, msg) => { try { await fn(); toast(msg); route(); } catch (e) { toast(e.message, true); } };
  $('#rematch')?.addEventListener('click', () => act(async () => { const r = await api(`/lost/${id}/rematch`, { method: 'POST' }); toast(`${r.matches} candidate(s) found`); }, 'Matching complete'));
  $('#close')?.addEventListener('click', async () => { if (await confirmBox('Close this report?', 'It stops appearing in matching. You can reopen it later.', 'Close report')) act(() => api(`/lost/${id}/status`, { body: { status: 'closed' } }), 'Report closed'); });
  $('#found-it')?.addEventListener('click', async () => { if (await confirmBox('Mark as recovered?', 'Great news! The report will be marked recovered and removed from matching.', 'Mark recovered')) act(() => api(`/lost/${id}/status`, { body: { status: 'recovered' } }), 'Marked as recovered'); });
  $('#reopen')?.addEventListener('click', () => act(() => api(`/lost/${id}/status`, { body: { status: 'open' } }), 'Report reopened'));
  $('#share').onclick = () => shareItem('lost', it);
  $('#del')?.addEventListener('click', () => deleteReport('lost', it.lost_id));
  $$('[data-dismiss]').forEach(b => b.onclick = () => act(() => api(`/matches/${b.dataset.dismiss}/dismiss`, { method: 'POST' }), 'Suggestion dismissed'));
}

// ---------------- found detail ----------------
const CUSTODY_TEXT = {
  kept_by_finder: 'Finder is keeping it', submitted: 'Dropped at desk', received: 'Receipt confirmed at desk',
  transferred: 'Moved to another desk', handed_to_owner: 'Handed over to owner', disposed: 'Disposed after holding period',
};
function custodyCard(it) {
  const st = it.custody_state;
  const now = {
    with_finder: ['hand', `With the finder — ${esc(it.finder_name)}`, it.finder_phone ? `Call <a class="link" href="tel:${esc(it.finder_phone)}">${esc(it.finder_phone)}</a> or leave a comment.` : 'Not handed in yet. Leave a comment to reach the finder.'],
    submitted: ['clock', `Dropped at ${esc(it.storage_point)}`, 'Waiting for desk staff to confirm they received it.'],
    at_desk: ['archive', `Kept at ${esc(it.storage_point)}`, `Received by ${esc(it.received_by_name || 'desk staff')} · ${fmtDT(it.received_at)} · Open ${esc(it.open_hours || '')}`],
    with_owner: ['package-check', 'Returned to its owner', 'Case closed.'],
    disposed: ['trash-2', 'Disposed', 'The holding period ended without a valid claim.'],
  }[st];
  return `<div class="card"><div class="card-head"><h3>${icon('route', 'sm')}Custody — who has it</h3>${chip(st)}</div>
    <div class="card-pad stack" style="gap:14px">
      <div class="custody-now"><div class="ic">${icon(now[0])}</div><div><b>${now[1]}</b><small>${now[2]}</small>
        ${it.desk_latitude && ['submitted', 'at_desk'].includes(st) ? `<a class="link small" target="_blank" rel="noopener" href="${gdir(it.desk_latitude, it.desk_longitude)}">Directions to desk ↗</a>` : ''}
        ${st === 'with_finder' ? '<div id="neardesk" class="small" style="margin-top:6px"></div>' : ''}</div></div>
      <ul class="timeline">${it.custody.map(c => `<li><b>${CUSTODY_TEXT[c.action]}</b><p>${c.storage_point ? esc(c.storage_point) + ' · ' : ''}by ${esc(c.performed_by_name)}${c.holder_name && c.action !== 'kept_by_finder' ? ` → held by ${esc(c.holder_name)}` : ''}</p><small>${fmtDT(c.created_at)}${c.note ? ' · ' + esc(c.note) : ''}</small></li>`).join('')}</ul>
      <div class="action-bar">
        ${(it.is_finder || it.is_staff) && st === 'with_finder' ? `<button class="btn sm primary" id="submit-desk">${icon('archive', 'sm')}I handed it in at a desk</button>` : ''}
        ${it.is_staff && st === 'submitted' ? `<button class="btn sm primary" id="receive">${icon('circle-check', 'sm')}Confirm received at desk</button>` : ''}
        ${it.is_staff && st === 'with_finder' ? `<button class="btn sm" id="receive">${icon('circle-check', 'sm')}Received directly at desk</button>` : ''}
        ${it.is_staff && st === 'at_desk' ? `<button class="btn sm" id="transfer">${icon('arrow-right-left', 'sm')}Transfer to another desk</button>` : ''}
      </div>
    </div></div>`;
}
function deskModal(title, text, action, it) {
  modal(`<div class="modal-head"><h3>${esc(title)}</h3><p>${esc(text)}</p></div>
    <form id="df"><div class="modal-body stack"><label class="field"><span>Desk</span><select class="input" name="storage_point_id">${deskOptions(it.storage_point_id || it.nearest_desk_id)}</select>${it.nearest_desk_id ? '<small style="color:var(--brand)">Pre-selected: the desk nearest to where the item was found</small>' : ''}</label>
      <label class="field"><span>Note <em>(optional)</em></span><input class="input" name="note" placeholder="e.g. handed to the guard on duty"></label></div>
    <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Confirm</button></div></form>`,
  (m, close) => { $('#df', m).onsubmit = async e => { e.preventDefault(); try { await api(`/found/${it.found_id}/${action}`, { body: Object.fromEntries(new FormData(e.target)) }); close(); toast('Custody updated'); route(); } catch (err) { toast(err.message, true); } }; });
}

async function pageFound(v, id) {
  const it = await api(`/found/${id}`);
  const claimable = ['available', 'claim_pending'].includes(it.status) && !it.is_finder && !it.my_claim;
  const canEdit = it.is_finder || it.is_staff;
  v.innerHTML = `
    <div class="crumbs"><a href="#/browse/found">Found items</a>/<span class="mono">${esc(it.ref_code)}</span></div>
    <div class="detail">
      <div class="detail-main">
        <div class="card">${galleryHtml(it, 'found', canEdit)}
          <div class="info-body">
            <div class="row between wrap"><span class="mono muted">${esc(it.ref_code)} · ${it.view_count} views</span>${chip(it.status)}</div>
            <h2>${esc(it.title)}</h2>
            <p class="muted">${esc(it.description)}</p>
            <div class="facts">
              <div class="fact"><label>${icon('tag', 'sm')}Category</label><div>${esc(it.category)}</div></div>
              <div class="fact"><label>${icon('calendar', 'sm')}Date found</label><div>${fmtDate(it.found_date)}${it.found_time ? ' · ' + esc(it.found_time) : ''}</div></div>
              <div class="fact"><label>${icon('palette', 'sm')}Colour / brand</label><div>${esc(it.color || '—')} · ${esc(it.brand || '—')}</div></div>
              <div class="fact"><label>${icon('user', 'sm')}Listed by</label><div>${esc(it.finder_name)}</div></div>
              <div class="fact"><label>${icon('archive', 'sm')}Held at</label><div>${it.custody_state === 'with_finder' ? 'With the finder' : esc(it.storage_point || '—')}</div></div>
              <div class="fact"><label>${icon('hourglass', 'sm')}Held until</label><div>${fmtDate(new Date(new Date(it.found_date).getTime() + it.hold_days * 86400000).toISOString().slice(0, 10))}</div></div>
            </div>
            ${it.hidden_detail ? `<div class="secret"><b>${icon('eye-off', 'sm')}Hidden verification detail · finder & staff only</b>${esc(it.hidden_detail)}</div>` : ''}
            <div class="action-bar">
              ${canEdit && !['returned', 'disposed'].includes(it.status) ? `<a class="btn sm" href="#/edit/found/${it.found_id}">${icon('pencil', 'sm')}Edit</a>` : ''}
              <button class="btn sm" id="share">${icon('share-2', 'sm')}Share</button>
              <a class="btn sm" href="#/poster/found/${it.found_id}">${icon('printer', 'sm')}Poster</a>
              ${it.is_staff && it.status === 'available' ? `<button class="btn sm danger" id="dispose">${icon('trash', 'sm')}Mark disposed</button>` : ''}
              ${canEdit && !['returned'].includes(it.status) ? `<button class="btn sm danger" id="del">${icon('trash-2', 'sm')}Delete</button>` : ''}
            </div>
          </div>
        </div>
        <div class="card card-pad">
          ${it.is_finder ? `<div class="alert ok">${icon('heart-handshake', 'sm')}<div><b>You listed this item.</b> ${it.status === 'returned' ? 'It has been returned to its owner — thank you!' : `${it.claim_count} claim(s) are under review by the security desk.`}</div></div>`
          : it.my_claim ? `<div class="row between wrap"><div><b>Your claim #${it.my_claim.claim_id}</b><div class="muted small">Track it on <a class="link" href="#/claims">My claims</a></div></div>${claimStepper(it.my_claim.status)}</div>`
          : claimable ? `<div class="row between wrap"><div><h3 style="font-size:17px">Is this yours?</h3><p class="muted">File a claim. You will prove ownership ${it.custody_state === 'with_finder' ? 'to the security desk' : 'at ' + esc(it.storage_point)}.</p>
              ${it.suggested_lost ? `<p class="small" style="margin-top:4px">${icon('sparkles', 'sm')} Matches your lost report with a score of <b>${Math.round(it.suggested_lost.score)}</b>.</p>` : ''}
              ${it.claim_count ? `<p class="muted small" style="margin-top:4px">${icon('users', 'sm')} ${it.claim_count} other claim(s) pending.</p>` : ''}</div>
              <button class="btn primary lg" id="claim">${icon('hand', 'sm')}This is mine — claim it</button></div>`
          : `<div class="alert info">${icon('info', 'sm')}<div>This item is ${label(it.status)} and can no longer be claimed.</div></div>`}
        </div>
        ${custodyCard(it)}
        ${commentsCard(it, 'found')}
      </div>
      <aside class="detail-side">
        ${mapCard(it, 'Found here')}
        <div class="card card-pad"><h3 style="font-size:15px;margin-bottom:14px">Status history</h3>${timeline(it.history)}</div>
      </aside>
    </div>`;
  bindGallery(it, 'found'); drawDetailMap(it, 'found'); bindComments(it, 'found');
  if ($('#neardesk')) {
    // item still with the finder → show the nearest desks to where it was found (haversine, top-3)
    api('/desks/nearest' + qs({ lat: it.latitude, lng: it.longitude })).then(near => {
      if (!near.length || !$('#neardesk')) return;
      it.nearest_desk_id = near[0].point_id;
      $('#neardesk').innerHTML = `${icon('navigation', 'sm')} Nearest desk: <b>${esc(near[0].name)}</b> — ${fmtDist(near[0].distance_m)} · <a class="link" target="_blank" rel="noopener" href="${gdir(near[0].latitude, near[0].longitude)}">Directions ↗</a>`;
    }).catch(() => {});
  }
  $('#claim')?.addEventListener('click', () => claimModal(it));
  $('#share').onclick = () => shareItem('found', it);
  $('#del')?.addEventListener('click', () => deleteReport('found', it.found_id));
  $('#submit-desk')?.addEventListener('click', () => deskModal('Hand in at a desk', 'Choose the desk where you left the item. Staff will confirm receipt.', 'submit', it));
  $('#transfer')?.addEventListener('click', () => deskModal('Transfer to another desk', 'Move the item to a different storage point.', 'transfer', it));
  $('#receive')?.addEventListener('click', () => it.custody_state === 'submitted'
    ? api(`/found/${id}/receive`, { body: {} }).then(() => { toast('Receipt confirmed'); route(); }).catch(e => toast(e.message, true))
    : deskModal('Received at desk', 'The finder brought the item to your desk.', 'receive', it));
  $('#dispose')?.addEventListener('click', async () => {
    if (!await confirmBox('Mark as disposed?', 'Use this only after the holding period. The item can no longer be claimed.', 'Mark disposed', true)) return;
    try { await api(`/found/${id}/dispose`, { method: 'POST' }); toast('Item marked as disposed'); route(); } catch (e) { toast(e.message, true); }
  });
}

function claimModal(it) {
  const pre = it.suggested_lost?.lost_id;
  let proof = null;
  modal(`<div class="modal-head"><h3>Claim “${esc(it.title)}”</h3><p>Answer honestly. Claims are checked against details only the owner knows; false claims lower your trust score.</p></div>
    <form id="cf"><div class="modal-body stack">
      <label class="field"><span>Link your lost report <em>(recommended)</em></span>
        <select class="input" name="lost_id"><option value="">I did not file a lost report</option>
        ${it.my_lost.map(l => `<option value="${l.lost_id}" ${l.lost_id === pre ? 'selected' : ''}>${esc(l.ref_code)} — ${esc(l.title)}</option>`).join('')}</select>
        ${pre ? `<small>${icon('sparkles', 'sm')} Pre-selected because the system matched it to this item.</small>` : ''}</label>
      <label class="field"><span>Describe the item in your own words</span><textarea class="input" name="claim_description" required minlength="10" placeholder="Model, colour, cover, what was inside, where you lost it…"></textarea></label>
      <label class="field"><span>Proof only the owner would know</span><textarea class="input" name="proof_details" placeholder="Wallpaper, contents, scratches, engraving…"></textarea></label>
      <div class="field"><span>Proof photo <em>(optional — bill, box, old photo with the item)</em></span>
        <label class="photo-add" style="aspect-ratio:auto;padding:14px;flex-direction:row" id="pp">${icon('image-plus')}<span>Attach a photo</span><input type="file" accept="image/*" hidden id="ppf"></label></div>
      <div class="alert warn">${icon('id-card', 'sm')}<div>After approval you get a <b>pickup code</b> in My claims. Show it with your university ID at the desk — nobody else can collect the item.</div></div>
    </div>
    <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="cs">Submit claim</button></div></form>`,
  (m, close) => {
    $('#ppf', m).onchange = async e => { const f = e.target.files[0]; if (!f) return; proof = await resizeImage(f, 1000); $('#pp', m).innerHTML = `<img src="${proof}" style="height:60px;border-radius:8px" alt=""><span>Photo attached</span>`; };
    $('#cf', m).onsubmit = async e => {
      e.preventDefault(); $('#cs', m).disabled = true;
      try {
        await api('/claims', { body: { found_id: it.found_id, ...Object.fromEntries(new FormData(e.target)), proof_image: proof } });
        close(); toast('Claim submitted — the security desk will review it'); route(); refreshBadges();
      } catch (err) { toast(err.message, true); $('#cs', m).disabled = false; }
    };
  });
}

// ---------------- poster ----------------
async function pagePoster(v, kind, id) {
  const it = await api(`/${kind}/${id}`);
  const url = itemUrl(kind, id);
  const date = kind === 'lost' ? it.lost_date : it.found_date;
  v.innerHTML = `<div class="row between wrap no-print" style="margin-bottom:16px"><a class="btn" href="#/${kind}/${id}">${icon('arrow-left', 'sm')}Back</a>
      <div class="row"><button class="btn" id="copy">${icon('link', 'sm')}Copy link</button><button class="btn primary" onclick="print()">${icon('printer', 'sm')}Print poster</button></div></div>
    <div class="poster">
      <div class="band ${kind}"><h1>${kind === 'lost' ? 'LOST' : 'FOUND'}</h1><span>${esc(it.ref_code)}</span></div>
      <div class="pbody">
        <div>
          <div class="pimg">${it.images.length ? `<img src="${esc(it.images[0].file_path)}" alt="">` : icon(it.icon, 'xl')}</div>
          <h2>${esc(it.title)}</h2>
          <p style="margin-top:8px;font-size:15px">${esc(it.description)}</p>
          <dl><dt>Category</dt><dd>${esc(it.category)}</dd><dt>${kind === 'lost' ? 'Last seen' : 'Found at'}</dt><dd>${esc(it.location)}, ${esc(it.building)}</dd>
            <dt>Date</dt><dd>${fmtDate(date)}</dd>${it.color ? `<dt>Colour</dt><dd>${esc(it.color)}</dd>` : ''}
            ${kind === 'lost' && it.reward_amount ? `<dt>Reward</dt><dd>${money(it.reward_amount)}</dd>` : ''}
            ${kind === 'found' ? `<dt>Collect from</dt><dd>${it.custody_state === 'with_finder' ? 'Contact via CampusTrace' : esc(it.storage_point)}</dd>` : ''}</dl>
        </div>
        <div class="qr"><img src="/api/qr?text=${encodeURIComponent(url)}" alt="QR code"><p>Scan to ${kind === 'lost' ? 'report a sighting' : 'claim this item'}</p><p class="mono" style="font-size:11px;word-break:break-all">${esc(url)}</p></div>
      </div>
      <div class="foot"><span><b>CampusTrace</b> · ${esc(S.meta.settings.campus_name || '')} Lost & Found</span><span>${kind === 'found' ? 'Ownership is verified before hand-over' : 'Do not hand items to strangers — use the desk'}</span></div>
    </div>`;
  $('#copy').onclick = () => copyText(url);
}

// ---------------- my listings ----------------
async function pageMine(v, q) {
  const tab = q.tab === 'found' ? 'found' : 'lost';
  const rows = await api(`/${tab}?mine=1`);
  v.innerHTML = `<div class="page-head"><div><div class="eyebrow">${icon('clipboard-list', 'sm')}My listings</div><h1>Everything you have listed</h1><p>Edit, close or delete your reports, add photos, and hand found items in at a desk.</p></div>
      <div class="seg"><a href="#/mine?tab=lost" class="${tab === 'lost' ? 'on' : ''}">Lost by me</a><a href="#/mine?tab=found" class="${tab === 'found' ? 'on' : ''}">Found by me</a></div></div>
    ${rows.length ? `<div class="card rows">${rows.map(i => itemRow(i, tab)).join('')}</div>`
      : `<div class="card">${emptyState('clipboard-list', 'Nothing here yet', tab === 'lost' ? 'Lost something? File a report and matching starts right away.' : 'Found something? List it so the owner can find it.', `<a class="btn ${tab}" href="#/report/${tab}">${tab === 'lost' ? 'Report lost item' : 'List found item'}</a>`)}</div>`}`;
}

// ---------------- matches, claims, history ----------------
async function pageMatches(v, all = false) {
  const rows = await api('/matches' + (all ? '?all=1' : ''));
  v.innerHTML = `<div class="page-head"><div><div class="eyebrow">${icon('git-compare-arrows', 'sm')}Match ledger</div>
      <h1>${all ? 'All open match suggestions' : 'Matches for your lost items'}</h1>
      <p>Each pair is scored out of 100 on category, location (incl. GPS distance), date and description keywords.</p></div></div>
    <div class="card">${rows.length ? rows.map(m => matchRow(m, { wide: true })).join('') : emptyState('radar', 'No matches yet', 'File a lost report — the engine runs every time a new found item is listed.', '<a class="btn lost" href="#/report/lost">Report lost item</a>')}</div>`;
}

async function pageClaims(v) {
  const rows = await api('/claims/mine');
  v.innerHTML = `<div class="page-head"><div><div class="eyebrow">${icon('file-check', 'sm')}My claims</div><h1>Claims you have filed</h1>
      <p>Approved claims show a pickup code. Show it with your university ID at the desk.</p></div></div>
    ${rows.length ? `<div class="stack">${rows.map(c => `<div class="card card-pad">
      <div class="row between wrap" style="gap:16px">
        <div class="cell-item"><div class="ic">${icon(c.icon)}</div><div><b><a href="#/found/${c.found_id}">${esc(c.item_title)}</a></b><small>${esc(c.found_ref)} · Claim #${c.claim_id} · ${ago(c.created_at)}</small></div></div>
        ${claimStepper(c.status)}
      </div>
      ${c.status === 'approved' ? `<div class="alert ok" style="margin-top:14px">${icon('map-pin', 'sm')}<div><b>Ready for collection</b> ${c.custody_state === 'with_finder' ? '— the desk will arrange hand-over with the finder.' : `at ${esc(c.storage_point)} (${esc(c.open_hours)}).`} Show this code and your university ID:<div class="mono" style="font-size:28px;font-weight:600;letter-spacing:.2em;margin-top:6px">${esc(c.pickup_code || '')}</div><small class="muted">Do not share this code with anyone.</small></div></div>` : ''}
      ${c.status === 'rejected' && c.remarks ? `<div class="alert danger" style="margin-top:14px">${icon('circle-x', 'sm')}<div><b>Reason:</b> ${esc(c.remarks)}</div></div>` : ''}
      ${c.status === 'pending' ? `<div class="row between wrap" style="margin-top:14px"><span class="muted small">Under review by the security desk.</span><button class="btn sm ghost danger" data-wd="${c.claim_id}">Withdraw claim</button></div>` : ''}
    </div>`).join('')}</div>` : `<div class="card">${emptyState('file-search', 'No claims yet', 'Browse found items and claim anything that belongs to you.', '<a class="btn primary" href="#/browse/found">Browse found items</a>')}</div>`}`;
  $$('[data-wd]').forEach(b => b.onclick = async () => {
    if (!await confirmBox('Withdraw this claim?', 'The item is released for other claimants.', 'Withdraw', true)) return;
    try { await api(`/claims/${b.dataset.wd}/withdraw`, { method: 'POST' }); toast('Claim withdrawn'); route(); } catch (e) { toast(e.message, true); }
  });
}

async function pageHistory(v) {
  const rows = await api('/returns');
  v.innerHTML = `<div class="page-head"><div><div class="eyebrow">${icon('history', 'sm')}Return history</div>
      <h1>${isStaff() ? 'Every item returned to its owner' : 'Returns you were part of'}</h1><p>Permanent record of verified hand-overs — as owner or as finder.</p></div>
      ${isStaff() ? `<a class="btn" href="/api/admin/export/returns">${icon('download', 'sm')}Export CSV</a>` : ''}</div>
    <div class="card">${rows.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Item</th><th>Returned to</th><th>Found by</th><th>Verified via</th><th>Turnaround</th><th>Returned on</th></tr></thead><tbody>
      ${rows.map(r => `<tr class="clickable" data-href="#/found/${r.found_id}">
        <td><div class="cell-item"><div class="ic">${icon(r.icon)}</div><div><b>${esc(r.title)}</b><small>${esc(r.found_ref)} · ${esc(r.found_location)}</small></div></div></td>
        <td>${esc(r.returned_to)}<div class="faint mono" style="font-size:11.5px">${esc(r.roll_no || '')}</div></td>
        <td>${esc(r.found_by)}</td>
        <td>${chip('outline', label(r.verification_method || '—'))}<div class="faint" style="font-size:12px">${esc(r.verified_by || '')}</div></td>
        <td class="mono">${r.days_to_return ?? '—'} day${r.days_to_return === 1 ? '' : 's'}</td>
        <td>${fmtDate(r.returned_at)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('history', 'No returns yet', 'Completed hand-overs are recorded here.')}</div>`;
  bindRowLinks(v);
}

// ---------------- profile ----------------
async function pageProfile(v) {
  const p = await api('/profile');
  const u = p.user, st = p.stats, c = p.counts;
  v.innerHTML = `<div class="card profile-head">
      <div class="avatar lg">${initials(u.full_name)}</div>
      <div style="flex:1;min-width:200px"><h2>${esc(u.full_name)}</h2><p class="muted">${esc(u.email)}${u.roll_no ? ' · ' + esc(u.roll_no) : ''}</p>
        <div class="row wrap" style="margin-top:8px">${chip(u.role === 'student' ? 'outline' : u.role, u.role)}${u.is_blocked ? chip('blocked') : ''}${u.department ? chip('outline', u.department) : ''}</div></div>
      <div><div class="muted small">Trust score</div>${trustMeter(u.trust_score)}</div>
    </div>
    <div class="stat-tiles" style="margin-top:14px">
      <div><b>${c.lost}</b><small>Lost reports</small></div><div><b>${c.found}</b><small>Items found</small></div>
      <div><b>${c.helped}</b><small>Owners helped</small></div><div><b>${st.successful_claims}</b><small>Items recovered</small></div>
    </div>
    <div class="grid-2" style="margin-top:16px;align-items:start">
      <form class="card" id="pf"><div class="card-head"><h3>${icon('user-round-pen', 'sm')}Edit profile</h3></div><div class="card-pad stack">
        <label class="field"><span>Full name</span><input class="input" name="full_name" value="${esc(u.full_name)}" required></label>
        <div class="grid-2"><label class="field"><span>Phone</span><input class="input" name="phone" value="${esc(u.phone || '')}" inputmode="numeric"></label>
          <label class="field"><span>Department</span><input class="input" name="department" value="${esc(u.department || '')}"></label></div>
        <label class="field"><span>Hostel / residence</span><input class="input" name="hostel" value="${esc(u.hostel || '')}"></label>
        <label class="check"><input type="checkbox" name="show_phone" value="1" ${u.show_phone ? 'checked' : ''}><div><b>Show my phone on my listings</b><div class="muted small">Lets finders and owners call you directly</div></div></label>
        <button class="btn primary">Save profile</button></div></form>
      <div class="stack">
        <form class="card" id="pw"><div class="card-head"><h3>${icon('key-round', 'sm')}Change password</h3></div><div class="card-pad stack">
          <label class="field"><span>Current password</span><input class="input" type="password" name="current" required autocomplete="current-password"></label>
          <label class="field"><span>New password</span><input class="input" type="password" name="next" required minlength="6" autocomplete="new-password"></label>
          <button class="btn">Update password</button></div></form>
        <div class="card"><div class="card-head"><h3>${icon('settings', 'sm')}Preferences</h3></div><div class="card-pad stack" style="gap:10px">
          <div class="row between"><span>Dark mode</span><button class="btn sm" id="tt">${document.documentElement.dataset.theme === 'dark' ? 'On' : 'Off'}</button></div>
          <div class="row between"><span>Listing layout</span><div class="seg"><button data-view="grid" class="${S.view === 'grid' ? 'on' : ''}">Grid</button><button data-view="list" class="${S.view === 'list' ? 'on' : ''}">List</button></div></div>
          <div class="row wrap" style="margin-top:6px"><a class="btn sm" href="#/mine">${icon('clipboard-list', 'sm')}My listings</a><a class="btn sm" href="#/claims">${icon('file-check', 'sm')}My claims</a><a class="btn sm" href="#/matches">${icon('git-compare-arrows', 'sm')}Matches</a><a class="btn sm" href="#/history">${icon('history', 'sm')}History</a></div>
          <button class="btn danger" id="lo">${icon('log-out', 'sm')}Sign out</button>
        </div></div>
      </div>
    </div>`;
  $('#pf').onsubmit = async e => { e.preventDefault(); try { const r = await api('/profile', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); S.me = r.user; toast('Profile saved'); route(); } catch (err) { toast(err.message, true); } };
  $('#pw').onsubmit = async e => { e.preventDefault(); try { await api('/profile/password', { body: Object.fromEntries(new FormData(e.target)) }); toast('Password updated'); e.target.reset(); } catch (err) { toast(err.message, true); } };
  $('#tt').onclick = toggleTheme;
  $$('[data-view]').forEach(b => b.onclick = () => { S.view = b.dataset.view; localStorage.setItem('ct_view', S.view); route(); });
  $('#lo').onclick = async () => { await api('/auth/logout', { method: 'POST' }); S.me = null; go('#/login'); };
}

async function pageNotifications(v) {
  const n = await api('/notifications');
  v.innerHTML = `<div class="page-head"><div><h1>Notifications</h1></div>${n.unread ? '<button class="btn sm" id="readall">Mark all read</button>' : ''}</div><div class="card" id="nl">${notifList(n.items)}</div>`;
  $('#readall')?.addEventListener('click', async () => { await api('/notifications/read', { body: {} }); refreshBadges(); route(); });
  bindNotifs($('#nl'));
}

// ---------------- how it works (also available before sign-in) ----------------
function helpHtml() {
  const block = (ic, color, title, steps) => `<div class="card card-pad"><div class="row" style="margin-bottom:14px"><div class="ic" style="width:42px;height:42px;border-radius:11px;display:grid;place-items:center;background:${color};color:#fff">${icon(ic)}</div><h3 style="font-size:18px">${title}</h3></div>
    <ol class="timeline" style="list-style:none">${steps.map(([h, d]) => `<li><b>${h}</b><p>${d}</p></li>`).join('')}</ol></div>`;
  return `<div class="page-head"><div><div class="eyebrow">${icon('circle-help', 'sm')}How it works</div><h1>Lost something? Found something?</h1>
      <p>CampusTrace is the online lost & found desk of ${esc(S.meta?.settings?.campus_name || 'the university')}. Here is exactly what to do.</p></div></div>
    <div class="grid-2" style="align-items:start">
      ${block('search-x', '#b9461d', 'I lost something', [
        ['Sign in', 'Create an account with your university roll number, or sign in.'],
        ['Tap “I lost something”', 'Give a title, category, colour and brand. Add photos if you have any.'],
        ['Pin where you lost it', 'Choose the place and tap the map (or “Use my location”).'],
        ['Add a private detail', 'Something only you know — scratches, wallpaper, what was inside. Only staff see it.'],
        ['Wait for a match', 'When someone lists a similar found item you get a notification with a match score.'],
      ])}
      ${block('hand-heart', '#0d7360', 'I found something', [
        ['Tap “I found something”', 'Describe the item and add photos — do not show card numbers or private contents.'],
        ['Pin where you found it', 'Choose the place and tap the exact spot on the map.'],
        ['Write a secret detail', 'One detail only the real owner would know. It is never shown publicly.'],
        ['Hand it in', 'Leave it at the lost & found desk, or keep it for now and hand it in later from the item page.'],
        ['Done', 'The owner is matched automatically. You are notified when it is returned.'],
      ])}
      ${block('file-check', '#1b4332', 'Claiming your item', [
        ['Open the found item', 'From your matches, the found list, or the campus map.'],
        ['Tap “This is mine — claim it”', 'Describe it and give proof only the owner would know. Add a bill or old photo if you have one.'],
        ['Staff verify', 'The desk compares your answers with the finder’s secret detail and checks your university ID.'],
        ['Get your pickup code', 'If approved, a 6-digit pickup code appears in My claims.'],
        ['Collect it', 'Show the code and your ID card at the desk. Without both, the item is not handed over.'],
      ])}
      ${block('shield-alert', '#9a6200', 'How fake claims are stopped', [
        ['Secret detail check', 'A claimant must know the detail the finder wrote down — it is never shown publicly.'],
        ['Risk score', '10 rules flag suspicious claims (no lost report, dates that do not match, many claims at once…).'],
        ['ID + pickup code', 'Hand-over needs the code sent only to the approved claimant and a matching roll number.'],
        ['Trust score', 'Every rejected claim costs 15 points. Below 25 the account is blocked automatically.'],
        ['Limits', 'Roll number is required to claim, and at most 3 claims can be pending at once.'],
      ])}
    </div>
    <div class="card card-pad" style="margin-top:16px"><div class="row wrap between"><div><b>Desk staff and admin</b><p class="muted small">Sign in at <span class="mono">${esc(location.origin)}/#/admin-login</span> to verify claims, confirm items received and hand them over.</p></div>
      ${S.me ? '<a class="btn primary" href="#/report/lost">Report a lost item</a>' : '<a class="btn primary" href="#/login">Sign in</a>'}</div></div>`;
}
function pageHelp(v) { v.innerHTML = helpHtml(); }
async function publicHelp() {
  if (!S.meta) { try { const st = await api('/public/stats'); S.meta = { settings: { campus_name: st.campus_name } }; } catch { /* ignore */ } }
  $('#app').innerHTML = `<header class="topbar" style="position:static"><a class="brand" href="#/login"><img src="/img/mark.svg" alt=""><div><b>CampusTrace</b><small>${esc(S.meta?.settings?.campus_name || '')}</small></div></a><div class="spacer"></div><a class="btn" href="#/admin-login">Staff sign in</a><a class="btn primary" href="#/login">Sign in</a></header>
    <main class="view">${helpHtml()}</main>`;
  S.meta = null;
}
