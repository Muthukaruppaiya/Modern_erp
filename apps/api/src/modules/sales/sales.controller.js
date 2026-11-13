import { z } from "zod";
import { DOC_TYPES } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { documentModule } from "../documents/documents.service.js";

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
  quotationId: z.string().uuid().optional(),
  salesOrderId: z.string().uuid().optional(),
  validUntil: z.string().optional(),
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

export function salesRoutes(router) {
  const qt = documentModule({
    model: "quotation",
    docType: DOC_TYPES.QUOTATION,
    permissionView: "sales.view",
    permissionManage: "sales.manage",
    extraFields: ["validUntil"],
  });
  const so = documentModule({
    model: "salesOrder",
    docType: DOC_TYPES.SALES_ORDER,
    permissionView: "sales.view",
    permissionManage: "sales.manage",
    extraFields: ["warehouseId", "quotationId"],
  });
  const sinv = documentModule({
    model: "salesInvoice",
    docType: DOC_TYPES.SALES_INVOICE,
    permissionView: "sales.view",
    permissionManage: "sales.manage",
    extraFields: ["warehouseId", "salesOrderId"],
    stockOnConfirm: { sign: -1, txnType: "SALE" },
    paymentModel: {
      model: "customerPayment",
      invoiceModel: "salesInvoice",
      docType: DOC_TYPES.CUSTOMER_PAYMENT,
    },
  });
  const sret = documentModule({
    model: "salesReturn",
    docType: DOC_TYPES.SALES_RETURN,
    permissionView: "sales.view",
    permissionManage: "sales.manage",
    extraFields: ["warehouseId"],
    stockOnConfirm: { sign: 1, txnType: "SALE_RETURN" },
  });

  mountDoc(router, "/sales/quotations", qt);
  mountDoc(router, "/sales/orders", so);
  mountDoc(router, "/sales/invoices", sinv);
  mountDoc(router, "/sales/returns", sret);

  const scoped = [requireAuth, companyScope];

  router.get("/sales/payments/:id", ...scoped, requirePermission("sales.view"), asyncHandler(async (req, res) => {
    const data = await prisma.customerPayment.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: { party: true, allocations: true },
    });
    res.json({ data });
  }));

  router.get("/sales/payments", ...scoped, requirePermission("sales.view"), asyncHandler(async (req, res) => {
    const data = await prisma.customerPayment.findMany({
      where: { companyId: req.companyId },
      include: { party: true, allocations: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json({ data });
  }));

  router.post("/sales/payments", ...scoped, requirePermission("sales.manage"), asyncHandler(async (req, res) => {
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
    res.status(201).json({ data: await sinv.pay(req) });
  }));
}
