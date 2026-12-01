import { z } from "zod";
import { DOC_TYPES, GATE_FLOW_PURPOSES, WEIGHT_UOMS, localToday } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { packNotes, prepareTradeDocument } from "../documents/documents.service.js";

/**
 * Purchase receipt:  gate in → office maps PO → [1st weight = loaded] → unload → [2nd weight = empty] → GRN → gate out
 * Sales dispatch:    gate in → office maps SO → [1st weight = empty]  → load   → [2nd weight = loaded] → invoice → gate out
 * Without weighment the office enters quantities after unloading/loading instead of the 2nd weight.
 */

const TX = { timeout: 30000, maxWait: 10000 };
const r3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
const isSale = (e) => e.purpose === "SALES_DISPATCH";

export const entryInclude = {
  party: { select: { id: true, name: true, code: true, phone: true, gstin: true } },
  lines: { include: { product: { select: { id: true, sku: true, name: true } } } },
};

const officeSchema = z.object({
  partyId: z.string().uuid(),
  refId: z.string().uuid().optional().nullable(),
  warehouseId: z.string().uuid(),
  weighmentRequired: z.boolean(),
  partyDocNo: z.string().trim().max(200).optional().nullable(),
  ewayBillNo: z.string().trim().max(200).optional().nullable(),
  lrNo: z.string().trim().max(200).optional().nullable(),
  material: z.string().trim().max(1000).optional().nullable(),
  officeRemarks: z.string().trim().max(1000).optional().nullable(),
  lines: z.array(z.object({
    productId: z.string().uuid(),
    orderLineId: z.string().uuid().optional().nullable(),
    expectedQty: z.number().positive(),
    rate: z.number().nonnegative(),
    byWeight: z.boolean().optional(),
  })).min(1, "Add at least one item"),
});

const weighSchema = z.object({
  weight: z.number().positive("Weight must be more than zero").max(200000, "Weight looks wrong (max 200 t)"),
  deductionKg: z.number().nonnegative().optional(),
});

async function loadEntry(db, req) {
  const e = await db.gateEntry.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: { lines: true } });
  if (!e) throw new AppError(404, "NOT_FOUND", "Gate entry not found");
  if (!GATE_FLOW_PURPOSES.includes(e.purpose)) throw new AppError(400, "INVALID", "This entry does not go through the office/weighbridge flow");
  if (e.status !== "IN") throw new AppError(400, "INVALID", "Vehicle is no longer inside");
  return e;
}

/** Conditional stage change; throws if another user moved the entry first. */
async function moveStage(tx, entry, fromStages, data) {
  const moved = await tx.gateEntry.updateMany({ where: { id: entry.id, status: "IN", stage: { in: fromStages } }, data });
  if (!moved.count) throw new AppError(409, "CONFLICT", "This vehicle was updated by someone else. Reload and try again.");
}

/** Creates the draft GRN (purchase) or draft sales invoice (sales) from the gate lines' actual quantities. */
async function createResultDocument(tx, req, entry, lines) {
  const useful = lines.filter((l) => Number(l.actualQty) > 0);
  if (!useful.length) throw new AppError(400, "INVALID", "Nothing was received/loaded (all quantities are zero)");
  const date = new Date(localToday());
  const extra = {
    gatePass: entry.number,
    vehicleNo: entry.vehicleNo,
    weighSlip: entry.weighSlipNo || undefined,
    grossKg: entry.grossWeight != null ? Number(entry.grossWeight) : undefined,
    tareKg: entry.tareWeight != null ? Number(entry.tareWeight) : undefined,
    deductionKg: entry.deductionKg != null ? Number(entry.deductionKg) : undefined,
    netKg: entry.netWeight != null ? Number(entry.netWeight) : undefined,
    partyDocNo: entry.partyDocNo || undefined,
    ewayBillNo: entry.ewayBillNo || undefined,
  };
  const memo = `From gate pass ${entry.number}${entry.weighSlipNo ? ` / weigh slip ${entry.weighSlipNo}` : ""}`;

  if (!isSale(entry)) {
    const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.GRN });
    const grn = await tx.grn.create({
      data: {
        companyId: req.companyId,
        partyId: entry.partyId,
        warehouseId: entry.warehouseId,
        purchaseOrderId: entry.refType === "PURCHASE_ORDER" ? entry.refId : null,
        number,
        date,
        status: "DRAFT",
        notes: packNotes(memo, extra),
        lines: { create: useful.map((l) => ({ productId: l.productId, qty: r3(l.actualQty), unitCost: Number(l.rate) })) },
      },
    });
    return { resultType: "GRN", resultId: grn.id, resultNumber: grn.number };
  }

  const { lines: docLines, totals } = await prepareTradeDocument(tx, {
    companyId: req.companyId,
    company: req.company,
    partyId: entry.partyId,
    lines: useful.map((l) => ({ productId: l.productId, qty: r3(l.actualQty), rate: Number(l.rate) })),
  });
  const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.SALES_INVOICE });
  const inv = await tx.salesInvoice.create({
    data: {
      companyId: req.companyId,
      partyId: entry.partyId,
      warehouseId: entry.warehouseId,
      salesOrderId: entry.refType === "SALES_ORDER" ? entry.refId : null,
      number,
      date,
      status: "DRAFT",
      notes: packNotes(memo, extra),
      ...totals,
      lines: { create: docLines },
    },
  });
  return { resultType: "SALES_INVOICE", resultId: inv.id, resultNumber: inv.number };
}

