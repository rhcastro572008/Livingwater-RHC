/* Livingwater Management System — single-page front end (no build step). */
const $ = (s, el = document) => el.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = n => '₱' + (Number(n) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const shiftDate = (s, days) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

let META = null;
const lookups = {};

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  if (res.status === 401 && !path.endsWith('/login')) { showLogin(); throw new Error('Not signed in'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2200); }
const fail = e => toast('⚠ ' + e.message);
// Two-tap confirm inside the page (browser confirm() dialogs are not available everywhere).
function confirmTap(btn, action, prompt = 'Tap again to delete') {
  btn.onclick = async () => {
    if (btn.dataset.armed) { delete btn.dataset.armed; await action(); return; }
    const old = btn.textContent; btn.dataset.armed = '1'; btn.textContent = prompt;
    setTimeout(() => { if (btn.isConnected && btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = old; } }, 3000);
  };
}

async function lookup(ent, force) {
  if (!lookups[ent] || force) lookups[ent] = await api('/api/lookup/' + ent);
  return lookups[ent];
}
const labelOf = (ent, id) => (lookups[ent] || []).find(r => r.id === id)?.label ?? (id == null ? '' : '#' + id);

// ---------- auth ----------
function showLogin() { $('#shell').classList.add('hidden'); $('#login').classList.remove('hidden'); }
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  try { await api('/api/login', { method: 'POST', body: Object.fromEntries(f) }); $('#loginError').textContent = ''; boot(); }
  catch (err) { $('#loginError').textContent = err.message; }
});
$('#logoutBtn').onclick = async () => { await api('/api/logout', { method: 'POST' }); location.hash = ''; showLogin(); };
$('#menuBtn').onclick = () => $('#sidebar').classList.toggle('open');

async function boot() {
  try { META = await api('/api/meta'); } catch { return showLogin(); }
  $('#login').classList.add('hidden'); $('#shell').classList.remove('hidden');
  $('#who').textContent = `${META.user.name || META.user.username} · ${META.user.role}`;
  buildNav(); route();
}

// ---------- navigation ----------
const can = k => META.entities[k]?.canRead;
const canHrMoney = () => META.user.role === 'admin' || META.user.role === 'executive' || ['hr', 'accounting'].some(d => META.user.departments.split(',').includes(d));
function navItems() {
  const E = k => ({ href: '#/m/' + k, label: META.entities[k].label, show: can(k) });
  return [
    ['Overview', [{ href: '#/', label: 'Dashboard', show: true }]],
    ['Production', [
      { href: '#/production/sheets', label: 'Daily Delivery Sheets', show: can('delivery_runs') },
      { href: '#/production/ice', label: 'Ice Board', show: can('ice_orders') },
      { href: '#/production/uploads', label: 'Sheet & Whiteboard Uploads', show: META.canUpload || META.canSeeAllUploads },
      E('ice_orders'),
      { href: '#/production/containers', label: 'Container Balances', show: can('delivery_runs') },
      E('production_batches'),
    ]],
    ['Sales', [
      { href: '#/sales/report', label: 'Sales Report', show: can('walkin_sales') || can('delivery_runs') },
      E('walkin_sales'), E('customers'), E('products'),
    ]],
    ['Marketing', [E('campaigns'), E('leads')]],
    ['Accounting', [
      { href: '#/accounting/remittance', label: 'Rider Remittances', show: can('delivery_runs') && can('expenses') },
      E('expenses'), E('receivables'),
      { href: '#/accounting/balances', label: 'Who Owes Us', show: can('receivables') },
    ]],
    ['Procurement (admin)', [E('purchase_orders'), E('receivings'), E('suppliers'), E('supplier_payments'),
      { href: '#/procurement/payables', label: 'Payables to Suppliers', show: can('purchase_orders') }]],
    ['HR', [E('employees'), E('attendance'), E('payroll'),
      { href: '#/hr/pay', label: 'Pay Summary', show: canHrMoney() },
      E('employee_income'), E('employee_loans'), E('loan_payments'),
      { href: '#/hr/loans', label: 'Loan Balances', show: canHrMoney() },
      { href: '#/hr/commissions', label: 'Agent Commissions', show: META.user.role !== 'staff' || ['hr', 'accounting', 'production'].some(d => META.user.departments.split(',').includes(d)) }]],
    ['Executives', [E('goals')]],
    ['Product Development', [E('product_projects')]],
    ['IT', [{ href: '#/it/assistant', label: 'Ask Claude', show: META.user.role !== 'rider' }, E('ai_prompts'), E('assets'), E('tickets')]],
    ['Security', [
      E('incidents'),
      { href: '#/security/users', label: 'Users & Access', show: META.canManageUsers },
      { href: '#/security/audit', label: 'Audit Log', show: META.canSeeAudit },
    ]],
  ];
}
function buildNav() {
  $('#nav').innerHTML = navItems().map(([g, items]) => {
    const vis = items.filter(i => i.show);
    return vis.length ? `<h4>${esc(g)}</h4>` + vis.map(i => `<a href="${i.href}">${esc(i.label)}</a>`).join('') : '';
  }).join('');
}
function setActive() {
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.getAttribute('href') === (location.hash || '#/')));
  $('#sidebar').classList.remove('open');
}
window.addEventListener('hashchange', route);

