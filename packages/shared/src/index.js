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
  "purchase.view",
  "purchase.manage",
  "sales.view",
  "sales.manage",
  "crm.view",
  "crm.manage",
  "production.view",
  "production.manage",
];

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
