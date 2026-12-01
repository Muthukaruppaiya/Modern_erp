import { round2 } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";

const DAY = 24 * 60 * 60 * 1000;

/** Resolves ?from=&to= (YYYY-MM-DD). Defaults: current financial year start → today. */
export async function period(companyId, query) {
  let from = query.from ? new Date(query.from) : null;
  const to = query.to ? new Date(query.to) : new Date(new Date().toISOString().slice(0, 10));
  if (!from) {
    const fy = await prisma.financialYear.findFirst({ where: { companyId, isCurrent: true } });
    from = fy ? new Date(fy.startDate) : new Date(Date.UTC(to.getUTCFullYear(), 0, 1));
  }
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw new AppError(400, "INVALID", "Invalid date range");
  if (from > to) throw new AppError(400, "INVALID", "From date is after To date");
  return { from, to };
}

/**
 * Branch / cost-centre filter from the query: ?branchId=<id>|none, ?costCentreId=<id>|none.
 * Returns the journal filters and the warehouses whose stock belongs to the branch.
 */
export async function dimensions(companyId, query = {}) {
  const d = { entry: {}, line: {}, warehouseIds: null, label: null };
  if (query.branchId) {
    if (query.branchId === "none") {
      d.entry.branchId = null;
      d.warehouseIds = (await prisma.warehouse.findMany({ where: { companyId, branchId: null }, select: { id: true } })).map((w) => w.id);
    } else {
      const b = await prisma.branch.findFirst({ where: { id: String(query.branchId), companyId } });
      if (!b) throw new AppError(400, "INVALID", "Branch not found");
      d.entry.branchId = b.id;
      d.label = b.name;
      d.warehouseIds = (await prisma.warehouse.findMany({ where: { companyId, branchId: b.id }, select: { id: true } })).map((w) => w.id);
    }
  }
  if (query.costCentreId) {
    if (query.costCentreId === "none") d.line.costCentreId = null;
    else {
      const c = await prisma.costCentre.findFirst({ where: { id: String(query.costCentreId), companyId } });
      if (!c) throw new AppError(400, "INVALID", "Cost centre not found");
      d.line.costCentreId = c.id;
      d.label = d.label ? `${d.label} · ${c.name}` : c.name;
    }
  }
  return d;
}

/** Sum of debit/credit per account for entries whose date matches `dateFilter`. */
async function sums(companyId, dateFilter, extraWhere = {}, dims = null) {
  const rows = await prisma.journalLine.groupBy({
    by: ["accountId"],
    where: { companyId, entry: { date: dateFilter, ...(dims?.entry || {}) }, ...(dims?.line || {}), ...extraWhere },
    _sum: { debit: true, credit: true },
  });
  return Object.fromEntries(
    rows.map((r) => [r.accountId, { debit: Number(r._sum.debit || 0), credit: Number(r._sum.credit || 0) }])
  );
}

const sign = (type) => (type === "ASSET" || type === "EXPENSE" ? 1 : -1);

/**
 * Inventory value at a date: Σ value of every stock movement up to that day (FIFO lot costs or weighted
 * average, per the company's valuation method). Optionally limited to some warehouses (a branch).
 */
export async function stockValueAt(companyId, date, warehouseIds = null) {
  const end = new Date(date.getTime() + DAY);
  if (Array.isArray(warehouseIds) && !warehouseIds.length) return 0;
  const agg = await prisma.stockLedger.aggregate({
    where: { companyId, createdAt: { lt: end }, ...(warehouseIds ? { warehouseId: { in: warehouseIds } } : {}) },
    _sum: { value: true },
  });
  return round2(Number(agg._sum.value || 0));
}

