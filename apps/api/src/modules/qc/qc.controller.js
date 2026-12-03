import { z } from "zod";
import { DOC_TYPES, QC_DEDUCT_METHODS, QC_PARAM_KINDS, evaluateQcForm, round2 } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { prepareTradeDocument } from "../documents/documents.service.js";
import { applyStockMove } from "../../lib/stock.js";
import { assertOwned } from "../../lib/guards.js";

/**
 * Quality control. Goods of QC-controlled products received on a GRN or a production work order sit in
 * QC hold (lot status PENDING — not issuable). Recording the inspection releases accepted quantity and
 * moves rejected quantity to a REJECTED lot (kept in stock for return to supplier or scrap).
 */
const scoped = [requireAuth, companyScope];
const r3 = (n) => Math.round(Number(n) * 1000) / 1000;
const TX = { timeout: 30000, maxWait: 10000 };

const recordSchema = z.object({
  acceptedQty: z.number().min(0),
  rejectedQty: z.number().min(0),
  params: z.array(z.object({ name: z.string(), spec: z.string().optional(), result: z.string().max(200).optional(), pass: z.boolean().nullable().optional() })).max(60).optional(),
  remarks: z.string().max(1000).optional(),
  rejectedSerials: z.array(z.string()).optional(),
  returnToSupplier: z.boolean().optional(),
  readings: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).optional(),
  createDebitNote: z.boolean().optional(),
});

const dec = z.number().min(-1e9).max(1e9).nullable().optional();
const templateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().max(1000).optional().nullable(),
  isActive: z.boolean().optional(),
  params: z.array(z.object({
    name: z.string().trim().min(1).max(80),
    unit: z.string().trim().max(20).optional().nullable(),
    kind: z.enum(Object.keys(QC_PARAM_KINDS)),
    spec: z.string().max(200).optional().nullable(),
    minValue: dec, maxValue: dec, rejectBelow: dec, rejectAbove: dec,
    deductMethod: z.enum(Object.keys(QC_DEDUCT_METHODS)).optional(),
    deductFactor: z.number().min(0).max(1e6).optional(),
    mandatory: z.boolean().optional(),
  })).min(1).max(60),
}).superRefine((t, ctx) => {
  t.params.forEach((p, i) => {
    const bad = (m) => ctx.addIssue({ code: "custom", path: ["params", i], message: `${p.name}: ${m}` });
    if (p.kind !== "NUMBER") return;
    if (p.minValue != null && p.maxValue != null && p.minValue > p.maxValue) bad("minimum is above maximum");
    if (p.rejectAbove != null && p.maxValue != null && p.rejectAbove < p.maxValue) bad("rejection limit must be above the acceptable maximum");
    if (p.rejectBelow != null && p.minValue != null && p.rejectBelow > p.minValue) bad("rejection limit must be below the acceptable minimum");
    if (p.deductMethod && p.deductMethod !== "NONE" && p.minValue == null && p.maxValue == null) bad("set an acceptable range for the deduction to apply");
  });
});

const paramData = (p, i) => ({
  seq: i, name: p.name, unit: p.unit || null, kind: p.kind, spec: p.spec || null,
  minValue: p.kind === "NUMBER" ? p.minValue ?? null : null, maxValue: p.kind === "NUMBER" ? p.maxValue ?? null : null,
  rejectBelow: p.kind === "NUMBER" ? p.rejectBelow ?? null : null, rejectAbove: p.kind === "NUMBER" ? p.rejectAbove ?? null : null,
  deductMethod: p.kind === "NUMBER" ? p.deductMethod || "NONE" : "NONE", deductFactor: p.deductFactor ?? 1, mandatory: p.mandatory !== false,
});

/** The lots an inspection covers: its own lot, or (serial items) the units of that receipt line's batch. */
function inspectionLots(insp) {
  if (insp.lotId) return { id: insp.lotId, companyId: insp.companyId };
  return { companyId: insp.companyId, productId: insp.productId, warehouseId: insp.warehouseId, sourceId: insp.sourceId, batchNo: insp.batchNo };
}