export function gateWorkflowRoutes(router) {
  const scoped = [requireAuth, companyScope];
  const view = requirePermission("gate.view");
  const office = requirePermission("gate.office");
  const weigh = requirePermission("weighbridge.manage");

  // ---------------------------------------------------------------- Office desk

  router.get("/gate/office/queue", ...scoped, view, asyncHandler(async (req, res) => {
    const data = await prisma.gateEntry.findMany({
      where: {
        companyId: req.companyId,
        status: "IN",
        OR: [{ stage: "AT_OFFICE" }, { stage: "PROCESS", weighmentRequired: false }, { stage: "FIRST_WEIGH" }],
      },
      include: entryInclude,
      orderBy: { inAt: "asc" },
    });
    res.json({ data });
  }));

  /** Open purchase orders (purchase) or sales orders (sales) with their lines, for office mapping. */
  router.get("/gate/orders", ...scoped, view, asyncHandler(async (req, res) => {
    const sale = req.query.purpose === "SALES_DISPATCH";
    const where = { companyId: req.companyId, status: { not: "CANCELLED" } };
    if (req.query.partyId) where.partyId = String(req.query.partyId);
    const data = await prisma[sale ? "salesOrder" : "purchaseOrder"].findMany({
      where,
      include: { party: { select: { id: true, name: true } }, lines: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const productIds = [...new Set(data.flatMap((o) => o.lines.map((l) => l.productId)))];
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, sku: true, name: true, uom: { select: { code: true } } },
    });
    const byId = Object.fromEntries(products.map((p) => [p.id, p]));
    res.json({
      data: data.map((o) => ({
        ...o,
        refType: sale ? "SALES_ORDER" : "PURCHASE_ORDER",
        lines: o.lines.map((l) => ({ ...l, product: byId[l.productId] })),
      })),
    });
  }));

  router.post("/gate/entries/:id/office", ...scoped, office, asyncHandler(async (req, res) => {
    const body = officeSchema.parse(req.body);
    const entry = await loadEntry(prisma, req);
    if (!["AT_OFFICE", "FIRST_WEIGH"].includes(entry.stage) || entry.firstWeight != null) {
      throw new AppError(400, "INVALID", "Mapping can only change before the first weighment");
    }
    const sale = isSale(entry);

    const party = await prisma.party.findFirst({ where: { id: body.partyId, companyId: req.companyId, deletedAt: null } });
    if (!party) throw new AppError(400, "INVALID", "Party not found");
    if (sale ? !party.isCustomer : !party.isSupplier) {
      throw new AppError(400, "INVALID", `${party.name} is not a ${sale ? "customer" : "supplier"}`);
    }
    const wh = await prisma.warehouse.findFirst({ where: { id: body.warehouseId, companyId: req.companyId } });
    if (!wh) throw new AppError(400, "INVALID", "Warehouse not found");

    let ref = { refType: null, refId: null, refNumber: null };
    let orderLineIds = new Set();
    if (body.refId) {
      const model = sale ? "salesOrder" : "purchaseOrder";
      const order = await prisma[model].findFirst({ where: { id: body.refId, companyId: req.companyId }, include: { lines: true } });
      if (!order) throw new AppError(400, "INVALID", `${sale ? "Sales" : "Purchase"} order not found`);
      if (order.status === "CANCELLED") throw new AppError(400, "INVALID", `${order.number} is cancelled`);
      if (order.partyId !== party.id) throw new AppError(400, "INVALID", `${order.number} belongs to another party`);
      ref = { refType: sale ? "SALES_ORDER" : "PURCHASE_ORDER", refId: order.id, refNumber: order.number };
      orderLineIds = new Set(order.lines.map((l) => l.id));
    }

    const products = await prisma.product.findMany({
      where: { id: { in: body.lines.map((l) => l.productId) }, companyId: req.companyId, deletedAt: null },
      include: { uom: true },
    });
    const byId = Object.fromEntries(products.map((p) => [p.id, p]));
    const lines = body.lines.map((l) => {
      const p = byId[l.productId];
      if (!p) throw new AppError(400, "INVALID", "Product not found");
      if (l.orderLineId && !orderLineIds.has(l.orderLineId)) throw new AppError(400, "INVALID", "Order line does not belong to the selected order");
      return {
        productId: p.id,
        orderLineId: l.orderLineId || null,
        expectedQty: r3(l.expectedQty),
        rate: l.rate,
        byWeight: body.weighmentRequired ? Boolean(l.byWeight) : false,
        uomCode: p.uom?.code || null,
        name: p.name,
      };
    });
    if (body.weighmentRequired) {
      const weighed = lines.filter((l) => l.byWeight);
      if (weighed.length !== 1) {
        throw new AppError(400, "INVALID", "Mark exactly one item as “weighed” — the weighbridge net weight becomes its quantity");
      }
      const code = String(weighed[0].uomCode || "").toUpperCase();
      if (!WEIGHT_UOMS[code]) {
        throw new AppError(400, "INVALID", `${weighed[0].name} is in ${weighed[0].uomCode || "no unit"}; a weighed item needs a weight unit (KG, QTL, MT…)`);
      }
    }

    const data = await prisma.$transaction(async (tx) => {
      await moveStage(tx, entry, ["AT_OFFICE", "FIRST_WEIGH"], {
        partyId: party.id,
        ...ref,
        warehouseId: wh.id,
        weighmentRequired: body.weighmentRequired,
        stage: body.weighmentRequired ? "FIRST_WEIGH" : "PROCESS",
        officeAt: new Date(),
        officeById: req.user.id,
        officeRemarks: body.officeRemarks || null,
        partyDocNo: body.partyDocNo || entry.partyDocNo,
        ewayBillNo: body.ewayBillNo || entry.ewayBillNo,
        lrNo: body.lrNo || entry.lrNo,
        material: body.material || lines.map((l) => l.name).join(", "),
      });
      await tx.gateEntryLine.deleteMany({ where: { entryId: entry.id } });
      await tx.gateEntryLine.createMany({
        data: lines.map(({ name, ...l }) => ({ ...l, entryId: entry.id })),
      });
      return tx.gateEntry.findUnique({ where: { id: entry.id }, include: entryInclude });
    }, TX);
    res.json({ data });
  }));

  /** No weighment: office enters what was actually unloaded/loaded → draft GRN / sales invoice. */
  router.post("/gate/entries/:id/complete", ...scoped, office, asyncHandler(async (req, res) => {
    const body = z.object({
      lines: z.array(z.object({ lineId: z.string().uuid(), actualQty: z.number().nonnegative() })).min(1),
    }).parse(req.body);
    const entry = await loadEntry(prisma, req);
    if (entry.stage !== "PROCESS" || entry.weighmentRequired) {
      throw new AppError(400, "INVALID", entry.weighmentRequired ? "This vehicle is weighed — the document is made at the 2nd weighment" : "Map the vehicle at the office first");
    }
    const qty = Object.fromEntries(body.lines.map((l) => [l.lineId, l.actualQty]));
    const lines = entry.lines.map((l) => ({ ...l, actualQty: r3(qty[l.id] ?? 0) }));
    const data = await prisma.$transaction(async (tx) => {
      await moveStage(tx, entry, ["PROCESS"], { stage: "READY_FOR_EXIT" });
      for (const l of lines) await tx.gateEntryLine.update({ where: { id: l.id }, data: { actualQty: l.actualQty } });
      const result = await createResultDocument(tx, req, entry, lines);
      await tx.gateEntry.update({ where: { id: entry.id }, data: result });
      return tx.gateEntry.findUnique({ where: { id: entry.id }, include: entryInclude });
    }, TX);
    res.json({ data });
  }));

  /** Rejected / no business: let the vehicle leave without a GRN or invoice. */
  router.post("/gate/entries/:id/release", ...scoped, office, asyncHandler(async (req, res) => {
    const { reason } = z.object({ reason: z.string().trim().min(3, "Give a reason") }).parse(req.body || {});
    const entry = await loadEntry(prisma, req);
    if (!["AT_OFFICE", "FIRST_WEIGH", "PROCESS"].includes(entry.stage)) throw new AppError(400, "INVALID", "Vehicle is already cleared for exit");
    await prisma.$transaction((tx) => moveStage(tx, entry, ["AT_OFFICE", "FIRST_WEIGH", "PROCESS"], {
      stage: "READY_FOR_EXIT",
      releaseReason: reason,
    }));
    res.json({ data: await prisma.gateEntry.findUnique({ where: { id: entry.id }, include: entryInclude }) });
  }));

  // ---------------------------------------------------------------- Weighbridge

  router.get("/gate/weighbridge/queue", ...scoped, view, asyncHandler(async (req, res) => {
    const base = { companyId: req.companyId, status: "IN", weighmentRequired: true };
    const [first, second, recent] = await Promise.all([
      prisma.gateEntry.findMany({ where: { ...base, stage: "FIRST_WEIGH" }, include: entryInclude, orderBy: { officeAt: "asc" } }),
      prisma.gateEntry.findMany({ where: { ...base, stage: "PROCESS" }, include: entryInclude, orderBy: { firstWeightAt: "asc" } }),
      prisma.gateEntry.findMany({
        where: { companyId: req.companyId, secondWeightAt: { not: null } },
        include: entryInclude,
        orderBy: { secondWeightAt: "desc" },
        take: 15,
      }),
    ]);
    res.json({ data: { first, second, recent } });
  }));

  router.post("/gate/entries/:id/weigh", ...scoped, weigh, asyncHandler(async (req, res) => {
    res.json(await weighEntry(req));
  }));
}

