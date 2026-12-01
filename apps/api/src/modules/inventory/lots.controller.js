import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { valuationMethod } from "../../lib/stock.js";
import { companySettings } from "../../lib/companySettings.js";

const scoped = [requireAuth, companyScope];
const DAY = 86400000;
const r3 = (n) => Math.round(Number(n) * 1000) / 1000;
const r2 = (n) => Math.round(Number(n) * 100) / 100;
const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);

export function expiryState(lot, warnDays = 30) {
  if (!lot.expiryDate) return "NONE";
  const days = Math.floor((new Date(lot.expiryDate) - today()) / DAY);
  if (days < 0) return "EXPIRED";
  if (days <= warnDays) return "EXPIRING";
  return "OK";
}

/** Document number for a stock reference (for traceability screens). */
const REF_MODELS = {
  GRN: ["grn", "/purchase/grns"], SALES_INVOICE: ["salesInvoice", "/sales/invoices"], SALES_RETURN: ["salesReturn", "/sales/returns"],
  PURCHASE_RETURN: ["purchaseReturn", "/purchase/returns"], STOCK_ADJUSTMENT: ["stockAdjustment", null], STOCK_TRANSFER: ["stockTransfer", null],
  WORK_ORDER: ["workOrder", "/production/work-orders"], QC: ["qcInspection", "/qc"],
};
async function refNumbers(rows) {
  const out = {};
  const by = {};
  for (const r of rows) {
    const base = r.refType.replace(/_CANCEL$/, "");
    if (REF_MODELS[base]) (by[base] ||= new Set()).add(r.refId);
  }
  await Promise.all(Object.entries(by).map(async ([t, ids]) => {
    const [model] = REF_MODELS[t];
    const docs = await prisma[model].findMany({ where: { id: { in: [...ids] } }, select: { id: true, number: true, ...(model === "grn" || model.endsWith("Invoice") || model.endsWith("Return") ? { party: { select: { name: true } } } : {}) } });
    for (const d of docs) out[`${t}:${d.id}`] = { number: d.number, party: d.party?.name || null, path: REF_MODELS[t][1] ? `${REF_MODELS[t][1]}/${d.id}` : null };
  }));
  return out;
}

