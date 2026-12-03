import { z } from "zod";
import { DOC_TYPES } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requirePermission } from "../../middleware/auth.js";
import { documentModule } from "../documents/documents.service.js";
import { lineSchema, mountDoc, mountPayments, scoped, taxHeaderFields, tcsOn } from "../documents/documents.routes.js";
import { computeTds, ensureTdsSections } from "../../lib/tds.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { applyStockMove, lotsForRef } from "../../lib/stock.js";
import { assertBins, assertOwned, dateString } from "../../lib/guards.js";
import { companySettings } from "../../lib/companySettings.js";

const TX = { timeout: 30000, maxWait: 10000 };

const headerSchema = z.object({
  partyId: z.string().uuid(),
  warehouseId: z.string().uuid().optional(),
  date: dateString,
  notes: z.string().optional(),
  extra: z.record(z.string(), z.any()).optional(),
  purchaseOrderId: z.string().uuid().optional(),
  grnId: z.string().uuid().optional(),
  ...taxHeaderFields,
  lines: z.array(lineSchema).min(1),
});

/** Purchase bill: TDS (section from the bill or the supplier master), TCS charged by the supplier, cost centre. */
async function purchaseTaxHook(db, { req, body, party, totals }) {
  if (body.costCentreId) await assertOwned(db, "costCentre", body.costCentreId, req.companyId, "Cost centre");
  await ensureTdsSections(db, req.companyId);
  const sectionId = body.tdsSectionId === null ? null : body.tdsSectionId || party.tdsSectionId || null;
  const tds = await computeTds(db, { companyId: req.companyId, party, sectionId, taxable: totals.subtotal, date: body.date });
  const tcsAmount = tcsOn(totals, body.tcsRate);
  totals.grandTotal = Math.round((Number(totals.grandTotal) + tcsAmount) * 100) / 100;
  return {
    grandTotal: totals.grandTotal,
    tdsSectionId: tds.tdsSectionId, tdsRate: tds.tdsRate, tdsAmount: tds.tdsAmount,
    tcsRate: body.tcsRate || 0, tcsAmount,
    costCentreId: body.costCentreId || null,
  };
}

const grnSchema = z.object({
  partyId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  purchaseOrderId: z.string().uuid().optional(),
  date: dateString,
  notes: z.string().optional(),
  extra: z.record(z.string(), z.any()).optional(),
  lines: z.array(z.object({
    productId: z.string().uuid(),
    qty: z.number().positive(),
    unitCost: z.number().nonnegative().optional(),
    batchNo: z.string().max(60).optional().nullable(),
    mfgDate: dateString.optional().nullable(),
    expiryDate: dateString.optional().nullable(),
    serialNos: z.array(z.string().min(1).max(80)).max(5000).optional(),
    binId: z.string().uuid().optional().nullable(),
  })).min(1),
});

