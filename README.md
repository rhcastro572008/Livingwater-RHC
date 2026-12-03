# Livingwater Management System

A web app with a database for running Livingwater (water refilling + ice). Covers Production, Sales, Marketing, Accounting, HR, Executives, Product Development, IT and Security, with sign-in and per-department access.

## Run it

```bash
npm install
npm start            # http://localhost:3000, sign in as admin / livingwater, then change the password
npm test             # API smoke test against a running server: node test/smoke.js http://localhost:3000
```

Settings (environment variables): `PORT`, `DB_PATH` (SQLite file, default `data/livingwater.db`), `ADMIN_PASSWORD` (first run only), `SESSION_SECRET` (set this in production so sign-ins survive restarts), `COOKIE_SECURE=1` behind HTTPS. A `Dockerfile` is included; mount `/data` to keep the database.

Stack: Node 22, Express 5, SQLite (better-sqlite3), plain HTML/JS front end with no build step. Works on phones.

## What each department gets (v1)

| Department | Screens |
|---|---|
| **Production** | Daily Delivery Sheets (digital version of the paper sheet: Blk, Lot, Qty, DEL, BWD, RET, paid, notes, plus bill-by-bill cash count and over/short), Ice Board (orders per rider for a day, like the whiteboard), Ice Orders, Container Balances (borrowed minus returned per customer), Production Log & QC (qty, TDS, pH, filter changes) |
| **Sales** | Sales Report (by day, rider, product, channel), Walk-in / Counter Sales, Customers, Products & Prices |
| **Marketing** | Campaigns & Promos, Leads (stage pipeline) |
| **Accounting** | Rider Remittances (every sheet's collected, cash, G.C., expenses, over/short), Expenses, Customer Credit (utang ledger), Who Owes Us |
| **HR** | Employees (riders seeded: Mike, Khurtz, Ram, Mark, Jonar), Attendance, Payroll |
| **Executives** | Dashboard across all departments for any date range, Goals & Decisions |
| **Product Development** | Product Ideas & Projects (Idea → Research → Testing → Launched) |
| **IT** | Equipment & Assets (filter system, ice machine, freezers, vehicles, with service dates), Repair Tickets (anyone can file one) |
| **Security** | Security Incidents (cash shortages, lost containers…), Users & Access, Audit Log of every sign-in and change |

## Access rules

- **admin**: everything. **executive**: reads every department. **staff**: reads and writes the departments ticked for them.
- Hand-offs: Sales and Accounting can read Production; Accounting and Marketing can read Sales; Accounting can read HR (payroll); Security can read IT.
- Customers, Products, Employees and Repair Tickets are readable by everyone.
- Passwords are hashed (bcrypt); 5 wrong tries locks that login for 5 minutes.

## Data model

Shared: `products`, `customers` (name, blk, lot, address, phone, type), `employees`, `users`, `audit_log`.

Production: `delivery_runs` (one per rider per day: date, rider, checked_by, cash_count JSON, gc, expenses, status) → `delivery_lines` (customer, blk, lot, product, qty, unit_price, del_time, borrowed, returned, paid). `ice_orders` (date, rider, customer, qty, price, delivery/pick-up, status, paid). `production_batches`.

Sales: `walkin_sales`. Marketing: `campaigns`, `leads`. Accounting: `expenses`, `receivables`. HR: `attendance`, `payroll`. Executives: `goals`. Product Dev: `product_projects`. IT: `assets`, `tickets`. Security: `incidents`.

All tables are defined in `src/schema.js`; adding a field there adds the column, the form field and the API field on next start.

## Guesses to confirm

1. **Prices**: seeded ₱25, ₱30, ₱35 refills, ₱180 "new container + water", ice bag ₱0. Read from the Dec 2 sheet; edit in Products & Prices.
2. **Over/short formula**: cash counted + G.C. + expenses − collected from paid deliveries. That's how the margin math on the paper sheet looked.
3. **G.C.** is treated as a credit/voucher that counts as money received.
4. **Ice** is sold per bag with one price; pick-ups go under "Pick-up / no rider".
