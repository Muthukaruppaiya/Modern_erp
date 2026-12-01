import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { paginated, parsePage } from "../../lib/pagination.js";
import { passwordProblem } from "../../lib/rateLimit.js";

export function userRoutes(router) {
  router.get(
    "/users",
    requireAuth,
    companyScope,
    requirePermission("users.view"),
    asyncHandler(async (req, res) => {
      const { page, pageSize, skip, take } = parsePage(req.query);
      const where = { companyId: req.companyId };
      const [rows, total] = await Promise.all([
        prisma.companyMembership.findMany({
          where,
          skip,
          take,
          include: { user: true, role: true },
          orderBy: { createdAt: "desc" },
        }),
        prisma.companyMembership.count({ where }),
      ]);
      res.json(
        paginated(
          rows.map((m) => ({
            membershipId: m.id,
            id: m.user.id,
            name: m.user.name,
            email: m.user.email,
            phone: m.user.phone,
            status: m.status,
            role: m.role.name,
            roleId: m.roleId,
          })),
          total,
          page,
          pageSize
        )
      );
    })
  );

  router.post(
    "/users",
    requireAuth,
    companyScope,
    requirePermission("users.manage"),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          name: z.string().min(2),
          email: z.string().email(),
          password: z.string().min(8),
          phone: z.string().optional(),
          roleId: z.string().uuid(),
        })
        .parse(req.body);
      const role = await prisma.role.findFirst({
        where: { id: body.roleId, companyId: req.companyId },
      });
      if (!role) throw new AppError(400, "INVALID_ROLE", "Role not found");
      const weak = passwordProblem(body.password, { email: body.email, name: body.name });
      if (weak) throw new AppError(400, "WEAK_PASSWORD", weak);
      const passwordHash = await bcrypt.hash(body.password, 10);
      const data = await prisma.$transaction(async (tx) => {
        let user = await tx.user.findUnique({ where: { email: body.email.toLowerCase() } });
        if (!user) {
          user = await tx.user.create({
            data: {
              name: body.name,
              email: body.email.toLowerCase(),
              passwordHash,
              phone: body.phone,
            },
          });
        }
        const membership = await tx.companyMembership.create({
          data: {
            userId: user.id,
            companyId: req.companyId,
            roleId: body.roleId,
          },
        });
        return { user, membership };
      });
      res.status(201).json({ data: { id: data.user.id } });
    })
  );

  router.get(
    "/roles",
    requireAuth,
    companyScope,
    requirePermission("users.view"),
    asyncHandler(async (req, res) => {
      const data = await prisma.role.findMany({
        where: { companyId: req.companyId },
        include: { permissions: { include: { permission: true } } },
        orderBy: { name: "asc" },
      });
      res.json({
        data: data.map((r) => ({
          id: r.id,
          name: r.name,
          isSystem: r.isSystem,
          permissions: r.permissions.map((p) => p.permission.key),
        })),
      });
    })
  );

  router.get(
    "/permissions",
    requireAuth,
    companyScope,
    requirePermission("users.view"),
    asyncHandler(async (req, res) => {
      res.json({ data: await prisma.permission.findMany({ orderBy: { key: "asc" } }) });
    })
  );

  router.put(
    "/roles/:id/permissions",
    requireAuth,
    companyScope,
    requirePermission("users.manage"),
    asyncHandler(async (req, res) => {
      const body = z.object({ keys: z.array(z.string()) }).parse(req.body);
      const role = await prisma.role.findFirst({
        where: { id: req.params.id, companyId: req.companyId },
      });
      if (!role) throw new AppError(404, "NOT_FOUND", "Role not found");
      const perms = await prisma.permission.findMany({ where: { key: { in: body.keys } } });
      await prisma.$transaction([
        prisma.rolePermission.deleteMany({ where: { roleId: role.id } }),
        prisma.rolePermission.createMany({
          data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })),
        }),
      ]);
      res.json({ data: true });
    })
  );
}
