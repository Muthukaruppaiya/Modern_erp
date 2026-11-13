import { z } from "zod";
import { DOC_TYPES } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { documentModule } from "../documents/documents.service.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { applyStockMove } from "../../lib/stock.js";

const lineSchema = z.object({
  productId: z.string().uuid(),
  qty: z.number().positive(),
  rate: z.number().nonnegative(),
  taxRate: z.number().optional(),
  hsnSac: z.string().optional(),
});

const headerSchema = z.object({
  partyId: z.string().uuid(),
  warehouseId: z.string().uuid().optional(),
  date: z.string(),
  notes: z.string().optional(),
  extra: z.record(z.string(), z.any()).optional(),
  purchaseOrderId: z.string().uuid().optional(),
  grnId: z.string().uuid().optional(),
  lines: z.array(lineSchema).min(1),
});

function mountDoc(router, path, mod) {
  const scoped = [requireAuth, companyScope];
  router.get(path, ...scoped, requirePermission(mod.permissionView), asyncHandler(async (req, res) => {
    res.json(await mod.list(req));
  }));
  router.get(`${path}/:id`, ...scoped, requirePermission(mod.permissionView), asyncHandler(async (req, res) => {
    res.json({ data: await mod.get(req) });
  }));
  router.post(path, ...scoped, requirePermission(mod.permissionManage), asyncHandler(async (req, res) => {
    headerSchema.parse(req.body);
    res.status(201).json({ data: await mod.create(req) });
  }));
  router.post(`${path}/:id/confirm`, ...scoped, requirePermission(mod.permissionManage), asyncHandler(async (req, res) => {
    res.json({ data: await mod.confirm(req) });
  }));
  router.post(`${path}/:id/cancel`, ...scoped, requirePermission(mod.permissionManage), asyncHandler(async (req, res) => {
    res.json({ data: await mod.cancel(req) });
  }));
}

export function purchaseRoutes(router) {
  const po = documentModule({
    model: "purchaseOrder",
    docType: DOC_TYPES.PURCHASE_ORDER,
    permissionView: "purchase.view",
    permissionManage: "purchase.manage",
    extraFields: ["warehouseId"],
  });
  const pinv = documentModule({
    model: "purchaseInvoice",
    docType: DOC_TYPES.PURCHASE_INVOICE,
    permissionView: "purchase.view",
    permissionManage: "purchase.manage",
    extraFields: ["warehouseId", "grnId"],
    paymentModel: {
      model: "supplierPayment",
      invoiceModel: "purchaseInvoice",
      docType: DOC_TYPES.SUPPLIER_PAYMENT,
    },
  });
  const pret = documentModule({
    model: "purchaseReturn",
    docType: DOC_TYPES.PURCHASE_RETURN,
    permissionView: "purchase.view",
    permissionManage: "purchase.manage",
    extraFields: ["warehouseId"],
    stockOnConfirm: { sign: -1, txnType: "PURCHASE_RETURN" },
  });

  mountDoc(router, "/purchase/orders", po);
  mountDoc(router, "/purchase/invoices", pinv);
  mountDoc(router, "/purchase/returns", pret);

  const scoped = [requireAuth, companyScope];

  router.get("/purchase/grns/:id", ...scoped, requirePermission("purchase.view"), asyncHandler(async (req, res) => {
    const data = await prisma.grn.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: { lines: true, party: true },
    });
    res.json({ data });
  }));

  router.get("/purchase/grns", ...scoped, requirePermission("purchase.view"), asyncHandler(async (req, res) => {
    const data = await prisma.grn.findMany({
      where: { companyId: req.companyId },
      include: { lines: true, party: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json({ data });
  }));

  router.post("/purchase/grns", ...scoped, requirePermission("purchase.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      partyId: z.string().uuid(),
      warehouseId: z.string().uuid(),
      purchaseOrderId: z.string().uuid().optional(),
      date: z.string(),
      notes: z.string().optional(),
      extra: z.record(z.string(), z.any()).optional(),
      lines: z.array(z.object({
        productId: z.string().uuid(),
        qty: z.number().positive(),
        unitCost: z.number().nonnegative().optional(),
      })).min(1),
    }).parse(req.body);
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
          lines: { create: body.lines },
        },
        include: { lines: true },
      });
    });
    res.status(201).json({ data });
  }));

  router.post("/purchase/grns/:id/confirm", ...scoped, requirePermission("purchase.manage"), asyncHandler(async (req, res) => {
    const grn = await prisma.grn.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: { lines: true },
    });
    const data = await prisma.$transaction(async (tx) => {
      for (const line of grn.lines) {
        await applyStockMove(tx, {
          companyId: req.companyId,
          warehouseId: grn.warehouseId,
          productId: line.productId,
          qtyDelta: Number(line.qty),
          txnType: "GRN",
          refType: "GRN",
          refId: grn.id,
          unitCost: Number(line.unitCost),
        });
      }
      return tx.grn.update({ where: { id: grn.id }, data: { status: "CONFIRMED" }, include: { lines: true } });
    });
    res.json({ data });
  }));

  router.get("/purchase/payments/:id", ...scoped, requirePermission("purchase.view"), asyncHandler(async (req, res) => {
    const data = await prisma.supplierPayment.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: { party: true, allocations: true },
    });
    res.json({ data });
  }));

  router.get("/purchase/payments", ...scoped, requirePermission("purchase.view"), asyncHandler(async (req, res) => {
    const data = await prisma.supplierPayment.findMany({
      where: { companyId: req.companyId },
      include: { party: true, allocations: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json({ data });
  }));

  router.post("/purchase/payments", ...scoped, requirePermission("purchase.manage"), asyncHandler(async (req, res) => {
    z.object({
      partyId: z.string().uuid(),
      date: z.string(),
      method: z.enum(["CASH", "UPI", "BANK", "CHEQUE", "CARD"]),
      amount: z.number().positive(),
      reference: z.string().optional(),
      notes: z.string().optional(),
      extra: z.record(z.string(), z.any()).optional(),
      allocations: z.array(z.object({ invoiceId: z.string().uuid(), amount: z.number().positive() })).optional(),
    }).parse(req.body);
    res.status(201).json({ data: await pinv.pay(req) });
  }));
}
