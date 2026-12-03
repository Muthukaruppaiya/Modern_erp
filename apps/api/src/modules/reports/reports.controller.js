import { Prisma } from "@prisma/client";
import { round2 } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { period } from "../finance/finance.reports.js";
import { refNumbers } from "../inventory/lots.controller.js";

/**
 * Additional accounting and stock reports. Stock figures come from the stock ledger (qty + value of every
 * movement, valued FIFO / weighted average), so they agree with the balance sheet.
 */
const scoped = [requireAuth, companyScope];
const DAY = 86400000;
const r3 = (n) => Math.round(Number(n || 0) * 1000) / 1000;
const n2 = (n) => round2(Number(n || 0));
const endOf = (to) => new Date(to.getTime() + DAY);
const wh = (q) => (q.warehouseId ? Prisma.sql`AND l.warehouse_id = ${String(q.warehouseId)}` : Prisma.empty);

async function productInfo(ids) {
  const ps = await prisma.product.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, name: true, sku: true, hsnSac: true, reorderLevel: true, purchasePrice: true, category: { select: { name: true } }, uom: { select: { code: true } } },
  });
  return Object.fromEntries(ps.map((p) => [p.id, p]));
}

export function reportRoutes(router) {
  const stockView = requirePermission("inventory.view");
  const finView = requirePermission("finance.view");

  // ---------------------------------------------------------------- STOCK SUMMARY (opening · in · out · closing)
  router.get("/reports/stock-summary", ...scoped, stockView, asyncHandler(async (req, res) => {
    const { from, to } = await period(req.companyId, req.query);
    const end = endOf(to);
    const rows = await prisma.$queryRaw`
      SELECT l.product_id AS "productId",
        COALESCE(SUM(CASE WHEN l.created_at < ${from} THEN l.qty_delta END), 0)::float AS oq,
        COALESCE(SUM(CASE WHEN l.created_at < ${from} THEN l.value END), 0)::float AS ov,
        COALESCE(SUM(CASE WHEN l.created_at >= ${from} AND l.qty_delta > 0 THEN l.qty_delta END), 0)::float AS iq,
        COALESCE(SUM(CASE WHEN l.created_at >= ${from} AND l.qty_delta > 0 THEN l.value END), 0)::float AS iv,
        COALESCE(SUM(CASE WHEN l.created_at >= ${from} AND l.qty_delta < 0 THEN -l.qty_delta END), 0)::float AS xq,
        COALESCE(SUM(CASE WHEN l.created_at >= ${from} AND l.qty_delta < 0 THEN -l.value END), 0)::float AS xv
      FROM stock_ledger l
      WHERE l.company_id = ${req.companyId} AND l.created_at < ${end} ${wh(req.query)}
      GROUP BY 1`;
    const info = await productInfo(rows.map((r) => r.productId));
    const data = rows.map((r) => {
      const p = info[r.productId] || {};
      const cq = r3(r.oq + r.iq - r.xq);
      const cv = n2(r.ov + r.iv - r.xv);
      return {
        productId: r.productId, sku: p.sku, name: p.name, category: p.category?.name || "Uncategorised", uom: p.uom?.code,
        openingQty: r3(r.oq), openingValue: n2(r.ov), inwardQty: r3(r.iq), inwardValue: n2(r.iv),
        outwardQty: r3(r.xq), outwardValue: n2(r.xv), closingQty: cq, closingValue: cv, rate: cq > 0 ? n2(cv / cq) : 0,
      };
    }).filter((r) => r.openingQty || r.inwardQty || r.outwardQty || r.closingQty).sort((a, b) => (a.category + a.name).localeCompare(b.category + b.name));
    const sum = (k) => n2(data.reduce((s, r) => s + r[k], 0));
    res.json({ data: { from, to, rows: data, totals: { openingValue: sum("openingValue"), inwardValue: sum("inwardValue"), outwardValue: sum("outwardValue"), closingValue: sum("closingValue") } } });
  }));

  // ---------------------------------------------------------------- ITEM STOCK LEDGER (with running balance)
  router.get("/reports/stock-ledger", ...scoped, stockView, asyncHandler(async (req, res) => {
    if (!req.query.productId) throw new AppError(400, "INVALID", "Choose an item");
    const { from, to } = await period(req.companyId, req.query);
    const productId = String(req.query.productId);
    const where = { companyId: req.companyId, productId, ...(req.query.warehouseId ? { warehouseId: String(req.query.warehouseId) } : {}) };
    const [open, moves, info] = await Promise.all([
      prisma.stockLedger.aggregate({ where: { ...where, createdAt: { lt: from } }, _sum: { qtyDelta: true, value: true } }),
      prisma.stockLedger.findMany({ where: { ...where, createdAt: { gte: from, lt: endOf(to) } }, include: { warehouse: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
      productInfo([productId]),
    ]);
    const refs = await refNumbers(moves);
    let q = r3(open._sum.qtyDelta), v = n2(open._sum.value);
    const rows = moves.map((m) => {
      q = r3(q + Number(m.qtyDelta)); v = n2(v + Number(m.value));
      const ref = refs[`${m.refType.replace(/_CANCEL$/, "")}:${m.refId}`];
      return {
        id: m.id, at: m.createdAt, type: m.txnType, refType: m.refType, number: ref?.number || null, party: ref?.party || null, path: ref?.path || null,
        warehouse: m.warehouse.name, inQty: Number(m.qtyDelta) > 0 ? r3(m.qtyDelta) : 0, outQty: Number(m.qtyDelta) < 0 ? r3(-m.qtyDelta) : 0,
        rate: n2(m.unitCost), value: n2(m.value), balanceQty: q, balanceValue: v, note: m.note,
      };
    });
    res.json({ data: { from, to, product: info[productId], opening: { qty: r3(open._sum.qtyDelta), value: n2(open._sum.value) }, rows, closing: { qty: q, value: v } } });
  }));

  // ---------------------------------------------------------------- WAREHOUSE-WISE STOCK
  router.get("/reports/stock-by-warehouse", ...scoped, stockView, asyncHandler(async (req, res) => {
    const asOf = req.query.asOf ? new Date(String(req.query.asOf)) : new Date(new Date().toISOString().slice(0, 10));
    const rows = await prisma.$queryRaw`
      SELECT l.product_id AS "productId", l.warehouse_id AS "warehouseId", SUM(l.qty_delta)::float AS q, SUM(l.value)::float AS v
      FROM stock_ledger l WHERE l.company_id = ${req.companyId} AND l.created_at < ${endOf(asOf)} GROUP BY 1, 2`;
    const [info, whs] = await Promise.all([productInfo(rows.map((r) => r.productId)), prisma.warehouse.findMany({ where: { companyId: req.companyId }, orderBy: { name: "asc" }, select: { id: true, name: true, branch: { select: { name: true } } } })]);
    const byProduct = {};
    for (const r of rows) {
      if (Math.abs(r.q) < 0.0005 && Math.abs(r.v) < 0.005) continue;
      const p = info[r.productId] || {};
      byProduct[r.productId] ||= { productId: r.productId, sku: p.sku, name: p.name, uom: p.uom?.code, category: p.category?.name || "Uncategorised", qty: {}, value: {}, totalQty: 0, totalValue: 0 };
      const x = byProduct[r.productId];
      x.qty[r.warehouseId] = r3(r.q); x.value[r.warehouseId] = n2(r.v);
      x.totalQty = r3(x.totalQty + r.q); x.totalValue = n2(x.totalValue + r.v);
    }
    const data = Object.values(byProduct).sort((a, b) => a.name.localeCompare(b.name));
    const used = whs.filter((w) => data.some((d) => d.qty[w.id] !== undefined));
    res.json({ data: { asOf, warehouses: used.map((w) => ({ id: w.id, name: w.name, branch: w.branch?.name || null, value: n2(data.reduce((s, d) => s + (d.value[w.id] || 0), 0)) })), rows: data, total: n2(data.reduce((s, d) => s + d.totalValue, 0)) } });
  }));

  // ---------------------------------------------------------------- STOCK AGEING (by receipt date of lots)
  router.get("/reports/stock-ageing", ...scoped, stockView, asyncHandler(async (req, res) => {
    const buckets = [[0, 30, "0–30 days"], [31, 60, "31–60"], [61, 90, "61–90"], [91, 180, "91–180"], [181, Infinity, "Over 180"]];
    const lots = await prisma.stockLot.findMany({ where: { companyId: req.companyId, qtyOnHand: { gt: 0 }, ...(req.query.warehouseId ? { warehouseId: String(req.query.warehouseId) } : {}) }, select: { productId: true, qtyOnHand: true, unitCost: true, receivedAt: true } });
    const info = await productInfo(lots.map((l) => l.productId));
    const today = new Date(new Date().toISOString().slice(0, 10));
    const by = {};
    for (const l of lots) {
      const age = Math.max(0, Math.floor((today - new Date(l.receivedAt.toISOString().slice(0, 10))) / DAY));
      const b = buckets.findIndex(([a, z]) => age >= a && age <= z);
      const p = info[l.productId] || {};
      by[l.productId] ||= { productId: l.productId, sku: p.sku, name: p.name, uom: p.uom?.code, qty: Array(buckets.length).fill(0), value: Array(buckets.length).fill(0), totalQty: 0, totalValue: 0, oldest: age };
      const x = by[l.productId];
      const val = Number(l.qtyOnHand) * Number(l.unitCost);
      x.qty[b] = r3(x.qty[b] + Number(l.qtyOnHand)); x.value[b] = n2(x.value[b] + val);
      x.totalQty = r3(x.totalQty + Number(l.qtyOnHand)); x.totalValue = n2(x.totalValue + val);
      x.oldest = Math.max(x.oldest, age);
    }
    const data = Object.values(by).sort((a, b) => b.oldest - a.oldest);
    res.json({ data: { buckets: buckets.map((b) => b[2]), rows: data, totals: buckets.map((_, i) => n2(data.reduce((s, d) => s + d.value[i], 0))), total: n2(data.reduce((s, d) => s + d.totalValue, 0)) } });
  }));

  // ---------------------------------------------------------------- SLOW / NON-MOVING ITEMS
  router.get("/reports/non-moving", ...scoped, stockView, asyncHandler(async (req, res) => {
    const days = Math.min(3650, Math.max(1, Number(req.query.days) || 90));
    const since = new Date(Date.now() - days * DAY);
    const rows = await prisma.$queryRaw`
      SELECT l.product_id AS "productId", SUM(l.qty_delta)::float AS q, SUM(l.value)::float AS v,
        MAX(CASE WHEN l.qty_delta < 0 AND l.txn_type::text IN ('SALE', 'PRODUCTION_ISSUE', 'PURCHASE_RETURN') THEN l.created_at END) AS "lastOut",
        MAX(CASE WHEN l.qty_delta > 0 THEN l.created_at END) AS "lastIn",
        COALESCE(SUM(CASE WHEN l.qty_delta < 0 AND l.txn_type::text IN ('SALE', 'PRODUCTION_ISSUE') AND l.created_at >= ${since} THEN -l.qty_delta END), 0)::float AS "usedQty"
      FROM stock_ledger l WHERE l.company_id = ${req.companyId} GROUP BY 1`;
    const info = await productInfo(rows.map((r) => r.productId));
    const data = rows.filter((r) => r.q > 0.0005 && (!r.lastOut || new Date(r.lastOut) < since)).map((r) => {
      const p = info[r.productId] || {};
      return {
        productId: r.productId, sku: p.sku, name: p.name, uom: p.uom?.code, category: p.category?.name || "Uncategorised", qty: r3(r.q), value: n2(r.v),
        lastOut: r.lastOut, lastIn: r.lastIn, idleDays: r.lastOut ? Math.floor((Date.now() - new Date(r.lastOut)) / DAY) : null, status: r.lastOut ? "SLOW" : "NEVER SOLD",
      };
    }).sort((a, b) => b.value - a.value);
    res.json({ data: { days, rows: data, total: n2(data.reduce((s, d) => s + d.value, 0)) } });
  }));

  // ---------------------------------------------------------------- SALES / PURCHASE REGISTER
  router.get("/reports/register/:kind", ...scoped, asyncHandler(async (req, res, next) => {
    const kind = req.params.kind;
    if (!["sales", "purchase"].includes(kind)) throw new AppError(404, "NOT_FOUND", "Unknown register");
    await new Promise((ok, bad) => requirePermission(kind === "sales" ? "sales.view" : "purchase.view")(req, res, (e) => (e ? bad(e) : ok())));
    const { from, to } = await period(req.companyId, req.query);
    const where = { companyId: req.companyId, status: "CONFIRMED", date: { gte: from, lte: to } };
    const inv = kind === "sales" ? "salesInvoice" : "purchaseInvoice";
    const ret = kind === "sales" ? "salesReturn" : "purchaseReturn";
    const [invoices, returns] = await Promise.all([
      prisma[inv].findMany({ where, include: { party: { select: { name: true, gstin: true, stateCode: true } } }, orderBy: [{ date: "asc" }, { number: "asc" }] }),
      prisma[ret].findMany({ where, include: { party: { select: { name: true, gstin: true, stateCode: true } } }, orderBy: [{ date: "asc" }, { number: "asc" }] }),
    ]);
    const row = (d, sign, type) => ({
      id: d.id, date: d.date, number: d.number, type, party: d.party.name, gstin: d.party.gstin || "", b2b: d.party.gstin ? "B2B" : kind === "sales" ? "B2C" : "Unregistered",
      state: d.party.stateCode || "", taxable: n2(sign * d.subtotal), cgst: n2(sign * d.cgst), sgst: n2(sign * d.sgst), igst: n2(sign * d.igst),
      tcs: n2(sign * (d.tcsAmount || 0)), tds: n2(sign * (d.tdsAmount || 0)), total: n2(sign * d.grandTotal),
      balance: d.paidAmount !== undefined ? n2(Number(d.grandTotal) - Number(d.paidAmount)) : null,
      path: `/${kind}/${type === "Invoice" ? "invoices" : "returns"}/${d.id}`,
    });
    const rows = [
      ...invoices.map((d) => row(d, 1, "Invoice")),
      ...returns.map((d) => row(d, -1, kind === "sales" ? "Credit note" : "Debit note")),
    ].sort((a, b) => new Date(a.date) - new Date(b.date) || a.number.localeCompare(b.number));
    const sum = (k, f = () => true) => n2(rows.filter(f).reduce((s, r) => s + r[k], 0));
    res.json({
      data: {
        from, to, rows,
        totals: { taxable: sum("taxable"), cgst: sum("cgst"), sgst: sum("sgst"), igst: sum("igst"), tcs: sum("tcs"), tds: sum("tds"), total: sum("total") },
        split: { b2b: sum("taxable", (r) => r.b2b === "B2B"), other: sum("taxable", (r) => r.b2b !== "B2B") },
      },
    });
  }));

  // ---------------------------------------------------------------- HSN SUMMARY (GSTR-1 table 12 style)
  router.get("/reports/hsn-summary", ...scoped, finView, asyncHandler(async (req, res) => {
    const { from, to } = await period(req.companyId, req.query);
    const kind = req.query.kind === "purchase" ? "purchase" : "sales";
    const [lineT, docT, retLineT, retDocT, fk] = kind === "sales"
      ? ["sales_invoice_lines", "sales_invoices", "sales_return_lines", "sales_returns", "invoice_id"]
      : ["purchase_invoice_lines", "purchase_invoices", "purchase_return_lines", "purchase_returns", "invoice_id"];
    const q = (lt, dt, fkey, sign) => prisma.$queryRaw`
      SELECT COALESCE(NULLIF(l.hsn_sac, ''), p.hsn_sac, '—') AS hsn, l.tax_rate::float AS rate, MAX(u.code) AS uqc, MAX(p.name) AS sample,
        ${sign}::int * SUM(l.qty)::float AS qty, ${sign}::int * SUM(l.taxable)::float AS taxable,
        ${sign}::int * SUM(l.cgst)::float AS cgst, ${sign}::int * SUM(l.sgst)::float AS sgst, ${sign}::int * SUM(l.igst)::float AS igst
      FROM ${Prisma.raw(lt)} l JOIN ${Prisma.raw(dt)} d ON d.id = l.${Prisma.raw(fkey)}
      JOIN products p ON p.id = l.product_id LEFT JOIN uoms u ON u.id = p.uom_id
      WHERE d.company_id = ${req.companyId} AND d.status::text = 'CONFIRMED' AND d.date >= ${from} AND d.date <= ${to}
      GROUP BY 1, 2`;
    const [plus, minus] = await Promise.all([q(lineT, docT, fk, 1), q(retLineT, retDocT, "return_id", -1)]);
    const by = {};
    for (const r of [...plus, ...minus]) {
      const k = `${r.hsn}|${r.rate}`;
      by[k] ||= { hsn: r.hsn, rate: r.rate, uqc: r.uqc || "OTH", description: r.sample, qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
      for (const f of ["qty", "taxable", "cgst", "sgst", "igst"]) by[k][f] = f === "qty" ? r3(by[k][f] + r[f]) : n2(by[k][f] + r[f]);
    }
    const rows = Object.values(by).map((r) => ({ ...r, tax: n2(r.cgst + r.sgst + r.igst), total: n2(r.taxable + r.cgst + r.sgst + r.igst) })).sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate);
    const sum = (k) => n2(rows.reduce((s, r) => s + r[k], 0));
    res.json({ data: { from, to, kind, rows, totals: { taxable: sum("taxable"), cgst: sum("cgst"), sgst: sum("sgst"), igst: sum("igst"), tax: sum("tax"), total: sum("total") } } });
  }));

  // ---------------------------------------------------------------- ITEM-WISE GROSS PROFIT
  router.get("/reports/item-profit", ...scoped, finView, asyncHandler(async (req, res) => {
    const { from, to } = await period(req.companyId, req.query);
    const [sales, cogs] = await Promise.all([
      prisma.$queryRaw`
        SELECT x.product_id AS "productId", SUM(x.q)::float AS qty, SUM(x.v)::float AS sales FROM (
          SELECT l.product_id, l.qty AS q, l.taxable AS v FROM sales_invoice_lines l JOIN sales_invoices d ON d.id = l.invoice_id
            WHERE d.company_id = ${req.companyId} AND d.status::text = 'CONFIRMED' AND d.date >= ${from} AND d.date <= ${to}
          UNION ALL
          SELECT l.product_id, -l.qty, -l.taxable FROM sales_return_lines l JOIN sales_returns d ON d.id = l.return_id
            WHERE d.company_id = ${req.companyId} AND d.status::text = 'CONFIRMED' AND d.date >= ${from} AND d.date <= ${to}
        ) x GROUP BY 1`,
      prisma.$queryRaw`
        SELECT s.product_id AS "productId", SUM(-s.value)::float AS cost FROM stock_ledger s
        WHERE s.company_id = ${req.companyId} AND (
          (s.ref_type = 'SALES_INVOICE' AND s.ref_id IN (SELECT id FROM sales_invoices WHERE company_id = ${req.companyId} AND status::text = 'CONFIRMED' AND date >= ${from} AND date <= ${to}))
          OR (s.ref_type = 'SALES_RETURN' AND s.ref_id IN (SELECT id FROM sales_returns WHERE company_id = ${req.companyId} AND status::text = 'CONFIRMED' AND date >= ${from} AND date <= ${to})))
        GROUP BY 1`,
    ]);
    const cost = Object.fromEntries(cogs.map((c) => [c.productId, c.cost]));
    const info = await productInfo(sales.map((s) => s.productId));
    const rows = sales.map((s) => {
      const p = info[s.productId] || {};
      const c = n2(cost[s.productId] || 0);
      const gp = n2(s.sales - c);
      return { productId: s.productId, sku: p.sku, name: p.name, category: p.category?.name || "Uncategorised", uom: p.uom?.code, qty: r3(s.qty), sales: n2(s.sales), cost: c, profit: gp, margin: s.sales ? Math.round((gp / s.sales) * 1000) / 10 : null, avgRate: s.qty ? n2(s.sales / s.qty) : 0 };
    }).sort((a, b) => b.profit - a.profit);
    const sum = (k) => n2(rows.reduce((t, r) => t + r[k], 0));
    const totals = { sales: sum("sales"), cost: sum("cost"), profit: sum("profit") };
    res.json({ data: { from, to, rows, totals: { ...totals, margin: totals.sales ? Math.round((totals.profit / totals.sales) * 1000) / 10 : null } } });
  }));

  // ---------------------------------------------------------------- CASH FLOW (direct method)
  router.get("/reports/cash-flow", ...scoped, finView, asyncHandler(async (req, res) => {
    const { from, to } = await period(req.companyId, req.query);
    const accounts = await prisma.account.findMany({ where: { companyId: req.companyId } });
    const acc = Object.fromEntries(accounts.map((a) => [a.id, a]));
    const cashIds = accounts.filter((a) => a.isCash || a.isBank).map((a) => a.id);
    const [openAgg, entries] = await Promise.all([
      prisma.journalLine.aggregate({ where: { companyId: req.companyId, accountId: { in: cashIds }, entry: { date: { lt: from } } }, _sum: { debit: true, credit: true } }),
      prisma.journalEntry.findMany({ where: { companyId: req.companyId, date: { gte: from, lte: to }, lines: { some: { accountId: { in: cashIds } } } }, include: { lines: true } }),
    ]);
    const INVEST = ["Fixed Assets", "Investments", "Deposits (Asset)"];
    const FINANCE = ["Capital Account", "Secured Loans", "Unsecured Loans", "Reserves & Surplus"];
    const label = (a) => (a.systemKey === "AR" ? "Receipts from / refunds to customers" : a.systemKey === "AP" ? "Payments to / refunds from suppliers" : a.name);
    const sections = { Operating: {}, Investing: {}, Financing: {} };
    for (const e of entries) {
      const cashNet = e.lines.filter((l) => cashIds.includes(l.accountId)).reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0);
      if (Math.abs(cashNet) < 0.005) continue; // cash ↔ bank transfers net to zero
      const others = e.lines.filter((l) => !cashIds.includes(l.accountId));
      const otherTotal = others.reduce((s, l) => s + Number(l.debit) + Number(l.credit), 0) || 1;
      for (const l of others) {
        const a = acc[l.accountId];
        const share = (cashNet * (Number(l.debit) + Number(l.credit))) / otherTotal;
        const sec = INVEST.includes(a.group) ? "Investing" : FINANCE.includes(a.group) ? "Financing" : "Operating";
        const k = label(a);
        sections[sec][k] ||= { name: k, group: a.group, inflow: 0, outflow: 0 };
        if (share > 0) sections[sec][k].inflow = n2(sections[sec][k].inflow + share);
        else sections[sec][k].outflow = n2(sections[sec][k].outflow - share);
      }
    }
    const opening = n2(Number(openAgg._sum.debit || 0) - Number(openAgg._sum.credit || 0));
    const out = Object.entries(sections).map(([name, rows]) => {
      const list = Object.values(rows).sort((a, b) => b.inflow + b.outflow - (a.inflow + a.outflow));
      return { name, rows: list, inflow: n2(list.reduce((s, r) => s + r.inflow, 0)), outflow: n2(list.reduce((s, r) => s + r.outflow, 0)), net: n2(list.reduce((s, r) => s + r.inflow - r.outflow, 0)) };
    });
    const net = n2(out.reduce((s, x) => s + x.net, 0));
    res.json({ data: { from, to, opening, sections: out, net, closing: n2(opening + net) } });
  }));

  // ---------------------------------------------------------------- EXPENSE ANALYSIS (head × month)
  router.get("/reports/expense-analysis", ...scoped, finView, asyncHandler(async (req, res) => {
    const { from, to } = await period(req.companyId, req.query);
    const rows = await prisma.$queryRaw`
      SELECT l.account_id AS "accountId", to_char(e.date, 'YYYY-MM') AS m, SUM(l.debit - l.credit)::float AS v
      FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
      WHERE l.company_id = ${req.companyId} AND a.type::text = 'EXPENSE' AND e.date >= ${from} AND e.date <= ${to}
      GROUP BY 1, 2`;
    const months = [];
    for (let d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1)); d <= to; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) months.push(d.toISOString().slice(0, 7));
    const accounts = await prisma.account.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.accountId))] } }, select: { id: true, name: true, group: true, code: true } });
    const by = Object.fromEntries(accounts.map((a) => [a.id, { accountId: a.id, code: a.code, name: a.name, group: a.group, months: Object.fromEntries(months.map((m) => [m, 0])), total: 0 }]));
    for (const r of rows) { by[r.accountId].months[r.m] = n2(r.v); by[r.accountId].total = n2(by[r.accountId].total + r.v); }
    const data = Object.values(by).filter((r) => r.total).sort((a, b) => b.total - a.total);
    const total = n2(data.reduce((s, r) => s + r.total, 0));
    res.json({ data: { from, to, months, rows: data.map((r) => ({ ...r, share: total ? Math.round((r.total / total) * 1000) / 10 : 0 })), monthTotals: Object.fromEntries(months.map((m) => [m, n2(data.reduce((s, r) => s + r.months[m], 0))])), total } });
  }));
}