export function purchaseRoutes(router) {
  const common = { permissionView: "purchase.view", permissionManage: "purchase.manage" };
  const po = documentModule({
    ...common, model: "purchaseOrder", docType: DOC_TYPES.PURCHASE_ORDER, extraFields: ["warehouseId"],
    // Each PO line can carry the QC form the goods are tested against at receipt.
    lineExtras: ["qcTemplateId"],
    headerHook: async (db, { req, body }) => {
      const ids = body.lines.map((l) => l.qcTemplateId).filter(Boolean);
      if (ids.length) await assertOwned(db, "qcTemplate", ids, req.companyId, "QC form");
      return {};
    },
  });
  const pinv = documentModule({
    ...common,
    model: "purchaseInvoice",
    docType: DOC_TYPES.PURCHASE_INVOICE,
    extraFields: ["warehouseId", "grnId"],
    headerHook: purchaseTaxHook,
    paymentModel: { model: "supplierPayment", invoiceModel: "purchaseInvoice", docType: DOC_TYPES.SUPPLIER_PAYMENT },
  });
  const pret = documentModule({
    ...common,
    model: "purchaseReturn",
    docType: DOC_TYPES.PURCHASE_RETURN,
    extraFields: ["warehouseId"],
    lineExtras: ["batchNo", "serialNos"],
    // Returns to the supplier go out of QC-rejected stock first.
    stockOnConfirm: { sign: -1, txnType: "PURCHASE_RETURN", options: { allowRejected: true, allowExpired: true } },
  });

  mountPoApproval(router, po);

  // TDS thresholds depend on the bills confirmed before this one, so recompute at confirmation.
  const pinvConfirm = pinv.confirm;
  pinv.confirm = async (req) => {
    const doc = await prisma.purchaseInvoice.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: { party: true } });
    if (doc?.status === "DRAFT" && doc.tdsSectionId) {
      const tds = await computeTds(prisma, { companyId: req.companyId, party: doc.party, sectionId: doc.tdsSectionId, taxable: doc.subtotal, date: doc.date, excludeId: doc.id });
      if (tds.tdsAmount !== Number(doc.tdsAmount) || tds.tdsRate !== Number(doc.tdsRate)) {
        await prisma.purchaseInvoice.update({ where: { id: doc.id }, data: { tdsRate: tds.tdsRate, tdsAmount: tds.tdsAmount } });
      }
    }
    return pinvConfirm(req);
  };
  mountDoc(router, "/purchase/orders", po, headerSchema);
  mountDoc(router, "/purchase/invoices", pinv, headerSchema);
  mountDoc(router, "/purchase/returns", pret, headerSchema);
  mountPayments(router, "/purchase/payments", "supplierPayment", pinv, "purchase");

  // ---------------------------------------------------------------- GRN

  const grnInclude = { lines: true, party: true };

  router.get("/purchase/grns/:id", ...scoped, requirePermission("purchase.view"), asyncHandler(async (req, res) => {
    const data = await prisma.grn.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: grnInclude,
    });
    if (!data) throw new AppError(404, "NOT_FOUND", "GRN not found");
    const [products, lots, qc] = await Promise.all([
      prisma.product.findMany({ where: { id: { in: data.lines.map((l) => l.productId) } }, select: { id: true, name: true, sku: true, trackingMode: true, hasExpiry: true, qcRequired: true, uom: { select: { code: true } } } }),
      lotsForRef(prisma, { companyId: req.companyId, refType: "GRN", refId: data.id }),
      prisma.qcInspection.findMany({ where: { companyId: req.companyId, sourceType: "GRN", sourceId: data.id }, select: { id: true, number: true, productId: true, status: true, acceptedQty: true, rejectedQty: true } }),
    ]);
    const byId = Object.fromEntries(products.map((p) => [p.id, p]));
    data.lines = data.lines.map((l) => ({ ...l, product: byId[l.productId] || null, lots: (lots[l.productId] || []).filter((x) => !l.batchNo || x.batchNo === l.batchNo) }));
    data.qc = qc;
    res.json({ data });
  }));

  router.get("/purchase/grns", ...scoped, requirePermission("purchase.view"), asyncHandler(async (req, res) => {
    const data = await prisma.grn.findMany({
      where: { companyId: req.companyId },
      include: grnInclude,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json({ data });
  }));

  router.post("/purchase/grns", ...scoped, requirePermission("purchase.manage"), asyncHandler(async (req, res) => {
    const body = grnSchema.parse(req.body);
    const party = await prisma.party.findFirst({ where: { id: body.partyId, companyId: req.companyId, deletedAt: null } });
    if (!party) throw new AppError(400, "INVALID", "Supplier not found");
    await assertOwned(prisma, "warehouse", body.warehouseId, req.companyId, "Warehouse");
    await assertOwned(prisma, "product", body.lines.map((l) => l.productId), req.companyId, "Product");
    if (body.purchaseOrderId) await assertOwned(prisma, "purchaseOrder", body.purchaseOrderId, req.companyId, "Purchase order");
    await assertBins(prisma, body.lines.map((l) => l.binId), body.warehouseId, req.companyId);
    const data = await prisma.$transaction(async (tx) => {
      const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.GRN });
      return tx.grn.create({
        data: {
          companyId: req.companyId,
          partyId: body.partyId,
          warehouseId: body.warehouseId,
          purchaseOrderId: body.purchaseOrderId,
          number,
          date: new Date(body.date),
          status: "DRAFT",
          notes: body.extra ? JSON.stringify({ memo: body.notes || "", extra: body.extra }) : body.notes,
          lines: {
            create: body.lines.map((l) => ({
              productId: l.productId, qty: l.qty, unitCost: l.unitCost ?? 0,
              batchNo: l.batchNo || null,
              mfgDate: l.mfgDate ? new Date(l.mfgDate) : null,
              expiryDate: l.expiryDate ? new Date(l.expiryDate) : null,
              serialNos: l.serialNos?.length ? l.serialNos : undefined,
              binId: l.binId || null,
            })),
          },
        },
        include: grnInclude,
      });
    }, TX);
    res.status(201).json({ data });
  }));

  async function moveGrn(req, { from, to, sign, refType, note }) {
    return prisma.$transaction(async (tx) => {
      const grn = await tx.grn.findFirst({
        where: { id: req.params.id, companyId: req.companyId },
        include: { lines: true },
      });
      if (!grn) throw new AppError(404, "NOT_FOUND", "GRN not found");
      const moved = await tx.grn.updateMany({ where: { id: grn.id, status: { in: from } }, data: { status: to } });
      if (!moved.count) {
        throw new AppError(400, "INVALID", to === "CONFIRMED" ? "Only draft GRNs can be confirmed" : "GRN is already cancelled");
      }
      // Confirm always receives stock; cancel only reverses stock that was actually received.
      const shouldMoveStock = sign > 0 || grn.status === "CONFIRMED";
      // QC form and rate come from the PO line for the same item (else the product's default form).
      const poLines = grn.purchaseOrderId ? await tx.purchaseOrderLine.findMany({ where: { orderId: grn.purchaseOrderId } }) : [];
      if (shouldMoveStock) {
        for (const line of grn.lines) {
          await applyStockMove(tx, {
            companyId: req.companyId,
            warehouseId: grn.warehouseId,
            productId: line.productId,
            qtyDelta: sign * Number(line.qty),
            txnType: "GRN",
            refType,
            refId: grn.id,
            refNumber: grn.number,
            unitCost: Number(line.unitCost),
            note,
            ...(sign > 0
              ? {
                  // Receipt: record batch / expiry / serials; QC-controlled items wait in QC hold.
                  batchNo: line.batchNo, mfgDate: line.mfgDate, expiryDate: line.expiryDate, binId: line.binId,
                  serialNos: Array.isArray(line.serialNos) ? line.serialNos : undefined,
                  strict: true,
                  qc: (() => {
                    const pl = poLines.find((x) => x.productId === line.productId);
                    return { sourceType: "GRN", sourceId: grn.id, sourceNumber: grn.number, partyId: grn.partyId, templateId: pl?.qcTemplateId || undefined, unitRate: pl ? Number(pl.rate) : Number(line.unitCost) };
                  })(),
                }
              : { allowRejected: true, allowPending: true, allowExpired: true }),
          });
        }
      }
      if (sign < 0) {
        await tx.qcInspection.updateMany({ where: { companyId: req.companyId, sourceType: "GRN", sourceId: grn.id, status: "PENDING" }, data: { status: "CANCELLED" } });
      }
      return tx.grn.findUnique({ where: { id: grn.id }, include: grnInclude });
    }, TX);
  }

  router.post("/purchase/grns/:id/confirm", ...scoped, requirePermission("purchase.manage"), asyncHandler(async (req, res) => {
    res.json({ data: await moveGrn(req, { from: ["DRAFT"], to: "CONFIRMED", sign: 1, refType: "GRN" }) });
  }));

  router.post("/purchase/grns/:id/cancel", ...scoped, requirePermission("purchase.manage"), asyncHandler(async (req, res) => {
    // Stock is only taken back out if the GRN had been confirmed.
    res.json({
      data: await moveGrn(req, {
        from: ["DRAFT", "CONFIRMED"],
        to: "CANCELLED",
        sign: -1,
        refType: "GRN_CANCEL",
        note: "Cancellation reversal",
      }),
    });
  }));
}