async function enrich(rows) {
  const partyIds = [...new Set(rows.map((r) => r.partyId).filter(Boolean))];
  const whIds = [...new Set(rows.map((r) => r.warehouseId))];
  const userIds = [...new Set(rows.map((r) => r.inspectedById).filter(Boolean))];
  const [parties, whs, users] = await Promise.all([
    prisma.party.findMany({ where: { id: { in: partyIds } }, select: { id: true, name: true } }),
    prisma.warehouse.findMany({ where: { id: { in: whIds } }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
  ]);
  const p = Object.fromEntries(parties.map((x) => [x.id, x.name]));
  const w = Object.fromEntries(whs.map((x) => [x.id, x.name]));
  const u = Object.fromEntries(users.map((x) => [x.id, x.name]));
  return rows.map((r) => ({ ...r, party: p[r.partyId] || null, warehouse: w[r.warehouseId] || null, inspectedBy: u[r.inspectedById] || null }));
}

export function qcRoutes(router) {
  // ---------------------------------------------------------------- QC forms (templates)
  router.get("/qc/templates", ...scoped, requirePermission("qc.view"), asyncHandler(async (req, res) => {
    const rows = await prisma.qcTemplate.findMany({ where: { companyId: req.companyId }, include: { params: { orderBy: { seq: "asc" } } }, orderBy: { name: "asc" } });
    const [products, poLines] = await Promise.all([
      prisma.product.groupBy({ by: ["qcTemplateId"], where: { companyId: req.companyId, qcTemplateId: { not: null } }, _count: true }),
      prisma.purchaseOrderLine.groupBy({ by: ["qcTemplateId"], where: { qcTemplateId: { not: null }, order: { companyId: req.companyId } }, _count: true }),
    ]);
    res.json({
      data: rows.map((t) => ({
        ...t,
        products: products.find((p) => p.qcTemplateId === t.id)?._count || 0,
        poLines: poLines.find((p) => p.qcTemplateId === t.id)?._count || 0,
      })),
    });
  }));

  router.get("/qc/templates/:id", ...scoped, requirePermission("qc.view"), asyncHandler(async (req, res) => {
    const t = await prisma.qcTemplate.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: { params: { orderBy: { seq: "asc" } } } });
    if (!t) throw new AppError(404, "NOT_FOUND", "QC form not found");
    res.json({ data: t });
  }));

  router.post("/qc/templates", ...scoped, requirePermission("qc.manage"), asyncHandler(async (req, res) => {
    const body = templateSchema.parse(req.body);
    if (await prisma.qcTemplate.findFirst({ where: { companyId: req.companyId, name: body.name } })) throw new AppError(409, "DUPLICATE", `A QC form named "${body.name}" exists`);
    const data = await prisma.qcTemplate.create({
      data: { companyId: req.companyId, name: body.name, description: body.description || null, isActive: body.isActive !== false, params: { create: body.params.map(paramData) } },
      include: { params: true },
    });
    res.status(201).json({ data });
  }));

  router.put("/qc/templates/:id", ...scoped, requirePermission("qc.manage"), asyncHandler(async (req, res) => {
    const body = templateSchema.parse(req.body);
    const t = await prisma.qcTemplate.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!t) throw new AppError(404, "NOT_FOUND", "QC form not found");
    const clash = await prisma.qcTemplate.findFirst({ where: { companyId: req.companyId, name: body.name, id: { not: t.id } } });
    if (clash) throw new AppError(409, "DUPLICATE", `A QC form named "${body.name}" exists`);
    // Inspections keep their own copy of the rules, so replacing parameters is safe.
    const data = await prisma.$transaction(async (tx) => {
      await tx.qcTemplateParam.deleteMany({ where: { templateId: t.id } });
      return tx.qcTemplate.update({
        where: { id: t.id },
        data: { name: body.name, description: body.description || null, isActive: body.isActive !== false, params: { create: body.params.map(paramData) } },
        include: { params: { orderBy: { seq: "asc" } } },
      });
    });
    res.json({ data });
  }));

  router.get("/qc/inspections", ...scoped, requirePermission("qc.view"), asyncHandler(async (req, res) => {
    const where = { companyId: req.companyId };
    if (req.query.status) where.status = String(req.query.status);
    if (req.query.sourceType) where.sourceType = String(req.query.sourceType);
    const rows = await prisma.qcInspection.findMany({
      where,
      include: { product: { select: { id: true, name: true, sku: true, uom: { select: { code: true } } } } },
      orderBy: [{ createdAt: "desc" }],
      take: 500,
    });
    res.json({ data: await enrich(rows) });
  }));

  router.get("/qc/inspections/:id", ...scoped, requirePermission("qc.view"), asyncHandler(async (req, res) => {
    const row = await prisma.qcInspection.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: { product: { select: { id: true, name: true, sku: true, trackingMode: true, hasExpiry: true, qcParams: true, uom: { select: { code: true } } } } },
    });
    if (!row) throw new AppError(404, "NOT_FOUND", "Inspection not found");
    const lots = await prisma.stockLot.findMany({
      where: inspectionLots(row),
      orderBy: { serialNo: "asc" },
    });
    const ret = row.returnId ? await prisma.purchaseReturn.findUnique({ where: { id: row.returnId }, select: { id: true, number: true, status: true } }) : null;
    const debitNote = row.debitNoteId ? await prisma.purchaseReturn.findUnique({ where: { id: row.debitNoteId }, select: { id: true, number: true, status: true, grandTotal: true } }) : null;
    const [data] = await enrich([row]);
    res.json({ data: { ...data, lots, purchaseReturn: ret, debitNote } });
  }));

  router.post("/qc/inspections/:id/record", ...scoped, requirePermission("qc.manage"), asyncHandler(async (req, res) => {
    const body = recordSchema.parse(req.body);
    const data = await prisma.$transaction(async (tx) => {
      const insp = await tx.qcInspection.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: { product: true } });
      if (!insp) throw new AppError(404, "NOT_FOUND", "Inspection not found");
      const qty = Number(insp.qty);
      const acc = r3(body.acceptedQty);
      const rej = r3(body.rejectedQty);
      if (Math.abs(acc + rej - qty) > 0.0005) throw new AppError(400, "INVALID", `Accepted + rejected must equal the inspected quantity ${qty}`);
      const serial = insp.product.trackingMode === "SERIAL";
      if (serial && Math.abs(rej - Math.round(rej)) > 0.0005) throw new AppError(400, "INVALID", "Serial items are accepted or rejected in whole units");
      const status = rej === 0 ? "PASSED" : acc === 0 ? "FAILED" : "PARTIAL";

      // Form-based inspection: the rules decide deductions; the inspector decides what is physically rejected.
      let evaln = null;
      if (insp.templateId && Array.isArray(insp.params)) {
        const readings = body.readings || {};
        evaln = evaluateQcForm(insp.params, readings, { qty: acc, rate: Number(insp.unitRate) });
        if (evaln.missing.length) throw new AppError(400, "INVALID", `Enter readings for: ${evaln.missing.join(", ")}`);
        if (evaln.reject && rej === 0 && !body.remarks?.trim()) {
          throw new AppError(400, "REJECT_LIMIT", "A parameter is beyond its rejection limit — reject the lot, or accept it with a reason in Remarks");
        }
        if (evaln.dedQty > acc + 0.0005) throw new AppError(400, "INVALID", "Weight deduction is more than the accepted quantity — reject the lot instead");
      }
      const moved = await tx.qcInspection.updateMany({
        where: { id: insp.id, status: "PENDING" },
        data: {
          status, acceptedQty: acc, rejectedQty: rej, params: evaln ? insp.params : body.params ?? insp.params, remarks: body.remarks || null,
          inspectedById: req.user.id, inspectedAt: new Date(),
          ...(evaln ? {
            readings: evaln.rows.map((r) => ({ paramId: r.param.id, name: r.param.name, unit: r.param.unit, value: r.value, result: r.result, excess: r.excess, dedQty: r.dedQty, dedAmt: r.dedAmt, message: r.message })),
            deductionQty: evaln.dedQty, deductionAmount: evaln.totalDeduction,
          } : {}),
        },
      });
      if (!moved.count) throw new AppError(400, "INVALID", "This inspection is already recorded or cancelled");

      const lots = await tx.stockLot.findMany({
        where: { ...inspectionLots(insp), qcStatus: "PENDING", qtyOnHand: { gt: 0 } },
        orderBy: [{ serialNo: "asc" }, { receivedAt: "asc" }],
      });
      const held = r3(lots.reduce((s, l) => s + Number(l.qtyOnHand), 0));
      if (held + 0.0005 < qty) throw new AppError(400, "INVALID", `Only ${held} of ${qty} is still in QC hold (the receipt may have been cancelled)`);

      let rejectLeft = rej;
      const wanted = new Set((body.rejectedSerials || []).map(String));
      if (serial && wanted.size && wanted.size !== Math.round(rej)) throw new AppError(400, "INVALID", `Pick exactly ${rej} rejected serial number(s)`);
      const ordered = serial && wanted.size ? [...lots.filter((l) => wanted.has(l.serialNo)), ...lots.filter((l) => !wanted.has(l.serialNo))] : lots;
      let rejectedLot = null;
      for (const lot of ordered) {
        const q = Number(lot.qtyOnHand);
        if (rejectLeft <= 0) {
          await tx.stockLot.update({ where: { id: lot.id }, data: { qcStatus: "ACCEPTED" } });
          continue;
        }
        const r = Math.min(q, rejectLeft);
        if (r >= q - 0.0005) {
          await tx.stockLot.update({ where: { id: lot.id }, data: { qcStatus: "REJECTED" } });
          rejectedLot ||= lot;
        } else {
          // Split: rejected part becomes its own lot (same batch, expiry and cost).
          await tx.stockLot.update({ where: { id: lot.id }, data: { qtyOnHand: { decrement: r }, qcStatus: "ACCEPTED" } });
          const rl = await tx.stockLot.create({
            data: {
              companyId: lot.companyId, productId: lot.productId, warehouseId: lot.warehouseId, batchNo: lot.batchNo, mfgDate: lot.mfgDate, expiryDate: lot.expiryDate,
              unitCost: lot.unitCost, qtyIn: r, qtyOnHand: r, qcStatus: "REJECTED", sourceType: "QC", sourceId: lot.sourceId, receivedAt: lot.receivedAt,
            },
          });
          await tx.stockLotMove.createMany({
            data: [
              { companyId: lot.companyId, lotId: lot.id, qtyDelta: -r, unitCost: lot.unitCost, refType: "QC", refId: insp.id },
              { companyId: lot.companyId, lotId: rl.id, qtyDelta: r, unitCost: lot.unitCost, refType: "QC", refId: insp.id },
            ],
          });
          rejectedLot ||= rl;
        }
        rejectLeft = r3(rejectLeft - r);
      }

      // Weight cut (moisture, foreign matter …): that quantity is written off from the accepted stock.
      if (evaln && evaln.dedQty > 0) {
        const acceptedLot = await tx.stockLot.findFirst({ where: { ...inspectionLots(insp), qcStatus: "ACCEPTED", qtyOnHand: { gt: 0 } }, orderBy: { qtyOnHand: "desc" } });
        await applyStockMove(tx, {
          companyId: req.companyId, warehouseId: insp.warehouseId, productId: insp.productId, qtyDelta: -evaln.dedQty,
          txnType: "ADJUST", refType: "QC_DEDUCTION", refId: insp.id, lotId: acceptedLot?.id, note: `QC weight deduction ${insp.number}`,
        });
      }

      // Quality deduction note to the supplier (value only — no stock moves): weight cut at the PO rate + price cuts.
      if (evaln && evaln.totalDeduction > 0 && body.createDebitNote !== false && insp.sourceType === "GRN" && insp.partyId) {
        const company = await tx.company.findUnique({ where: { id: req.companyId } });
        const { lines, totals } = await prepareTradeDocument(tx, {
          companyId: req.companyId, company, partyId: insp.partyId,
          lines: [{ productId: insp.productId, qty: 1, rate: evaln.totalDeduction }],
        });
        const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.PURCHASE_RETURN });
        const breakdown = evaln.rows.filter((r) => r.dedQty || r.dedAmt)
          .map((r) => `${r.param.name} ${r.value}${r.param.unit || ""}: ${r.dedQty ? `${r.dedQty} cut (₹${round2(r.dedQty * Number(insp.unitRate))})` : `₹${r.dedAmt}`}`).join("; ");
        const note = await tx.purchaseReturn.create({
          data: {
            companyId: req.companyId, partyId: insp.partyId, warehouseId: insp.warehouseId, number, date: new Date(new Date().toISOString().slice(0, 10)),
            status: "DRAFT", noStock: true, notes: `Quality deduction — ${insp.number} on ${insp.sourceNumber || ""}: ${breakdown}`, ...totals,
            lines: { create: lines },
          },
        });
        await tx.qcInspection.update({ where: { id: insp.id }, data: { debitNoteId: note.id } });
      }

      let returnId = null;
      if (body.returnToSupplier && rej > 0) {
        if (insp.sourceType !== "GRN" || !insp.partyId) throw new AppError(400, "INVALID", "Only goods received from a supplier can be returned");
        const company = await tx.company.findUnique({ where: { id: req.companyId } });
        const cost = Number(rejectedLot?.unitCost || insp.product.purchasePrice || 0);
        const { lines, totals } = await prepareTradeDocument(tx, {
          companyId: req.companyId, company, partyId: insp.partyId,
          lines: [{ productId: insp.productId, qty: rej, rate: round2(cost) }],
        });
        const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.PURCHASE_RETURN });
        const serials = serial ? (await tx.stockLot.findMany({ where: { companyId: req.companyId, productId: insp.productId, sourceId: insp.sourceId, qcStatus: "REJECTED", qtyOnHand: { gt: 0 } } })).map((l) => l.serialNo).filter(Boolean).slice(0, Math.round(rej)) : null;
        const pr = await tx.purchaseReturn.create({
          data: {
            companyId: req.companyId, partyId: insp.partyId, warehouseId: insp.warehouseId, number, date: new Date(new Date().toISOString().slice(0, 10)),
            status: "DRAFT", notes: `QC rejection ${insp.number} (${insp.sourceNumber || ""})`, ...totals,
            lines: { create: lines.map((l) => ({ ...l, batchNo: insp.batchNo || rejectedLot?.batchNo || null, ...(serials?.length ? { serialNos: serials } : {}) })) },
          },
        });
        returnId = pr.id;
        await tx.qcInspection.update({ where: { id: insp.id }, data: { returnId } });
      }
      return tx.qcInspection.findUnique({ where: { id: insp.id } });
    }, TX);
    res.json({ data });
  }));

  /** Pass rate by supplier and by product (quality scorecard). */
  router.get("/qc/summary", ...scoped, requirePermission("qc.view"), asyncHandler(async (req, res) => {
    const from = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 365 * 86400000);
    const rows = await prisma.qcInspection.findMany({
      where: { companyId: req.companyId, status: { in: ["PASSED", "PARTIAL", "FAILED"] }, inspectedAt: { gte: from } },
      include: { product: { select: { name: true } } },
    });
    const pending = await prisma.qcInspection.count({ where: { companyId: req.companyId, status: "PENDING" } });
    const parties = await prisma.party.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.partyId).filter(Boolean))] } }, select: { id: true, name: true } });
    const pn = Object.fromEntries(parties.map((p) => [p.id, p.name]));
    const group = (keyFn, nameFn) => {
      const m = {};
      for (const r of rows) {
        const k = keyFn(r);
        if (!k) continue;
        m[k] ||= { name: nameFn(r), inspections: 0, qty: 0, accepted: 0, rejected: 0 };
        m[k].inspections++;
        m[k].qty = r3(m[k].qty + Number(r.qty));
        m[k].accepted = r3(m[k].accepted + Number(r.acceptedQty));
        m[k].rejected = r3(m[k].rejected + Number(r.rejectedQty));
      }
      return Object.values(m).map((x) => ({ ...x, passRate: x.qty ? Math.round((x.accepted / x.qty) * 1000) / 10 : null })).sort((a, b) => (a.passRate ?? 0) - (b.passRate ?? 0));
    };
    const qty = rows.reduce((s, r) => s + Number(r.qty), 0);
    const accepted = rows.reduce((s, r) => s + Number(r.acceptedQty), 0);
    res.json({
      data: {
        pending,
        inspected: rows.length,
        passRate: qty ? Math.round((accepted / qty) * 1000) / 10 : null,
        bySupplier: group((r) => r.partyId, (r) => pn[r.partyId] || "—"),
        byProduct: group((r) => r.productId, (r) => r.product.name),
      },
    });
  }));
}
