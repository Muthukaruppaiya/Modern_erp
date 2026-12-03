import crypto from "node:crypto";
import { z } from "zod";
import { DOC_TYPES } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { companySettings } from "../../lib/companySettings.js";
import { rateLimit } from "../../lib/rateLimit.js";
import { packNotes, prepareTradeDocument } from "../documents/documents.service.js";

/**
 * Sales quotation → customer:
 *   share   — marks the quotation sent (a draft is finalised) and gives a private link for the customer
 *   public  — the customer opens the link (no login), sees the quotation, and Accepts / asks for changes / declines
 *   convert — an accepted (or any confirmed) quotation becomes a draft sales order with the same items and rates
 */
const scoped = [requireAuth, companyScope];
const TX = { timeout: 30000, maxWait: 10000 };
const today = () => new Date(new Date().toISOString().slice(0, 10));
const expired = (q) => Boolean(q.validUntil && new Date(q.validUntil) < today());

async function loadQuote(where) {
  const q = await prisma.quotation.findFirst({ where, include: { lines: true, party: true, orders: { select: { id: true, number: true, status: true } } } });
  if (!q) throw new AppError(404, "NOT_FOUND", "Quotation not found");
  return q;
}

export function quotationRoutes(router) {
  router.post("/sales/quotations/:id/share", ...scoped, requirePermission("sales.manage"), asyncHandler(async (req, res) => {
    const q = await loadQuote({ id: req.params.id, companyId: req.companyId });
    if (q.status === "CANCELLED") throw new AppError(400, "INVALID", "A cancelled quotation cannot be sent");
    const data = await prisma.quotation.update({
      where: { id: q.id },
      data: {
        shareToken: q.shareToken || crypto.randomBytes(24).toString("base64url"),
        sentAt: q.sentAt || new Date(),
        // What the customer sees must not change afterwards: sending finalises a draft.
        ...(q.status === "DRAFT" ? { status: "CONFIRMED" } : {}),
      },
    });
    res.json({ data: { token: data.shareToken, sentAt: data.sentAt, status: data.status } });
  }));

  router.post("/sales/quotations/:id/convert", ...scoped, requirePermission("sales.manage"), asyncHandler(async (req, res) => {
    const body = z.object({ warehouseId: z.string().uuid().optional() }).parse(req.body || {});
    const q = await loadQuote({ id: req.params.id, companyId: req.companyId });
    if (q.status === "CANCELLED") throw new AppError(400, "INVALID", "Quotation is cancelled");
    if (q.response === "DECLINED") throw new AppError(400, "INVALID", "The customer declined this quotation");
    const live = q.orders.find((o) => o.status !== "CANCELLED");
    if (live) throw new AppError(409, "DUPLICATE", `Already converted to ${live.number}`);
    let warehouseId = body.warehouseId;
    if (warehouseId) {
      if (!(await prisma.warehouse.findFirst({ where: { id: warehouseId, companyId: req.companyId } }))) throw new AppError(400, "INVALID", "Warehouse not found");
    } else {
      warehouseId = (await prisma.warehouse.findFirst({ where: { companyId: req.companyId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }))?.id || null;
    }
    const data = await prisma.$transaction(async (tx) => {
      const { lines, totals } = await prepareTradeDocument(tx, {
        companyId: req.companyId, company: req.company, partyId: q.partyId,
        lines: q.lines.map((l) => ({ productId: l.productId, qty: Number(l.qty), rate: Number(l.rate), taxRate: Number(l.taxRate), hsnSac: l.hsnSac || undefined })),
      });
      const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.SALES_ORDER });
      const memo = `From quotation ${q.number}${q.response === "ACCEPTED" ? ` · accepted by ${q.responseBy || "customer"} on ${q.respondedAt.toISOString().slice(0, 10)}` : ""}`;
      return tx.salesOrder.create({
        data: { companyId: req.companyId, partyId: q.partyId, warehouseId, quotationId: q.id, number, date: today(), status: "DRAFT", notes: packNotes(memo, null), ...totals, lines: { create: lines } },
      });
    }, TX);
    res.status(201).json({ data });
  }));

  // ---------------------------------------------------------------- customer link (no login)
  const publicLimit = rateLimit({ windowMs: 60 * 60_000, max: 120, message: "Too many requests — try again later" });

  router.get("/public/quotation/:token", publicLimit, asyncHandler(async (req, res) => {
    const q = await prisma.quotation.findUnique({ where: { shareToken: String(req.params.token) }, include: { lines: true, party: true } });
    if (!q) throw new AppError(404, "NOT_FOUND", "This quotation link is not valid");
    if (!q.viewedAt) await prisma.quotation.update({ where: { id: q.id }, data: { viewedAt: new Date() } });
    const [company, products] = await Promise.all([
      prisma.company.findUnique({ where: { id: q.companyId } }),
      prisma.product.findMany({ where: { id: { in: q.lines.map((l) => l.productId) } }, select: { id: true, name: true, sku: true, uom: { select: { code: true } } } }),
    ]);
    const byId = Object.fromEntries(products.map((p) => [p.id, p]));
    const st = companySettings(company).print;
    let memo = "";
    try { memo = q.notes ? (JSON.parse(q.notes).memo ?? q.notes) : ""; } catch { memo = q.notes || ""; }
    res.json({
      data: {
        company: { name: company.tradeName || company.legalName, legalName: company.legalName, gstin: company.gstin, address: [company.address, company.city, company.pincode].filter(Boolean).join(", "), phone: company.phone, email: company.email, stateCode: company.stateCode },
        print: { logo: st.logo, accent: st.accent, terms: st.terms, signatory: st.signatory, bankName: st.bankName, bankAccount: st.bankAccount, bankIfsc: st.bankIfsc, upiId: st.upiId },
        customer: { name: q.party.name, gstin: q.party.gstin, address: [q.party.address, q.party.city, q.party.pincode].filter(Boolean).join(", "), stateCode: q.party.stateCode },
        quotation: {
          number: q.number, date: q.date, validUntil: q.validUntil, notes: memo, cancelled: q.status === "CANCELLED", expired: expired(q),
          subtotal: q.subtotal, cgst: q.cgst, sgst: q.sgst, igst: q.igst, grandTotal: q.grandTotal,
          response: q.response, respondedAt: q.respondedAt, responseBy: q.responseBy, responseNote: q.responseNote,
        },
        lines: q.lines.map((l) => ({ id: l.id, product: byId[l.productId]?.name, sku: byId[l.productId]?.sku, uom: byId[l.productId]?.uom?.code, hsnSac: l.hsnSac, qty: l.qty, rate: l.rate, taxRate: l.taxRate, taxable: l.taxable, lineTotal: l.lineTotal })),
      },
    });
  }));

  router.post("/public/quotation/:token/respond", publicLimit, asyncHandler(async (req, res) => {
    const body = z.object({
      action: z.enum(["ACCEPTED", "CHANGES", "DECLINED"]),
      name: z.string().trim().min(2, "Enter your name").max(80),
      note: z.string().trim().max(1000).optional(),
    }).parse(req.body);
    if (body.action !== "ACCEPTED" && !body.note) throw new AppError(400, "INVALID", "Please tell us what to change or why");
    const q = await prisma.quotation.findUnique({ where: { shareToken: String(req.params.token) } });
    if (!q) throw new AppError(404, "NOT_FOUND", "This quotation link is not valid");
    if (q.status === "CANCELLED") throw new AppError(400, "CLOSED", "This quotation has been withdrawn");
    if (["ACCEPTED", "DECLINED"].includes(q.response)) throw new AppError(400, "CLOSED", `You already ${q.response.toLowerCase()} this quotation`);
    if (body.action === "ACCEPTED" && expired(q)) throw new AppError(400, "EXPIRED", "This quotation has expired — please ask for a fresh one");
    await prisma.quotation.update({
      where: { id: q.id },
      data: { response: body.action, respondedAt: new Date(), responseBy: body.name, responseNote: body.note || null },
    });
    res.json({ data: { response: body.action } });
  }));
}
