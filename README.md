# Livingwater Management System

A web app with a database for running Livingwater (water refilling + ice). Covers Production, Sales, Marketing, Accounting, Procurement (admin only), HR, Executives, Product Development, IT and Security, with sign-in and per-department access.

## Run it

```bash
npm install
npm start            # http://localhost:3000, sign in as admin / livingwater, then change the password
npm test             # API smoke test against a running server: node test/smoke.js http://localhost:3000
```

Settings (environment variables): `ANTHROPIC_API_KEY` (turns on Ask Claude; optional `CLAUDE_MODEL`, default `claude-sonnet-5-5`), `PORT`, `DB_PATH` (SQLite file, default `data/livingwater.db`), `ADMIN_PASSWORD` (first run only), `SESSION_SECRET` (set this in production so sign-ins survive restarts), `COOKIE_SECURE=1` behind HTTPS. A `Dockerfile` is included; mount `/data` to keep the database.

**Test copy in the browser:** `node scripts/build-preview.js` writes `dist/preview.html`, a single page that runs the same server code in the browser (SQLite via sql.js) with sample data saved in that browser only. Good for trying screens; not for real records.

Stack: Node 22, Express 5, SQLite (better-sqlite3), plain HTML/JS front end with no build step. Works on phones.

## What each department gets (v1)

| Department | Screens |
|---|---|
| **Production** | Sheet & Whiteboard Uploads (a wrong upload can be cancelled with a reason by the uploader or admin and stays on record; riders and admin take a photo of the paper sheet or ice whiteboard, or upload a PDF; also on each sheet and on the Ice Board), Daily Delivery Sheets (digital version of the paper sheet: Blk, Lot, Qty, DEL, BWD, RET, paid, notes, plus bill-by-bill cash count and over/short), Ice Board (orders per rider for a day, like the whiteboard), Ice Orders, Container Balances (borrowed minus returned per customer), Production Log & QC (qty, TDS, pH, filter changes) |
| **Sales** | Sales Report (by day, rider, product, channel), Walk-in / Counter Sales, Customers, Products & Prices |
| **Marketing** | Campaigns & Promos, Leads (stage pipeline) |
| **Accounting** | Rider Remittances (every sheet's collected, cash, G.C., expenses, over/short), Expenses, Customer Credit (utang ledger), Who Owes Us |
| **Procurement (admin only)** | Purchase Orders, Receiving (updates the order to Partly received / Received), Suppliers, Supplier Payments, Payables to Suppliers (what is owed and overdue). Only admins can see or change these. |
| **HR** | Employees (riders seeded: Mike, Khurtz, Ram, Mark, Jonar), Attendance, Payroll, Pay Summary (days × rate + commission + incentives − loan deductions), Incentives & Other Income, Employee Loans & Cash Advances, Loan Payments, Loan Balances, Agent Commissions (₱6/water container, ₱20/ice sack) |
| **Executives** | Dashboard across all departments for any date range, Goals & Decisions |
| **Product Development** | Product Ideas & Projects (Idea → Research → Testing → Launched) |
| **IT** | Ask Claude (an AI assistant: pick a saved prompt or type a question, choose which data Claude may see, and get an answer; every question is logged), Claude Prompt Library (IT manages saved prompts and who can use each), Equipment & Assets, Repair Tickets (anyone can file one) |
| **Security** | Security Incidents (cash shortages, lost containers…), Users & Access, Audit Log of every sign-in and change |

## Access rules

- **admin**: everything, and the only role that sees Procurement. **executive**: reads every department except Procurement. **staff**: reads and writes the departments ticked for them. **rider**: uploads sheet and whiteboard photos and sees their own uploads.
- Hand-offs: Sales and Accounting can read Production; Accounting and Marketing can read Sales; Accounting can read HR (payroll); Security can read IT.
- Customers, Products, Employees and Repair Tickets are readable by everyone; anyone can file a repair ticket.
- Passwords are hashed (bcrypt); 5 wrong tries locks that login for 5 minutes.

## Data model

Shared: `products`, `customers` (name, blk, lot, address, phone, type), `employees`, `users`, `audit_log`.

Production: `delivery_runs` (one per rider per day: date, rider, checked_by, cash_count JSON, gc, expenses, status) → `delivery_lines` (customer, blk, lot, product, qty, unit_price, del_time, borrowed, returned, paid). `ice_orders` (date, rider, customer, qty, price, delivery/pick-up, status, paid). `production_batches`.

Procurement (admin only): `suppliers`, `purchase_orders` → `receivings`, `supplier_payments`.

HR money: `employee_loans` → `loan_payments`, `employee_income` (incentives, bonuses, allowances, other income). Uploads: `uploads` (photo or PDF stored as a data URL, linked to a date, rider and delivery sheet).

Sales: `walkin_sales`. Marketing: `campaigns`, `leads`. Accounting: `expenses`, `receivables`. HR: `attendance`, `payroll`. Executives: `goals`. Product Dev: `product_projects`. IT: `assets`, `tickets`. Security: `incidents`.

All tables are defined in `src/schema.js`; adding a field there adds the column, the form field and the API field on next start.

## Guesses to confirm

1. ~~Prices~~ confirmed: water ₱20, ₱25, ₱30; ice sack ₱180 and ₱170. Agent commission ₱6 per water container and ₱20 per ice sack (editable per product in Products & Prices; see HR → Agent Commissions).
2. **Over/short formula**: cash counted + G.C. + expenses − collected from paid deliveries. That's how the margin math on the paper sheet looked.
3. **G.C.** is treated as a credit/voucher that counts as money received.
4. **Commission** goes to the rider on the delivery sheet or ice order; pick-ups with no rider earn none.