export async function trialBalance(companyId, query) {
  const { from, to } = await period(companyId, query);
  const [accounts, opening, movement] = await Promise.all([
    prisma.account.findMany({ where: { companyId }, orderBy: { code: "asc" } }),
    sums(companyId, { lt: from }),
    sums(companyId, { gte: from, lte: to }),
  ]);
  const rows = accounts
    .map((a) => {
      const o = opening[a.id] || { debit: 0, credit: 0 };
      const m = movement[a.id] || { debit: 0, credit: 0 };
      const openingBal = round2(o.debit - o.credit);
      const closing = round2(openingBal + m.debit - m.credit);
      return {
        id: a.id, code: a.code, name: a.name, type: a.type, group: a.group,
        opening: openingBal,
        debit: round2(m.debit),
        credit: round2(m.credit),
        closing,
        closingDebit: closing > 0 ? closing : 0,
        closingCredit: closing < 0 ? -closing : 0,
      };
    })
    .filter((r) => r.opening || r.debit || r.credit || r.closing);
  const totals = rows.reduce(
    (t, r) => ({
      debit: round2(t.debit + r.debit),
      credit: round2(t.credit + r.credit),
      closingDebit: round2(t.closingDebit + r.closingDebit),
      closingCredit: round2(t.closingCredit + r.closingCredit),
    }),
    { debit: 0, credit: 0, closingDebit: 0, closingCredit: 0 }
  );
  return { from, to, rows, totals, balanced: Math.abs(totals.closingDebit - totals.closingCredit) < 0.01 };
}

function groupRows(accounts, bal, types) {
  const groups = {};
  for (const a of accounts) {
    if (!types.includes(a.type)) continue;
    const b = bal[a.id];
    if (!b) continue;
    const amount = round2((b.debit - b.credit) * sign(a.type));
    if (!amount) continue;
    (groups[a.group] ||= { group: a.group, type: a.type, total: 0, accounts: [] });
    groups[a.group].accounts.push({ id: a.id, code: a.code, name: a.name, amount });
    groups[a.group].total = round2(groups[a.group].total + amount);
  }
  return Object.values(groups);
}

const sumGroups = (groups, names) =>
  round2(groups.filter((g) => names.includes(g.group)).reduce((s, g) => s + g.total, 0));

export async function profitAndLoss(companyId, query, preset = null) {
  const { from, to } = await period(companyId, query);
  const openingDate = new Date(from.getTime() - DAY);
  const dims = preset || await dimensions(companyId, query);
  // Stock is held per warehouse (→ branch), not per cost centre: a cost-centre P&L shows no stock change.
  const stockOn = !dims.line.costCentreId && dims.line.costCentreId !== null;
  const [accounts, bal, openingStock, closingStock] = await Promise.all([
    prisma.account.findMany({ where: { companyId, type: { in: ["INCOME", "EXPENSE"] } }, orderBy: { code: "asc" } }),
    sums(companyId, { gte: from, lte: to }, {}, dims),
    stockOn ? stockValueAt(companyId, openingDate, dims.warehouseIds) : 0,
    stockOn ? stockValueAt(companyId, to, dims.warehouseIds) : 0,
  ]);
  const income = groupRows(accounts, bal, ["INCOME"]);
  const expense = groupRows(accounts, bal, ["EXPENSE"]);

  // Any custom group not in the standard lists is treated as indirect.
  const directIncomeGroups = ["Sales Accounts", "Direct Incomes"];
  const directExpenseGroups = ["Purchase Accounts", "Direct Expenses"];
  const tradingIncome = sumGroups(income, directIncomeGroups);
  const tradingExpense = sumGroups(expense, directExpenseGroups);
  const grossProfit = round2(tradingIncome + closingStock - openingStock - tradingExpense);
  const indirectIncome = round2(income.filter((g) => !directIncomeGroups.includes(g.group)).reduce((s, g) => s + g.total, 0));
  const indirectExpense = round2(expense.filter((g) => !directExpenseGroups.includes(g.group)).reduce((s, g) => s + g.total, 0));
  const netProfit = round2(grossProfit + indirectIncome - indirectExpense);

  return {
    from, to,
    filter: dims.label, stockIncluded: stockOn,
    trading: {
      income: income.filter((g) => directIncomeGroups.includes(g.group)),
      expense: expense.filter((g) => directExpenseGroups.includes(g.group)),
      openingStock, closingStock,
    },
    indirect: {
      income: income.filter((g) => !directIncomeGroups.includes(g.group)),
      expense: expense.filter((g) => !directExpenseGroups.includes(g.group)),
    },
    totals: { tradingIncome, tradingExpense, grossProfit, indirectIncome, indirectExpense, netProfit },
  };
}

