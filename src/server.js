const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./db');
const { DEPARTMENTS, ENTITIES } = require('./schema');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(session({
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === '1', maxAge: 1000 * 60 * 60 * 12 },
}));
app.use(express.static(path.join(__dirname, '..', 'public')));

// Departments that may also READ another department's records (needed for hand-offs).
const EXTRA_READERS = {
  production: ['sales', 'accounting'],
  sales: ['accounting', 'marketing'],
  hr: ['accounting'],
  it: ['security'],
  procurement: ['accounting'],
};

const depts = u => (u.departments || '').split(',').map(s => s.trim()).filter(Boolean);
const isAdmin = u => u.role === 'admin';
function canRead(u, entKey) {
  const e = ENTITIES[entKey];
  if (!e) return false;
  if (isAdmin(u) || u.role === 'executive' || e.shared) return true;
  const mine = depts(u);
  return mine.includes(e.dept) || (EXTRA_READERS[e.dept] || []).some(d => mine.includes(d));
}
function canWrite(u, entKey, creating) {
  const e = ENTITIES[entKey];
  if (!e) return false;
  if (isAdmin(u) || depts(u).includes(e.dept)) return true;
  return !!(creating && e.anyoneCanCreate);
}
const canManageUsers = u => isAdmin(u) || depts(u).includes('security');
const canSeeAudit = u => canManageUsers(u) || u.role === 'executive';

function audit(req, action, entity, recordId, detail) {
  const u = req.user || {};
  db.prepare('INSERT INTO audit_log (user_id, username, action, entity, record_id, detail) VALUES (?,?,?,?,?,?)')
    .run(u.id || null, u.username || null, action, entity, recordId || null, detail ? JSON.stringify(detail).slice(0, 4000) : null);
}

// ---------- auth ----------
const loginAttempts = new Map();
app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  const key = `${req.ip}|${username}`;
  const a = loginAttempts.get(key) || { n: 0, until: 0 };
  if (a.until > Date.now()) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  const u = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(String(username || ''));
  if (!u || !bcrypt.compareSync(String(password || ''), u.password_hash)) {
    a.n += 1; if (a.n >= 5) { a.until = Date.now() + 5 * 60 * 1000; a.n = 0; }
    loginAttempts.set(key, a);
    req.user = { username }; audit(req, 'login_failed', 'users', null, null);
    return res.status(401).json({ error: 'Wrong username or password' });
  }
  loginAttempts.delete(key);
  req.session.regenerate(() => {
    req.session.uid = u.id;
    req.user = u; audit(req, 'login', 'users', u.id, null);
    res.json({ ok: true });
  });
});
app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.use('/api', (req, res, next) => {
  if (!req.session.uid) return res.status(401).json({ error: 'Not signed in' });
  const u = db.prepare('SELECT id, username, name, role, departments FROM users WHERE id = ? AND active = 1').get(req.session.uid);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  req.user = u; next();
});

app.get('/api/me', (req, res) => res.json(req.user));
app.post('/api/me/password', (req, res) => {
  const { current, next } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(String(current || ''), u.password_hash)) return res.status(400).json({ error: 'Current password is wrong' });
  if (!next || String(next).length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(next), 10), u.id);
  audit(req, 'password_change', 'users', u.id); res.json({ ok: true });
});

app.get('/api/meta', (req, res) => {
  const u = req.user;
  const entities = {};
  for (const [k, e] of Object.entries(ENTITIES)) {
    entities[k] = { ...e, canRead: canRead(u, k), canWrite: canWrite(u, k, false), canCreate: canWrite(u, k, true) };
  }
  res.json({ departments: DEPARTMENTS, entities, user: u, canManageUsers: canManageUsers(u), canSeeAudit: canSeeAudit(u) });
});

