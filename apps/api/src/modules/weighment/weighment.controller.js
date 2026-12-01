import { WEIGHT_UOMS, gateStageLabel } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { entryInclude, weighEntry } from "../gate/gate.workflow.js";

/**
 * Weighment module (weighbridge desk). Works on gate entries that the office sent for weighment:
 *   First weight  — purchase: loaded (gross) · sales: empty (tare)
 *   Second weight — purchase: empty (tare)  · sales: loaded (gross) → net → auto GRN / sales invoice
 */

const r3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
const num = (v) => (v == null ? null : Number(v));

function dayRange(query) {
  const today = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const from = String(query.from || iso(today));
  const to = String(query.to || iso(today));
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T23:59:59.999`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new AppError(400, "INVALID", "Invalid date range");
  if (start > end) throw new AppError(400, "INVALID", "From date is after To date");
  return { from, to, start, end };
}

/** Flattens a gate entry into one weighment row. */
async function toRows(entries) {
  const userIds = [...new Set(entries.flatMap((e) => [e.firstWeighById, e.secondWeighById]).filter(Boolean))];
  const users = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
  const name = Object.fromEntries(users.map((u) => [u.id, u.name]));
  return entries.map((e) => {
    const weighed = e.lines?.find((l) => l.byWeight);
    const factor = weighed ? WEIGHT_UOMS[String(weighed.uomCode || "").toUpperCase()] || 1 : 1;
    const net = num(e.netWeight);
    const qty = weighed && weighed.actualQty != null ? Number(weighed.actualQty) : net != null ? r3(net / factor) : null;
    const expected = weighed ? Number(weighed.expectedQty) : null;
    return {
      id: e.id,
      slipNo: e.weighSlipNo,
      gatePass: e.number,
      purpose: e.purpose,
      direction: e.purpose === "SALES_DISPATCH" ? "OUT" : "IN",
      status: e.secondWeightAt ? "COMPLETED" : "PENDING_SECOND",
      stageLabel: gateStageLabel(e),
      vehicleNo: e.vehicleNo,
      vehicleType: e.vehicleType,
      driverName: e.driverName,
      transporter: e.transporter,
      party: e.party,
      refNumber: e.refNumber,
      partyDocNo: e.partyDocNo,
      product: weighed?.product || null,
      uomCode: weighed?.uomCode || null,
      firstWeight: num(e.firstWeight),
      firstWeightAt: e.firstWeightAt,
      firstWeighBy: name[e.firstWeighById] || null,
      secondWeight: num(e.secondWeight),
      secondWeightAt: e.secondWeightAt,
      secondWeighBy: name[e.secondWeighById] || null,
      grossWeight: num(e.grossWeight),
      tareWeight: num(e.tareWeight),
      deductionKg: num(e.deductionKg),
      netWeight: net,
      qty,
      expectedQty: expected,
      variancePct: expected && qty != null ? Math.round(((qty - expected) / expected) * 10000) / 100 : null,
      resultType: e.resultType,
      resultId: e.resultId,
      resultNumber: e.resultNumber,
      minutesBetween: e.firstWeightAt && e.secondWeightAt ? Math.round((e.secondWeightAt - e.firstWeightAt) / 60000) : null,
    };
  });
}

function summarise(rows) {
  const done = rows.filter((r) => r.status === "COMPLETED");
  const group = (keyFn, labelFn) => {
    const m = new Map();
    for (const r of done) {
      const k = keyFn(r);
      const g = m.get(k) || { key: k, label: labelFn(r), count: 0, netKg: 0, inKg: 0, outKg: 0, qty: 0, uomCode: r.uomCode };
      g.count += 1;
      g.netKg = r3(g.netKg + (r.netWeight || 0));
      if (r.direction === "IN") g.inKg = r3(g.inKg + (r.netWeight || 0));
      else g.outKg = r3(g.outKg + (r.netWeight || 0));
      g.qty = r3(g.qty + (r.qty || 0));
      if (g.uomCode !== r.uomCode) g.uomCode = null; // mixed units → qty not meaningful
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.netKg - a.netKg);
  };
  const localDay = (d) => {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  };
  return {
    totals: {
      weighments: rows.length,
      completed: done.length,
      pendingSecond: rows.length - done.length,
      inwardKg: r3(done.filter((r) => r.direction === "IN").reduce((s, r) => s + (r.netWeight || 0), 0)),
      outwardKg: r3(done.filter((r) => r.direction === "OUT").reduce((s, r) => s + (r.netWeight || 0), 0)),
      deductionKg: r3(done.reduce((s, r) => s + (r.deductionKg || 0), 0)),
      avgMinutes: done.length ? Math.round(done.reduce((s, r) => s + (r.minutesBetween || 0), 0) / done.length) : 0,
      bigVariance: done.filter((r) => r.variancePct != null && Math.abs(r.variancePct) >= 2).length,
    },
    byMaterial: group((r) => r.product?.id || "—", (r) => r.product?.name || "Unspecified"),
    byParty: group((r) => r.party?.id || "—", (r) => r.party?.name || "—"),
    byVehicle: group((r) => r.vehicleNo || "—", (r) => r.vehicleNo || "—"),
    byDay: group((r) => localDay(r.secondWeightAt), (r) => localDay(r.secondWeightAt)).sort((a, b) => a.key.localeCompare(b.key)),
  };
}

export function weighmentRoutes(router) {
  const scoped = [requireAuth, companyScope];
  const view = requirePermission("weighbridge.view");
  const manage = requirePermission("weighbridge.manage");
  const base = (req) => ({ companyId: req.companyId, status: "IN", weighmentRequired: true });

  router.get("/weighment/summary", ...scoped, view, asyncHandler(async (req, res) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const [first, second, today] = await Promise.all([
      prisma.gateEntry.count({ where: { ...base(req), stage: "FIRST_WEIGH" } }),
      prisma.gateEntry.count({ where: { ...base(req), stage: "PROCESS" } }),
      prisma.gateEntry.findMany({
        where: { companyId: req.companyId, secondWeightAt: { gte: start } },
        include: entryInclude,
        orderBy: { secondWeightAt: "desc" },
      }),
    ]);
    const rows = await toRows(today);
    res.json({ data: { waitingFirst: first, waitingSecond: second, today: summarise(rows).totals, recent: rows.slice(0, 10) } });
  }));

  router.get("/weighment/queue/first", ...scoped, view, asyncHandler(async (req, res) => {
    res.json({
      data: await prisma.gateEntry.findMany({ where: { ...base(req), stage: "FIRST_WEIGH" }, include: entryInclude, orderBy: { officeAt: "asc" } }),
    });
  }));

  router.get("/weighment/queue/second", ...scoped, view, asyncHandler(async (req, res) => {
    res.json({
      data: await prisma.gateEntry.findMany({ where: { ...base(req), stage: "PROCESS" }, include: entryInclude, orderBy: { firstWeightAt: "asc" } }),
    });
  }));

  router.post("/weighment/:id/first", ...scoped, manage, asyncHandler(async (req, res) => {
    res.json(await weighEntry(req, "first"));
  }));

  router.post("/weighment/:id/second", ...scoped, manage, asyncHandler(async (req, res) => {
    res.json(await weighEntry(req, "second"));
  }));

  /** Weighment register + summaries. Filters: from, to, purpose, partyId, productId, vehicle, status (COMPLETED | PENDING_SECOND). */
  router.get("/weighment/report", ...scoped, view, asyncHandler(async (req, res) => {
    const { from, to, start, end } = dayRange(req.query);
    const where = { companyId: req.companyId, firstWeightAt: { gte: start, lte: end } };
    if (req.query.purpose) where.purpose = String(req.query.purpose);
    if (req.query.partyId) where.partyId = String(req.query.partyId);
    if (req.query.vehicle) where.vehicleNo = { contains: String(req.query.vehicle).toUpperCase().replace(/[^A-Z0-9]/g, "") };
    if (req.query.productId) where.lines = { some: { productId: String(req.query.productId), byWeight: true } };
    if (req.query.status === "COMPLETED") where.secondWeightAt = { not: null };
    if (req.query.status === "PENDING_SECOND") where.secondWeightAt = null;
    const entries = await prisma.gateEntry.findMany({ where, include: entryInclude, orderBy: { firstWeightAt: "desc" }, take: 2000 });
    const rows = await toRows(entries);
    res.json({ data: { from, to, rows, ...summarise(rows) } });
  }));

  router.get("/weighment/:id", ...scoped, view, asyncHandler(async (req, res) => {
    const e = await prisma.gateEntry.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: entryInclude });
    if (!e || !e.firstWeightAt) throw new AppError(404, "NOT_FOUND", "Weighment not found");
    const [row] = await toRows([e]);
    res.json({ data: { ...row, lines: e.lines, driverPhone: e.driverPhone, ewayBillNo: e.ewayBillNo } });
  }));
}
