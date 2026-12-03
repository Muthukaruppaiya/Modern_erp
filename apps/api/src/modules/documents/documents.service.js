import { round2 } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";
import { computeLines } from "../../lib/gst.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { applyStockMove, lotsForRef } from "../../lib/stock.js";
import { paginated, parsePage } from "../../lib/pagination.js";
import { assertOwned } from "../../lib/guards.js";
import {
  POSTED_DOC_TYPES,
  postDocument,
  postPayment,
  resolvePaymentAccount,
  reverseEntriesFor,
} from "../../lib/accounting.js";

const TX = { timeout: 30000, maxWait: 10000 };

/** Link fields a document may carry → the model each must belong to. */
const LINK_MODELS = {
  grnId: "grn",
  salesOrderId: "salesOrder",
  quotationId: "quotation",
  purchaseOrderId: "purchaseOrder",
};

export function packNotes(notes, extra) {
  return extra ? JSON.stringify({ memo: notes || "", extra }) : notes;
}

/**
 * Validates party/products and computes GST lines + totals for a sales/purchase document.
 * `db` may be prisma or a transaction client.
 */
export async function prepareTradeDocument(db, { companyId, company, partyId, lines: input }) {
  const party = await db.party.findFirst({ where: { id: partyId, companyId, deletedAt: null } });
  if (!party) throw new AppError(400, "INVALID", "Party not found");
  const products = await db.product.findMany({
    where: { id: { in: input.map((l) => l.productId) }, companyId, deletedAt: null },
    include: { taxRate: true },
  });
  const byId = Object.fromEntries(products.map((p) => [p.id, p]));
  const prepared = input.map((l) => {
    const p = byId[l.productId];
    if (!p) throw new AppError(400, "INVALID", "Product not found");
    return {
      productId: p.id,
      hsnSac: l.hsnSac || p.hsnSac,
      qty: Number(l.qty),
      rate: Number(l.rate),
      taxRate: Number(l.taxRate ?? p.taxRate?.rate ?? 0),
    };
  });
  const { lines, totals } = computeLines(prepared, company.stateCode, party.stateCode || company.stateCode);
  return { party, lines, totals };
}