async function route() {
  if (!META) return;
  const h = (location.hash || '#/').slice(1);
  const parts = h.split('/').filter(Boolean);
  setActive();
  const v = $('#view');
  v.innerHTML = '<p class="muted">Loading…</p>';
  try {
    if (!parts.length) return await viewDashboard(v);
    if (parts[0] === 'm') return await viewEntity(v, parts[1]);
    if (parts[0] === 'production' && parts[1] === 'sheets') return await viewSheets(v);
    if (parts[0] === 'production' && parts[1] === 'sheet') return await viewSheet(v, parts[2]);
    if (parts[0] === 'production' && parts[1] === 'ice') return await viewIceBoard(v);
    if (parts[0] === 'production' && parts[1] === 'containers') return await viewContainers(v);
    if (parts[0] === 'sales' && parts[1] === 'report') return await viewSalesReport(v);
    if (parts[0] === 'accounting' && parts[1] === 'remittance') return await viewRemittance(v);
    if (parts[0] === 'accounting' && parts[1] === 'balances') return await viewBalances(v);
    if (parts[0] === 'procurement' && parts[1] === 'payables') return await viewPayables(v);
    if (parts[0] === 'it' && parts[1] === 'assistant') return await viewAssistant(v);
    if (parts[0] === 'production' && parts[1] === 'uploads') return await viewUploads(v);
    if (parts[0] === 'hr' && parts[1] === 'pay') return await viewPay(v);
    if (parts[0] === 'hr' && parts[1] === 'loans') return await viewLoans(v);
    if (parts[0] === 'hr' && parts[1] === 'commissions') return await viewCommissions(v);
    if (parts[0] === 'security' && parts[1] === 'users') return await viewUsers(v);
    if (parts[0] === 'security' && parts[1] === 'audit') return await viewAudit(v);
    if (parts[0] === 'account') return viewAccount(v);
    v.innerHTML = '<p>Page not found.</p>';
  } catch (e) { v.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}
const title = t => { $('#pageTitle').textContent = t; document.title = t + ' · Livingwater'; };

// ---------- shared UI pieces ----------
const stat = (label, value, cls = '') => `<div class="card stat"><div class="l">${esc(label)}</div><div class="v ${cls}">${value}</div></div>`;
function rangeBar(from, to) {
  return `<div class="toolbar">
    <label>From<input type="date" id="rFrom" value="${from}"></label>
    <label>To<input type="date" id="rTo" value="${to}"></label>
    <button class="btn" data-r="0">Today</button><button class="btn" data-r="7">Last 7 days</button><button class="btn" data-r="30">Last 30 days</button>
    <button class="btn primary" id="rGo">Show</button></div>`;
}
function wireRange(root, cb) {
  $('#rGo', root).onclick = () => cb($('#rFrom', root).value, $('#rTo', root).value);
  root.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { const n = +b.dataset.r; cb(n ? shiftDate(today(), -(n - 1)) : today(), today()); });
}
function table(cols, rows, { onClick, foot } = {}) {
  if (!rows.length) return '<p class="muted">Nothing here yet.</p>';
  const head = cols.map(c => `<th class="${c.num ? 'num' : ''}">${esc(c.label)}</th>`).join('');
  const body = rows.map((r, i) => `<tr ${onClick ? `class="click" data-i="${i}"` : ''}>${cols.map(c => `<td class="${c.num ? 'num' : ''}">${c.html ? c.html(r) : esc(c.get ? c.get(r) : r[c.key])}</td>`).join('')}</tr>`).join('');
  const f = foot ? `<tfoot><tr>${cols.map(c => `<td class="${c.num ? 'num' : ''}">${foot[c.key] ?? ''}</td>`).join('')}</tr></tfoot>` : '';
  return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${f}</table></div>`;
}
function wireRows(root, rows, onClick) { root.querySelectorAll('tr.click').forEach(tr => tr.onclick = () => onClick(rows[+tr.dataset.i])); }
function bars(rows, max) {
  return rows.map(r => `<div style="display:grid;grid-template-columns:120px 1fr 100px;gap:8px;align-items:center;margin:4px 0">
    <span>${esc(r.key)}</span><div class="bar" style="width:${max ? Math.max(2, r.amount / max * 100) : 0}%"></div><span class="num">${peso(r.amount)}</span></div>`).join('') || '<p class="muted">No sales in this range.</p>';
}

// ---------- generic form ----------
async function fieldInput(f, value) {
  const v = value ?? (f.default ?? '');
  const req = f.required ? 'required' : '';
  switch (f.type) {
    case 'textarea': return `<textarea name="${f.name}" ${req}>${esc(v)}</textarea>`;
    case 'number': case 'money': return `<input type="number" step="any" name="${f.name}" value="${esc(v)}" ${req}>`;
    case 'date': return `<input type="date" name="${f.name}" value="${esc(v || (f.required ? today() : ''))}" ${req}>`;
    case 'time': return `<input type="time" name="${f.name}" value="${esc(v)}">`;
    case 'bool': return `<input type="checkbox" name="${f.name}" ${Number(v) ? 'checked' : ''}>`;
    case 'select': return `<select name="${f.name}" ${req}><option value=""></option>${f.options.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    case 'ref': {
      const opts = await lookup(f.ref);
      return `<select name="${f.name}" ${req}><option value=""></option>${opts.map(o => `<option value="${o.id}" ${o.id === Number(v) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
    }
    default: return `<input name="${f.name}" value="${esc(v)}" ${req}>`;
  }
}
function readForm(form, fields) {
  const out = {};
  for (const f of fields) {
    const el = form.elements[f.name];
    if (!el) continue;
    out[f.name] = f.type === 'bool' ? (el.checked ? 1 : 0) : el.value;
  }
  return out;
}
async function openForm(entKey, record, { onSaved, preset = {} } = {}) {
  const ent = META.entities[entKey];
  const editable = record ? ent.canWrite : ent.canCreate;
  const fields = ent.fields.filter(f => !f.hidden);
  const rec = { ...preset, ...(record || {}) };
  const inputs = await Promise.all(fields.map(async f => `<label class="${f.type === 'textarea' ? 'full' : ''}">${esc(f.label)}${f.required ? ' *' : ''}${await fieldInput(f, rec[f.name])}</label>`));
  const form = $('#modalForm');
  form.innerHTML = `<h3>${record ? 'Edit' : 'New'} · ${esc(ent.label)}</h3>
    <div class="form-grid">${inputs.join('')}</div>
    <p class="error" id="formErr"></p>
    <div class="actions">
      ${record && ent.canWrite ? '<button class="btn danger" value="delete" type="button" id="delBtn">Delete</button>' : ''}
      <div class="spacer"></div>
      <button class="btn" value="cancel" formnovalidate>Cancel</button>
      ${editable ? '<button class="btn primary" value="save" id="saveBtn">Save</button>' : ''}
    </div>`;
  if (!editable) form.querySelectorAll('input,select,textarea').forEach(el => el.disabled = true);
  const dlg = $('#modal');
  dlg.showModal();
  const del = $('#delBtn', form);
  if (del) confirmTap(del, async () => {
    try { await api(`/api/e/${entKey}/${record.id}`, { method: 'DELETE' }); dlg.close(); toast('Deleted'); lookups[entKey] = null; onSaved && onSaved(); } catch (e) { fail(e); }
  });
  const save = $('#saveBtn', form);
  if (save) save.onclick = async ev => {
    if (!form.reportValidity()) return;
    ev.preventDefault();
    try {
      const body = readForm(form, fields);
      const saved = record ? await api(`/api/e/${entKey}/${record.id}`, { method: 'PUT', body }) : await api(`/api/e/${entKey}`, { method: 'POST', body });
      dlg.close(); toast('Saved'); lookups[entKey] = null; onSaved && onSaved(saved);
    } catch (e) { $('#formErr', form).textContent = e.message; }
  };
}

function cellValue(ent, f, r) {
  const v = r[f.name];
  if (f.type === 'ref') return esc(labelOf(f.ref, v));
  if (f.type === 'money') return v == null ? '' : peso(v);
  if (f.type === 'bool') return Number(v) ? '✓' : '';
  if (f.type === 'select' && v) return `<span class="pill">${esc(v)}</span>`;
  return esc(v);
}

// ---------- generic module page ----------
async function viewEntity(v, entKey, opts = {}) {
  const ent = META.entities[entKey];
  if (!ent || !ent.canRead) { v.innerHTML = '<p>No access.</p>'; return; }
  title(opts.title || ent.label);
  const fields = ent.fields.filter(f => !f.hidden);
  const listCols = (ent.list || fields.slice(0, 6).map(f => f.name)).map(n => fields.find(f => f.name === n)).filter(Boolean);
  await Promise.all(listCols.filter(f => f.type === 'ref').map(f => lookup(f.ref)));
  const dateField = fields.find(f => f.type === 'date');
  const state = { q: '', from: '', to: '' };
  v.innerHTML = `<div class="card">
    <div class="toolbar">
      <label>Search<input id="q" placeholder="Type to search"></label>
      ${dateField ? '<label>From<input type="date" id="from"></label><label>To<input type="date" id="to"></label>' : ''}
      <div class="spacer"></div>
      ${ent.canCreate ? '<button class="btn primary" id="newBtn">+ New</button>' : ''}
    </div></div>
    <div class="card" id="list"></div>`;
  async function load() {
    const qs = new URLSearchParams(Object.entries(state).filter(([, x]) => x));
    const rows = await api(`/api/e/${entKey}?${qs}`);
    const cols = listCols.map(f => ({ label: f.label, num: ['money', 'number'].includes(f.type), html: r => cellValue(ent, f, r) }));
    $('#list', v).innerHTML = `<p class="muted">${rows.length} record(s)</p>` + table(cols, rows, { onClick: true });
    wireRows($('#list', v), rows, r => opts.onRow ? opts.onRow(r) : openForm(entKey, r, { onSaved: load }));
  }
  let t;
  $('#q', v).oninput = e => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value; load().catch(fail); }, 250); };
  if (dateField) { $('#from', v).onchange = e => { state.from = e.target.value; load().catch(fail); }; $('#to', v).onchange = e => { state.to = e.target.value; load().catch(fail); }; }
  if ($('#newBtn', v)) $('#newBtn', v).onclick = () => opts.onNew ? opts.onNew() : openForm(entKey, null, { onSaved: load });
  await load();
}

