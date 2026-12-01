import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { currentIndianFy } from "@erp/shared";
import { normalizeIndianFields } from "../../lib/indian.js";

const companySchema = z.object({
  legalName: z.string().min(2),
  tradeName: z.string().optional(),
  gstin: z.string().optional(),
  pan: z.string().optional(),
  stateCode: z.string().min(2).max(2),
  address: z.string().optional(),
  city: z.string().optional(),
  pincode: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
});

export function companyRoutes(router) {
  router.get(
    "/company",
    requireAuth,
    companyScope,
    requirePermission("company.view"),
    asyncHandler(async (req, res) => {
      const company = await prisma.company.findUnique({
        where: { id: req.companyId },
        include: { branches: true, financialYears: true },
      });
      res.json({ data: company });
    })
  );

  router.put(
    "/company",
    requireAuth,
    companyScope,
    requirePermission("company.manage"),
    asyncHandler(async (req, res) => {
      const body = normalizeIndianFields(companySchema.parse(req.body), { label: "Company" });
      const company = await prisma.company.update({
        where: { id: req.companyId },
        data: body,
      });
      res.json({ data: company });
    })
  );

  router.get(
    "/company/branches",
    requireAuth,
    companyScope,
    requirePermission("company.view"),
    asyncHandler(async (req, res) => {
      const data = await prisma.branch.findMany({
        where: { companyId: req.companyId },
        orderBy: { name: "asc" },
      });
      res.json({ data });
    })
  );

  router.post(
    "/company/branches",
    requireAuth,
    companyScope,
    requirePermission("company.manage"),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          name: z.string().min(2),
          gstin: z.string().optional(),
          stateCode: z.string().min(2).max(2),
          address: z.string().optional(),
          isHeadOffice: z.boolean().optional(),
        })
        .parse(req.body);
      normalizeIndianFields(body, { label: "Branch", hasPan: false });
      const data = await prisma.branch.create({ data: { ...body, companyId: req.companyId } });
      res.status(201).json({ data });
    })
  );

  router.put(
    "/company/branches/:id",
    requireAuth,
    companyScope,
    requirePermission("company.manage"),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          name: z.string().min(2),
          gstin: z.string().optional(),
          stateCode: z.string().min(2).max(2),
          address: z.string().optional(),
          isHeadOffice: z.boolean().optional(),
        })
        .parse(req.body);
      normalizeIndianFields(body, { label: "Branch", hasPan: false });
      const data = await prisma.branch.update({
        where: { id: req.params.id },
        data: body,
      });
      res.json({ data });
    })
  );

  router.get(
    "/company/financial-years",
    requireAuth,
    companyScope,
    requirePermission("company.view"),
    asyncHandler(async (req, res) => {
      const data = await prisma.financialYear.findMany({
        where: { companyId: req.companyId },
        orderBy: { startDate: "desc" },
      });
      res.json({ data });
    })
  );

  router.post(
    "/company/financial-years",
    requireAuth,
    companyScope,
    requirePermission("company.manage"),
    asyncHandler(async (req, res) => {
      const fy = currentIndianFy(req.body?.fromDate ? new Date(req.body.fromDate) : new Date());
      const data = await prisma.$transaction(async (tx) => {
        await tx.financialYear.updateMany({
          where: { companyId: req.companyId, isCurrent: true },
          data: { isCurrent: false },
        });
        return tx.financialYear.create({
          data: {
            companyId: req.companyId,
            code: fy.code,
            startDate: fy.start,
            endDate: fy.end,
            isCurrent: true,
          },
        });
      });
      res.status(201).json({ data });
    })
  );

  router.post(
    "/company/financial-years/:id/activate",
    requireAuth,
    companyScope,
    requirePermission("company.manage"),
    asyncHandler(async (req, res) => {
      await prisma.$transaction([
        prisma.financialYear.updateMany({
          where: { companyId: req.companyId },
          data: { isCurrent: false },
        }),
        prisma.financialYear.update({
          where: { id: req.params.id },
          data: { isCurrent: true },
        }),
      ]);
      res.json({ data: true });
    })
  );
}
