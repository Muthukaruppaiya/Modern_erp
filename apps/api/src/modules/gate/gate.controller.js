import { z } from "zod";
import { DOC_TYPES, GATE_FLOW_PURPOSES, GATE_PURPOSES, gateCanExit, gateStageLabel } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { entryInclude } from "./gate.workflow.js";

const HOUR = 60 * 60 * 1000;

/** Documents a gate entry can point at. */
const REF_MODELS = {
  PURCHASE_ORDER: "purchaseOrder",
  GRN: "grn",
  PURCHASE_INVOICE: "purchaseInvoice",
  PURCHASE_RETURN: "purchaseReturn",
  SALES_ORDER: "salesOrder",
  SALES_INVOICE: "salesInvoice",
  SALES_RETURN: "salesReturn",
};

const opt = z.string().trim().max(200).optional().nullable();
const instant = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Invalid date/time");

const entrySchema = z.object({
  purpose: z.enum(Object.keys(GATE_PURPOSES)),
  gate: opt,
  vehicleNo: opt,
  vehicleType: opt,
  transporter: opt,
  driverName: opt,
  driverPhone: opt,
  driverLicense: opt,
  visitorName: opt,
  visitorCompany: opt,
  visitorPhone: opt,
  personToMeet: opt,
  personsCount: z.number().int().min(1).max(500).optional(),
  idProofType: opt,
  idProofNo: opt,
  partyId: z.string().uuid().optional().nullable(),
  refType: z.enum(Object.keys(REF_MODELS)).optional().nullable(),
  refId: z.string().uuid().optional().nullable(),
  partyDocNo: opt,
  ewayBillNo: opt,
  lrNo: opt,
  sealNo: opt,
  material: z.string().trim().max(1000).optional().nullable(),
  packages: z.number().int().min(0).optional().nullable(),
  weightIn: z.number().nonnegative().optional().nullable(),
  inAt: instant.optional(),
  inRemarks: z.string().trim().max(1000).optional().nullable(),
});

const outSchema = z.object({
  outAt: instant.optional(),
  weightOut: z.number().nonnegative().optional().nullable(),
  outRemarks: z.string().trim().max(1000).optional().nullable(),
  sealNo: opt,
  ewayBillNo: opt,
  lrNo: opt,
  partyDocNo: opt,
  packages: z.number().int().min(0).optional().nullable(),
  refType: z.enum(Object.keys(REF_MODELS)).optional().nullable(),
  refId: z.string().uuid().optional().nullable(),
});

/** "tn 01-ab 1234" → "TN01AB1234" so the same vehicle always matches. */
export function normalizeVehicle(v) {
  if (!v) return null;
  const n = String(v).toUpperCase().replace(/[^A-Z0-9]/g, "");
  return n || null;
}

const include = entryInclude;

function blankToNull(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) out[k] = v === "" ? null : v;
  return out;
}

async function resolveRef(companyId, refType, refId) {
  if (!refType && !refId) return { refType: null, refId: null, refNumber: null };
  if (!refType || !refId) throw new AppError(400, "INVALID", "Choose both the document type and the document");
  const doc = await prisma[REF_MODELS[refType]].findFirst({
    where: { id: refId, companyId },
    select: { id: true, number: true, partyId: true, status: true },
  });
  if (!doc) throw new AppError(400, "INVALID", "Linked document not found");
  if (doc.status === "CANCELLED") throw new AppError(400, "INVALID", `${doc.number} is cancelled`);
  return { refType, refId: doc.id, refNumber: doc.number, partyId: doc.partyId };
}

async function assertNotInside(companyId, vehicleNo, exceptId) {
  if (!vehicleNo) return;
  const inside = await prisma.gateEntry.findFirst({
    where: { companyId, vehicleNo, status: "IN", ...(exceptId ? { id: { not: exceptId } } : {}) },
  });
  if (inside) {
    throw new AppError(409, "ALREADY_INSIDE", `${vehicleNo} is already inside (${inside.number}). Mark it out first.`);
  }
}

