/* In-browser runtime for the test copy: runs the real server code (src/*.js) against
   SQLite compiled to JavaScript (sql.js), saved in this browser's localStorage.
   Built into one page by scripts/build-preview.js. */
(function () {
  const STORE_KEY = 'lw-preview-db-v2';
  const SESSION_KEY = 'lw-preview-session';
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage blocked: data lasts until the tab closes */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };

  // ---------- better-sqlite3 on top of sql.js ----------
  let SQL = null, rawDb = null, saveTimer = null;
  const toB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const fromB64 = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
  function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(() => store.set(STORE_KEY, toB64(rawDb.export())), 300); }
  const norm = args => args.map(a => a === undefined ? null : typeof a === 'boolean' ? (a ? 1 : 0) : a);
  function Database() {
    const saved = store.get(STORE_KEY);
    rawDb = saved ? new SQL.Database(fromB64(saved)) : new SQL.Database();
    rawDb.exec('PRAGMA foreign_keys = ON');
  }
  Database.prototype.pragma = function (p) { if (/foreign_keys/.test(p)) rawDb.exec('PRAGMA ' + p); };
  Database.prototype.exec = function (sql) { rawDb.exec(sql); scheduleSave(); };
  Database.prototype.prepare = function (sql) {
    const rows = args => { const st = rawDb.prepare(sql); st.bind(norm(args)); const out = []; while (st.step()) out.push(st.getAsObject()); st.free(); return out; };
    return {
      all: (...a) => rows(a),
      get: (...a) => rows(a)[0],
      run: (...a) => {
        rawDb.run(sql, norm(a));
        const changes = rawDb.getRowsModified();
        const id = rawDb.exec('SELECT last_insert_rowid()')[0].values[0][0];
        scheduleSave();
        return { changes, lastInsertRowid: id };
      },
    };
  };

  // ---------- tiny Express stand-in ----------
  const routes = [];
  function compile(path) {
    if (path instanceof RegExp) return { re: path, keys: [] };
    const keys = [];
    const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    return { re, keys };
  }
  function makeApp() {
    const app = {};
    app.use = (a, ...fns) => {
      if (typeof a === 'function') fns.unshift(a), a = '';
      for (const fn of fns) routes.push({ method: '*', prefix: a, fn });
    };
    for (const m of ['get', 'post', 'put', 'delete']) {
      app[m] = (path, ...fns) => routes.push({ method: m.toUpperCase(), ...compile(path), fns });
    }
    app.listen = () => {};
    return app;
  }
  const express = Object.assign(makeApp, { json: () => (q, s, n) => n(), static: () => (q, s, n) => n() });

  let sessionData = (() => { try { return JSON.parse(store.get(SESSION_KEY) || '{}'); } catch { return {}; } })();
  function makeSession() {
    const s = Object.assign({}, sessionData);
    Object.defineProperties(s, {
      regenerate: { value(cb) { for (const k of Object.keys(s)) delete s[k]; cb(); } },
      destroy: { value(cb) { for (const k of Object.keys(s)) delete s[k]; cb(); } },
    });
    return s;
  }

  async function dispatch(method, url, body) {
    const u = new URL(url, 'http://local');
    const req = { method, path: u.pathname, query: Object.fromEntries(u.searchParams), body: body || {}, params: {}, ip: 'local', session: makeSession() };
    return new Promise(resolve => {
      const res = {
        statusCode: 200,
        status(c) { this.statusCode = c; return this; },
        json(d) { sessionData = { ...req.session }; store.set(SESSION_KEY, JSON.stringify(sessionData)); resolve({ status: this.statusCode, data: d }); },
        sendFile() { resolve({ status: 404, data: { error: 'Not found' } }); },
      };
      const chain = [];
      for (const r of routes) {
        if (r.method === '*') { if (!r.prefix || req.path.startsWith(r.prefix)) chain.push({ fn: r.fn }); continue; }
        if (r.method !== method) continue;
        const m = req.path.match(r.re);
        if (!m) continue;
        const params = {}; r.keys.forEach((k, i) => params[k] = decodeURIComponent(m[i + 1]));
        r.fns.forEach(fn => chain.push({ fn, params }));
      }
      let i = 0;
      const next = () => {
        const step = chain[i++];
        if (!step) return resolve({ status: 404, data: { error: 'Not found' } });
        if (step.params) req.params = step.params;
        try { step.fn(req, res, next); } catch (e) { console.error(e); resolve({ status: 500, data: { error: e.message } }); }
      };
      next();
    });
  }

  // ---------- other modules the server needs ----------
  const hash = s => { let h = 0x811c9dc5; for (const ch of 'lw:' + s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return 'local$' + h.toString(16); };
  const fakes = {
    express,
    'express-session': () => (req, res, next) => next(),
    bcryptjs: { hashSync: p => hash(p), compareSync: (p, h) => hash(p) === h },
    'better-sqlite3': Database,
    path: { join: (...p) => p.join('/'), dirname: p => p.split('/').slice(0, -1).join('/') || '.' },
    fs: { mkdirSync() {} },
    crypto: { randomBytes: () => ({ toString: () => 'preview' }) },
  };
  const cache = {};
  function makeRequire() {
    return name => {
      if (fakes[name]) return fakes[name];
      const key = name.replace(/^\.\//, '').replace(/\.js$/, '');
      if (cache[key]) return cache[key].exports;
      const mod = cache[key] = { exports: {} };
      window.__LW_MODULES[key](mod, mod.exports, makeRequire());
      return mod.exports;
    };
  }

  // ---------- sample data for the test copy ----------
  async function seedSamples() {
    const call = async (m, p, b) => { const r = await dispatch(m, p, b); if (r.status >= 400) throw new Error(p + ': ' + r.data.error); return r.data; };
    await call('POST', '/api/login', { username: 'admin', password: 'livingwater' });
    const d = n => { const x = new Date(); x.setDate(x.getDate() - n); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
    const prods = await call('GET', '/api/lookup/products');
    const emps = await call('GET', '/api/lookup/employees');
    const P = price => prods.find(p => p.price === price);
    const E = n => emps.find(e => e.label === n).id;
    const names = [['Santos', '3', '12'], ['Reyes', '5', '7'], ['Dela Cruz', '2', '4'], ['Garcia', '7', '19'], ['Mendoza', '1', '9'], ['Aling Nena Store', '4', '1'], ['Bautista', '6', '15'], ['Lim Eatery', '8', '3']];
    const cust = [];
    for (const [name, blk, lot] of names) cust.push(await call('POST', '/api/e/customers', { name: name + ' (sample)', blk, lot, type: /Store|Eatery/.test(name) ? 'Store' : 'Household' }));
    const riders = ['Mike', 'Khurtz', 'Ram'];
    for (let day = 6; day >= 0; day--) {
      for (const [ri, rider] of riders.entries()) {
        if (day === 0 && ri === 2) continue;
        const run = await call('POST', '/api/e/delivery_runs', { date: d(day), rider_id: E(rider), expenses: 150 + ri * 50, expense_notes: 'Gas', status: day > 1 ? 'Verified' : 'Open', checked_by: day > 1 ? 'Raymond' : '' });
        let collected = 0;
        for (let k = 0; k < 6; k++) {
          const c = cust[(k + day + ri) % cust.length];
          const price = [25, 25, 20, 30, 25, 25][k];
          const qty = 1 + ((k + day) % 4);
          const paid = (k + day + ri) % 7 !== 0;
          if (paid) collected += qty * price;
          await call('POST', '/api/e/delivery_lines', { run_id: run.id, customer_id: c.id, blk: c.blk, lot: c.lot, product_id: P(price).id, unit_price: price, qty, borrowed: k % 3 === 0 ? 1 : 0, returned: k === 0 ? 1 : 0, paid: paid ? 1 : 0, del_time: `0${8 + k}:15`.slice(-5) });
        }
        const net = collected - (150 + ri * 50) - (day % 3 === 0 ? 20 : 0);
        const count = { 500: Math.floor(net / 500) }; let rest = net % 500;
        count[100] = Math.floor(rest / 100); rest %= 100; count[20] = Math.floor(rest / 20); count.coins = rest % 20;
        await call('PUT', '/api/e/delivery_runs/' + run.id, { cash_count: JSON.stringify(count) });
      }
      for (const [i, rider] of ['Khurtz', 'Ram', 'Mark', 'Mike', 'Jonar'].entries()) {
        const big = (i + day) % 2 === 0;
        await call('POST', '/api/e/ice_orders', { date: d(day), rider_id: E(rider), customer_id: cust[(i + day) % cust.length].id, product_id: P(big ? 180 : 170).id, unit_price: big ? 180 : 170, qty: 2 + ((i + day) % 5), status: day === 0 && i > 2 ? 'Pending' : 'Delivered', paid: day === 0 && i > 2 ? 0 : 1 });
      }
      await call('POST', '/api/e/walkin_sales', { date: d(day), product_id: P(25).id, qty: 4 + (day % 3), unit_price: 25 });
    }
    await call('POST', '/api/e/expenses', { date: d(1), category: 'Electricity', description: 'Meralco bill (sample)', amount: 6850 });
    await call('POST', '/api/e/expenses', { date: d(3), category: 'Filters & supplies', description: 'Caps and seals (sample)', amount: 1200 });
    await call('POST', '/api/e/receivables', { date: d(2), customer_id: cust[5].id, amount: 900, kind: 'Charge', notes: 'Sample' });
    const sup = await call('POST', '/api/e/suppliers', { name: 'AquaPure Supply (sample)', contact_person: 'Joy', supplies: 'Filters, caps, seals', terms: '15 days' });
    const sup2 = await call('POST', '/api/e/suppliers', { name: 'Metro Ice Bags (sample)', supplies: 'Ice sacks', terms: 'Cash on delivery' });
    const po = await call('POST', '/api/e/purchase_orders', { date: d(3), po_no: 'PO-0001', supplier_id: sup.id, item: 'Sediment filter 20"', qty: 10, unit: 'pc', unit_price: 145, status: 'Sent', due_date: d(-12) });
    await call('POST', '/api/e/receivings', { date: d(1), po_id: po.id, qty_received: 6, received_by: 'Mike', dr_no: 'DR-5521' });
    await call('POST', '/api/e/supplier_payments', { date: d(1), po_id: po.id, amount: 500, method: 'GCash', reference: 'Sample' });
    const po0 = await call('POST', '/api/e/purchase_orders', { date: d(6), po_no: 'PO-0000', supplier_id: sup2.id, item: 'Ice sacks', qty: 1000, unit: 'pc', unit_price: 2, status: 'Sent', due_date: d(1) });
    await call('POST', '/api/e/receivings', { date: d(5), po_id: po0.id, qty_received: 1000, received_by: 'Khurtz' });
    await call('POST', '/api/e/assets', { name: 'RO filter system', type: 'Filter system', location: 'Station', next_service: d(-5), status: 'Working' });
    await call('POST', '/api/e/assets', { name: 'Ice machine #1', type: 'Ice machine', location: 'Back room', next_service: d(-30), status: 'Working' });
    await call('POST', '/api/e/tickets', { date: d(0), title: 'Freezer door seal loose (sample)', priority: 'Normal' });
    await call('POST', '/api/e/goals', { title: 'Reach 300 containers a day (sample)', owner: 'Raymond', status: 'On track' });
    await call('POST', '/api/e/leads', { name: 'New subdivision HOA (sample)', area: 'Phase 3', source: 'Referral', stage: 'Contacted' });
    for (const e of ['Mike', 'Khurtz', 'Ram', 'Mark', 'Jonar']) {
      await call('PUT', '/api/e/employees/' + E(e), { daily_rate: 450, date_hired: '2025-06-01' });
      for (let day = 13; day >= 0; day--) await call('POST', '/api/e/attendance', { date: d(day), employee_id: E(e), time_in: '07:00', status: (day + e.length) % 9 === 0 ? 'Absent' : 'Present' });
    }
    const loan = await call('POST', '/api/e/employee_loans', { date: d(20), employee_id: E('Ram'), type: 'Loan', amount: 5000, deduction_per_payroll: 500, purpose: 'Tuition (sample)', approved_by: 'Raymond' });
    await call('POST', '/api/e/loan_payments', { date: d(15), loan_id: loan.id, amount: 500 });
    await call('POST', '/api/e/loan_payments', { date: d(1), loan_id: loan.id, amount: 500 });
    const ca = await call('POST', '/api/e/employee_loans', { date: d(5), employee_id: E('Jonar'), type: 'Cash advance', amount: 1000, deduction_per_payroll: 1000, purpose: 'Sample' });
    await call('POST', '/api/e/loan_payments', { date: d(0), loan_id: ca.id, amount: 1000 });
    await call('POST', '/api/e/employee_income', { date: d(2), employee_id: E('Mike'), type: 'Incentive', amount: 300, description: 'Most containers this week (sample)' });
    await call('POST', '/api/e/employee_income', { date: d(4), employee_id: E('Khurtz'), type: 'Allowance', amount: 150, description: 'Load allowance (sample)' });
    await call('POST', '/api/e/employee_income', { date: d(6), employee_id: E('Mark'), type: 'Other income', amount: 200, description: 'Helped at refilling (sample)' });
    // a drawn sample "photo" of a paper sheet and a whiteboard
    const fake = (titleText, lines) => {
      const c = document.createElement('canvas'); c.width = 900; c.height = 600; const g = c.getContext('2d');
      g.fillStyle = titleText.includes('Ice') ? '#f7f9fb' : '#fffdf5'; g.fillRect(0, 0, 900, 600);
      g.fillStyle = '#1b3a8a'; g.font = 'bold 34px sans-serif'; g.fillText(titleText, 30, 55);
      g.font = '24px sans-serif'; g.fillStyle = '#222';
      lines.forEach((l, i) => { g.fillText(l, 30, 110 + i * 38); g.strokeStyle = '#c9d3e0'; g.beginPath(); g.moveTo(30, 120 + i * 38); g.lineTo(870, 120 + i * 38); g.stroke(); });
      g.fillStyle = '#c43a3a'; g.font = 'bold 22px sans-serif'; g.fillText('SAMPLE', 760, 580);
      return c.toDataURL('image/jpeg', 0.7);
    };
    const mikeToday = (await call('GET', `/api/e/delivery_runs?date=${d(0)}&rider_id=${E('Mike')}`))[0];
    await call('POST', '/api/uploads', { kind: 'Delivery sheet', date: d(0), rider_id: E('Mike'), run_id: mikeToday?.id, filename: 'sheet-mike.jpg', data: fake('Water Daily Prod · Mike', ['# Blk Lot  Name        Qty  DEL   BWD RET PD', '1  3   12  Santos       2  8:15  1   -   50', '2  5   7   Reyes        3  9:15  -   1   75', '3  2   4   Dela Cruz    1  10:15 -   -   20', 'Expenses 150 (gas)', 'Cash 500x0 100x1 20x2 coins 5']) });
    await call('POST', '/api/uploads', { kind: 'Ice whiteboard', date: d(0), filename: 'whiteboard.jpg', data: fake('Ice Daily Prod', ['Khurtz: Aling Nena 4, Lim Eatery 3', 'Ram: Garcia 5, Mendoza 2', 'Mark: Bautista 6', 'Mike: Santos 3   Jonar: Reyes 4', 'Pick-up: 16-28=12']) });
    await call('POST', '/api/logout');
    sessionData = {}; store.del(SESSION_KEY);
  }

  // ---------- boot ----------
  window.fetch = (orig => async (url, opts = {}) => {
    const path = typeof url === 'string' ? url : url.url;
    if (!path.startsWith('/api') && !path.startsWith('/healthz')) return orig(url, opts);
    const r = await dispatch((opts.method || 'GET').toUpperCase(), path, opts.body ? JSON.parse(opts.body) : undefined);
    return new Response(JSON.stringify(r.data), { status: r.status, headers: { 'Content-Type': 'application/json' } });
  })(window.fetch.bind(window));

  window.lwResetPreview = () => { store.del(STORE_KEY); store.del(SESSION_KEY); location.reload(); };

  async function start() {
    const status = document.getElementById('previewStatus');
    try {
      SQL = await window.initSqlJs();
      // Ask Claude in the test copy uses Claude through the page itself (no API key needed).
      globalThis.__askClaude = async (system, user) => {
        const sample = window.claude?.use ? await window.claude.use('sample') : null;
        if (!sample) { const e = new Error('Ask Claude works when this page is opened on claude.ai.'); e.status = 503; throw e; }
        try { return (await sample(system + '\n\n---\n\n' + user, { cache: false })).text; }
        catch (err) { const e = new Error(err?.code === 'not_granted' ? 'Claude access was not allowed for this page.' : 'Claude could not answer: ' + (err?.message || err?.code)); e.status = 502; throw e; }
      };
      const fresh = !store.get(STORE_KEY);
      makeRequire()('./server');
      if (fresh) { if (status) status.textContent = 'Loading sample data…'; await seedSamples(); }
      rawDb && store.set(STORE_KEY, toB64(rawDb.export()));
      if (status) status.textContent = '';
      window.__startApp();
    } catch (e) {
      console.error(e);
      if (status) status.textContent = 'The test copy could not start: ' + e.message;
    }
  }
  start();
})();
