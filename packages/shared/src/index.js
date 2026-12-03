export const DOC_TYPES = {
  PURCHASE_ORDER: "PURCHASE_ORDER",
  GRN: "GRN",
  PURCHASE_INVOICE: "PURCHASE_INVOICE",
  PURCHASE_RETURN: "PURCHASE_RETURN",
  QUOTATION: "QUOTATION",
  SALES_ORDER: "SALES_ORDER",
  SALES_INVOICE: "SALES_INVOICE",
  SALES_RETURN: "SALES_RETURN",
  STOCK_ADJUSTMENT: "STOCK_ADJUSTMENT",
  STOCK_TRANSFER: "STOCK_TRANSFER",
  SUPPLIER_PAYMENT: "SUPPLIER_PAYMENT",
  CUSTOMER_PAYMENT: "CUSTOMER_PAYMENT",
  JOURNAL: "JOURNAL",
  GATE_ENTRY: "GATE_ENTRY",
  WEIGH_SLIP: "WEIGH_SLIP",
  QC_INSPECTION: "QC_INSPECTION",
  PURCHASE_REQUEST: "PURCHASE_REQUEST",
  RFQ: "RFQ",
};

export const MASTER_SERIES = {
  SKU: { key: "SKU", label: "Product SKU", prefix: "SKU", padding: 5 },
  CUSTOMER: { key: "CUSTOMER", label: "Customer number", prefix: "CUS", padding: 4 },
  SUPPLIER: { key: "SUPPLIER", label: "Supplier number", prefix: "SUP", padding: 4 },
  LEAD: { key: "LEAD", label: "CRM lead", prefix: "LD", padding: 4 },
  OPPORTUNITY: { key: "OPPORTUNITY", label: "CRM opportunity", prefix: "OPP", padding: 4 },
  TICKET: { key: "TICKET", label: "CRM ticket", prefix: "TKT", padding: 4 },
  BOM: { key: "BOM", label: "Bill of materials", prefix: "BOM", padding: 4 },
  WORK_ORDER: { key: "WORK_ORDER", label: "Work order", prefix: "WO", padding: 4 },
  EMPLOYEE: { key: "EMPLOYEE", label: "Employee code", prefix: "EMP", padding: 4 },
};

export const DOC_STATUS = {
  DRAFT: "DRAFT",
  CONFIRMED: "CONFIRMED",
  CANCELLED: "CANCELLED",
  PARTIAL: "PARTIAL",
  CLOSED: "CLOSED",
};

export const PAYMENT_METHODS = {
  CASH: "CASH",
  UPI: "UPI",
  BANK: "BANK",
  CHEQUE: "CHEQUE",
  CARD: "CARD",
};

export const STOCK_TXN = {
  GRN: "GRN",
  PURCHASE_RETURN: "PURCHASE_RETURN",
  SALE: "SALE",
  SALE_RETURN: "SALE_RETURN",
  ADJUST: "ADJUST",
  TRANSFER_IN: "TRANSFER_IN",
  TRANSFER_OUT: "TRANSFER_OUT",
  PRODUCTION_ISSUE: "PRODUCTION_ISSUE",
  PRODUCTION_RECEIPT: "PRODUCTION_RECEIPT",
};

export const PERMISSIONS = [
  "dashboard.view",
  "company.view",
  "company.manage",
  "users.view",
  "users.manage",
  "inventory.view",
  "inventory.manage",
  "inventory.stock.adjust",
  "qc.view",
  "qc.manage",
  "purchase.view",
  "purchase.manage",
  "purchase.approve",
  "purchase.request",
  "pr.approve.1",
  "pr.approve.2",
  "pr.approve.3",
  "sales.view",
  "sales.manage",
  "crm.view",
  "crm.manage",
  "production.view",
  "production.manage",
  "finance.view",
  "finance.manage",
  "finance.budget",
  "gate.view",
  "gate.manage",
  "gate.office",
  "weighbridge.view",
  "weighbridge.manage",
  "hr.view",
  "hr.manage",
  "payroll.manage",
];

