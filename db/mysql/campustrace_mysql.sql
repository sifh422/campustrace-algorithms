-- =====================================================================
--  CampusTrace — MySQL 8.0 version of the schema (v2)
--  The running app uses SQLite (db/schema.sql) so it works with zero setup.
--  This file is the same design in MySQL syntax for MySQL Workbench.
--
--  Differences from SQLite (MySQL rules):
--   * A trigger cannot modify the table that fired it, so ref codes
--     (LST-00001) are computed in views, and the "approve claim",
--     "receive at desk" and "hand-over" cascades are stored procedures.
--   * updated_at uses ON UPDATE CURRENT_TIMESTAMP.
--   * Distance uses ST_Distance_Sphere on POINT values.
--  Run:  mysql -u root -p < db/mysql/campustrace_mysql.sql
-- =====================================================================

DROP DATABASE IF EXISTS campustrace;
CREATE DATABASE campustrace CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE campustrace;

CREATE TABLE App_Settings (
    setting_key    VARCHAR(40) PRIMARY KEY,
    setting_value  VARCHAR(100) NOT NULL,
    updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE = InnoDB;

CREATE TABLE Users (
    user_id        INT AUTO_INCREMENT PRIMARY KEY,
    full_name      VARCHAR(80)  NOT NULL,
    email          VARCHAR(120) NOT NULL UNIQUE,
    roll_no        VARCHAR(20)  UNIQUE,
    phone          VARCHAR(13),
    department     VARCHAR(60),
    hostel         VARCHAR(60),
    role           ENUM('student','staff','admin') NOT NULL DEFAULT 'student',
    password_hash  VARCHAR(200) NOT NULL,
    trust_score    TINYINT UNSIGNED NOT NULL DEFAULT 100,
    is_blocked     BOOLEAN NOT NULL DEFAULT FALSE,
    show_phone     BOOLEAN NOT NULL DEFAULT FALSE,
    last_login_at  DATETIME NULL,
    created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_trust CHECK (trust_score BETWEEN 0 AND 100),
    CONSTRAINT chk_phone CHECK (phone IS NULL OR CHAR_LENGTH(phone) BETWEEN 10 AND 13)
) ENGINE = InnoDB;

CREATE TABLE Categories (
    category_id    INT AUTO_INCREMENT PRIMARY KEY,
    name           VARCHAR(40) NOT NULL UNIQUE,
    icon           VARCHAR(30) NOT NULL DEFAULT 'package',
    description    VARCHAR(200),
    is_high_value  BOOLEAN NOT NULL DEFAULT FALSE,
    hold_days      SMALLINT NOT NULL DEFAULT 30,
    CONSTRAINT chk_hold CHECK (hold_days BETWEEN 1 AND 365)
) ENGINE = InnoDB;

CREATE TABLE Locations (
    location_id    INT AUTO_INCREMENT PRIMARY KEY,
    name           VARCHAR(60) NOT NULL,
    building       VARCHAR(60) NOT NULL,
    zone           ENUM('Academic','Residential','Recreation','Administrative','Medical','Transit') NOT NULL,
    floor          VARCHAR(20),
    latitude       DECIMAL(9,6) NOT NULL,
    longitude      DECIMAL(9,6) NOT NULL,
    UNIQUE KEY uq_location (name, building),
    CONSTRAINT chk_lat CHECK (latitude BETWEEN -90 AND 90),
    CONSTRAINT chk_lng CHECK (longitude BETWEEN -180 AND 180)
) ENGINE = InnoDB;

CREATE TABLE Storage_Points (
    point_id       INT AUTO_INCREMENT PRIMARY KEY,
    name           VARCHAR(60) NOT NULL UNIQUE,
    location_id    INT NOT NULL,
    in_charge_id   INT NULL,
    phone          VARCHAR(13),
    open_hours     VARCHAR(40) NOT NULL DEFAULT '9:00 AM - 5:00 PM',
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    FOREIGN KEY (location_id)  REFERENCES Locations(location_id),
    FOREIGN KEY (in_charge_id) REFERENCES Users(user_id) ON DELETE SET NULL
) ENGINE = InnoDB;

CREATE TABLE Lost_Items (
    lost_id            INT AUTO_INCREMENT PRIMARY KEY,
    user_id            INT NOT NULL,
    category_id        INT NOT NULL,
    location_id        INT NOT NULL,
    location_detail    VARCHAR(120),
    latitude           DECIMAL(9,6),
    longitude          DECIMAL(9,6),
    title              VARCHAR(100) NOT NULL,
    description        TEXT NOT NULL,
    color              VARCHAR(40),
    brand              VARCHAR(40),
    identifying_marks  TEXT,
    reward_amount      INT NOT NULL DEFAULT 0,
    lost_date          DATE NOT NULL,
    lost_time          TIME,
    status             ENUM('open','matched','recovered','closed') NOT NULL DEFAULT 'open',
    view_count         INT NOT NULL DEFAULT 0,
    created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT chk_reward CHECK (reward_amount BETWEEN 0 AND 100000),
    FOREIGN KEY (user_id)     REFERENCES Users(user_id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES Categories(category_id),
    FOREIGN KEY (location_id) REFERENCES Locations(location_id),
    INDEX idx_lost_filter (status, category_id, location_id, lost_date)
) ENGINE = InnoDB;

CREATE TABLE Found_Items (
    found_id           INT AUTO_INCREMENT PRIMARY KEY,
    user_id            INT NOT NULL,
    category_id        INT NOT NULL,
    location_id        INT NOT NULL,
    location_detail    VARCHAR(120),
    latitude           DECIMAL(9,6),
    longitude          DECIMAL(9,6),
    title              VARCHAR(100) NOT NULL,
    description        TEXT NOT NULL,
    color              VARCHAR(40),
    brand              VARCHAR(40),
    hidden_detail      TEXT,
    found_date         DATE NOT NULL,
    found_time         TIME,
    custody_state      ENUM('with_finder','submitted','at_desk','with_owner','disposed') NOT NULL DEFAULT 'with_finder',
    storage_point_id   INT NULL,
    received_by        INT NULL,
    received_at        DATETIME NULL,
    status             ENUM('available','claim_pending','returned','disposed') NOT NULL DEFAULT 'available',
    view_count         INT NOT NULL DEFAULT 0,
    created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT chk_desk CHECK (custody_state NOT IN ('submitted','at_desk') OR storage_point_id IS NOT NULL),
    FOREIGN KEY (user_id)          REFERENCES Users(user_id),
    FOREIGN KEY (category_id)      REFERENCES Categories(category_id),
    FOREIGN KEY (location_id)      REFERENCES Locations(location_id),
    FOREIGN KEY (storage_point_id) REFERENCES Storage_Points(point_id),
    FOREIGN KEY (received_by)      REFERENCES Users(user_id),
    INDEX idx_found_filter (status, category_id, location_id, found_date),
    INDEX idx_found_custody (custody_state, storage_point_id)
) ENGINE = InnoDB;

CREATE TABLE Item_Images (
    image_id     INT AUTO_INCREMENT PRIMARY KEY,
    lost_id      INT NULL,
    found_id     INT NULL,
    file_path    VARCHAR(255) NOT NULL,
    uploaded_by  INT NOT NULL,
    sort_order   TINYINT NOT NULL DEFAULT 0,
    created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_img_parent CHECK ((lost_id IS NULL) <> (found_id IS NULL)),
    FOREIGN KEY (lost_id)     REFERENCES Lost_Items(lost_id)   ON DELETE CASCADE,
    FOREIGN KEY (found_id)    REFERENCES Found_Items(found_id) ON DELETE CASCADE,
    FOREIGN KEY (uploaded_by) REFERENCES Users(user_id)
) ENGINE = InnoDB;

CREATE TABLE Custody_Log (
    log_id        INT AUTO_INCREMENT PRIMARY KEY,
    found_id      INT NOT NULL,
    action        ENUM('kept_by_finder','submitted','received','transferred','handed_to_owner','disposed') NOT NULL,
    point_id      INT NULL,
    holder_id     INT NULL,
    performed_by  INT NOT NULL,
    note          VARCHAR(200),
    created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (found_id)     REFERENCES Found_Items(found_id) ON DELETE CASCADE,
    FOREIGN KEY (point_id)     REFERENCES Storage_Points(point_id),
    FOREIGN KEY (holder_id)    REFERENCES Users(user_id),
    FOREIGN KEY (performed_by) REFERENCES Users(user_id),
    INDEX idx_custody_found (found_id, created_at)
) ENGINE = InnoDB;

CREATE TABLE Match_Records (
    match_id        INT AUTO_INCREMENT PRIMARY KEY,
    lost_id         INT NOT NULL,
    found_id        INT NOT NULL,
    score           DECIMAL(5,2) NOT NULL,
    category_score  DECIMAL(5,2) NOT NULL DEFAULT 0,
    location_score  DECIMAL(5,2) NOT NULL DEFAULT 0,
    date_score      DECIMAL(5,2) NOT NULL DEFAULT 0,
    keyword_score   DECIMAL(5,2) NOT NULL DEFAULT 0,
    distance_m      DECIMAL(9,1),
    matched_terms   VARCHAR(255),
    status          ENUM('suggested','confirmed','rejected') NOT NULL DEFAULT 'suggested',
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_pair (lost_id, found_id),
    CONSTRAINT chk_score CHECK (score BETWEEN 0 AND 100),
    FOREIGN KEY (lost_id)  REFERENCES Lost_Items(lost_id)   ON DELETE CASCADE,
    FOREIGN KEY (found_id) REFERENCES Found_Items(found_id) ON DELETE CASCADE
) ENGINE = InnoDB;

CREATE TABLE Claims (
    claim_id           INT AUTO_INCREMENT PRIMARY KEY,
    found_id           INT NOT NULL,
    claimant_id        INT NOT NULL,
    lost_id            INT NULL,
    match_id           INT NULL,
    claim_description  TEXT NOT NULL,
    proof_details      TEXT,
    proof_image        VARCHAR(255),
    pickup_code        CHAR(6),
    collected_roll_no  VARCHAR(20),
    risk_score         TINYINT UNSIGNED NOT NULL DEFAULT 0,
    risk_flags         JSON NOT NULL,
    status             ENUM('pending','approved','rejected','returned','withdrawn') NOT NULL DEFAULT 'pending',
    created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    decided_at         DATETIME NULL,
    returned_at        DATETIME NULL,
    UNIQUE KEY uq_claim (found_id, claimant_id),
    CONSTRAINT chk_risk CHECK (risk_score BETWEEN 0 AND 100),
    FOREIGN KEY (found_id)    REFERENCES Found_Items(found_id)   ON DELETE CASCADE,
    FOREIGN KEY (claimant_id) REFERENCES Users(user_id),
    FOREIGN KEY (lost_id)     REFERENCES Lost_Items(lost_id)     ON DELETE SET NULL,
    FOREIGN KEY (match_id)    REFERENCES Match_Records(match_id) ON DELETE SET NULL
) ENGINE = InnoDB;

CREATE TABLE Verification (
    verification_id   INT AUTO_INCREMENT PRIMARY KEY,
    claim_id          INT NOT NULL UNIQUE,
    verified_by       INT NOT NULL,
    method            ENUM('hidden_detail','id_card','purchase_proof','in_person_demo','other') NOT NULL,
    id_card_checked   BOOLEAN NOT NULL DEFAULT FALSE,
    detail_matched    BOOLEAN NOT NULL DEFAULT FALSE,
    result            ENUM('verified','failed') NOT NULL,
    remarks           TEXT,
    verified_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (claim_id)    REFERENCES Claims(claim_id) ON DELETE CASCADE,
    FOREIGN KEY (verified_by) REFERENCES Users(user_id)
) ENGINE = InnoDB;

CREATE TABLE Item_Comments (
    comment_id   INT AUTO_INCREMENT PRIMARY KEY,
    lost_id      INT NULL,
    found_id     INT NULL,
    user_id      INT NOT NULL,
    body         VARCHAR(1000) NOT NULL,
    is_sighting  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_cmt_parent CHECK ((lost_id IS NULL) <> (found_id IS NULL)),
    FOREIGN KEY (lost_id)  REFERENCES Lost_Items(lost_id)   ON DELETE CASCADE,
    FOREIGN KEY (found_id) REFERENCES Found_Items(found_id) ON DELETE CASCADE,
    FOREIGN KEY (user_id)  REFERENCES Users(user_id) ON DELETE CASCADE
) ENGINE = InnoDB;

CREATE TABLE Notifications (
    notification_id  INT AUTO_INCREMENT PRIMARY KEY,
    user_id          INT NOT NULL,
    type             ENUM('match','claim','verification','return','comment','custody','system') NOT NULL,
    title            VARCHAR(150) NOT NULL,
    message          VARCHAR(500) NOT NULL,
    link             VARCHAR(100),
    is_read          BOOLEAN NOT NULL DEFAULT FALSE,
    created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES Users(user_id) ON DELETE CASCADE,
    INDEX idx_notif_user (user_id, is_read)
) ENGINE = InnoDB;

CREATE TABLE Status_History (
    history_id   INT AUTO_INCREMENT PRIMARY KEY,
    entity_type  ENUM('lost','found','claim') NOT NULL,
    entity_id    INT NOT NULL,
    old_status   VARCHAR(20),
    new_status   VARCHAR(20) NOT NULL,
    changed_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_history (entity_type, entity_id)
) ENGINE = InnoDB;

-- =====================================================================
--  TRIGGERS
-- =====================================================================
DELIMITER //

CREATE TRIGGER trg_lost_insert AFTER INSERT ON Lost_Items FOR EACH ROW
BEGIN
    INSERT INTO Status_History (entity_type, entity_id, new_status) VALUES ('lost', NEW.lost_id, NEW.status);
END //

CREATE TRIGGER trg_found_insert AFTER INSERT ON Found_Items FOR EACH ROW
BEGIN
    INSERT INTO Status_History (entity_type, entity_id, new_status) VALUES ('found', NEW.found_id, NEW.status);
    INSERT INTO Custody_Log (found_id, action, point_id, holder_id, performed_by)
    VALUES (NEW.found_id, IF(NEW.custody_state = 'with_finder', 'kept_by_finder', 'submitted'),
            NEW.storage_point_id, IF(NEW.custody_state = 'with_finder', NEW.user_id, NULL), NEW.user_id);
END //

CREATE TRIGGER trg_lost_status_log AFTER UPDATE ON Lost_Items FOR EACH ROW
BEGIN
    IF OLD.status <> NEW.status THEN
        INSERT INTO Status_History (entity_type, entity_id, old_status, new_status) VALUES ('lost', NEW.lost_id, OLD.status, NEW.status);
    END IF;
END //

CREATE TRIGGER trg_found_after_update AFTER UPDATE ON Found_Items FOR EACH ROW
BEGIN
    IF OLD.status <> NEW.status THEN
        INSERT INTO Status_History (entity_type, entity_id, old_status, new_status) VALUES ('found', NEW.found_id, OLD.status, NEW.status);
    END IF;
    IF NEW.custody_state = 'at_desk' AND OLD.custody_state <> 'at_desk' THEN
        INSERT INTO Custody_Log (found_id, action, point_id, holder_id, performed_by)
        VALUES (NEW.found_id, 'received', NEW.storage_point_id, NEW.received_by, COALESCE(NEW.received_by, NEW.user_id));
    END IF;
END //

CREATE TRIGGER trg_image_limit BEFORE INSERT ON Item_Images FOR EACH ROW
BEGIN
    IF (SELECT COUNT(*) FROM Item_Images WHERE lost_id <=> NEW.lost_id AND found_id <=> NEW.found_id) >= 6 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A report can have at most 6 photos';
    END IF;
END //

CREATE TRIGGER trg_claim_before_insert BEFORE INSERT ON Claims FOR EACH ROW
BEGIN
    IF (SELECT user_id FROM Found_Items WHERE found_id = NEW.found_id) = NEW.claimant_id THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'You cannot claim an item that you reported as found';
    END IF;
    IF (SELECT status FROM Found_Items WHERE found_id = NEW.found_id) IN ('returned', 'disposed') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'This item has already been returned or disposed';
    END IF;
    IF (SELECT is_blocked FROM Users WHERE user_id = NEW.claimant_id) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Your account is blocked from filing claims';
    END IF;
END //

CREATE TRIGGER trg_claim_after_insert AFTER INSERT ON Claims FOR EACH ROW
BEGIN
    INSERT INTO Status_History (entity_type, entity_id, new_status) VALUES ('claim', NEW.claim_id, NEW.status);
    UPDATE Found_Items SET status = 'claim_pending' WHERE found_id = NEW.found_id AND status = 'available';
END //

CREATE TRIGGER trg_claim_after_update AFTER UPDATE ON Claims FOR EACH ROW
BEGIN
    IF OLD.status <> NEW.status THEN
        INSERT INTO Status_History (entity_type, entity_id, old_status, new_status) VALUES ('claim', NEW.claim_id, OLD.status, NEW.status);
    END IF;
    IF NEW.status = 'rejected' AND OLD.status <> 'rejected' THEN
        UPDATE Users SET trust_score = GREATEST(0, trust_score - 15) WHERE user_id = NEW.claimant_id;
    END IF;
    IF NEW.status = 'returned' AND OLD.status <> 'returned' THEN
        UPDATE Found_Items SET status = 'returned', custody_state = 'with_owner' WHERE found_id = NEW.found_id;
        INSERT INTO Custody_Log (found_id, action, holder_id, performed_by) VALUES (NEW.found_id, 'handed_to_owner', NEW.claimant_id, NEW.claimant_id);
        UPDATE Lost_Items SET status = 'recovered' WHERE lost_id = NEW.lost_id;
        UPDATE Users SET trust_score = LEAST(100, trust_score + 5) WHERE user_id = NEW.claimant_id;
    END IF;
END //

CREATE TRIGGER trg_user_autoblock BEFORE UPDATE ON Users FOR EACH ROW
BEGIN
    IF NEW.trust_score < 25 AND NEW.role = 'student' THEN SET NEW.is_blocked = TRUE; END IF;
END //

-- =====================================================================
--  STORED PROCEDURES
-- =====================================================================
CREATE PROCEDURE sp_receive_at_desk(IN p_found INT, IN p_staff INT, IN p_point INT)
BEGIN
    UPDATE Found_Items SET storage_point_id = p_point, received_by = p_staff, received_at = NOW(), custody_state = 'at_desk'
    WHERE found_id = p_found;
END //

CREATE PROCEDURE sp_verify_claim(IN p_claim INT, IN p_staff INT, IN p_method VARCHAR(20),
                                 IN p_id_ok BOOLEAN, IN p_detail_ok BOOLEAN, IN p_result VARCHAR(10), IN p_remarks TEXT)
BEGIN
    DECLARE v_found INT; DECLARE v_lost INT;
    START TRANSACTION;
    SELECT found_id, lost_id INTO v_found, v_lost FROM Claims WHERE claim_id = p_claim FOR UPDATE;
    INSERT INTO Verification (claim_id, verified_by, method, id_card_checked, detail_matched, result, remarks)
        VALUES (p_claim, p_staff, p_method, p_id_ok, p_detail_ok, p_result, p_remarks);
    IF p_result = 'verified' THEN
        UPDATE Claims SET status = 'approved', decided_at = NOW() WHERE claim_id = p_claim;
        UPDATE Claims SET status = 'rejected', decided_at = NOW() WHERE found_id = v_found AND claim_id <> p_claim AND status = 'pending';
        UPDATE Lost_Items SET status = 'matched' WHERE lost_id = v_lost AND status = 'open';
        UPDATE Match_Records SET status = 'confirmed' WHERE lost_id = v_lost AND found_id = v_found;
    ELSE
        UPDATE Claims SET status = 'rejected', decided_at = NOW() WHERE claim_id = p_claim;
        UPDATE Found_Items SET status = 'available'
            WHERE found_id = v_found AND status = 'claim_pending'
              AND NOT EXISTS (SELECT 1 FROM (SELECT * FROM Claims) c WHERE c.found_id = v_found AND c.status IN ('pending','approved'));
    END IF;
    COMMIT;
END //

CREATE PROCEDURE sp_handover(IN p_claim INT)
BEGIN
    IF (SELECT status FROM Claims WHERE claim_id = p_claim) <> 'approved' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only approved claims can be handed over';
    END IF;
    UPDATE Claims SET status = 'returned', returned_at = NOW() WHERE claim_id = p_claim;
END //

DELIMITER ;

-- =====================================================================
--  VIEWS
-- =====================================================================
CREATE VIEW v_found_public AS
SELECT f.found_id, CONCAT('FND-', LPAD(f.found_id, 5, '0')) AS ref_code, f.title, f.description, f.color, f.brand,
       f.found_date, f.status, f.custody_state, u.full_name AS finder_name, c.name AS category,
       l.name AS location, l.building, l.zone,
       COALESCE(f.latitude, l.latitude) AS latitude, COALESCE(f.longitude, l.longitude) AS longitude,
       sp.name AS storage_point,
       (SELECT file_path FROM Item_Images i WHERE i.found_id = f.found_id ORDER BY sort_order LIMIT 1) AS image_path
FROM Found_Items f
JOIN Users u ON u.user_id = f.user_id
JOIN Categories c ON c.category_id = f.category_id
JOIN Locations l ON l.location_id = f.location_id
LEFT JOIN Storage_Points sp ON sp.point_id = f.storage_point_id;

CREATE VIEW v_lost_public AS
SELECT li.lost_id, CONCAT('LST-', LPAD(li.lost_id, 5, '0')) AS ref_code, li.title, li.description, li.color, li.brand,
       li.lost_date, li.reward_amount, li.status, u.full_name AS owner_name, c.name AS category, l.name AS location, l.zone,
       COALESCE(li.latitude, l.latitude) AS latitude, COALESCE(li.longitude, l.longitude) AS longitude
FROM Lost_Items li
JOIN Users u ON u.user_id = li.user_id
JOIN Categories c ON c.category_id = li.category_id
JOIN Locations l ON l.location_id = li.location_id;

CREATE VIEW v_match_details AS
SELECT m.match_id, m.score, m.category_score, m.location_score, m.date_score, m.keyword_score, m.distance_m, m.status AS match_status,
       li.lost_id, li.title AS lost_title, li.user_id AS owner_id, f.found_id, f.title AS found_title, c.name AS category
FROM Match_Records m
JOIN Lost_Items li ON li.lost_id = m.lost_id
JOIN Found_Items f ON f.found_id = m.found_id
JOIN Categories c ON c.category_id = f.category_id;

CREATE VIEW v_custody_chain AS
SELECT cl.log_id, cl.found_id, cl.action, cl.note, cl.created_at, sp.name AS storage_point,
       h.full_name AS holder_name, p.full_name AS performed_by_name
FROM Custody_Log cl
LEFT JOIN Storage_Points sp ON sp.point_id = cl.point_id
LEFT JOIN Users h ON h.user_id = cl.holder_id
JOIN Users p ON p.user_id = cl.performed_by;

CREATE VIEW v_return_history AS
SELECT cl.claim_id, cl.returned_at, f.found_id, f.title, owner.full_name AS returned_to, finder.full_name AS found_by,
       v.method AS verification_method, DATEDIFF(cl.returned_at, f.found_date) AS days_to_return
FROM Claims cl
JOIN Found_Items f ON f.found_id = cl.found_id
JOIN Users owner ON owner.user_id = cl.claimant_id
JOIN Users finder ON finder.user_id = f.user_id
LEFT JOIN Verification v ON v.claim_id = cl.claim_id
WHERE cl.status = 'returned';

CREATE VIEW v_claim_queue AS
SELECT cl.claim_id, cl.status, cl.risk_score,
       CASE WHEN cl.risk_score >= 60 THEN 'high' WHEN cl.risk_score >= 30 THEN 'medium' ELSE 'low' END AS risk_level,
       u.full_name AS claimant, u.trust_score, f.title AS item_title
FROM Claims cl JOIN Users u ON u.user_id = cl.claimant_id JOIN Found_Items f ON f.found_id = cl.found_id;

CREATE VIEW v_user_claim_profile AS
SELECT u.user_id, u.full_name, u.trust_score,
       COUNT(cl.claim_id) AS total_claims,
       SUM(cl.status = 'rejected') AS rejected_claims,
       SUM(cl.status = 'returned') AS successful_claims,
       SUM(cl.created_at >= NOW() - INTERVAL 1 DAY) AS claims_last_24h
FROM Users u LEFT JOIN Claims cl ON cl.claimant_id = u.user_id
GROUP BY u.user_id, u.full_name, u.trust_score;

CREATE VIEW v_desk_load AS
SELECT sp.point_id, sp.name, l.name AS location, u.full_name AS in_charge,
       SUM(f.custody_state = 'at_desk') AS items_held, SUM(f.custody_state = 'submitted') AS awaiting_receipt
FROM Storage_Points sp
JOIN Locations l ON l.location_id = sp.location_id
LEFT JOIN Users u ON u.user_id = sp.in_charge_id
LEFT JOIN Found_Items f ON f.storage_point_id = sp.point_id
GROUP BY sp.point_id, sp.name, l.name, u.full_name;

-- distance between a lost report and every found item (metres) — MySQL spatial function
-- SELECT f.found_id, ST_Distance_Sphere(POINT(l.longitude, l.latitude), POINT(f2.longitude, f2.latitude)) AS metres ...

-- =====================================================================
--  INITIAL SETUP — Rayat Bahra University, Kharar (Mohali), Punjab
--  Coordinates from OpenStreetMap (way 1225375109). No sample people or items.
-- =====================================================================
INSERT INTO App_Settings (setting_key, setting_value) VALUES
 ('campus_name', 'Rayat Bahra University'),
 ('campus_address', 'NH205, Kharar, Sahibzada Ajit Singh Nagar, Punjab 140104'),
 ('campus_lat', '30.781156'), ('campus_lng', '76.617657'), ('campus_zoom', '17');

INSERT INTO Categories (name, icon, description, is_high_value, hold_days) VALUES
 ('Mobile Phones', 'smartphone', 'Smartphones and feature phones', TRUE, 60),
 ('Wallets & Purses', 'wallet', 'Wallets, purses, card holders', TRUE, 60),
 ('Keys', 'key-round', 'House, hostel, vehicle and locker keys', FALSE, 30),
 ('ID & Cards', 'id-card', 'University ID, Aadhaar, debit and bus cards', TRUE, 90),
 ('Laptops & Chargers', 'laptop', 'Laptops, tablets and their chargers', TRUE, 60),
 ('Audio & Earphones', 'headphones', 'Earbuds, headphones, speakers', TRUE, 45),
 ('Bags & Backpacks', 'backpack', 'Backpacks, sling bags, pouches', FALSE, 30),
 ('Books & Notes', 'book-open', 'Textbooks, notebooks, lab records', FALSE, 30),
 ('Watches & Jewellery', 'watch', 'Watches, rings, earrings, chains', TRUE, 90),
 ('Eyewear', 'glasses', 'Spectacles and sunglasses', FALSE, 30),
 ('Clothing', 'shirt', 'Jackets, hoodies, caps, scarves', FALSE, 21),
 ('Bottles & Tiffins', 'glass-water', 'Water bottles and lunch boxes', FALSE, 14),
 ('Calculators & Stationery', 'calculator', 'Calculators, pen drives, instruments', FALSE, 30),
 ('Umbrellas', 'umbrella', 'Umbrellas and raincoats', FALSE, 14),
 ('Other', 'package', 'Anything that does not fit above', FALSE, 30);

INSERT INTO Locations (name, building, zone, latitude, longitude) VALUES
 ('Main Campus', 'Rayat Bahra University', 'Academic', 30.781156, 76.617657),
 ('Rayat Bahra Super Speciality Hospital', 'Hospital', 'Medical', 30.774985, 76.619988);

INSERT INTO Storage_Points (name, location_id, open_hours) VALUES ('University Lost & Found Desk', 1, 'Office hours');

-- Create the first admin with a real bcrypt/scrypt hash from your application, e.g.:
-- INSERT INTO Users (full_name, email, role, password_hash) VALUES ('Lost & Found Admin', 'admin@your-domain', 'admin', '<hash>');

-- Flow once users and items exist:
-- CALL sp_receive_at_desk(<found_id>, <staff_id>, <point_id>);
-- CALL sp_verify_claim(<claim_id>, <staff_id>, 'hidden_detail', TRUE, TRUE, 'verified', 'Detail matched');
-- CALL sp_handover(<claim_id>);