/**
 * Navigation. Each module has:
 *   to      — module home (clicking the module in the sidebar)
 *   base    — URL prefixes that belong to the module (for the module bar)
 *   actions — quick "create" shortcuts
 *   groups  — pages in small labelled groups (flyout columns / module-bar menus)
 * `children` is derived for search and older code.
 */
const MODULES = [
  {
    section: "Main",
    items: [
      { id: "dash", label: "Overview", to: "/", perm: "dashboard.view", icon: "grid" },
      { id: "analytics", label: "Analytics", to: "/analytics", perm: "dashboard.view", icon: "chart" },
      { id: "reports", label: "Reports", to: "/reports", perm: ["finance.view", "inventory.view", "sales.view", "purchase.view", "hr.view"], icon: "ledger" },
    ],
  },
  {
    section: "Operations",
    items: [
      {
        id: "gate", label: "Gate", perm: "gate.view", icon: "gate", to: "/gate", base: ["/gate"],
        actions: [{ label: "Gate in", to: "/gate/in" }, { label: "Visitor", to: "/gate/in?purpose=VISITOR" }],
        groups: [
          { label: "Security desk", items: [
            { label: "Inside now", to: "/gate", desc: "Vehicles and visitors on premises" },
            { label: "Gate register", to: "/gate/entries", desc: "All entries, search & export" },
          ] },
          { label: "Office", items: [
            { label: "Office desk", to: "/gate/office", desc: "Map PO / SO, send to weighbridge" },
          ] },
        ],
      },
      {
        id: "weighment", label: "Weighment", perm: "weighbridge.view", icon: "scale", to: "/weighment", base: ["/weighment"],
        groups: [
          { label: "Weighbridge", items: [
            { label: "Weighment home", to: "/weighment", desc: "Queues and today's totals" },
            { label: "First weight", to: "/weighment/first" },
            { label: "Second weight", to: "/weighment/second" },
          ] },
          { label: "Reports", items: [
            { label: "Weighment reports", to: "/weighment/reports", desc: "Register, material, party, day-wise" },
          ] },
        ],
      },
      {
        id: "inventory", label: "Inventory", perm: "inventory.view", icon: "box", to: "/inventory/products", base: ["/inventory"],
        actions: [{ label: "New product", to: "/inventory/products/new" }, { label: "Adjustment", to: "/inventory/adjustments/new" }, { label: "Transfer", to: "/inventory/transfers/new" }],
        groups: [
          { label: "Items", items: [{ label: "Products", to: "/inventory/products" }] },
          { label: "Stock", items: [
            { label: "Stock on hand", to: "/inventory/stock" },
            { label: "Low stock", to: "/inventory/low-stock" },
            { label: "Adjustments", to: "/inventory/adjustments" },
            { label: "Transfers", to: "/inventory/transfers" },
            { label: "Storage bins & racks", to: "/inventory/bins", desc: "Locations for spares & stock" },
          ] },
          { label: "Batches & value", items: [
            { label: "Batches & expiry", to: "/inventory/batches", desc: "Expiring, expired, QC hold" },
            { label: "Traceability", to: "/inventory/trace", desc: "Where a batch / serial went" },
            { label: "Stock valuation", to: "/inventory/valuation", desc: "FIFO / average, any date" },
          ] },
        ],
      },
      {
        id: "production", label: "Production", perm: "production.view", icon: "factory", to: "/production", base: ["/production"],
        actions: [{ label: "New BOM", to: "/production/boms/new" }, { label: "New work order", to: "/production/work-orders/new" }],
        groups: [
          { label: "Production", items: [
            { label: "Production home", to: "/production" },
            { label: "Bill of materials", to: "/production/boms" },
            { label: "Work orders", to: "/production/work-orders" },
          ] },
        ],
      },
      {
        id: "qc", label: "Quality", perm: "qc.view", icon: "shield", to: "/qc", base: ["/qc"],
        actions: [{ label: "New QC form", to: "/qc/forms/new" }],
        groups: [
          { label: "Inspection", items: [
            { label: "QC queue", to: "/qc", desc: "GRN & production lots waiting" },
            { label: "Quality scorecard", to: "/qc/report", desc: "Pass rate by supplier / item" },
          ] },
          { label: "Setup", items: [
            { label: "QC forms", to: "/qc/forms", desc: "Parameters, ranges, deductions" },
          ] },
        ],
      },
      {
        id: "purchase", label: "Purchase", perm: ["purchase.view", "purchase.request"], icon: "cart", to: "/purchase/invoices", base: ["/purchase"],
        actions: [{ label: "New request", to: "/purchase/requests/new" }, { label: "New PO", to: "/purchase/orders/new" }, { label: "New bill", to: "/purchase/invoices/new" }],
        groups: [
          { label: "Requests & sourcing", items: [
            { label: "Purchase requests", to: "/purchase/requests", desc: "Raise, approve (2–3 levels)" },
            { label: "RFQs & quotations", to: "/purchase/rfqs", desc: "Ask suppliers, compare, award" },
          ] },
          { label: "Buying", items: [
            { label: "Suppliers", to: "/purchase/suppliers" },
            { label: "Purchase orders", to: "/purchase/orders" },
            { label: "PO approvals", to: "/purchase/approvals", desc: "Orders above the approval limit" },
            { label: "Goods receipt (GRN)", to: "/purchase/grns" },
          ] },
          { label: "Billing", items: [
            { label: "Purchase invoices", to: "/purchase/invoices" },
            { label: "Purchase returns", to: "/purchase/returns" },
            { label: "Supplier payments", to: "/purchase/payments" },
          ] },
        ],
      },
      {
        id: "sales", label: "Sales", perm: "sales.view", icon: "trend", to: "/sales/invoices", base: ["/sales"],
        actions: [{ label: "New invoice", to: "/sales/invoices/new" }, { label: "New customer", to: "/sales/customers/new" }],
        groups: [
          { label: "Selling", items: [
            { label: "Customers", to: "/sales/customers" },
            { label: "Quotations", to: "/sales/quotations" },
            { label: "Sales orders", to: "/sales/orders" },
          ] },
          { label: "Billing", items: [
            { label: "Sales invoices", to: "/sales/invoices" },
            { label: "Sales returns", to: "/sales/returns" },
            { label: "Customer receipts", to: "/sales/payments" },
          ] },
        ],
      },
      {
        id: "crm", label: "CRM", perm: "crm.view", icon: "crm", to: "/crm/leads", base: ["/crm"],
        actions: [{ label: "New lead", to: "/crm/leads/new" }],
        groups: [
          { label: "Pipeline", items: [
            { label: "Leads", to: "/crm/leads" },
            { label: "Opportunities", to: "/crm/opportunities" },
            { label: "Tickets", to: "/crm/tickets" },
          ] },
        ],
      },
      {
        id: "hr", label: "HR & Payroll", perm: "hr.view", icon: "people", to: "/hr", base: ["/hr"],
        actions: [{ label: "Add employee", to: "/hr/employees/new" }, { label: "Mark attendance", to: "/hr/attendance" }],
        groups: [
          { label: "People", items: [
            { label: "HR home", to: "/hr", desc: "Today, leave, celebrations" },
            { label: "Employees", to: "/hr/employees", desc: "Master, salary, statutory IDs" },
          ] },
          { label: "Time & leave", items: [
            { label: "Attendance", to: "/hr/attendance", desc: "Mark the day" },
            { label: "Attendance register", to: "/hr/attendance/register", desc: "Month grid" },
            { label: "Leave", to: "/hr/leaves", desc: "Requests, approvals, types" },
            { label: "Holidays", to: "/hr/holidays" },
          ] },
          { label: "Payroll", items: [
            { label: "Payroll runs", to: "/hr/payroll", desc: "Calculate, finalise, pay" },
            { label: "HR reports", to: "/hr/reports", desc: "PF, ESI, PT, TDS, headcount" },
          ] },
        ],
      },
      {
        id: "finance", label: "Finance", perm: "finance.view", icon: "ledger", to: "/finance", base: ["/finance"],
        actions: [{ label: "New journal", to: "/finance/journals/new" }, { label: "New expense", to: "/finance/expenses/new" }, { label: "New budget", to: "/finance/budgets/new" }],
        groups: [
          { label: "Accounts", items: [
            { label: "Finance home", to: "/finance", desc: "Cash, bank, dues, GST" },
            { label: "Chart of accounts", to: "/finance/accounts" },
          ] },
          { label: "Vouchers", items: [
            { label: "Journal vouchers", to: "/finance/journals" },
            { label: "Expenses", to: "/finance/expenses" },
          ] },
          { label: "Books", items: [
            { label: "Cash & bank book", to: "/finance/cash-bank" },
            { label: "General ledger", to: "/finance/ledger" },
            { label: "Party ledger", to: "/finance/party-ledger" },
            { label: "Day book", to: "/finance/day-book" },
          ] },
          { label: "Statements", items: [
            { label: "Trial balance", to: "/finance/trial-balance" },
            { label: "Profit & loss", to: "/finance/profit-loss" },
            { label: "Balance sheet", to: "/finance/balance-sheet" },
            { label: "Branch-wise P&L", to: "/finance/reports/branch-pl" },
            { label: "Cost-centre P&L", to: "/finance/reports/cost-centres" },
          ] },
          { label: "Planning", items: [
            { label: "Budgets", to: "/finance/budgets", desc: "Budget vs actual" },
            { label: "Cost centres", to: "/finance/cost-centres" },
          ] },
          { label: "Dues, tax & bank", items: [
            { label: "Receivables aging", to: "/finance/aging/receivable" },
            { label: "Payables aging", to: "/finance/aging/payable" },
            { label: "GST summary", to: "/finance/gst-summary" },
            { label: "TDS register", to: "/finance/tds-register", desc: "Deducted, deposited, PAN" },
            { label: "TCS register", to: "/finance/tcs-register" },
            { label: "TDS sections", to: "/finance/tds-sections" },
            { label: "Bank reconciliation", to: "/finance/bank-reconciliation" },
          ] },
        ],
      },
    ],
  },
  {
    section: "Admin",
    items: [
      {
        id: "settings", label: "Settings", perm: ["company.view", "users.view", "inventory.view"], icon: "settings", to: "/settings",
        base: ["/settings", "/company", "/users", "/account", "/inventory/categories", "/inventory/uoms", "/inventory/tax-rates", "/inventory/warehouses"],
        actions: [{ label: "New user", to: "/users/new" }],
        groups: [
          { label: "Company", items: [
            { label: "Settings home", to: "/settings" },
            { label: "Company profile", to: "/company/profile" },
            { label: "Branches", to: "/company/branches" },
            { label: "Financial years", to: "/company/financial-years" },
          ] },
          { label: "Setup", items: [
            { label: "Numbering & prefixes", to: "/settings/numbering" },
            { label: "Dropdown lists", to: "/settings/lookups" },
            { label: "Print, approvals & scale", to: "/settings/preferences", desc: "Logo, bank, terms, PO limit, weighbridge" },
            { label: "Import from Excel", to: "/settings/import", desc: "Products, parties, opening stock" },
            { label: "Categories", to: "/inventory/categories" },
            { label: "Units of measure", to: "/inventory/uoms" },
            { label: "GST tax rates", to: "/inventory/tax-rates" },
            { label: "Warehouses", to: "/inventory/warehouses" },
          ] },
          { label: "Access", items: [
            { label: "Users", to: "/users" },
            { label: "Roles & permissions", to: "/users/roles" },
            { label: "My account & password", to: "/account" },
          ] },
        ],
      },
    ],
  },
];

