import { z } from "zod";
import { round2 } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission, requireAnyPermission } from "../../middleware/auth.js";
import { assertOwned, dateString } from "../../lib/guards.js";
import { ensureTdsSections, fyBounds } from "../../lib/tds.js";
import { systemAccounts } from "../../lib/accounting.js";
import { branchProfitAndLoss, costCentreReport, period } from "./finance.reports.js";

const scoped = [requireAuth, companyScope];
const view = requirePermission("finance.view");
const manage = requirePermission("finance.manage");
const budgetEdit = requireAnyPermission("finance.budget", "finance.manage");
const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
const DAY = 86400000;

/** FY "2026-27" → { start, end } */
function fyFromCode(code) {
  const m = /^(\d{4})-(\d{2})$/.exec(code || "");
  if (!m) throw new AppError(400, "INVALID", "Financial year must look like 2026-27");
  const y = Number(m[1]);
  return { start: new Date(Date.UTC(y, 3, 1)), end: new Date(Date.UTC(y + 1, 2, 31)) };
}
/** Index 0..11 (Apr..Mar) of a date inside its FY. */
const fyMonth = (d) => (new Date(d).getUTCMonth() + 9) % 12;

/** Actual income/expense per account per FY month, optionally for a branch / cost centre. */
async function actuals(companyId, { start, end, branchId, costCentreId, accountIds }) {
  const rows = await prisma.$queryRaw`
    SELECT l.account_id AS "accountId", to_char(e.date, 'YYYY-MM') AS m, SUM(l.debit)::float AS dr, SUM(l.credit)::float AS cr
    FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
    WHERE l.company_id = ${companyId} AND e.date >= ${start} AND e.date <= ${end}
      AND (${branchId}::text IS NULL OR e.branch_id = ${branchId})
      AND (${costCentreId}::text IS NULL OR l.cost_centre_id = ${costCentreId})
    GROUP BY 1, 2`;
  const accounts = await prisma.account.findMany({ where: { companyId, ...(accountIds ? { id: { in: accountIds } } : { type: { in: ["INCOME", "EXPENSE"] } }) } });
  const acc = Object.fromEntries(accounts.map((a) => [a.id, a]));
  const out = {};
  for (const r of rows) {
    const a = acc[r.accountId];
    if (!a || !["INCOME", "EXPENSE"].includes(a.type)) continue;
    const idx = fyMonth(`${r.m}-01T00:00:00Z`);
    out[a.id] ||= Array(12).fill(0);
    out[a.id][idx] = round2(out[a.id][idx] + (a.type === "EXPENSE" ? r.dr - r.cr : r.cr - r.dr));
  }
  return { byAccount: out, accounts: acc };
}

const budgetSchema = z.object({
  name: z.string().min(1).max(120),
  fyCode: z.string().regex(/^\d{4}-\d{2}$/),
  branchId: z.string().uuid().optional().nullable(),
  costCentreId: z.string().uuid().optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  lines: z.array(z.object({
    accountId: z.string().uuid(),
    months: z.array(z.number().min(0).max(1e12)).length(12),
  })).max(500),
});

const sectionSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(120),
  rateIndividual: z.number().min(0).max(40),
  rateOther: z.number().min(0).max(40),
  rateNoPan: z.number().min(0).max(40),
  thresholdSingle: z.number().min(0),
  thresholdAnnual: z.number().min(0),
  onExcess: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

/** TDS deposit due: 7th of next month (March deductions: 30 April). */
function tdsDueDate(ym) {
  const [y, m] = ym.split("-").map(Number);
  if (m === 3) return `${y}-04-30`;
  const d = new Date(Date.UTC(y, m, 7));
  return d.toISOString().slice(0, 10);
}