/** Shared create/edit validation. Returns the data to store. */
async function prepare(req, body, exceptId) {
  const data = blankToNull(body);
  data.vehicleNo = normalizeVehicle(data.vehicleNo);
  const onFoot = data.vehicleType === "On foot";
  if (body.purpose === "VISITOR" && !data.visitorName) {
    throw new AppError(400, "INVALID", "Visitor name is required");
  }
  if (body.purpose !== "VISITOR" && !data.vehicleNo && !onFoot) {
    throw new AppError(400, "INVALID", "Vehicle number is required (or choose vehicle type “On foot”)");
  }
  if (!data.vehicleNo && !data.visitorName && !data.driverName) {
    throw new AppError(400, "INVALID", "Enter a vehicle number, driver or visitor name");
  }
  const ref = await resolveRef(req.companyId, data.refType, data.refId);
  data.refType = ref.refType;
  data.refId = ref.refId;
  data.refNumber = ref.refNumber;
  if (!data.partyId && ref.partyId) data.partyId = ref.partyId;
  if (data.partyId) {
    const party = await prisma.party.findFirst({ where: { id: data.partyId, companyId: req.companyId, deletedAt: null } });
    if (!party) throw new AppError(400, "INVALID", "Party not found");
    if (ref.partyId && ref.partyId !== party.id) throw new AppError(400, "INVALID", "Linked document belongs to another party");
  }
  await assertNotInside(req.companyId, data.vehicleNo, exceptId);
  if (data.inAt) {
    data.inAt = new Date(data.inAt);
    if (data.inAt.getTime() > Date.now() + 5 * 60 * 1000) throw new AppError(400, "INVALID", "Gate-in time cannot be in the future");
  }
  return data;
}

