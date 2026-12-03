// End-to-end API check: node test/smoke.js http://localhost:3000
const base = process.argv[2] || 'http://localhost:3000';
const assert = require('assert');
function client() {
  let cookie = '';
  return async (path, method = 'GET', body) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, data: await r.json().catch(() => null) };
  };
}
(async () => {
  const admin = client();
  assert.equal((await admin('/api/e/customers')).status, 401);
  assert.equal((await admin('/api/login', 'POST', { username: 'admin', password: 'livingwater' })).status, 200);
  const prods = (await admin('/api/lookup/products')).data;
  const emps = (await admin('/api/lookup/employees')).data;
  const water = prods.find(p => p.price === 25), big = prods.find(p => p.price === 180);
  assert.equal(water.commission, 6); assert.equal(big.commission, 20);
  const mike = emps.find(e => e.label === 'Mike');
  const c1 = (await admin('/api/e/customers', 'POST', { name: 'Santos', blk: '3', lot: '12' })).data;
  const c2 = (await admin('/api/e/customers', 'POST', { name: 'Reyes', blk: '5', lot: '7' })).data;
  const run = (await admin('/api/e/delivery_runs', 'POST', { date: '2026-12-02', rider_id: mike.id, expenses: 425, gc: 50 })).data;
  await admin('/api/e/delivery_lines', 'POST', { run_id: run.id, customer_id: c1.id, product_id: water.id, qty: 4, unit_price: 25, borrowed: 2, returned: 1, paid: 1 });
  await admin('/api/e/delivery_lines', 'POST', { run_id: run.id, customer_id: c2.id, product_id: big.id, qty: 1, unit_price: 180, paid: 0 });
  await admin('/api/e/delivery_lines', 'POST', { run_id: run.id, customer_id: c2.id, product_id: water.id, qty: 30, unit_price: 25, paid: 1 });
  // collected = 100 + 750 = 850; cash 1x200 + 1x100 + 2x20 + 15 coins = 355; +gc 50 +exp 425 = 830 -> short 20
  await admin(`/api/e/delivery_runs/${run.id}`, 'PUT', { cash_count: JSON.stringify({ 200: 1, 100: 1, 20: 2, coins: 15 }) });
  const s = (await admin(`/api/reports/run/${run.id}`)).data;
  assert.equal(s.totals.collected, 850); assert.equal(s.totals.unpaid, 180); assert.equal(s.totals.cash, 355); assert.equal(s.totals.over_short, -20);
  await admin('/api/e/ice_orders', 'POST', { date: '2026-12-02', rider_id: emps.find(e => e.label === 'Khurtz').id, customer_text: 'Aling Nena', qty: 12, unit_price: 40, paid: 1 });
  // commission: Mike 4+30 water ×6 + 1 ice ×20 = 224; Khurtz 12 ice ×20 = 240
  const com = (await admin('/api/reports/commissions?from=2026-12-02&to=2026-12-02')).data;
  assert.equal(com.riders.find(r => r.rider === 'Mike').commission, 224);
  assert.equal(com.total, 224);
  await admin('/api/e/walkin_sales', 'POST', { date: '2026-12-02', product_id: water.id, qty: 3, unit_price: 25 });
  const sales = (await admin('/api/reports/sales?from=2026-12-02&to=2026-12-02')).data;
  assert.equal(sales.total.amount, 100 + 180 + 750 + 480 + 75);
  const cont = (await admin('/api/reports/containers')).data;
  assert.equal(cont.find(c => c.name === 'Santos').outstanding, 1);
  assert.equal((await admin('/api/e/ice_orders', 'POST', { date: 'bad', qty: 1 })).status, 400);
  // procurement flow: request → PO → partial receive → payment → payable balance
  const sup = (await admin('/api/e/suppliers', 'POST', { name: 'AquaFilters Inc' })).data;
  const po = (await admin('/api/e/purchase_orders', 'POST', { date: '2026-12-02', supplier_id: sup.id, item: 'Sediment filter', qty: 10, unit_price: 150, status: 'Sent' })).data;
  await admin('/api/e/receivings', 'POST', { date: '2026-12-03', po_id: po.id, qty_received: 6 });
  assert.equal((await admin(`/api/e/purchase_orders/${po.id}`)).data.status, 'Partly received');
  await admin('/api/e/supplier_payments', 'POST', { date: '2026-12-03', po_id: po.id, amount: 500 });
  const pay = (await admin('/api/reports/payables')).data;
  assert.equal(pay.rows[0].balance, 1000); assert.equal(pay.rows[0].received, 6);
  // a Production staff user cannot touch HR or Accounting
  assert.equal((await admin('/api/users', 'POST', { username: 'prod1', password: 'prodpass1', role: 'staff', departments: 'production' })).status, 200);
  const prod = client();
  await prod('/api/login', 'POST', { username: 'prod1', password: 'prodpass1' });
  assert.equal((await prod('/api/e/delivery_lines', 'POST', { run_id: run.id, qty: 1, unit_price: 25 })).status, 200);
  assert.equal((await prod('/api/e/payroll')).status, 403);
  assert.equal((await prod('/api/e/expenses', 'POST', { date: '2026-12-02', amount: 1 })).status, 403);
  assert.equal((await prod('/api/users')).status, 403);
  assert.equal((await prod('/api/e/suppliers')).status, 403);
  // uploads: production staff and riders can upload; riders only see their own
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal((await prod('/api/uploads', 'POST', { kind: 'Delivery sheet', date: '2026-12-02', run_id: run.id, filename: 'sheet.png', data: png })).status, 200);
  assert.equal((await prod('/api/uploads', 'POST', { kind: 'Delivery sheet', date: '2026-12-02', data: 'data:text/html;base64,PGI+' })).status, 400);
  await admin('/api/users', 'POST', { username: 'rider1', password: 'riderpass1', role: 'rider' });
  const rider = client(); await rider('/api/login', 'POST', { username: 'rider1', password: 'riderpass1' });
  assert.equal((await rider('/api/uploads', 'POST', { kind: 'Ice whiteboard', date: '2026-12-02', data: png })).status, 200);
  assert.equal((await rider('/api/uploads')).data.length, 1);
  assert.equal((await admin('/api/uploads')).data.length, 2);
  assert.equal((await rider('/api/e/delivery_runs')).status, 403);
  const myUp = (await rider('/api/uploads')).data[0];
  assert.equal((await rider(`/api/uploads/${myUp.id}/cancel`, 'POST', {})).status, 400);
  assert.equal((await rider(`/api/uploads/${myUp.id}/cancel`, 'POST', { reason: 'Wrong date' })).status, 200);
  assert.equal((await rider('/api/uploads')).data[0].status, 'Cancelled');
  assert.equal((await rider(`/api/uploads/${myUp.id}`, 'DELETE')).status, 403);
  assert.equal((await rider(`/api/uploads/${myUp.id}/restore`, 'POST')).status, 403);
  assert.equal((await admin(`/api/uploads/${myUp.id}/restore`, 'POST')).status, 200);
  assert.equal((await prod('/api/e/purchase_orders')).status, 403);
  assert.equal((await prod('/api/e/tickets', 'POST', { date: '2026-12-02', title: 'Freezer noisy' })).status, 200);
  // HR: loans, incentives, pay summary
  const emp = (await admin('/api/lookup/employees')).data.find(e => e.label === 'Ram');
  await admin(`/api/e/employees/${emp.id}`, 'PUT', { daily_rate: 500 });
  await admin('/api/e/attendance', 'POST', { date: '2026-12-02', employee_id: emp.id, status: 'Present' });
  await admin('/api/e/attendance', 'POST', { date: '2026-12-03', employee_id: emp.id, status: 'Half day' });
  const loan = (await admin('/api/e/employee_loans', 'POST', { date: '2026-12-01', employee_id: emp.id, amount: 3000, deduction_per_payroll: 500 })).data;
  await admin('/api/e/loan_payments', 'POST', { date: '2026-12-03', loan_id: loan.id, amount: 500 });
  await admin('/api/e/employee_income', 'POST', { date: '2026-12-02', employee_id: emp.id, type: 'Incentive', amount: 200 });
  const paySum = (await admin('/api/reports/pay-summary?from=2026-12-01&to=2026-12-03')).data.rows.find(r => r.name === 'Ram');
  assert.equal(paySum.basic, 750); assert.equal(paySum.incentives, 200); assert.equal(paySum.loan_deduction, 500); assert.equal(paySum.net, 450); assert.equal(paySum.loan_balance, 2500);
  assert.equal((await prod('/api/reports/pay-summary')).status, 403);
  // Ask Claude: riders blocked, no API key -> clear 503, logged; admin-only prompt blocked for staff
  assert.equal((await rider('/api/assistant/ask', 'POST', { question: 'hi' })).status, 403);
  const prompts = (await admin('/api/e/ai_prompts')).data;
  assert.ok(prompts.length >= 6);
  const ask = await prod('/api/assistant/ask', 'POST', { prompt_id: prompts.find(p => p.context === 'Delivery sheets (last 7 days)').id, question: 'Who is short?' });
  assert.ok([503, 200].includes(ask.status), 'ask status ' + ask.status);
  assert.equal((await prod('/api/assistant/ask', 'POST', { prompt_id: prompts.find(p => p.who_can_use === 'Admin & executives').id, question: 'x' })).status, 403);
  assert.equal((await prod('/api/assistant/ask', 'POST', { question: 'x', context: 'Supplier payables' })).status, 403);
  assert.ok((await admin('/api/assistant/log')).data.rows.length >= 1);
  const audit = (await admin('/api/audit')).data;
  assert.ok(audit.some(a => a.action === 'create' && a.entity === 'delivery_lines'));
  console.log('All smoke checks passed');
})().catch(e => { console.error(e); process.exit(1); });
