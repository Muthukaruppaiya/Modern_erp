export const PRODUCT_CORE = [
  "sku", "name", "barcode", "hsnSac", "type", "categoryId", "uomId", "taxRateId",
  "purchasePrice", "salePrice", "reorderLevel", "isActive",
];

export const PRODUCT_SECTIONS = [
  {
    title: "Identity",
    fields: [
      { key: "sku", label: "SKU", placeholder: "Leave blank to auto (SKU-00001)" },
      { key: "name", label: "Name", required: true },
      { key: "printName", label: "Print name" },
      { key: "barcode", label: "Barcode" },
      { key: "ean", label: "EAN" },
      { key: "upc", label: "UPC" },
      { key: "isbn", label: "ISBN" },
      { key: "brand", label: "Brand", type: "lookup", lookup: "BRAND" },
      { key: "model", label: "Model" },
      { key: "variant", label: "Variant" },
      { key: "color", label: "Colour", type: "lookup", lookup: "COLOUR" },
      { key: "size", label: "Size", type: "lookup", lookup: "SIZE" },
      { key: "type", label: "Type", type: "lookup", lookup: "PRODUCT_TYPE" },
      { key: "categoryId", label: "Category", type: "category" },
      { key: "uomId", label: "UOM", type: "uom", required: true },
      { key: "itemGroup", label: "Item group", type: "lookup", lookup: "ITEM_GROUP" },
    ],
  },
  {
    title: "GST & compliance",
    fields: [
      { key: "hsnSac", label: "HSN / SAC" },
      { key: "taxRateId", label: "GST slab", type: "tax", required: true },
      { key: "gstExempt", label: "GST exempt", type: "lookup", lookup: "YES_NO" },
      { key: "cessRate", label: "Cess %" },
      { key: "cessAmount", label: "Cess ₹" },
      { key: "originCountry", label: "Country of origin", type: "lookup", lookup: "COUNTRY" },
      { key: "manufacturer", label: "Manufacturer" },
      { key: "packedBy", label: "Packed by" },
      { key: "importer", label: "Importer" },
      { key: "fssai", label: "FSSAI" },
      { key: "drugLicense", label: "Drug licence" },
      { key: "bis", label: "BIS / ISI" },
    ],
  },
  {
    title: "Pricing",
    fields: [
      { key: "purchasePrice", label: "Purchase ₹", type: "number" },
      { key: "salePrice", label: "Sale ₹", type: "number" },
      { key: "mrp", label: "MRP ₹" },
      { key: "wholesalePrice", label: "Wholesale ₹" },
      { key: "minPrice", label: "Min selling ₹" },
      { key: "maxDiscountPct", label: "Max discount %" },
      { key: "landingCost", label: "Landing cost ₹" },
      { key: "freightCost", label: "Freight ₹" },
      { key: "packingCost", label: "Packing ₹" },
      { key: "marginPct", label: "Target margin %" },
    ],
  },
  {
    title: "Stock & planning",
    fields: [
      { key: "reorderLevel", label: "Reorder level", type: "number" },
      { key: "minQty", label: "Min qty" },
      { key: "maxQty", label: "Max qty" },
      { key: "safetyStock", label: "Safety stock" },
      { key: "leadTimeDays", label: "Lead time (days)" },
      { key: "shelfLifeDays", label: "Shelf life (days)" },
      { key: "batchTracked", label: "Batch tracked", type: "lookup", lookup: "YES_NO" },
      { key: "serialTracked", label: "Serial tracked", type: "lookup", lookup: "YES_NO" },
      { key: "expiryRequired", label: "Expiry required", type: "lookup", lookup: "YES_NO" },
      { key: "defaultWarehouse", label: "Default warehouse", type: "warehouse" },
    ],
  },
  {
    title: "Physical",
    fields: [
      { key: "lengthCm", label: "Length cm" },
      { key: "widthCm", label: "Width cm" },
      { key: "heightCm", label: "Height cm" },
      { key: "weightKg", label: "Weight kg" },
      { key: "netWeight", label: "Net weight" },
      { key: "grossWeight", label: "Gross weight" },
      { key: "volumeCbm", label: "Volume CBM" },
      { key: "innerPack", label: "Inner pack qty" },
      { key: "outerPack", label: "Outer pack qty" },
      { key: "cartonQty", label: "Carton qty" },
    ],
  },
  {
    title: "Sales & web",
    fields: [
      { key: "salesAccount", label: "Sales account" },
      { key: "purchaseAccount", label: "Purchase account" },
      { key: "tags", label: "Tags" },
      { key: "keywords", label: "Keywords" },
      { key: "warrantyMonths", label: "Warranty months" },
      { key: "returnDays", label: "Return window days" },
      { key: "isActive", label: "Active", type: "lookup", lookup: "ACTIVE_FLAG" },
      { key: "published", label: "Published", type: "lookup", lookup: "YES_NO" },
      { key: "webDescription", label: "Web description", type: "textarea", span: true },
      { key: "internalNotes", label: "Internal notes", type: "textarea", span: true },
    ],
  },
];

