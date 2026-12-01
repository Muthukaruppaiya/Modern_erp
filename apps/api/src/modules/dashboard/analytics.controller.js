import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";

const n = (v) => Math.round(Number(v || 0) * 100) / 100;

/** Month keys "YYYY-MM" for the last `count` months, oldest first. */
function monthKeys(count) {
  const out = [];
  const d = new Date();
  d.setUTCDate(1);
  for (let i = count - 1; i >= 0; i--) {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(`${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

async function monthly(table, amountCol, companyId, from, statusCol = "status") {
  const rows = await prisma.$queryRaw`
    SELECT to_char(date, 'YYYY-MM') AS m, SUM(${Prisma.raw(`"${amountCol}"`)})::float AS v, COUNT(*)::int AS c
    FROM ${Prisma.raw(`"${table}"`)}
    WHERE company_id = ${companyId} AND date >= ${from} AND ${Prisma.raw(`"${statusCol}"`)}::text = 'CONFIRMED'
    GROUP BY 1`;
  return Object.fromEntries(rows.map((r) => [r.m, { v: n(r.v), c: r.c }]));
}

export function analyticsRoutes(router) {
  router.get("/analytics", requireAuth, companyScope, requirePermission("dashboard.view"), asyncHandler(async (req, res) => {
    const months = Math.min(24, Math.max(3, Number(req.query.months) || 12));
    const keys = monthKeys(months);
    const from = new Date(`${keys[0]}-01T00:00:00Z`);
    const cid = req.companyId;

    const [sales, salesRet, purchases, purchaseRet, receipts, payments, topCustomers, topProducts, byCategory, dues] = await Promise.all([
      monthly("sales_invoices", "subtotal", cid, from),
      monthly("sales_returns", "subtotal", cid, from),
      monthly("purchase_invoices", "subtotal", cid, from),
      monthly("purchase_returns", "subtotal", cid, from),
      monthly("customer_payments", "amount", cid, from),
      monthly("supplier_payments", "amount", cid, from),
      prisma.$queryRaw`
        SELECT p.id, p.name, SUM(si.subtotal)::float AS v, COUNT(*)::int AS c
        FROM sales_invoices si JOIN parties p ON p.id = si.party_id
        WHERE si.company_id = ${cid} AND si.status::text = 'CONFIRMED' AND si.date >= ${from}
        GROUP BY p.id, p.name ORDER BY v DESC LIMIT 6`,
      prisma.$queryRaw`
        SELECT pr.id, pr.name, SUM(l.taxable)::float AS v, SUM(l.qty)::float AS q, MAX(u.code) AS uom
        FROM sales_invoice_lines l
        JOIN sales_invoices si ON si.id = l.invoice_id
        JOIN products pr ON pr.id = l.product_id
        LEFT JOIN uoms u ON u.id = pr.uom_id
        WHERE si.company_id = ${cid} AND si.status::text = 'CONFIRMED' AND si.date >= ${from}
        GROUP BY pr.id, pr.name ORDER BY v DESC LIMIT 6`,
      prisma.$queryRaw`
        SELECT COALESCE(c.name, 'Uncategorised') AS name, SUM(l.taxable)::float AS v
        FROM sales_invoice_lines l
        JOIN sales_invoices si ON si.id = l.invoice_id
        JOIN products pr ON pr.id = l.product_id
        LEFT JOIN product_categories c ON c.id = pr.category_id
        WHERE si.company_id = ${cid} AND si.status::text = 'CONFIRMED' AND si.date >= ${from}
        GROUP BY 1 ORDER BY v DESC LIMIT 8`,
      prisma.$queryRaw`
        SELECT
          (SELECT COALESCE(SUM(grand_total - paid_amount), 0)::float FROM sales_invoices WHERE company_id = ${cid} AND status::text = 'CONFIRMED') AS receivable,
          (SELECT COALESCE(SUM(grand_total - paid_amount), 0)::float FROM purchase_invoices WHERE company_id = ${cid} AND status::text = 'CONFIRMED') AS payable,
          (SELECT COALESCE(SUM(grand_total - paid_amount), 0)::float FROM sales_invoices WHERE company_id = ${cid} AND status::text = 'CONFIRMED' AND date < CURRENT_DATE - 30) AS overdue30`,
    ]);

    const series = keys.map((m) => ({
      month: m,
      sales: n((sales[m]?.v || 0) - (salesRet[m]?.v || 0)),
      invoices: sales[m]?.c || 0,
      purchases: n((purchases[m]?.v || 0) - (purchaseRet[m]?.v || 0)),
      receipts: receipts[m]?.v || 0,
      payments: payments[m]?.v || 0,
    }));
    const half = Math.floor(series.length / 2);
    const sum = (arr, k) => n(arr.reduce((s, r) => s + r[k], 0));
    const thisM = series[series.length - 1];
    const lastM = series[series.length - 2] || { sales: 0, purchases: 0 };

    res.json({
      data: {
        months: series,
        totals: {
          sales: sum(series, "sales"),
          purchases: sum(series, "purchases"),
          receipts: sum(series, "receipts"),
          payments: sum(series, "payments"),
          invoices: series.reduce((s, r) => s + r.invoices, 0),
          avgInvoice: series.reduce((s, r) => s + r.invoices, 0) ? n(sum(series, "sales") / series.reduce((s, r) => s + r.invoices, 0)) : 0,
          thisMonth: thisM.sales,
          lastMonth: lastM.sales,
          growth: lastM.sales ? n(((thisM.sales - lastM.sales) / lastM.sales) * 100) : null,
          recentHalf: sum(series.slice(half), "sales"),
          earlierHalf: sum(series.slice(0, half), "sales"),
        },
        topCustomers: topCustomers.map((r) => ({ id: r.id, name: r.name, value: n(r.v), count: r.c })),
        topProducts: topProducts.map((r) => ({ id: r.id, name: r.name, value: n(r.v), qty: n(r.q), uom: r.uom })),
        byCategory: byCategory.map((r) => ({ name: r.name, value: n(r.v) })),
        dues: { receivable: n(dues[0]?.receivable), payable: n(dues[0]?.payable), overdue30: n(dues[0]?.overdue30) },
      },
    });
  }));
}