// ---------- Dashboard ----------
async function viewDashboard(v, from = today(), to = today()) {
  title('Dashboard');
  const o = await api(`/api/reports/overview?from=${from}&to=${to}`);
  const s = o.sales;
  const short = (o.runs || []).reduce((a, r) => a + r.over_short, 0);
  const max = s ? Math.max(0, ...s.byRider.map(r => r.amount)) : 0;
  v.innerHTML = `<div class="card">${rangeBar(from, to)}</div>
    <div class="grid">
      ${s ? stat('Sales', peso(s.total.amount)) + stat('Collected', peso(s.total.collected)) + stat('Units sold', s.total.qty) : ''}
      ${o.runs ? stat('Cash over / short', peso(short), short < 0 ? 'bad' : 'good') + stat('Containers still out', o.containersOut, 'warn') + stat('Pending ice orders', `${o.pendingIce.n || 0} (${o.pendingIce.q || 0} bags)`) : ''}
      ${o.expenses !== undefined ? stat('Expenses (office + riders)', peso(o.expenses + o.runExpenses)) : ''}
      ${s && o.expenses !== undefined ? stat('Collected less expenses', peso(s.total.collected - o.expenses - o.runExpenses)) : ''}
      ${o.owedSuppliers !== undefined ? stat('Owed to suppliers', peso(o.owedSuppliers), o.owedSuppliers ? 'warn' : '') : ''}
      ${o.activeEmployees !== undefined ? stat('Active employees', o.activeEmployees) : ''}
      ${o.openTickets !== undefined ? stat('Open IT/repair tickets', o.openTickets) : ''}
      ${o.serviceDue !== undefined ? stat('Equipment service due (7 days)', o.serviceDue, o.serviceDue ? 'warn' : '') : ''}
      ${o.openIncidents !== undefined ? stat('Open security incidents', o.openIncidents, o.openIncidents ? 'bad' : '') : ''}
    </div>
    ${s ? `<div class="grid-2">
      <div class="card"><h3>Sales by rider / channel</h3>${bars(s.byRider, max)}</div>
      <div class="card"><h3>Sales by product</h3>${table([{ label: 'Product', key: 'key' }, { label: 'Qty', key: 'qty', num: true }, { label: 'Amount', num: true, get: r => peso(r.amount) }], s.byProduct)}</div>
    </div>` : ''}
    ${o.runs ? `<div class="card"><h3>Delivery sheets</h3>${table([
      { label: 'Date', key: 'date' }, { label: 'Rider', key: 'rider' }, { label: 'Status', html: r => `<span class="pill">${esc(r.status)}</span>` },
      { label: 'Qty', key: 'qty', num: true }, { label: 'Collected', num: true, get: r => peso(r.collected) },
      { label: 'Over / short', num: true, html: r => `<span class="${r.over_short < 0 ? 'bad' : 'good'}">${peso(r.over_short)}</span>` }], o.runs, { onClick: true })}</div>` : ''}
    ${o.leads ? `<div class="card"><h3>Leads by stage</h3>${o.leads.map(l => `<span class="pill">${esc(l.stage)}: ${l.n}</span>`).join(' ') || '<span class="muted">No leads yet.</span>'}</div>` : ''}
    ${o.goals ? `<div class="card"><h3>Goals</h3>${o.goals.map(l => `<span class="pill">${esc(l.status)}: ${l.n}</span>`).join(' ') || '<span class="muted">No goals yet.</span>'}</div>` : ''}`;
  wireRange(v, (f, t) => viewDashboard(v, f, t).catch(fail));
  if (o.runs) wireRows(v, o.runs, r => location.hash = '#/production/sheet/' + r.id);
}

// ---------- Production: delivery sheets ----------
async function viewSheets(v) {
  await lookup('employees');
  await viewEntity(v, 'delivery_runs', {
    title: 'Daily Delivery Sheets',
    onRow: r => location.hash = '#/production/sheet/' + r.id,
    onNew: () => openForm('delivery_runs', null, { preset: { date: today() }, onSaved: r => r && (location.hash = '#/production/sheet/' + r.id) }),
  });
}

