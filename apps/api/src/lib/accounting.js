import { DOC_TYPES, round2 } from "@erp/shared";
import { AppError } from "./errors.js";
import { nextDocumentNumber } from "./numbering.js";

/**
 * Default Indian chart of accounts (Tally-style groups). Accounts with a systemKey are used by
 * automatic postings and cannot be deleted or re-typed.
 */
export const DEFAULT_ACCOUNTS = [
  // Assets
  { code: "1100", name: "Cash in hand", type: "ASSET", group: "Cash-in-hand", systemKey: "CASH", isCash: true },
  { code: "1200", name: "Bank account", type: "ASSET", group: "Bank Accounts", systemKey: "BANK", isBank: true },
  { code: "1300", name: "Sundry debtors", type: "ASSET", group: "Sundry Debtors", systemKey: "AR" },
  { code: "1410", name: "Input CGST", type: "ASSET", group: "Duties & Taxes (Input)", systemKey: "GST_IN_CGST" },
  { code: "1420", name: "Input SGST", type: "ASSET", group: "Duties & Taxes (Input)", systemKey: "GST_IN_SGST" },
  { code: "1430", name: "Input IGST", type: "ASSET", group: "Duties & Taxes (Input)", systemKey: "GST_IN_IGST" },
  { code: "1440", name: "TDS receivable", type: "ASSET", group: "Duties & Taxes (Input)", systemKey: "TDS_RECEIVABLE" },
  { code: "1450", name: "TCS receivable (paid to suppliers)", type: "ASSET", group: "Duties & Taxes (Input)", systemKey: "TCS_RECEIVABLE" },
  { code: "1500", name: "Advances to suppliers & staff", type: "ASSET", group: "Loans & Advances (Asset)", systemKey: "STAFF_ADVANCE" },
  { code: "1600", name: "Security deposits", type: "ASSET", group: "Deposits (Asset)" },
  { code: "1700", name: "Furniture & fixtures", type: "ASSET", group: "Fixed Assets" },
  { code: "1710", name: "Plant & machinery", type: "ASSET", group: "Fixed Assets" },
  { code: "1720", name: "Computers & equipment", type: "ASSET", group: "Fixed Assets" },
  { code: "1730", name: "Vehicles", type: "ASSET", group: "Fixed Assets" },
  // Liabilities
  { code: "2100", name: "Sundry creditors", type: "LIABILITY", group: "Sundry Creditors", systemKey: "AP" },
  { code: "2210", name: "Output CGST", type: "LIABILITY", group: "Duties & Taxes", systemKey: "GST_OUT_CGST" },
  { code: "2220", name: "Output SGST", type: "LIABILITY", group: "Duties & Taxes", systemKey: "GST_OUT_SGST" },
  { code: "2230", name: "Output IGST", type: "LIABILITY", group: "Duties & Taxes", systemKey: "GST_OUT_IGST" },
  { code: "2300", name: "TDS payable", type: "LIABILITY", group: "Duties & Taxes", systemKey: "TDS_PAYABLE" },
  { code: "2305", name: "TCS payable (collected on sales)", type: "LIABILITY", group: "Duties & Taxes", systemKey: "TCS_PAYABLE" },
  { code: "2310", name: "PF payable", type: "LIABILITY", group: "Duties & Taxes", systemKey: "PF_PAYABLE" },
  { code: "2320", name: "ESI payable", type: "LIABILITY", group: "Duties & Taxes", systemKey: "ESI_PAYABLE" },
  { code: "2330", name: "Professional tax payable", type: "LIABILITY", group: "Duties & Taxes", systemKey: "PT_PAYABLE" },
  { code: "2400", name: "Salary payable", type: "LIABILITY", group: "Provisions", systemKey: "SALARY_PAYABLE" },
  { code: "2410", name: "Expenses payable", type: "LIABILITY", group: "Provisions" },
  { code: "2500", name: "Unsecured loans", type: "LIABILITY", group: "Unsecured Loans" },
  { code: "2600", name: "Bank loans", type: "LIABILITY", group: "Secured Loans" },
  // Equity
  { code: "3100", name: "Capital account", type: "EQUITY", group: "Capital Account", systemKey: "CAPITAL" },
  { code: "3150", name: "Drawings", type: "EQUITY", group: "Capital Account" },
  { code: "3200", name: "Reserves & surplus", type: "EQUITY", group: "Reserves & Surplus", systemKey: "RETAINED" },
  { code: "3300", name: "Opening balance difference", type: "EQUITY", group: "Capital Account", systemKey: "OPENING_DIFF" },
  // Income
  { code: "4100", name: "Sales", type: "INCOME", group: "Sales Accounts", systemKey: "SALES" },
  { code: "4150", name: "Sales returns", type: "INCOME", group: "Sales Accounts", systemKey: "SALES_RETURN" },
  { code: "4200", name: "Service income", type: "INCOME", group: "Direct Incomes" },
  { code: "4300", name: "Discount received", type: "INCOME", group: "Indirect Incomes" },
  { code: "4400", name: "Interest received", type: "INCOME", group: "Indirect Incomes" },
  { code: "4500", name: "Other income", type: "INCOME", group: "Indirect Incomes", systemKey: "OTHER_INCOME" },
  // Expenses
  { code: "5100", name: "Purchases", type: "EXPENSE", group: "Purchase Accounts", systemKey: "PURCHASE" },
  { code: "5150", name: "Purchase returns", type: "EXPENSE", group: "Purchase Accounts", systemKey: "PURCHASE_RETURN" },
  { code: "5200", name: "Freight inward", type: "EXPENSE", group: "Direct Expenses" },
  { code: "5300", name: "Wages", type: "EXPENSE", group: "Direct Expenses" },
  { code: "6100", name: "Salaries", type: "EXPENSE", group: "Indirect Expenses", systemKey: "SALARIES" },
  { code: "6110", name: "Employer PF & ESI contribution", type: "EXPENSE", group: "Indirect Expenses", systemKey: "EMPLOYER_CONTRIB" },
  { code: "6200", name: "Rent", type: "EXPENSE", group: "Indirect Expenses" },
  { code: "6300", name: "Electricity", type: "EXPENSE", group: "Indirect Expenses" },
  { code: "6400", name: "Telephone & internet", type: "EXPENSE", group: "Indirect Expenses" },
  { code: "6500", name: "Printing & stationery", type: "EXPENSE", group: "Indirect Expenses" },
  { code: "6600", name: "Bank charges", type: "EXPENSE", group: "Indirect Expenses" },
  { code: "6700", name: "Travel & conveyance", type: "EXPENSE", group: "Indirect Expenses" },
  { code: "6800", name: "Repairs & maintenance", type: "EXPENSE", group: "Indirect Expenses" },
  { code: "6900", name: "Discount allowed", type: "EXPENSE", group: "Indirect Expenses" },
  { code: "6950", name: "Professional fees", type: "EXPENSE", group: "Indirect Expenses" },
  { code: "6960", name: "Interest paid", type: "EXPENSE", group: "Indirect Expenses" },
  { code: "6970", name: "Depreciation", type: "EXPENSE", group: "Indirect Expenses" },
  { code: "6980", name: "Miscellaneous expenses", type: "EXPENSE", group: "Indirect Expenses" },
  { code: "6990", name: "Round off", type: "EXPENSE", group: "Indirect Expenses", systemKey: "ROUND_OFF" },
];

