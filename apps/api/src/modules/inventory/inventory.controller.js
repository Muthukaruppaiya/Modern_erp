import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { paginated, parsePage } from "../../lib/pagination.js";
import { nextDocumentNumber, nextMasterNumber } from "../../lib/numbering.js";
import { applyStockMove } from "../../lib/stock.js";
import { DOC_TYPES } from "@erp/shared";

const productSchema = z.object({
  sku: z.string().optional(),
  barcode: z.string().optional(),
  name: z.string().min(1),
  type: z.enum(["GOODS", "SERVICE"]).optional(),
  hsnSac: z.string().optional(),
  categoryId: z.string().uuid().optional().nullable(),
  uomId: z.string().uuid(),
  taxRateId: z.string().uuid(),
  purchasePrice: z.number().nonnegative(),
  salePrice: z.number().nonnegative(),
  reorderLevel: z.number().nonnegative().optional(),
  isActive: z.boolean().optional(),
  extra: z.record(z.string(), z.any()).optional(),
});

export function inventoryRoutes(router) {
  const scoped = [requireAuth, companyScope];

  router.get("/inventory/uoms", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    res.json({ data: await prisma.uom.findMany({ where: { companyId: req.companyId }, orderBy: { code: "asc" } }) });
  }));

  router.post("/inventory/uoms", ...scoped, requirePermission("inventory.manage"), asyncHandler(async (req, res) => {
    const body = z.object({ code: z.string().min(1), name: z.string().min(1) }).parse(req.body);
    const data = await prisma.uom.create({ data: { ...body, companyId: req.companyId } });
    res.status(201).json({ data });
  }));

  router.get("/inventory/categories", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    res.json({ data: await prisma.productCategory.findMany({ where: { companyId: req.companyId }, orderBy: { name: "asc" } }) });
  }));

  router.post("/inventory/categories", ...scoped, requirePermission("inventory.manage"), asyncHandler(async (req, res) => {
    const body = z.object({ name: z.string().min(1), parentId: z.string().uuid().optional() }).parse(req.body);
    const data = await prisma.productCategory.create({ data: { ...body, companyId: req.companyId } });
    res.status(201).json({ data });
  }));

  router.get("/inventory/tax-rates", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    res.json({ data: await prisma.taxRate.findMany({ where: { companyId: req.companyId }, orderBy: { rate: "asc" } }) });
  }));

  router.post("/inventory/tax-rates", ...scoped, requirePermission("inventory.manage"), asyncHandler(async (req, res) => {
    const body = z.object({ name: z.string().min(1), rate: z.number().min(0) }).parse(req.body);
    const data = await prisma.taxRate.create({ data: { ...body, companyId: req.companyId } });
    res.status(201).json({ data });
  }));

  router.get("/inventory/warehouses", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    res.json({ data: await prisma.warehouse.findMany({ where: { companyId: req.companyId }, orderBy: { name: "asc" } }) });
  }));

  router.post("/inventory/warehouses", ...scoped, requirePermission("inventory.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      code: z.string().min(1),
      name: z.string().min(1),
      branchId: z.string().uuid().optional(),
      isDefault: z.boolean().optional(),
    }).parse(req.body);
    const data = await prisma.warehouse.create({ data: { ...body, companyId: req.companyId } });
    res.status(201).json({ data });
  }));

  router.get("/inventory/products", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const { page, pageSize, skip, take } = parsePage(req.query);
    const q = req.query.q ? String(req.query.q) : "";
    const where = {
      companyId: req.companyId,
      deletedAt: null,
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { sku: { contains: q, mode: "insensitive" } },
              { barcode: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      prisma.product.findMany({
        where,
        skip,
        take,
        include: { uom: true, taxRate: true, category: true, stocks: true },
        orderBy: { name: "asc" },
      }),
      prisma.product.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }));

  router.get("/inventory/products/:id", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const data = await prisma.product.findFirst({
      where: { id: req.params.id, companyId: req.companyId, deletedAt: null },
      include: { uom: true, taxRate: true, category: true, stocks: { include: { warehouse: true } }, ledgers: { take: 50, orderBy: { createdAt: "desc" }, include: { warehouse: true } } },
    });
    if (!data) throw new AppError(404, "NOT_FOUND", "Product not found");
    res.json({ data });
  }));

  router.post("/inventory/products", ...scoped, requirePermission("inventory.manage"), asyncHandler(async (req, res) => {
    const body = productSchema.parse(req.body);
    const data = await prisma.$transaction(async (tx) => {
      const sku = body.sku?.trim() || await nextMasterNumber(tx, { companyId: req.companyId, seriesKey: "SKU" });
      return tx.product.create({
        data: { ...body, sku, categoryId: body.categoryId || null, companyId: req.companyId },
      });
    });
    res.status(201).json({ data });
  }));

  router.put("/inventory/products/:id", ...scoped, requirePermission("inventory.manage"), asyncHandler(async (req, res) => {
    const body = productSchema.parse(req.body);
    const existing = await prisma.product.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Product not found");
    const data = await prisma.product.update({
      where: { id: existing.id },
      data: { ...body, categoryId: body.categoryId || null },
    });
    res.json({ data });
  }));

  router.get("/inventory/stock", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const warehouseId = req.query.warehouseId ? String(req.query.warehouseId) : undefined;
    const data = await prisma.warehouseStock.findMany({
      where: {
        product: { companyId: req.companyId, deletedAt: null },
        ...(warehouseId ? { warehouseId } : {}),
      },
      include: { product: true, warehouse: true },
    });
    res.json({ data });
  }));

  router.get("/inventory/stock/low", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const products = await prisma.product.findMany({
      where: { companyId: req.companyId, deletedAt: null, type: "GOODS" },
      include: { stocks: true, uom: true },
    });
    const data = products
      .map((p) => {
        const qty = p.stocks.reduce((s, r) => s + Number(r.qtyOnHand), 0);
        return { ...p, qtyOnHand: qty };
      })
      .filter((p) => p.qtyOnHand <= Number(p.reorderLevel));
    res.json({ data });
  }));

  router.post("/inventory/adjustments", ...scoped, requirePermission("inventory.stock.adjust"), asyncHandler(async (req, res) => {
    const body = z.object({
      warehouseId: z.string().uuid(),
      date: z.string(),
      reason: z.string().optional(),
      lines: z.array(z.object({ productId: z.string().uuid(), qtyDelta: z.number() })).min(1),
    }).parse(req.body);
    const data = await prisma.$transaction(async (tx) => {
      const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.STOCK_ADJUSTMENT });
      const adj = await tx.stockAdjustment.create({
        data: {
          companyId: req.companyId,
          warehouseId: body.warehouseId,
          number,
          date: new Date(body.date),
          status: "CONFIRMED",
          reason: body.reason,
          lines: { create: body.lines },
        },
      });
      for (const line of body.lines) {
        await applyStockMove(tx, {
          companyId: req.companyId,
          warehouseId: body.warehouseId,
          productId: line.productId,
          qtyDelta: line.qtyDelta,
          txnType: "ADJUST",
          refType: "STOCK_ADJUSTMENT",
          refId: adj.id,
          note: body.reason,
        });
      }
      return adj;
    });
    res.status(201).json({ data });
  }));

  router.get("/inventory/adjustments", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const data = await prisma.stockAdjustment.findMany({
      where: { companyId: req.companyId },
      include: { lines: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json({ data });
  }));

  router.post("/inventory/transfers", ...scoped, requirePermission("inventory.stock.adjust"), asyncHandler(async (req, res) => {
    const body = z.object({
      fromWarehouseId: z.string().uuid(),
      toWarehouseId: z.string().uuid(),
      date: z.string(),
      lines: z.array(z.object({ productId: z.string().uuid(), qty: z.number().positive() })).min(1),
    }).parse(req.body);
    if (body.fromWarehouseId === body.toWarehouseId) {
      throw new AppError(400, "INVALID", "Warehouses must be different");
    }
    const data = await prisma.$transaction(async (tx) => {
      const number = await nextDocumentNumber(tx, { companyId: req.companyId, docType: DOC_TYPES.STOCK_TRANSFER });
      const tr = await tx.stockTransfer.create({
        data: {
          companyId: req.companyId,
          fromWarehouseId: body.fromWarehouseId,
          toWarehouseId: body.toWarehouseId,
          number,
          date: new Date(body.date),
          status: "CONFIRMED",
          lines: { create: body.lines },
        },
      });
      for (const line of body.lines) {
        await applyStockMove(tx, {
          companyId: req.companyId,
          warehouseId: body.fromWarehouseId,
          productId: line.productId,
          qtyDelta: -Number(line.qty),
          txnType: "TRANSFER_OUT",
          refType: "STOCK_TRANSFER",
          refId: tr.id,
        });
        await applyStockMove(tx, {
          companyId: req.companyId,
          warehouseId: body.toWarehouseId,
          productId: line.productId,
          qtyDelta: Number(line.qty),
          txnType: "TRANSFER_IN",
          refType: "STOCK_TRANSFER",
          refId: tr.id,
        });
      }
      return tr;
    });
    res.status(201).json({ data });
  }));

  router.get("/inventory/transfers", ...scoped, requirePermission("inventory.view"), asyncHandler(async (req, res) => {
    const data = await prisma.stockTransfer.findMany({
      where: { companyId: req.companyId },
      include: { fromWarehouse: true, toWarehouse: true, lines: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json({ data });
  }));
}
