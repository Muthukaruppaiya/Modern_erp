import crypto from "node:crypto";
import { z } from "zod";
import { DOC_TYPES, round2 } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission, requireAnyPermission } from "../../middleware/auth.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { assertOwned, dateString } from "../../lib/guards.js";
import { companySettings } from "../../lib/companySettings.js";
import { rateLimit } from "../../lib/rateLimit.js";
import { packNotes, prepareTradeDocument } from "../documents/documents.service.js";

/**
 * Sourcing: Purchase request (PR) → level-wise approval → RFQ to several suppliers → quotes →
 * comparison (L1/L2/L3) → award → purchase order(s). The PO then follows the normal flow
 * (PO approval if above limit → confirm → gate / weighment → GRN → QC → bill).
 *
 * PR statuses : DRAFT → PENDING_APPROVAL → APPROVED → SOURCING (on an RFQ) → ORDERED;  REJECTED / CANCELLED
 * RFQ statuses: DRAFT → SENT → QUOTED → AWARDED;  CANCELLED
 */
const scoped = [requireAuth, companyScope];
const TX = { timeout: 30000, maxWait: 10000 };
const r3 = (n) => Math.round(Number(n) * 1000) / 1000;
const isAdmin = (req) => req.roleName === "Admin";
const canBuy = requireAnyPermission("purchase.manage");
const canRequest = requireAnyPermission("purchase.request", "purchase.manage");

// ------------------------------------------------------------------ helpers

/** Approval levels that apply to a PR of this value (in order). */
export function levelsFor(company, amount) {
  const all = companySettings(company).approval.prLevels || [];
  return [...all].sort((a, b) => a.level - b.level).filter((l) => Number(amount) >= Number(l.minAmount || 0));
}

async function userNames(ids) {
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(ids.filter(Boolean))] } }, select: { id: true, name: true } });
  return Object.fromEntries(users.map((u) => [u.id, u.name]));
}

async function productMap(ids) {
  const ps = await prisma.product.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, sku: true, purchasePrice: true, hsnSac: true, uom: { select: { code: true } }, taxRate: { select: { rate: true } } } });
  return Object.fromEntries(ps.map((p) => [p.id, p]));
}

/** What the current user may do with a PR. */
function prPermissions(req, pr) {
  const levels = levelsFor(req.company, pr.estimatedTotal);
  const next = pr.status === "PENDING_APPROVAL" ? levels[pr.levelsDone] || null : null;
  const already = (pr.approvals || []).some((a) => a.userId === req.user.id && a.action === "APPROVED" && a.createdAt >= (pr.submittedAt || 0));
  const hasLevel = next && (isAdmin(req) || req.permissions?.includes(`pr.approve.${next.level}`));
  const own = pr.requestedById === req.user.id;
  let blocked = null;
  if (next && hasLevel && !isAdmin(req)) {
    if (own) blocked = "You raised this request — another person must approve it";
    else if (already) blocked = "You already approved an earlier level of this request";
  }
  return {
    levels,
    nextLevel: next,
    canApprove: Boolean(next && hasLevel && !blocked),
    approveBlockedReason: blocked,
    canEdit: own && ["DRAFT", "REJECTED"].includes(pr.status),
  };
}

const prLineSchema = z.object({
  productId: z.string().uuid(),
  qty: z.number().positive(),
  estRate: z.number().nonnegative().optional(),
  remarks: z.string().max(300).optional().nullable(),
});
const prSchema = z.object({
  date: dateString,
  requiredBy: dateString.optional().nullable(),
  department: z.string().max(80).optional().nullable(),
  warehouseId: z.string().uuid().optional().nullable(),
  costCentreId: z.string().uuid().optional().nullable(),
  priority: z.enum(["LOW", "NORMAL", "URGENT"]).optional(),
  purpose: z.string().max(1000).optional().nullable(),
  lines: z.array(prLineSchema).min(1).max(200),
  submit: z.boolean().optional(),
});

async function preparePr(req, body) {
  if (body.warehouseId) await assertOwned(prisma, "warehouse", body.warehouseId, req.companyId, "Warehouse");
  if (body.costCentreId) await assertOwned(prisma, "costCentre", body.costCentreId, req.companyId, "Cost centre");
  const products = await assertOwned(prisma, "product", body.lines.map((l) => l.productId), req.companyId, "Product");
  const byId = Object.fromEntries(products.map((p) => [p.id, p]));
  const lines = body.lines.map((l) => ({
    productId: l.productId, qty: l.qty, remarks: l.remarks || null,
    estRate: l.estRate ?? Number(byId[l.productId].purchasePrice || 0),
  }));
  const estimatedTotal = round2(lines.reduce((s, l) => s + l.qty * l.estRate, 0));
  let branchId = null;
  if (body.warehouseId) branchId = (await prisma.warehouse.findUnique({ where: { id: body.warehouseId } }))?.branchId || null;
  return {
    head: {
      date: new Date(body.date), requiredBy: body.requiredBy ? new Date(body.requiredBy) : null, department: body.department || null,
      warehouseId: body.warehouseId || null, branchId, costCentreId: body.costCentreId || null, priority: body.priority || "NORMAL",
      purpose: body.purpose || null, estimatedTotal,
    },
    lines,
  };
}