/**
 * Records a weighbridge reading. `expect` = "first" | "second" pins which weighment the caller means;
 * when omitted the entry's stage decides.
 */
export async function weighEntry(req, expect) {
  const body = weighSchema.parse(req.body);
  const entry = await loadEntry(prisma, req);
  if (!entry.weighmentRequired) throw new AppError(400, "INVALID", "Office has not sent this vehicle for weighment");
  if (expect === "first" && entry.stage !== "FIRST_WEIGH") {
    throw new AppError(400, "INVALID", entry.firstWeight != null ? "First weight is already taken — use Second weight" : "This vehicle is not waiting for a first weight");
  }
  if (expect === "second" && (entry.stage !== "PROCESS" || entry.firstWeight == null)) {
    throw new AppError(400, "INVALID", entry.firstWeight == null ? "Take the first weight before the second" : "This vehicle is not waiting for a second weight");
  }
  const weight = r3(body.weight);

  if (entry.stage === "FIRST_WEIGH") {
    const data = await prisma.$transaction(async (tx) => {
      const slip = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.WEIGH_SLIP });
      await moveStage(tx, entry, ["FIRST_WEIGH"], {
        firstWeight: weight,
        firstWeightAt: new Date(),
        firstWeighById: req.user.id,
        weighSlipNo: slip,
        stage: "PROCESS",
      });
      return tx.gateEntry.findUnique({ where: { id: entry.id }, include: entryInclude });
    }, TX);
    return { data, step: "first" };
  }

  if (entry.stage !== "PROCESS" || entry.firstWeight == null) {
    throw new AppError(400, "INVALID", "This vehicle is not waiting at the weighbridge");
  }
  const first = Number(entry.firstWeight);
  const sale = isSale(entry);
  // Purchase: 1st = loaded (gross), 2nd = empty (tare). Sales: 1st = empty (tare), 2nd = loaded (gross).
  const gross = sale ? weight : first;
  const tare = sale ? first : weight;
  if (gross <= tare) {
    throw new AppError(
      400,
      "INVALID",
      sale
        ? `Loaded weight (${weight} kg) must be more than the empty weight (${first} kg)`
        : `Empty weight (${weight} kg) must be less than the loaded weight (${first} kg)`
    );
  }
  const deduction = r3(body.deductionKg || 0);
  const net = r3(gross - tare - deduction);
  if (net <= 0) throw new AppError(400, "INVALID", "Deduction is more than the material weight");

  const lines = entry.lines.map((l) => {
    if (!l.byWeight) return { ...l, actualQty: Number(l.expectedQty) };
    const factor = WEIGHT_UOMS[String(l.uomCode || "").toUpperCase()] || 1;
    return { ...l, actualQty: r3(net / factor) };
  });
  const weighedLine = lines.find((l) => l.byWeight);
  const variancePct = weighedLine && Number(weighedLine.expectedQty)
    ? Math.round(((weighedLine.actualQty - Number(weighedLine.expectedQty)) / Number(weighedLine.expectedQty)) * 10000) / 100
    : null;

  const data = await prisma.$transaction(async (tx) => {
    const weighData = {
      secondWeight: weight,
      secondWeightAt: new Date(),
      secondWeighById: req.user.id,
      grossWeight: gross,
      tareWeight: tare,
      deductionKg: deduction,
      netWeight: net,
    };
    await moveStage(tx, entry, ["PROCESS"], { ...weighData, stage: "READY_FOR_EXIT" });
    for (const l of lines) await tx.gateEntryLine.update({ where: { id: l.id }, data: { actualQty: l.actualQty } });
    const result = await createResultDocument(tx, req, { ...entry, ...weighData }, lines);
    await tx.gateEntry.update({ where: { id: entry.id }, data: result });
    return tx.gateEntry.findUnique({ where: { id: entry.id }, include: entryInclude });
  }, TX);
  return { data, step: "second", variancePct };
}