/** Attendance codes. `paid` = share of the day that is paid. */
export const ATTENDANCE_CODES = {
  P: { label: "Present", paid: 1 },
  A: { label: "Absent", paid: 0 },
  HD: { label: "Half day", paid: 0.5 },
  L: { label: "Leave", paid: 1 },
  HL: { label: "Half-day leave", paid: 1 },
  OD: { label: "On duty", paid: 1 },
  WO: { label: "Weekly off", paid: 1 },
  H: { label: "Holiday", paid: 1 },
};

/** Statutory rates used by payroll (India). */
export const PAYROLL_RULES = {
  PF_RATE: 12,
  PF_WAGE_CEILING: 15000,
  ESI_EMPLOYEE_RATE: 0.75,
  ESI_EMPLOYER_RATE: 3.25,
  ESI_GROSS_LIMIT: 21000,
  OT_MULTIPLIER: 2,
  HOURS_PER_DAY: 8,
};

/** Purposes that go through office mapping, optional weighment and an auto-created document. */
export const GATE_FLOW_PURPOSES = ["PURCHASE_RECEIPT", "SALES_DISPATCH"];

/** Weight units a weighbridge net (kg) can convert into: product UOM code → kg per unit. */
export const WEIGHT_UOMS = { KG: 1, KGS: 1, G: 0.001, GM: 0.001, GMS: 0.001, QTL: 100, MT: 1000, MTS: 1000, TON: 1000, TONNE: 1000, TONNES: 1000 };

/** Human label of where a gate entry is in the purchase/sales workflow. */
export function gateStageLabel(e) {
  const sale = e.purpose === "SALES_DISPATCH";
  if (e.status === "OUT") return "Exited";
  if (e.status === "CANCELLED") return "Cancelled";
  switch (e.stage) {
    case "AT_OFFICE": return sale ? "At office — map sales order" : "At office — map PO";
    case "FIRST_WEIGH": return sale ? "Weighbridge — empty weight" : "Weighbridge — loaded weight";
    case "PROCESS":
      if (e.weighmentRequired) return sale ? "Loading → 2nd weight (loaded)" : "Unloading → 2nd weight (empty)";
      return sale ? "Loading → office to make invoice" : "Unloading → office to enter GRN";
    case "READY_FOR_EXIT": return "Ready for gate out";
    default: return "Inside";
  }
}

/** True when the entry may leave the premises. */
export function gateCanExit(e) {
  return e.status === "IN" && !["AT_OFFICE", "FIRST_WEIGH", "PROCESS"].includes(e.stage);
}

/** Why a vehicle/person is at the gate. `refs` = documents that can be linked for that purpose. */
export const GATE_PURPOSES = {
  PURCHASE_RECEIPT: { label: "Purchase — material in", party: "supplier", refs: ["PURCHASE_ORDER", "GRN", "PURCHASE_INVOICE"] },
  SALES_DISPATCH: { label: "Sales — dispatch out", party: "customer", refs: ["SALES_INVOICE", "SALES_ORDER"] },
  SALES_RETURN: { label: "Sales return — material in", party: "customer", refs: ["SALES_RETURN", "SALES_INVOICE"] },
  PURCHASE_RETURN: { label: "Purchase return — material out", party: "supplier", refs: ["PURCHASE_RETURN"] },
  JOB_WORK: { label: "Job work / returnable", party: "any", refs: [] },
  SERVICE: { label: "Service / contractor", party: "any", refs: [] },
  VISITOR: { label: "Visitor", party: null, refs: [] },
  EMPLOYEE: { label: "Employee / staff vehicle", party: null, refs: [] },
  OTHER: { label: "Other", party: "any", refs: [] },
};

export const SYSTEM_ROLES = {
  ADMIN: "Admin",
  MANAGER: "Manager",
  STAFF: "Staff",
};

function v(values) {
  return values.map((x) => (typeof x === "string" ? { value: x, label: x } : x));
}

