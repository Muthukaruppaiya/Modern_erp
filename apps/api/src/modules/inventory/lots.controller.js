import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { lotsForRef, valuationMethod } from "../../lib/stock.js";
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
  WORK_ORDER: ["workOrder", "/production/work-orders"], QC: ["qcInspection", "/qc"], QC_DEDUCTION: ["qcInspection", "/qc"],
};
export async function refNumbers(rows) {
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

async function binMap(ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return {};
  const bins = await prisma.storageBin.findMany({ where: { id: { in: list } }, select: { id: true, code: true, name: true } });
  return Object.fromEntries(bins.map((b) => [b.id, b]));
}

/**
 * Batch genealogy. backward(): where a lot came from — through production (the raw-material lots a work order
 * consumed), transfers and QC splits — down to the supplier's GRN. forward(): where it went — into which
 * production batches, to which customers.
 */
async function lotView(lot, refs) {
  const p = await prisma.product.findUnique({ where: { id: lot.productId }, select: { name: true, sku: true, uom: { select: { code: true } } } });
  const w = await prisma.warehouse.findUnique({ where: { id: lot.warehouseId }, select: { name: true } });
  const src = refs[`${lot.sourceType}:${lot.sourceId}`];
  return {
    lotId: lot.id, product: p?.name, sku: p?.sku, uom: p?.uom?.code, batchNo: lot.batchNo, serialNo: lot.serialNo, warehouse: w?.name,
    qtyIn: Number(lot.qtyIn), qtyOnHand: Number(lot.qtyOnHand), expiryDate: lot.expiryDate, receivedAt: lot.receivedAt, qcStatus: lot.qcStatus,
    sourceType: lot.sourceType, source: src ? { number: src.number, party: src.party, path: src.path } : null,
  };
}

async function backward(lotId, seen = new Set(), depth = 0) {
  if (seen.has(lotId) || depth > 8) return null;
  seen.add(lotId);
  const lot = await prisma.stockLot.findUnique({ where: { id: lotId } });
  if (!lot) return null;
  const refs = await refNumbers([{ refType: lot.sourceType, refId: lot.sourceId }]);
  const node = { ...(await lotView(lot, refs)), inputs: [] };
  let inputLotIds = [];
  if (lot.sourceType === "WORK_ORDER") {
    // Raw-material lots the work order consumed.
    const moves = await prisma.stockLotMove.findMany({ where: { refType: "WORK_ORDER", refId: lot.sourceId, qtyDelta: { lt: 0 } } });
    const qty = {};
    for (const m of moves) qty[m.lotId] = r3((qty[m.lotId] || 0) - Number(m.qtyDelta));
    inputLotIds = Object.keys(qty);
    node.inputQty = qty;
  } else if (lot.sourceType === "STOCK_TRANSFER" || lot.sourceType === "QC") {
    // Same material moved from another warehouse / split at QC: follow it to the original lot.
    const refType = lot.sourceType === "QC" ? "QC" : "STOCK_TRANSFER";
    const mine = await prisma.stockLotMove.findFirst({ where: { lotId: lot.id, qtyDelta: { gt: 0 }, refType: refType === "QC" ? "QC" : "STOCK_TRANSFER" } });
    if (mine) {
      const outs = await prisma.stockLotMove.findMany({ where: { refType: mine.refType, refId: mine.refId, qtyDelta: { lt: 0 }, lot: { productId: lot.productId } }, include: { lot: true } });
      inputLotIds = outs.filter((o) => !lot.batchNo || o.lot.batchNo === lot.batchNo || !o.lot.batchNo).map((o) => o.lotId);
    }
  }
  for (const id of [...new Set(inputLotIds)]) {
    const child = await backward(id, seen, depth + 1);
    if (child) node.inputs.push({ ...child, usedQty: node.inputQty?.[id] ?? null });
  }
  delete node.inputQty;
  return node;
}

async function forward(lotId, seen = new Set(), depth = 0) {
  if (seen.has(lotId) || depth > 8) return null;
  seen.add(lotId);
  const lot = await prisma.stockLot.findUnique({ where: { id: lotId } });
  if (!lot) return null;
  const outs = await prisma.stockLotMove.findMany({ where: { lotId, qtyDelta: { lt: 0 } }, orderBy: { createdAt: "asc" } });
  const refs = await refNumbers([{ refType: lot.sourceType, refId: lot.sourceId }, ...outs]);
  const node = { ...(await lotView(lot, refs)), events: [], outputs: [] };
  const byRef = {};
  for (const m of outs) {
    const k = `${m.refType}:${m.refId}`;
    byRef[k] ||= { refType: m.refType, refId: m.refId, qty: 0, at: m.createdAt };
    byRef[k].qty = r3(byRef[k].qty - Number(m.qtyDelta));
  }
  for (const e of Object.values(byRef)) {
    const ref = refs[`${e.refType.replace(/_CANCEL$/, "")}:${e.refId}`];
    node.events.push({ type: e.refType, qty: e.qty, at: e.at, number: ref?.number || null, party: ref?.party || null, path: ref?.path || null });
    let next = [];
    if (e.refType === "WORK_ORDER") {
      next = (await prisma.stockLot.findMany({ where: { sourceType: "WORK_ORDER", sourceId: e.refId }, select: { id: true } })).map((x) => x.id);
    } else if (e.refType === "STOCK_TRANSFER" || e.refType === "QC") {
      next = (await prisma.stockLotMove.findMany({ where: { refType: e.refType, refId: e.refId, qtyDelta: { gt: 0 }, lot: { productId: lot.productId } }, select: { lotId: true } })).map((x) => x.lotId);
    }
    if (e.refType === "BIN_MOVE") next = [e.refId]; // part of the lot moved to another bin
    for (const id of [...new Set(next)]) {
      const child = await forward(id, seen, depth + 1);
      if (child) node.outputs.push({ ...child, via: e.refType, viaNumber: ref?.number || null });
    }
  }
  return node;
}

/** Customers reached anywhere in a forward tree. */
function customersIn(node, out = new Set()) {
  if (!node) return out;
  for (const e of node.events || []) if (e.type === "SALES_INVOICE" && e.party) out.add(e.party);
  for (const c of node.outputs || []) customersIn(c, out);
  return out;
}
/** Suppliers reached anywhere in a backward tree. */
function suppliersIn(node, out = new Set()) {
  if (!node) return out;
  if (node.sourceType === "GRN" && node.source?.party) out.add(node.source.party);
  for (const c of node.inputs || []) suppliersIn(c, out);
  return out;
}

export function lotRoutes(router) {
  // ------------------------------------------------------------- storage bins (rack / shelf locations)
  router.get("/inventory/bins", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const where = { companyId: req.companyId, ...(req.query.warehouseId ? { warehouseId: String(req.query.warehouseId) } : {}) };
    const [bins, stock] = await Promise.all([
      prisma.storageBin.findMany({ where, orderBy: [{ warehouseId: "asc" }, { code: "asc" }] }),
      prisma.stockLot.groupBy({ by: ["binId"], where: { companyId: req.companyId, binId: { not: null }, qtyOnHand: { gt: 0 } }, _count: true, _sum: { qtyOnHand: true } }),
    ]);
    const whs = await prisma.warehouse.findMany({ where: { companyId: req.companyId }, select: { id: true, name: true } });
    const wn = Object.fromEntries(whs.map((w) => [w.id, w.name]));
    res.json({ data: bins.map((b) => { const s = stock.find((x) => x.binId === b.id); return { ...b, warehouse: wn[b.warehouseId], lots: s?._count || 0 }; }) });
  }));

  router.post("/inventory/bins", ...scoped, requirePermission("inventory.manage"), asyncHandler(async (req, res) => {
    const body = z.object({ warehouseId: z.string().uuid(), code: z.string().trim().min(1).max(30), name: z.string().trim().max(120).optional().nullable() }).parse(req.body);
    if (!(await prisma.warehouse.findFirst({ where: { id: body.warehouseId, companyId: req.companyId } }))) throw new AppError(400, "INVALID", "Warehouse not found");
    const code = body.code.toUpperCase();
    if (await prisma.storageBin.findFirst({ where: { warehouseId: body.warehouseId, code } })) throw new AppError(409, "DUPLICATE", `Bin ${code} already exists in this warehouse`);
    res.status(201).json({ data: await prisma.storageBin.create({ data: { companyId: req.companyId, warehouseId: body.warehouseId, code, name: body.name || null } }) });
  }));

  router.put("/inventory/bins/:id", ...scoped, requirePermission("inventory.manage"), asyncHandler(async (req, res) => {
    const body = z.object({ name: z.string().trim().max(120).optional().nullable(), isActive: z.boolean().optional() }).parse(req.body);
    const b = await prisma.storageBin.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!b) throw new AppError(404, "NOT_FOUND", "Bin not found");
    res.json({ data: await prisma.storageBin.update({ where: { id: b.id }, data: body }) });
  }));

  /** Move a lot (or part of it) to another bin in the same warehouse. No value change. */
  router.post("/inventory/lots/:id/move-bin", ...scoped, requirePermission("inventory.stock.adjust"), asyncHandler(async (req, res) => {
    const body = z.object({ binId: z.string().uuid().nullable(), qty: z.number().positive().optional() }).parse(req.body);
    const lot = await prisma.stockLot.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!lot) throw new AppError(404, "NOT_FOUND", "Lot not found");
    if (body.binId && !(await prisma.storageBin.findFirst({ where: { id: body.binId, companyId: req.companyId, warehouseId: lot.warehouseId, isActive: true } }))) throw new AppError(400, "INVALID", "Bin not found in this warehouse");
    const onHand = Number(lot.qtyOnHand);
    const qty = body.qty ? r3(body.qty) : onHand;
    if (qty > onHand + 0.0005) throw new AppError(400, "INVALID", `Only ${onHand} in this lot`);
    const data = await prisma.$transaction(async (tx) => {
      if (qty >= onHand - 0.0005) return tx.stockLot.update({ where: { id: lot.id }, data: { binId: body.binId } });
      // Part move: split the lot (same batch, expiry, cost) so each bin holds its own quantity.
      await tx.stockLot.update({ where: { id: lot.id }, data: { qtyOnHand: { decrement: qty } } });
      const nl = await tx.stockLot.create({ data: {
        companyId: lot.companyId, productId: lot.productId, warehouseId: lot.warehouseId, binId: body.binId, batchNo: lot.batchNo, mfgDate: lot.mfgDate, expiryDate: lot.expiryDate,
        unitCost: lot.unitCost, qtyIn: qty, qtyOnHand: qty, qcStatus: lot.qcStatus, sourceType: lot.sourceType, sourceId: lot.sourceId, receivedAt: lot.receivedAt,
      } });
      await tx.stockLotMove.createMany({ data: [
        { companyId: lot.companyId, lotId: lot.id, qtyDelta: -qty, unitCost: lot.unitCost, refType: "BIN_MOVE", refId: nl.id },
        { companyId: lot.companyId, lotId: nl.id, qtyDelta: qty, unitCost: lot.unitCost, refType: "BIN_MOVE", refId: lot.id },
      ] });
      return nl;
    });
    res.json({ data });
  }));

  // ------------------------------------------------------------- adjustment / transfer detail
  router.get("/inventory/adjustments/:id", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const a = await prisma.stockAdjustment.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: { lines: true } });
    if (!a) throw new AppError(404, "NOT_FOUND", "Adjustment not found");
    const [products, wh, lots, bins] = await Promise.all([
      prisma.product.findMany({ where: { id: { in: a.lines.map((l) => l.productId) } }, select: { id: true, name: true, sku: true, uom: { select: { code: true } } } }),
      prisma.warehouse.findUnique({ where: { id: a.warehouseId }, select: { name: true } }),
      lotsForRef(prisma, { companyId: req.companyId, refType: "STOCK_ADJUSTMENT", refId: a.id }),
      binMap(a.lines.map((l) => l.binId)),
    ]);
    const val = await prisma.stockLedger.groupBy({ by: ["productId"], where: { companyId: req.companyId, refType: "STOCK_ADJUSTMENT", refId: a.id }, _sum: { value: true } });
    const pm = Object.fromEntries(products.map((p) => [p.id, p]));
    res.json({ data: { ...a, warehouse: wh?.name, lines: a.lines.map((l) => ({ ...l, product: pm[l.productId], bin: bins[l.binId] || null, lots: lots[l.productId] || [], value: Number(val.find((v) => v.productId === l.productId)?._sum.value || 0) })) } });
  }));

  router.get("/inventory/transfers/:id", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const t = await prisma.stockTransfer.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: { lines: true, fromWarehouse: { select: { name: true } }, toWarehouse: { select: { name: true } } } });
    if (!t) throw new AppError(404, "NOT_FOUND", "Transfer not found");
    const [products, lots, bins] = await Promise.all([
      prisma.product.findMany({ where: { id: { in: t.lines.map((l) => l.productId) } }, select: { id: true, name: true, sku: true, uom: { select: { code: true } } } }),
      lotsForRef(prisma, { companyId: req.companyId, refType: "STOCK_TRANSFER", refId: t.id }),
      binMap(t.lines.map((l) => l.binId)),
    ]);
    const pm = Object.fromEntries(products.map((p) => [p.id, p]));
    res.json({ data: { ...t, lines: t.lines.map((l) => ({ ...l, product: pm[l.productId], bin: bins[l.binId] || null, lots: lots[l.productId] || [] })) } });
  }));

  // ------------------------------------------------------------- full genealogy (raw material → finished → customer)
  router.get("/inventory/genealogy", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    let lots = [];
    if (req.query.lotId) lots = await prisma.stockLot.findMany({ where: { id: String(req.query.lotId), companyId: req.companyId } });
    else if (req.query.serialNo) lots = await prisma.stockLot.findMany({ where: { companyId: req.companyId, serialNo: String(req.query.serialNo) } });
    else if (req.query.batchNo) lots = await prisma.stockLot.findMany({ where: { companyId: req.companyId, batchNo: String(req.query.batchNo), ...(req.query.productId ? { productId: String(req.query.productId) } : {}) }, orderBy: { receivedAt: "asc" } });
    else throw new AppError(400, "INVALID", "Give a batch, serial or lot");
    // Start from the lots that were *created* by a receipt / production, not copies made by transfers or QC splits.
    // …and not part-lots split off by a bin move (forward tracing reaches those from the original lot).
    const binSplits = new Set((await prisma.stockLotMove.findMany({ where: { lotId: { in: lots.map((l) => l.id) }, refType: "BIN_MOVE", qtyDelta: { gt: 0 } }, select: { lotId: true } })).map((m) => m.lotId));
    const roots = lots.filter((l) => !["STOCK_TRANSFER", "QC"].includes(l.sourceType) && !binSplits.has(l.id));
    const start = roots.length ? roots : lots.slice(0, 1);
    const out = [];
    for (const l of start.slice(0, 10)) {
      const back = await backward(l.id);
      const fwd = await forward(l.id);
      out.push({ lotId: l.id, backward: back, forward: fwd, suppliers: [...suppliersIn(back)], customers: [...customersIn(fwd)] });
    }
    res.json({ data: out });
  }));

  // ------------------------------------------------------------- product tracking settings
  router.patch("/inventory/products/:id/tracking", ...scoped, requirePermission("inventory.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      trackingMode: z.enum(["NONE", "BATCH", "SERIAL"]).optional(),
      hasExpiry: z.boolean().optional(),
      shelfLifeDays: z.number().int().min(1).max(36500).optional().nullable(),
      qcRequired: z.boolean().optional(),
      qcParams: z.array(z.object({ name: z.string().min(1).max(80), spec: z.string().max(200).optional() })).max(40).optional(),
      qcTemplateId: z.string().uuid().optional().nullable(),
    }).parse(req.body);
    if (body.qcTemplateId && !(await prisma.qcTemplate.findFirst({ where: { id: body.qcTemplateId, companyId: req.companyId } }))) throw new AppError(400, "INVALID", "QC form not found");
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
    if (req.query.binId) where.binId = String(req.query.binId);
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
    const bins = await binMap(rows.map((l) => l.binId));
    const data = rows.map((l) => ({
      ...l,
      bin: bins[l.binId] || null,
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
    const bins = await binMap(usable.map((l) => l.binId));
    for (const l of usable) {
      const k = l.batchNo || "";
      batches[k] ||= { batchNo: l.batchNo, expiryDate: l.expiryDate, mfgDate: l.mfgDate, qty: 0, serials: [], bins: [] };
      batches[k].qty = r3(batches[k].qty + Number(l.qtyOnHand));
      if (l.serialNo) batches[k].serials.push(l.serialNo);
      const b = bins[l.binId]?.code;
      if (b && !batches[k].bins.includes(b)) batches[k].bins.push(b);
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
