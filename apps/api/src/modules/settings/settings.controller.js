import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { ensureNumbering } from "../../lib/numbering.js";
import { ensurePermissions } from "../auth/auth.service.js";
import { ensureLookups, listsToMap } from "../../lib/lookups.js";
import { ensureTdsSections } from "../../lib/tds.js";

export function settingsRoutes(router) {
  const scoped = [requireAuth, companyScope];

  router.get("/lookups/bundle", ...scoped, asyncHandler(async (req, res) => {
    const lists = await ensureLookups(req.companyId);
    await ensureTdsSections(prisma, req.companyId);
    const [uoms, taxes, cats, warehouses, roles, branches, products, parties, costCentres, tdsSections, qcTemplates] = await Promise.all([
      prisma.uom.findMany({ where: { companyId: req.companyId }, orderBy: { code: "asc" } }),
      prisma.taxRate.findMany({ where: { companyId: req.companyId }, orderBy: { rate: "asc" } }),
      prisma.productCategory.findMany({ where: { companyId: req.companyId }, orderBy: { name: "asc" } }),
      prisma.warehouse.findMany({ where: { companyId: req.companyId }, orderBy: { name: "asc" } }),
      prisma.role.findMany({ where: { companyId: req.companyId }, orderBy: { name: "asc" } }),
      prisma.branch.findMany({ where: { companyId: req.companyId }, orderBy: { name: "asc" } }),
      prisma.product.findMany({ where: { companyId: req.companyId, deletedAt: null, isActive: true }, orderBy: { name: "asc" }, take: 500, select: { id: true, sku: true, name: true, purchasePrice: true, salePrice: true, type: true, trackingMode: true, hasExpiry: true, qcRequired: true, shelfLifeDays: true, qcTemplateId: true } }),
      prisma.party.findMany({ where: { companyId: req.companyId, deletedAt: null }, orderBy: { name: "asc" }, take: 500, select: { id: true, code: true, name: true, gstin: true, pan: true, isSupplier: true, isCustomer: true, tdsSectionId: true } }),
      prisma.costCentre.findMany({ where: { companyId: req.companyId, isActive: true }, orderBy: { code: "asc" } }),
      prisma.tdsSection.findMany({ where: { companyId: req.companyId, isActive: true }, orderBy: { code: "asc" } }),
      prisma.qcTemplate.findMany({ where: { companyId: req.companyId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    ]);
    res.json({
      data: {
        lists: listsToMap(lists),
        uoms,
        taxes,
        cats,
        warehouses,
        roles,
        branches,
        products,
        suppliers: parties.filter((p) => p.isSupplier),
        customers: parties.filter((p) => p.isCustomer),
        costCentres,
        tdsSections,
        qcTemplates,
      },
    });
  }));

  router.get("/settings/lookups", ...scoped, requirePermission("company.view"), asyncHandler(async (req, res) => {
    res.json({ data: await ensureLookups(req.companyId) });
  }));

  router.post("/settings/lookups/:key/options", ...scoped, requirePermission("company.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      value: z.string().min(1).max(80),
      label: z.string().min(1).max(120).optional(),
    }).parse(req.body);
    await ensureLookups(req.companyId);
    const list = await prisma.lookupList.findUnique({
      where: { companyId_key: { companyId: req.companyId, key: req.params.key } },
    });
    if (!list) throw new AppError(404, "NOT_FOUND", "List not found");
    const count = await prisma.lookupOption.count({ where: { listId: list.id } });
    const data = await prisma.lookupOption.create({
      data: {
        listId: list.id,
        value: body.value,
        label: body.label || body.value,
        sortOrder: count,
      },
    });
    res.status(201).json({ data });
  }));

  router.delete("/settings/lookups/options/:id", ...scoped, requirePermission("company.manage"), asyncHandler(async (req, res) => {
    const row = await prisma.lookupOption.findFirst({
      where: { id: req.params.id, list: { companyId: req.companyId } },
    });
    if (!row) throw new AppError(404, "NOT_FOUND", "Option not found");
    await prisma.lookupOption.delete({ where: { id: row.id } });
    res.json({ ok: true });
  }));

  router.get("/settings/numbering", ...scoped, requirePermission("company.view"), asyncHandler(async (req, res) => {
    await ensurePermissions();
    res.json({ data: await ensureNumbering(req.companyId) });
  }));

  router.put("/settings/numbering/masters/:key", ...scoped, requirePermission("company.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      prefix: z.string().min(1).max(20),
      padding: z.number().int().min(2).max(8).optional(),
      nextNumber: z.number().int().min(1).optional(),
    }).parse(req.body);
    await ensureNumbering(req.companyId);
    const existing = await prisma.masterSeries.findUnique({
      where: { companyId_seriesKey: { companyId: req.companyId, seriesKey: req.params.key } },
    });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Series not found");
    const data = await prisma.masterSeries.update({
      where: { id: existing.id },
      data: body,
    });
    res.json({ data });
  }));

  router.put("/settings/numbering/documents/:id", ...scoped, requirePermission("company.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      prefix: z.string().min(1).max(30),
      padding: z.number().int().min(2).max(8).optional(),
      nextNumber: z.number().int().min(1).optional(),
    }).parse(req.body);
    const existing = await prisma.documentSeries.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
    });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Series not found");
    const data = await prisma.documentSeries.update({ where: { id: existing.id }, data: body });
    res.json({ data });
  }));
}
