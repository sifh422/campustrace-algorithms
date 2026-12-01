// First-time setup: creates an empty CampusTrace database for Rayat Bahra University.
//
//   npm run setup                  creates data/campustrace.db if it does not exist yet
//   npm run setup -- --reset       deletes the existing database and starts again
//
// Creates two login accounts for the project owner (change the passwords after first sign-in,
// or set ADMIN_PASSWORD before running). No sample items are created.
//   Admin   : harish@admin.campustrace    /  Harish@123
//   Student : harish@student.campustrace  /  Harish@123
const fs = require('node:fs');
const path = require('node:path');

const DATA = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA, 'campustrace.db');
const reset = process.argv.includes('--reset');

if (fs.existsSync(DB_FILE)) {
  if (!reset) {
    console.log('A database already exists at data/campustrace.db.');
    console.log('Run "npm run setup -- --reset" to delete it and start again.');
    process.exit(0);
  }
  for (const f of [DB_FILE, DB_FILE + '-wal', DB_FILE + '-shm']) if (fs.existsSync(f)) fs.rmSync(f);
}

const { run, get } = require('../lib/db');
const { hashPassword } = require('../lib/auth');
const campus = JSON.parse(fs.readFileSync(path.join(__dirname, 'campus.json'), 'utf8'));

// ---------------- campus settings (real coordinates from OpenStreetMap) ----------------
const settings = {
  campus_name: campus.name,
  campus_address: campus.address,
  campus_lat: campus.center[0],
  campus_lng: campus.center[1],
  campus_zoom: campus.zoom,
  campus_boundary: JSON.stringify(campus.boundary),
};
for (const [k, v] of Object.entries(settings)) run('INSERT INTO App_Settings (setting_key, setting_value) VALUES (?, ?)', k, String(v));

// ---------------- item categories ----------------
const categories = [
  ['Mobile Phones', 'smartphone', 'Smartphones and feature phones', 1, 60],
  ['Wallets & Purses', 'wallet', 'Wallets, purses, card holders', 1, 60],
  ['Keys', 'key-round', 'House, hostel, vehicle and locker keys', 0, 30],
  ['ID & Cards', 'id-card', 'University ID, Aadhaar, debit and bus cards', 1, 90],
  ['Laptops & Chargers', 'laptop', 'Laptops, tablets and their chargers', 1, 60],
  ['Audio & Earphones', 'headphones', 'Earbuds, headphones, speakers', 1, 45],
  ['Bags & Backpacks', 'backpack', 'Backpacks, sling bags, pouches', 0, 30],
  ['Books & Notes', 'book-open', 'Textbooks, notebooks, lab records', 0, 30],
  ['Watches & Jewellery', 'watch', 'Watches, rings, earrings, chains', 1, 90],
  ['Eyewear', 'glasses', 'Spectacles and sunglasses', 0, 30],
  ['Clothing', 'shirt', 'Jackets, hoodies, caps, scarves', 0, 21],
  ['Bottles & Tiffins', 'glass-water', 'Water bottles and lunch boxes', 0, 14],
  ['Calculators & Stationery', 'calculator', 'Calculators, pen drives, instruments', 0, 30],
  ['Umbrellas', 'umbrella', 'Umbrellas and raincoats', 0, 14],
  ['Other', 'package', 'Anything that does not fit above', 0, 30],
];
for (const [name, icon, desc, hv, hold] of categories) {
  run('INSERT INTO Categories (name, icon, description, is_high_value, hold_days) VALUES (?, ?, ?, ?, ?)', name, icon, desc, hv, hold);
}

// ---------------- places with real GPS coordinates ----------------
const placeIds = {};
for (const p of campus.places) {
  placeIds[p.name] = Number(run('INSERT INTO Locations (name, building, zone, latitude, longitude) VALUES (?, ?, ?, ?, ?)',
    p.name, p.building, p.zone, p.latitude, p.longitude).lastInsertRowid);
}

// ---------------- login accounts ----------------
const PASSWORD = process.env.ADMIN_PASSWORD || 'Harish@123';
const adminId = Number(run(`INSERT INTO Users (full_name, email, department, role, password_hash)
  VALUES ('Harish Kumar', 'harish@admin.campustrace', 'Computer Science & Engineering', 'admin', ?)`, hashPassword(PASSWORD)).lastInsertRowid);
run(`INSERT INTO Users (full_name, email, roll_no, department, role, password_hash)
  VALUES ('Harish Kumar', 'harish@student.campustrace', '24011010100', 'Computer Science & Engineering', 'student', ?)`, hashPassword(PASSWORD));

// ---------------- the hand-in desk (rename / move it from Admin → Places, desks & categories) ----------------
run("INSERT INTO Storage_Points (name, location_id, in_charge_id, open_hours) VALUES ('University Lost & Found Desk', ?, ?, 'Office hours')",
  placeIds['Main Campus'], adminId);
console.log(`CampusTrace is set up for ${campus.name} (${campus.city}).`);
console.log(`  places: ${get('SELECT COUNT(*) n FROM Locations').n}, categories: ${get('SELECT COUNT(*) n FROM Categories').n}, desks: 1, users: 2`);
console.log('  Admin login   : http://localhost:3000/#/admin-login   harish@admin.campustrace');
console.log('  Student login : http://localhost:3000/#/login         harish@student.campustrace');
console.log(`  Password      : ${process.env.ADMIN_PASSWORD ? '(from ADMIN_PASSWORD)' : 'Harish@123'}  — change it after signing in`);
console.log('Next: npm start, sign in as admin, and add your campus buildings under "Places, desks & categories".');
