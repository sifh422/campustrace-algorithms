/* CampusTrace — core: state, utilities, shared components, maps, photos, shell, router */
'use strict';

const S = { me: null, meta: null, unread: 0, notifs: [], pending: 0, view: localStorage.getItem('ct_view') || 'grid' };
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------------- theme ----------------
function applyTheme(t) { document.documentElement.dataset.theme = t; localStorage.setItem('ct_theme', t); }
applyTheme(localStorage.getItem('ct_theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
const toggleTheme = () => { applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); route(); };

// ---------------- formatting ----------------
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (name, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="/icons.svg#${name}"/></svg>`;
const initials = n => String(n || '?').replace(/^(Dr|Mr|Ms|Mrs)\.?\s+/i, '').split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase();
const label = s => String(s || '').replace(/_/g, ' ');
const chip = (s, text) => `<span class="chip ${esc(s)}"><span class="d"></span>${esc(text || label(s))}</span>`;
const today = () => new Date().toISOString().slice(0, 10);
const money = n => '₹' + Number(n || 0).toLocaleString('en-IN');
const firstName = n => String(n || '').split(' ').filter(p => !/^dr\.?$/i.test(p))[0] || '';

function parseDate(s) {
  if (!s) return null;
  return new Date(/\d{2}:\d{2}/.test(s) ? s.replace(' ', 'T') + (s.includes('Z') ? '' : 'Z') : s + 'T00:00:00');
}
function fmtDate(s, opts = { day: 'numeric', month: 'short', year: 'numeric' }) { const d = parseDate(s); return d ? d.toLocaleDateString('en-IN', opts) : '—'; }
const fmtDT = s => fmtDate(s, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
function ago(s) {
  const d = parseDate(s); if (!d) return '';
  const sec = (Date.now() - d.getTime()) / 1000;
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  if (sec < 86400 * 7) return `${Math.floor(sec / 86400)}d ago`;
  return fmtDate(s, { day: 'numeric', month: 'short' });
}
function relDay(s) {
  if (!s) return '';
  const diff = Math.round((new Date(today()) - new Date(s)) / 86400000);
  return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : `${diff} days ago`;
}
const fmtDist = m => (m == null ? '' : m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
const gmaps = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
const gdir = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

// ---------------- api ----------------
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/auth')) { S.me = null; go('#/login'); throw new Error(data.error || 'Signed out'); }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function toast(msg, err = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.innerHTML = icon(err ? 'circle-alert' : 'circle-check', 'sm') + esc(msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 3800);
}

const go = h => { if (location.hash === h) route(); else location.hash = h; };
const qs = obj => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(obj)) if (v) p.set(k, v); const s = p.toString(); return s ? '?' + s : ''; };
const isStaff = () => S.me && ['staff', 'admin'].includes(S.me.role);
const isAdmin = () => S.me && S.me.role === 'admin';
const itemUrl = (kind, id) => `${location.origin}/#/${kind}/${id}`;

async function copyText(text, msg = 'Link copied') {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch { prompt('Copy this link', text); }
}
async function shareItem(kind, it) {
  const url = itemUrl(kind, kind === 'lost' ? it.lost_id : it.found_id);
  if (navigator.share) { try { await navigator.share({ title: `${kind === 'lost' ? 'Lost' : 'Found'}: ${it.title}`, text: `${it.ref_code} on CampusTrace`, url }); return; } catch { /* cancelled */ } }
  copyText(url);
}

// ---------------- overlays ----------------
function modal(html, onMount) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="overlay"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  const close = () => { root.innerHTML = ''; };
  $('.overlay', root).addEventListener('mousedown', e => { if (e.target.classList.contains('overlay')) close(); });
  $$('[data-close]', root).forEach(b => b.addEventListener('click', close));
  onMount && onMount($('.modal', root), close);
  return close;
}
function confirmBox(title, text, okLabel = 'Confirm', danger = false) {
  return new Promise(resolve => {
    modal(`<div class="modal-head"><h3>${esc(title)}</h3><p>${esc(text)}</p></div>
      <div class="modal-foot"><button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'danger solid' : 'primary'}" id="ok">${esc(okLabel)}</button></div>`,
    (m, close) => { $('#ok', m).onclick = () => { close(); resolve(true); }; $$('[data-close]', m).forEach(b => b.addEventListener('click', () => resolve(false))); });
  });
}
function lightbox(srcs, start = 0) {
  let i = start;
  const root = $('#modal-root');
  const draw = () => {
    root.innerHTML = `<div class="lightbox"><img src="${esc(srcs[i])}" alt="">
      <button class="icon-btn close" aria-label="Close">${icon('x')}</button>
      ${srcs.length > 1 ? `<button class="icon-btn prev" aria-label="Previous">${icon('chevron-left')}</button><button class="icon-btn next" aria-label="Next">${icon('chevron-right')}</button>` : ''}</div>`;
    const lb = $('.lightbox', root);
    lb.onclick = e => { if (e.target === lb || e.target.closest('.close')) root.innerHTML = ''; };
    $('.prev', lb)?.addEventListener('click', () => { i = (i - 1 + srcs.length) % srcs.length; draw(); });
    $('.next', lb)?.addEventListener('click', () => { i = (i + 1) % srcs.length; draw(); });
  };
  draw();
}
function reportSheet() {
  const root = $('#modal-root');
  root.innerHTML = `<div class="overlay" style="place-items:end stretch;padding:0"></div><div class="sheet"><div class="grab"></div>
    <a href="#/report/lost" style="background:var(--lost-soft)"><div class="ic" style="background:var(--lost);color:#fff">${icon('search-x', 'lg')}</div><div><b>I lost something</b><small>File a lost report — we start matching instantly</small></div></a>
    <a href="#/report/found" style="background:var(--manila-soft)"><div class="ic" style="background:var(--manila);color:#3d2d05">${icon('hand-heart', 'lg')}</div><div><b>I found something</b><small>List it and tell us who is holding it</small></div></a>
  </div>`;
  const close = () => { root.innerHTML = ''; };
  $('.overlay', root).onclick = close;
  $$('.sheet a', root).forEach(a => a.addEventListener('click', close));
}

const emptyState = (ic, title, text, action = '') => `<div class="empty">${icon(ic)}<b>${esc(title)}</b><p>${esc(text)}</p>${action}</div>`;
const loading = () => `<div class="loading"><div class="spinner"></div></div>`;

// ---------------- shared components ----------------
function mediaBox(it, kind, extra = '') {
  return `<div class="media ${it.image_path ? '' : 'ph-' + kind}">${it.image_path ? `<img src="${esc(it.image_path)}" alt="" loading="lazy">` : icon(it.icon || 'package', 'xl')}${extra}</div>`;
}
function itemCard(it, kind) {
  const id = kind === 'lost' ? it.lost_id : it.found_id;
  const date = kind === 'lost' ? it.lost_date : it.found_date;
  return `<a class="tag" href="#/${kind}/${id}">
    ${mediaBox(it, kind, `<span class="kind ${kind}">${kind}</span><span class="st">${chip(it.status)}</span>
      ${it.image_count > 1 ? `<span class="pc">${icon('images', 'sm')}${it.image_count}</span>` : ''}
      ${it.reward_amount ? `<span class="rw">${chip('reward', money(it.reward_amount) + ' reward')}</span>` : ''}`)}
    <div class="tag-body">
      <div class="tag-ref"><span>${esc(it.ref_code)}</span><span>${esc(it.category)}</span></div>
      <h4>${esc(it.title)}</h4>
      <div class="tag-meta">
        <span>${icon('map-pin', 'sm')}<span>${esc(it.location)} · ${esc(it.building)}</span></span>
        <span>${icon('calendar', 'sm')}<span>${fmtDate(date, { day: 'numeric', month: 'short' })} · ${relDay(date)}</span></span>
        ${it.distance_m != null ? `<span style="color:var(--brand)">${icon('navigation', 'sm')}<span><b>${fmtDist(it.distance_m)}</b> from you</span></span>` : ''}
      </div>
    </div>
  </a>`;
}
function itemRow(it, kind) {
  const id = kind === 'lost' ? it.lost_id : it.found_id;
  const date = kind === 'lost' ? it.lost_date : it.found_date;
  const holder = kind === 'found' ? (it.custody_state === 'with_finder' ? `With finder · ${it.finder_name}` : it.storage_point ? `${label(it.custody_state) === 'at desk' ? 'At' : 'Dropped at'} ${it.storage_point}` : '') : `Listed by ${it.owner_name}`;
  return `<a class="item-row" href="#/${kind}/${id}">${mediaBox(it, kind)}
    <div style="min-width:0"><b>${esc(it.title)}</b><small><span class="mono">${esc(it.ref_code)}</span> · ${esc(it.category)} · ${esc(it.location)}</small><small>${esc(holder)} · ${fmtDate(date, { day: 'numeric', month: 'short' })}</small></div>
    <div class="stack" style="gap:6px;align-items:flex-end">${chip(kind)}${chip(it.status)}</div></a>`;
}
function scoreRing(v, lg = false) {
  const c = v >= 75 ? 'var(--found)' : v >= 55 ? 'var(--warn)' : 'var(--muted)';
  return `<div class="score ${lg ? 'lg' : ''}" style="--v:${Math.round(v)};--c:${c}"><span>${Math.round(v)}</span></div>`;
}
function breakdown(m) {
  const rows = [['Category', m.category_score, 35], ['Location', m.location_score, 25], ['Date', m.date_score, 20], ['Keywords', m.keyword_score, 20]];
  return `<div class="breakdown">${rows.map(([n, v, max]) => `<div class="bd-row"><span>${n}</span><div class="bar"><i style="width:${(v / max) * 100}%"></i></div><span class="mono">${v}/${max}</span></div>`).join('')}
    ${m.distance_m != null ? `<div class="small muted">${icon('ruler', 'sm')} ${fmtDist(m.distance_m)} apart</div>` : ''}</div>`;
}
function matchRow(m, { wide = false, compact = false } = {}) {
  return `<div class="match ${wide ? 'wide' : ''} ${compact ? 'compact' : ''}">
    <a class="side l" href="#/lost/${m.lost_id}"><div class="ic">${icon(m.icon || 'package')}</div>
      <div style="min-width:0"><b>${esc(m.lost_title)}</b><small><span class="mono">${esc(m.lost_ref)}</span> · ${esc(m.lost_location)}</small></div></a>
    <div class="arrow">${icon('arrow-right-left')}</div>
    <a class="side f" href="#/found/${m.found_id}"><div class="ic">${icon(m.icon || 'package')}</div>
      <div style="min-width:0"><b>${esc(m.found_title)}</b><small><span class="mono">${esc(m.found_ref)}</span> · ${esc(m.found_location)}</small></div></a>
    ${wide ? breakdown(m) : ''}
    <div class="row">${scoreRing(m.score)}${m.match_status === 'confirmed' ? chip('confirmed') : `<a class="btn sm" href="#/found/${m.found_id}">Review</a>`}</div>
  </div>`;
}
function timeline(history) {
  if (!history?.length) return '<p class="muted small">No activity yet.</p>';
  return `<ul class="timeline">${history.map(h => `<li><b style="text-transform:capitalize">${h.old_status ? `${label(h.old_status)} → ${label(h.new_status)}` : `Reported · ${label(h.new_status)}`}</b><small>${fmtDT(h.changed_at)}</small></li>`).join('')}</ul>`;
}
function claimStepper(status) {
  const rejected = ['rejected', 'withdrawn'].includes(status);
  const s2 = ['approved', 'returned'].includes(status), s3 = status === 'returned';
  return `<div class="stepper">
    <div class="st done"><i>✓</i>Submitted</div><div class="ln ${s2 || rejected ? 'done' : ''}"></div>
    <div class="st ${rejected ? 'bad' : s2 ? 'done' : ''}"><i>${rejected ? '✕' : s2 ? '✓' : '2'}</i>${rejected ? label(status) : 'Verified'}</div><div class="ln ${s3 ? 'done' : ''}"></div>
    <div class="st ${s3 ? 'done' : ''}"><i>${s3 ? '✓' : '3'}</i>Handed over</div>
  </div>`;
}
function meter(value, color) {
  const c = color || (value >= 60 ? 'var(--danger)' : value >= 30 ? 'var(--warn)' : 'var(--ok)');
  return `<div class="row" style="gap:8px"><div class="meter"><i style="width:${Math.max(4, value)}%;background:${c}"></i></div><span class="mono" style="font-size:12px">${value}</span></div>`;
}
const trustMeter = v => meter(v, v < 40 ? 'var(--danger)' : v < 70 ? 'var(--warn)' : 'var(--ok)');
function bindRowLinks(root) { $$('tr[data-href]', root).forEach(r => r.onclick = () => go(r.dataset.href)); }

function locationOptions(selected) {
  return S.meta.zones.map(z => `<optgroup label="${z}">${S.meta.locations.filter(l => l.zone === z).map(l => `<option value="${l.location_id}" ${String(selected) === String(l.location_id) ? 'selected' : ''}>${esc(l.name)} — ${esc(l.building)}</option>`).join('')}</optgroup>`).join('');
}
const categoryOptions = selected => S.meta.categories.map(c => `<option value="${c.category_id}" ${String(selected) === String(c.category_id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
const deskOptions = selected => S.meta.storagePoints.map(p => `<option value="${p.point_id}" ${String(selected) === String(p.point_id) ? 'selected' : ''}>${esc(p.name)}</option>`).join('');

// ---------------- maps (Leaflet + OpenStreetMap; links open Google Maps) ----------------
function campusCenter() {
  const s = S.meta?.settings || {};
  return [Number(s.campus_lat) || 30.781156, Number(s.campus_lng) || 76.617657];
}
function campusBoundary() {
  try { return JSON.parse(S.meta?.settings?.campus_boundary || 'null'); } catch { return null; }
}
function pinIcon(kind, ic) {
  const glyph = ic || (kind === 'lost' ? 'search-x' : kind === 'found' ? 'package-check' : kind === 'desk' ? 'archive' : 'map-pin');
  return L.divIcon({ className: '', html: `<div class="pin ${kind === 'desk' ? 'deskpin' : kind}">${icon(glyph)}</div>`, iconSize: [30, 30], iconAnchor: kind === 'desk' ? [15, 15] : [15, 30], popupAnchor: [0, -28] });
}
function makeMap(el, { center, zoom, scroll = true } = {}) {
  if (!window.L) { el.innerHTML = `<div class="empty">${icon('map')}<b>Map unavailable</b></div>`; return null; }
  const map = L.map(el, { scrollWheelZoom: scroll, zoomControl: true, attributionControl: true }).setView(center || campusCenter(), zoom || Number(S.meta?.settings?.campus_zoom) || 16);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  const boundary = campusBoundary();
  if (boundary?.length > 2) L.polygon(boundary, { color: '#1b4332', weight: 2, dashArray: '6 5', fillColor: '#1b4332', fillOpacity: 0.06, interactive: false }).addTo(map);
  setTimeout(() => map.invalidateSize(), 60);
  return map;
}
function pinPopup(p) {
  return `<a class="pop" href="#/${p.kind}/${p.item_id}">${mediaBox(p, p.kind)}<div><b>${esc(p.title)}</b><small>${esc(p.ref_code)} · ${esc(p.location)}</small><small>${p.kind === 'lost' ? 'Lost' : 'Found'} ${relDay(p.item_date).toLowerCase()}</small></div></a>`;
}
// map picker for report forms: returns a controller
function mapPicker(el, { lat, lng, onPick }) {
  const map = makeMap(el, { center: lat ? [lat, lng] : campusCenter(), zoom: 17 });
  if (!map) return { setPlace() {}, clear() {} };
  let marker = null;
  const place = (ll, notify = true) => {
    if (marker) marker.setLatLng(ll); else marker = L.marker(ll, { icon: pinIcon('pick'), draggable: true }).addTo(map).on('dragend', () => onPick(marker.getLatLng()));
    if (notify) onPick(L.latLng(ll));
  };
  if (lat) place([lat, lng], false);
  map.on('click', e => place(e.latlng));
  return {
    map,
    setPlace(ll) { map.setView(ll, 18); place(ll); },
    center(ll) { map.setView(ll, 18); },
  };
}

// ---------------- photos ----------------
function resizeImage(file, max = 1280) {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.84));
    };
    img.onerror = reject; img.src = url;
  });
}
// photo picker: existing (from server) + new (data URLs). Returns { get(): newImages }
function photoPicker(root, { existing = [], max = 6, onDeleteExisting } = {}) {
  let fresh = [];
  let current = [...existing];
  const draw = () => {
    const total = current.length + fresh.length;
    root.innerHTML = `<div class="photo-grid">
      ${current.map((p, i) => `<div class="ph"><img src="${esc(p.file_path)}" alt="">${i === 0 ? '<span class="cover">Cover</span>' : ''}<button type="button" class="x" data-old="${p.image_id}" aria-label="Remove">${icon('x')}</button></div>`).join('')}
      ${fresh.map((src, i) => `<div class="ph"><img src="${src}" alt="">${!current.length && i === 0 ? '<span class="cover">Cover</span>' : ''}<button type="button" class="x" data-new="${i}" aria-label="Remove">${icon('x')}</button></div>`).join('')}
      ${total < max ? `<label class="photo-add">${icon('image-plus', 'lg')}Add photos<input type="file" accept="image/*" multiple hidden data-pick></label>
        <label class="photo-add">${icon('camera', 'lg')}Camera<input type="file" accept="image/*" capture="environment" hidden data-pick></label>` : ''}
    </div><small class="muted" style="display:block;margin-top:8px">${total}/${max} photos · first photo is the cover · resized automatically</small>`;
    $$('[data-pick]', root).forEach(inp => inp.onchange = async e => {
      const files = [...e.target.files].slice(0, max - current.length - fresh.length);
      for (const f of files) { try { fresh.push(await resizeImage(f)); } catch { toast('Could not read one of the images', true); } }
      draw();
    });
    $$('[data-new]', root).forEach(b => b.onclick = () => { fresh.splice(Number(b.dataset.new), 1); draw(); });
    $$('[data-old]', root).forEach(b => b.onclick = async () => {
      if (!await confirmBox('Delete this photo?', 'It will be removed from the report permanently.', 'Delete', true)) return;
      try { await onDeleteExisting(Number(b.dataset.old)); current = current.filter(p => p.image_id !== Number(b.dataset.old)); draw(); } catch (err) { toast(err.message, true); }
    });
  };
  draw();
  return { get: () => fresh };
}

// ---------------- layout ----------------
function shell(active) {
  const link = (href, ic, text, key, count) => `<a class="nav-link ${active === key ? 'active' : ''}" href="${href}">${icon(ic)}${text}${count ? `<span class="count">${count}</span>` : ''}</a>`;
  const bn = (href, ic, text, keys) => `<a href="${href}" class="${keys.includes(active) ? 'on' : ''}">${icon(ic)}${text}</a>`;
  return `<div class="shell" id="shell">
    <aside class="sidebar">
      <a class="brand" href="#/home"><img src="/img/mark.svg" alt=""><div><b>CampusTrace</b><small>${esc(S.meta?.settings?.campus_name || 'Lost & Found')}</small></div></a>
      <div class="side-cta">
        <a class="lost" href="#/report/lost">${icon('search-x')}I lost something<small>File a report</small></a>
        <a class="found" href="#/report/found">${icon('hand-heart')}I found something<small>List it</small></a>
      </div>
      <nav class="nav-group">
        <div class="nav-label">Explore</div>
        ${link('#/home', 'house', 'Home', 'home')}
        ${link('#/browse/found', 'package-search', 'Found items', 'found')}
        ${link('#/browse/lost', 'search-x', 'Lost items', 'lost')}
        ${link('#/map', 'map', 'Campus map', 'map')}
        ${link('#/help', 'circle-help', 'How it works', 'help')}
      </nav>
      <nav class="nav-group">
        <div class="nav-label">My activity</div>
        ${link('#/mine', 'clipboard-list', 'My listings', 'mine')}
        ${link('#/matches', 'git-compare-arrows', 'My matches', 'matches')}
        ${link('#/claims', 'file-check', 'My claims', 'claims')}
        ${link('#/history', 'history', 'Return history', 'history')}
        ${link('#/profile', 'user-round', 'Profile & settings', 'profile')}
      </nav>
      ${isStaff() ? `<nav class="nav-group">
        <div class="nav-label">Security desk</div>
        ${link('#/admin', 'chart-column', 'Overview', 'admin')}
        ${link('#/admin/claims', 'shield-check', 'Claims queue', 'aclaims', S.pending || '')}
        ${link('#/admin/custody', 'archive', 'Custody desk', 'custody', S.awaiting || '')}
        ${link('#/admin/matches', 'radar', 'All matches', 'amatches')}
      </nav>` : ''}
      ${isAdmin() ? `<nav class="nav-group">
        <div class="nav-label">Administration</div>
        ${link('#/admin/users', 'users', 'Users', 'users')}
        ${link('#/admin/catalog', 'tags', 'Places, desks & categories', 'catalog')}
      </nav>` : ''}
      <div class="side-foot">
        <a href="#/profile" class="avatar">${initials(S.me.full_name)}</a>
        <div class="who"><b>${esc(S.me.full_name)}</b><small>${esc(S.me.role)}${S.me.roll_no ? ' · ' + esc(S.me.roll_no) : ''}</small></div>
        <button class="icon-btn" id="logout" title="Sign out">${icon('log-out')}</button>
      </div>
    </aside>
    <div class="drawer-scrim" id="scrim"></div>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn menu-btn" id="menu" aria-label="Menu">${icon('menu')}</button>
        <a class="mobile-brand" href="#/home"><img src="/img/mark.svg" alt="">CampusTrace</a>
        <form class="search" id="gsearch">${icon('search', 'sm')}<input name="q" placeholder="Search items — “black wallet”, “FND-00012”…" autocomplete="off"></form>
        <div class="spacer"></div>
        <button class="icon-btn mobile-search hide" id="msearch" aria-label="Search">${icon('search')}</button>
        <button class="icon-btn" id="theme" title="Toggle dark mode">${icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')}</button>
        <button class="icon-btn" id="bell" title="Notifications">${icon('bell')}${S.unread ? `<span class="dot">${S.unread}</span>` : ''}</button>
      </header>
      <main class="view" id="view">${loading()}</main>
    </div>
    <nav class="bottom-nav">
      ${bn('#/home', 'house', 'Home', ['home'])}
      ${bn('#/browse/found', 'search', 'Browse', ['found', 'lost'])}
      <button class="fab" id="fab" aria-label="Report">${'<span>' + icon('plus') + '</span>'}</button>
      ${bn('#/map', 'map', 'Map', ['map'])}
      ${bn('#/profile', 'user-round', 'Me', ['profile', 'mine', 'claims', 'matches', 'history'])}
    </nav>
  </div>
  <div id="notif-holder"></div>`;
}

// Search-box autocomplete: words come from a trie of all open reports on the server (/api/search/suggest).
function attachSuggest(input, onPick) {
  if (!input) return;
  const box = document.createElement('div');
  box.className = 'suggest hide';
  input.parentElement.style.position = 'relative';
  input.parentElement.append(box);
  let timer, active = -1, items = [];
  const close = () => { box.classList.add('hide'); active = -1; };
  const draw = () => {
    box.innerHTML = items.map((w, i) => `<button type="button" class="${i === active ? 'on' : ''}" data-i="${i}">${icon('search', 'sm')}${esc(w)}</button>`).join('');
    box.classList.toggle('hide', !items.length);
    $$('button', box).forEach(b => b.onmousedown = e => { e.preventDefault(); input.value = items[b.dataset.i]; close(); onPick(input.value); });
  };
  input.setAttribute('autocomplete', 'off');
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { items = []; return draw(); }
    timer = setTimeout(async () => { try { items = (await api('/search/suggest' + qs({ q }))).suggestions; active = -1; draw(); } catch { /* ignore */ } }, 180);
  });
  input.addEventListener('keydown', e => {
    if (box.classList.contains('hide')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; draw(); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); input.value = items[active]; close(); onPick(input.value); }
    else if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
}

function mountShell(active) {
  $('#app').innerHTML = shell(active);
  const sh = $('#shell');
  $('#logout').onclick = async () => { await api('/auth/logout', { method: 'POST' }); S.me = null; go('#/login'); };
  $('#gsearch').onsubmit = e => { e.preventDefault(); $('#gsearch').classList.remove('open'); go('#/browse/found' + qs({ q: e.target.q.value.trim(), all: '' })); };
  attachSuggest($('#gsearch input'), w => go('#/browse/found' + qs({ q: w })));
  $('#bell').onclick = toggleNotifs;
  $('#theme').onclick = toggleTheme;
  $('#menu').onclick = () => sh.classList.add('drawer-open');
  $('#scrim').onclick = () => sh.classList.remove('drawer-open');
  $$('.sidebar a').forEach(a => a.addEventListener('click', () => sh.classList.remove('drawer-open')));
  $('#fab').onclick = reportSheet;
  const ms = $('#msearch');
  if (matchMedia('(max-width: 900px)').matches) ms.classList.remove('hide');
  ms.onclick = () => { $('#gsearch').classList.add('open'); $('#gsearch input').focus(); };
  $('#gsearch input').addEventListener('blur', () => setTimeout(() => $('#gsearch')?.classList.remove('open'), 150));
  return $('#view');
}

async function refreshBadges() {
  try {
    const n = await api('/notifications');
    S.unread = n.unread; S.notifs = n.items;
    const b = $('#bell'); if (b) b.innerHTML = icon('bell') + (S.unread ? `<span class="dot">${S.unread}</span>` : '');
  } catch { /* ignore */ }
}

const NOTIF_ICONS = { match: 'sparkles', claim: 'file-text', verification: 'shield-check', return: 'package-check', comment: 'message-circle', custody: 'archive', system: 'info' };
function notifList(items) {
  return items.length ? items.map(n => `<div class="notif ${n.is_read ? '' : 'unread'}" data-id="${n.notification_id}" data-link="${esc(n.link || '')}">
      <div class="ic ${n.type}">${icon(NOTIF_ICONS[n.type] || 'bell', 'sm')}</div>
      <div><b>${esc(n.title)}</b><p>${esc(n.message)}</p><small>${ago(n.created_at)}</small></div></div>`).join('')
    : emptyState('bell-off', 'All caught up', 'New matches, claim updates and comments show up here.');
}
function bindNotifs(root, after) {
  $$('.notif', root).forEach(n => n.onclick = async () => {
    await api('/notifications/read', { body: { id: Number(n.dataset.id) } });
    after && after(); refreshBadges();
    if (n.dataset.link) go(n.dataset.link);
  });
}
async function toggleNotifs() {
  if (matchMedia('(max-width: 900px)').matches) return go('#/notifications');
  const holder = $('#notif-holder');
  if (S.notifOpen) { holder.innerHTML = ''; S.notifOpen = false; return; }
  await refreshBadges();
  S.notifOpen = true;
  holder.innerHTML = `<div class="card notif-panel"><div class="card-head"><h3>Notifications</h3>${S.unread ? '<button class="btn ghost sm" id="readall">Mark all read</button>' : ''}</div>${notifList(S.notifs)}</div>`;
  const close = () => { holder.innerHTML = ''; S.notifOpen = false; };
  $('#readall')?.addEventListener('click', async () => { await api('/notifications/read', { body: {} }); close(); refreshBadges(); });
  bindNotifs(holder, close);
}
document.addEventListener('mousedown', e => {
  if (S.notifOpen && !e.target.closest('.notif-panel') && !e.target.closest('#bell')) { $('#notif-holder').innerHTML = ''; S.notifOpen = false; }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { $('#modal-root').innerHTML = ''; $('#shell')?.classList.remove('drawer-open'); } });

// ---------------- router ----------------
async function route() {
  const [pathPart, query = ''] = location.hash.slice(1).split('?');
  const parts = pathPart.split('/').filter(Boolean);
  const q = Object.fromEntries(new URLSearchParams(query));
  $('#modal-root').innerHTML = '';
  S.notifOpen = false;

  if (!S.me) {
    if (parts[0] === 'help') return publicHelp();
    return authPage(parts[0] === 'register' ? 'register' : parts[0] === 'admin-login' ? 'admin' : 'login');
  }
  if (parts[0] === 'admin-login') return go(isStaff() ? '#/admin' : '#/home');
  if (['login', 'register', 'dashboard'].includes(parts[0]) || !parts.length) return go('#/home');

  const [a, b, c] = parts;
  const table = {
    home: ['home', v => pageHome(v)],
    browse: [b === 'lost' ? 'lost' : 'found', v => pageBrowse(v, b === 'lost' ? 'lost' : 'found', q)],
    map: ['map', v => pageMap(v, q)],
    report: ['', v => pageReport(v, b === 'found' ? 'found' : 'lost')],
    edit: ['', v => pageReport(v, b === 'found' ? 'found' : 'lost', c)],
    lost: ['lost', v => pageLost(v, b)],
    found: ['found', v => pageFound(v, b)],
    poster: ['', v => pagePoster(v, b, c)],
    mine: ['mine', v => pageMine(v, q)],
    matches: ['matches', v => pageMatches(v)],
    claims: ['claims', v => pageClaims(v)],
    history: ['history', v => pageHistory(v)],
    profile: ['profile', v => pageProfile(v)],
    help: ['help', v => pageHelp(v)],
    notifications: ['', v => pageNotifications(v)],
  };
  const adminTable = {
    undefined: ['admin', v => pageAdmin(v)],
    claims: ['aclaims', v => (c ? pageAdminClaim(v, c) : pageAdminClaims(v, q))],
    custody: ['custody', v => pageCustody(v)],
    matches: ['amatches', v => pageMatches(v, true)],
    users: ['users', v => pageUsers(v)],
    catalog: ['catalog', v => pageCatalog(v, q)],
  };
  let entry = a === 'admin' ? (isStaff() ? adminTable[b] : null) : table[a];
  if (a === 'admin' && ['users', 'catalog'].includes(b) && !isAdmin()) entry = null;
  if (!entry) entry = ['', v => { v.innerHTML = `<div class="card">${emptyState('map-pinned', 'Page not found', 'This page does not exist or you do not have access.', '<a class="btn" href="#/home">Back home</a>')}</div>`; }];

  const v = mountShell(entry[0]);
  window.scrollTo(0, 0);
  try { await entry[1](v); } catch (e) { console.error(e); v.innerHTML = `<div class="card">${emptyState('circle-alert', 'Could not load this page', e.message)}</div>`; }
}

async function boot() {
  const [meta, notifs] = await Promise.all([api('/meta'), api('/notifications')]);
  S.meta = meta; S.unread = notifs.unread; S.notifs = notifs.items;
  if (isStaff()) {
    try { const o = await api('/admin/overview'); S.pending = o.totals.pending; S.awaiting = o.totals.awaiting_receipt; } catch { S.pending = 0; }
  }
}

window.addEventListener('hashchange', route);
window.addEventListener('load', async () => {
  try { const r = await api('/auth/me'); S.me = r.user; if (S.me) await boot(); } catch { S.me = null; }
  route();
  setInterval(() => { if (S.me) refreshBadges(); }, 30000);
});