const DENOMS = ['1000', '500', '200', '100', '50', '20'];
async function viewSheet(v, id) {
  const [customers, products] = await Promise.all([lookup('customers'), lookup('products'), lookup('employees')]);
  const S = await api('/api/reports/run/' + id);
  const ent = META.entities.delivery_runs;
  const w = ent.canWrite;
  title(`Delivery sheet · ${S.run.rider || ''} · ${S.run.date}`);
  const dis = w ? '' : 'disabled';
  const custOpts = sel => `<option value=""></option>` + customers.map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
  const prodOpts = sel => `<option value=""></option>` + products.filter(p => p.active || p.id === sel).map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.label)}</option>`).join('');
  const T = S.totals;
  v.innerHTML = `
    <div class="card"><div class="toolbar">
      <a class="btn" href="#/production/sheets">← All sheets</a>
      <div class="spacer"></div>
      ${w ? '<button class="btn" id="editHead">Edit header</button>' : ''}
      <button class="btn print-btn" onclick="window.print()">Print</button>
    </div>
    <p>Rider <b>${esc(S.run.rider)}</b> · ${esc(S.run.date)} · Status <span class="pill">${esc(S.run.status)}</span> · Checked by ${esc(S.run.checked_by || '—')}</p>
    ${S.run.notes ? `<p class="muted">${esc(S.run.notes)}</p>` : ''}</div>
    <div class="grid">
      ${stat('Containers delivered', T.qty)}${stat('Sales', peso(T.sales))}${stat('Collected (paid)', peso(T.collected))}
      ${stat('Unpaid / credit', peso(T.unpaid), T.unpaid ? 'warn' : '')}${stat('Borrowed / returned', `${T.borrowed} / ${T.returned}`)}${stat('Rider commission', peso(T.commission))}
      ${stat('Over / short', peso(T.over_short), T.over_short < 0 ? 'bad' : 'good')}
    </div>
    <div class="card sheet"><h3>Deliveries</h3><div class="table-wrap"><table>
      <thead><tr><th>#</th><th>Customer</th><th>Blk</th><th>Lot</th><th>Product</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Amount</th><th>DEL</th><th>BWD</th><th>RET</th><th>Paid</th><th>Notes</th><th></th></tr></thead>
      <tbody>${S.lines.map((l, i) => `<tr data-id="${l.id}">
        <td>${i + 1}</td>
        <td style="min-width:170px"><select data-f="customer_id" ${dis}>${custOpts(l.customer_id)}</select></td>
        <td style="width:60px"><input data-f="blk" value="${esc(l.blk)}" ${dis}></td>
        <td style="width:60px"><input data-f="lot" value="${esc(l.lot)}" ${dis}></td>
        <td style="min-width:150px"><select data-f="product_id" ${dis}>${prodOpts(l.product_id)}</select></td>
        <td style="width:65px"><input type="number" data-f="qty" value="${esc(l.qty)}" ${dis}></td>
        <td style="width:80px"><input type="number" step="any" data-f="unit_price" value="${esc(l.unit_price)}" ${dis}></td>
        <td class="num">${peso(l.amount)}</td>
        <td style="width:100px"><input type="time" data-f="del_time" value="${esc(l.del_time)}" ${dis}></td>
        <td style="width:60px"><input type="number" data-f="borrowed" value="${esc(l.borrowed)}" ${dis}></td>
        <td style="width:60px"><input type="number" data-f="returned" value="${esc(l.returned)}" ${dis}></td>
        <td><input type="checkbox" data-f="paid" ${l.paid ? 'checked' : ''} ${dis}></td>
        <td style="min-width:120px"><input data-f="notes" value="${esc(l.notes)}" ${dis}></td>
        <td>${w ? '<button class="btn sm danger" data-del>✕</button>' : ''}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td></td><td colspan="4">Totals</td><td class="num">${T.qty}</td><td></td><td class="num">${peso(T.sales)}</td><td></td><td>${T.borrowed}</td><td>${T.returned}</td><td colspan="3"></td></tr></tfoot>
    </table></div>
    ${w ? '<div class="toolbar" style="margin-top:8px"><button class="btn primary" id="addLine">+ Add delivery</button><span class="muted">Changes save as you type.</span></div>' : ''}
    </div>
    <div class="grid-2">
      <div class="card"><h3>Cash count</h3>
        <table><thead><tr><th>Bill</th><th class="num">Pieces</th><th class="num">Amount</th></tr></thead><tbody>
        ${DENOMS.map(d => `<tr><td>₱${d}</td><td style="width:110px"><input type="number" min="0" data-d="${d}" value="${esc(S.cash_count[d] ?? '')}" ${dis}></td><td class="num">${peso(d * (S.cash_count[d] || 0))}</td></tr>`).join('')}
        <tr><td>Coins</td><td><input type="number" step="any" min="0" data-d="coins" value="${esc(S.cash_count.coins ?? '')}" ${dis}></td><td class="num">${peso(S.cash_count.coins)}</td></tr>
        </tbody><tfoot><tr><td>Cash total</td><td></td><td class="num">${peso(T.cash)}</td></tr></tfoot></table>
      </div>
      <div class="card"><h3>Reconciliation</h3><table><tbody>
        <tr><td>Collected from paid deliveries</td><td class="num">${peso(T.collected)}</td></tr>
        <tr><td>Cash counted</td><td class="num">${peso(T.cash)}</td></tr>
        <tr><td>+ G.C. / credits</td><td class="num">${peso(T.gc)}</td></tr>
        <tr><td>+ Expenses ${S.run.expense_notes ? `<span class="muted">(${esc(S.run.expense_notes)})</span>` : ''}</td><td class="num">${peso(T.expenses)}</td></tr>
        <tr><td><b>Accounted for</b></td><td class="num"><b>${peso(T.accounted)}</b></td></tr>
        <tr><td><b>${T.over_short < 0 ? 'Short' : 'Over'}</b></td><td class="num"><b class="${T.over_short < 0 ? 'bad' : 'good'}">${peso(T.over_short)}</b></td></tr>
      </tbody></table>
      <p class="muted">Short = (cash + G.C. + expenses) − collected. Set G.C. and expenses with “Edit header”.</p></div>
    </div>
    <div class="card" id="sheetUploads"></div>`;

  const reload = () => viewSheet(v, id).catch(fail);
  uploadPanel($('#sheetUploads', v), { title: 'Photo of the paper sheet', kind: 'Delivery sheet', date: S.run.date, rider_id: S.run.rider_id, run_id: S.run.id, filter: { run_id: S.run.id } }).catch(fail);
  if (!w) return;
  $('#editHead', v).onclick = () => openForm('delivery_runs', S.run, { onSaved: reload });
  $('#addLine', v).onclick = async () => {
    const last = S.lines[S.lines.length - 1];
    const prod = products.find(p => p.id === last?.product_id) || products.find(p => p.active && p.category === 'Water');
    try { await api('/api/e/delivery_lines', { method: 'POST', body: { run_id: id, product_id: prod?.id, unit_price: prod?.price, qty: 1, paid: 1 } }); reload(); } catch (e) { fail(e); }
  };
  v.querySelectorAll('tbody tr[data-id]').forEach(tr => {
    const lid = tr.dataset.id;
    const put = async body => { try { await api('/api/e/delivery_lines/' + lid, { method: 'PUT', body }); } catch (e) { fail(e); } };
    tr.querySelectorAll('[data-f]').forEach(el => el.onchange = async () => {
      const f = el.dataset.f;
      const body = { [f]: el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value };
      if (f === 'customer_id') { const c = customers.find(c => c.id === +el.value); if (c) { body.blk = c.blk; body.lot = c.lot; } }
      if (f === 'product_id') { const p = products.find(p => p.id === +el.value); if (p) body.unit_price = p.price; }
      await put(body); reload();
    });
    const del = tr.querySelector('[data-del]');
    if (del) confirmTap(del, async () => { await api('/api/e/delivery_lines/' + lid, { method: 'DELETE' }).catch(fail); reload(); }, 'Remove?');
  });
  v.querySelectorAll('[data-d]').forEach(el => el.onchange = async () => {
    const count = {};
    v.querySelectorAll('[data-d]').forEach(x => { if (x.value !== '') count[x.dataset.d] = Number(x.value); });
    try { await api('/api/e/delivery_runs/' + id, { method: 'PUT', body: { cash_count: JSON.stringify(count) } }); reload(); } catch (e) { fail(e); }
  });
}

// ---------- Production: ice board ----------
async function viewIceBoard(v, date = today()) {
  title('Ice Board');
  const [emps, customers, products] = await Promise.all([lookup('employees'), lookup('customers'), lookup('products')]);
  const orders = await api('/api/e/ice_orders?date=' + date);
  const ent = META.entities.ice_orders;
  const riders = emps.filter(e => e.position === 'Rider' && e.status !== 'Resigned');
  const iceProds = products.filter(p => p.category === 'Ice' && p.active);
  const iceProd = iceProds[0];
  const cols = [...riders.map(r => ({ id: r.id, name: r.label })), { id: null, name: 'Pick-up / no rider' }];
  const name = o => o.customer_id ? labelOf('customers', o.customer_id) : (o.customer_text || '—');
  v.innerHTML = `<div class="card"><div class="toolbar">
      <button class="btn" id="prev">←</button><label>Date<input type="date" id="d" value="${date}"></label><button class="btn" id="next">→</button>
      <div class="spacer"></div><span class="muted">Total: <b>${orders.filter(o => o.status !== 'Cancelled').reduce((a, o) => a + (o.qty || 0), 0)}</b> bags · ${orders.filter(o => o.status === 'Pending').length} pending</span>
    </div></div>
    ${ent.canCreate ? `<form class="card toolbar" id="quick">
      <label>Rider<select name="rider_id"><option value="">Pick-up</option>${riders.map(r => `<option value="${r.id}">${esc(r.label)}</option>`).join('')}</select></label>
      <label>Customer<input name="customer_text" list="custList" placeholder="Name" required></label>
      <datalist id="custList">${customers.map(c => `<option value="${esc(c.label)}">`).join('')}</datalist>
      <label>Qty<input name="qty" type="number" min="1" style="width:80px" required></label>
      <label>Product<select name="product_id" id="iceProd">${iceProds.map(p => `<option value="${p.id}">${esc(p.label)}</option>`).join('')}</select></label>
      <label>Price<input name="unit_price" type="number" step="any" style="width:90px" value="${esc(iceProd?.price || '')}"></label>
      <label>Paid<input type="checkbox" name="paid"></label>
      <button class="btn primary">+ Add order</button></form>` : ''}
    <div class="rider-cols">${cols.map(c => {
      const mine = orders.filter(o => (o.rider_id ?? null) === c.id);
      const tot = mine.filter(o => o.status !== 'Cancelled').reduce((a, o) => a + (o.qty || 0), 0);
      return `<div class="card"><h3>${esc(c.name)} <span class="muted">· ${tot}</span></h3>
        ${mine.map(o => `<div class="toolbar" style="justify-content:space-between;border-bottom:1px solid var(--line);padding:4px 0" data-o="${o.id}">
          <span style="${o.status === 'Cancelled' ? 'text-decoration:line-through' : ''}">${esc(name(o))} <b>${o.qty}</b>${o.paid ? ' 💵' : ''}</span>
          <span><span class="pill">${esc(o.status)}</span> ${ent.canWrite ? `<button class="btn sm" data-act="toggle">${o.status === 'Delivered' ? '↺' : '✓'}</button><button class="btn sm" data-act="edit">…</button>` : ''}</span></div>`).join('') || '<p class="muted">No orders</p>'}
      </div>`;
    }).join('')}</div>
    <div class="card" id="iceUploads"></div>`;
  const go = d => viewIceBoard(v, d).catch(fail);
  uploadPanel($('#iceUploads', v), { title: 'Whiteboard photo for this day', kind: 'Ice whiteboard', date, filter: { date, kind: 'Ice whiteboard' } }).catch(fail);
  $('#d', v).onchange = e => go(e.target.value);
  $('#prev', v).onclick = () => go(shiftDate(date, -1));
  $('#next', v).onclick = () => go(shiftDate(date, 1));
  const q = $('#quick', v);
  if (q && $('#iceProd', q)) $('#iceProd', q).onchange = e => { const p = iceProds.find(x => x.id === +e.target.value); if (p) q.unit_price.value = p.price; };
  if (q) q.onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(q));
    const match = customers.find(c => c.label === f.customer_text);
    const body = { date, rider_id: f.rider_id, qty: f.qty, unit_price: f.unit_price, product_id: f.product_id || iceProd?.id, paid: f.paid ? 1 : 0, kind: f.rider_id ? 'Delivery' : 'Pick-up' };
    if (match) body.customer_id = match.id; else body.customer_text = f.customer_text;
    try { await api('/api/e/ice_orders', { method: 'POST', body }); go(date); } catch (err) { fail(err); }
  };
  v.querySelectorAll('[data-o]').forEach(row => {
    const o = orders.find(x => x.id === +row.dataset.o);
    row.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
      if (b.dataset.act === 'edit') return openForm('ice_orders', o, { onSaved: () => go(date) });
      await api('/api/e/ice_orders/' + o.id, { method: 'PUT', body: { status: o.status === 'Delivered' ? 'Pending' : 'Delivered' } }).catch(fail);
      go(date);
    });
  });
}

