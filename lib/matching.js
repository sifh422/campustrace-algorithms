// ---------------------------------------------------------------------------
// Matching engine
//   score (0-100) = category (35) + location (25) + date (20) + keywords (20)
//
//   Location is scored from the place AND the GPS pins:
//     same place 25 · within 100 m 20 · same building 15 · within 300 m 12 · same zone 8
//   Distance is computed inside SQL with the haversine formula.
//   Keyword similarity (colour / brand / description words) is scored in JS.
// ---------------------------------------------------------------------------
const { all, get, run } = require('./db');
const { notify } = require('./notify');

const MIN_SCORE = 45;
const NOTIFY_SCORE = 55;

const CANDIDATE_SQL = (where) => `
SELECT x.*,
       CASE WHEN x.same_place = 1            THEN 25
            WHEN x.distance_m <= 100         THEN 20
            WHEN x.same_building = 1         THEN 15
            WHEN x.distance_m <= 300         THEN 12
            WHEN x.same_zone = 1             THEN 8
            ELSE 0 END AS location_score
FROM (
  SELECT li.lost_id, f.found_id, li.user_id AS owner_id, li.ref_code AS l_ref, f.ref_code AS f_ref,
         li.title AS l_title, li.description AS l_desc, li.color AS l_color, li.brand AS l_brand,
         f.title  AS f_title, f.description  AS f_desc, f.color  AS f_color, f.brand  AS f_brand,
         CASE WHEN f.category_id = li.category_id THEN 35 ELSE 0 END AS category_score,
         CASE WHEN julianday(f.found_date) - julianday(li.lost_date) <= 1  THEN 20
              WHEN julianday(f.found_date) - julianday(li.lost_date) <= 3  THEN 15
              WHEN julianday(f.found_date) - julianday(li.lost_date) <= 7  THEN 10
              WHEN julianday(f.found_date) - julianday(li.lost_date) <= 14 THEN 6
              ELSE 2 END AS date_score,
         (f.location_id = li.location_id) AS same_place,
         (fl.building = ll.building)      AS same_building,
         (fl.zone = ll.zone)              AS same_zone,
         ROUND(6371000 * acos(MIN(1, MAX(-1,
              sin(radians(COALESCE(li.latitude, ll.latitude))) * sin(radians(COALESCE(f.latitude, fl.latitude)))
            + cos(radians(COALESCE(li.latitude, ll.latitude))) * cos(radians(COALESCE(f.latitude, fl.latitude)))
            * cos(radians(COALESCE(f.longitude, fl.longitude) - COALESCE(li.longitude, ll.longitude))))))) AS distance_m
  FROM Lost_Items li
  JOIN Locations ll ON ll.location_id = li.location_id
  JOIN Found_Items f ON f.status IN ('available', 'claim_pending')
  JOIN Locations fl ON fl.location_id = f.location_id
  WHERE li.status IN ('open', 'matched')
    AND li.user_id <> f.user_id
    AND julianday(f.found_date) - julianday(li.lost_date) BETWEEN -1 AND 45
    AND ${where}
) x`;

const { tokens, fuzzyOverlap, editDistance, topK } = require('./algorithms');
const TOP_K = 10;   // keep only the K best candidates per report (min-heap, O(n log K))

const norm = s => String(s || '').trim().toLowerCase();
// colour / brand: exact, containment, or one typo (edit distance ≤ 1)
const sameish = (a, b) => a && b && (a === b || a.includes(b) || b.includes(a) || (Math.min(a.length, b.length) >= 4 && editDistance(a, b, 1) <= 1));

// Keyword score (max 20): colour 6 + brand 6 + shared words (exact via hash set, typos via edit distance) up to 8
function keywordScore(c) {
  let score = 0;
  const common = [];
  if (sameish(norm(c.l_color), norm(c.f_color))) { score += 6; common.push(norm(c.f_color)); }
  if (sameish(norm(c.l_brand), norm(c.f_brand))) { score += 6; common.push(norm(c.f_brand)); }
  const { exact, fuzzy } = fuzzyOverlap(tokens(c.l_title, c.l_desc), tokens(c.f_title, c.f_desc));
  const words = exact.filter(t => !common.includes(t));
  score += Math.min(8, words.length * 2 + fuzzy.length * 1.5);
  return { score: Math.min(20, Math.round(score * 2) / 2), terms: [...common, ...words, ...fuzzy].slice(0, 8) };
}

// 1) score every candidate pair, 2) keep the Top-K with a min-heap, 3) store them
function scoreCandidate(c) {
  const kw = keywordScore(c);
  if (c.category_score === 0 && kw.score < 12) return null;
  const total = c.category_score + c.location_score + c.date_score + kw.score;
  return total < MIN_SCORE ? null : { c, kw, total };
}

function store({ c, kw, total }) {
  const existing = get('SELECT match_id, status FROM Match_Records WHERE lost_id = ? AND found_id = ?', c.lost_id, c.found_id);
  if (existing && existing.status !== 'suggested') return null;
  run(`INSERT INTO Match_Records (lost_id, found_id, score, category_score, location_score, date_score, keyword_score, distance_m, matched_terms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (lost_id, found_id) DO UPDATE SET
         score = excluded.score, category_score = excluded.category_score, location_score = excluded.location_score,
         date_score = excluded.date_score, keyword_score = excluded.keyword_score, distance_m = excluded.distance_m,
         matched_terms = excluded.matched_terms`,
    c.lost_id, c.found_id, total, c.category_score, c.location_score, c.date_score, kw.score, c.distance_m, kw.terms.join(','));
  if (!existing && total >= NOTIFY_SCORE) {
    notify(c.owner_id, 'match', `Possible match for ${c.l_ref}`,
      `"${c.f_title}" (${c.f_ref}) looks ${Math.round(total)}% similar to your lost "${c.l_title}".`, `#/lost/${c.lost_id}`);
  }
  return total;
}

function run_(rows) {
  const scored = rows.map(scoreCandidate).filter(Boolean);
  return topK(scored, TOP_K, x => x.total).map(store).filter(Boolean).length;
}

const matchLost = id => run_(all(CANDIDATE_SQL('li.lost_id = ?'), id));
const matchFound = id => run_(all(CANDIDATE_SQL('f.found_id = ?'), id));

// after an edit, drop stale suggestions and recompute
function rematchLost(id) { run("DELETE FROM Match_Records WHERE lost_id = ? AND status = 'suggested'", id); return matchLost(id); }
function rematchFound(id) { run("DELETE FROM Match_Records WHERE found_id = ? AND status = 'suggested'", id); return matchFound(id); }
module.exports = { matchLost, matchFound, rematchLost, rematchFound, keywordScore };
