import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { companySettings, DEFAULT_SETTINGS } from "../../lib/companySettings.js";
import { lotsForRef } from "../../lib/stock.js";

const scoped = [requireAuth, companyScope];

/** Printable documents: URL kind → model, title, permission. */
const KINDS = {
  "sales-invoice": { model: "salesInvoice", title: "Tax Invoice", perm: "sales.view", party: "Bill to" },
  quotation: { model: "quotation", title: "Quotation", perm: "sales.view", party: "Quotation for" },
  "sales-order": { model: "salesOrder", title: "Sales Order", perm: "sales.view", party: "Customer" },
  "sales-return": { model: "salesReturn", title: "Credit Note", perm: "sales.view", party: "Customer" },
  "purchase-order": { model: "purchaseOrder", title: "Purchase Order", perm: "purchase.view", party: "Supplier" },
  grn: { model: "grn", title: "Goods Receipt Note", perm: "purchase.view", party: "Received from" },
  "purchase-invoice": { model: "purchaseInvoice", title: "Purchase Invoice", perm: "purchase.view", party: "Supplier" },
  "purchase-return": { model: "purchaseReturn", title: "Debit Note", perm: "purchase.view", party: "Supplier" },
  receipt: { model: "customerPayment", title: "Payment Receipt", perm: "sales.view", party: "Received from", payment: true },
  payment: { model: "supplierPayment", title: "Payment Voucher", perm: "purchase.view", party: "Paid to", payment: true },
};

const settingsSchema = z.object({
  print: z.object({
    logo: z.string().max(400_000).refine((v) => !v || /^data:image\/(png|jpe?g|svg\+xml|webp);base64,/.test(v), "Logo must be a PNG, JPEG, WEBP or SVG image").optional(),
    bankName: z.string().max(120).optional(),
    bankAccount: z.string().max(40).optional(),
    bankIfsc: z.string().max(20).optional(),
    bankBranch: z.string().max(120).optional(),
    upiId: z.string().max(80).optional(),
    signatory: z.string().max(80).optional(),
    terms: z.string().max(2000).optional(),
    footer: z.string().max(300).optional(),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  }).partial().optional(),
  approval: z.object({
    poLimit: z.number().nonnegative().max(1e12),
    prLevels: z.array(z.object({
      level: z.number().int().min(1).max(3),
      name: z.string().trim().min(2).max(60),
      minAmount: z.number().nonnegative().max(1e12),
    })).min(1).max(3).refine((ls) => new Set(ls.map((l) => l.level)).size === ls.length, "Each level number once"),
  }).partial().optional(),
  inventory: z.object({
    valuation: z.enum(["FIFO", "AVERAGE"]),
    expiryWarnDays: z.number().int().min(1).max(365),
  }).partial().optional(),
  weighbridge: z.object({
    baudRate: z.number().int().refine((n) => [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].includes(n), "Unsupported baud rate"),
    pattern: z.string().max(200).refine((p) => { try { new RegExp(p); return true; } catch { return false; } }, "Invalid pattern"),
  }).partial().optional(),
});

export function printRoutes(router) {
  router.get("/company/settings", ...scoped, asyncHandler(async (req, res) => {
    res.json({ data: companySettings(req.company) });
  }));

  router.put("/company/settings", ...scoped, requirePermission("company.manage"), asyncHandler(async (req, res) => {
    const body = settingsSchema.parse(req.body);
    const current = companySettings(req.company);
    const next = {};
    for (const k of Object.keys(DEFAULT_SETTINGS)) next[k] = { ...current[k], ...(body[k] || {}) };
    await prisma.company.update({ where: { id: req.companyId }, data: { settings: next } });
    res.json({ data: next });
  }));

  router.get("/print/:kind/:id", ...scoped, asyncHandler(async (req, res, next) => {
    const def = KINDS[req.params.kind];
    if (!def) throw new AppError(404, "NOT_FOUND", "Unknown document type");
    await new Promise((resolve, reject) => requirePermission(def.perm)(req, res, (e) => (e ? reject(e) : resolve())));
    const include = def.payment
      ? { party: true, account: true, allocations: { include: { invoice: { select: { number: true, date: true, grandTotal: true } } } } }
      : { party: true, lines: true };
    const doc = await prisma[def.model].findFirst({ where: { id: req.params.id, companyId: req.companyId }, include });
    if (!doc) throw new AppError(404, "NOT_FOUND", "Document not found");

    if (doc.lines?.length) {
      const products = await prisma.product.findMany({
        where: { id: { in: doc.lines.map((l) => l.productId) }, companyId: req.companyId },
        select: { id: true, name: true, sku: true, hsnSac: true, uom: { select: { code: true } } },
      });
      const byId = Object.fromEntries(products.map((p) => [p.id, p]));
      const REF = { "sales-invoice": "SALES_INVOICE", "sales-return": "SALES_RETURN", "purchase-return": "PURCHASE_RETURN", grn: "GRN" };
      const lots = REF[req.params.kind] ? await lotsForRef(prisma, { companyId: req.companyId, refType: REF[req.params.kind], refId: doc.id }) : {};
      doc.lines = doc.lines.map((l) => ({ ...l, product: byId[l.productId] || null, lots: (lots[l.productId] || []).filter((x) => !l.batchNo || x.batchNo === l.batchNo) }));
    }
    const [warehouse, branch] = await Promise.all([
      doc.warehouseId ? prisma.warehouse.findFirst({ where: { id: doc.warehouseId, companyId: req.companyId }, select: { name: true, code: true } }) : null,
      prisma.branch.findFirst({ where: { companyId: req.companyId, isHeadOffice: true }, select: { address: true } }),
    ]);
    const c = req.company;
    res.json({
      data: {
        kind: req.params.kind,
        title: def.title,
        partyLabel: def.party,
        company: {
          legalName: c.legalName, tradeName: c.tradeName, gstin: c.gstin, pan: c.pan, stateCode: c.stateCode,
          address: c.address || branch?.address || "", city: c.city, pincode: c.pincode, phone: c.phone, email: c.email,
        },
        settings: companySettings(c).print,
        warehouse,
        doc,
      },
    });
  }));
}