async function viewContainers(v) {
  title('Container Balances');
  const rows = await api('/api/reports/containers');
  const tot = rows.reduce((a, r) => a + r.outstanding, 0);
  v.innerHTML = `<div class="grid">${stat('Containers still with customers', tot, 'warn')}${stat('Customers holding containers', rows.filter(r => r.outstanding > 0).length)}</div>
    <div class="card"><p class="muted">From the BWD (borrowed) and RET (returned) columns of every delivery sheet.</p>${table([
      { label: 'Customer', key: 'name' }, { label: 'Blk', key: 'blk' }, { label: 'Lot', key: 'lot' },
      { label: 'Borrowed', key: 'borrowed', num: true }, { label: 'Returned', key: 'returned', num: true },
      { label: 'Still out', num: true, html: r => `<b class="${r.outstanding > 0 ? 'warn' : ''}">${r.outstanding}</b>` }, { label: 'Last delivery', key: 'last_date' }], rows)}</div>`;
}

// ---------- Sales report ----------
async function viewSalesReport(v, from = shiftDate(today(), -6), to = today()) {
  title('Sales Report');
  const s = await api(`/api/reports/sales?from=${from}&to=${to}`);
  const cols = [{ label: '', key: 'key' }, { label: 'Qty', key: 'qty', num: true }, { label: 'Sales', num: true, get: r => peso(r.amount) }, { label: 'Collected', num: true, get: r => peso(r.collected) }];
  const withFoot = c => c.map((x, i) => ({ ...x, key: x.key ?? 'c' + i }));
  const f = { key: 'Total', qty: s.total.qty, c2: peso(s.total.amount), c3: peso(s.total.collected) };
  v.innerHTML = `<div class="card">${rangeBar(from, to)}</div>
    <div class="grid">${stat('Sales', peso(s.total.amount))}${stat('Collected', peso(s.total.collected))}${stat('Uncollected', peso(s.total.amount - s.total.collected), 'warn')}${stat('Units', s.total.qty)}</div>
    <div class="grid-2">
      <div class="card"><h3>By day</h3>${table(withFoot(cols), s.byDay, { foot: f })}</div>
      <div class="card"><h3>By rider / counter</h3>${table(withFoot(cols), s.byRider, { foot: f })}</div>
      <div class="card"><h3>By product</h3>${table(withFoot(cols), s.byProduct, { foot: f })}</div>
      <div class="card"><h3>By channel</h3>${table(withFoot(cols), s.byChannel, { foot: f })}</div>
    </div>`;
  wireRange(v, (a, b) => viewSalesReport(v, a, b).catch(fail));
}

// ---------- Accounting ----------
async function viewRemittance(v, from = shiftDate(today(), -6), to = today()) {
  title('Rider Remittances');
  const o = await api(`/api/reports/overview?from=${from}&to=${to}`);
  const runs = o.runs || [];
  const sum = k => runs.reduce((a, r) => a + (r[k] || 0), 0);
  v.innerHTML = `<div class="card">${rangeBar(from, to)}</div>
    <div class="grid">${stat('Collected', peso(sum('collected')))}${stat('Cash turned in', peso(sum('cash')))}${stat('Rider expenses', peso(sum('expenses')))}${stat('Net over / short', peso(sum('over_short')), sum('over_short') < 0 ? 'bad' : 'good')}</div>
    <div class="card">${table([
      { label: 'Date', key: 'date' }, { label: 'Rider', key: 'rider' }, { label: 'Status', html: r => `<span class="pill">${esc(r.status)}</span>` },
      { label: 'Collected', num: true, get: r => peso(r.collected) }, { label: 'Cash', num: true, get: r => peso(r.cash) }, { label: 'G.C.', num: true, get: r => peso(r.gc) },
      { label: 'Expenses', num: true, get: r => peso(r.expenses) }, { label: 'Unpaid', num: true, get: r => peso(r.unpaid) },
      { label: 'Over / short', num: true, html: r => `<b class="${r.over_short < 0 ? 'bad' : 'good'}">${peso(r.over_short)}</b>` }], runs, { onClick: true })}
      <p class="muted">Open a sheet to fix the cash count, then set its status to Remitted or Verified.</p></div>`;
  wireRange(v, (a, b) => viewRemittance(v, a, b).catch(fail));
  wireRows(v, runs, r => location.hash = '#/production/sheet/' + r.id);
}
async function viewBalances(v) {
  title('Who Owes Us');
  const r = await api('/api/reports/receivables');
  v.innerHTML = `<div class="grid-2">
    <div class="card"><h3>Credit ledger (Customer Credit)</h3>${table([{ label: 'Customer', key: 'name' }, { label: 'Balance', num: true, get: x => peso(x.balance) }, { label: 'Last entry', key: 'last_date' }], r.ledger)}</div>
    <div class="card"><h3>Unpaid deliveries (from delivery sheets)</h3>${table([{ label: 'Customer', key: 'name' }, { label: 'Amount', num: true, get: x => peso(x.amount) }, { label: 'Last delivery', key: 'last_date' }], r.unpaidDeliveries)}</div></div>`;
}

