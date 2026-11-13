import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { nextMasterNumber } from "../../lib/numbering.js";
import { applyStockMove } from "../../lib/stock.js";

function requiredQty(line, woQty, outputQty) {
  const factor = Number(woQty) / Number(outputQty || 1);
  return Math.round(Number(line.qty) * factor * (1 + Number(line.scrapPct || 0) / 100) * 1000) / 1000;
}

export function productionRoutes(router) {
  const scoped = [requireAuth, companyScope];

  router.get("/production/summary", ...scoped, requirePermission("production.view"), asyncHandler(async (req, res) => {
    const companyId = req.companyId;
    const [boms, draft, released, inProgress, done, recent] = await Promise.all([
      prisma.bom.count({ where: { companyId } }),
      prisma.workOrder.count({ where: { companyId, status: "DRAFT" } }),
      prisma.workOrder.count({ where: { companyId, status: "RELEASED" } }),
      prisma.workOrder.count({ where: { companyId, status: "IN_PROGRESS" } }),
      prisma.workOrder.count({ where: { companyId, status: "DONE" } }),
      prisma.workOrder.findMany({
        where: { companyId },
        include: { product: true },
        orderBy: { updatedAt: "desc" },
        take: 6,
      }),
    ]);
    res.json({ data: { boms, draft, released, inProgress, done, recent } });
  }));

  router.get("/production/boms", ...scoped, requirePermission("production.view"), asyncHandler(async (req, res) => {
    res.json({
      data: await prisma.bom.findMany({
        where: { companyId: req.companyId },
        include: { product: true, lines: { include: { product: true } } },
        orderBy: { createdAt: "desc" },
      }),
    });
  }));

  router.get("/production/boms/:id", ...scoped, requirePermission("production.view"), asyncHandler(async (req, res) => {
    const data = await prisma.bom.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: { product: true, lines: { include: { product: true } }, workOrders: { orderBy: { createdAt: "desc" }, take: 20 } },
    });
    if (!data) throw new AppError(404, "NOT_FOUND", "BOM not found");
    res.json({ data });
  }));

  router.post("/production/boms", ...scoped, requirePermission("production.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      name: z.string().min(1),
      productId: z.string().uuid(),
      outputQty: z.number().positive().optional(),
      notes: z.string().optional(),
      lines: z.array(z.object({
        productId: z.string().uuid(),
        qty: z.number().positive(),
        scrapPct: z.number().nonnegative().optional(),
      })).min(1),
    }).parse(req.body);
    if (body.lines.some((l) => l.productId === body.productId)) {
      throw new AppError(400, "BOM_CYCLE", "Finished item cannot also be a component");
    }
    const data = await prisma.$transaction(async (tx) => {
      const number = await nextMasterNumber(tx, { companyId: req.companyId, seriesKey: "BOM" });
      return tx.bom.create({
        data: {
          companyId: req.companyId,
          number,
          name: body.name,
          productId: body.productId,
          outputQty: body.outputQty || 1,
          notes: body.notes,
          lines: { create: body.lines.map((l) => ({ productId: l.productId, qty: l.qty, scrapPct: l.scrapPct || 0 })) },
        },
        include: { product: true, lines: { include: { product: true } } },
      });
    });
    res.status(201).json({ data });
  }));

  router.get("/production/work-orders", ...scoped, requirePermission("production.view"), asyncHandler(async (req, res) => {
    res.json({
      data: await prisma.workOrder.findMany({
        where: { companyId: req.companyId },
        include: { product: true, bom: true, warehouse: true },
        orderBy: { createdAt: "desc" },
      }),
    });
  }));

  router.get("/production/work-orders/:id", ...scoped, requirePermission("production.view"), asyncHandler(async (req, res) => {
    const data = await prisma.workOrder.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: { product: true, warehouse: true, bom: { include: { lines: { include: { product: true } } } } },
    });
    if (!data) throw new AppError(404, "NOT_FOUND", "Work order not found");
    const ids = [data.productId, ...(data.bom?.lines || []).map((l) => l.productId)];
    const stocks = await prisma.warehouseStock.findMany({
      where: { warehouseId: data.warehouseId, productId: { in: ids } },
    });
    const byProduct = Object.fromEntries(stocks.map((s) => [s.productId, Number(s.qtyOnHand)]));
    const materials = (data.bom?.lines || []).map((line) => {
      const need = requiredQty(line, data.qty, data.bom.outputQty);
      const onHand = byProduct[line.productId] || 0;
      return { ...line, required: need, onHand, short: Math.max(0, Math.round((need - onHand) * 1000) / 1000) };
    });
    res.json({ data: { ...data, materials, finishedOnHand: byProduct[data.productId] || 0 } });
  }));

  router.post("/production/work-orders", ...scoped, requirePermission("production.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      bomId: z.string().uuid(),
      warehouseId: z.string().uuid(),
      qty: z.number().positive(),
      dueDate: z.string().optional(),
      notes: z.string().optional(),
    }).parse(req.body);
    const bom = await prisma.bom.findFirst({ where: { id: body.bomId, companyId: req.companyId } });
    if (!bom) throw new AppError(404, "NOT_FOUND", "BOM not found");
    const data = await prisma.$transaction(async (tx) => {
      const number = await nextMasterNumber(tx, { companyId: req.companyId, seriesKey: "WORK_ORDER" });
      return tx.workOrder.create({
        data: {
          companyId: req.companyId,
          warehouseId: body.warehouseId,
          bomId: bom.id,
          productId: bom.productId,
          number,
          qty: body.qty,
          dueDate: body.dueDate ? new Date(body.dueDate) : null,
          notes: body.notes,
        },
        include: { product: true, bom: true, warehouse: true },
      });
    });
    res.status(201).json({ data });
  }));

  router.post("/production/work-orders/:id/complete", ...scoped, requirePermission("production.manage"), asyncHandler(async (req, res) => {
    const wo = await prisma.workOrder.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: { bom: { include: { lines: true } } },
    });
    if (!wo) throw new AppError(404, "NOT_FOUND", "Work order not found");
    if (wo.status === "DONE") throw new AppError(400, "DONE", "Work order already completed");
    if (wo.status === "CANCELLED") throw new AppError(400, "CANCELLED", "Work order is cancelled");
    if (wo.status === "DRAFT") throw new AppError(400, "NOT_RELEASED", "Release the work order before posting production");
    const factor = Number(wo.qty) / Number(wo.bom.outputQty || 1);
    const data = await prisma.$transaction(async (tx) => {
      for (const line of wo.bom.lines) {
        const need = Number(line.qty) * factor * (1 + Number(line.scrapPct || 0) / 100);
        await applyStockMove(tx, {
          companyId: req.companyId,
          warehouseId: wo.warehouseId,
          productId: line.productId,
          qtyDelta: -need,
          txnType: "PRODUCTION_ISSUE",
          refType: "WORK_ORDER",
          refId: wo.id,
          note: `Issue ${wo.number}`,
        });
      }
      await applyStockMove(tx, {
        companyId: req.companyId,
        warehouseId: wo.warehouseId,
        productId: wo.productId,
        qtyDelta: Number(wo.qty),
        txnType: "PRODUCTION_RECEIPT",
        refType: "WORK_ORDER",
        refId: wo.id,
        note: `Receipt ${wo.number}`,
      });
      return tx.workOrder.update({
        where: { id: wo.id },
        data: { status: "DONE", completedAt: new Date() },
        include: { product: true, warehouse: true, bom: { include: { lines: { include: { product: true } } } } },
      });
    });
    res.json({ data });
  }));

  router.post("/production/work-orders/:id/status", ...scoped, requirePermission("production.manage"), asyncHandler(async (req, res) => {
    const body = z.object({ status: z.enum(["DRAFT", "RELEASED", "IN_PROGRESS", "CANCELLED"]) }).parse(req.body);
    const wo = await prisma.workOrder.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!wo) throw new AppError(404, "NOT_FOUND", "Work order not found");
    if (wo.status === "DONE") throw new AppError(400, "DONE", "Completed work orders cannot change status");
    const allowed = {
      DRAFT: ["RELEASED", "CANCELLED"],
      RELEASED: ["IN_PROGRESS", "DRAFT", "CANCELLED"],
      IN_PROGRESS: ["RELEASED", "CANCELLED"],
      CANCELLED: ["DRAFT"],
    };
    if (!(allowed[wo.status] || []).includes(body.status)) {
      throw new AppError(400, "BAD_FLOW", `Cannot move from ${wo.status} to ${body.status}`);
    }
    const data = await prisma.workOrder.update({
      where: { id: wo.id },
      data: { status: body.status },
      include: { product: true, warehouse: true, bom: true },
    });
    res.json({ data });
  }));
}
