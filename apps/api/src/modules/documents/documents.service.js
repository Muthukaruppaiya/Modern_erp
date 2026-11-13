import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";
import { computeLines } from "../../lib/gst.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { applyStockMove } from "../../lib/stock.js";
import { paginated, parsePage } from "../../lib/pagination.js";

export function documentModule({
  model,
  include = { lines: true, party: true },
  docType,
  permissionView,
  permissionManage,
  stockOnConfirm,
  paymentModel,
  extraFields = [],
}) {
  return {
    permissionView,
    permissionManage,
    list: async (req) => {
      const { page, pageSize, skip, take } = parsePage(req.query);
      const where = { companyId: req.companyId };
      const [data, total] = await Promise.all([
        prisma[model].findMany({
          where,
          skip,
          take,
          include,
          orderBy: { createdAt: "desc" },
        }),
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
      return data;
    },
    create: async (req) => {
      const body = req.body;
      const party = await prisma.party.findFirst({
        where: { id: body.partyId, companyId: req.companyId },
      });
      if (!party) throw new AppError(400, "INVALID", "Party not found");
      const products = await prisma.product.findMany({
        where: { id: { in: body.lines.map((l) => l.productId) }, companyId: req.companyId },
        include: { taxRate: true },
      });
      const byId = Object.fromEntries(products.map((p) => [p.id, p]));
      const prepared = body.lines.map((l) => {
        const p = byId[l.productId];
        if (!p) throw new AppError(400, "INVALID", "Product not found");
        return {
          productId: p.id,
          hsnSac: l.hsnSac || p.hsnSac,
          qty: Number(l.qty),
          rate: Number(l.rate),
          taxRate: Number(l.taxRate ?? p.taxRate.rate),
        };
      });
      const { lines, totals } = computeLines(prepared, req.company.stateCode, party.stateCode || req.company.stateCode);
      return prisma.$transaction(async (tx) => {
        const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType });
        const data = {
          companyId: req.companyId,
          partyId: body.partyId,
          number,
          date: new Date(body.date),
          notes: body.extra
            ? JSON.stringify({ memo: body.notes || "", extra: body.extra })
            : body.notes,
          status: "DRAFT",
          ...totals,
          lines: { create: lines },
        };
        for (const key of extraFields) {
          if (body[key] != null) {
            data[key] = key === "validUntil" ? new Date(body[key]) : body[key];
          }
        }
        return tx[model].create({ data, include });
      });
    },
    confirm: async (req) => {
      const doc = await prisma[model].findFirst({
        where: { id: req.params.id, companyId: req.companyId },
        include: { lines: true },
      });
      if (!doc) throw new AppError(404, "NOT_FOUND", "Document not found");
      if (doc.status !== "DRAFT") throw new AppError(400, "INVALID", "Only draft documents can be confirmed");
      return prisma.$transaction(async (tx) => {
        if (stockOnConfirm) {
          if (!doc.warehouseId) throw new AppError(400, "INVALID", "Warehouse is required");
          for (const line of doc.lines) {
            await applyStockMove(tx, {
              companyId: req.companyId,
              warehouseId: doc.warehouseId,
              productId: line.productId,
              qtyDelta: stockOnConfirm.sign * Number(line.qty),
              txnType: stockOnConfirm.txnType,
              refType: docType,
              refId: doc.id,
              unitCost: Number(line.rate || line.unitCost || 0),
            });
          }
        }
        return tx[model].update({
          where: { id: doc.id },
          data: { status: "CONFIRMED" },
          include,
        });
      });
    },
    cancel: async (req) => {
      const doc = await prisma[model].findFirst({
        where: { id: req.params.id, companyId: req.companyId },
        include: { lines: true },
      });
      if (!doc) throw new AppError(404, "NOT_FOUND", "Document not found");
      if (doc.status === "CANCELLED") throw new AppError(400, "INVALID", "Already cancelled");
      return prisma.$transaction(async (tx) => {
        if (stockOnConfirm && doc.status === "CONFIRMED" && doc.warehouseId) {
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
              note: "Cancellation reversal",
            });
          }
        }
        return tx[model].update({
          where: { id: doc.id },
          data: { status: "CANCELLED" },
          include,
        });
      });
    },
    pay: paymentModel
      ? async (req) => {
          const body = req.body;
          return prisma.$transaction(async (tx) => {
            const number = await nextDocumentNumber(tx, {
              companyId: req.companyId,
              docType: paymentModel.docType,
            });
            const payment = await tx[paymentModel.model].create({
              data: {
                companyId: req.companyId,
                partyId: body.partyId,
                number,
                date: new Date(body.date),
                method: body.method,
                amount: body.amount,
                reference: body.reference,
                notes: body.notes,
                allocations: {
                  create: (body.allocations || []).map((a) => ({
                    invoiceId: a.invoiceId,
                    amount: a.amount,
                  })),
                },
              },
              include: { allocations: true },
            });
            for (const a of body.allocations || []) {
              const inv = await tx[paymentModel.invoiceModel].findFirst({
                where: { id: a.invoiceId, companyId: req.companyId },
              });
              if (!inv) throw new AppError(400, "INVALID", "Invoice not found");
              await tx[paymentModel.invoiceModel].update({
                where: { id: inv.id },
                data: { paidAmount: Number(inv.paidAmount) + Number(a.amount) },
              });
            }
            return payment;
          });
        }
      : null,
  };
}
