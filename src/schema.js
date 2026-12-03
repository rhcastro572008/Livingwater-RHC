// Entity definitions drive the database tables, the REST API and the generic UI.
// Field types: text, textarea, number, money, date, time, bool, select (options), ref (entity key).
// `dept` decides who may write; `shared: true` lets every signed-in user read it.

const DEPARTMENTS = [
  { key: 'executive', label: 'Executives' },
  { key: 'production', label: 'Production' },
  { key: 'sales', label: 'Sales' },
  { key: 'marketing', label: 'Marketing' },
  { key: 'accounting', label: 'Accounting' },
  { key: 'hr', label: 'HR' },
  { key: 'productdev', label: 'Product Development' },
  { key: 'it', label: 'IT' },
  { key: 'security', label: 'Security' },
];

const ENTITIES = {
  // ---------- Shared master data ----------
  products: {
    label: 'Products & Prices', dept: 'sales', shared: true,
    list: ['name', 'category', 'unit', 'price', 'commission', 'active'],
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true },
      { name: 'category', label: 'Category', type: 'select', options: ['Water', 'Ice', 'Container', 'Other'] },
      { name: 'unit', label: 'Unit', type: 'text' },
      { name: 'price', label: 'Price (₱)', type: 'money' },
      { name: 'commission', label: 'Agent commission per unit (₱)', type: 'money' },
      { name: 'active', label: 'Active', type: 'bool', default: 1 },
    ],
    display: 'name',
  },
  customers: {
    label: 'Customers', dept: 'sales', shared: true,
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true },
      { name: 'blk', label: 'Block', type: 'text' },
      { name: 'lot', label: 'Lot', type: 'text' },
      { name: 'address', label: 'Street / Area', type: 'text' },
      { name: 'phone', label: 'Phone', type: 'text' },
      { name: 'type', label: 'Type', type: 'select', options: ['Household', 'Store', 'Restaurant', 'Office', 'Reseller'] },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    display: 'name',
  },
  employees: {
    label: 'Employees', dept: 'hr', shared: true,
    fields: [
      { name: 'name', label: 'Full name', type: 'text', required: true },
      { name: 'nickname', label: 'Nickname', type: 'text' },
      { name: 'position', label: 'Position', type: 'select', options: ['Rider', 'Refiller', 'Ice Maker', 'Cashier', 'Sales', 'Admin', 'Manager', 'Owner'] },
      { name: 'department', label: 'Department', type: 'select', options: DEPARTMENTS.map(d => d.key) },
      { name: 'phone', label: 'Phone', type: 'text' },
      { name: 'date_hired', label: 'Date hired', type: 'date' },
      { name: 'daily_rate', label: 'Daily rate (₱)', type: 'money' },
      { name: 'status', label: 'Status', type: 'select', options: ['Active', 'On leave', 'Resigned'], default: 'Active' },
    ],
    display: 'nickname',
  },

  // ---------- Production ----------
  delivery_runs: {
    label: 'Daily Delivery Sheets', dept: 'production',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'rider_id', label: 'Rider', type: 'ref', ref: 'employees', required: true },
      { name: 'checked_by', label: 'Checked by', type: 'text' },
      { name: 'cash_count', label: 'Cash count (JSON of bills/coins)', type: 'textarea', hidden: true },
      { name: 'gc', label: 'G.C. / credits (₱)', type: 'money' },
      { name: 'expenses', label: 'Expenses (₱)', type: 'money' },
      { name: 'expense_notes', label: 'Expense notes', type: 'text' },
      { name: 'status', label: 'Status', type: 'select', options: ['Open', 'Remitted', 'Verified'], default: 'Open' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    list: ['date', 'rider_id', 'status', 'expenses', 'checked_by'],
  },
  delivery_lines: {
    label: 'Delivery Lines', dept: 'production', parent: 'delivery_runs',
    fields: [
      { name: 'run_id', label: 'Sheet', type: 'ref', ref: 'delivery_runs', required: true },
      { name: 'customer_id', label: 'Customer', type: 'ref', ref: 'customers' },
      { name: 'blk', label: 'Blk', type: 'text' },
      { name: 'lot', label: 'Lot', type: 'text' },
      { name: 'product_id', label: 'Product', type: 'ref', ref: 'products' },
      { name: 'qty', label: 'Qty', type: 'number' },
      { name: 'unit_price', label: 'Price', type: 'money' },
      { name: 'del_time', label: 'Delivered', type: 'time' },
      { name: 'borrowed', label: 'Borrowed (BWD)', type: 'number' },
      { name: 'returned', label: 'Returned (RET)', type: 'number' },
      { name: 'paid', label: 'Paid', type: 'bool', default: 1 },
      { name: 'notes', label: 'Notes', type: 'text' },
    ],
  },
  ice_orders: {
    label: 'Ice Orders', dept: 'production',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'rider_id', label: 'Rider', type: 'ref', ref: 'employees' },
      { name: 'customer_id', label: 'Customer', type: 'ref', ref: 'customers' },
      { name: 'customer_text', label: 'Customer (if not listed)', type: 'text' },
      { name: 'product_id', label: 'Product', type: 'ref', ref: 'products' },
      { name: 'qty', label: 'Qty', type: 'number', required: true },
      { name: 'unit_price', label: 'Price', type: 'money' },
      { name: 'kind', label: 'Kind', type: 'select', options: ['Delivery', 'Pick-up'], default: 'Delivery' },
      { name: 'status', label: 'Status', type: 'select', options: ['Pending', 'Delivered', 'Cancelled'], default: 'Pending' },
      { name: 'paid', label: 'Paid', type: 'bool', default: 0 },
      { name: 'notes', label: 'Notes', type: 'text' },
    ],
    list: ['date', 'rider_id', 'customer_id', 'customer_text', 'qty', 'kind', 'status', 'paid'],
  },
  production_batches: {
    label: 'Production Log & QC', dept: 'production',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'product_id', label: 'Product', type: 'ref', ref: 'products' },
      { name: 'qty', label: 'Qty produced', type: 'number' },
      { name: 'tds', label: 'TDS (ppm)', type: 'number' },
      { name: 'ph', label: 'pH', type: 'number' },
      { name: 'filter_changed', label: 'Filter changed', type: 'bool' },
      { name: 'operator_id', label: 'Operator', type: 'ref', ref: 'employees' },
      { name: 'notes', label: 'Notes', type: 'text' },
    ],
    list: ['date', 'product_id', 'qty', 'tds', 'ph', 'operator_id'],
  },

  // ---------- Sales ----------
  walkin_sales: {
    label: 'Walk-in / Counter Sales', dept: 'sales',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'customer_id', label: 'Customer', type: 'ref', ref: 'customers' },
      { name: 'product_id', label: 'Product', type: 'ref', ref: 'products', required: true },
      { name: 'qty', label: 'Qty', type: 'number', required: true },
      { name: 'unit_price', label: 'Price', type: 'money' },
      { name: 'payment', label: 'Payment', type: 'select', options: ['Cash', 'GCash', 'Credit'], default: 'Cash' },
      { name: 'notes', label: 'Notes', type: 'text' },
    ],
    list: ['date', 'customer_id', 'product_id', 'qty', 'unit_price', 'payment'],
  },

  // ---------- Marketing ----------
  campaigns: {
    label: 'Campaigns & Promos', dept: 'marketing',
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true },
      { name: 'channel', label: 'Channel', type: 'select', options: ['Facebook', 'Flyers', 'Referral', 'Tarpaulin', 'Text blast', 'Other'] },
      { name: 'start_date', label: 'Start', type: 'date' },
      { name: 'end_date', label: 'End', type: 'date' },
      { name: 'budget', label: 'Budget (₱)', type: 'money' },
      { name: 'status', label: 'Status', type: 'select', options: ['Planned', 'Running', 'Done'], default: 'Planned' },
      { name: 'results', label: 'Results', type: 'textarea' },
    ],
    display: 'name',
  },
  leads: {
    label: 'Leads', dept: 'marketing', shared: false,
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true },
      { name: 'phone', label: 'Phone', type: 'text' },
      { name: 'area', label: 'Area', type: 'text' },
      { name: 'source', label: 'Source', type: 'select', options: ['Facebook', 'Referral', 'Walk-in', 'Flyer', 'Other'] },
      { name: 'campaign_id', label: 'Campaign', type: 'ref', ref: 'campaigns' },
      { name: 'stage', label: 'Stage', type: 'select', options: ['New', 'Contacted', 'Trial', 'Customer', 'Lost'], default: 'New' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    list: ['name', 'phone', 'area', 'source', 'stage'],
  },

  // ---------- Accounting ----------
  expenses: {
    label: 'Expenses', dept: 'accounting',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'category', label: 'Category', type: 'select', options: ['Fuel', 'Electricity', 'Water supply', 'Filters & supplies', 'Containers', 'Ice bags', 'Repairs', 'Salaries', 'Rent', 'Other'] },
      { name: 'description', label: 'Description', type: 'text' },
      { name: 'amount', label: 'Amount (₱)', type: 'money', required: true },
      { name: 'paid_by', label: 'Paid by', type: 'text' },
      { name: 'receipt_no', label: 'Receipt #', type: 'text' },
    ],
    list: ['date', 'category', 'description', 'amount', 'paid_by'],
  },
  receivables: {
    label: 'Customer Credit (Utang)', dept: 'accounting',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'customer_id', label: 'Customer', type: 'ref', ref: 'customers', required: true },
      { name: 'amount', label: 'Amount (₱)', type: 'money', required: true },
      { name: 'kind', label: 'Kind', type: 'select', options: ['Charge', 'Payment'], default: 'Charge' },
      { name: 'notes', label: 'Notes', type: 'text' },
    ],
    list: ['date', 'customer_id', 'kind', 'amount', 'notes'],
  },

  // ---------- Procurement ----------
  suppliers: {
    label: 'Suppliers', dept: 'procurement', adminOnly: true,
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true },
      { name: 'contact_person', label: 'Contact person', type: 'text' },
      { name: 'phone', label: 'Phone', type: 'text' },
      { name: 'supplies', label: 'What they supply', type: 'text' },
      { name: 'terms', label: 'Payment terms', type: 'select', options: ['Cash on delivery', '7 days', '15 days', '30 days'] },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    display: 'name',
    list: ['name', 'contact_person', 'phone', 'supplies', 'terms'],
  },
  purchase_orders: {
    label: 'Purchase Orders', dept: 'procurement', adminOnly: true,
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'po_no', label: 'PO #', type: 'text' },
      { name: 'supplier_id', label: 'Supplier', type: 'ref', ref: 'suppliers', required: true },
      { name: 'item', label: 'Item', type: 'text', required: true },
      { name: 'qty', label: 'Qty ordered', type: 'number', required: true },
      { name: 'unit', label: 'Unit', type: 'text' },
      { name: 'unit_price', label: 'Unit price (₱)', type: 'money', required: true },
      { name: 'expected_date', label: 'Expected delivery', type: 'date' },
      { name: 'due_date', label: 'Payment due', type: 'date' },
      { name: 'status', label: 'Status', type: 'select', options: ['Draft', 'Sent', 'Partly received', 'Received', 'Cancelled'], default: 'Draft' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    display: 'po_no',
    list: ['date', 'po_no', 'supplier_id', 'item', 'qty', 'unit_price', 'expected_date', 'status'],
  },
  receivings: {
    label: 'Receiving', dept: 'procurement', adminOnly: true,
    fields: [
      { name: 'date', label: 'Date received', type: 'date', required: true },
      { name: 'po_id', label: 'Purchase order', type: 'ref', ref: 'purchase_orders', required: true },
      { name: 'qty_received', label: 'Qty received', type: 'number', required: true },
      { name: 'qty_rejected', label: 'Qty rejected / damaged', type: 'number' },
      { name: 'received_by', label: 'Received by', type: 'text' },
      { name: 'dr_no', label: 'Delivery receipt #', type: 'text' },
      { name: 'notes', label: 'Notes', type: 'text' },
    ],
    list: ['date', 'po_id', 'qty_received', 'qty_rejected', 'received_by', 'dr_no'],
  },
  supplier_payments: {
    label: 'Supplier Payments', dept: 'procurement', adminOnly: true,
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'po_id', label: 'Purchase order', type: 'ref', ref: 'purchase_orders', required: true },
      { name: 'amount', label: 'Amount (₱)', type: 'money', required: true },
      { name: 'method', label: 'Method', type: 'select', options: ['Cash', 'GCash', 'Bank transfer', 'Check'], default: 'Cash' },
      { name: 'reference', label: 'Reference #', type: 'text' },
    ],
    list: ['date', 'po_id', 'amount', 'method', 'reference'],
  },

  // ---------- HR ----------
  employee_loans: {
    label: 'Employee Loans & Cash Advances', dept: 'hr',
    fields: [
      { name: 'date', label: 'Date released', type: 'date', required: true },
      { name: 'employee_id', label: 'Employee', type: 'ref', ref: 'employees', required: true },
      { name: 'type', label: 'Type', type: 'select', options: ['Loan', 'Cash advance'], default: 'Loan' },
      { name: 'amount', label: 'Amount (₱)', type: 'money', required: true },
      { name: 'deduction_per_payroll', label: 'Deduct per payroll (₱)', type: 'money' },
      { name: 'purpose', label: 'Purpose', type: 'text' },
      { name: 'approved_by', label: 'Approved by', type: 'text' },
      { name: 'status', label: 'Status', type: 'select', options: ['Active', 'Paid', 'Written off'], default: 'Active' },
    ],
    list: ['date', 'employee_id', 'type', 'amount', 'deduction_per_payroll', 'purpose', 'status'],
  },
  loan_payments: {
    label: 'Loan Payments', dept: 'hr',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'loan_id', label: 'Loan', type: 'ref', ref: 'employee_loans', required: true },
      { name: 'amount', label: 'Amount (₱)', type: 'money', required: true },
      { name: 'method', label: 'Method', type: 'select', options: ['Payroll deduction', 'Cash', 'GCash'], default: 'Payroll deduction' },
      { name: 'notes', label: 'Notes', type: 'text' },
    ],
    list: ['date', 'loan_id', 'amount', 'method', 'notes'],
  },
  employee_income: {
    label: 'Incentives & Other Income', dept: 'hr',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'employee_id', label: 'Employee', type: 'ref', ref: 'employees', required: true },
      { name: 'type', label: 'Type', type: 'select', options: ['Incentive', 'Bonus', '13th month', 'Allowance', 'Overtime', 'Other income'], default: 'Incentive' },
      { name: 'amount', label: 'Amount (₱)', type: 'money', required: true },
      { name: 'description', label: 'Description', type: 'text' },
    ],
    list: ['date', 'employee_id', 'type', 'amount', 'description'],
  },
  attendance: {
    label: 'Attendance', dept: 'hr',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'employee_id', label: 'Employee', type: 'ref', ref: 'employees', required: true },
      { name: 'time_in', label: 'Time in', type: 'time' },
      { name: 'time_out', label: 'Time out', type: 'time' },
      { name: 'status', label: 'Status', type: 'select', options: ['Present', 'Absent', 'Half day', 'Leave'], default: 'Present' },
      { name: 'notes', label: 'Notes', type: 'text' },
    ],
    list: ['date', 'employee_id', 'time_in', 'time_out', 'status'],
  },
  payroll: {
    label: 'Payroll', dept: 'hr',
    fields: [
      { name: 'period_start', label: 'Period start', type: 'date', required: true },
      { name: 'period_end', label: 'Period end', type: 'date', required: true },
      { name: 'employee_id', label: 'Employee', type: 'ref', ref: 'employees', required: true },
      { name: 'days_worked', label: 'Days worked', type: 'number' },
      { name: 'basic', label: 'Basic pay (₱)', type: 'money' },
      { name: 'commission', label: 'Commission (₱)', type: 'money' },
      { name: 'incentives', label: 'Incentives & other income (₱)', type: 'money' },
      { name: 'gross', label: 'Gross (₱)', type: 'money' },
      { name: 'loan_deduction', label: 'Loan / cash advance deduction (₱)', type: 'money' },
      { name: 'deductions', label: 'Other deductions (₱)', type: 'money' },
      { name: 'net', label: 'Net (₱)', type: 'money' },
      { name: 'paid', label: 'Paid', type: 'bool' },
    ],
    list: ['period_start', 'period_end', 'employee_id', 'days_worked', 'gross', 'loan_deduction', 'net', 'paid'],
  },

  // ---------- Executives ----------
  goals: {
    label: 'Goals & Decisions', dept: 'executive',
    fields: [
      { name: 'title', label: 'Title', type: 'text', required: true },
      { name: 'owner', label: 'Owner', type: 'text' },
      { name: 'target', label: 'Target', type: 'text' },
      { name: 'due', label: 'Due', type: 'date' },
      { name: 'status', label: 'Status', type: 'select', options: ['Not started', 'On track', 'At risk', 'Done'], default: 'Not started' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    display: 'title',
  },

  // ---------- Product Development ----------
  product_projects: {
    label: 'Product Ideas & Projects', dept: 'productdev',
    fields: [
      { name: 'title', label: 'Title', type: 'text', required: true },
      { name: 'description', label: 'Description', type: 'textarea' },
      { name: 'stage', label: 'Stage', type: 'select', options: ['Idea', 'Research', 'Testing', 'Launched', 'Dropped'], default: 'Idea' },
      { name: 'est_cost', label: 'Est. cost (₱)', type: 'money' },
      { name: 'target_date', label: 'Target date', type: 'date' },
      { name: 'owner', label: 'Owner', type: 'text' },
    ],
    display: 'title',
    list: ['title', 'stage', 'est_cost', 'target_date', 'owner'],
  },

  // ---------- IT ----------
  assets: {
    label: 'Equipment & Assets', dept: 'it',
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true },
      { name: 'type', label: 'Type', type: 'select', options: ['Filter system', 'Ice machine', 'Freezer', 'Vehicle', 'Computer', 'Phone', 'Other'] },
      { name: 'serial', label: 'Serial / Plate #', type: 'text' },
      { name: 'location', label: 'Location', type: 'text' },
      { name: 'last_service', label: 'Last service', type: 'date' },
      { name: 'next_service', label: 'Next service', type: 'date' },
      { name: 'status', label: 'Status', type: 'select', options: ['Working', 'Needs repair', 'Retired'], default: 'Working' },
    ],
    display: 'name',
    list: ['name', 'type', 'serial', 'location', 'next_service', 'status'],
  },
  tickets: {
    label: 'IT & Repair Tickets', dept: 'it', shared: true, anyoneCanCreate: true,
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'title', label: 'Issue', type: 'text', required: true },
      { name: 'asset_id', label: 'Asset', type: 'ref', ref: 'assets' },
      { name: 'priority', label: 'Priority', type: 'select', options: ['Low', 'Normal', 'High'], default: 'Normal' },
      { name: 'status', label: 'Status', type: 'select', options: ['Open', 'In progress', 'Done'], default: 'Open' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    list: ['date', 'title', 'asset_id', 'priority', 'status'],
  },

  ai_prompts: {
    label: 'Claude Prompt Library', dept: 'it', shared: true,
    fields: [
      { name: 'title', label: 'Title', type: 'text', required: true },
      { name: 'category', label: 'Department', type: 'select', options: ['Production', 'Sales', 'Accounting', 'HR', 'Marketing', 'Procurement', 'IT', 'Executives', 'Other'] },
      { name: 'context', label: 'Data to give Claude', type: 'select', options: ['None', 'Sales (last 7 days)', 'Delivery sheets (last 7 days)', 'Ice orders (today)', 'Container balances', 'Who owes us', 'Pay summary (last 15 days)', 'Supplier payables'], default: 'None' },
      { name: 'who_can_use', label: 'Who can use it', type: 'select', options: ['Everyone except riders', 'Admin & executives'], default: 'Everyone except riders' },
      { name: 'prompt', label: 'Prompt', type: 'textarea', required: true },
      { name: 'active', label: 'Active', type: 'bool', default: 1 },
    ],
    display: 'title',
    list: ['title', 'category', 'context', 'who_can_use', 'active'],
  },

  // ---------- Security ----------
  incidents: {
    label: 'Security Incidents', dept: 'security',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'type', label: 'Type', type: 'select', options: ['Cash shortage', 'Theft', 'Lost container', 'Access', 'Data', 'Safety', 'Other'] },
      { name: 'description', label: 'Description', type: 'textarea', required: true },
      { name: 'amount', label: 'Amount involved (₱)', type: 'money' },
      { name: 'reported_by', label: 'Reported by', type: 'text' },
      { name: 'status', label: 'Status', type: 'select', options: ['Open', 'Investigating', 'Closed'], default: 'Open' },
    ],
    list: ['date', 'type', 'amount', 'reported_by', 'status'],
  },
};

module.exports = { DEPARTMENTS, ENTITIES };