export const PARTY_CORE = [
  "code", "name", "gstin", "pan", "stateCode", "address", "city", "pincode", "phone", "email", "paymentTermsDays",
];

export const PARTY_SECTIONS = [
  {
    title: "Legal",
    fields: [
      { key: "code", label: "Party number", placeholder: "Leave blank to auto (CUS/SUP)" },
      { key: "name", label: "Display name", required: true },
      { key: "legalName", label: "Legal name" },
      { key: "tradeName", label: "Trade name" },
      { key: "gstin", label: "GSTIN" },
      { key: "pan", label: "PAN" },
      { key: "tan", label: "TAN" },
      { key: "cin", label: "CIN" },
      { key: "msme", label: "MSME / Udyam" },
      { key: "iec", label: "IEC" },
      { key: "lut", label: "LUT / Bond" },
    ],
  },
  {
    title: "Tax & place",
    fields: [
      { key: "stateCode", label: "State", required: true, type: "lookup", lookup: "INDIAN_STATE" },
      { key: "stateName", label: "State name" },
      { key: "gstType", label: "GST type", type: "lookup", lookup: "GST_TYPE" },
      { key: "tcsApplicable", label: "TCS", type: "lookup", lookup: "YES_NO" },
      { key: "tdsApplicable", label: "TDS", type: "lookup", lookup: "YES_NO" },
      { key: "tdsSection", label: "TDS section", type: "lookup", lookup: "TDS_SECTION" },
      { key: "creditLimit", label: "Credit limit ₹" },
      { key: "paymentTermsDays", label: "Payment terms days", type: "number" },
      { key: "priceList", label: "Price list", type: "lookup", lookup: "PRICE_LIST" },
      { key: "currency", label: "Currency", type: "lookup", lookup: "CURRENCY" },
    ],
  },
  {
    title: "Billing address",
    fields: [
      { key: "address", label: "Address line 1" },
      { key: "address2", label: "Address line 2" },
      { key: "city", label: "City" },
      { key: "district", label: "District" },
      { key: "pincode", label: "Pincode" },
      { key: "country", label: "Country" },
      { key: "landmark", label: "Landmark" },
      { key: "zone", label: "Zone" },
    ],
  },
  {
    title: "Shipping",
    fields: [
      { key: "shipName", label: "Ship-to name" },
      { key: "shipAddress", label: "Ship address" },
      { key: "shipCity", label: "Ship city" },
      { key: "shipPincode", label: "Ship pincode" },
      { key: "shipState", label: "Ship state" },
      { key: "shipGstin", label: "Ship GSTIN" },
    ],
  },
  {
    title: "Contacts",
    fields: [
      { key: "phone", label: "Phone" },
      { key: "mobile", label: "Mobile" },
      { key: "whatsapp", label: "WhatsApp" },
      { key: "email", label: "Email" },
      { key: "altEmail", label: "Alt email" },
      { key: "website", label: "Website" },
      { key: "contactPerson", label: "Contact person" },
      { key: "contactDesignation", label: "Designation" },
      { key: "accountsEmail", label: "Accounts email" },
      { key: "salesEmail", label: "Sales email" },
    ],
  },
  {
    title: "Bank & logistics",
    fields: [
      { key: "bankName", label: "Bank name" },
      { key: "accountNo", label: "Account no." },
      { key: "ifsc", label: "IFSC" },
      { key: "branchName", label: "Bank branch" },
      { key: "upi", label: "UPI ID" },
      { key: "transporter", label: "Preferred transporter" },
      { key: "route", label: "Delivery route" },
      { key: "notes", label: "Notes", type: "textarea", span: true },
    ],
  },
];

