import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, requireAnyPermission, companyScope, requirePermission } from "../../middleware/auth.js";
import { paginated, parsePage } from "../../lib/pagination.js";
import { nextMasterNumber } from "../../lib/numbering.js";
import { normalizeIndianFields } from "../../lib/indian.js";

const partySchema = z.object({
  name: z.string().min(1),
  isCustomer: z.boolean().optional(),
  isSupplier: z.boolean().optional(),
  gstin: z.string().optional(),
  pan: z.string().optional(),
  stateCode: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  pincode: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  paymentTermsDays: z.number().int().nonnegative().optional(),
  extra: z.record(z.string(), z.any()).optional(),
  code: z.string().optional(),
  tdsSectionId: z.string().uuid().optional().nullable(),
});

export function partyRoutes(router) {
  router.get(
    "/parties",
    requireAuth,
    companyScope,
    asyncHandler(async (req, res) => {
      const { page, pageSize, skip, take } = parsePage(req.query);
      const type = req.query.type;
      const q = req.query.q ? String(req.query.q) : "";
      const where = {
        companyId: req.companyId,
        deletedAt: null,
        ...(type === "customer" ? { isCustomer: true } : {}),
        ...(type === "supplier" ? { isSupplier: true } : {}),
        ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
      };
      const [data, total] = await Promise.all([
        prisma.party.findMany({ where, skip, take, orderBy: { name: "asc" } }),
        prisma.party.count({ where }),
      ]);
      res.json(paginated(data, total, page, pageSize));
    })
  );

  router.post(
    "/parties",
    requireAuth,
    companyScope,
    requireAnyPermission("sales.manage", "purchase.manage"),
    asyncHandler(async (req, res) => {
      const body = normalizeIndianFields(partySchema.parse(req.body));
      if (!body.isCustomer && !body.isSupplier) {
        throw new AppError(400, "INVALID", "Party must be a customer and/or supplier");
      }
      const data = await prisma.$transaction(async (tx) => {
        const seriesKey = body.isSupplier && !body.isCustomer ? "SUPPLIER" : "CUSTOMER";
        const code = body.code?.trim() || await nextMasterNumber(tx, { companyId: req.companyId, seriesKey });
        return tx.party.create({ data: { ...body, code, companyId: req.companyId } });
      });
      res.status(201).json({ data });
    })
  );

  router.get(
    "/parties/:id",
    requireAuth,
    companyScope,
    asyncHandler(async (req, res) => {
      const data = await prisma.party.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
      if (!data) throw new AppError(404, "NOT_FOUND", "Party not found");
      res.json({ data });
    })
  );

  router.put(
    "/parties/:id",
    requireAuth,
    companyScope,
    requireAnyPermission("sales.manage", "purchase.manage"),
    asyncHandler(async (req, res) => {
      const body = normalizeIndianFields(partySchema.parse(req.body));
      const existing = await prisma.party.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Party not found");
      const data = await prisma.party.update({ where: { id: existing.id }, data: body });
      res.json({ data });
    })
  );
}