// ---------- Procurement ----------
async function viewPayables(v) {
  title('Payables to Suppliers');
  const p = await api('/api/reports/payables');
  const open = p.rows.filter(r => r.balance > 0.001);
  const overdue = open.filter(r => r.due_date && r.due_date < today());
  v.innerHTML = `<div class="grid">${stat('Total owed', peso(p.totalOwed), p.totalOwed ? 'warn' : '')}${stat('Unpaid orders', open.length)}${stat('Overdue', overdue.length, overdue.length ? 'bad' : '')}</div>
    <div class="card"><p class="muted">Each purchase order's cost, what has been received, and what Accounting has paid (Supplier Payments).</p>${table([
      { label: 'Date', key: 'date' }, { label: 'PO #', key: 'po_no' }, { label: 'Supplier', key: 'supplier' }, { label: 'Item', key: 'item' },
      { label: 'Received', num: true, get: r => `${r.received} / ${r.qty}` }, { label: 'Status', html: r => `<span class="pill">${esc(r.status)}</span>` },
      { label: 'Total', num: true, get: r => peso(r.total) }, { label: 'Paid', num: true, get: r => peso(r.paid) },
      { label: 'Balance', num: true, html: r => `<b class="${r.balance > 0 ? (r.due_date && r.due_date < today() ? 'bad' : 'warn') : 'good'}">${peso(r.balance)}</b>` },
      { label: 'Due', key: 'due_date' }], p.rows)}</div>`;
}

// ---------- Uploads (paper sheet / whiteboard photos) ----------
// Shrinks photos in the browser so they stay small; PDFs and HEIC go as they are.
function readFileForUpload(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('Could not read the file'));
    fr.onload = () => {
      const raw = fr.result;
      if (!/^image\/(jpeg|png|webp)/.test(file.type)) return resolve(raw);
      const img = new Image();
      img.onload = () => {
        const max = 1800, k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const out = c.toDataURL('image/jpeg', 0.8);
        resolve(out.length < raw.length ? out : raw);
      };
      img.onerror = () => resolve(raw);
      img.src = raw;
    };
    fr.readAsDataURL(file);
  });
}
async function showUpload(id) {
  const u = await api('/api/uploads/' + id);
  const isImg = /^image\/(jpeg|png|webp|gif)/.test(u.mime);
  $('#modalForm').innerHTML = `<h3>${esc(u.kind)} · ${esc(u.date)}${u.rider_id ? ' · ' + esc(labelOf('employees', u.rider_id)) : ''}</h3>
    ${isImg ? `<img src="${u.data}" alt="${esc(u.kind)}" style="width:100%;border-radius:8px">` : u.mime === 'application/pdf' ? `<iframe src="${u.data}" title="PDF" style="width:100%;height:70vh;border:0"></iframe>` : '<p class="muted">This browser cannot preview HEIC photos. The file is saved; open it on an iPhone or Mac, or upload a JPG instead.</p>'}
    <p class="muted">${esc(u.filename || '')} · uploaded by ${esc(u.uploaded_by_name || '?')} · ${esc(u.created_at)} UTC${u.notes ? ' · ' + esc(u.notes) : ''}</p>
    ${u.status === 'Cancelled' ? `<p><span class="pill bad">Cancelled</span> ${esc(u.cancel_reason || '')} <span class="muted">· by ${esc(u.cancelled_by_name || '?')} · ${esc(u.cancelled_at || '')} UTC</span></p>` : ''}
    ${u.status !== 'Cancelled' && (META.user.role === 'admin' || u.uploaded_by === META.user.id) ? `<div class="toolbar"><label style="flex:1">Why cancel this upload?<input id="cancelWhy" placeholder="e.g. wrong date, blurry, wrong rider"></label><button class="btn danger" type="button" id="cancelUp">Cancel upload</button></div>` : ''}
    <p class="error" id="upErr"></p>
    <div class="actions">${META.user.role === 'admin' && u.status === 'Cancelled' ? '<button class="btn" type="button" id="restoreUp">Undo cancel</button>' : ''}${META.user.role === 'admin' ? '<button class="btn danger" type="button" id="delUp">Delete for good</button>' : ''}<div class="spacer"></div><button class="btn" value="cancel">Close</button></div>`;
  $('#modal').showModal();
  return new Promise(resolve => {
    const d = $('#delUp');
    if (d) confirmTap(d, async () => { await api('/api/uploads/' + id, { method: 'DELETE' }).catch(fail); $('#modal').close(); toast('Deleted'); resolve(true); });
    const c = $('#cancelUp');
    if (c) c.onclick = async () => {
      try { await api(`/api/uploads/${id}/cancel`, { method: 'POST', body: { reason: $('#cancelWhy').value } }); $('#modal').close(); toast('Upload cancelled. You can upload the right one now.'); resolve(true); }
      catch (e) { $('#upErr').textContent = e.message; }
    };
    const rs = $('#restoreUp');
    if (rs) rs.onclick = async () => { await api(`/api/uploads/${id}/restore`, { method: 'POST' }).catch(fail); $('#modal').close(); toast('Cancel undone'); resolve(true); };
    $('#modal').addEventListener('close', () => resolve(false), { once: true });
  });
}
async function thumbs(root, list, onChange) {
  root.innerHTML = list.length ? list.map(u => `<button type="button" class="thumb ${u.status === 'Cancelled' ? 'cancelled' : ''}" data-up="${u.id}" title="${esc(u.status === 'Cancelled' ? 'Cancelled: ' + (u.cancel_reason || '') : u.filename || '')}">
      <span class="thumb-img" id="th${u.id}">${/^image/.test(u.mime) ? '' : esc((u.mime.split('/')[1] || 'file').toUpperCase())}</span>
      <span class="thumb-cap">${u.status === 'Cancelled' ? '<b class="bad">Cancelled</b> · ' : ''}${esc(u.kind)} · ${esc(u.date)}${u.rider ? ' · ' + esc(u.rider) : ''}</span></button>`).join('') : '<p class="muted">No uploads yet.</p>';
  root.querySelectorAll('[data-up]').forEach(b => b.onclick = async () => { if (await showUpload(+b.dataset.up)) onChange(); });
  for (const u of list.filter(x => /^image\/(jpeg|png|webp|gif)/.test(x.mime)).slice(0, 24)) {
    api('/api/uploads/' + u.id).then(full => { const el = $('#th' + u.id, root); if (el) el.style.backgroundImage = `url("${full.data}")`; }).catch(() => {});
  }
}
async function uploadPanel(root, { title: t, kind, date, rider_id, run_id, filter }) {
  if (!META.canUpload && !META.canSeeAllUploads) { root.remove(); return; }
  const qs = new URLSearchParams(filter);
  const list = await api('/api/uploads?' + qs);
  root.innerHTML = `<h3>${esc(t)}</h3><div class="thumbs" id="tl"></div>
    ${META.canUpload ? `<form class="toolbar" id="upF" style="margin-top:10px">
      <label>Photo or PDF<input type="file" name="file" accept="image/*,application/pdf" required></label>
      <label>Notes<input name="notes" placeholder="Optional"></label>
      <button class="btn primary">Upload</button><span class="muted" id="upMsg"></span></form>` : ''}`;
  const reload = () => uploadPanel(root, { title: t, kind, date, rider_id, run_id, filter }).catch(fail);
  await thumbs($('#tl', root), list, reload);
  const f = $('#upF', root);
  if (f) f.onsubmit = async e => {
    e.preventDefault();
    const file = f.file.files[0]; if (!file) return;
    $('#upMsg', root).textContent = 'Uploading…';
    try {
      const data = await readFileForUpload(file);
      await api('/api/uploads', { method: 'POST', body: { kind, date, rider_id, run_id, filename: file.name, notes: f.notes.value, data } });
      toast('Uploaded'); reload();
    } catch (err) { $('#upMsg', root).textContent = err.message; }
  };
}
async function viewUploads(v, from = shiftDate(today(), -6), to = today()) {
  title('Sheet & Whiteboard Uploads');
  const emps = await lookup('employees');
  const riders = emps.filter(e => e.position === 'Rider' && e.status !== 'Resigned');
  const list = await api(`/api/uploads?from=${from}&to=${to}`);
  v.innerHTML = `${META.canUpload ? `<form class="card" id="bigUp" style="display:grid;gap:10px">
      <h3>Upload today's paper sheet or the ice whiteboard</h3>
      <div class="toolbar">
        <label>What is it<select name="kind" id="upKind"><option>Delivery sheet</option><option>Ice whiteboard</option><option>Other</option></select></label>
        <label>Date<input type="date" name="date" id="upDate" value="${today()}" required></label>
        <label>Rider<select name="rider_id" id="upRider"><option value="">—</option>${riders.map(r => `<option value="${r.id}">${esc(r.label)}</option>`).join('')}</select></label>
      </div>
      <div class="toolbar">
        <label>Photo or PDF (take a photo on your phone)<input type="file" name="file" id="upFile" accept="image/*,application/pdf" capture="environment" required></label>
        <label>Notes<input name="notes" id="upNotes" placeholder="Optional"></label>
        <button class="btn primary">Upload</button><span class="muted" id="upMsg"></span>
      </div>
      <p class="muted">Uploaded the wrong photo? Tap it below and choose Cancel upload, then upload the right one. Photos are shrunk before upload so they load fast on mobile data. Admin and the office can then type the sheet into the Daily Delivery Sheet.</p>
    </form>` : ''}
    <div class="card">${rangeBar(from, to)}</div>
    <div class="card"><h3>${META.canSeeAllUploads ? 'All uploads' : 'My uploads'}</h3><div class="thumbs" id="tl"></div></div>`;
  wireRange(v, (a, b) => viewUploads(v, a, b).catch(fail));
  await thumbs($('#tl', v), list, () => viewUploads(v, from, to).catch(fail));
  const f = $('#bigUp', v);
  if (f) f.onsubmit = async e => {
    e.preventDefault();
    const file = f.file.files[0]; if (!file) return;
    $('#upMsg', v).textContent = 'Uploading…';
    try {
      const data = await readFileForUpload(file);
      let run_id = null;
      if (f.kind.value === 'Delivery sheet' && f.rider_id.value && can('delivery_runs')) {
        const runs = await api(`/api/e/delivery_runs?date=${f.date.value}&rider_id=${f.rider_id.value}`);
        run_id = runs[0]?.id || null;
      }
      await api('/api/uploads', { method: 'POST', body: { kind: f.kind.value, date: f.date.value, rider_id: f.rider_id.value, run_id, filename: file.name, notes: f.notes.value, data } });
      toast('Uploaded'); viewUploads(v, from, to).catch(fail);
    } catch (err) { $('#upMsg', v).textContent = err.message; }
  };
}