export const LOOKUP_SETS = [
  { key: "YES_NO", label: "Yes / No", values: v(["No", "Yes"]) },
  { key: "ACTIVE_FLAG", label: "Active", values: v([{ value: "true", label: "Active" }, { value: "false", label: "Inactive" }]) },
  { key: "PRODUCT_TYPE", label: "Product type", values: v(["GOODS", "SERVICE"]) },
  { key: "GST_TYPE", label: "GST registration type", values: v(["Regular", "Composition", "Unregistered", "SEZ"]) },
  { key: "INVOICE_TYPE", label: "Invoice type", values: v(["Tax", "Bill of supply", "SEZ", "Export"]) },
  { key: "TRANSPORT_MODE", label: "Mode of transport", values: v(["Road", "Rail", "Air", "Ship"]) },
  { key: "PAYMENT_METHOD", label: "Payment method", values: v(["UPI", "BANK", "CASH", "CHEQUE", "CARD"]) },
  { key: "LEAD_SOURCE", label: "Lead source", values: v(["Website", "Walk-in", "Referral", "IndiaMART", "Justdial", "Campaign", "Other"]) },
  { key: "LEAD_STATUS", label: "Lead status", values: v(["NEW", "CONTACTED", "QUALIFIED", "WON", "LOST"]) },
  { key: "OPP_STAGE", label: "Opportunity stage", values: v(["QUALIFY", "PROPOSAL", "NEGOTIATION", "WON", "LOST"]) },
  { key: "TICKET_PRIORITY", label: "Ticket priority", values: v(["LOW", "MEDIUM", "HIGH", "URGENT"]) },
  { key: "TICKET_STATUS", label: "Ticket status", values: v(["OPEN", "IN_PROGRESS", "WAITING", "CLOSED"]) },
  { key: "GENDER", label: "Gender", values: v(["Male", "Female", "Other"]) },
  { key: "BLOOD_GROUP", label: "Blood group", values: v(["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"]) },
  { key: "CURRENCY", label: "Currency", values: v(["INR", "USD", "EUR", "AED"]) },
  { key: "BRAND", label: "Brand", values: v([]) },
  { key: "COLOUR", label: "Colour", values: v(["Black", "White", "Grey", "Blue", "Red"]) },
  { key: "SIZE", label: "Size", values: v(["XS", "S", "M", "L", "XL", "XXL"]) },
  { key: "ITEM_GROUP", label: "Item group", values: v(["Finished", "Raw", "Consumable", "Trading", "Service"]) },
  { key: "COUNTRY", label: "Country of origin", values: v(["India", "China", "USA", "Germany", "UAE"]) },
  { key: "PRICE_LIST", label: "Price list", values: v(["Retail", "Wholesale", "Dealer"]) },
  { key: "TDS_SECTION", label: "TDS section", values: v(["194C", "194H", "194J", "194Q"]) },
  { key: "PAYMENT_TERMS", label: "Payment terms", values: v(["Immediate", "7 days", "15 days", "30 days", "45 days", "60 days"]) },
  { key: "DEPARTMENT", label: "Department", values: v(["Accounts", "Sales", "Purchase", "Stores", "Production", "Admin"]) },
  { key: "DESIGNATION", label: "Designation", values: v(["Executive", "Manager", "Director", "Operator"]) },
  { key: "COST_CENTRE", label: "Cost centre", values: v(["HO", "Plant", "Branch"]) },
  { key: "PROJECT", label: "Project", values: v([]) },
  { key: "VEHICLE_TYPE", label: "Vehicle type", values: v(["Regular", "ODC", "Container"]) },
  { key: "EXPORT_TYPE", label: "Export type", values: v(["WPAY", "WOPAY"]) },
  { key: "GATE", label: "Gate", values: v(["Main gate", "Gate 2"]) },
  { key: "GATE_VEHICLE_TYPE", label: "Gate vehicle type", values: v(["Truck", "Tempo / LCV", "Container", "Tanker", "Car", "Two-wheeler", "Auto", "On foot"]) },
  { key: "ID_PROOF", label: "ID proof", values: v(["Aadhaar", "Driving licence", "PAN", "Voter ID", "Company ID", "Passport"]) },
  { key: "INCOTERM", label: "Incoterm", values: v(["EXW", "FOB", "CIF", "CFR", "DDP"]) },
  { key: "INDIAN_STATE", label: "Indian GST state", values: v([
    { value: "01", label: "01 · Jammu & Kashmir" }, { value: "02", label: "02 · Himachal Pradesh" },
    { value: "03", label: "03 · Punjab" }, { value: "04", label: "04 · Chandigarh" },
    { value: "05", label: "05 · Uttarakhand" }, { value: "06", label: "06 · Haryana" },
    { value: "07", label: "07 · Delhi" }, { value: "08", label: "08 · Rajasthan" },
    { value: "09", label: "09 · Uttar Pradesh" }, { value: "10", label: "10 · Bihar" },
    { value: "21", label: "21 · Odisha" }, { value: "22", label: "22 · Chhattisgarh" },
    { value: "23", label: "23 · Madhya Pradesh" }, { value: "24", label: "24 · Gujarat" },
    { value: "27", label: "27 · Maharashtra" }, { value: "29", label: "29 · Karnataka" },
    { value: "32", label: "32 · Kerala" }, { value: "33", label: "33 · Tamil Nadu" },
    { value: "34", label: "34 · Puducherry" }, { value: "36", label: "36 · Telangana" },
    { value: "37", label: "37 · Andhra Pradesh" }, { value: "97", label: "97 · Other Territory" },
  ]) },
];

