-- =====================================================================
--  CampusTrace — useful SQL queries
--  Run them with any SQLite client (e.g. DB Browser for SQLite)
--  or with any SQLite client on data/campustrace.db
-- =====================================================================

-- Q1. INNER JOIN — all open found items with category and location
SELECT f.ref_code, f.title, c.name AS category, l.name AS location, l.building, f.found_date
FROM Found_Items f
JOIN Categories c ON c.category_id = f.category_id
JOIN Locations  l ON l.location_id = f.location_id
WHERE f.status = 'available'
ORDER BY f.found_date DESC;

-- Q2. Filtering by category + location zone + date range (uses idx_found_filter)
SELECT ref_code, title, location, found_date
FROM v_found_public
WHERE category = 'Mobile Phones'
  AND zone = 'Academic'
  AND found_date BETWEEN date('now', '-30 days') AND date('now');

-- Q3. Matching core — score candidates for one lost item purely in SQL
SELECT li.ref_code AS lost_ref, f.ref_code AS found_ref, f.title,
       CASE WHEN f.category_id = li.category_id THEN 35 ELSE 0 END
     + CASE WHEN f.location_id = li.location_id THEN 25
            WHEN fl.building = ll.building THEN 15
            WHEN fl.zone = ll.zone THEN 8 ELSE 0 END
     + CASE WHEN julianday(f.found_date) - julianday(li.lost_date) <= 1 THEN 20
            WHEN julianday(f.found_date) - julianday(li.lost_date) <= 3 THEN 15
            WHEN julianday(f.found_date) - julianday(li.lost_date) <= 7 THEN 10
            ELSE 2 END AS sql_score
FROM Lost_Items li
JOIN Locations ll ON ll.location_id = li.location_id
JOIN Found_Items f ON f.status IN ('available', 'claim_pending')
JOIN Locations fl ON fl.location_id = f.location_id
WHERE li.lost_id = 1
  AND julianday(f.found_date) - julianday(li.lost_date) BETWEEN -1 AND 45
ORDER BY sql_score DESC;

-- Q4. Suggested matches for a student (view)
SELECT lost_ref, found_ref, found_title, score, matched_terms
FROM v_match_details
WHERE owner_id = :user_id AND match_status = 'suggested'
ORDER BY score DESC;

-- Q5. LEFT JOIN + NOT EXISTS — lost reports with no candidate at all
SELECT li.ref_code, li.title, li.lost_date
FROM Lost_Items li
WHERE li.status = 'open'
  AND NOT EXISTS (SELECT 1 FROM Match_Records m WHERE m.lost_id = li.lost_id);