export function planningRoutes(router) {
  // ---------------------------------------------------------------- cost centres
  router.get("/finance/cost-centres", ...scoped, asyncHandler(async (req, res) => {
    res.json({ data: await prisma.costCentre.findMany({ where: { companyId: req.companyId }, orderBy: { code: "asc" } }) });
  }));
  router.post("/finance/cost-centres", ...scoped, manage, asyncHandler(async (req, res) => {
    const body = z.object({ code: z.string().min(1).max(20), name: z.string().min(1).max(120), notes: z.string().max(500).optional().nullable() }).parse(req.body);
    const dup = await prisma.costCentre.findFirst({ where: { companyId: req.companyId, code: body.code.toUpperCase() } });
    if (dup) throw new AppError(409, "DUPLICATE", `Code ${body.code} is already used`);
    res.status(201).json({ data: await prisma.costCentre.create({ data: { ...body, code: body.code.toUpperCase(), companyId: req.companyId } }) });
  }));
  router.put("/finance/cost-centres/:id", ...scoped, manage, asyncHandler(async (req, res) => {
    const body = z.object({ name: z.string().min(1).max(120), notes: z.string().max(500).optional().nullable(), isActive: z.boolean().optional() }).parse(req.body);
    const cc = await prisma.costCentre.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!cc) throw new AppError(404, "NOT_FOUND", "Cost centre not found");
    res.json({ data: await prisma.costCentre.update({ where: { id: cc.id }, data: body }) });
  }));
  router.get("/finance/reports/cost-centres", ...scoped, view, asyncHandler(async (req, res) => {
    res.json({ data: await costCentreReport(req.companyId, req.query) });
  }));
  router.get("/finance/reports/branch-pl", ...scoped, view, asyncHandler(async (req, res) => {
    res.json({ data: await branchProfitAndLoss(req.companyId, req.query) });
  }));

  // ---------------------------------------------------------------- budgets
  router.get("/finance/budgets", ...scoped, view, asyncHandler(async (req, res) => {
    const rows = await prisma.budget.findMany({ where: { companyId: req.companyId }, include: { lines: true }, orderBy: [{ fyCode: "desc" }, { name: "asc" }] });
    const [branches, centres] = await Promise.all([
      prisma.branch.findMany({ where: { companyId: req.companyId }, select: { id: true, name: true } }),
      prisma.costCentre.findMany({ where: { companyId: req.companyId }, select: { id: true, name: true } }),
    ]);
    const bn = Object.fromEntries(branches.map((b) => [b.id, b.name]));
    const cn = Object.fromEntries(centres.map((c) => [c.id, c.name]));
    res.json({
      data: rows.map(({ lines, ...b }) => ({
        ...b, branch: bn[b.branchId] || null, costCentre: cn[b.costCentreId] || null,
        accounts: lines.length, total: round2(lines.reduce((s, l) => s + Number(l.amount), 0)),
      })),
    });
  }));

  router.get("/finance/budgets/:id", ...scoped, view, asyncHandler(async (req, res) => {
    const b = await prisma.budget.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: { lines: true } });
    if (!b) throw new AppError(404, "NOT_FOUND", "Budget not found");
    res.json({ data: b });
  }));

  async function saveBudget(req, existing) {
    const body = budgetSchema.parse(req.body);
    if (body.branchId) await assertOwned(prisma, "branch", body.branchId, req.companyId, "Branch");
    if (body.costCentreId) await assertOwned(prisma, "costCentre", body.costCentreId, req.companyId, "Cost centre");
    const ids = [...new Set(body.lines.map((l) => l.accountId))];
    if (ids.length !== body.lines.length) throw new AppError(400, "INVALID", "Each account can appear once in a budget");
    const accs = await assertOwned(prisma, "account", ids, req.companyId, "Account");
    if (accs.some((a) => !["INCOME", "EXPENSE"].includes(a.type))) throw new AppError(400, "INVALID", "Budgets are for income and expense accounts");
    const { start } = fyFromCode(body.fyCode);
    const lines = body.lines
      .map((l) => ({ accountId: l.accountId, months: l.months.map((v) => round2(v)), amount: round2(l.months.reduce((s, v) => s + v, 0)) }))
      .filter((l) => l.amount > 0);
    const head = { name: body.name, fyCode: body.fyCode, startDate: start, branchId: body.branchId || null, costCentreId: body.costCentreId || null, notes: body.notes || null };
    return prisma.$transaction(async (tx) => {
      if (existing) {
        await tx.budgetLine.deleteMany({ where: { budgetId: existing.id } });
        return tx.budget.update({ where: { id: existing.id }, data: { ...head, lines: { create: lines } }, include: { lines: true } });
      }
      return tx.budget.create({ data: { ...head, companyId: req.companyId, lines: { create: lines } }, include: { lines: true } });
    });
  }

  router.post("/finance/budgets", ...scoped, budgetEdit, asyncHandler(async (req, res) => {
    res.status(201).json({ data: await saveBudget(req, null) });
  }));
  router.put("/finance/budgets/:id", ...scoped, budgetEdit, asyncHandler(async (req, res) => {
    const b = await prisma.budget.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!b) throw new AppError(404, "NOT_FOUND", "Budget not found");
    res.json({ data: await saveBudget(req, b) });
  }));
  router.delete("/finance/budgets/:id", ...scoped, budgetEdit, asyncHandler(async (req, res) => {
    const b = await prisma.budget.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!b) throw new AppError(404, "NOT_FOUND", "Budget not found");
    await prisma.budget.delete({ where: { id: b.id } });
    res.json({ data: true });
  }));

  /** Last year's actuals by month, scaled by growth % — a starting point for a new budget. */
  router.get("/finance/budgets-suggest", ...scoped, view, asyncHandler(async (req, res) => {
    const { start } = fyFromCode(String(req.query.fyCode || ""));
    const prevStart = new Date(Date.UTC(start.getUTCFullYear() - 1, 3, 1));
    const prevEnd = new Date(start.getTime() - DAY);
    const growth = Number(req.query.growth || 0);
    const { byAccount } = await actuals(req.companyId, {
      start: prevStart, end: prevEnd,
      branchId: req.query.branchId ? String(req.query.branchId) : null,
      costCentreId: req.query.costCentreId ? String(req.query.costCentreId) : null,
    });
    res.json({
      data: Object.entries(byAccount)
        .map(([accountId, months]) => ({ accountId, months: months.map((v) => Math.max(0, Math.round(v * (1 + growth / 100)))) }))
        .filter((l) => l.months.some((v) => v > 0)),
    });
  }));

  /** Budget vs actual up to a date: full-year budget, budget to date, actual to date, variance, monthly series. */
  router.get("/finance/budgets/:id/report", ...scoped, view, asyncHandler(async (req, res) => {
    const b = await prisma.budget.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: { lines: true } });
    if (!b) throw new AppError(404, "NOT_FOUND", "Budget not found");
    const { start, end } = fyFromCode(b.fyCode);
    const today = new Date(new Date().toISOString().slice(0, 10));
    const upto = req.query.upto ? new Date(String(req.query.upto)) : (today < end ? today : end);
    const last = upto < start ? -1 : upto > end ? 11 : fyMonth(upto);
    // Fraction of the current month elapsed, so budget-to-date is fair mid-month.
    const dim = new Date(Date.UTC(upto.getUTCFullYear(), upto.getUTCMonth() + 1, 0)).getUTCDate();
    const frac = upto > end ? 1 : upto.getUTCDate() / dim;
    const { byAccount, accounts } = await actuals(req.companyId, { start, end: upto < end ? upto : end, branchId: b.branchId, costCentreId: b.costCentreId });
    const lineIds = new Set(b.lines.map((l) => l.accountId));
    const rows = b.lines.map((l) => {
      const a = accounts[l.accountId] || {};
      const months = (Array.isArray(l.months) ? l.months : []).map(Number);
      const act = byAccount[l.accountId] || Array(12).fill(0);
      const budgetToDate = round2(months.slice(0, Math.max(0, last)).reduce((s, v) => s + v, 0) + (last >= 0 ? months[last] * frac : 0));
      const actualToDate = round2(act.slice(0, last + 1).reduce((s, v) => s + v, 0));
      const variance = round2(a.type === "INCOME" ? actualToDate - budgetToDate : budgetToDate - actualToDate);
      const used = budgetToDate > 0 ? Math.round((actualToDate / budgetToDate) * 1000) / 10 : null;
      const status = a.type === "EXPENSE"
        ? (actualToDate > budgetToDate * 1.0001 ? "OVER" : used != null && used >= 90 ? "NEAR" : "OK")
        : (actualToDate + 0.01 < budgetToDate ? "BEHIND" : "OK");
      return {
        accountId: l.accountId, code: a.code, name: a.name, type: a.type,
        annual: Number(l.amount), budgetToDate, actualToDate, variance, used, status,
        remaining: round2(Number(l.amount) - actualToDate),
        months: months.map((v, i) => ({ month: MONTHS[i], budget: v, actual: i <= last ? act[i] : null })),
      };
    });
    // Spending on accounts that have no budget line (shows unplanned cost).
    const unbudgeted = Object.entries(byAccount)
      .filter(([id]) => !lineIds.has(id) && accounts[id]?.type === "EXPENSE")
      .map(([id, act]) => ({ accountId: id, code: accounts[id].code, name: accounts[id].name, actualToDate: round2(act.slice(0, last + 1).reduce((s, v) => s + v, 0)) }))
      .filter((r) => r.actualToDate > 0);
    const sum = (type, k) => round2(rows.filter((r) => r.type === type).reduce((s, r) => s + r[k], 0));
    res.json({
      data: {
        budget: { id: b.id, name: b.name, fyCode: b.fyCode, branchId: b.branchId, costCentreId: b.costCentreId },
        upto, rows, unbudgeted,
        totals: {
          expense: { annual: sum("EXPENSE", "annual"), budgetToDate: sum("EXPENSE", "budgetToDate"), actualToDate: sum("EXPENSE", "actualToDate") },
          income: { annual: sum("INCOME", "annual"), budgetToDate: sum("INCOME", "budgetToDate"), actualToDate: sum("INCOME", "actualToDate") },
        },
      },
    });
  }));

  // ---------------------------------------------------------------- TDS / TCS
  router.get("/finance/tds-sections", ...scoped, asyncHandler(async (req, res) => {
    await ensureTdsSections(prisma, req.companyId);
    res.json({ data: await prisma.tdsSection.findMany({ where: { companyId: req.companyId }, orderBy: { code: "asc" } }) });
  }));
  router.post("/finance/tds-sections", ...scoped, manage, asyncHandler(async (req, res) => {
    const body = sectionSchema.parse(req.body);
    const dup = await prisma.tdsSection.findFirst({ where: { companyId: req.companyId, code: body.code } });
    if (dup) throw new AppError(409, "DUPLICATE", `Section ${body.code} exists`);
    res.status(201).json({ data: await prisma.tdsSection.create({ data: { ...body, companyId: req.companyId } }) });
  }));
  router.put("/finance/tds-sections/:id", ...scoped, manage, asyncHandler(async (req, res) => {
    const body = sectionSchema.parse(req.body);
    const sec = await prisma.tdsSection.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!sec) throw new AppError(404, "NOT_FOUND", "Section not found");
    res.json({ data: await prisma.tdsSection.update({ where: { id: sec.id }, data: body }) });
  }));

  /** Party's default TDS section (supplier master). */
  router.put("/parties/:id/tds", ...scoped, requireAnyPermission("purchase.manage", "finance.manage"), asyncHandler(async (req, res) => {
    const body = z.object({ tdsSectionId: z.string().uuid().nullable() }).parse(req.body);
    const p = await prisma.party.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!p) throw new AppError(404, "NOT_FOUND", "Party not found");
    if (body.tdsSectionId) await assertOwned(prisma, "tdsSection", body.tdsSectionId, req.companyId, "TDS section");
    res.json({ data: await prisma.party.update({ where: { id: p.id }, data: { tdsSectionId: body.tdsSectionId } }) });
  }));

  /** TDS deducted (bills + expenses) with deductee PAN, month-wise deposit due dates, and what was paid. */
  router.get("/finance/tds-register", ...scoped, view, asyncHandler(async (req, res) => {
    const { from, to } = await period(req.companyId, req.query);
    const sections = await prisma.tdsSection.findMany({ where: { companyId: req.companyId } });
    const sec = Object.fromEntries(sections.map((s) => [s.id, s]));
    const bills = await prisma.purchaseInvoice.findMany({
      where: { companyId: req.companyId, status: "CONFIRMED", tdsAmount: { gt: 0 }, date: { gte: from, lte: to } },
      include: { party: { select: { id: true, name: true, pan: true, gstin: true } } },
      orderBy: { date: "asc" },
    });
    const a = await systemAccounts(prisma, req.companyId);
    const expLines = await prisma.journalLine.findMany({
      where: { companyId: req.companyId, accountId: a.TDS_PAYABLE, credit: { gt: 0 }, entry: { voucherType: "EXPENSE", date: { gte: from, lte: to }, reversedBy: { is: null }, isReversal: false } },
      include: { entry: true, party: { select: { id: true, name: true, pan: true, gstin: true } } },
    });
    const pan = (p) => p?.pan || (p?.gstin ? p.gstin.slice(2, 12) : null);
    const rows = [
      ...bills.map((b) => ({
        date: b.date, source: "Bill", number: b.number, refId: b.id, path: `/purchase/invoices/${b.id}`, party: b.party.name, pan: pan(b.party),
        section: sec[b.tdsSectionId]?.code || "—", base: Number(b.subtotal), rate: Number(b.tdsRate), tds: Number(b.tdsAmount),
      })),
      ...expLines.map((l) => {
        const m = /TDS (\S+) @ ([\d.]+)% on ([\d.]+)/.exec(l.narration || "") || [];
        return {
          date: l.entry.date, source: "Expense", number: l.entry.number, refId: l.entry.id, path: `/finance/journals/${l.entry.id}`, party: l.party?.name || "—", pan: pan(l.party),
          section: m[1] || "—", base: Number(m[3] || 0), rate: Number(m[2] || 0), tds: Number(l.credit),
        };
      }),
    ].sort((x, y) => new Date(x.date) - new Date(y.date));
    // Deposits = debits to TDS payable (challan payments through a journal / payment voucher).
    const paidLines = await prisma.journalLine.findMany({
      where: { companyId: req.companyId, accountId: a.TDS_PAYABLE, debit: { gt: 0 }, entry: { date: { gte: from, lte: to }, isReversal: false, reversedBy: { is: null }, refType: null } },
      include: { entry: true },
    });
    const byMonth = {};
    for (const r of rows) {
      const ym = new Date(r.date).toISOString().slice(0, 7);
      byMonth[ym] ||= { month: ym, deducted: 0, deposited: 0, due: tdsDueDate(ym), sections: {} };
      byMonth[ym].deducted = round2(byMonth[ym].deducted + r.tds);
      byMonth[ym].sections[r.section] = round2((byMonth[ym].sections[r.section] || 0) + r.tds);
    }
    for (const l of paidLines) {
      // A deposit in month M usually pays month M-1's TDS.
      const d = new Date(l.entry.date);
      const prev = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
      const ym = byMonth[prev] ? prev : d.toISOString().slice(0, 7);
      byMonth[ym] ||= { month: ym, deducted: 0, deposited: 0, due: tdsDueDate(ym), sections: {} };
      byMonth[ym].deposited = round2(byMonth[ym].deposited + Number(l.debit));
    }
    const bySection = {};
    for (const r of rows) {
      bySection[r.section] ||= { section: r.section, name: sections.find((s) => s.code === r.section)?.name || "", deductees: new Set(), base: 0, tds: 0 };
      bySection[r.section].deductees.add(r.party);
      bySection[r.section].base = round2(bySection[r.section].base + r.base);
      bySection[r.section].tds = round2(bySection[r.section].tds + r.tds);
    }
    const balance = await prisma.journalLine.aggregate({ where: { companyId: req.companyId, accountId: a.TDS_PAYABLE, entry: { date: { lte: to } } }, _sum: { debit: true, credit: true } });
    res.json({
      data: {
        from, to, rows,
        months: Object.values(byMonth).sort((x, y) => x.month.localeCompare(y.month)).map((m) => ({ ...m, pending: round2(m.deducted - m.deposited) })),
        sections: Object.values(bySection).map((s) => ({ ...s, deductees: s.deductees.size })),
        missingPan: rows.filter((r) => !r.pan).length,
        payable: round2(Number(balance._sum.credit || 0) - Number(balance._sum.debit || 0)),
        total: round2(rows.reduce((s, r) => s + r.tds, 0)),
      },
    });
  }));

  router.get("/finance/tcs-register", ...scoped, view, asyncHandler(async (req, res) => {
    const { from, to } = await period(req.companyId, req.query);
    const where = { companyId: req.companyId, status: "CONFIRMED", tcsAmount: { gt: 0 }, date: { gte: from, lte: to } };
    const [sales, purchases] = await Promise.all([
      prisma.salesInvoice.findMany({ where, include: { party: { select: { name: true, pan: true, gstin: true } } }, orderBy: { date: "asc" } }),
      prisma.purchaseInvoice.findMany({ where, include: { party: { select: { name: true, pan: true, gstin: true } } }, orderBy: { date: "asc" } }),
    ]);
    const map = (d, kind) => ({
      kind, date: d.date, number: d.number, id: d.id, party: d.party.name, pan: d.party.pan || (d.party.gstin ? d.party.gstin.slice(2, 12) : null),
      base: round2(Number(d.grandTotal) - Number(d.tcsAmount)), rate: Number(d.tcsRate), tcs: Number(d.tcsAmount),
      path: kind === "Collected" ? `/sales/invoices/${d.id}` : `/purchase/invoices/${d.id}`,
    });
    const rows = [...sales.map((d) => map(d, "Collected")), ...purchases.map((d) => map(d, "Paid"))];
    res.json({
      data: {
        from, to, rows,
        collected: round2(sales.reduce((s, d) => s + Number(d.tcsAmount), 0)),
        paid: round2(purchases.reduce((s, d) => s + Number(d.tcsAmount), 0)),
      },
    });
  }));
}

export { fyBounds };