export async function balanceSheet(companyId, query) {
  const asOf = query.asOf ? new Date(query.asOf) : new Date(new Date().toISOString().slice(0, 10));
  if (Number.isNaN(asOf.getTime())) throw new AppError(400, "INVALID", "Invalid date");
  const [accounts, bal, closingStock] = await Promise.all([
    prisma.account.findMany({ where: { companyId }, orderBy: { code: "asc" } }),
    sums(companyId, { lte: asOf }),
    stockValueAt(companyId, asOf),
  ]);
  const assets = groupRows(accounts, bal, ["ASSET"]);
  const liabilities = groupRows(accounts, bal, ["LIABILITY"]);
  const equity = groupRows(accounts, bal, ["EQUITY"]);
  const pl = groupRows(accounts, bal, ["INCOME", "EXPENSE"]);
  // Cumulative profit to date (income − expense + inventory on hand) closes into equity.
  const profit = round2(
    pl.reduce((s, g) => s + (g.type === "INCOME" ? g.total : -g.total), 0) + closingStock
  );
  const totalAssets = round2(assets.reduce((s, g) => s + g.total, 0) + closingStock);
  const totalLiabilities = round2(liabilities.reduce((s, g) => s + g.total, 0));
  const totalEquity = round2(equity.reduce((s, g) => s + g.total, 0) + profit);
  return {
    asOf,
    assets, liabilities, equity,
    closingStock, profit,
    totals: {
      assets: totalAssets,
      liabilities: totalLiabilities,
      equity: totalEquity,
      liabilitiesAndEquity: round2(totalLiabilities + totalEquity),
      difference: round2(totalAssets - totalLiabilities - totalEquity),
    },
  };
}

/** Running-balance ledger for an account and/or party. Balance is Dr-positive. */
export async function ledger(companyId, { accountId, partyId }, query) {
  if (!accountId && !partyId) throw new AppError(400, "INVALID", "Choose an account or a party");
  const { from, to } = await period(companyId, query);
  const base = { companyId, ...(accountId ? { accountId } : {}), ...(partyId ? { partyId } : {}) };
  const [account, party, before, lines] = await Promise.all([
    accountId ? prisma.account.findFirst({ where: { id: accountId, companyId } }) : null,
    partyId ? prisma.party.findFirst({ where: { id: partyId, companyId } }) : null,
    prisma.journalLine.aggregate({ where: { ...base, entry: { date: { lt: from } } }, _sum: { debit: true, credit: true } }),
    prisma.journalLine.findMany({
      where: { ...base, entry: { date: { gte: from, lte: to } } },
      include: {
        entry: { select: { id: true, number: true, date: true, voucherType: true, narration: true, refType: true, refId: true, refNumber: true, createdAt: true } },
        account: { select: { id: true, code: true, name: true } },
        party: { select: { id: true, name: true } },
      },
    }),
  ]);
  if (accountId && !account) throw new AppError(404, "NOT_FOUND", "Account not found");
  if (partyId && !party) throw new AppError(404, "NOT_FOUND", "Party not found");
  lines.sort((a, b) => a.entry.date - b.entry.date || a.entry.createdAt - b.entry.createdAt);
  const opening = round2(Number(before._sum.debit || 0) - Number(before._sum.credit || 0));
  let running = opening;
  let debit = 0;
  let credit = 0;
  const rows = lines.map((l) => {
    const d = Number(l.debit);
    const c = Number(l.credit);
    running = round2(running + d - c);
    debit += d;
    credit += c;
    return {
      id: l.id,
      entryId: l.entry.id,
      number: l.entry.number,
      date: l.entry.date,
      voucherType: l.entry.voucherType,
      refType: l.entry.refType,
      refId: l.entry.refId,
      refNumber: l.entry.refNumber,
      narration: l.narration || l.entry.narration,
      account: l.account,
      party: l.party,
      debit: d,
      credit: c,
      balance: running,
      clearedDate: l.clearedDate,
    };
  });
  return {
    from, to, account, party,
    opening,
    totals: { debit: round2(debit), credit: round2(credit) },
    closing: running,
    rows,
  };
}