function submitData(req, estimatedTotal) {
  const levels = levelsFor(req.company, estimatedTotal);
  if (!levels.length) return { status: "APPROVED", levelsRequired: 0, levelsDone: 0, submittedAt: new Date(), approvedAt: new Date() };
  return { status: "PENDING_APPROVAL", levelsRequired: levels.length, levelsDone: 0, submittedAt: new Date(), approvedAt: null };
}

async function loadPr(req, include = true) {
  const pr = await prisma.purchaseRequest.findFirst({
    where: { id: req.params.id, companyId: req.companyId },
    include: include ? { lines: true, approvals: { orderBy: { createdAt: "asc" } } } : undefined,
  });
  if (!pr) throw new AppError(404, "NOT_FOUND", "Purchase request not found");
  return pr;
}

// ------------------------------------------------------------------ quotes

const quoteSchema = z.object({
  quoteRef: z.string().max(60).optional().nullable(),
  validUntil: dateString.optional().nullable(),
  deliveryDays: z.number().int().min(0).max(365).optional().nullable(),
  paymentTermsDays: z.number().int().min(0).max(365).optional().nullable(),
  freight: z.number().min(0).optional(),
  remarks: z.string().max(1000).optional().nullable(),
  lines: z.array(z.object({
    rfqLineId: z.string().uuid(),
    rate: z.number().positive(),
    discountPct: z.number().min(0).max(100).optional(),
    taxRate: z.number().min(0).max(40).optional(),
    deliveryDays: z.number().int().min(0).max(365).optional().nullable(),
    remarks: z.string().max(300).optional().nullable(),
  })).min(1),
});

async function saveQuote(tx, rfq, sup, body, enteredBy) {
  if (!["SENT", "QUOTED"].includes(rfq.status)) throw new AppError(400, "INVALID", rfq.status === "DRAFT" ? "Send the RFQ before recording quotes" : "This RFQ is closed for quotes");
  const lineIds = new Set(rfq.lines.map((l) => l.id));
  for (const l of body.lines) if (!lineIds.has(l.rfqLineId)) throw new AppError(400, "INVALID", "Quote line does not belong to this RFQ");
  await tx.rfqQuoteLine.deleteMany({ where: { rfqSupplierId: sup.id } });
  await tx.rfqQuoteLine.createMany({
    data: body.lines.map((l) => ({
      rfqSupplierId: sup.id, rfqLineId: l.rfqLineId, rate: l.rate, discountPct: l.discountPct || 0,
      taxRate: l.taxRate ?? 18, deliveryDays: l.deliveryDays ?? null, remarks: l.remarks || null,
    })),
  });
  await tx.rfqSupplier.update({
    where: { id: sup.id },
    data: {
      status: "QUOTED", quotedAt: new Date(), quoteRef: body.quoteRef || null, validUntil: body.validUntil ? new Date(body.validUntil) : null,
      deliveryDays: body.deliveryDays ?? null, paymentTermsDays: body.paymentTermsDays ?? null, freight: body.freight || 0,
      remarks: body.remarks || null, enteredBy,
    },
  });
  await tx.rfq.update({ where: { id: rfq.id }, data: { status: "QUOTED" } });
}

/**
 * Comparison: net rate after discount, freight spread over the supplier's quoted value, landed cost per line
 * (GST shown separately — it is input credit for a registered buyer). L1 = lowest landed cost per line.
 */