export const ACCOUNT_TYPES = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"];

// Groups drive report placement: "Direct" groups form the trading account (gross profit).
export const ACCOUNT_GROUPS = {
  ASSET: ["Cash-in-hand", "Bank Accounts", "Sundry Debtors", "Duties & Taxes (Input)", "Loans & Advances (Asset)", "Deposits (Asset)", "Fixed Assets", "Investments", "Current Assets"],
  LIABILITY: ["Sundry Creditors", "Duties & Taxes", "Provisions", "Loans (Liability)", "Secured Loans", "Unsecured Loans", "Current Liabilities"],
  EQUITY: ["Capital Account", "Reserves & Surplus"],
  INCOME: ["Sales Accounts", "Direct Incomes", "Indirect Incomes"],
  EXPENSE: ["Purchase Accounts", "Direct Expenses", "Indirect Expenses"],
};

export const VOUCHER_TYPES = ["JOURNAL", "CONTRA", "PAYMENT", "RECEIPT", "EXPENSE", "OPENING", "SALES", "SALES_RETURN", "PURCHASE", "PURCHASE_RETURN"];

/** Today's date as YYYY-MM-DD in the local timezone (toISOString() gives UTC, which is a day behind in IST before 5:30 AM). */
export function localToday(d = new Date()) {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function gstSplit(fromState, toState, taxable, rate) {
  const amount = Number(taxable);
  const r = Number(rate);
  const tax = Math.round(((amount * r) / 100) * 100) / 100;
  const intra = fromState && toState && fromState === toState;
  if (intra) {
    const half = Math.round((tax / 2) * 100) / 100;
    return { cgst: half, sgst: tax - half, igst: 0, intra: true };
  }
  return { cgst: 0, sgst: 0, igst: tax, intra: false };
}

export function formatInr(value) {
  const n = Number(value || 0);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(n);
}

export function formatIndianDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export function currentIndianFy(date = new Date()) {
  const d = new Date(date);
  const year = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  const start = new Date(Date.UTC(year, 3, 1));
  const end = new Date(Date.UTC(year + 1, 2, 31));
  const code = `${year}-${String(year + 1).slice(-2)}`;
  return { code, start, end };
}

/** Stock tracking modes for products. */
export const TRACKING_MODES = { NONE: "No batch / serial", BATCH: "Batch (lot) numbers", SERIAL: "Serial number per unit" };

/** Days before expiry at which a batch is flagged "expiring soon". */
export const EXPIRY_WARN_DAYS = 30;

// ------------------------------------------------------------------ Indian identifiers (validation)
const GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** GSTIN check character (15th) per the GSTN checksum algorithm (mod 36, weights 1,2,1,2…). */
export function gstinCheckChar(first14) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = GST_CHARS.indexOf(first14[i]);
    if (v < 0) return null;
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return GST_CHARS[(36 - (sum % 36)) % 36];
}