export const DOC_SECTIONS = [
  {
    title: "Document header",
    fields: [
      { key: "placeOfSupply", label: "Place of supply" },
      { key: "reverseCharge", label: "Reverse charge", type: "lookup", lookup: "YES_NO" },
      { key: "invoiceType", label: "Invoice type", type: "lookup", lookup: "INVOICE_TYPE" },
      { key: "referenceNo", label: "Party reference" },
      { key: "poNumber", label: "PO number" },
      { key: "poDate", label: "PO date", type: "date" },
      { key: "dueDate", label: "Due date", type: "date" },
      { key: "salesman", label: "Salesman / buyer" },
      { key: "costCenter", label: "Cost centre", type: "lookup", lookup: "COST_CENTRE" },
      { key: "project", label: "Project", type: "lookup", lookup: "PROJECT" },
    ],
  },
  {
    title: "E-way & transport",
    fields: [
      { key: "transporterName", label: "Transporter" },
      { key: "transporterId", label: "Transporter ID" },
      { key: "lrNumber", label: "LR / GR number" },
      { key: "vehicleNo", label: "Vehicle no." },
      { key: "vehicleType", label: "Vehicle type", type: "lookup", lookup: "VEHICLE_TYPE" },
      { key: "distanceKm", label: "Distance km" },
      { key: "ewayBillNo", label: "E-way bill no." },
      { key: "dispatchFrom", label: "Dispatch from" },
      { key: "shipTo", label: "Ship to" },
      { key: "modeOfTransport", label: "Mode", type: "lookup", lookup: "TRANSPORT_MODE" },
    ],
  },
  {
    title: "GST extra",
    fields: [
      { key: "itc", label: "ITC eligible", type: "lookup", lookup: "YES_NO" },
      { key: "exportType", label: "Export type", type: "lookup", lookup: "EXPORT_TYPE" },
      { key: "portCode", label: "Port code" },
      { key: "shippingBill", label: "Shipping bill" },
      { key: "lutBond", label: "LUT / Bond" },
      { key: "tcsPct", label: "TCS %" },
      { key: "tdsPct", label: "TDS %" },
      { key: "roundOff", label: "Round off" },
      { key: "otherCharges", label: "Other charges ₹" },
      { key: "freight", label: "Freight ₹" },
    ],
  },
  {
    title: "Bank & terms",
    fields: [
      { key: "paymentTerms", label: "Payment terms", type: "lookup", lookup: "PAYMENT_TERMS" },
      { key: "advancePaid", label: "Advance paid ₹" },
      { key: "bankName", label: "Bank" },
      { key: "ifsc", label: "IFSC" },
      { key: "accountNo", label: "Account no." },
      { key: "upi", label: "UPI" },
      { key: "narration", label: "Narration" },
      { key: "internalRef", label: "Internal ref" },
      { key: "approvedBy", label: "Approved by" },
      { key: "checkedBy", label: "Checked by" },
    ],
  },
  {
    title: "Delivery & extra",
    fields: [
      { key: "deliveryDate", label: "Delivery date", type: "date" },
      { key: "deliveryNote", label: "Delivery note" },
      { key: "packingList", label: "Packing list" },
      { key: "marka", label: "Marka / lot" },
      { key: "noOfPackages", label: "No. of packages" },
      { key: "grossWeight", label: "Gross weight" },
      { key: "netWeight", label: "Net weight" },
      { key: "incoterm", label: "Incoterm", type: "lookup", lookup: "INCOTERM" },
      { key: "jurisdiction", label: "Jurisdiction" },
      { key: "remarks", label: "Remarks", type: "textarea", span: true },
    ],
  },
];

export const USER_SECTIONS = [
  {
    title: "Login",
    fields: [
      { key: "name", label: "Full name", required: true },
      { key: "email", label: "Email", required: true },
      { key: "password", label: "Password", type: "password", required: true },
      { key: "phone", label: "Phone" },
      { key: "roleId", label: "Role", type: "role", required: true },
      { key: "employeeCode", label: "Employee code" },
      { key: "designation", label: "Designation", type: "lookup", lookup: "DESIGNATION" },
      { key: "department", label: "Department", type: "lookup", lookup: "DEPARTMENT" },
      { key: "branch", label: "Branch", type: "branch" },
      { key: "reportingTo", label: "Reporting to" },
    ],
  },
  {
    title: "HR profile",
    fields: [
      { key: "dob", label: "Date of birth", type: "date" },
      { key: "joinDate", label: "Join date", type: "date" },
      { key: "gender", label: "Gender", type: "lookup", lookup: "GENDER" },
      { key: "bloodGroup", label: "Blood group", type: "lookup", lookup: "BLOOD_GROUP" },
      { key: "aadhaar", label: "Aadhaar" },
      { key: "pan", label: "PAN" },
      { key: "uan", label: "UAN" },
      { key: "esi", label: "ESI" },
      { key: "pf", label: "PF" },
      { key: "emergencyName", label: "Emergency contact" },
      { key: "emergencyPhone", label: "Emergency phone" },
      { key: "address", label: "Address", type: "textarea", span: true },
    ],
  },
];

export function splitCoreExtra(form, coreKeys) {
  const core = {};
  const extra = {};
  Object.entries(form).forEach(([k, v]) => {
    if (coreKeys.includes(k)) core[k] = v;
    else extra[k] = v;
  });
  return { core, extra };
}

export function flattenSections(sections, extras = {}) {
  const out = { ...extras };
  sections.forEach((s) => s.fields.forEach((f) => {
    if (out[f.key] === undefined) out[f.key] = f.type === "number" ? 0 : "";
  }));
  return out;
}

export function parseDocNotes(notes) {
  if (!notes) return { memo: "", extra: {} };
  try {
    const j = JSON.parse(notes);
    if (j && typeof j === "object" && (j.extra || j.memo != null)) return { memo: j.memo || "", extra: j.extra || {} };
  } catch { /* plain notes */ }
  return { memo: notes, extra: {} };
}
