import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";

export function dashboardRoutes(router) {
  router.get(
    "/dashboard/summary",
    requireAuth,
    companyScope,
    requirePermission("dashboard.view"),
    asyncHandler(async (req, res) => {
      const from = req.query.from ? new Date(req.query.from) : new Date(new Date().getFullYear(), 3, 1);
      const to = req.query.to ? new Date(req.query.to) : new Date();
      const companyId = req.companyId;
      const confirmed = { companyId, status: "CONFIRMED", date: { gte: from, lte: to } };

      const monthStart = new Date();
      monthStart.setMonth(monthStart.getMonth() - 7);
      monthStart.setDate(1);

      const [sales, purchases, stocks, products, recentSales, recentPurchases, monthlyInvoices, openSales] = await Promise.all([
        prisma.salesInvoice.aggregate({ where: confirmed, _sum: { grandTotal: true } }),
        prisma.purchaseInvoice.aggregate({ where: confirmed, _sum: { grandTotal: true } }),
        prisma.warehouseStock.findMany({
          where: { product: { companyId } },
          include: { product: true },
        }),
        prisma.product.findMany({
          where: { companyId, deletedAt: null, type: "GOODS" },
          include: { stocks: true },
        }),
        prisma.salesInvoice.findMany({
          where: { companyId },
          orderBy: { createdAt: "desc" },
          take: 8,
          include: { party: true },
        }),
        prisma.purchaseInvoice.findMany({
          where: { companyId },
          orderBy: { createdAt: "desc" },
          take: 8,
          include: { party: true },
        }),
        prisma.salesInvoice.findMany({
          where: { companyId, status: "CONFIRMED", date: { gte: monthStart } },
          select: { date: true, grandTotal: true },
        }),
        prisma.salesInvoice.findMany({
          where: { companyId, status: "CONFIRMED" },
          select: { grandTotal: true, paidAmount: true },
        }),
      ]);

      // Stock value from the stock ledger (FIFO / weighted average), same as the balance sheet.
      const inventoryValue = Number((await prisma.stockLedger.aggregate({ where: { companyId }, _sum: { value: true } }))._sum.value || 0);
      const lowStock = products.filter((p) => {
        const qty = p.stocks.reduce((a, b) => a + Number(b.qtyOnHand), 0);
        return qty <= Number(p.reorderLevel);
      });

      const recent = [
        ...recentSales.map((d) => ({
          id: d.id,
          type: "Sales invoice",
          number: d.number,
          party: d.party.name,
          amount: d.grandTotal,
          status: d.status,
          date: d.date,
        })),
        ...recentPurchases.map((d) => ({
          id: d.id,
          type: "Purchase invoice",
          number: d.number,
          party: d.party.name,
          amount: d.grandTotal,
          status: d.status,
          date: d.date,
        })),
      ]
        .sort((a, b) => new Date(b.date) - new Date(a.date))
        .slice(0, 10);

      const months = [];
      for (let i = 7; i >= 0; i -= 1) {
        const d = new Date();
        d.setMonth(d.getMonth() - i);
        const key = `${d.getFullYear()}-${d.getMonth()}`;
        months.push({
          key,
          label: d.toLocaleString("en-IN", { month: "short" }),
          value: 0,
        });
      }
      monthlyInvoices.forEach((inv) => {
        const d = new Date(inv.date);
        const key = `${d.getFullYear()}-${d.getMonth()}`;
        const row = months.find((m) => m.key === key);
        if (row) row.value += Number(inv.grandTotal);
      });
      const receivable = openSales.reduce(
        (s, r) => s + Math.max(0, Number(r.grandTotal) - Number(r.paidAmount)),
        0
      );

      res.json({
        data: {
          totalSales: Number(sales._sum.grandTotal || 0),
          totalPurchases: Number(purchases._sum.grandTotal || 0),
          inventoryValue: Math.round(inventoryValue * 100) / 100,
          lowStockCount: lowStock.length,
          receivable: Math.round(receivable * 100) / 100,
          monthlySales: months.map(({ label, value }) => ({ label, value: Math.round(value * 100) / 100 })),
          recent,
        },
      });
    })
  );
}