/** Valid state code (01–38, 97, 99) + PAN + entity no. + "Z" + correct check digit. */
export function isValidGstin(g) {
  const s = String(g || "").toUpperCase().trim();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s)) return false;
  const st = Number(s.slice(0, 2));
  if (!((st >= 1 && st <= 38) || st === 97 || st === 99)) return false;
  return gstinCheckChar(s.slice(0, 14)) === s[14];
}

/** Why a GSTIN is invalid, or null. */
export function gstinProblem(g) {
  const s = String(g || "").toUpperCase().trim();
  if (!s) return null;
  if (s.length !== 15) return "GSTIN must be 15 characters";
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s)) return "GSTIN format is 2-digit state code + 10-character PAN + entity number + Z + check digit";
  if (!isValidGstin(s)) return `GSTIN check digit is wrong (expected ${gstinCheckChar(s.slice(0, 14))} at the end) — please re-check the number`;
  return null;
}

/** PAN: 5 letters, 4 digits, 1 letter; 4th letter = holder type. */
export const PAN_HOLDER_TYPES = { P: "Individual", C: "Company", H: "HUF", F: "Firm / LLP", A: "AOP", T: "Trust", B: "BOI", L: "Local authority", J: "Artificial juridical person", G: "Government" };
export const isValidPan = (p) => /^[A-Z]{3}[PCHFATBLJG][A-Z]\d{4}[A-Z]$/.test(String(p || "").toUpperCase().trim());
export const isValidTan = (t) => /^[A-Z]{4}\d{5}[A-Z]$/.test(String(t || "").toUpperCase().trim());
export const isValidIfsc = (c) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(c || "").toUpperCase().trim());
export const isValidPincode = (p) => /^[1-9]\d{5}$/.test(String(p || "").trim());

/** Indian phone: 10-digit mobile (starts 6–9) or STD landline (0 + 10 digits), with optional +91. */
export function normalizeIndianPhone(v) {
  const raw = String(v || "").trim();
  if (!raw) return null;
  let d = raw.replace(/[\s\-().]/g, "");
  if (d.startsWith("+91")) d = d.slice(3);
  else if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (/^[6-9]\d{9}$/.test(d)) return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
  if (/^0\d{10}$/.test(d)) {
    // Landline = 0 + STD code (2–4 digits) + number. Keep the split the user typed ("04344-273333");
    // otherwise split only the 2-digit metro codes we can be sure of, and leave others unsplit.
    const typed = /^(?:\+91[\s-]*)?(0\d{2,4})[\s-]+([\d\s-]{6,8})$/.exec(raw);
    if (typed && (typed[1] + typed[2].replace(/\D/g, "")).length === 11) return `${typed[1]}-${typed[2].replace(/\D/g, "")}`;
    if (/^0(11|20|22|33|40|44|79|80)/.test(d)) return `${d.slice(0, 3)}-${d.slice(3)}`;
    return d;
  }
  return null;
}

/** GST Unique Quantity Codes (UQC) used on invoices and GSTR-1 HSN summary. */
export const GST_UQC = {
  BAG: "Bags", BAL: "Bale", BDL: "Bundles", BKL: "Buckles", BOU: "Billion of units", BOX: "Box", BTL: "Bottles", BUN: "Bunches",
  CAN: "Cans", CBM: "Cubic meters", CCM: "Cubic centimeters", CMS: "Centimeters", CTN: "Cartons", DOZ: "Dozens", DRM: "Drums",
  GGK: "Great gross", GMS: "Grammes", GRS: "Gross", GYD: "Gross yards", KGS: "Kilograms", KLR: "Kilolitre", KME: "Kilometre",
  LTR: "Litres", MLT: "Millilitre", MTR: "Meters", MTS: "Metric ton", NOS: "Numbers", OTH: "Others", PAC: "Packs", PCS: "Pieces",
  PRS: "Pairs", QTL: "Quintal", ROL: "Rolls", SET: "Sets", SQF: "Square feet", SQM: "Square meters", SQY: "Square yards",
  TBS: "Tablets", TGM: "Ten gross", THD: "Thousands", TON: "Tonnes", TUB: "Tubes", UGS: "US gallons", UNT: "Units", YDS: "Yards",
};