export async function dayBook(companyId, query) {
  const { from, to } = await period(companyId, { from: query.from || query.to || new Date().toISOString().slice(0, 10), to: query.to });
  const where = { companyId, date: { gte: from, lte: to } };
  if (query.voucherType) where.voucherType = String(query.voucherType);
  const data = await prisma.journalEntry.findMany({
    where,
    include: { lines: { include: { account: { select: { code: true, name: true } }, party: { select: { name: true } } } } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    take: 1000,
  });
  return { from, to, entries: data };
}

/** Invoice-wise outstanding, bucketed by days past due (due date = invoice date + party credit days). */
export async function aging(companyId, kind, query) {
  const asOf = query.asOf ? new Date(query.asOf) : new Date(new Date().toISOString().slice(0, 10));
  const model = kind === "payable" ? "purchaseInvoice" : "salesInvoice";
  const invoices = await prisma[model].findMany({
    where: { companyId, status: "CONFIRMED", date: { lte: asOf } },
    include: { party: { select: { id: true, name: true, paymentTermsDays: true, phone: true } } },
    orderBy: { date: "asc" },
  });
  const BUCKETS = ["notDue", "d0_30", "d31_60", "d61_90", "d90plus"];
  const byParty = {};
  const totals = Object.fromEntries([...BUCKETS, "total"].map((b) => [b, 0]));
  const rows = [];
  for (const inv of invoices) {
    const outstanding = round2(Number(inv.grandTotal) - Number(inv.paidAmount));
    if (outstanding <= 0) continue;
    const due = new Date(inv.date.getTime() + (inv.party.paymentTermsDays || 0) * DAY);
    const overdue = Math.floor((asOf - due) / DAY);
    const bucket = overdue <= 0 ? "notDue" : overdue <= 30 ? "d0_30" : overdue <= 60 ? "d31_60" : overdue <= 90 ? "d61_90" : "d90plus";
    rows.push({ id: inv.id, number: inv.number, date: inv.date, dueDate: due, party: inv.party, grandTotal: Number(inv.grandTotal), paid: Number(inv.paidAmount), outstanding, overdueDays: Math.max(0, overdue), bucket });
    const p = (byParty[inv.party.id] ||= { party: inv.party, ...Object.fromEntries([...BUCKETS, "total"].map((b) => [b, 0])), invoices: 0 });
    p[bucket] = round2(p[bucket] + outstanding);
    p.total = round2(p.total + outstanding);
    p.invoices += 1;
    totals[bucket] = round2(totals[bucket] + outstanding);
    totals.total = round2(totals.total + outstanding);
  }
  return { asOf, kind, parties: Object.values(byParty).sort((a, b) => b.total - a.total), invoices: rows, totals };
}

/**
 * GST summary in GSTR-3B shape: outward and inward tax by rate, then ITC set-off in the
 * statutory order (IGST credit → IGST, CGST, SGST; CGST credit → CGST, IGST; SGST credit → SGST, IGST).
 */
export async function gstSummary(companyId, query) {
  const { from, to } = await period(companyId, query);
  const docWhere = { companyId, status: "CONFIRMED", date: { gte: from, lte: to } };
  async function byRate(lineModel, rel) {
    const rows = await prisma[lineModel].groupBy({
      by: ["taxRate"],
      where: { [rel]: docWhere },
      _sum: { taxable: true, cgst: true, sgst: true, igst: true },
    });
    return Object.fromEntries(rows.map((r) => [Number(r.taxRate), {
      taxable: Number(r._sum.taxable || 0), cgst: Number(r._sum.cgst || 0), sgst: Number(r._sum.sgst || 0), igst: Number(r._sum.igst || 0),
    }]));
  }
  const [si, sr, pi, pr] = await Promise.all([
    byRate("salesInvoiceLine", "invoice"),
    byRate("salesReturnLine", "return"),
    byRate("purchaseInvoiceLine", "invoice"),
    byRate("purchaseReturnLine", "return"),
  ]);
  function net(plus, minus) {
    const rates = [...new Set([...Object.keys(plus), ...Object.keys(minus)].map(Number))].sort((a, b) => a - b);
    const rows = rates.map((rate) => {
      const p = plus[rate] || {};
      const m = minus[rate] || {};
      const r = (k) => round2((p[k] || 0) - (m[k] || 0));
      const row = { rate, taxable: r("taxable"), cgst: r("cgst"), sgst: r("sgst"), igst: r("igst") };
      row.tax = round2(row.cgst + row.sgst + row.igst);
      return row;
    });
    const total = rows.reduce((t, r) => ({
      taxable: round2(t.taxable + r.taxable), cgst: round2(t.cgst + r.cgst), sgst: round2(t.sgst + r.sgst), igst: round2(t.igst + r.igst), tax: round2(t.tax + r.tax),
    }), { taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0 });
    return { rows, total };
  }
  const outward = net(si, sr);
  const inward = net(pi, pr);

  const liab = { igst: outward.total.igst, cgst: outward.total.cgst, sgst: outward.total.sgst };
  const credit = { igst: Math.max(0, inward.total.igst), cgst: Math.max(0, inward.total.cgst), sgst: Math.max(0, inward.total.sgst) };
  const setoff = [];
  function use(from, to) {
    const amt = round2(Math.min(credit[from], Math.max(0, liab[to])));
    if (amt > 0) {
      credit[from] = round2(credit[from] - amt);
      liab[to] = round2(liab[to] - amt);
      setoff.push({ credit: from.toUpperCase(), against: to.toUpperCase(), amount: amt });
    }
  }
  use("igst", "igst"); use("igst", "cgst"); use("igst", "sgst");
  use("cgst", "cgst"); use("cgst", "igst");
  use("sgst", "sgst"); use("sgst", "igst");
  const payable = { igst: round2(Math.max(0, liab.igst)), cgst: round2(Math.max(0, liab.cgst)), sgst: round2(Math.max(0, liab.sgst)) };
  payable.total = round2(payable.igst + payable.cgst + payable.sgst);
  const carryForward = { igst: credit.igst, cgst: credit.cgst, sgst: credit.sgst, total: round2(credit.igst + credit.cgst + credit.sgst) };
  return { from, to, outward, inward, setoff, payable, carryForward };
}

export async function bankReconciliation(companyId, accountId, query) {
  const asOf = query.asOf ? new Date(query.asOf) : new Date(new Date().toISOString().slice(0, 10));
  const account = await prisma.account.findFirst({ where: { id: accountId, companyId } });
  if (!account) throw new AppError(404, "NOT_FOUND", "Account not found");
  if (!account.isBank) throw new AppError(400, "INVALID", "Bank reconciliation is only for bank accounts");
  const [book, lines] = await Promise.all([
    prisma.journalLine.aggregate({ where: { companyId, accountId, entry: { date: { lte: asOf } } }, _sum: { debit: true, credit: true } }),
    prisma.journalLine.findMany({
      where: {
        companyId,
        accountId,
        entry: { date: { lte: asOf } },
        OR: [{ clearedDate: null }, { clearedDate: { gt: asOf } }],
      },
      include: { entry: { select: { number: true, date: true, narration: true, refNumber: true, voucherType: true } }, party: { select: { name: true } } },
    }),
  ]);
  lines.sort((a, b) => a.entry.date - b.entry.date);
  const bookBalance = round2(Number(book._sum.debit || 0) - Number(book._sum.credit || 0));
  const unclearedDeposits = round2(lines.reduce((s, l) => s + Number(l.debit), 0));
  const unclearedPayments = round2(lines.reduce((s, l) => s + Number(l.credit), 0));
  return {
    asOf, account,
    bookBalance,
    unclearedDeposits,
    unclearedPayments,
    // What the bank statement should show once uncleared items are excluded.
    bankBalance: round2(bookBalance - unclearedDeposits + unclearedPayments),
    lines: lines.map((l) => ({
      id: l.id, date: l.entry.date, number: l.entry.number, refNumber: l.entry.refNumber, voucherType: l.entry.voucherType,
      narration: l.narration || l.entry.narration, party: l.party?.name, debit: Number(l.debit), credit: Number(l.credit), clearedDate: l.clearedDate,
    })),
  };
}

/** P&L side by side for every branch (plus entries without a branch) and the company total. */
export async function branchProfitAndLoss(companyId, query) {
  const branches = await prisma.branch.findMany({ where: { companyId }, orderBy: [{ isHeadOffice: "desc" }, { name: "asc" }] });
  const cols = [];
  for (const b of branches) {
    const warehouseIds = (await prisma.warehouse.findMany({ where: { companyId, branchId: b.id }, select: { id: true } })).map((w) => w.id);
    cols.push({ id: b.id, name: b.name, pl: await profitAndLoss(companyId, query, { entry: { branchId: b.id }, line: {}, warehouseIds, label: b.name }) });
  }
  const unassignedWh = (await prisma.warehouse.findMany({ where: { companyId, branchId: null }, select: { id: true } })).map((w) => w.id);
  const un = await profitAndLoss(companyId, query, { entry: { branchId: null }, line: {}, warehouseIds: unassignedWh, label: "Not assigned" });
  if (un.totals.tradingIncome || un.totals.tradingExpense || un.totals.indirectIncome || un.totals.indirectExpense || un.trading.openingStock || un.trading.closingStock) {
    cols.push({ id: "none", name: "Not assigned (HO common)", pl: un });
  }
  const total = await profitAndLoss(companyId, query, { entry: {}, line: {}, warehouseIds: null, label: null });
  const metric = (pl) => {
    const g = (list, names) => round2(list.filter((x) => names.includes(x.group)).reduce((s, x) => s + x.total, 0));
    return {
      sales: g(pl.trading.income, ["Sales Accounts"]),
      otherDirectIncome: g(pl.trading.income, ["Direct Incomes"]),
      purchases: g(pl.trading.expense, ["Purchase Accounts"]),
      directExpenses: g(pl.trading.expense, ["Direct Expenses"]),
      openingStock: pl.trading.openingStock,
      closingStock: pl.trading.closingStock,
      grossProfit: pl.totals.grossProfit,
      indirectIncome: pl.totals.indirectIncome,
      indirectExpense: pl.totals.indirectExpense,
      netProfit: pl.totals.netProfit,
    };
  };
  return {
    from: total.from, to: total.to,
    columns: [...cols.map((c) => ({ id: c.id, name: c.name, ...metric(c.pl) })), { id: "total", name: "Company total", ...metric(total) }],
  };
}

/** P&L per cost centre (income & expense lines tagged with a cost centre). */
export async function costCentreReport(companyId, query) {
  const { from, to } = await period(companyId, query);
  const centres = await prisma.costCentre.findMany({ where: { companyId }, orderBy: { code: "asc" } });
  const rows = await prisma.journalLine.groupBy({
    by: ["costCentreId", "accountId"],
    where: { companyId, entry: { date: { gte: from, lte: to } }, account: { type: { in: ["INCOME", "EXPENSE"] } } },
    _sum: { debit: true, credit: true },
  });
  const accounts = await prisma.account.findMany({ where: { companyId, type: { in: ["INCOME", "EXPENSE"] } } });
  const acc = Object.fromEntries(accounts.map((a) => [a.id, a]));
  const out = {};
  for (const r of rows) {
    const k = r.costCentreId || "none";
    const a = acc[r.accountId];
    if (!a) continue;
    out[k] ||= { income: 0, expense: 0, accounts: {} };
    const amt = round2((Number(r._sum.debit || 0) - Number(r._sum.credit || 0)) * (a.type === "EXPENSE" ? 1 : -1));
    if (a.type === "INCOME") out[k].income = round2(out[k].income + amt);
    else out[k].expense = round2(out[k].expense + amt);
    out[k].accounts[a.id] = { id: a.id, name: a.name, type: a.type, amount: round2((out[k].accounts[a.id]?.amount || 0) + amt) };
  }
  const list = [...centres.map((c) => ({ id: c.id, code: c.code, name: c.name, isActive: c.isActive })), { id: "none", code: "—", name: "No cost centre" }]
    .map((c) => {
      const v = out[c.id] || { income: 0, expense: 0, accounts: {} };
      return { ...c, income: v.income, expense: v.expense, net: round2(v.income - v.expense), accounts: Object.values(v.accounts).filter((x) => x.amount).sort((a, b) => b.amount - a.amount) };
    })
    .filter((c) => c.id !== "none" || c.income || c.expense);
  return { from, to, rows: list };
}