export function lotRoutes(router) {
  // ------------------------------------------------------------- product tracking settings
  router.patch("/inventory/products/:id/tracking", ...scoped, requirePermission("inventory.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      trackingMode: z.enum(["NONE", "BATCH", "SERIAL"]).optional(),
      hasExpiry: z.boolean().optional(),
      shelfLifeDays: z.number().int().min(1).max(36500).optional().nullable(),
      qcRequired: z.boolean().optional(),
      qcParams: z.array(z.object({ name: z.string().min(1).max(80), spec: z.string().max(200).optional() })).max(40).optional(),
    }).parse(req.body);
    const p = await prisma.product.findFirst({ where: { id: req.params.id, companyId: req.companyId, deletedAt: null } });
    if (!p) throw new AppError(404, "NOT_FOUND", "Product not found");
    if (body.trackingMode === "SERIAL" && p.trackingMode !== "SERIAL") {
      const onHand = await prisma.stockLot.aggregate({ where: { productId: p.id, qtyOnHand: { gt: 0 }, serialNo: null }, _sum: { qtyOnHand: true } });
      if (Number(onHand._sum.qtyOnHand || 0) > 0) {
        throw new AppError(400, "INVALID", `Serial tracking needs every unit to have a serial. ${r3(onHand._sum.qtyOnHand)} unit(s) in stock have none — issue them out (adjustment) and receive them again with serial numbers.`);
      }
    }
    if (p.type === "SERVICE" && (body.trackingMode && body.trackingMode !== "NONE")) throw new AppError(400, "INVALID", "Services carry no stock");
    const data = await prisma.product.update({ where: { id: p.id }, data: body });
    res.json({ data });
  }));

  // ------------------------------------------------------------- batches & expiry
  router.get("/inventory/lots", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const warn = Number(companySettings(req.company).inventory.expiryWarnDays || 30);
    const where = { companyId: req.companyId, qtyOnHand: { gt: 0 } };
    if (req.query.productId) where.productId = String(req.query.productId);
    if (req.query.warehouseId) where.warehouseId = String(req.query.warehouseId);
    const f = String(req.query.filter || "all");
    if (f === "expired") where.expiryDate = { lt: today() };
    if (f === "expiring") where.expiryDate = { gte: today(), lte: new Date(today().getTime() + warn * DAY) };
    if (f === "qc") where.qcStatus = "PENDING";
    if (f === "rejected") where.qcStatus = "REJECTED";
    if (f === "tracked") where.OR = [{ batchNo: { not: null } }, { serialNo: { not: null } }, { expiryDate: { not: null } }];
    const q = req.query.q ? String(req.query.q) : "";
    if (q) where.AND = [{ OR: [{ batchNo: { contains: q, mode: "insensitive" } }, { serialNo: { contains: q, mode: "insensitive" } }, { product: { name: { contains: q, mode: "insensitive" } } }] }];
    const rows = await prisma.stockLot.findMany({
      where,
      include: { product: { select: { id: true, name: true, sku: true, trackingMode: true, hasExpiry: true, uom: { select: { code: true } } } }, warehouse: { select: { id: true, name: true, code: true } } },
      orderBy: [{ expiryDate: { sort: "asc", nulls: "last" } }, { receivedAt: "asc" }],
      take: 1000,
    });
    const data = rows.map((l) => ({
      ...l,
      qtyOnHand: Number(l.qtyOnHand),
      value: r2(Number(l.qtyOnHand) * Number(l.unitCost)),
      expiry: expiryState(l, warn),
      daysLeft: l.expiryDate ? Math.floor((new Date(l.expiryDate) - today()) / DAY) : null,
    }));
    res.json({ data, warnDays: warn });
  }));

  /** Pickable stock for a product in a warehouse, grouped by batch (for invoice / transfer line pickers). */
  router.get("/inventory/lots/available", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const productId = String(req.query.productId || "");
    const warehouseId = String(req.query.warehouseId || "");
    if (!productId || !warehouseId) throw new AppError(400, "INVALID", "productId and warehouseId are required");
    const lots = await prisma.stockLot.findMany({
      where: { companyId: req.companyId, productId, warehouseId, qtyOnHand: { gt: 0 }, qcStatus: "ACCEPTED" },
      orderBy: [{ expiryDate: { sort: "asc", nulls: "last" } }, { receivedAt: "asc" }],
    });
    const usable = lots.filter((l) => !l.expiryDate || l.expiryDate >= today());
    const batches = {};
    for (const l of usable) {
      const k = l.batchNo || "";
      batches[k] ||= { batchNo: l.batchNo, expiryDate: l.expiryDate, mfgDate: l.mfgDate, qty: 0, serials: [] };
      batches[k].qty = r3(batches[k].qty + Number(l.qtyOnHand));
      if (l.serialNo) batches[k].serials.push(l.serialNo);
    }
    const held = await prisma.stockLot.aggregate({ where: { companyId: req.companyId, productId, warehouseId, qtyOnHand: { gt: 0 }, qcStatus: { not: "ACCEPTED" } }, _sum: { qtyOnHand: true } });
    res.json({
      data: Object.values(batches),
      total: r3(usable.reduce((s, l) => s + Number(l.qtyOnHand), 0)),
      expired: r3(lots.filter((l) => l.expiryDate && l.expiryDate < today()).reduce((s, l) => s + Number(l.qtyOnHand), 0)),
      held: r3(held._sum.qtyOnHand || 0),
    });
  }));

  /** Batch / serial traceability: where it came from and where every unit went. */
  router.get("/inventory/trace", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const batchNo = req.query.batchNo ? String(req.query.batchNo) : null;
    const serialNo = req.query.serialNo ? String(req.query.serialNo) : null;
    if (!batchNo && !serialNo) throw new AppError(400, "INVALID", "Give a batch or serial number");
    const lots = await prisma.stockLot.findMany({
      where: { companyId: req.companyId, ...(batchNo ? { batchNo } : {}), ...(serialNo ? { serialNo } : {}), ...(req.query.productId ? { productId: String(req.query.productId) } : {}) },
      include: { product: { select: { id: true, name: true, sku: true } }, warehouse: { select: { name: true } }, moves: { orderBy: { createdAt: "asc" } } },
    });
    const allMoves = lots.flatMap((l) => l.moves.map((m) => ({ ...m, lot: l })));
    const refs = await refNumbers(allMoves);
    const moves = allMoves
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((m) => {
        const base = m.refType.replace(/_CANCEL$/, "");
        const ref = refs[`${base}:${m.refId}`];
        return {
          at: m.createdAt, qty: Number(m.qtyDelta), refType: m.refType, number: ref?.number || null, party: ref?.party || null, path: ref?.path || null,
          product: m.lot.product.name, warehouse: m.lot.warehouse.name, batchNo: m.lot.batchNo, serialNo: m.lot.serialNo,
        };
      });
    res.json({
      data: {
        lots: lots.map(({ moves: _m, ...l }) => ({ ...l, qtyOnHand: Number(l.qtyOnHand), qtyIn: Number(l.qtyIn) })),
        moves,
        soldTo: [...new Set(moves.filter((m) => m.refType === "SALES_INVOICE" && m.party).map((m) => m.party))],
      },
    });
  }));

  // ------------------------------------------------------------- valuation
  /** Stock value by product from the stock ledger (the same figures the P&L and balance sheet use). */
  router.get("/inventory/valuation", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const asOf = req.query.asOf ? new Date(`${String(req.query.asOf).slice(0, 10)}T00:00:00Z`) : today();
    const end = new Date(asOf.getTime() + DAY);
    const where = { companyId: req.companyId, createdAt: { lt: end } };
    if (req.query.warehouseId) where.warehouseId = String(req.query.warehouseId);
    const rows = await prisma.stockLedger.groupBy({ by: ["productId"], where, _sum: { qtyDelta: true, value: true } });
    const products = await prisma.product.findMany({
      where: { id: { in: rows.map((r) => r.productId) } },
      select: { id: true, name: true, sku: true, purchasePrice: true, category: { select: { name: true } }, uom: { select: { code: true } } },
    });
    const byId = Object.fromEntries(products.map((p) => [p.id, p]));
    const data = rows
      .map((r) => {
        const qty = r3(r._sum.qtyDelta || 0);
        const value = r2(r._sum.value || 0);
        const p = byId[r.productId];
        return { productId: r.productId, name: p?.name, sku: p?.sku, category: p?.category?.name || "—", uom: p?.uom?.code, qty, value, avgCost: qty > 0 ? r2(value / qty) : 0, purchasePrice: Number(p?.purchasePrice || 0) };
      })
      .filter((r) => Math.abs(r.qty) > 0.0005 || Math.abs(r.value) > 0.005)
      .sort((a, b) => b.value - a.value);
    res.json({
      data,
      method: valuationMethod(req.company),
      asOf,
      total: r2(data.reduce((s, r) => s + r.value, 0)),
    });
  }));

  /** Tiles for the inventory and home dashboards. */
  router.get("/inventory/alerts", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const warn = Number(companySettings(req.company).inventory.expiryWarnDays || 30);
    const base = { companyId: req.companyId, qtyOnHand: { gt: 0 } };
    const agg = async (where) => {
      const lots = await prisma.stockLot.findMany({ where: { ...base, ...where }, select: { qtyOnHand: true, unitCost: true } });
      return { lots: lots.length, qty: r3(lots.reduce((s, l) => s + Number(l.qtyOnHand), 0)), value: r2(lots.reduce((s, l) => s + Number(l.qtyOnHand) * Number(l.unitCost), 0)) };
    };
    const [expired, expiring, qc, rejected, pendingQc] = await Promise.all([
      agg({ expiryDate: { lt: today() } }),
      agg({ expiryDate: { gte: today(), lte: new Date(today().getTime() + warn * DAY) } }),
      agg({ qcStatus: "PENDING" }),
      agg({ qcStatus: "REJECTED" }),
      prisma.qcInspection.count({ where: { companyId: req.companyId, status: "PENDING" } }),
    ]);
    res.json({ data: { expired, expiring, qc, rejected, pendingQc, warnDays: warn } });
  }));
}
