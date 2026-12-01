import { z } from "zod";
import { DOC_TYPES, round2 } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { prepareTradeDocument } from "../documents/documents.service.js";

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
    const [data] = await enrich([row]);
    res.json({ data: { ...data, lots, purchaseReturn: ret } });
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
      const moved = await tx.qcInspection.updateMany({
        where: { id: insp.id, status: "PENDING" },
        data: { status, acceptedQty: acc, rejectedQty: rej, params: body.params ?? insp.params, remarks: body.remarks || null, inspectedById: req.user.id, inspectedAt: new Date() },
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