// ---------- generic CRUD ----------
function clean(ent, body) {
  const out = {};
  for (const f of ent.fields) {
    if (!(f.name in body)) continue;
    let v = body[f.name];
    if (v === '' || v === undefined) v = null;
    if (v !== null) {
      if (['number', 'money'].includes(f.type)) { v = Number(v); if (!Number.isFinite(v)) throw new Error(`${f.label} must be a number`); }
      else if (f.type === 'ref') { v = parseInt(v, 10); if (!Number.isFinite(v)) v = null; }
      else if (f.type === 'bool') v = v === true || v === 1 || v === '1' || v === 'true' || v === 'on' ? 1 : 0;
      else if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`${f.label} must be a date`);
      else if (f.type === 'select' && f.options && !f.options.includes(v)) throw new Error(`${f.label} has an invalid value`);
      else v = String(v).slice(0, 5000);
    }
    out[f.name] = v;
  }
  return out;
}

function syncPoStatus(poId) {
  const po = db.prepare('SELECT qty, status FROM purchase_orders WHERE id = ?').get(poId);
  if (!po || po.status === 'Cancelled') return;
  const got = db.prepare('SELECT COALESCE(SUM(qty_received), 0) n FROM receivings WHERE po_id = ?').get(poId).n;
  const status = got <= 0 ? (po.status === 'Draft' ? 'Draft' : 'Sent') : got >= po.qty ? 'Received' : 'Partly received';
  db.prepare("UPDATE purchase_orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, poId);
}

function entityParam(req, res, next) {
  const key = req.params.entity;
  if (!ENTITIES[key]) return res.status(404).json({ error: 'Unknown module' });
  req.ent = ENTITIES[key]; req.entKey = key; next();
}

app.get('/api/e/:entity', entityParam, (req, res) => {
  if (!canRead(req.user, req.entKey)) return res.status(403).json({ error: 'No access' });
  const where = []; const args = [];
  const names = new Set(req.ent.fields.map(f => f.name));
  const dateField = req.ent.fields.find(f => f.type === 'date')?.name;
  if (dateField && req.query.from) { where.push(`"${dateField}" >= ?`); args.push(req.query.from); }
  if (dateField && req.query.to) { where.push(`"${dateField}" <= ?`); args.push(req.query.to); }
  for (const [k, v] of Object.entries(req.query)) {
    if (names.has(k)) { where.push(`"${k}" = ?`); args.push(v); }
  }
  if (req.query.q) {
    const textFields = req.ent.fields.filter(f => ['text', 'textarea', 'select'].includes(f.type)).map(f => `"${f.name}" LIKE ?`);
    if (textFields.length) { where.push(`(${textFields.join(' OR ')})`); textFields.forEach(() => args.push(`%${req.query.q}%`)); }
  }
  const order = dateField ? `"${dateField}" DESC, id DESC` : 'id DESC';
  const limit = Math.min(parseInt(req.query.limit, 10) || 500, 5000);
  const rows = db.prepare(`SELECT * FROM ${req.entKey} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ${limit}`).all(...args);
  res.json(rows);
});

app.get('/api/e/:entity/:id', entityParam, (req, res) => {
  if (!canRead(req.user, req.entKey)) return res.status(403).json({ error: 'No access' });
  const row = db.prepare(`SELECT * FROM ${req.entKey} WHERE id = ?`).get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Not found' });
  res.json(row);
});

app.post('/api/e/:entity', entityParam, (req, res) => {
  if (!canWrite(req.user, req.entKey, true)) return res.status(403).json({ error: 'No access' });
  try {
    const data = clean(req.ent, req.body || {});
    for (const f of req.ent.fields) {
      if (data[f.name] == null && f.default !== undefined) data[f.name] = f.default;
      if (f.required && data[f.name] == null) throw new Error(`${f.label} is required`);
    }
    const cols = Object.keys(data);
    const info = db.prepare(`INSERT INTO ${req.entKey} (${cols.map(c => `"${c}"`).join(',')}${cols.length ? ',' : ''} created_by) VALUES (${cols.map(() => '?').join(',')}${cols.length ? ',' : ''} ?)`)
      .run(...cols.map(c => data[c]), req.user.id);
    audit(req, 'create', req.entKey, info.lastInsertRowid, data);
    if (req.entKey === 'receivings') syncPoStatus(data.po_id);
    res.json(db.prepare(`SELECT * FROM ${req.entKey} WHERE id = ?`).get(info.lastInsertRowid));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.put('/api/e/:entity/:id', entityParam, (req, res) => {
  if (!canWrite(req.user, req.entKey, false)) return res.status(403).json({ error: 'No access' });
  try {
    const data = clean(req.ent, req.body || {});
    for (const f of req.ent.fields) if (f.required && f.name in data && data[f.name] == null) throw new Error(`${f.label} is required`);
    const cols = Object.keys(data);
    if (!cols.length) return res.status(400).json({ error: 'Nothing to update' });
    const info = db.prepare(`UPDATE ${req.entKey} SET ${cols.map(c => `"${c}" = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
      .run(...cols.map(c => data[c]), req.params.id);
    if (!info.changes) return res.status(404).json({ error: 'Not found' });
    audit(req, 'update', req.entKey, req.params.id, data);
    if (req.entKey === 'receivings') syncPoStatus(db.prepare('SELECT po_id FROM receivings WHERE id = ?').get(req.params.id)?.po_id);
    res.json(db.prepare(`SELECT * FROM ${req.entKey} WHERE id = ?`).get(req.params.id));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.delete('/api/e/:entity/:id', entityParam, (req, res) => {
  if (!canWrite(req.user, req.entKey, false)) return res.status(403).json({ error: 'No access' });
  const row = db.prepare(`SELECT * FROM ${req.entKey} WHERE id = ?`).get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Not found' });
  db.prepare(`DELETE FROM ${req.entKey} WHERE id = ?`).run(req.params.id);
  if (req.entKey === 'receivings') syncPoStatus(row.po_id);
  audit(req, 'delete', req.entKey, req.params.id, row);
  res.json({ ok: true });
});

// id → label lists for dropdowns (labels only, so any signed-in user may load them)
app.get('/api/lookup/:entity', entityParam, (req, res) => {
  const e = req.ent;
  let rows;
  if (req.entKey === 'delivery_runs') {
    rows = db.prepare(`SELECT r.id, r.date || ' · ' || COALESCE(e.nickname, e.name, '?') AS label FROM delivery_runs r LEFT JOIN employees e ON e.id = r.rider_id ORDER BY r.date DESC LIMIT 1000`).all();
  } else if (req.entKey === 'purchase_orders') {
    rows = db.prepare(`SELECT o.id, COALESCE(NULLIF(o.po_no,''), 'PO ' || o.id) || ' · ' || COALESCE(s.name, '?') || ' · ' || o.item AS label FROM purchase_orders o LEFT JOIN suppliers s ON s.id = o.supplier_id ORDER BY o.date DESC LIMIT 2000`).all();
  } else if (req.entKey === 'customers') {
    rows = db.prepare(`SELECT id, name || CASE WHEN blk IS NOT NULL OR lot IS NOT NULL THEN ' (B' || COALESCE(blk,'-') || ' L' || COALESCE(lot,'-') || ')' ELSE '' END AS label, blk, lot FROM customers ORDER BY name`).all();
  } else if (req.entKey === 'employees') {
    rows = db.prepare(`SELECT id, COALESCE(NULLIF(nickname,''), name) AS label, position, status FROM employees ORDER BY label`).all();
  } else if (req.entKey === 'products') {
    rows = db.prepare(`SELECT id, name AS label, price, commission, category, active FROM products ORDER BY category, name`).all();
  } else {
    const disp = e.display || e.fields[0].name;
    rows = db.prepare(`SELECT id, "${disp}" AS label FROM ${req.entKey} ORDER BY label LIMIT 2000`).all();
  }
  res.json(rows);
});

// ---------- reports ----------
const money = n => Math.round((n || 0) * 100) / 100;
const DENOMS = ['1000', '500', '200', '100', '50', '20'];

function runSummary(id) {
  const run = db.prepare(`SELECT r.*, COALESCE(e.nickname, e.name) AS rider FROM delivery_runs r LEFT JOIN employees e ON e.id = r.rider_id WHERE r.id = ?`).get(id);
  if (!run) return null;
  const lines = db.prepare(`SELECT l.*, COALESCE(l.blk, c.blk) AS blk, COALESCE(l.lot, c.lot) AS lot, c.name AS customer, p.name AS product, COALESCE(p.commission, 0) AS commission_rate FROM delivery_lines l
    LEFT JOIN customers c ON c.id = l.customer_id LEFT JOIN products p ON p.id = l.product_id WHERE l.run_id = ? ORDER BY l.id`).all(id);
  let qty = 0, sales = 0, collected = 0, unpaid = 0, borrowed = 0, returned = 0, commission = 0;
  for (const l of lines) {
    const amt = (l.qty || 0) * (l.unit_price || 0);
    l.amount = money(amt);
    l.commission = money((l.qty || 0) * l.commission_rate); commission += l.commission;
    qty += l.qty || 0; sales += amt; borrowed += l.borrowed || 0; returned += l.returned || 0;
    if (l.paid) collected += amt; else unpaid += amt;
  }
  let count = {}; try { count = JSON.parse(run.cash_count || '{}'); } catch { /* ignore */ }
  const cash = DENOMS.reduce((s, d) => s + Number(d) * (Number(count[d]) || 0), 0) + (Number(count.coins) || 0);
  // GUESS from the paper sheet: counted cash + G.C. + expenses should equal what was collected.
  const accounted = cash + (run.gc || 0) + (run.expenses || 0);
  return {
    run, lines,
    totals: {
      qty, sales: money(sales), commission: money(commission), collected: money(collected), unpaid: money(unpaid), borrowed, returned,
      cash: money(cash), gc: money(run.gc), expenses: money(run.expenses),
      accounted: money(accounted), over_short: money(accounted - collected),
    },
    cash_count: count,
  };
}

app.get('/api/reports/run/:id', (req, res) => {
  if (!canRead(req.user, 'delivery_runs')) return res.status(403).json({ error: 'No access' });
  const s = runSummary(req.params.id);
  if (!s) return res.status(404).json({ error: 'Not found' });
  res.json(s);
});

function range(req) {
  const today = new Date().toISOString().slice(0, 10);
  return { from: req.query.from || today, to: req.query.to || today };
}

function salesData(from, to) {
  const delivery = db.prepare(`SELECT r.date, COALESCE(e.nickname, e.name, '—') AS rider, COALESCE(p.name, '—') AS product, p.category,
      SUM(l.qty) qty, SUM(l.qty * l.unit_price) amount, SUM(CASE WHEN l.paid THEN l.qty * l.unit_price ELSE 0 END) collected
    FROM delivery_lines l JOIN delivery_runs r ON r.id = l.run_id
    LEFT JOIN employees e ON e.id = r.rider_id LEFT JOIN products p ON p.id = l.product_id
    WHERE r.date BETWEEN ? AND ? GROUP BY r.date, rider, product`).all(from, to);
  const ice = db.prepare(`SELECT o.date, COALESCE(e.nickname, e.name, 'Pick-up') AS rider, COALESCE(p.name, 'Ice') AS product, 'Ice' AS category,
      SUM(o.qty) qty, SUM(o.qty * COALESCE(o.unit_price, 0)) amount, SUM(CASE WHEN o.paid THEN o.qty * COALESCE(o.unit_price,0) ELSE 0 END) collected
    FROM ice_orders o LEFT JOIN employees e ON e.id = o.rider_id LEFT JOIN products p ON p.id = o.product_id
    WHERE o.date BETWEEN ? AND ? AND o.status != 'Cancelled' GROUP BY o.date, rider, product`).all(from, to);
  const walkin = db.prepare(`SELECT w.date, 'Counter' AS rider, COALESCE(p.name, '—') AS product, p.category,
      SUM(w.qty) qty, SUM(w.qty * w.unit_price) amount, SUM(CASE WHEN w.payment != 'Credit' THEN w.qty * w.unit_price ELSE 0 END) collected
    FROM walkin_sales w LEFT JOIN products p ON p.id = w.product_id WHERE w.date BETWEEN ? AND ? GROUP BY w.date, product`).all(from, to);
  const rows = [...delivery.map(r => ({ ...r, channel: 'Delivery' })), ...ice.map(r => ({ ...r, channel: 'Ice' })), ...walkin.map(r => ({ ...r, channel: 'Walk-in' }))];
  const group = key => {
    const m = {};
    for (const r of rows) {
      const k = r[key] || '—';
      m[k] = m[k] || { key: k, qty: 0, amount: 0, collected: 0 };
      m[k].qty += r.qty || 0; m[k].amount += r.amount || 0; m[k].collected += r.collected || 0;
    }
    return Object.values(m).map(x => ({ ...x, amount: money(x.amount), collected: money(x.collected) })).sort((a, b) => b.amount - a.amount);
  };
  const total = rows.reduce((t, r) => ({ qty: t.qty + (r.qty || 0), amount: t.amount + (r.amount || 0), collected: t.collected + (r.collected || 0) }), { qty: 0, amount: 0, collected: 0 });
  return {
    from, to, total: { qty: total.qty, amount: money(total.amount), collected: money(total.collected) },
    byDay: group('date').sort((a, b) => a.key.localeCompare(b.key)), byRider: group('rider'), byProduct: group('product'), byChannel: group('channel'),
  };
}

app.get('/api/reports/sales', (req, res) => {
  if (!canRead(req.user, 'walkin_sales') && !canRead(req.user, 'delivery_runs')) return res.status(403).json({ error: 'No access' });
  const { from, to } = range(req);
  res.json(salesData(from, to));
});

// Agent (rider) commission: units delivered × the product's commission per unit.
// Delivery sheets count every line; ice orders count when not cancelled and a rider is set.
app.get('/api/reports/commissions', (req, res) => {
  const u = req.user;
  if (!(isAdmin(u) || u.role === 'executive' || ['hr', 'accounting', 'production'].some(d => depts(u).includes(d)))) return res.status(403).json({ error: 'No access' });
  const { from, to } = range(req);
  const rows = db.prepare(`
    SELECT rider_id, rider, category, SUM(qty) qty, SUM(commission) commission FROM (
      SELECT r.rider_id, COALESCE(e.nickname, e.name) rider, COALESCE(p.category, 'Other') category, l.qty, l.qty * COALESCE(p.commission, 0) commission
        FROM delivery_lines l JOIN delivery_runs r ON r.id = l.run_id LEFT JOIN employees e ON e.id = r.rider_id LEFT JOIN products p ON p.id = l.product_id
        WHERE r.date BETWEEN ? AND ?
      UNION ALL
      SELECT o.rider_id, COALESCE(e.nickname, e.name), COALESCE(p.category, 'Ice'), o.qty, o.qty * COALESCE(p.commission, 0)
        FROM ice_orders o LEFT JOIN employees e ON e.id = o.rider_id LEFT JOIN products p ON p.id = o.product_id
        WHERE o.date BETWEEN ? AND ? AND o.status != 'Cancelled' AND o.rider_id IS NOT NULL
    ) GROUP BY rider_id, category`).all(from, to, from, to);
  const by = {};
  for (const r of rows) {
    const b = by[r.rider_id] = by[r.rider_id] || { rider_id: r.rider_id, rider: r.rider || '—', water_qty: 0, ice_qty: 0, other_qty: 0, commission: 0 };
    if (r.category === 'Water') b.water_qty += r.qty || 0; else if (r.category === 'Ice') b.ice_qty += r.qty || 0; else b.other_qty += r.qty || 0;
    b.commission = money(b.commission + (r.commission || 0));
  }
  const list = Object.values(by).sort((a, b) => b.commission - a.commission);
  res.json({ from, to, riders: list, total: money(list.reduce((s, r) => s + r.commission, 0)) });
});

// Procurement → Accounting: what each purchase order costs, what has arrived, and what is still owed.
function payables() {
  return db.prepare(`SELECT o.id, o.po_no, o.date, o.item, o.qty, o.unit, o.unit_price, o.status, o.due_date, s.name supplier,
      o.qty * o.unit_price total,
      COALESCE((SELECT SUM(qty_received) FROM receivings WHERE po_id = o.id), 0) received,
      COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE po_id = o.id), 0) paid
    FROM purchase_orders o LEFT JOIN suppliers s ON s.id = o.supplier_id WHERE o.status != 'Cancelled' ORDER BY o.date DESC`).all()
    .map(r => ({ ...r, total: money(r.total), paid: money(r.paid), balance: money(r.total - r.paid) }));
}
app.get('/api/reports/payables', (req, res) => {
  if (!canRead(req.user, 'purchase_orders')) return res.status(403).json({ error: 'No access' });
  const rows = payables();
  res.json({ rows, totalOwed: money(rows.reduce((a, r) => a + Math.max(0, r.balance), 0)) });
});

app.get('/api/reports/containers', (req, res) => {
  if (!canRead(req.user, 'delivery_runs')) return res.status(403).json({ error: 'No access' });
  const rows = db.prepare(`SELECT c.id, c.name, c.blk, c.lot, SUM(COALESCE(l.borrowed,0)) borrowed, SUM(COALESCE(l.returned,0)) returned,
      SUM(COALESCE(l.borrowed,0)) - SUM(COALESCE(l.returned,0)) outstanding, MAX(r.date) last_date
    FROM delivery_lines l JOIN delivery_runs r ON r.id = l.run_id JOIN customers c ON c.id = l.customer_id
    GROUP BY c.id HAVING borrowed > 0 OR returned > 0 ORDER BY outstanding DESC`).all();
  res.json(rows);
});

app.get('/api/reports/receivables', (req, res) => {
  if (!canRead(req.user, 'receivables')) return res.status(403).json({ error: 'No access' });
  const ledger = db.prepare(`SELECT c.id, c.name, SUM(CASE WHEN kind='Payment' THEN -amount ELSE amount END) balance, MAX(date) last_date
    FROM receivables r JOIN customers c ON c.id = r.customer_id GROUP BY c.id`).all();
  const unpaidDeliveries = db.prepare(`SELECT c.id, c.name, SUM(l.qty * l.unit_price) amount, MAX(r.date) last_date
    FROM delivery_lines l JOIN delivery_runs r ON r.id = l.run_id JOIN customers c ON c.id = l.customer_id
    WHERE l.paid = 0 GROUP BY c.id`).all();
  res.json({ ledger: ledger.filter(r => Math.abs(r.balance) > 0.001), unpaidDeliveries });
});

app.get('/api/reports/overview', (req, res) => {
  const u = req.user;
  const { from, to } = range(req);
  const out = { from, to };
  if (canRead(u, 'delivery_runs') || canRead(u, 'walkin_sales')) out.sales = salesData(from, to);
  if (canRead(u, 'expenses')) {
    out.expenses = money(db.prepare('SELECT SUM(amount) s FROM expenses WHERE date BETWEEN ? AND ?').get(from, to).s);
    out.runExpenses = money(db.prepare('SELECT SUM(expenses) s FROM delivery_runs WHERE date BETWEEN ? AND ?').get(from, to).s);
  }
  if (canRead(u, 'delivery_runs')) {
    const runs = db.prepare('SELECT id FROM delivery_runs WHERE date BETWEEN ? AND ?').all(from, to).map(r => runSummary(r.id));
    out.runs = runs.map(s => ({ id: s.run.id, date: s.run.date, rider: s.run.rider, status: s.run.status, ...s.totals }));
    out.containersOut = db.prepare('SELECT SUM(COALESCE(borrowed,0)) - SUM(COALESCE(returned,0)) n FROM delivery_lines').get().n || 0;
    out.pendingIce = db.prepare("SELECT COUNT(*) n, SUM(qty) q FROM ice_orders WHERE status = 'Pending' AND date BETWEEN ? AND ?").get(from, to);
  }
  if (canRead(u, 'attendance')) {
    out.attendance = db.prepare("SELECT status, COUNT(*) n FROM attendance WHERE date = ? GROUP BY status").all(to);
    out.activeEmployees = db.prepare("SELECT COUNT(*) n FROM employees WHERE status = 'Active'").get().n;
  }
  if (canRead(u, 'purchase_orders')) {
    out.owedSuppliers = money(payables().reduce((a, r) => a + Math.max(0, r.balance), 0));
    out.pendingRequests = db.prepare("SELECT COUNT(*) n FROM purchase_requests WHERE status = 'Requested'").get().n;
  }
  if (canRead(u, 'tickets')) out.openTickets = db.prepare("SELECT COUNT(*) n FROM tickets WHERE status != 'Done'").get().n;
  if (canRead(u, 'incidents')) out.openIncidents = db.prepare("SELECT COUNT(*) n FROM incidents WHERE status != 'Closed'").get().n;
  if (canRead(u, 'leads')) out.leads = db.prepare('SELECT stage, COUNT(*) n FROM leads GROUP BY stage').all();
  if (canRead(u, 'goals')) out.goals = db.prepare("SELECT status, COUNT(*) n FROM goals GROUP BY status").all();
  if (canRead(u, 'assets')) out.serviceDue = db.prepare("SELECT COUNT(*) n FROM assets WHERE status != 'Retired' AND next_service IS NOT NULL AND next_service <= date('now', '+7 day')").get().n;
  res.json(out);
});

// ---------- users & audit (Security) ----------
app.get('/api/users', (req, res) => {
  if (!canManageUsers(req.user)) return res.status(403).json({ error: 'No access' });
  res.json(db.prepare('SELECT id, username, name, role, departments, active, created_at FROM users ORDER BY username').all());
});
app.post('/api/users', (req, res) => {
  if (!canManageUsers(req.user)) return res.status(403).json({ error: 'No access' });
  const { username, name, role, departments, password } = req.body || {};
  if (!username || !password || String(password).length < 8) return res.status(400).json({ error: 'Username and a password of 8+ characters are required' });
  if (!['admin', 'executive', 'staff'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
  if (role === 'admin' && !isAdmin(req.user)) return res.status(403).json({ error: 'Only an admin can create admins' });
  try {
    const info = db.prepare('INSERT INTO users (username, password_hash, name, role, departments) VALUES (?,?,?,?,?)')
      .run(String(username).trim(), bcrypt.hashSync(String(password), 10), name || null, role, String(departments || ''));
    audit(req, 'create', 'users', info.lastInsertRowid, { username, role, departments });
    res.json({ id: info.lastInsertRowid });
  } catch (e) { res.status(400).json({ error: e.message.includes('UNIQUE') ? 'Username already taken' : e.message }); }
});
app.put('/api/users/:id', (req, res) => {
  if (!canManageUsers(req.user)) return res.status(403).json({ error: 'No access' });
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'Not found' });
  if ((target.role === 'admin' || req.body.role === 'admin') && !isAdmin(req.user)) return res.status(403).json({ error: 'Only an admin can change admins' });
  const { name, role, departments, active, password } = req.body || {};
  if (role && !['admin', 'executive', 'staff'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
  db.prepare('UPDATE users SET name = COALESCE(?, name), role = COALESCE(?, role), departments = COALESCE(?, departments), active = COALESCE(?, active) WHERE id = ?')
    .run(name ?? null, role ?? null, departments ?? null, active === undefined ? null : (active ? 1 : 0), target.id);
  if (password) {
    if (String(password).length < 8) return res.status(400).json({ error: 'Password must be 8+ characters' });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(password), 10), target.id);
  }
  audit(req, 'update', 'users', target.id, { name, role, departments, active, password: password ? '(reset)' : undefined });
  res.json({ ok: true });
});
app.get('/api/audit', (req, res) => {
  if (!canSeeAudit(req.user)) return res.status(403).json({ error: 'No access' });
  res.json(db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(Math.min(parseInt(req.query.limit, 10) || 300, 2000)));
});

app.get('/healthz', (req, res) => res.json({ ok: true }));
app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

const PORT = process.env.PORT || 3000;
if (require.main === module) app.listen(PORT, () => console.log(`Livingwater MS running on http://localhost:${PORT}`));
module.exports = app;
