// ---------------------------------------------------------------------------
// Fake-claim detection — rule based. Each rule adds points to a risk score.
//   0-29 = low, 30-59 = medium, 60+ = high (staff must verify in person)
// The rules read from the v_user_claim_profile view and related tables.
// ---------------------------------------------------------------------------
const { get } = require('./db');
const { proofMatch } = require('./search');

const RULES = {
  R1: { label: 'Repeated rejected claims', points: 30 },
  R2: { label: 'Claim burst (>3 claims in 24h)', points: 25 },
  R3: { label: 'No lost report filed by claimant', points: 15 },
  R4: { label: 'Lost date is after the item was found', points: 30 },
  R5: { label: 'Category differs from claimant\'s lost report', points: 20 },
  R6: { label: 'Competing claim already pending', points: 10 },
  R7: { label: 'Account created less than 24h ago', points: 10 },
  R8: { label: 'Low trust score', points: 15 },
  R9: { label: 'Vague item description', points: 10 },
  R10: { label: 'Location zone mismatch', points: 10 },
  R11: { label: "Proof does not match the finder's secret detail", points: 20 },
};

function assessClaim({ claimantId, foundId, lostId, description, proof }) {
  const flags = [];
  const hit = (code, detail) => flags.push({ code, label: RULES[code].label, points: RULES[code].points, detail });

  const profile = get('SELECT * FROM v_user_claim_profile WHERE user_id = ?', claimantId);
  const user = get("SELECT created_at, (julianday('now') - julianday(created_at)) * 24 AS age_h FROM Users WHERE user_id = ?", claimantId);
  const found = get('SELECT f.*, l.zone FROM Found_Items f JOIN Locations l ON l.location_id = f.location_id WHERE found_id = ?', foundId);

  if (profile.rejected_claims >= 2) hit('R1', `${profile.rejected_claims} earlier claims were rejected`);
  if (profile.claims_last_24h >= 3) hit('R2', `${profile.claims_last_24h + 1} claims in the last 24 hours`);
  if (user.age_h < 24) hit('R7', `Account is ${Math.max(0, Math.round(user.age_h))}h old`);
  if (profile.trust_score < 60) hit('R8', `Trust score ${profile.trust_score}/100`);

  if (!lostId) {
    const anyLost = get("SELECT COUNT(*) AS n FROM Lost_Items WHERE user_id = ? AND category_id = ? AND status IN ('open','matched')", claimantId, found.category_id);
    if (!anyLost.n) hit('R3', 'Claimant has no open lost report in this category');
  } else {
    const lost = get('SELECT li.*, l.zone FROM Lost_Items li JOIN Locations l ON l.location_id = li.location_id WHERE lost_id = ?', lostId);
    if (lost.lost_date > found.found_date) hit('R4', `Lost on ${lost.lost_date}, but found on ${found.found_date}`);
    if (lost.category_id !== found.category_id) hit('R5', 'Lost report category does not match');
    if (lost.zone !== found.zone) hit('R10', `Lost in ${lost.zone} zone, found in ${found.zone} zone`);
  }

  const competing = get("SELECT COUNT(*) AS n FROM Claims WHERE found_id = ? AND status = 'pending'", foundId);
  if (competing.n > 0) hit('R6', `${competing.n} other pending claim(s) on this item`);

  const words = String(description || '').trim().split(/\s+/).filter(Boolean).length;
  if (words < 6) hit('R9', `Only ${words} word(s) of description`);

  // fuzzy word overlap between what the claimant wrote and the finder's secret detail (typos allowed)
  const pm = proofMatch(`${description || ''} ${proof || ''}`, found.hidden_detail);
  if (pm && pm.percent < 20) hit('R11', `Only ${pm.percent}% of the secret detail is mentioned`);

  const score = Math.min(100, flags.reduce((s, f) => s + f.points, 0));
  return { score, flags, level: score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low' };
}

module.exports = { assessClaim, RULES };
