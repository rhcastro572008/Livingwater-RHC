const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const { ENTITIES } = require('./schema');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'livingwater.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const SQL_TYPE = { number: 'REAL', money: 'REAL', bool: 'INTEGER', ref: 'INTEGER' };

function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT,
      role TEXT NOT NULL DEFAULT 'staff',       -- admin | executive | staff | rider
      departments TEXT NOT NULL DEFAULT '',     -- comma list of department keys
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS uploads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,                       -- 'Delivery sheet' | 'Ice whiteboard' | 'Other'
      date TEXT NOT NULL,
      rider_id INTEGER, run_id INTEGER,
      filename TEXT, mime TEXT, size INTEGER,
      data TEXT NOT NULL,                       -- data: URL (images are shrunk in the browser first)
      notes TEXT,
      uploaded_by INTEGER, uploaded_by_name TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT DEFAULT (datetime('now')),
      user_id INTEGER, username TEXT,
      action TEXT, entity TEXT, record_id INTEGER, detail TEXT
    );
  `);
  for (const [key, ent] of Object.entries(ENTITIES)) {
    const cols = ent.fields.map(f => {
      let c = `"${f.name}" ${SQL_TYPE[f.type] || 'TEXT'}`;
      if (f.type === 'ref') c += ` REFERENCES ${f.ref}(id) ON DELETE ${f.name === 'run_id' ? 'CASCADE' : 'SET NULL'}`;
      return c;
    });
    db.exec(`CREATE TABLE IF NOT EXISTS ${key} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ${cols.join(',\n      ')},
      created_by INTEGER, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT
    )`);
    // add columns introduced later without losing data
    const existing = new Set(db.prepare(`PRAGMA table_info(${key})`).all().map(r => r.name));
    for (const f of ent.fields) {
      if (!existing.has(f.name)) db.exec(`ALTER TABLE ${key} ADD COLUMN "${f.name}" ${SQL_TYPE[f.type] || 'TEXT'}`);
    }
  }
}

function seed() {
  if (db.prepare('SELECT COUNT(*) n FROM users').get().n === 0) {
    const pw = process.env.ADMIN_PASSWORD || 'livingwater';
    db.prepare('INSERT INTO users (username, password_hash, name, role, departments) VALUES (?,?,?,?,?)')
      .run('admin', bcrypt.hashSync(pw, 10), 'Administrator', 'admin', '');
    console.log(`Created admin user "admin" (password: ${process.env.ADMIN_PASSWORD ? 'from ADMIN_PASSWORD' : 'livingwater'}). Change it after first login.`);
  }
  if (db.prepare('SELECT COUNT(*) n FROM products').get().n === 0) {
    // Prices and agent commission confirmed by the owner on 2026-12-03. Edit in Products & Prices.
    const ins = db.prepare('INSERT INTO products (name, category, unit, price, commission, active) VALUES (?,?,?,?,?,1)');
    [
      ['Water ₱20', 'Water', 'container', 20, 6],
      ['Water ₱25', 'Water', 'container', 25, 6],
      ['Water ₱30', 'Water', 'container', 30, 6],
      ['Ice sack ₱180', 'Ice', 'sack', 180, 20],
      ['Ice sack ₱170', 'Ice', 'sack', 170, 20],
    ].forEach(p => ins.run(...p));
  }
  if (db.prepare('SELECT COUNT(*) n FROM employees').get().n === 0) {
    // Riders named on the Ice whiteboard and the water delivery sheet
    const ins = db.prepare("INSERT INTO employees (name, nickname, position, department, status) VALUES (?,?,?,?, 'Active')");
    [['Mike Alcaraz', 'Mike'], ['Khurtz', 'Khurtz'], ['Ram', 'Ram'], ['Mark', 'Mark'], ['Jonar', 'Jonar']]
      .forEach(([n, nn]) => ins.run(n, nn, 'Rider', 'production'));
  }
}

migrate();
seed();

module.exports = db;
