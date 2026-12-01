import { z } from "zod";
import { ACCOUNT_GROUPS, ACCOUNT_TYPES, DOC_TYPES, round2 } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { assertOwned, dateString } from "../../lib/guards.js";
import { computeTds } from "../../lib/tds.js";
import {
  ensureAccounts,
  postDocument,
  postJournal,
  postPayment,
  resolvePaymentAccount,
  reverseEntry,
  systemAccounts,
} from "../../lib/accounting.js";
import {
  aging,
  balanceSheet,
  bankReconciliation,
  dayBook,
  gstSummary,
  ledger,
  profitAndLoss,
  trialBalance,
} from "./finance.reports.js";

const TX = { timeout: 30000, maxWait: 10000 };
const MANUAL_TYPES = ["JOURNAL", "CONTRA", "PAYMENT", "RECEIPT", "EXPENSE", "OPENING"];

const accountSchema = z.object({
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(1),
  type: z.enum(ACCOUNT_TYPES),
  group: z.string().trim().min(1),
  parentId: z.string().uuid().optional().nullable(),
  isBank: z.boolean().optional(),
  isCash: z.boolean().optional(),
  isActive: z.boolean().optional(),
  bankName: z.string().optional().nullable(),
  accountNo: z.string().optional().nullable(),
  ifsc: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

const journalSchema = z.object({
  date: dateString,
  voucherType: z.enum(MANUAL_TYPES).default("JOURNAL"),
  narration: z.string().optional(),
  branchId: z.string().uuid().optional().nullable(),
  lines: z.array(z.object({
    accountId: z.string().uuid(),
    partyId: z.string().uuid().optional().nullable(),
    costCentreId: z.string().uuid().optional().nullable(),
    debit: z.number().nonnegative().optional(),
    credit: z.number().nonnegative().optional(),
    narration: z.string().optional(),
  })).min(2),
});

const expenseSchema = z.object({
  date: dateString,
  expenseAccountId: z.string().uuid(),
  paidFromAccountId: z.string().uuid(),
  partyId: z.string().uuid().optional().nullable(),
  amount: z.number().positive(),
  gstRate: z.number().min(0).max(100).optional(),
  interState: z.boolean().optional(),
  reference: z.string().optional(),
  narration: z.string().optional(),
  branchId: z.string().uuid().optional().nullable(),
  costCentreId: z.string().uuid().optional().nullable(),
  tdsSectionId: z.string().uuid().optional().nullable(),
});

/** Branch / cost centre ids must belong to the company. */
async function checkDimensions(companyId, { branchId, costCentreIds = [] }) {
  if (branchId) await assertOwned(prisma, "branch", branchId, companyId, "Branch");
  const ids = [...new Set(costCentreIds.filter(Boolean))];
  if (ids.length) await assertOwned(prisma, "costCentre", ids, companyId, "Cost centre");
}

/** Validates lines' accounts/parties and the rules for AR/AP and contra vouchers. */
async function checkJournalLines(companyId, voucherType, lines) {
  const accountIds = [...new Set(lines.map((l) => l.accountId))];
  const accounts = await prisma.account.findMany({ where: { id: { in: accountIds }, companyId } });
  if (accounts.length !== accountIds.length) throw new AppError(400, "INVALID", "Account not found in this company");
  const byId = Object.fromEntries(accounts.map((a) => [a.id, a]));
  const partyIds = [...new Set(lines.map((l) => l.partyId).filter(Boolean))];
  if (partyIds.length) {
    const n = await prisma.party.count({ where: { id: { in: partyIds }, companyId } });
    if (n !== partyIds.length) throw new AppError(400, "INVALID", "Party not found in this company");
  }
  for (const l of lines) {
    const a = byId[l.accountId];
    if (!a.isActive) throw new AppError(400, "INVALID", `${a.name} is inactive`);
    if ((a.systemKey === "AR" || a.systemKey === "AP") && !l.partyId) {
      throw new AppError(400, "INVALID", `Choose a party for the ${a.name} line`);
    }
    if (voucherType === "CONTRA" && !(a.isCash || a.isBank)) {
      throw new AppError(400, "INVALID", "Contra vouchers can only use cash and bank accounts");
    }
  }
  return byId;
}

export function financeRoutes(router) {
  const scoped = [requireAuth, companyScope];
  const view = requirePermission("finance.view");
  const manage = requirePermission("finance.manage");
  const ensured = new Set();
  const withAccounts = asyncHandler(async (req, _res, next) => {
    if (!ensured.has(req.companyId)) {
      await ensureAccounts(prisma, req.companyId);
      ensured.add(req.companyId);
    }
    next();
  });
  const fin = [...scoped, withAccounts];

  // ---------------------------------------------------------------- Accounts

  router.get("/finance/meta", ...fin, view, (_req, res) => {
    res.json({ data: { types: ACCOUNT_TYPES, groups: ACCOUNT_GROUPS, voucherTypes: MANUAL_TYPES } });
  });

  router.get("/finance/accounts", ...fin, view, asyncHandler(async (req, res) => {
    const where = { companyId: req.companyId };
    if (req.query.kind === "cashbank") where.OR = [{ isCash: true }, { isBank: true }];
    if (req.query.active === "1") where.isActive = true;
    const [accounts, sums] = await Promise.all([
      prisma.account.findMany({ where, orderBy: { code: "asc" } }),
      prisma.journalLine.groupBy({ by: ["accountId"], where: { companyId: req.companyId }, _sum: { debit: true, credit: true } }),
    ]);
    const bal = Object.fromEntries(sums.map((s) => [s.accountId, round2(Number(s._sum.debit || 0) - Number(s._sum.credit || 0))]));
    res.json({ data: accounts.map((a) => ({ ...a, balance: bal[a.id] || 0 })) });
  }));

  router.get("/finance/accounts/:id", ...fin, view, asyncHandler(async (req, res) => {
    const data = await prisma.account.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!data) throw new AppError(404, "NOT_FOUND", "Account not found");
    res.json({ data });
  }));

  router.post("/finance/accounts", ...fin, manage, asyncHandler(async (req, res) => {
    const body = accountSchema.parse(req.body);
    if (body.parentId) {
      const parent = await prisma.account.findFirst({ where: { id: body.parentId, companyId: req.companyId } });
      if (!parent) throw new AppError(400, "INVALID", "Parent account not found");
    }
    const data = await prisma.account.create({ data: { ...body, companyId: req.companyId } });
    res.status(201).json({ data });
  }));

  router.put("/finance/accounts/:id", ...fin, manage, asyncHandler(async (req, res) => {
    const body = accountSchema.parse(req.body);
    const existing = await prisma.account.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Account not found");
    if (body.parentId === existing.id) throw new AppError(400, "INVALID", "An account cannot be its own parent");
    const data = { ...body };
    if (existing.systemKey) {
      // System accounts drive automatic postings: keep their nature fixed.
      data.type = existing.type;
      data.isCash = existing.isCash;
      data.isBank = existing.isBank;
      data.isActive = true;
    } else if (existing.type !== body.type) {
      const used = await prisma.journalLine.count({ where: { accountId: existing.id } });
      if (used) throw new AppError(400, "INVALID", "Account type cannot change once entries are posted");
    }
    res.json({ data: await prisma.account.update({ where: { id: existing.id }, data }) });
  }));

  router.delete("/finance/accounts/:id", ...fin, manage, asyncHandler(async (req, res) => {
    const existing = await prisma.account.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Account not found");
    if (existing.systemKey) throw new AppError(400, "INVALID", "System accounts cannot be deleted");
    const used = await prisma.journalLine.count({ where: { accountId: existing.id } });
    if (used) {
      await prisma.account.update({ where: { id: existing.id }, data: { isActive: false } });
      return res.json({ data: { deactivated: true } });
    }
    await prisma.account.delete({ where: { id: existing.id } });
    res.json({ data: { deleted: true } });
  }));

  // ---------------------------------------------------------------- Vouchers

  router.get("/finance/journals", ...fin, view, asyncHandler(async (req, res) => {
    const where = { companyId: req.companyId };
    if (req.query.voucherType) where.voucherType = String(req.query.voucherType);
    if (req.query.from || req.query.to) {
      where.date = {};
      if (req.query.from) where.date.gte = new Date(String(req.query.from));
      if (req.query.to) where.date.lte = new Date(String(req.query.to));
    }
    if (req.query.manual === "1") where.refType = null;
    const data = await prisma.journalEntry.findMany({
      where,
      include: { lines: { include: { account: { select: { code: true, name: true } }, party: { select: { name: true } } } }, reversedBy: { select: { id: true, number: true } } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 500,
    });
    res.json({ data });
  }));

  router.get("/finance/journals/:id", ...fin, view, asyncHandler(async (req, res) => {
    const data = await prisma.journalEntry.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: {
        lines: { include: { account: true, party: { select: { id: true, name: true } } } },
        reversedBy: { select: { id: true, number: true } },
        reversalOf: { select: { id: true, number: true } },
      },
    });
    if (!data) throw new AppError(404, "NOT_FOUND", "Voucher not found");
    res.json({ data });
  }));

  router.post("/finance/journals", ...fin, manage, asyncHandler(async (req, res) => {
    const body = journalSchema.parse(req.body);
    await checkJournalLines(req.companyId, body.voucherType, body.lines);
    await checkDimensions(req.companyId, { branchId: body.branchId, costCentreIds: body.lines.map((l) => l.costCentreId) });
    const data = await prisma.$transaction((tx) => postJournal(tx, {
      companyId: req.companyId,
      branchId: body.branchId,
      date: body.date,
      voucherType: body.voucherType,
      narration: body.narration,
      lines: body.lines,
      createdById: req.user.id,
    }), TX);
    res.status(201).json({ data });
  }));

  router.post("/finance/journals/:id/reverse", ...fin, manage, asyncHandler(async (req, res) => {
    const entry = await prisma.journalEntry.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: { lines: true } });
    if (!entry) throw new AppError(404, "NOT_FOUND", "Voucher not found");
    if (entry.refType) {
      throw new AppError(400, "INVALID", `This entry was posted by ${entry.refNumber || entry.refType}. Cancel that document instead.`);
    }
    const date = req.body?.date ? dateString.parse(req.body.date) : entry.date;
    const data = await prisma.$transaction((tx) => reverseEntry(tx, entry, { date, createdById: req.user.id }), TX);
    res.status(201).json({ data });
  }));

  router.post("/finance/expenses", ...fin, manage, asyncHandler(async (req, res) => {
    const body = expenseSchema.parse(req.body);
    const ids = [body.expenseAccountId, body.paidFromAccountId];
    const accounts = await prisma.account.findMany({ where: { id: { in: ids }, companyId: req.companyId, isActive: true } });
    const exp = accounts.find((a) => a.id === body.expenseAccountId);
    const from = accounts.find((a) => a.id === body.paidFromAccountId);
    if (!exp || exp.type !== "EXPENSE") throw new AppError(400, "INVALID", "Choose an expense account");
    if (!from || !(from.isCash || from.isBank || from.systemKey === "AP" || from.type === "LIABILITY")) {
      throw new AppError(400, "INVALID", "Pay from a cash, bank or payable account");
    }
    if (from.systemKey === "AP" && !body.partyId) throw new AppError(400, "INVALID", "Choose the supplier for a credit expense");
    let party = null;
    if (body.partyId) {
      party = await prisma.party.findFirst({ where: { id: body.partyId, companyId: req.companyId } });
      if (!party) throw new AppError(400, "INVALID", "Party not found");
    }
    await checkDimensions(req.companyId, { branchId: body.branchId, costCentreIds: [body.costCentreId] });
    if (body.tdsSectionId && !party) throw new AppError(400, "INVALID", "Choose the party (deductee) to deduct TDS");
    const data = await prisma.$transaction(async (tx) => {
      const a = await systemAccounts(tx, req.companyId);
      const net = round2(body.amount);
      const tax = round2((net * (body.gstRate || 0)) / 100);
      const half = round2(tax / 2);
      const lines = [{ accountId: exp.id, debit: net, partyId: body.partyId, costCentreId: body.costCentreId }];
      if (tax > 0) {
        if (body.interState) lines.push({ accountId: a.GST_IN_IGST, debit: tax });
        else lines.push({ accountId: a.GST_IN_CGST, debit: half }, { accountId: a.GST_IN_SGST, debit: round2(tax - half) });
      }
      // TDS on the expense (base = amount before GST); it reduces what is paid to the party.
      const tds = body.tdsSectionId ? await computeTds(tx, { companyId: req.companyId, party, sectionId: body.tdsSectionId, taxable: net, date: body.date }) : null;
      const tdsAmt = tds?.tdsAmount || 0;
      lines.push({ accountId: from.id, credit: round2(net + tax - tdsAmt), partyId: from.systemKey === "AP" ? body.partyId : null });
      if (tdsAmt > 0) lines.push({ accountId: a.TDS_PAYABLE, credit: tdsAmt, partyId: body.partyId, narration: `TDS ${tds.section} @ ${tds.tdsRate}% on ${tds.base}` });
      return postJournal(tx, {
        companyId: req.companyId,
        branchId: body.branchId,
        date: body.date,
        voucherType: "EXPENSE",
        narration: [exp.name, body.reference, body.narration].filter(Boolean).join(" · "),
        lines,
        createdById: req.user.id,
      });
    }, TX);
    res.status(201).json({ data });
  }));

  // ---------------------------------------------------------------- Reports

  router.get("/finance/summary", ...fin, view, asyncHandler(async (req, res) => {
    const companyId = req.companyId;
    const today = new Date(new Date().toISOString().slice(0, 10));
    const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const [accounts, sums, monthSums, recent, unposted] = await Promise.all([
      prisma.account.findMany({ where: { companyId } }),
      prisma.journalLine.groupBy({ by: ["accountId"], where: { companyId }, _sum: { debit: true, credit: true } }),
      prisma.journalLine.groupBy({ by: ["accountId"], where: { companyId, entry: { date: { gte: monthStart, lte: today } } }, _sum: { debit: true, credit: true } }),
      prisma.journalEntry.findMany({ where: { companyId }, orderBy: { createdAt: "desc" }, take: 8 }),
      countUnposted(companyId),
    ]);
    const bal = (rows) => Object.fromEntries(rows.map((s) => [s.accountId, Number(s._sum.debit || 0) - Number(s._sum.credit || 0)]));
    const all = bal(sums);
    const month = bal(monthSums);
    const pick = (fn, src) => round2(accounts.filter(fn).reduce((s, a) => s + (src[a.id] || 0), 0));
    const gstOut = -pick((a) => a.systemKey?.startsWith("GST_OUT"), all);
    const gstIn = pick((a) => a.systemKey?.startsWith("GST_IN"), all);
    res.json({
      data: {
        cash: pick((a) => a.isCash, all),
        bank: pick((a) => a.isBank, all),
        receivables: pick((a) => a.systemKey === "AR", all),
        payables: -pick((a) => a.systemKey === "AP", all),
        gstPayable: round2(gstOut - gstIn),
        monthIncome: -pick((a) => a.type === "INCOME", month),
        monthExpense: pick((a) => a.type === "EXPENSE", month),
        recent,
        unposted,
      },
    });
  }));

  router.get("/finance/trial-balance", ...fin, view, asyncHandler(async (req, res) => {
    res.json({ data: await trialBalance(req.companyId, req.query) });
  }));
  router.get("/finance/profit-loss", ...fin, view, asyncHandler(async (req, res) => {
    res.json({ data: await profitAndLoss(req.companyId, req.query) });
  }));
  router.get("/finance/balance-sheet", ...fin, view, asyncHandler(async (req, res) => {
    res.json({ data: await balanceSheet(req.companyId, req.query) });
  }));
  router.get("/finance/ledger", ...fin, view, asyncHandler(async (req, res) => {
    const accountId = req.query.accountId ? String(req.query.accountId) : undefined;
    const partyId = req.query.partyId ? String(req.query.partyId) : undefined;
    res.json({ data: await ledger(req.companyId, { accountId, partyId }, req.query) });
  }));
  router.get("/finance/day-book", ...fin, view, asyncHandler(async (req, res) => {
    res.json({ data: await dayBook(req.companyId, req.query) });
  }));
  router.get("/finance/aging/:kind", ...fin, view, asyncHandler(async (req, res) => {
    const kind = req.params.kind === "payable" ? "payable" : "receivable";
    res.json({ data: await aging(req.companyId, kind, req.query) });
  }));
  router.get("/finance/gst-summary", ...fin, view, asyncHandler(async (req, res) => {
    res.json({ data: await gstSummary(req.companyId, req.query) });
  }));

  // ---------------------------------------------------------------- Bank reconciliation

  router.get("/finance/bank-reconciliation/:accountId", ...fin, view, asyncHandler(async (req, res) => {
    res.json({ data: await bankReconciliation(req.companyId, req.params.accountId, req.query) });
  }));

  router.post("/finance/bank-reconciliation/lines/:lineId", ...fin, manage, asyncHandler(async (req, res) => {
    const body = z.object({ clearedDate: dateString.nullable() }).parse(req.body);
    const line = await prisma.journalLine.findFirst({
      where: { id: req.params.lineId, companyId: req.companyId },
      include: { account: true, entry: true },
    });
    if (!line || !line.account.isBank) throw new AppError(404, "NOT_FOUND", "Bank entry not found");
    if (body.clearedDate && new Date(body.clearedDate) < line.entry.date) {
      throw new AppError(400, "INVALID", "Bank date cannot be before the voucher date");
    }
    const data = await prisma.journalLine.update({
      where: { id: line.id },
      data: { clearedDate: body.clearedDate ? new Date(body.clearedDate) : null },
    });
    res.json({ data });
  }));

  // ---------------------------------------------------------------- Back-posting

  /** Posts journals for confirmed documents/payments that pre-date the finance module. */
  router.post("/finance/sync", ...fin, manage, asyncHandler(async (req, res) => {
    const companyId = req.companyId;
    const result = { documents: 0, payments: 0 };
    for (const { model, docType } of DOC_SOURCES) {
      const docs = await prisma[model].findMany({ where: { companyId, status: "CONFIRMED" } });
      const posted = await postedRefIds(companyId, docType, docs.map((d) => d.id));
      for (const doc of docs.filter((d) => !posted.has(d.id))) {
        await prisma.$transaction((tx) => postDocument(tx, { companyId, docType, doc, createdById: req.user.id }), TX);
        result.documents += 1;
      }
    }
    for (const { model, docType, kind } of PAYMENT_SOURCES) {
      const pays = await prisma[model].findMany({ where: { companyId, status: "CONFIRMED" } });
      const posted = await postedRefIds(companyId, docType, pays.map((p) => p.id));
      for (const p of pays.filter((x) => !posted.has(x.id))) {
        await prisma.$transaction(async (tx) => {
          const accountId = p.accountId || (await resolvePaymentAccount(tx, companyId, null, p.method));
          if (!p.accountId) await tx[model].update({ where: { id: p.id }, data: { accountId } });
          await postPayment(tx, { companyId, kind, payment: { ...p, accountId }, createdById: req.user.id });
        }, TX);
        result.payments += 1;
      }
    }
    res.json({ data: result });
  }));
}