async function comparison(rfq) {
  const products = await productMap(rfq.lines.map((l) => l.productId));
  const parties = await prisma.party.findMany({ where: { id: { in: rfq.suppliers.map((s) => s.partyId) } }, select: { id: true, name: true, gstin: true, stateCode: true } });
  const pn = Object.fromEntries(parties.map((p) => [p.id, p]));
  const sups = rfq.suppliers.map((s) => {
    const quoted = s.lines.map((q) => {
      const line = rfq.lines.find((l) => l.id === q.rfqLineId);
      const net = Number(q.rate) * (1 - Number(q.discountPct) / 100);
      return { ...q, net, value: net * Number(line.qty) };
    });
    const value = quoted.reduce((t, q) => t + q.value, 0);
    return { s, quoted, value, freight: Number(s.freight) };
  });
  const lines = rfq.lines.map((l) => {
    const p = products[l.productId];
    const offers = sups
      .map(({ s, quoted, value, freight }) => {
        const q = quoted.find((x) => x.rfqLineId === l.id);
        if (!q) return null;
        const freightShare = value > 0 ? (freight * q.value) / value : 0;
        const landed = q.value + freightShare;
        return {
          rfqSupplierId: s.id, partyId: s.partyId, supplier: pn[s.partyId]?.name, rate: Number(q.rate), discountPct: Number(q.discountPct),
          netRate: round2(q.net), taxRate: Number(q.taxRate), amount: round2(q.value), freightShare: round2(freightShare),
          landed: round2(landed), landedPerUnit: round2(landed / Number(l.qty)), gst: round2((q.value * Number(q.taxRate)) / 100),
          deliveryDays: q.deliveryDays ?? s.deliveryDays, remarks: q.remarks,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.landed - b.landed)
      .map((o, i) => ({ ...o, rank: `L${i + 1}` }));
    return {
      id: l.id, productId: l.productId, product: p?.name, sku: p?.sku, uom: p?.uom?.code, qty: Number(l.qty), description: l.description,
      lastPurchasePrice: Number(p?.purchasePrice || 0), awardedTo: l.awardedTo, offers,
      saving: offers.length > 1 ? round2(offers[offers.length - 1].landed - offers[0].landed) : 0,
    };
  });
  const totals = sups.map(({ s, quoted, value, freight }) => {
    const gst = quoted.reduce((t, q) => t + (q.value * Number(q.taxRate)) / 100, 0);
    return {
      rfqSupplierId: s.id, partyId: s.partyId, supplier: pn[s.partyId]?.name, status: s.status, linesQuoted: quoted.length,
      allLines: quoted.length === rfq.lines.length, value: round2(value), freight: round2(freight), gst: round2(gst),
      total: round2(value + freight + gst), deliveryDays: s.deliveryDays, paymentTermsDays: s.paymentTermsDays, validUntil: s.validUntil, quoteRef: s.quoteRef, poId: s.poId,
      l1Lines: lines.filter((l) => l.offers[0]?.rfqSupplierId === s.id).length,
    };
  });
  const complete = totals.filter((t) => t.allLines && t.status === "QUOTED").sort((a, b) => a.value + a.freight - (b.value + b.freight));
  return {
    lines,
    suppliers: totals,
    recommendation: {
      lineWise: lines.map((l) => ({ rfqLineId: l.id, rfqSupplierId: l.offers[0]?.rfqSupplierId || null })),
      lineWiseTotal: round2(lines.reduce((t, l) => t + (l.offers[0]?.landed || 0), 0)),
      singleSupplier: complete[0] ? { rfqSupplierId: complete[0].rfqSupplierId, supplier: complete[0].supplier, landed: round2(complete[0].value + complete[0].freight) } : null,
    },
  };
}

async function loadRfq(where) {
  const rfq = await prisma.rfq.findFirst({ where, include: { lines: { orderBy: { id: "asc" } }, suppliers: { include: { lines: true } } } });
  if (!rfq) throw new AppError(404, "NOT_FOUND", "RFQ not found");
  return rfq;
}

// ------------------------------------------------------------------ routes

export function sourcingRoutes(router) {
  // ================================================================ purchase requests
  router.get("/purchase/requests", ...scoped, requireAnyPermission("purchase.view", "purchase.request"), asyncHandler(async (req, res) => {
    const view = String(req.query.view || "all");
    const where = { companyId: req.companyId };
    if (view === "mine") where.requestedById = req.user.id;
    if (view === "approve") where.status = "PENDING_APPROVAL";
    if (view === "approved") where.status = { in: ["APPROVED", "SOURCING"] };
    if (req.query.status) where.status = String(req.query.status);
    const rows = await prisma.purchaseRequest.findMany({ where, include: { lines: true, approvals: true }, orderBy: { createdAt: "desc" }, take: 300 });
    const names = await userNames(rows.map((r) => r.requestedById));
    let data = rows.map((r) => {
      const perm = prPermissions(req, r);
      return {
        id: r.id, number: r.number, date: r.date, requiredBy: r.requiredBy, department: r.department, priority: r.priority, status: r.status,
        estimatedTotal: r.estimatedTotal, lines: r.lines.length, requestedBy: names[r.requestedById] || "—", levelsDone: r.levelsDone,
        levelsRequired: r.levelsRequired, nextLevel: perm.nextLevel?.name || null, canApprove: perm.canApprove, purpose: r.purpose,
      };
    });
    if (view === "approve") data = data.filter((r) => r.canApprove);
    res.json({ data });
  }));

  router.get("/purchase/requests/:id", ...scoped, requireAnyPermission("purchase.view", "purchase.request"), asyncHandler(async (req, res) => {
    const pr = await loadPr(req);
    const [products, names, rfqLinks] = await Promise.all([
      productMap(pr.lines.map((l) => l.productId)),
      userNames([pr.requestedById]),
      prisma.rfqLine.findMany({ where: { prLineId: { in: pr.lines.map((l) => l.id) } }, select: { rfq: { select: { id: true, number: true, status: true } } } }),
    ]);
    const pos = await prisma.purchaseOrder.findMany({ where: { companyId: req.companyId, OR: [{ rfqId: { in: [...new Set(rfqLinks.map((r) => r.rfq.id))] } }, { purchaseRequestId: pr.id }] }, select: { id: true, number: true, status: true, grandTotal: true, party: { select: { name: true } } } });
    res.json({
      data: {
        ...pr,
        requestedBy: names[pr.requestedById] || "—",
        lines: pr.lines.map((l) => ({ ...l, product: products[l.productId] || null })),
        rfqs: [...new Map(rfqLinks.map((r) => [r.rfq.id, r.rfq])).values()],
        purchaseOrders: pos,
        ...prPermissions(req, pr),
      },
    });
  }));

  router.post("/purchase/requests", ...scoped, canRequest, asyncHandler(async (req, res) => {
    const body = prSchema.parse(req.body);
    const { head, lines } = await preparePr(req, body);
    const data = await prisma.$transaction(async (tx) => {
      const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.PURCHASE_REQUEST });
      return tx.purchaseRequest.create({
        data: { ...head, companyId: req.companyId, number, requestedById: req.user.id, ...(body.submit ? submitData(req, head.estimatedTotal) : {}), lines: { create: lines } },
      });
    }, TX);
    res.status(201).json({ data });
  }));

  router.put("/purchase/requests/:id", ...scoped, canRequest, asyncHandler(async (req, res) => {
    const pr = await loadPr(req, false);
    if (pr.requestedById !== req.user.id && !isAdmin(req)) throw new AppError(403, "FORBIDDEN", "Only the requester can edit this request");
    if (!["DRAFT", "REJECTED"].includes(pr.status)) throw new AppError(400, "INVALID", "Only draft or rejected requests can be edited");
    const body = prSchema.parse(req.body);
    const { head, lines } = await preparePr(req, body);
    const data = await prisma.$transaction(async (tx) => {
      await tx.purchaseRequestLine.deleteMany({ where: { requestId: pr.id } });
      return tx.purchaseRequest.update({
        where: { id: pr.id },
        data: { ...head, status: "DRAFT", levelsDone: 0, ...(body.submit ? submitData(req, head.estimatedTotal) : {}), lines: { create: lines } },
      });
    }, TX);
    res.json({ data });
  }));

  router.post("/purchase/requests/:id/submit", ...scoped, canRequest, asyncHandler(async (req, res) => {
    const pr = await loadPr(req, false);
    if (pr.requestedById !== req.user.id && !isAdmin(req)) throw new AppError(403, "FORBIDDEN", "Only the requester can submit this request");
    const moved = await prisma.purchaseRequest.updateMany({ where: { id: pr.id, status: { in: ["DRAFT", "REJECTED"] } }, data: submitData(req, pr.estimatedTotal) });
    if (!moved.count) throw new AppError(400, "INVALID", "Only draft or rejected requests can be submitted");
    res.json({ data: await loadPr(req) });
  }));

  router.post("/purchase/requests/:id/approve", ...scoped, asyncHandler(async (req, res) => {
    const body = z.object({ note: z.string().max(500).optional() }).parse(req.body || {});
    const pr = await loadPr(req);
    const perm = prPermissions(req, pr);
    if (!perm.nextLevel) throw new AppError(400, "INVALID", "This request is not waiting for approval");
    if (!perm.canApprove) throw new AppError(403, "FORBIDDEN", perm.approveBlockedReason || `Needs a "${perm.nextLevel.name}" approver (permission pr.approve.${perm.nextLevel.level})`);
    const done = pr.levelsDone + 1;
    const final = done >= perm.levels.length;
    const data = await prisma.$transaction(async (tx) => {
      const moved = await tx.purchaseRequest.updateMany({
        where: { id: pr.id, status: "PENDING_APPROVAL", levelsDone: pr.levelsDone },
        data: { levelsDone: done, ...(final ? { status: "APPROVED", approvedAt: new Date() } : {}) },
      });
      if (!moved.count) throw new AppError(409, "CONFLICT", "Someone else acted on this request — reload");
      await tx.prApproval.create({ data: { requestId: pr.id, level: perm.nextLevel.level, levelName: perm.nextLevel.name, userId: req.user.id, userName: req.user.name, action: "APPROVED", note: body.note || null } });
      return tx.purchaseRequest.findUnique({ where: { id: pr.id } });
    }, TX);
    res.json({ data, final });
  }));

  router.post("/purchase/requests/:id/reject", ...scoped, asyncHandler(async (req, res) => {
    const body = z.object({ note: z.string().min(1, "Give a reason").max(500) }).parse(req.body || {});
    const pr = await loadPr(req);
    const perm = prPermissions(req, pr);
    if (!perm.nextLevel) throw new AppError(400, "INVALID", "This request is not waiting for approval");
    if (!perm.canApprove) throw new AppError(403, "FORBIDDEN", perm.approveBlockedReason || `Needs a "${perm.nextLevel.name}" approver`);
    const data = await prisma.$transaction(async (tx) => {
      const moved = await tx.purchaseRequest.updateMany({ where: { id: pr.id, status: "PENDING_APPROVAL", levelsDone: pr.levelsDone }, data: { status: "REJECTED" } });
      if (!moved.count) throw new AppError(409, "CONFLICT", "Someone else acted on this request — reload");
      await tx.prApproval.create({ data: { requestId: pr.id, level: perm.nextLevel.level, levelName: perm.nextLevel.name, userId: req.user.id, userName: req.user.name, action: "REJECTED", note: body.note } });
      return tx.purchaseRequest.findUnique({ where: { id: pr.id } });
    }, TX);
    res.json({ data });
  }));

  router.post("/purchase/requests/:id/cancel", ...scoped, canRequest, asyncHandler(async (req, res) => {
    const pr = await loadPr(req, false);
    if (pr.requestedById !== req.user.id && !isAdmin(req) && !req.permissions?.includes("purchase.manage")) throw new AppError(403, "FORBIDDEN", "Not allowed");
    const moved = await prisma.purchaseRequest.updateMany({ where: { id: pr.id, status: { in: ["DRAFT", "PENDING_APPROVAL", "REJECTED", "APPROVED"] } }, data: { status: "CANCELLED" } });
    if (!moved.count) throw new AppError(400, "INVALID", "Requests already on an RFQ or ordered cannot be cancelled");
    res.json({ data: true });
  }));

  /** Approved PR → draft PO straight to a chosen supplier (skips the RFQ, e.g. rate contract / regular vendor). */
  router.post("/purchase/requests/:id/direct-po", ...scoped, canBuy, asyncHandler(async (req, res) => {
    const body = z.object({
      partyId: z.string().uuid(),
      warehouseId: z.string().uuid().optional().nullable(),
      date: dateString.optional(),
      note: z.string().max(500).optional().nullable(),
      lines: z.array(z.object({ prLineId: z.string().uuid(), qty: z.number().positive(), rate: z.number().nonnegative(), taxRate: z.number().min(0).max(40).optional() })).min(1),
    }).parse(req.body);
    const pr = await loadPr(req);
    if (pr.status !== "APPROVED") throw new AppError(400, "INVALID", pr.status === "SOURCING" ? "This request is on an RFQ — award it there, or cancel the RFQ first" : "Only approved requests can be ordered");
    const [party] = await assertOwned(prisma, "party", body.partyId, req.companyId, "Supplier");
    if (!party.isSupplier) throw new AppError(400, "INVALID", "Choose a supplier");
    const warehouseId = body.warehouseId || pr.warehouseId || null;
    if (warehouseId) await assertOwned(prisma, "warehouse", warehouseId, req.companyId, "Warehouse");
    const inputs = body.lines.map((l) => {
      const pl = pr.lines.find((x) => x.id === l.prLineId);
      if (!pl) throw new AppError(400, "INVALID", "Line is not on this request");
      const open = r3(Number(pl.qty) - Number(pl.orderedQty));
      if (l.qty > open + 0.0005) throw new AppError(400, "INVALID", `Only ${open} left to order on one of the lines`);
      return { pl, ...l };
    });
    const data = await prisma.$transaction(async (tx) => {
      const { lines, totals } = await prepareTradeDocument(tx, {
        companyId: req.companyId, company: req.company, partyId: party.id,
        lines: inputs.map((l) => ({ productId: l.pl.productId, qty: l.qty, rate: l.rate, ...(l.taxRate != null ? { taxRate: l.taxRate } : {}) })),
      });
      const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.PURCHASE_ORDER });
      const po = await tx.purchaseOrder.create({
        data: {
          companyId: req.companyId, partyId: party.id, warehouseId, number, date: new Date(body.date || new Date().toISOString().slice(0, 10)), status: "DRAFT",
          notes: packNotes(`Direct PO from ${pr.number} (no RFQ)${body.note ? ` · ${body.note}` : ""}`, null), purchaseRequestId: pr.id, ...totals, lines: { create: lines },
        },
      });
      for (const l of inputs) await tx.purchaseRequestLine.update({ where: { id: l.pl.id }, data: { orderedQty: { increment: l.qty } } });
      const ls = await tx.purchaseRequestLine.findMany({ where: { requestId: pr.id } });
      const full = ls.every((l) => Number(l.orderedQty) + 0.0005 >= Number(l.qty));
      await tx.purchaseRequest.update({ where: { id: pr.id }, data: { status: full ? "ORDERED" : "APPROVED" } });
      return po;
    }, TX);
    res.status(201).json({ data });
  }));

  // ================================================================ RFQs
  router.get("/purchase/rfqs", ...scoped, requirePermission("purchase.view"), asyncHandler(async (req, res) => {
    const rows = await prisma.rfq.findMany({ where: { companyId: req.companyId }, include: { lines: true, suppliers: true }, orderBy: { createdAt: "desc" }, take: 300 });
    res.json({
      data: rows.map((r) => ({
        id: r.id, number: r.number, date: r.date, dueDate: r.dueDate, status: r.status, lines: r.lines.length,
        suppliers: r.suppliers.length, quoted: r.suppliers.filter((s) => s.status === "QUOTED").length,
      })),
    });
  }));

  router.post("/purchase/rfqs", ...scoped, canBuy, asyncHandler(async (req, res) => {
    const body = z.object({
      prIds: z.array(z.string().uuid()).optional(),
      lines: z.array(z.object({ productId: z.string().uuid(), qty: z.number().positive(), description: z.string().max(300).optional() })).optional(),
      supplierIds: z.array(z.string().uuid()).min(1, "Choose at least one supplier").max(30),
      dueDate: dateString.optional().nullable(),
      warehouseId: z.string().uuid().optional().nullable(),
      terms: z.string().max(3000).optional().nullable(),
      notes: z.string().max(1000).optional().nullable(),
    }).parse(req.body);
    const suppliers = await assertOwned(prisma, "party", body.supplierIds, req.companyId, "Supplier");
    if (suppliers.some((s) => !s.isSupplier)) throw new AppError(400, "INVALID", "Only suppliers can be invited");
    if (body.warehouseId) await assertOwned(prisma, "warehouse", body.warehouseId, req.companyId, "Warehouse");
    let lines = [];
    let prs = [];
    if (body.prIds?.length) {
      prs = await prisma.purchaseRequest.findMany({ where: { id: { in: body.prIds }, companyId: req.companyId }, include: { lines: true } });
      if (prs.length !== new Set(body.prIds).size) throw new AppError(400, "INVALID", "Purchase request not found");
      const notReady = prs.find((p) => p.status !== "APPROVED");
      if (notReady) throw new AppError(400, "INVALID", `${notReady.number} is ${notReady.status.toLowerCase().replace("_", " ")} — only approved requests can go to RFQ`);
      for (const p of prs) for (const l of p.lines) {
        const open = r3(Number(l.qty) - Number(l.orderedQty));
        // Description is shown to suppliers: only the requester's spec, never internal numbers.
        if (open > 0) lines.push({ productId: l.productId, qty: open, prLineId: l.id, description: l.remarks || null });
      }
    }
    for (const l of body.lines || []) lines.push({ productId: l.productId, qty: l.qty, description: l.description || null });
    if (!lines.length) throw new AppError(400, "INVALID", "Add items — from approved purchase requests or directly");
    await assertOwned(prisma, "product", lines.map((l) => l.productId), req.companyId, "Product");
    const warehouseId = body.warehouseId || prs.find((p) => p.warehouseId)?.warehouseId || null;
    const data = await prisma.$transaction(async (tx) => {
      const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.RFQ });
      const rfq = await tx.rfq.create({
        data: {
          companyId: req.companyId, number, date: new Date(new Date().toISOString().slice(0, 10)), dueDate: body.dueDate ? new Date(body.dueDate) : null,
          warehouseId, terms: body.terms || null, notes: body.notes || null, createdById: req.user.id,
          lines: { create: lines },
          suppliers: { create: suppliers.map((s) => ({ partyId: s.id, token: crypto.randomBytes(24).toString("base64url") })) },
        },
      });
      if (prs.length) await tx.purchaseRequest.updateMany({ where: { id: { in: prs.map((p) => p.id) }, status: "APPROVED" }, data: { status: "SOURCING" } });
      return rfq;
    }, TX);
    res.status(201).json({ data });
  }));

  router.get("/purchase/rfqs/:id", ...scoped, requirePermission("purchase.view"), asyncHandler(async (req, res) => {
    const rfq = await loadRfq({ id: req.params.id, companyId: req.companyId });
    const [cmp, prLines, pos] = await Promise.all([
      comparison(rfq),
      prisma.purchaseRequestLine.findMany({ where: { id: { in: rfq.lines.map((l) => l.prLineId).filter(Boolean) } }, select: { id: true, request: { select: { id: true, number: true, department: true } } } }),
      prisma.purchaseOrder.findMany({ where: { companyId: req.companyId, rfqId: rfq.id }, select: { id: true, number: true, status: true, grandTotal: true, approvalStatus: true, party: { select: { name: true } } } }),
    ]);
    const parties = await prisma.party.findMany({ where: { id: { in: rfq.suppliers.map((s) => s.partyId) } }, select: { id: true, name: true, phone: true, email: true, gstin: true } });
    const pn = Object.fromEntries(parties.map((p) => [p.id, p]));
    res.json({
      data: {
        ...rfq,
        suppliers: rfq.suppliers.map((s) => ({ ...s, party: pn[s.partyId] })),
        lines: rfq.lines.map((l) => ({ ...l, ...cmp.lines.find((c) => c.id === l.id) })),
        comparison: cmp,
        purchaseRequests: [...new Map(prLines.map((p) => [p.request.id, p.request])).values()],
        purchaseOrders: pos,
      },
    });
  }));

  router.post("/purchase/rfqs/:id/suppliers", ...scoped, canBuy, asyncHandler(async (req, res) => {
    const body = z.object({ partyId: z.string().uuid() }).parse(req.body);
    const rfq = await loadRfq({ id: req.params.id, companyId: req.companyId });
    if (["AWARDED", "CANCELLED"].includes(rfq.status)) throw new AppError(400, "INVALID", "RFQ is closed");
    const [p] = await assertOwned(prisma, "party", body.partyId, req.companyId, "Supplier");
    if (!p.isSupplier) throw new AppError(400, "INVALID", "Only suppliers can be invited");
    if (rfq.suppliers.some((s) => s.partyId === p.id)) throw new AppError(409, "DUPLICATE", `${p.name} is already on this RFQ`);
    await prisma.rfqSupplier.create({ data: { rfqId: rfq.id, partyId: p.id, token: crypto.randomBytes(24).toString("base64url"), ...(rfq.status !== "DRAFT" ? { sentAt: new Date() } : {}) } });
    res.status(201).json({ data: true });
  }));

  router.post("/purchase/rfqs/:id/send", ...scoped, canBuy, asyncHandler(async (req, res) => {
    const rfq = await loadRfq({ id: req.params.id, companyId: req.companyId });
    const moved = await prisma.rfq.updateMany({ where: { id: rfq.id, status: "DRAFT" }, data: { status: "SENT" } });
    if (!moved.count) throw new AppError(400, "INVALID", "Already sent");
    await prisma.rfqSupplier.updateMany({ where: { rfqId: rfq.id, sentAt: null }, data: { sentAt: new Date() } });
    res.json({ data: true });
  }));

  router.put("/purchase/rfqs/:id/quotes/:sid", ...scoped, canBuy, asyncHandler(async (req, res) => {
    const body = quoteSchema.parse(req.body);
    const rfq = await loadRfq({ id: req.params.id, companyId: req.companyId });
    const sup = rfq.suppliers.find((s) => s.id === req.params.sid);
    if (!sup) throw new AppError(404, "NOT_FOUND", "Supplier not on this RFQ");
    await prisma.$transaction((tx) => saveQuote(tx, rfq, sup, body, req.user.name), TX);
    res.json({ data: true });
  }));

  router.post("/purchase/rfqs/:id/suppliers/:sid/decline", ...scoped, canBuy, asyncHandler(async (req, res) => {
    const rfq = await loadRfq({ id: req.params.id, companyId: req.companyId });
    const sup = rfq.suppliers.find((s) => s.id === req.params.sid);
    if (!sup) throw new AppError(404, "NOT_FOUND", "Supplier not on this RFQ");
    await prisma.rfqSupplier.update({ where: { id: sup.id }, data: { status: "DECLINED" } });
    res.json({ data: true });
  }));

  router.post("/purchase/rfqs/:id/cancel", ...scoped, canBuy, asyncHandler(async (req, res) => {
    const rfq = await loadRfq({ id: req.params.id, companyId: req.companyId });
    const moved = await prisma.rfq.updateMany({ where: { id: rfq.id, status: { in: ["DRAFT", "SENT", "QUOTED"] } }, data: { status: "CANCELLED" } });
    if (!moved.count) throw new AppError(400, "INVALID", "Awarded RFQs cannot be cancelled");
    // Requests go back to "approved" so they can be sourced again.
    const prIds = (await prisma.purchaseRequestLine.findMany({ where: { id: { in: rfq.lines.map((l) => l.prLineId).filter(Boolean) } }, select: { requestId: true } })).map((x) => x.requestId);
    if (prIds.length) await prisma.purchaseRequest.updateMany({ where: { id: { in: prIds }, status: "SOURCING" }, data: { status: "APPROVED" } });
    res.json({ data: true });
  }));

  /** Award lines to suppliers and create one draft PO per supplier. */
  router.post("/purchase/rfqs/:id/award", ...scoped, canBuy, asyncHandler(async (req, res) => {
    const body = z.object({
      awards: z.array(z.object({ rfqLineId: z.string().uuid(), rfqSupplierId: z.string().uuid() })).min(1),
      note: z.string().max(1000).optional().nullable(),
      date: dateString.optional(),
    }).parse(req.body);
    const rfq = await loadRfq({ id: req.params.id, companyId: req.companyId });
    if (!["QUOTED", "SENT"].includes(rfq.status)) throw new AppError(400, "INVALID", rfq.status === "AWARDED" ? "Already awarded" : "Nothing to award yet");
    const cmp = await comparison(rfq);
    const seen = new Set();
    let notL1 = false;
    for (const a of body.awards) {
      if (seen.has(a.rfqLineId)) throw new AppError(400, "INVALID", "Each line can be awarded to one supplier");
      seen.add(a.rfqLineId);
      const line = cmp.lines.find((l) => l.id === a.rfqLineId);
      if (!line) throw new AppError(400, "INVALID", "Line not on this RFQ");
      const offer = line.offers.find((o) => o.rfqSupplierId === a.rfqSupplierId);
      if (!offer) throw new AppError(400, "INVALID", `No quote from that supplier for ${line.product}`);
      if (offer.rank !== "L1") notL1 = true;
    }
    if (notL1 && !body.note?.trim()) throw new AppError(400, "JUSTIFY", "Some lines are not given to the lowest (L1) supplier — enter the reason (quality, delivery, credit terms…)");
    const bySupplier = {};
    for (const a of body.awards) (bySupplier[a.rfqSupplierId] ||= []).push(a.rfqLineId);
    const date = body.date || new Date().toISOString().slice(0, 10);
    const created = await prisma.$transaction(async (tx) => {
      const moved = await tx.rfq.updateMany({ where: { id: rfq.id, status: { in: ["QUOTED", "SENT"] } }, data: { status: "AWARDED", awardedAt: new Date(), awardNote: body.note || null } });
      if (!moved.count) throw new AppError(409, "CONFLICT", "Already awarded");
      const pos = [];
      for (const [sid, lineIds] of Object.entries(bySupplier)) {
        const sup = rfq.suppliers.find((s) => s.id === sid);
        const inputLines = lineIds.map((lid) => {
          const l = rfq.lines.find((x) => x.id === lid);
          const q = sup.lines.find((x) => x.rfqLineId === lid);
          return { productId: l.productId, qty: Number(l.qty), rate: round2(Number(q.rate) * (1 - Number(q.discountPct) / 100)), taxRate: Number(q.taxRate) };
        });
        const { lines, totals } = await prepareTradeDocument(tx, { companyId: req.companyId, company: req.company, partyId: sup.partyId, lines: inputLines });
        const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.PURCHASE_ORDER });
        const memo = `From ${rfq.number}${sup.quoteRef ? ` · supplier quote ${sup.quoteRef}` : ""}${Number(sup.freight) ? ` · freight ₹${Number(sup.freight)} extra` : ""}${sup.paymentTermsDays != null ? ` · payment ${sup.paymentTermsDays} days` : ""}${sup.deliveryDays != null ? ` · delivery ${sup.deliveryDays} days` : ""}`;
        const po = await tx.purchaseOrder.create({
          data: { companyId: req.companyId, partyId: sup.partyId, warehouseId: rfq.warehouseId, number, date: new Date(date), status: "DRAFT", notes: packNotes(memo, null), rfqId: rfq.id, ...totals, lines: { create: lines } },
        });
        await tx.rfqSupplier.update({ where: { id: sid }, data: { poId: po.id } });
        await tx.rfqLine.updateMany({ where: { id: { in: lineIds } }, data: { awardedTo: sid } });
        for (const lid of lineIds) {
          const l = rfq.lines.find((x) => x.id === lid);
          if (l.prLineId) await tx.purchaseRequestLine.update({ where: { id: l.prLineId }, data: { orderedQty: { increment: Number(l.qty) } } });
        }
        pos.push({ id: po.id, number: po.number, supplierId: sup.partyId, grandTotal: po.grandTotal });
      }
      // Requests whose every line is now ordered are complete.
      const prIds = [...new Set((await tx.purchaseRequestLine.findMany({ where: { id: { in: rfq.lines.map((l) => l.prLineId).filter(Boolean) } }, select: { requestId: true } })).map((x) => x.requestId))];
      for (const id of prIds) {
        const ls = await tx.purchaseRequestLine.findMany({ where: { requestId: id } });
        const full = ls.every((l) => Number(l.orderedQty) + 0.0005 >= Number(l.qty));
        await tx.purchaseRequest.update({ where: { id }, data: { status: full ? "ORDERED" : "APPROVED" } });
      }
      return pos;
    }, TX);
    res.json({ data: { purchaseOrders: created } });
  }));

  // ================================================================ supplier quote link (no login)
  const publicLimit = rateLimit({ windowMs: 60 * 60_000, max: 120, message: "Too many requests — try again later" });

  router.get("/public/rfq/:token", publicLimit, asyncHandler(async (req, res) => {
    const sup = await prisma.rfqSupplier.findUnique({ where: { token: String(req.params.token) }, include: { lines: true } });
    if (!sup) throw new AppError(404, "NOT_FOUND", "This quotation link is not valid");
    const rfq = await loadRfq({ id: sup.rfqId });
    const [company, party, products] = await Promise.all([
      prisma.company.findUnique({ where: { id: rfq.companyId }, select: { legalName: true, tradeName: true, gstin: true, address: true, city: true, phone: true, email: true } }),
      prisma.party.findUnique({ where: { id: sup.partyId }, select: { name: true } }),
      productMap(rfq.lines.map((l) => l.productId)),
    ]);
    res.json({
      data: {
        company, supplier: party?.name, number: rfq.number, date: rfq.date, dueDate: rfq.dueDate, terms: rfq.terms, notes: rfq.notes,
        open: ["SENT", "QUOTED"].includes(rfq.status), status: sup.status, quotedAt: sup.quotedAt,
        quote: { quoteRef: sup.quoteRef, validUntil: sup.validUntil, deliveryDays: sup.deliveryDays, paymentTermsDays: sup.paymentTermsDays, freight: sup.freight, remarks: sup.remarks },
        lines: rfq.lines.map((l) => {
          const p = products[l.productId];
          const q = sup.lines.find((x) => x.rfqLineId === l.id);
          return { id: l.id, product: p?.name, hsnSac: p?.hsnSac, uom: p?.uom?.code, qty: Number(l.qty), description: l.description, gst: Number(p?.taxRate?.rate ?? 18), quote: q || null };
        }),
      },
    });
  }));

  router.post("/public/rfq/:token", publicLimit, asyncHandler(async (req, res) => {
    const body = quoteSchema.parse(req.body);
    const sup = await prisma.rfqSupplier.findUnique({ where: { token: String(req.params.token) } });
    if (!sup) throw new AppError(404, "NOT_FOUND", "This quotation link is not valid");
    const rfq = await loadRfq({ id: sup.rfqId });
    if (rfq.dueDate && new Date() > new Date(rfq.dueDate.getTime() + 86400000)) throw new AppError(400, "CLOSED", "The last date for quotes has passed");
    await prisma.$transaction((tx) => saveQuote(tx, rfq, sup, body, "Supplier (online)"), TX);
    res.json({ data: true });
  }));
}