export function documentModule({
  model,
  include = { lines: true, party: true },
  docType,
  permissionView,
  permissionManage,
  stockOnConfirm,
  requireWarehouse = Boolean(stockOnConfirm),
  paymentModel,
  extraFields = [],
  lineExtras = [],      // line keys stored as-is (batchNo, serialNos)
  headerHook = null,    // async (db, { req, body, party, totals }) → extra header data (TDS / TCS / totals)
}) {
  const posts = POSTED_DOC_TYPES.has(docType);

  return {
    permissionView,
    permissionManage,
    list: async (req) => {
      const { page, pageSize, skip, take } = parsePage(req.query);
      const where = { companyId: req.companyId };
      if (req.query.partyId) where.partyId = String(req.query.partyId);
      if (req.query.status) where.status = String(req.query.status);
      const [data, total] = await Promise.all([
        prisma[model].findMany({ where, skip, take, include, orderBy: { createdAt: "desc" } }),
        prisma[model].count({ where }),
      ]);
      return paginated(data, total, page, pageSize);
    },

    get: async (req) => {
      const data = await prisma[model].findFirst({
        where: { id: req.params.id, companyId: req.companyId },
        include,
      });
      if (!data) throw new AppError(404, "NOT_FOUND", "Document not found");
      if (data.lines?.length) {
        const products = await prisma.product.findMany({
          where: { id: { in: data.lines.map((l) => l.productId) }, companyId: req.companyId },
          select: { id: true, name: true, sku: true, uom: { select: { code: true } } },
        });
        const byId = Object.fromEntries(products.map((p) => [p.id, p]));
        const lots = stockOnConfirm ? await lotsForRef(prisma, { companyId: req.companyId, refType: docType, refId: data.id }) : {};
        data.lines = data.lines.map((l) => ({ ...l, product: byId[l.productId] || null, lots: (lots[l.productId] || []).filter((x) => !l.batchNo || x.batchNo === l.batchNo) }));
      }
      return data;
    },

    create: async (req) => {
      const body = req.body;
      const party = await prisma.party.findFirst({
        where: { id: body.partyId, companyId: req.companyId, deletedAt: null },
      });
      if (!party) throw new AppError(400, "INVALID", "Party not found");

      if (extraFields.includes("warehouseId")) {
        if (body.warehouseId) {
          await assertOwned(prisma, "warehouse", body.warehouseId, req.companyId, "Warehouse");
        } else if (requireWarehouse) {
          throw new AppError(400, "INVALID", "Warehouse is required");
        }
      }
      for (const [key, linkModel] of Object.entries(LINK_MODELS)) {
        if (extraFields.includes(key) && body[key]) {
          await assertOwned(prisma, linkModel, body[key], req.companyId, "Linked document");
        }
      }

      const prepared = await prepareTradeDocument(prisma, {
        companyId: req.companyId,
        company: req.company,
        partyId: party.id,
        lines: body.lines,
      });
      const totals = { ...prepared.totals };
      const lines = prepared.lines.map((l, i) => {
        const src = body.lines[i] || {};
        const extra = {};
        for (const k of lineExtras) {
          if (src[k] === undefined || src[k] === null || src[k] === "" || (Array.isArray(src[k]) && !src[k].length)) continue;
          extra[k] = src[k];
        }
        return { ...l, ...extra };
      });
      const hookData = headerHook ? await headerHook(prisma, { req, body, party, totals }) : {};
      return prisma.$transaction(async (tx) => {
        const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType });
        const data = {
          companyId: req.companyId,
          partyId: body.partyId,
          number,
          date: new Date(body.date),
          notes: packNotes(body.notes, body.extra),
          status: "DRAFT",
          ...totals,
          ...hookData,
          lines: { create: lines },
        };
        for (const key of extraFields) {
          if (body[key] != null && body[key] !== "") {
            data[key] = key === "validUntil" ? new Date(body[key]) : body[key];
          }
        }
        return tx[model].create({ data, include });
      }, TX);
    },

    confirm: async (req) =>
      prisma.$transaction(async (tx) => {
        const doc = await tx[model].findFirst({
          where: { id: req.params.id, companyId: req.companyId },
          include: { lines: true },
        });
        if (!doc) throw new AppError(404, "NOT_FOUND", "Document not found");
        if (stockOnConfirm && !doc.warehouseId) throw new AppError(400, "INVALID", "Warehouse is required");
        // Conditional update = the status check and the change happen atomically (no double confirm).
        const moved = await tx[model].updateMany({
          where: { id: doc.id, status: "DRAFT" },
          data: { status: "CONFIRMED" },
        });
        if (!moved.count) throw new AppError(400, "INVALID", "Only draft documents can be confirmed");
        // Value-only notes (e.g. quality deductions) change money, not stock.
        if (stockOnConfirm && !doc.noStock) {
          for (const line of doc.lines) {
            await applyStockMove(tx, {
              companyId: req.companyId,
              warehouseId: doc.warehouseId,
              productId: line.productId,
              qtyDelta: stockOnConfirm.sign * Number(line.qty),
              txnType: stockOnConfirm.txnType,
              refType: docType,
              refId: doc.id,
              refNumber: doc.number,
              unitCost: Number(line.rate || line.unitCost || 0),
              batchNo: line.batchNo || undefined,
              serialNos: Array.isArray(line.serialNos) ? line.serialNos : undefined,
              date: doc.date,
              ...(stockOnConfirm.options || {}),
            });
          }
        }
        if (Number(doc.tdsAmount || 0) > 0) {
          // TDS deducted on the bill settles that part of the supplier's dues.
          await tx[model].update({ where: { id: doc.id }, data: { paidAmount: { increment: Number(doc.tdsAmount) } } });
        }
        if (posts) {
          await postDocument(tx, { companyId: req.companyId, docType, doc, createdById: req.user?.id });
        }
        return tx[model].findUnique({ where: { id: doc.id }, include });
      }, TX),

    cancel: async (req) =>
      prisma.$transaction(async (tx) => {
        const doc = await tx[model].findFirst({
          where: { id: req.params.id, companyId: req.companyId },
          include: { lines: true },
        });
        if (!doc) throw new AppError(404, "NOT_FOUND", "Document not found");
        if (doc.status === "CANCELLED") throw new AppError(400, "INVALID", "Already cancelled");
        if (paymentModel && Number(doc.paidAmount) - (doc.status === "CONFIRMED" ? Number(doc.tdsAmount || 0) : 0) > 0.005) {
          throw new AppError(
            400,
            "HAS_PAYMENTS",
            "Payments are allocated to this invoice. Cancel those payments first."
          );
        }
        const moved = await tx[model].updateMany({
          where: { id: doc.id, status: doc.status },
          data: { status: "CANCELLED" },
        });
        if (!moved.count) throw new AppError(409, "CONFLICT", "Document changed meanwhile. Reload and try again.");
        const wasConfirmed = doc.status === "CONFIRMED";
        if (stockOnConfirm && wasConfirmed && doc.warehouseId && !doc.noStock) {
          for (const line of doc.lines) {
            await applyStockMove(tx, {
              companyId: req.companyId,
              warehouseId: doc.warehouseId,
              productId: line.productId,
              qtyDelta: -stockOnConfirm.sign * Number(line.qty),
              txnType: stockOnConfirm.txnType,
              refType: `${docType}_CANCEL`,
              refId: doc.id,
              unitCost: Number(line.rate || 0),
              date: doc.date,
              allowExpired: true,
              allowRejected: true,
              allowPending: true,
              note: "Cancellation reversal",
            });
          }
        }
        if (posts && wasConfirmed) {
          await reverseEntriesFor(tx, { companyId: req.companyId, refType: docType, refId: doc.id });
        }
        return tx[model].findUnique({ where: { id: doc.id }, include });
      }, TX),

    /** Confirmed invoices of a party with an outstanding balance, oldest first. */
    openInvoices: paymentModel
      ? async (req) => {
          const where = { companyId: req.companyId, status: "CONFIRMED" };
          if (req.query.partyId) where.partyId = String(req.query.partyId);
          const rows = await prisma[model].findMany({
            where,
            include: { party: { select: { id: true, name: true, paymentTermsDays: true } } },
            orderBy: [{ date: "asc" }, { createdAt: "asc" }],
          });
          return rows
            .map((r) => ({ ...r, outstanding: round2(Number(r.grandTotal) - Number(r.paidAmount)) }))
            .filter((r) => r.outstanding > 0);
        }
      : null,

    pay: paymentModel ? (req) => recordPayment(req, paymentModel) : null,
    cancelPayment: paymentModel ? (req) => cancelPayment(req, paymentModel) : null,
  };
}