/** Creates any missing default accounts. Safe to call repeatedly. */
export async function ensureAccounts(db, companyId) {
  let existing = await db.account.findMany({
    where: { companyId },
    select: { id: true, code: true, systemKey: true },
  });
  // A newer system account may already exist as a plain account with the same default code
  // (e.g. "6100 Salaries" before payroll existed): adopt it instead of creating a duplicate.
  const keysNow = new Set(existing.map((a) => a.systemKey).filter(Boolean));
  for (const def of DEFAULT_ACCOUNTS) {
    if (!def.systemKey || keysNow.has(def.systemKey)) continue;
    const plain = existing.find((a) => a.code === def.code && !a.systemKey);
    if (plain) {
      await db.account.update({ where: { id: plain.id }, data: { systemKey: def.systemKey } });
      plain.systemKey = def.systemKey;
      keysNow.add(def.systemKey);
    }
  }
  const codes = new Set(existing.map((a) => a.code));
  const keys = new Set(existing.map((a) => a.systemKey).filter(Boolean));
  const missing = DEFAULT_ACCOUNTS.filter((a) =>
    a.systemKey ? !keys.has(a.systemKey) : !codes.has(a.code)
  ).map((a) => ({
    ...a,
    // If a user took the default code for their own account, park the system account on a free code.
    code: codes.has(a.code) ? `${a.code}-SYS` : a.code,
    companyId,
  }));
  if (missing.length) {
    await db.account.createMany({ data: missing, skipDuplicates: true });
  }
}