// ------------------------------------------------------------------ QC templates (dynamic quality forms)
/**
 * Deduction methods for a QC parameter reading outside its acceptable range ("excess" = how far outside):
 *  WEIGHT    — weight cut: deducted qty = qty × excess × factor / 100   (moisture 12% vs max 10% at 1:1 → 2% of weight)
 *  VALUE_PCT — price cut:  deducted ₹  = value × excess × factor / 100  (0.5:1 → 1% excess = 0.5% of value)
 *  RATE      — flat claim: deducted ₹  = qty × excess × factor          (₹ per unit of qty per 1 unit of excess)
 *  NONE      — out of range is only flagged
 */
export const QC_DEDUCT_METHODS = {
  NONE: "No deduction (flag only)",
  WEIGHT: "Weight cut — % of quantity per unit excess",
  VALUE_PCT: "Price cut — % of value per unit excess",
  RATE: "Flat claim — ₹ per unit qty per unit excess",
};
export const QC_PARAM_KINDS = { NUMBER: "Measured value", PASS_FAIL: "Pass / fail", TEXT: "Text note" };

const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));

/** Evaluates one reading. ctx: { qty, rate } of the received lot. */
export function evaluateQcReading(param, value, ctx = {}) {
  const qty = Number(ctx.qty || 0);
  const rate = Number(ctx.rate || 0);
  const out = { result: "OK", excess: 0, dedQty: 0, dedAmt: 0, message: "" };
  if (param.kind === "TEXT") return out;
  if (param.kind === "PASS_FAIL") {
    if (!value) return { ...out, result: param.mandatory === false ? "OK" : "MISSING" };
    return value === "FAIL" ? { ...out, result: "REJECT", message: "Failed" } : out;
  }
  const v = num(value);
  if (v === null || Number.isNaN(v)) return { ...out, result: param.mandatory === false ? "OK" : "MISSING" };
  const min = num(param.minValue), max = num(param.maxValue);
  const rb = num(param.rejectBelow), ra = num(param.rejectAbove);
  if (ra !== null && v > ra) return { ...out, result: "REJECT", message: `Above rejection limit ${ra}` };
  if (rb !== null && v < rb) return { ...out, result: "REJECT", message: `Below rejection limit ${rb}` };
  const excess = max !== null && v > max ? v - max : min !== null && v < min ? min - v : 0;
  if (excess <= 0) return out;
  const e = Math.round(excess * 10000) / 10000;
  const f = Number(param.deductFactor ?? 1);
  const res = { ...out, excess: e };
  if (param.deductMethod === "WEIGHT") res.dedQty = Math.round(((qty * e * f) / 100) * 1000) / 1000;
  else if (param.deductMethod === "VALUE_PCT") res.dedAmt = Math.round(((qty * rate * e * f) / 100) * 100) / 100;
  else if (param.deductMethod === "RATE") res.dedAmt = Math.round(qty * e * f * 100) / 100;
  res.result = param.deductMethod && param.deductMethod !== "NONE" ? "DEDUCT" : "OUT";
  res.message = `${e}${param.unit ? ` ${param.unit}` : ""} ${max !== null && v > max ? "above" : "below"} limit`;
  return res;
}

/** Evaluates a whole form: totals and the worst result. readings: { [paramId]: value } */
export function evaluateQcForm(params, readings, ctx = {}) {
  const rows = params.map((p) => ({ param: p, value: readings[p.id] ?? "", ...evaluateQcReading(p, readings[p.id], ctx) }));
  const dedQty = Math.round(rows.reduce((s, r) => s + r.dedQty, 0) * 1000) / 1000;
  const weightValue = Math.round(dedQty * Number(ctx.rate || 0) * 100) / 100;
  const dedAmt = Math.round(rows.reduce((s, r) => s + r.dedAmt, 0) * 100) / 100;
  return {
    rows,
    dedQty,
    dedAmt,
    totalDeduction: Math.round((weightValue + dedAmt) * 100) / 100,
    weightValue,
    reject: rows.some((r) => r.result === "REJECT"),
    missing: rows.filter((r) => r.result === "MISSING").map((r) => r.param.name),
  };
}