async function recordPayment(req, pm) {
  const body = req.body;
  const kind = pm.invoiceModel === "salesInvoice" ? "customer" : "supplier";
  const amount = round2(body.amount);
  return prisma.$transaction(async (tx) => {
    const party = await tx.party.findFirst({
      where: { id: body.partyId, companyId: req.companyId, deletedAt: null },
    });
    if (!party) throw new AppError(400, "INVALID", "Party not found");
    const accountId = await resolvePaymentAccount(tx, req.companyId, body.accountId, body.method);

    // Merge duplicate invoice rows; when no allocations are sent, settle oldest invoices first.
    let allocs;
    if (Array.isArray(body.allocations)) {
      const merged = {};
      for (const a of body.allocations) merged[a.invoiceId] = round2((merged[a.invoiceId] || 0) + Number(a.amount));
      allocs = Object.entries(merged).map(([invoiceId, amt]) => ({ invoiceId, amount: amt })).filter((a) => a.amount > 0);
    } else {
      const open = await tx[pm.invoiceModel].findMany({
        where: { companyId: req.companyId, partyId: party.id, status: "CONFIRMED" },
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      });
      let left = amount;
      allocs = [];
      for (const inv of open) {
        if (left <= 0) break;
        const due = round2(Number(inv.grandTotal) - Number(inv.paidAmount));
        if (due <= 0) continue;
        const take = Math.min(due, left);
        allocs.push({ invoiceId: inv.id, amount: round2(take) });
        left = round2(left - take);
      }
    }

    const allocated = round2(allocs.reduce((s, a) => s + a.amount, 0));
    if (allocated > amount + 0.005) {
      throw new AppError(400, "INVALID", `Allocated ₹${allocated} is more than the payment amount ₹${amount}`);
    }

    for (const a of allocs) {
      const inv = await tx[pm.invoiceModel].findFirst({ where: { id: a.invoiceId, companyId: req.companyId } });
      if (!inv) throw new AppError(400, "INVALID", "Invoice not found");
      if (inv.partyId !== party.id) throw new AppError(400, "INVALID", `Invoice ${inv.number} belongs to another party`);
      if (inv.status !== "CONFIRMED") throw new AppError(400, "INVALID", `Invoice ${inv.number} is not confirmed`);
      const updated = await tx[pm.invoiceModel].update({
        where: { id: inv.id },
        data: { paidAmount: { increment: a.amount } },
      });
      if (Number(updated.paidAmount) > Number(updated.grandTotal) + 0.005) {
        const due = round2(Number(inv.grandTotal) - Number(inv.paidAmount));
        throw new AppError(400, "INVALID", `Allocation for ${inv.number} exceeds its outstanding ₹${due}`);
      }
    }

    const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: pm.docType });
    const payment = await tx[pm.model].create({
      data: {
        companyId: req.companyId,
        partyId: party.id,
        accountId,
        number,
        date: new Date(body.date),
        method: body.method,
        amount,
        reference: body.reference,
        notes: body.notes,
        extra: body.extra ?? undefined,
        allocations: { create: allocs },
      },
      include: { allocations: true, party: true, account: true },
    });
    await postPayment(tx, { companyId: req.companyId, kind, payment, createdById: req.user?.id });
    return payment;
  }, TX);
}

async function cancelPayment(req, pm) {
  return prisma.$transaction(async (tx) => {
    const p = await tx[pm.model].findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: { allocations: true },
    });
    if (!p) throw new AppError(404, "NOT_FOUND", "Payment not found");
    if (p.status === "CANCELLED") throw new AppError(400, "INVALID", "Already cancelled");
    const moved = await tx[pm.model].updateMany({
      where: { id: p.id, status: p.status },
      data: { status: "CANCELLED" },
    });
    if (!moved.count) throw new AppError(409, "CONFLICT", "Payment changed meanwhile. Reload and try again.");
    for (const a of p.allocations) {
      await tx[pm.invoiceModel].update({
        where: { id: a.invoiceId },
        data: { paidAmount: { decrement: Number(a.amount) } },
      });
    }
    await reverseEntriesFor(tx, { companyId: req.companyId, refType: pm.docType, refId: p.id });
    return tx[pm.model].findUnique({ where: { id: p.id }, include: { allocations: true, party: true, account: true } });
  }, TX);
}
