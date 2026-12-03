import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../lib/errors.js";
import { dateString } from "../../lib/guards.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";

export const scoped = [requireAuth, companyScope];

export const lineSchema = z.object({
  productId: z.string().uuid(),
  qty: z.number().positive(),
  rate: z.number().nonnegative(),
  taxRate: z.number().min(0).max(100).optional(),
  hsnSac: z.string().optional(),
  batchNo: z.string().max(60).optional().nullable(),
  serialNos: z.array(z.string().min(1).max(80)).max(5000).optional(),
  qcTemplateId: z.string().uuid().optional().nullable(),
});

/** Optional tax / dimension fields on invoice headers. */
export const taxHeaderFields = {
  tdsSectionId: z.string().uuid().optional().nullable(),
  tcsRate: z.number().min(0).max(10).optional(),
  costCentreId: z.string().uuid().optional().nullable(),
};

/** TCS amount on (taxable + GST), rounded to the rupee. */
export function tcsOn(totals, rate) {
  const base = Number(totals.subtotal) + Number(totals.cgst) + Number(totals.sgst) + Number(totals.igst);
  return Math.round((base * Number(rate || 0)) / 100);
}

export const paymentSchema = z.object({
  partyId: z.string().uuid(),
  date: dateString,
  method: z.enum(["CASH", "UPI", "BANK", "CHEQUE", "CARD"]),
  amount: z.number().positive(),
  accountId: z.string().uuid().optional().nullable(),
  reference: z.string().optional(),
  notes: z.string().optional(),
  extra: z.record(z.string(), z.any()).optional(),
  allocations: z.array(z.object({ invoiceId: z.string().uuid(), amount: z.number().positive() })).optional(),
});

export function mountDoc(router, path, mod, headerSchema) {
  const view = requirePermission(mod.permissionView);
  const manage = requirePermission(mod.permissionManage);
  if (mod.openInvoices) {
    // Must be registered before `${path}/:id`.
    router.get(`${path}/open`, ...scoped, view, asyncHandler(async (req, res) => {
      res.json({ data: await mod.openInvoices(req) });
    }));
  }
  router.get(path, ...scoped, view, asyncHandler(async (req, res) => {
    res.json(await mod.list(req));
  }));
  router.get(`${path}/:id`, ...scoped, view, asyncHandler(async (req, res) => {
    res.json({ data: await mod.get(req) });
  }));
  router.post(path, ...scoped, manage, asyncHandler(async (req, res) => {
    req.body = headerSchema.parse(req.body);
    res.status(201).json({ data: await mod.create(req) });
  }));
  router.post(`${path}/:id/confirm`, ...scoped, manage, asyncHandler(async (req, res) => {
    res.json({ data: await mod.confirm(req) });
  }));
  router.post(`${path}/:id/cancel`, ...scoped, manage, asyncHandler(async (req, res) => {
    res.json({ data: await mod.cancel(req) });
  }));
}

export function mountPayments(router, path, model, invoiceMod, perm) {
  const include = { party: true, account: true, allocations: { include: { invoice: { select: { id: true, number: true, date: true, grandTotal: true } } } } };
  router.get(`${path}/:id`, ...scoped, requirePermission(`${perm}.view`), asyncHandler(async (req, res) => {
    const data = await prisma[model].findFirst({ where: { id: req.params.id, companyId: req.companyId }, include });
    if (!data) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Payment not found" } });
    res.json({ data });
  }));
  router.get(path, ...scoped, requirePermission(`${perm}.view`), asyncHandler(async (req, res) => {
    const where = { companyId: req.companyId };
    if (req.query.partyId) where.partyId = String(req.query.partyId);
    const data = await prisma[model].findMany({ where, include, orderBy: { createdAt: "desc" }, take: 200 });
    res.json({ data });
  }));
  router.post(path, ...scoped, requirePermission(`${perm}.manage`), asyncHandler(async (req, res) => {
    req.body = paymentSchema.parse(req.body);
    res.status(201).json({ data: await invoiceMod.pay(req) });
  }));
  router.post(`${path}/:id/cancel`, ...scoped, requirePermission(`${perm}.manage`), asyncHandler(async (req, res) => {
    res.json({ data: await invoiceMod.cancelPayment(req) });
  }));
}
