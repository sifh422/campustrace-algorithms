-- =====================================================================
--  CampusTrace — Smart Lost & Found Matching System
--  Database schema v2 (SQLite dialect — MySQL version in db/mysql/campustrace_mysql.sql)
--
--  Core tables (9)        : Users, Categories, Locations, Lost_Items, Found_Items,
--                           Match_Records, Claims, Verification, Notifications
--  Supporting tables (6)  : Storage_Points, Item_Images, Custody_Log,
--                           Item_Comments, Status_History, App_Settings
--
--  Normal form: 3NF. Every lookup (category, place, desk) is referenced
--  through a foreign key; nothing is stored twice.
-- =====================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- 0. APP_SETTINGS — key/value configuration (campus name, map centre)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS App_Settings (
    setting_key    TEXT PRIMARY KEY,
    setting_value  TEXT NOT NULL,
    updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
-- 1. USERS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Users (
    user_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name      TEXT    NOT NULL CHECK (length(trim(full_name)) >= 2),
    email          TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    roll_no        TEXT    UNIQUE,
    phone          TEXT    CHECK (phone IS NULL OR length(phone) BETWEEN 10 AND 13),
    department     TEXT,
    hostel         TEXT,
    role           TEXT    NOT NULL DEFAULT 'student'
                           CHECK (role IN ('student', 'staff', 'admin')),
    password_hash  TEXT    NOT NULL,
    trust_score    INTEGER NOT NULL DEFAULT 100 CHECK (trust_score BETWEEN 0 AND 100),
    is_blocked     INTEGER NOT NULL DEFAULT 0  CHECK (is_blocked IN (0, 1)),
    show_phone     INTEGER NOT NULL DEFAULT 0  CHECK (show_phone IN (0, 1)),
    last_login_at  TEXT,
    created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
-- 2. CATEGORIES
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Categories (
    category_id    INTEGER PRIMARY KEY AUTOINCREMENT,
    name           TEXT NOT NULL UNIQUE COLLATE NOCASE,
    icon           TEXT NOT NULL DEFAULT 'package',
    description    TEXT,
    is_high_value  INTEGER NOT NULL DEFAULT 0 CHECK (is_high_value IN (0, 1)),
    hold_days      INTEGER NOT NULL DEFAULT 30 CHECK (hold_days BETWEEN 1 AND 365)  -- days before disposal
);

-- ---------------------------------------------------------------------
-- 3. LOCATIONS — every place carries GPS coordinates (WGS-84, same as Google Maps)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Locations (
    location_id    INTEGER PRIMARY KEY AUTOINCREMENT,
    name           TEXT NOT NULL,
    building       TEXT NOT NULL,
    zone           TEXT NOT NULL CHECK (zone IN ('Academic', 'Residential', 'Recreation', 'Administrative', 'Medical', 'Transit')),
    floor          TEXT,
    latitude       REAL NOT NULL CHECK (latitude  BETWEEN -90  AND 90),
    longitude      REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    UNIQUE (name, building)
);

-- ---------------------------------------------------------------------
-- 4. STORAGE_POINTS — official desks where found items are handed in
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Storage_Points (
    point_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    name           TEXT NOT NULL UNIQUE,
    location_id    INTEGER NOT NULL REFERENCES Locations(location_id),
    in_charge_id   INTEGER REFERENCES Users(user_id) ON DELETE SET NULL,
    phone          TEXT,
    open_hours     TEXT NOT NULL DEFAULT '9:00 AM – 5:00 PM',
    is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

-- ---------------------------------------------------------------------
-- 5. LOST_ITEMS — listed by the owner
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Lost_Items (
    lost_id            INTEGER PRIMARY KEY AUTOINCREMENT,
    ref_code           TEXT UNIQUE,                              -- trigger: LST-00001
    user_id            INTEGER NOT NULL REFERENCES Users(user_id) ON DELETE CASCADE,
    category_id        INTEGER NOT NULL REFERENCES Categories(category_id),
    location_id        INTEGER NOT NULL REFERENCES Locations(location_id),
    location_detail    TEXT,                                     -- "table near window, 2nd floor"
    latitude           REAL CHECK (latitude  IS NULL OR latitude  BETWEEN -90  AND 90),
    longitude          REAL CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
    title              TEXT NOT NULL CHECK (length(trim(title)) >= 3),
    description        TEXT NOT NULL,
    color              TEXT,
    brand              TEXT,
    identifying_marks  TEXT,                                     -- private
    reward_amount      INTEGER NOT NULL DEFAULT 0 CHECK (reward_amount BETWEEN 0 AND 100000),
    lost_date          TEXT NOT NULL,
    lost_time          TEXT,
    status             TEXT NOT NULL DEFAULT 'open'
                       CHECK (status IN ('open', 'matched', 'recovered', 'closed')),
    view_count         INTEGER NOT NULL DEFAULT 0,
    created_at         TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
-- 6. FOUND_ITEMS — listed by the finder; custody tracked separately
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Found_Items (
    found_id           INTEGER PRIMARY KEY AUTOINCREMENT,
    ref_code           TEXT UNIQUE,                              -- trigger: FND-00001
    user_id            INTEGER NOT NULL REFERENCES Users(user_id),   -- who listed it
    category_id        INTEGER NOT NULL REFERENCES Categories(category_id),
    location_id        INTEGER NOT NULL REFERENCES Locations(location_id),
    location_detail    TEXT,
    latitude           REAL CHECK (latitude  IS NULL OR latitude  BETWEEN -90  AND 90),
    longitude          REAL CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
    title              TEXT NOT NULL CHECK (length(trim(title)) >= 3),
    description        TEXT NOT NULL,
    color              TEXT,
    brand              TEXT,
    hidden_detail      TEXT,                                     -- secret, only owner would know
    found_date         TEXT NOT NULL,
    found_time         TEXT,
    custody_state      TEXT NOT NULL DEFAULT 'with_finder'
                       CHECK (custody_state IN ('with_finder', 'submitted', 'at_desk', 'with_owner', 'disposed')),
    storage_point_id   INTEGER REFERENCES Storage_Points(point_id),  -- where it is / was submitted
    received_by        INTEGER REFERENCES Users(user_id),            -- staff who confirmed receipt
    received_at        TEXT,
    status             TEXT NOT NULL DEFAULT 'available'
                       CHECK (status IN ('available', 'claim_pending', 'returned', 'disposed')),
    view_count         INTEGER NOT NULL DEFAULT 0,
    created_at         TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at         TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (custody_state NOT IN ('submitted', 'at_desk') OR storage_point_id IS NOT NULL)
);

-- ---------------------------------------------------------------------
-- 7. ITEM_IMAGES — up to 6 photos per report (exactly one parent)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Item_Images (
    image_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    lost_id      INTEGER REFERENCES Lost_Items(lost_id)   ON DELETE CASCADE,
    found_id     INTEGER REFERENCES Found_Items(found_id) ON DELETE CASCADE,
    file_path    TEXT NOT NULL,
    uploaded_by  INTEGER NOT NULL REFERENCES Users(user_id),
    sort_order   INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK ((lost_id IS NULL) <> (found_id IS NULL))             -- belongs to exactly one item
);

-- ---------------------------------------------------------------------
-- 8. CUSTODY_LOG — chain of custody of a found item (who held it, where, when)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Custody_Log (
    log_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    found_id      INTEGER NOT NULL REFERENCES Found_Items(found_id) ON DELETE CASCADE,
    action        TEXT NOT NULL CHECK (action IN ('kept_by_finder', 'submitted', 'received', 'transferred', 'handed_to_owner', 'disposed')),
    point_id      INTEGER REFERENCES Storage_Points(point_id),
    holder_id     INTEGER REFERENCES Users(user_id),           -- person physically holding it after this step
    performed_by  INTEGER NOT NULL REFERENCES Users(user_id),
    note          TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
-- 9. MATCH_RECORDS — lost <-> found suggestions
--    score = category(35) + location/proximity(25) + date(20) + keywords(20)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Match_Records (
    match_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    lost_id         INTEGER NOT NULL REFERENCES Lost_Items(lost_id)   ON DELETE CASCADE,
    found_id        INTEGER NOT NULL REFERENCES Found_Items(found_id) ON DELETE CASCADE,
    score           REAL    NOT NULL CHECK (score BETWEEN 0 AND 100),
    category_score  REAL    NOT NULL DEFAULT 0,
    location_score  REAL    NOT NULL DEFAULT 0,
    date_score      REAL    NOT NULL DEFAULT 0,
    keyword_score   REAL    NOT NULL DEFAULT 0,
    distance_m      REAL,                                      -- straight-line distance between the two pins
    matched_terms   TEXT,
    status          TEXT    NOT NULL DEFAULT 'suggested'
                    CHECK (status IN ('suggested', 'confirmed', 'rejected')),
    created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (lost_id, found_id)
);

-- ---------------------------------------------------------------------
-- 10. CLAIMS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Claims (
    claim_id           INTEGER PRIMARY KEY AUTOINCREMENT,
    found_id           INTEGER NOT NULL REFERENCES Found_Items(found_id) ON DELETE CASCADE,
    claimant_id        INTEGER NOT NULL REFERENCES Users(user_id),
    lost_id            INTEGER REFERENCES Lost_Items(lost_id) ON DELETE SET NULL,
    match_id           INTEGER REFERENCES Match_Records(match_id) ON DELETE SET NULL,
    claim_description  TEXT NOT NULL,
    proof_details      TEXT,
    proof_image        TEXT,                                    -- optional photo of bill / box
    pickup_code        TEXT,                                    -- 6-digit code shown only to the approved claimant
    collected_roll_no  TEXT,                                    -- roll number checked at hand-over
    risk_score         INTEGER NOT NULL DEFAULT 0 CHECK (risk_score BETWEEN 0 AND 100),
    risk_flags         TEXT NOT NULL DEFAULT '[]',
    status             TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'approved', 'rejected', 'returned', 'withdrawn')),
    created_at         TEXT NOT NULL DEFAULT (datetime('now')),
    decided_at         TEXT,
    returned_at        TEXT,
    UNIQUE (found_id, claimant_id)
);

-- ---------------------------------------------------------------------
-- 11. VERIFICATION
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Verification (
    verification_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_id          INTEGER NOT NULL UNIQUE REFERENCES Claims(claim_id) ON DELETE CASCADE,
    verified_by       INTEGER NOT NULL REFERENCES Users(user_id),
    method            TEXT NOT NULL CHECK (method IN ('hidden_detail', 'id_card', 'purchase_proof', 'in_person_demo', 'other')),
    id_card_checked   INTEGER NOT NULL DEFAULT 0 CHECK (id_card_checked IN (0, 1)),
    detail_matched    INTEGER NOT NULL DEFAULT 0 CHECK (detail_matched IN (0, 1)),
    result            TEXT NOT NULL CHECK (result IN ('verified', 'failed')),
    remarks           TEXT,
    verified_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
-- 12. ITEM_COMMENTS — public tips / sightings on a report
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Item_Comments (
    comment_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    lost_id      INTEGER REFERENCES Lost_Items(lost_id)   ON DELETE CASCADE,
    found_id     INTEGER REFERENCES Found_Items(found_id) ON DELETE CASCADE,
    user_id      INTEGER NOT NULL REFERENCES Users(user_id) ON DELETE CASCADE,
    body         TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 2 AND 1000),
    is_sighting  INTEGER NOT NULL DEFAULT 0 CHECK (is_sighting IN (0, 1)),
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK ((lost_id IS NULL) <> (found_id IS NULL))
);

-- ---------------------------------------------------------------------
-- 13. NOTIFICATIONS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Notifications (
    notification_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER NOT NULL REFERENCES Users(user_id) ON DELETE CASCADE,
    type             TEXT NOT NULL CHECK (type IN ('match', 'claim', 'verification', 'return', 'comment', 'custody', 'system')),
    title            TEXT NOT NULL,
    message          TEXT NOT NULL,
    link             TEXT,
    is_read          INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
    created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
-- 14. STATUS_HISTORY — audit log (written only by triggers)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Status_History (
    history_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type  TEXT NOT NULL CHECK (entity_type IN ('lost', 'found', 'claim')),
    entity_id    INTEGER NOT NULL,
    old_status   TEXT,
    new_status   TEXT NOT NULL,
    changed_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- =====================================================================
--  INDEXES
-- =====================================================================
CREATE INDEX IF NOT EXISTS idx_lost_filter   ON Lost_Items  (status, category_id, location_id, lost_date);
CREATE INDEX IF NOT EXISTS idx_found_filter  ON Found_Items (status, category_id, location_id, found_date);
CREATE INDEX IF NOT EXISTS idx_found_custody ON Found_Items (custody_state, storage_point_id);
CREATE INDEX IF NOT EXISTS idx_lost_user     ON Lost_Items  (user_id);
CREATE INDEX IF NOT EXISTS idx_found_user    ON Found_Items (user_id);
CREATE INDEX IF NOT EXISTS idx_images_lost   ON Item_Images (lost_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_images_found  ON Item_Images (found_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_custody_found ON Custody_Log (found_id, created_at);
CREATE INDEX IF NOT EXISTS idx_comments_lost ON Item_Comments (lost_id);
CREATE INDEX IF NOT EXISTS idx_comments_found ON Item_Comments (found_id);
CREATE INDEX IF NOT EXISTS idx_match_lost    ON Match_Records (lost_id, score DESC);
CREATE INDEX IF NOT EXISTS idx_match_found   ON Match_Records (found_id);
CREATE INDEX IF NOT EXISTS idx_claim_found   ON Claims (found_id, status);
CREATE INDEX IF NOT EXISTS idx_claim_user    ON Claims (claimant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notif_user    ON Notifications (user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_history       ON Status_History (entity_type, entity_id);

-- =====================================================================
--  TRIGGERS
-- =====================================================================

-- T1/T2: reference codes + first status entry
CREATE TRIGGER IF NOT EXISTS trg_lost_refcode AFTER INSERT ON Lost_Items
BEGIN
    UPDATE Lost_Items SET ref_code = 'LST-' || printf('%05d', NEW.lost_id) WHERE lost_id = NEW.lost_id;
    INSERT INTO Status_History (entity_type, entity_id, old_status, new_status) VALUES ('lost', NEW.lost_id, NULL, NEW.status);
END;

CREATE TRIGGER IF NOT EXISTS trg_found_refcode AFTER INSERT ON Found_Items
BEGIN
    UPDATE Found_Items SET ref_code = 'FND-' || printf('%05d', NEW.found_id) WHERE found_id = NEW.found_id;
    INSERT INTO Status_History (entity_type, entity_id, old_status, new_status) VALUES ('found', NEW.found_id, NULL, NEW.status);
END;

-- T3: first custody entry — the finder either keeps it or submits it at a desk
CREATE TRIGGER IF NOT EXISTS trg_found_custody_init AFTER INSERT ON Found_Items
BEGIN
    INSERT INTO Custody_Log (found_id, action, point_id, holder_id, performed_by, note)
    VALUES (NEW.found_id,
            CASE NEW.custody_state WHEN 'with_finder' THEN 'kept_by_finder' ELSE 'submitted' END,
            NEW.storage_point_id,
            CASE NEW.custody_state WHEN 'with_finder' THEN NEW.user_id ELSE NULL END,
            NEW.user_id,
            CASE NEW.custody_state WHEN 'with_finder' THEN 'Finder is keeping the item until hand-in' ELSE 'Finder dropped the item at the desk' END);
END;

-- T4: desk confirms receipt -> custody entry with the receiving staff member
CREATE TRIGGER IF NOT EXISTS trg_found_received AFTER UPDATE OF custody_state ON Found_Items
WHEN NEW.custody_state = 'at_desk' AND OLD.custody_state <> 'at_desk'
BEGIN
    INSERT INTO Custody_Log (found_id, action, point_id, holder_id, performed_by, note)
    VALUES (NEW.found_id, 'received', NEW.storage_point_id, NEW.received_by, COALESCE(NEW.received_by, NEW.user_id), 'Receipt confirmed at desk');
END;

-- T5/T6/T7: status audit trail
CREATE TRIGGER IF NOT EXISTS trg_lost_status_log AFTER UPDATE OF status ON Lost_Items
WHEN OLD.status <> NEW.status
BEGIN
    INSERT INTO Status_History (entity_type, entity_id, old_status, new_status) VALUES ('lost', NEW.lost_id, OLD.status, NEW.status);
    UPDATE Lost_Items SET updated_at = datetime('now') WHERE lost_id = NEW.lost_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_found_status_log AFTER UPDATE OF status ON Found_Items
WHEN OLD.status <> NEW.status
BEGIN
    INSERT INTO Status_History (entity_type, entity_id, old_status, new_status) VALUES ('found', NEW.found_id, OLD.status, NEW.status);
    UPDATE Found_Items SET updated_at = datetime('now') WHERE found_id = NEW.found_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_claim_status_log AFTER UPDATE OF status ON Claims
WHEN OLD.status <> NEW.status
BEGIN
    INSERT INTO Status_History (entity_type, entity_id, old_status, new_status) VALUES ('claim', NEW.claim_id, OLD.status, NEW.status);
END;

-- T8: at most 6 photos per report
CREATE TRIGGER IF NOT EXISTS trg_image_limit BEFORE INSERT ON Item_Images
WHEN (SELECT COUNT(*) FROM Item_Images
      WHERE (NEW.lost_id IS NOT NULL AND lost_id = NEW.lost_id)
         OR (NEW.found_id IS NOT NULL AND found_id = NEW.found_id)) >= 6
BEGIN
    SELECT RAISE(ABORT, 'A report can have at most 6 photos');
END;

-- T9-T11: claim business rules
CREATE TRIGGER IF NOT EXISTS trg_claim_no_self BEFORE INSERT ON Claims
WHEN (SELECT user_id FROM Found_Items WHERE found_id = NEW.found_id) = NEW.claimant_id
BEGIN
    SELECT RAISE(ABORT, 'You cannot claim an item that you reported as found');
END;

CREATE TRIGGER IF NOT EXISTS trg_claim_item_open BEFORE INSERT ON Claims
WHEN (SELECT status FROM Found_Items WHERE found_id = NEW.found_id) IN ('returned', 'disposed')
BEGIN
    SELECT RAISE(ABORT, 'This item has already been returned or disposed');
END;

CREATE TRIGGER IF NOT EXISTS trg_claim_blocked_user BEFORE INSERT ON Claims
WHEN (SELECT is_blocked FROM Users WHERE user_id = NEW.claimant_id) = 1
BEGIN
    SELECT RAISE(ABORT, 'Your account is blocked from filing claims');
END;

-- T12: new claim -> item becomes claim_pending
CREATE TRIGGER IF NOT EXISTS trg_claim_created AFTER INSERT ON Claims
BEGIN
    INSERT INTO Status_History (entity_type, entity_id, old_status, new_status) VALUES ('claim', NEW.claim_id, NULL, NEW.status);
    UPDATE Found_Items SET status = 'claim_pending' WHERE found_id = NEW.found_id AND status = 'available';
END;

-- T13: approved -> competing claims rejected, lost report matched, match confirmed
CREATE TRIGGER IF NOT EXISTS trg_claim_approved AFTER UPDATE OF status ON Claims
WHEN NEW.status = 'approved' AND OLD.status <> 'approved'
BEGIN
    UPDATE Claims SET status = 'rejected', decided_at = datetime('now')
        WHERE found_id = NEW.found_id AND claim_id <> NEW.claim_id AND status = 'pending';
    UPDATE Lost_Items SET status = 'matched' WHERE lost_id = NEW.lost_id AND status = 'open';
    UPDATE Match_Records SET status = 'confirmed' WHERE lost_id = NEW.lost_id AND found_id = NEW.found_id;
END;

-- T14: returned -> item returned, custody with owner, lost recovered, trust +5
CREATE TRIGGER IF NOT EXISTS trg_claim_returned AFTER UPDATE OF status ON Claims
WHEN NEW.status = 'returned' AND OLD.status <> 'returned'
BEGIN
    UPDATE Found_Items SET status = 'returned', custody_state = 'with_owner' WHERE found_id = NEW.found_id;
    INSERT INTO Custody_Log (found_id, action, point_id, holder_id, performed_by, note)
        SELECT NEW.found_id, 'handed_to_owner', storage_point_id, NEW.claimant_id, COALESCE(received_by, user_id), 'Handed over after verification'
        FROM Found_Items WHERE found_id = NEW.found_id;
    UPDATE Lost_Items  SET status = 'recovered' WHERE lost_id = NEW.lost_id;
    UPDATE Match_Records SET status = 'rejected' WHERE found_id = NEW.found_id AND status = 'suggested';
    UPDATE Users SET trust_score = MIN(100, trust_score + 5) WHERE user_id = NEW.claimant_id;
END;

-- T15: rejected -> trust −15, release item if no active claim remains
CREATE TRIGGER IF NOT EXISTS trg_claim_rejected AFTER UPDATE OF status ON Claims
WHEN NEW.status = 'rejected' AND OLD.status <> 'rejected'
BEGIN
    UPDATE Users SET trust_score = MAX(0, trust_score - 15) WHERE user_id = NEW.claimant_id;
    UPDATE Found_Items SET status = 'available'
        WHERE found_id = NEW.found_id AND status = 'claim_pending'
          AND NOT EXISTS (SELECT 1 FROM Claims c WHERE c.found_id = NEW.found_id AND c.status IN ('pending', 'approved'));
END;

-- T16: withdrawn -> release item, no penalty
CREATE TRIGGER IF NOT EXISTS trg_claim_withdrawn AFTER UPDATE OF status ON Claims
WHEN NEW.status = 'withdrawn' AND OLD.status <> 'withdrawn'
BEGIN
    UPDATE Found_Items SET status = 'available'
        WHERE found_id = NEW.found_id AND status = 'claim_pending'
          AND NOT EXISTS (SELECT 1 FROM Claims c WHERE c.found_id = NEW.found_id AND c.status IN ('pending', 'approved'));
END;

-- T17: disposal -> custody entry
CREATE TRIGGER IF NOT EXISTS trg_found_disposed AFTER UPDATE OF status ON Found_Items
WHEN NEW.status = 'disposed' AND OLD.status <> 'disposed'
BEGIN
    UPDATE Found_Items SET custody_state = 'disposed' WHERE found_id = NEW.found_id;
    INSERT INTO Custody_Log (found_id, action, point_id, holder_id, performed_by, note)
    VALUES (NEW.found_id, 'disposed', NEW.storage_point_id, NULL, COALESCE(NEW.received_by, NEW.user_id), 'Holding period ended');
END;

-- T18: auto-block students whose trust drops below 25
CREATE TRIGGER IF NOT EXISTS trg_user_autoblock AFTER UPDATE OF trust_score ON Users
WHEN NEW.trust_score < 25 AND NEW.is_blocked = 0 AND NEW.role = 'student'
BEGIN
    UPDATE Users SET is_blocked = 1 WHERE user_id = NEW.user_id;
END;

-- =====================================================================
--  VIEWS
-- =====================================================================

-- V1: found items for listing (hides hidden_detail; pin falls back to the place's coordinates)
CREATE VIEW IF NOT EXISTS v_found_public AS
SELECT f.found_id, f.ref_code, f.title, f.description, f.color, f.brand, f.location_detail,
       f.found_date, f.found_time, f.status, f.custody_state, f.view_count, f.created_at, f.updated_at,
       f.user_id, u.full_name AS finder_name,
       c.category_id, c.name AS category, c.icon, c.hold_days,
       l.location_id, l.name AS location, l.building, l.zone,
       COALESCE(f.latitude, l.latitude)   AS latitude,
       COALESCE(f.longitude, l.longitude) AS longitude,
       sp.point_id AS storage_point_id, sp.name AS storage_point, sp.open_hours, sp.phone AS desk_phone,
       spl.latitude AS desk_latitude, spl.longitude AS desk_longitude,
       rb.full_name AS received_by_name, f.received_at,
       (SELECT file_path FROM Item_Images i WHERE i.found_id = f.found_id ORDER BY sort_order, image_id LIMIT 1) AS image_path,
       (SELECT COUNT(*) FROM Item_Images i WHERE i.found_id = f.found_id) AS image_count
FROM Found_Items f
JOIN Users u      ON u.user_id = f.user_id
JOIN Categories c ON c.category_id = f.category_id
JOIN Locations l  ON l.location_id = f.location_id
LEFT JOIN Storage_Points sp ON sp.point_id = f.storage_point_id
LEFT JOIN Locations spl     ON spl.location_id = sp.location_id
LEFT JOIN Users rb          ON rb.user_id = f.received_by;

-- V2: lost items for listing
CREATE VIEW IF NOT EXISTS v_lost_public AS
SELECT li.lost_id, li.ref_code, li.title, li.description, li.color, li.brand, li.location_detail,
       li.lost_date, li.lost_time, li.reward_amount, li.status, li.view_count, li.created_at, li.updated_at,
       li.user_id, u.full_name AS owner_name,
       c.category_id, c.name AS category, c.icon,
       l.location_id, l.name AS location, l.building, l.zone,
       COALESCE(li.latitude, l.latitude)   AS latitude,
       COALESCE(li.longitude, l.longitude) AS longitude,
       (SELECT file_path FROM Item_Images i WHERE i.lost_id = li.lost_id ORDER BY sort_order, image_id LIMIT 1) AS image_path,
       (SELECT COUNT(*) FROM Item_Images i WHERE i.lost_id = li.lost_id) AS image_count
FROM Lost_Items li
JOIN Users u      ON u.user_id = li.user_id
JOIN Categories c ON c.category_id = li.category_id
JOIN Locations l  ON l.location_id = li.location_id;

-- V3: match pairs with both sides
CREATE VIEW IF NOT EXISTS v_match_details AS
SELECT m.match_id, m.score, m.category_score, m.location_score, m.date_score, m.keyword_score, m.distance_m,
       m.matched_terms, m.status AS match_status, m.created_at,
       li.lost_id,  li.ref_code AS lost_ref,  li.title AS lost_title,  li.lost_date,  li.user_id AS owner_id, li.status AS lost_status,
       f.found_id,  f.ref_code  AS found_ref, f.title  AS found_title, f.found_date, f.status AS found_status,
       ll.name AS lost_location, fl.name AS found_location, c.name AS category, c.icon
FROM Match_Records m
JOIN Lost_Items  li ON li.lost_id = m.lost_id
JOIN Found_Items f  ON f.found_id = m.found_id
JOIN Locations  ll  ON ll.location_id = li.location_id
JOIN Locations  fl  ON fl.location_id = f.location_id
JOIN Categories c   ON c.category_id = f.category_id;

-- V4: return history
CREATE VIEW IF NOT EXISTS v_return_history AS
SELECT cl.claim_id, cl.returned_at, cl.created_at AS claimed_at,
       f.found_id, f.ref_code AS found_ref, f.title, cat.name AS category, cat.icon,
       loc.name AS found_location, f.found_date, sp.name AS storage_point,
       owner.user_id AS owner_id, owner.full_name AS returned_to, owner.roll_no,
       finder.user_id AS finder_id, finder.full_name AS found_by,
       v.method AS verification_method, staff.full_name AS verified_by,
       CAST(julianday(cl.returned_at) - julianday(f.found_date) AS INTEGER) AS days_to_return
FROM Claims cl
JOIN Found_Items f     ON f.found_id = cl.found_id
JOIN Categories cat    ON cat.category_id = f.category_id
JOIN Locations loc     ON loc.location_id = f.location_id
JOIN Users owner       ON owner.user_id = cl.claimant_id
JOIN Users finder      ON finder.user_id = f.user_id
LEFT JOIN Storage_Points sp ON sp.point_id = f.storage_point_id
LEFT JOIN Verification v ON v.claim_id = cl.claim_id
LEFT JOIN Users staff  ON staff.user_id = v.verified_by
WHERE cl.status = 'returned';

-- V5: claim review queue
CREATE VIEW IF NOT EXISTS v_claim_queue AS
SELECT cl.claim_id, cl.status, cl.risk_score, cl.risk_flags, cl.created_at,
       CASE WHEN cl.risk_score >= 60 THEN 'high'
            WHEN cl.risk_score >= 30 THEN 'medium'
            ELSE 'low' END AS risk_level,
       u.user_id AS claimant_id, u.full_name AS claimant, u.roll_no, u.trust_score,
       f.found_id, f.ref_code AS found_ref, f.title AS item_title, c.name AS category, c.icon
FROM Claims cl
JOIN Users u       ON u.user_id = cl.claimant_id
JOIN Found_Items f ON f.found_id = cl.found_id
JOIN Categories c  ON c.category_id = f.category_id;

-- V6: per-category stats
CREATE VIEW IF NOT EXISTS v_category_stats AS
SELECT c.category_id, c.name, c.icon,
       (SELECT COUNT(*) FROM Lost_Items  li WHERE li.category_id = c.category_id) AS lost_count,
       (SELECT COUNT(*) FROM Found_Items f  WHERE f.category_id  = c.category_id) AS found_count,
       (SELECT COUNT(*) FROM Found_Items f  WHERE f.category_id  = c.category_id AND f.status = 'returned') AS returned_count
FROM Categories c;

-- V7: claim behaviour per user (input for fake-claim rules)
CREATE VIEW IF NOT EXISTS v_user_claim_profile AS
SELECT u.user_id, u.full_name, u.trust_score, u.is_blocked,
       COUNT(cl.claim_id)                                         AS total_claims,
       SUM(CASE WHEN cl.status = 'rejected' THEN 1 ELSE 0 END)    AS rejected_claims,
       SUM(CASE WHEN cl.status = 'returned' THEN 1 ELSE 0 END)    AS successful_claims,
       SUM(CASE WHEN cl.created_at >= datetime('now', '-1 day') THEN 1 ELSE 0 END) AS claims_last_24h
FROM Users u
LEFT JOIN Claims cl ON cl.claimant_id = u.user_id
GROUP BY u.user_id;

-- V8: chain of custody with names
CREATE VIEW IF NOT EXISTS v_custody_chain AS
SELECT cl.log_id, cl.found_id, cl.action, cl.note, cl.created_at,
       sp.name AS storage_point, h.full_name AS holder_name, p.full_name AS performed_by_name, p.role AS performed_by_role
FROM Custody_Log cl
LEFT JOIN Storage_Points sp ON sp.point_id = cl.point_id
LEFT JOIN Users h ON h.user_id = cl.holder_id
JOIN Users p ON p.user_id = cl.performed_by;

-- V9: open items as map pins (UNION ALL of both report types)
CREATE VIEW IF NOT EXISTS v_map_pins AS
SELECT 'lost' AS kind, lost_id AS item_id, ref_code, title, category, icon, location, building, lost_date AS item_date,
       status, latitude, longitude, image_path
FROM v_lost_public WHERE status IN ('open', 'matched')
UNION ALL
SELECT 'found', found_id, ref_code, title, category, icon, location, building, found_date,
       status, latitude, longitude, image_path
FROM v_found_public WHERE status IN ('available', 'claim_pending');

-- V10: desk workload
CREATE VIEW IF NOT EXISTS v_desk_load AS
SELECT sp.point_id, sp.name, sp.open_hours, sp.phone, l.name AS location, l.latitude, l.longitude,
       u.full_name AS in_charge,
       SUM(CASE WHEN f.custody_state = 'at_desk'   THEN 1 ELSE 0 END) AS items_held,
       SUM(CASE WHEN f.custody_state = 'submitted' THEN 1 ELSE 0 END) AS awaiting_receipt
FROM Storage_Points sp
JOIN Locations l ON l.location_id = sp.location_id
LEFT JOIN Users u ON u.user_id = sp.in_charge_id
LEFT JOIN Found_Items f ON f.storage_point_id = sp.point_id
GROUP BY sp.point_id;