const DOC_SOURCES = [
  { model: "salesInvoice", docType: DOC_TYPES.SALES_INVOICE },
  { model: "salesReturn", docType: DOC_TYPES.SALES_RETURN },
  { model: "purchaseInvoice", docType: DOC_TYPES.PURCHASE_INVOICE },
  { model: "purchaseReturn", docType: DOC_TYPES.PURCHASE_RETURN },
];
const PAYMENT_SOURCES = [
  { model: "customerPayment", docType: DOC_TYPES.CUSTOMER_PAYMENT, kind: "customer" },
  { model: "supplierPayment", docType: DOC_TYPES.SUPPLIER_PAYMENT, kind: "supplier" },
];

async function postedRefIds(companyId, refType, ids) {
  if (!ids.length) return new Set();
  const rows = await prisma.journalEntry.findMany({
    where: { companyId, refType, refId: { in: ids }, isReversal: false },
    select: { refId: true },
  });
  return new Set(rows.map((r) => r.refId));
}

async function countUnposted(companyId) {
  let n = 0;
  for (const { model, docType } of [...DOC_SOURCES, ...PAYMENT_SOURCES]) {
    const docs = await prisma[model].findMany({ where: { companyId, status: "CONFIRMED" }, select: { id: true } });
    const posted = await postedRefIds(companyId, docType, docs.map((d) => d.id));
    n += docs.length - posted.size;
  }
  return n;
}