// ---------- IT: Ask Claude ----------
async function viewAssistant(v) {
  title('Ask Claude');
  const [prompts, logRes] = await Promise.all([api('/api/e/ai_prompts?active=1'), api('/api/assistant/log')]);
  const isBoss = ['admin', 'executive'].includes(META.user.role);
  const usable = prompts.filter(p => p.who_can_use !== 'Admin & executives' || isBoss);
  const cats = [...new Set(usable.map(p => p.category || 'Other'))];
  const ctxOpts = META.entities.ai_prompts.fields.find(f => f.name === 'context').options;
  v.innerHTML = `${logRes.connected ? '' : '<div class="card"><b class="warn">Claude is not connected on this server yet.</b> <span class="muted">An admin sets ANTHROPIC_API_KEY on the server, then this page answers.</span></div>'}
    <div class="grid-2">
      <div class="card"><h3>Saved prompts</h3>
        ${cats.map(c => `<p class="muted" style="margin:8px 0 4px">${esc(c)}</p><div class="toolbar">${usable.filter(p => (p.category || 'Other') === c).map(p => `<button class="btn sm" type="button" data-p="${p.id}">${esc(p.title)}</button>`).join('')}</div>`).join('') || '<p class="muted">No saved prompts yet.</p>'}
        ${META.entities.ai_prompts.canCreate ? '<p class="muted" style="margin-top:12px">IT manages these in Claude Prompt Library.</p>' : ''}
      </div>
      <form class="card" id="askF" style="display:grid;gap:10px">
        <h3>Ask</h3>
        <label>Question<textarea id="askQ" name="q" rows="6" required placeholder="e.g. Which rider was short most often this week?"></textarea></label>
        <label>Data to give Claude<select id="askCtx" name="ctx">${ctxOpts.map(o => `<option>${esc(o)}</option>`).join('')}</select></label>
        <div class="toolbar"><button class="btn primary" id="askBtn">Ask Claude</button><span class="muted" id="askMsg"></span></div>
        <p class="muted">Claude only sees the data you choose here, and only data your account can already open. Every question is logged.</p>
      </form>
    </div>
    <div class="card"><h3>Answer</h3><div id="askOut" class="muted" style="white-space:pre-wrap">Pick a saved prompt or type a question.</div></div>
    <div class="card"><h3>${logRes.all ? 'Usage log (everyone)' : 'My recent questions'}</h3><div id="askLog"></div></div>`;
  let promptId = null;
  const f = $('#askF', v);
  v.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
    const p = usable.find(x => x.id === +b.dataset.p);
    promptId = p.id; f.q.value = p.prompt; f.ctx.value = p.context || 'None';
    v.querySelectorAll('[data-p]').forEach(x => x.classList.toggle('primary', x === b));
  });
  f.q.oninput = () => { if (promptId && f.q.value !== usable.find(x => x.id === promptId)?.prompt) { promptId = null; v.querySelectorAll('[data-p]').forEach(x => x.classList.remove('primary')); } };
  const renderLog = rows => {
    $('#askLog', v).innerHTML = table([{ label: 'When (UTC)', key: 'at' }, ...(logRes.all ? [{ label: 'User', key: 'username' }] : []), { label: 'Prompt', get: r => r.prompt_title || 'Typed question' },
      { label: 'Data', key: 'context' }, { label: 'Result', html: r => r.ok ? '<span class="pill">Answered</span>' : '<span class="pill bad">Failed</span>' }], rows, { onClick: true });
    wireRows($('#askLog', v), rows, r => { $('#askOut', v).textContent = `Q: ${r.question}\n\n${r.answer}`; $('#askOut', v).classList.remove('muted'); });
  };
  renderLog(logRes.rows);
  f.onsubmit = async e => {
    e.preventDefault();
    const out = $('#askOut', v); $('#askBtn', v).disabled = true; $('#askMsg', v).textContent = 'Asking Claude…';
    try {
      const r = await api('/api/assistant/ask', { method: 'POST', body: { prompt_id: promptId, question: f.q.value, context: f.ctx.value } });
      out.textContent = r.answer; out.classList.remove('muted');
    } catch (err) { out.textContent = err.message; out.classList.add('muted'); }
    $('#askBtn', v).disabled = false; $('#askMsg', v).textContent = '';
    renderLog((await api('/api/assistant/log')).rows);
  };
}