for (const sec of MODULES) {
  for (const m of sec.items) {
    if (!m.groups) continue;
    m.children = [
      ...m.groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label }))),
      ...(m.actions || []).map((a) => ({ ...a, group: "Create" })),
    ];
  }
}

export const NAV = MODULES;

const pathOf = (to) => to.split("?")[0];

/** Which module a URL belongs to: exact page match first (settings pages live under /inventory), then base prefix. */
export function moduleFor(pathname) {
  const mods = NAV.flatMap((s) => s.items).filter((m) => m.groups);
  const exact = mods.find((m) => m.children.some((c) => pathOf(c.to) === pathname && c.group !== "Create"));
  if (exact) return exact;
  let best = null;
  let len = 0;
  for (const m of mods) {
    for (const b of m.base || []) {
      if ((pathname === b || pathname.startsWith(`${b}/`)) && b.length > len) { best = m; len = b.length; }
    }
  }
  return best;
}

/** The page link that best matches the URL (longest prefix), for highlighting. */
export function activeLink(module, pathname) {
  let best = null;
  let len = -1;
  for (const c of module.children) {
    if (c.group === "Create") continue;
    const p = pathOf(c.to);
    if ((pathname === p || pathname.startsWith(`${p}/`)) && p.length > len) { best = c; len = p.length; }
  }
  return best;
}