/**
 * PO approval: when Settings › Approvals sets a limit, a PO above it must be approved before it can be confirmed.
 *   submit  (purchase.manage)  DRAFT → approval PENDING
 *   approve (purchase.approve) PENDING/none → APPROVED and the PO is confirmed
 *   reject  (purchase.approve) PENDING → REJECTED (stays draft; edit and resubmit)
 * A user who holds purchase.approve may confirm directly; the approval is stamped with their name.
 */
const canApprove = (req) => req.roleName === "Admin" || req.permissions?.includes("purchase.approve");

function needsApproval(req, po) {
  const limit = Number(companySettings(req.company).approval.poLimit || 0);
  return limit > 0 && Number(po.grandTotal) > limit ? limit : 0;
}

function mountPoApproval(router, po) {
  const baseConfirm = po.confirm;
  const inr = (n) => `₹${Number(n).toLocaleString("en-IN")}`;

  async function load(req) {
    const doc = await prisma.purchaseOrder.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!doc) throw new AppError(404, "NOT_FOUND", "Purchase order not found");
    return doc;
  }

  po.confirm = async (req) => {
    const doc = await load(req);
    const limit = needsApproval(req, doc);
    if (limit && doc.approvalStatus !== "APPROVED") {
      if (!canApprove(req)) {
        throw new AppError(400, "APPROVAL_REQUIRED", `This PO (${inr(doc.grandTotal)}) is above the approval limit of ${inr(limit)}. Use “Send for approval”.`);
      }
      await prisma.purchaseOrder.update({ where: { id: doc.id }, data: { approvalStatus: "APPROVED", approvedById: req.user.id, approvedAt: new Date(), approvalNote: "Approved on confirm" } });
    }
    return baseConfirm(req);
  };

  router.get("/purchase/approvals", ...scoped, requirePermission("purchase.view"), asyncHandler(async (req, res) => {
    const limit = Number(companySettings(req.company).approval.poLimit || 0);
    const data = await prisma.purchaseOrder.findMany({
      where: { companyId: req.companyId, status: "DRAFT", approvalStatus: { in: ["PENDING", "REJECTED"] } },
      include: { party: true },
      orderBy: { updatedAt: "desc" },
    });
    res.json({ data, limit, canApprove: canApprove(req) });
  }));

  router.post("/purchase/orders/:id/submit", ...scoped, requirePermission("purchase.manage"), asyncHandler(async (req, res) => {
    const doc = await load(req);
    if (doc.status !== "DRAFT") throw new AppError(400, "INVALID", "Only draft POs can be sent for approval");
    if (!needsApproval(req, doc)) throw new AppError(400, "INVALID", "This PO is within the limit — confirm it directly");
    const moved = await prisma.purchaseOrder.updateMany({
      where: { id: doc.id, status: "DRAFT", OR: [{ approvalStatus: null }, { approvalStatus: "REJECTED" }] },
      data: { approvalStatus: "PENDING", approvalNote: null, approvedById: null, approvedAt: null },
    });
    if (!moved.count) throw new AppError(400, "INVALID", "Already waiting for approval");
    res.json({ data: await load(req) });
  }));

  router.post("/purchase/orders/:id/approve", ...scoped, requirePermission("purchase.approve"), asyncHandler(async (req, res) => {
    const body = z.object({ note: z.string().max(500).optional() }).parse(req.body || {});
    const doc = await load(req);
    if (doc.status !== "DRAFT") throw new AppError(400, "INVALID", "Only draft POs can be approved");
    const moved = await prisma.purchaseOrder.updateMany({
      where: { id: doc.id, status: "DRAFT", OR: [{ approvalStatus: null }, { approvalStatus: { in: ["PENDING", "REJECTED"] } }] },
      data: { approvalStatus: "APPROVED", approvedById: req.user.id, approvedAt: new Date(), approvalNote: body.note || null },
    });
    if (!moved.count) throw new AppError(400, "INVALID", "Already approved");
    res.json({ data: await baseConfirm(req) });
  }));

  router.post("/purchase/orders/:id/reject", ...scoped, requirePermission("purchase.approve"), asyncHandler(async (req, res) => {
    const body = z.object({ note: z.string().min(1, "Give a reason").max(500) }).parse(req.body || {});
    const doc = await load(req);
    const moved = await prisma.purchaseOrder.updateMany({
      where: { id: doc.id, status: "DRAFT", approvalStatus: "PENDING" },
      data: { approvalStatus: "REJECTED", approvedById: req.user.id, approvedAt: new Date(), approvalNote: body.note },
    });
    if (!moved.count) throw new AppError(400, "INVALID", "Only POs waiting for approval can be rejected");
    res.json({ data: await load(req) });
  }));
}