-- Q6. GROUP BY + HAVING — users with suspicious claim behaviour
SELECT u.full_name, u.trust_score,
       COUNT(*) AS total_claims,
       SUM(CASE WHEN c.status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
       ROUND(AVG(c.risk_score), 1) AS avg_risk
FROM Claims c
JOIN Users u ON u.user_id = c.claimant_id
GROUP BY u.user_id
HAVING rejected >= 1 OR avg_risk >= 30
ORDER BY avg_risk DESC;

-- Q7. Claim queue, highest risk first (view)
SELECT claim_id, item_title, claimant, risk_score, risk_level
FROM v_claim_queue
WHERE status = 'pending'
ORDER BY risk_score DESC;

-- Q8. Item return history with turnaround time
SELECT found_ref, title, returned_to, found_by, verification_method, verified_by, days_to_return
FROM v_return_history
ORDER BY returned_at DESC;

-- Q9. Audit trail of one item (filled automatically by triggers)
SELECT entity_type, old_status, new_status, changed_at
FROM Status_History
WHERE entity_type = 'found' AND entity_id = :found_id
ORDER BY history_id;

-- Q10. Aggregates — recovery rate per category
SELECT name, lost_count, found_count, returned_count,
       ROUND(100.0 * returned_count / NULLIF(found_count, 0), 1) AS return_pct
FROM v_category_stats
ORDER BY return_pct DESC;

-- Q11. UNION ALL — campus hotspots
SELECT l.zone, l.name, COUNT(*) AS reports
FROM (SELECT location_id FROM Lost_Items UNION ALL SELECT location_id FROM Found_Items) x
JOIN Locations l ON l.location_id = x.location_id
GROUP BY l.location_id
ORDER BY reports DESC
LIMIT 5;

-- Q12. Window function — newest found item per category
SELECT category, title, found_date
FROM (SELECT category, title, found_date,
             ROW_NUMBER() OVER (PARTITION BY category ORDER BY found_date DESC) AS rn
      FROM v_found_public)
WHERE rn = 1;

-- Q13. Subquery — items held longer than the average holding time
SELECT ref_code, title, CAST(julianday('now') - julianday(found_date) AS INTEGER) AS days_held
FROM Found_Items
WHERE status = 'available'
  AND julianday('now') - julianday(found_date) >
      (SELECT AVG(julianday('now') - julianday(found_date)) FROM Found_Items WHERE status = 'available');

-- Q14. Unread notifications per user
SELECT u.full_name, COUNT(n.notification_id) AS unread
FROM Users u LEFT JOIN Notifications n ON n.user_id = u.user_id AND n.is_read = 0
GROUP BY u.user_id
ORDER BY unread DESC;

-- Q15. Chain of custody of one found item (who held it, where, when)
SELECT action, storage_point, holder_name, performed_by_name, created_at
FROM v_custody_chain WHERE found_id = :found_id ORDER BY created_at, log_id;

-- Q16. Who is holding every open found item right now (desk or finder)
SELECT f.ref_code, f.title, f.custody_state, COALESCE(sp.name, u.full_name) AS held_by
FROM Found_Items f
LEFT JOIN Storage_Points sp ON sp.point_id = f.storage_point_id
JOIN Users u ON u.user_id = f.user_id
WHERE f.status IN ('available', 'claim_pending');

-- Q17. GPS distance in metres between two pins (haversine formula in SQL)
SELECT li.ref_code AS lost, f.ref_code AS found,
       ROUND(6371000 * acos(sin(radians(ll.latitude)) * sin(radians(fl.latitude))
           + cos(radians(ll.latitude)) * cos(radians(fl.latitude)) * cos(radians(fl.longitude - ll.longitude)))) AS metres
FROM Lost_Items li JOIN Locations ll ON ll.location_id = li.location_id
JOIN Found_Items f ON f.category_id = li.category_id
JOIN Locations fl ON fl.location_id = f.location_id
ORDER BY metres LIMIT 10;

-- Q18. Desk workload (view with GROUP BY + conditional SUM)
SELECT name, location, in_charge, items_held, awaiting_receipt FROM v_desk_load ORDER BY items_held DESC;

-- Q19. Map pins (UNION ALL view) for one category
SELECT kind, ref_code, title, latitude, longitude FROM v_map_pins WHERE category = 'Mobile Phones';

-- Q20. Reports with photos and comments (correlated subqueries)
SELECT l.ref_code, l.title,
       (SELECT COUNT(*) FROM Item_Images i WHERE i.lost_id = l.lost_id) AS photos,
       (SELECT COUNT(*) FROM Item_Comments c WHERE c.lost_id = l.lost_id) AS comments
FROM Lost_Items l ORDER BY comments DESC;

-- ---------------------------------------------------------------------
--  Trigger examples (run in a SQLite shell)
-- ---------------------------------------------------------------------
-- T6: finder trying to claim their own item -> error
-- INSERT INTO Claims (found_id, claimant_id, claim_description) VALUES (:found_id, :finder_user_id, 'mine');
--   => Error: You cannot claim an item that you reported as found

-- T11: hand-over cascades to Found_Items, Lost_Items, Match_Records and Users.trust_score
-- UPDATE Claims SET status = 'returned', returned_at = datetime('now') WHERE claim_id = :claim_id;
-- SELECT status FROM Found_Items WHERE found_id = :found_id;   -- returned
-- SELECT status FROM Lost_Items  WHERE lost_id  = :lost_id;    -- recovered