// ---------- HR: pay summary and loans ----------
async function viewPay(v, from = shiftDate(today(), -14), to = today()) {
  title('Pay Summary');
  const p = await api(`/api/reports/pay-summary?from=${from}&to=${to}`);
  const T = p.totals;
  v.innerHTML = `<div class="card">${rangeBar(from, to)}</div>
    <div class="grid">${stat('Gross pay', peso(T.gross))}${stat('Commission', peso(T.commission))}${stat('Incentives & other income', peso(T.incentives))}${stat('Loan deductions', peso(T.loan_deduction))}${stat('Net pay', peso(T.net))}</div>
    <div class="card">${table([
      { label: 'Employee', key: 'name' }, { label: 'Days', key: 'days', num: true }, { label: 'Daily rate', key: 'rate', num: true, get: r => peso(r.daily_rate) },
      { label: 'Basic', key: 'basic', num: true, get: r => peso(r.basic) }, { label: 'Commission', key: 'commission', num: true, get: r => peso(r.commission) },
      { label: 'Incentives / other', key: 'incentives', num: true, get: r => peso(r.incentives) }, { label: 'Gross', key: 'gross', num: true, get: r => peso(r.gross) },
      { label: 'Loan deduction', key: 'loan_deduction', num: true, get: r => peso(r.loan_deduction) }, { label: 'Net', key: 'net', num: true, html: r => `<b>${peso(r.net)}</b>` },
      { label: 'Loan balance left', key: 'loan_balance', num: true, html: r => r.loan_balance ? `<span class="warn">${peso(r.loan_balance)}</span>` : '' }],
      p.rows, { foot: { name: 'Total', basic: peso(T.basic), commission: peso(T.commission), incentives: peso(T.incentives), gross: peso(T.gross), loan_deduction: peso(T.loan_deduction), net: peso(T.net) } })}
      <p class="muted">Basic = days present (half day = 0.5) × daily rate from Employees. Commission = ₱ per unit from Products & Prices. Loan deduction = Loan Payments marked “Payroll deduction” in this period. Copy the figures into Payroll when you pay.</p></div>`;
  wireRange(v, (a, b) => viewPay(v, a, b).catch(fail));
}
async function viewLoans(v) {
  title('Loan Balances');
  const r = await api('/api/reports/loans');
  v.innerHTML = `<div class="grid">${stat('Outstanding loans & advances', peso(r.outstanding), r.outstanding ? 'warn' : '')}${stat('Active loans', r.rows.filter(x => x.status === 'Active').length)}</div>
    <div class="card">${table([
      { label: 'Released', key: 'date' }, { label: 'Employee', key: 'employee' }, { label: 'Type', key: 'type' }, { label: 'Purpose', key: 'purpose' },
      { label: 'Amount', num: true, get: x => peso(x.amount) }, { label: 'Paid', num: true, get: x => peso(x.paid) },
      { label: 'Balance', num: true, html: x => `<b class="${x.balance > 0 && x.status === 'Active' ? 'warn' : 'good'}">${peso(x.balance)}</b>` },
      { label: 'Per payroll', num: true, get: x => x.deduction_per_payroll ? peso(x.deduction_per_payroll) : '' }, { label: 'Status', html: x => `<span class="pill">${esc(x.status)}</span>` }], r.rows)}
      <p class="muted">Record each deduction or cash repayment in Loan Payments. Set a loan to Paid when the balance reaches zero.</p></div>`;
}

// ---------- HR: commissions ----------
async function viewCommissions(v, from = shiftDate(today(), -6), to = today()) {
  title('Agent Commissions');
  const c = await api(`/api/reports/commissions?from=${from}&to=${to}`);
  v.innerHTML = `<div class="card">${rangeBar(from, to)}</div>
    <div class="grid">${stat('Total commission', peso(c.total))}${stat('Agents paid', c.riders.length)}</div>
    <div class="card">${table([
      { label: 'Agent', key: 'rider' }, { label: 'Water containers', key: 'water_qty', num: true }, { label: 'Ice sacks', key: 'ice_qty', num: true },
      { label: 'Commission', key: 'c', num: true, html: r => `<b>${peso(r.commission)}</b>` }], c.riders, { foot: { rider: 'Total', water_qty: c.riders.reduce((a, r) => a + r.water_qty, 0), ice_qty: c.riders.reduce((a, r) => a + r.ice_qty, 0), c: peso(c.total) } })}
      <p class="muted">Rates come from Products &amp; Prices (now ₱6 per water container, ₱20 per ice sack). Counts every delivery-sheet line and every ice order with a rider that isn't cancelled.</p></div>`;
  wireRange(v, (a, b) => viewCommissions(v, a, b).catch(fail));
}

// ---------- Security ----------
async function viewUsers(v) {
  title('Users & Access');
  const users = await api('/api/users');
  const D = META.departments;
  v.innerHTML = `<div class="card"><div class="toolbar"><span class="muted">Admins see and change everything. Executives can read every department. Staff work in the departments ticked for them. Riders can upload their sheet and whiteboard photos and see their own uploads.</span><div class="spacer"></div><button class="btn primary" id="newU">+ New user</button></div></div>
    <div class="card">${table([{ label: 'Username', key: 'username' }, { label: 'Name', key: 'name' }, { label: 'Role', html: u => `<span class="pill">${esc(u.role)}</span>` },
      { label: 'Departments', get: u => u.departments.split(',').filter(Boolean).map(k => D.find(d => d.key === k)?.label || k).join(', ') }, { label: 'Active', get: u => u.active ? '✓' : '—' }], users, { onClick: true })}</div>`;
  const form = u => {
    const mine = (u?.departments || '').split(',');
    $('#modalForm').innerHTML = `<h3>${u ? 'Edit user' : 'New user'}</h3><div class="form-grid">
      <label>Username<input name="username" value="${esc(u?.username)}" ${u ? 'disabled' : 'required'}></label>
      <label>Name<input name="name" value="${esc(u?.name)}"></label>
      <label>Role<select name="role">${['staff', 'rider', 'executive', 'admin'].map(r => `<option ${u?.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
      <label>${u ? 'Reset password (optional)' : 'Password (8+ characters)'}<input name="password" type="password" ${u ? '' : 'required minlength="8"'}></label>
      ${u ? `<label>Active<input type="checkbox" name="active" ${u.active ? 'checked' : ''}></label>` : ''}
      <div class="full"><span class="muted">Departments</span><div class="grid">${D.map(d => `<label style="display:flex;gap:6px;align-items:center;color:var(--ink)"><input type="checkbox" name="dept" value="${d.key}" ${mine.includes(d.key) ? 'checked' : ''}>${esc(d.label)}</label>`).join('')}</div></div>
    </div><p class="error" id="formErr"></p><div class="actions"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" id="saveBtn">Save</button></div>`;
    $('#modal').showModal();
    $('#saveBtn').onclick = async e => {
      const fm = $('#modalForm'); if (!fm.reportValidity()) return; e.preventDefault();
      const body = { name: fm.name.value, role: fm.role.value, departments: [...fm.querySelectorAll('[name=dept]:checked')].map(x => x.value).join(',') };
      if (fm.password.value) body.password = fm.password.value;
      try {
        if (u) { body.active = fm.active.checked; await api('/api/users/' + u.id, { method: 'PUT', body }); }
        else { body.username = fm.username.value; await api('/api/users', { method: 'POST', body }); }
        $('#modal').close(); toast('Saved'); viewUsers(v);
      } catch (err) { $('#formErr').textContent = err.message; }
    };
  };
  $('#newU', v).onclick = () => form(null);
  wireRows(v, users, form);
}
async function viewAudit(v) {
  title('Audit Log');
  const rows = await api('/api/audit');
  v.innerHTML = `<div class="card"><p class="muted">Every sign-in, failed sign-in, and change to a record.</p>${table([
    { label: 'When (UTC)', key: 'at' }, { label: 'User', key: 'username' }, { label: 'Action', html: r => `<span class="pill ${r.action === 'login_failed' || r.action === 'delete' ? 'bad' : ''}">${esc(r.action)}</span>` },
    { label: 'Module', get: r => META.entities[r.entity]?.label || r.entity }, { label: 'Record', key: 'record_id' },
    { label: 'Detail', html: r => `<span class="muted" style="font-size:12px">${esc((r.detail || '').slice(0, 140))}</span>` }], rows)}</div>`;
}

function viewAccount(v) {
  title('My account');
  v.innerHTML = `<form class="card" id="pw" style="max-width:420px;display:grid;gap:10px"><h3>Change password</h3>
    <label>Current password<input type="password" name="current" required></label>
    <label>New password (8+ characters)<input type="password" name="next" minlength="8" required></label>
    <button class="btn primary">Change password</button></form>`;
  $('#pw', v).onsubmit = async e => {
    e.preventDefault();
    try { await api('/api/me/password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Password changed'); e.target.reset(); } catch (err) { fail(err); }
  };
}

boot();