function withDerived(e, overstayHours = 4) {
  const end = e.outAt ? new Date(e.outAt) : new Date();
  const hours = (end - new Date(e.inAt)) / HOUR;
  const wIn = e.weightIn != null ? Number(e.weightIn) : null;
  const wOut = e.weightOut != null ? Number(e.weightOut) : null;
  return {
    ...e,
    hoursInside: Math.round(hours * 100) / 100,
    overstay: e.status === "IN" && hours > overstayHours,
    // Weighbridge net (gross − tare − deduction) wins over the simple gate in/out weights.
    netWeight: e.netWeight != null
      ? Number(e.netWeight)
      : wIn != null && wOut != null ? Math.round(Math.abs(wIn - wOut) * 1000) / 1000 : null,
    stageLabel: gateStageLabel(e),
    canExit: gateCanExit(e),
  };
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export function gateRoutes(router) {
  const scoped = [requireAuth, companyScope];
  const view = requirePermission("gate.view");
  const manage = requirePermission("gate.manage");

  router.get("/gate/summary", ...scoped, view, asyncHandler(async (req, res) => {
    const companyId = req.companyId;
    const overstayHours = Math.max(1, Number(req.query.overstayHours) || 4);
    const today = startOfToday();
    const monthAgo = new Date(Date.now() - 30 * 24 * HOUR);
    const [inside, inToday, outToday, byPurposeToday, recentOut] = await Promise.all([
      prisma.gateEntry.findMany({ where: { companyId, status: "IN" }, include, orderBy: { inAt: "asc" } }),
      prisma.gateEntry.count({ where: { companyId, inAt: { gte: today }, status: { not: "CANCELLED" } } }),
      prisma.gateEntry.count({ where: { companyId, outAt: { gte: today }, status: "OUT" } }),
      prisma.gateEntry.groupBy({ by: ["purpose"], where: { companyId, inAt: { gte: today }, status: { not: "CANCELLED" } }, _count: { _all: true } }),
      prisma.gateEntry.findMany({ where: { companyId, status: "OUT", outAt: { gte: monthAgo } }, select: { inAt: true, outAt: true } }),
    ]);
    const avgHours = recentOut.length
      ? Math.round((recentOut.reduce((s, e) => s + (e.outAt - e.inAt), 0) / recentOut.length / HOUR) * 100) / 100
      : 0;
    const insideRows = inside.map((e) => withDerived(e, overstayHours));
    const stageCount = (fn) => inside.filter(fn).length;
    res.json({
      data: {
        insideCount: inside.length,
        overstayCount: insideRows.filter((e) => e.overstay).length,
        inToday,
        outToday,
        avgTurnaroundHours: avgHours,
        overstayHours,
        byPurposeToday: Object.fromEntries(byPurposeToday.map((r) => [r.purpose, r._count._all])),
        atOffice: stageCount((e) => e.stage === "AT_OFFICE" || (e.stage === "PROCESS" && !e.weighmentRequired)),
        atWeighbridge: stageCount((e) => e.stage === "FIRST_WEIGH" || (e.stage === "PROCESS" && e.weighmentRequired)),
        readyForExit: stageCount((e) => gateCanExit(e)),
        inside: insideRows,
      },
    });
  }));

  router.get("/gate/entries", ...scoped, view, asyncHandler(async (req, res) => {
    const where = { companyId: req.companyId };
    if (req.query.status) where.status = String(req.query.status);
    if (req.query.purpose) where.purpose = String(req.query.purpose);
    if (req.query.partyId) where.partyId = String(req.query.partyId);
    if (req.query.from || req.query.to) {
      where.inAt = {};
      if (req.query.from) where.inAt.gte = new Date(`${req.query.from}T00:00:00`);
      if (req.query.to) where.inAt.lte = new Date(`${req.query.to}T23:59:59.999`);
    }
    const q = req.query.q ? String(req.query.q).trim() : "";
    if (q) {
      const vq = normalizeVehicle(q);
      where.OR = [
        { number: { contains: q, mode: "insensitive" } },
        ...(vq ? [{ vehicleNo: { contains: vq } }] : []),
        { driverName: { contains: q, mode: "insensitive" } },
        { visitorName: { contains: q, mode: "insensitive" } },
        { visitorCompany: { contains: q, mode: "insensitive" } },
        { refNumber: { contains: q, mode: "insensitive" } },
        { party: { name: { contains: q, mode: "insensitive" } } },
      ];
    }
    const data = await prisma.gateEntry.findMany({ where, include, orderBy: { inAt: "desc" }, take: 500 });
    res.json({ data: data.map((e) => withDerived(e)) });
  }));

  /** Open documents a gate entry can be linked to, for the chosen purpose (and party). */
  router.get("/gate/documents", ...scoped, view, asyncHandler(async (req, res) => {
    const purpose = GATE_PURPOSES[String(req.query.purpose)];
    if (!purpose) return res.json({ data: [] });
    const where = { companyId: req.companyId, status: { not: "CANCELLED" } };
    if (req.query.partyId) where.partyId = String(req.query.partyId);
    const lists = await Promise.all(purpose.refs.map(async (refType) => {
      const rows = await prisma[REF_MODELS[refType]].findMany({
        where,
        select: { id: true, number: true, date: true, status: true, partyId: true, party: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      return rows.map((r) => ({ ...r, refType }));
    }));
    res.json({ data: lists.flat() });
  }));

  router.get("/gate/vehicles/:vehicleNo/history", ...scoped, view, asyncHandler(async (req, res) => {
    const vehicleNo = normalizeVehicle(req.params.vehicleNo);
    const data = await prisma.gateEntry.findMany({
      where: { companyId: req.companyId, vehicleNo },
      include,
      orderBy: { inAt: "desc" },
      take: 20,
    });
    res.json({ data: data.map((e) => withDerived(e)) });
  }));

  router.get("/gate/entries/:id", ...scoped, view, asyncHandler(async (req, res) => {
    const data = await prisma.gateEntry.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include });
    if (!data) throw new AppError(404, "NOT_FOUND", "Gate entry not found");
    const users = await prisma.user.findMany({
      where: { id: { in: [data.inById, data.outById].filter(Boolean) } },
      select: { id: true, name: true },
    });
    const name = Object.fromEntries(users.map((u) => [u.id, u.name]));
    res.json({ data: { ...withDerived(data), inBy: name[data.inById] || null, outBy: name[data.outById] || null } });
  }));

  // Gate IN
  router.post("/gate/entries", ...scoped, manage, asyncHandler(async (req, res) => {
    const body = entrySchema.parse(req.body);
    const data = await prepare(req, body);
    const entry = await prisma.$transaction(async (tx) => {
      const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.GATE_ENTRY });
      return tx.gateEntry.create({
        data: {
          ...data,
          companyId: req.companyId,
          number,
          status: "IN",
          // Purchase receipts and sales dispatches go to the office next; others just stay "inside".
          stage: GATE_FLOW_PURPOSES.includes(data.purpose) ? "AT_OFFICE" : null,
          inAt: data.inAt || new Date(),
          inById: req.user.id,
        },
        include,
      });
    });
    res.status(201).json({ data: withDerived(entry) });
  }));

  // Edit while the vehicle is still inside
  router.put("/gate/entries/:id", ...scoped, manage, asyncHandler(async (req, res) => {
    const existing = await prisma.gateEntry.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Gate entry not found");
    if (existing.status !== "IN") throw new AppError(400, "INVALID", "Only entries still inside can be edited");
    if (existing.stage && existing.stage !== "AT_OFFICE") {
      throw new AppError(400, "INVALID", "The office has already processed this vehicle; gate details can no longer change");
    }
    if (GATE_FLOW_PURPOSES.includes(existing.purpose) !== GATE_FLOW_PURPOSES.includes(req.body?.purpose)) {
      throw new AppError(400, "INVALID", "Cancel and re-enter to switch between a trade and a non-trade purpose");
    }
    const body = entrySchema.parse(req.body);
    const data = await prepare(req, body, existing.id);
    if (!data.inAt) delete data.inAt;
    const entry = await prisma.gateEntry.update({ where: { id: existing.id }, data, include });
    res.json({ data: withDerived(entry) });
  }));

  // Gate OUT
  router.post("/gate/entries/:id/out", ...scoped, manage, asyncHandler(async (req, res) => {
    const body = blankToNull(outSchema.parse(req.body || {}));
    const existing = await prisma.gateEntry.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Gate entry not found");
    if (existing.status === "IN" && !gateCanExit(existing)) {
      throw new AppError(400, "NOT_CLEARED", `Not cleared for exit yet — ${gateStageLabel(existing)}`);
    }
    const outAt = body.outAt ? new Date(body.outAt) : new Date();
    if (outAt < existing.inAt) throw new AppError(400, "INVALID", "Gate-out time is before gate-in time");
    if (outAt.getTime() > Date.now() + 5 * 60 * 1000) throw new AppError(400, "INVALID", "Gate-out time cannot be in the future");
    const data = {
      status: "OUT",
      outAt,
      outById: req.user.id,
      weightOut: body.weightOut ?? undefined,
      outRemarks: body.outRemarks ?? undefined,
      sealNo: body.sealNo ?? undefined,
      ewayBillNo: body.ewayBillNo ?? undefined,
      lrNo: body.lrNo ?? undefined,
      partyDocNo: body.partyDocNo ?? undefined,
      packages: body.packages ?? undefined,
    };
    // A dispatch document is often made while the vehicle is loading: allow linking it at gate-out.
    if (body.refType || body.refId) {
      const ref = await resolveRef(req.companyId, body.refType, body.refId);
      if (existing.partyId && ref.partyId && ref.partyId !== existing.partyId) {
        throw new AppError(400, "INVALID", "Linked document belongs to another party");
      }
      Object.assign(data, { refType: ref.refType, refId: ref.refId, refNumber: ref.refNumber });
      if (!existing.partyId && ref.partyId) data.partyId = ref.partyId;
    }
    // Conditional update: two guards pressing "Out" at once cannot both succeed.
    const moved = await prisma.gateEntry.updateMany({ where: { id: existing.id, status: "IN" }, data });
    if (!moved.count) throw new AppError(400, "INVALID", `Entry is already ${existing.status === "OUT" ? "out" : existing.status.toLowerCase()}`);
    const entry = await prisma.gateEntry.findUnique({ where: { id: existing.id }, include });
    res.json({ data: withDerived(entry) });
  }));

  router.post("/gate/entries/:id/cancel", ...scoped, manage, asyncHandler(async (req, res) => {
    const { reason } = z.object({ reason: z.string().trim().min(3, "Give a reason") }).parse(req.body || {});
    const existing = await prisma.gateEntry.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Gate entry not found");
    if (existing.stage && existing.stage !== "AT_OFFICE") {
      throw new AppError(400, "INVALID", "Already processed by office/weighbridge — use “Release without document” instead");
    }
    const moved = await prisma.gateEntry.updateMany({
      where: { id: existing.id, status: "IN", OR: [{ stage: null }, { stage: "AT_OFFICE" }] },
      data: { status: "CANCELLED", cancelReason: reason },
    });
    if (!moved.count) throw new AppError(400, "INVALID", "Only entries still inside can be cancelled");
    const entry = await prisma.gateEntry.findUnique({ where: { id: existing.id }, include });
    res.json({ data: withDerived(entry) });
  }));
}