export async function systemAccounts(tx, companyId) {
  let rows = await tx.account.findMany({ where: { companyId, systemKey: { not: null } } });
  if (rows.length < DEFAULT_ACCOUNTS.filter((a) => a.systemKey).length) {
    await ensureAccounts(tx, companyId);
    rows = await tx.account.findMany({ where: { companyId, systemKey: { not: null } } });
  }
  return Object.fromEntries(rows.map((a) => [a.systemKey, a.id]));
}

/**
 * Posts a balanced journal entry. Lines: { accountId, partyId?, debit?, credit?, narration? }.
 * Throws 400 if debits and credits differ.
 */
export async function postJournal(tx, {
  companyId,
  date,
  voucherType = "JOURNAL",
  refType = null,
  refId = null,
  refNumber = null,
  narration = null,
  lines,
  createdById = null,
  reversalOfId = null,
  branchId = null,
}) {
  const clean = lines
    .map((l) => ({
      accountId: l.accountId,
      partyId: l.partyId || null,
      debit: round2(l.debit || 0),
      credit: round2(l.credit || 0),
      narration: l.narration || null,
      costCentreId: l.costCentreId || null,
    }))
    .filter((l) => l.debit !== 0 || l.credit !== 0);
  for (const l of clean) {
    if (!l.accountId) throw new AppError(400, "INVALID", "Every journal line needs an account");
    if (l.debit < 0 || l.credit < 0) throw new AppError(400, "INVALID", "Amounts cannot be negative");
    if (l.debit > 0 && l.credit > 0) {
      throw new AppError(400, "INVALID", "A line can have either a debit or a credit, not both");
    }
  }
  if (clean.length < 2) throw new AppError(400, "INVALID", "A journal needs at least two lines");
  const totalDebit = round2(clean.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(clean.reduce((s, l) => s + l.credit, 0));
  if (Math.abs(totalDebit - totalCredit) >= 0.005) {
    throw new AppError(400, "UNBALANCED", `Debits (${totalDebit}) and credits (${totalCredit}) must be equal`);
  }
  const number = await nextDocumentNumber(tx, { companyId, docType: DOC_TYPES.JOURNAL });
  return tx.journalEntry.create({
    data: {
      companyId,
      number,
      date: new Date(date),
      voucherType,
      refType,
      refId,
      refNumber,
      narration,
      totalDebit,
      totalCredit,
      createdById,
      branchId: branchId || null,
      isReversal: Boolean(reversalOfId),
      reversalOfId,
      lines: { create: clean.map((l) => ({ ...l, companyId })) },
    },
    include: { lines: true },
  });
}

/** Creates a mirror entry (debits ⇄ credits) for one journal entry. */
export async function reverseEntry(tx, entry, { date = new Date(), narration, createdById } = {}) {
  const full = entry.lines ? entry : await tx.journalEntry.findUnique({ where: { id: entry.id }, include: { lines: true } });
  if (full.isReversal) throw new AppError(400, "INVALID", "A reversal entry cannot itself be reversed");
  const already = await tx.journalEntry.findFirst({ where: { reversalOfId: full.id } });
  if (already) throw new AppError(400, "INVALID", `Already reversed by ${already.number}`);
  return postJournal(tx, {
    companyId: full.companyId,
    date,
    voucherType: full.voucherType,
    refType: full.refType,
    refId: full.refId,
    refNumber: full.refNumber,
    narration: narration || `Reversal of ${full.number}${full.narration ? ` — ${full.narration}` : ""}`,
    createdById,
    reversalOfId: full.id,
    branchId: full.branchId,
    lines: full.lines.map((l) => ({
      accountId: l.accountId,
      partyId: l.partyId,
      costCentreId: l.costCentreId,
      debit: Number(l.credit),
      credit: Number(l.debit),
      narration: l.narration,
    })),
  });
}

/** Reverses every live (un-reversed) entry posted for a source document. */
export async function reverseEntriesFor(tx, { companyId, refType, refId, narration }) {
  const entries = await tx.journalEntry.findMany({
    where: { companyId, refType, refId, isReversal: false, reversedBy: { is: null } },
    include: { lines: true },
  });
  for (const e of entries) {
    await reverseEntry(tx, e, { narration: narration || `Cancellation of ${e.refNumber || e.number}` });
  }
  return entries.length;
}

/** Adds a round-off line when sub-rupee rounding leaves the entry out of balance. */
function withRoundOff(lines, roundOffId) {
  const dr = round2(lines.reduce((s, l) => s + (l.debit || 0), 0));
  const cr = round2(lines.reduce((s, l) => s + (l.credit || 0), 0));
  const diff = round2(dr - cr);
  if (diff === 0 || Math.abs(diff) >= 1) return lines;
  return [...lines, diff > 0 ? { accountId: roundOffId, credit: diff } : { accountId: roundOffId, debit: -diff }];
}

export const POSTED_DOC_TYPES = new Set([
  DOC_TYPES.SALES_INVOICE,
  DOC_TYPES.SALES_RETURN,
  DOC_TYPES.PURCHASE_INVOICE,
  DOC_TYPES.PURCHASE_RETURN,
]);

const VOUCHER_FOR = {
  SALES_INVOICE: "SALES",
  SALES_RETURN: "SALES_RETURN",
  PURCHASE_INVOICE: "PURCHASE",
  PURCHASE_RETURN: "PURCHASE_RETURN",
};

/** Builds and posts the GST-aware journal for a confirmed sales/purchase document. */
export async function postDocument(tx, { companyId, docType, doc, createdById }) {
  if (!POSTED_DOC_TYPES.has(docType)) return null;
  const a = await systemAccounts(tx, companyId);
  const subtotal = Number(doc.subtotal);
  const cgst = Number(doc.cgst);
  const sgst = Number(doc.sgst);
  const igst = Number(doc.igst);
  const total = Number(doc.grandTotal);
  const party = doc.partyId;
  const tds = Number(doc.tdsAmount || 0);
  const tcs = Number(doc.tcsAmount || 0);
  const cc = doc.costCentreId || null;
  let lines;
  if (docType === DOC_TYPES.SALES_INVOICE) {
    lines = [
      { accountId: a.AR, partyId: party, debit: total },
      { accountId: a.SALES, credit: subtotal, costCentreId: cc },
      { accountId: a.GST_OUT_CGST, credit: cgst },
      { accountId: a.GST_OUT_SGST, credit: sgst },
      { accountId: a.GST_OUT_IGST, credit: igst },
      { accountId: a.TCS_PAYABLE, credit: tcs, narration: "TCS collected" },
    ];
  } else if (docType === DOC_TYPES.SALES_RETURN) {
    lines = [
      { accountId: a.SALES_RETURN, debit: subtotal },
      { accountId: a.GST_OUT_CGST, debit: cgst },
      { accountId: a.GST_OUT_SGST, debit: sgst },
      { accountId: a.GST_OUT_IGST, debit: igst },
      { accountId: a.AR, partyId: party, credit: total },
    ];
  } else if (docType === DOC_TYPES.PURCHASE_INVOICE) {
    lines = [
      { accountId: a.PURCHASE, debit: subtotal, costCentreId: cc },
      { accountId: a.GST_IN_CGST, debit: cgst },
      { accountId: a.GST_IN_SGST, debit: sgst },
      { accountId: a.GST_IN_IGST, debit: igst },
      { accountId: a.TCS_RECEIVABLE, debit: tcs, narration: "TCS charged by supplier" },
      { accountId: a.AP, partyId: party, credit: total },
      // TDS deducted: the supplier is owed less, the government is owed the TDS.
      { accountId: a.AP, partyId: party, debit: tds, narration: "TDS deducted" },
      { accountId: a.TDS_PAYABLE, credit: tds, narration: "TDS deducted" },
    ];
  } else {
    lines = [
      { accountId: a.AP, partyId: party, debit: total },
      { accountId: a.PURCHASE_RETURN, credit: subtotal },
      { accountId: a.GST_IN_CGST, credit: cgst },
      { accountId: a.GST_IN_SGST, credit: sgst },
      { accountId: a.GST_IN_IGST, credit: igst },
    ];
  }
  // The ledger entry belongs to the branch of the document's warehouse.
  let branchId = null;
  if (doc.warehouseId) {
    const wh = await tx.warehouse.findUnique({ where: { id: doc.warehouseId }, select: { branchId: true } });
    branchId = wh?.branchId || null;
  }
  return postJournal(tx, {
    companyId,
    branchId,
    date: doc.date,
    voucherType: VOUCHER_FOR[docType],
    refType: docType,
    refId: doc.id,
    refNumber: doc.number,
    narration: `${VOUCHER_FOR[docType].replace("_", " ").toLowerCase()} ${doc.number}`,
    lines: withRoundOff(lines, a.ROUND_OFF),
    createdById,
  });
}

/** Cash/bank account for a payment: explicit choice, else CASH for cash payments and BANK otherwise. */
export async function resolvePaymentAccount(tx, companyId, accountId, method) {
  if (accountId) {
    const acc = await tx.account.findFirst({ where: { id: accountId, companyId, isActive: true } });
    if (!acc || !(acc.isCash || acc.isBank)) {
      throw new AppError(400, "INVALID", "Choose an active cash or bank account");
    }
    return acc.id;
  }
  const a = await systemAccounts(tx, companyId);
  return method === "CASH" ? a.CASH : a.BANK;
}

/** kind: "customer" (receipt) | "supplier" (payment). */
export async function postPayment(tx, { companyId, kind, payment, createdById }) {
  const a = await systemAccounts(tx, companyId);
  const amount = Number(payment.amount);
  const lines = kind === "customer"
    ? [
        { accountId: payment.accountId, debit: amount },
        { accountId: a.AR, partyId: payment.partyId, credit: amount },
      ]
    : [
        { accountId: a.AP, partyId: payment.partyId, debit: amount },
        { accountId: payment.accountId, credit: amount },
      ];
  return postJournal(tx, {
    companyId,
    date: payment.date,
    voucherType: kind === "customer" ? "RECEIPT" : "PAYMENT",
    refType: kind === "customer" ? DOC_TYPES.CUSTOMER_PAYMENT : DOC_TYPES.SUPPLIER_PAYMENT,
    refId: payment.id,
    refNumber: payment.number,
    narration: `${kind === "customer" ? "Receipt" : "Payment"} ${payment.number} · ${payment.method}${payment.reference ? ` · ${payment.reference}` : ""}`,
    lines,
    createdById,
  });
}
