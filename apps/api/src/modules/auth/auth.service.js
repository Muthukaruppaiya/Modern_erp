import bcrypt from "bcryptjs";
import { PERMISSIONS, SYSTEM_ROLES, currentIndianFy, DOC_TYPES } from "@erp/shared";
import { ensureLookups } from "../../lib/lookups.js";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";

export async function ensurePermissions() {
  await prisma.$transaction(
    PERMISSIONS.map((key) =>
      prisma.permission.upsert({
        where: { key },
        update: {},
        create: { key, label: key },
      })
    )
  );
  const perms = await prisma.permission.findMany();
  const byKey = Object.fromEntries(perms.map((p) => [p.key, p]));
  const roles = await prisma.role.findMany({ where: { isSystem: true }, include: { permissions: true } });
  for (const role of roles) {
    const have = new Set(role.permissions.map((rp) => rp.permissionId));
    const keys = role.name === SYSTEM_ROLES.STAFF
      ? ["dashboard.view", "inventory.view", "purchase.view", "sales.view", "sales.manage", "production.view"]
      : role.name === SYSTEM_ROLES.MANAGER
        ? PERMISSIONS.filter((k) => !k.startsWith("users.") && k !== "company.manage")
        : PERMISSIONS;
    const missing = keys.map((k) => byKey[k]).filter((p) => p && !have.has(p.id));
    if (missing.length) {
      await prisma.rolePermission.createMany({
        data: missing.map((p) => ({ roleId: role.id, permissionId: p.id })),
        skipDuplicates: true,
      });
    }
  }
}

async function seedCompanyDefaults(tx, companyId, stateCode) {
  const fy = currentIndianFy();
  const financialYear = await tx.financialYear.create({
    data: {
      companyId,
      code: fy.code,
      startDate: fy.start,
      endDate: fy.end,
      isCurrent: true,
    },
  });
  await tx.branch.create({
    data: {
      companyId,
      name: "Head office",
      stateCode,
      isHeadOffice: true,
    },
  });
  await tx.warehouse.create({
    data: { companyId, code: "MAIN", name: "Main warehouse", isDefault: true },
  });
  const perms = await tx.permission.findMany();
  const roleSpecs = [
    { name: SYSTEM_ROLES.ADMIN, keys: PERMISSIONS },
    {
      name: SYSTEM_ROLES.MANAGER,
      keys: PERMISSIONS.filter((k) => !k.startsWith("users.") && k !== "company.manage"),
    },
    {
      name: SYSTEM_ROLES.STAFF,
      keys: [
        "dashboard.view",
        "inventory.view",
        "purchase.view",
        "sales.view",
        "sales.manage",
      ],
    },
  ];
  const roles = {};
  for (const spec of roleSpecs) {
    const role = await tx.role.create({
      data: { companyId, name: spec.name, isSystem: true },
    });
    roles[spec.name] = role;
    const selected = perms.filter((p) => spec.keys.includes(p.key));
    if (selected.length) {
      await tx.rolePermission.createMany({
        data: selected.map((p) => ({ roleId: role.id, permissionId: p.id })),
      });
    }
  }
  await tx.uom.createMany({
    data: [
      { companyId, code: "NOS", name: "Numbers" },
      { companyId, code: "KG", name: "Kilogram" },
      { companyId, code: "MTR", name: "Metre" },
    ],
  });
  await tx.taxRate.createMany({
    data: [
      { companyId, name: "GST 0%", rate: 0 },
      { companyId, name: "GST 5%", rate: 5 },
      { companyId, name: "GST 12%", rate: 12 },
      { companyId, name: "GST 18%", rate: 18 },
      { companyId, name: "GST 28%", rate: 28 },
    ],
  });
  for (const docType of Object.values(DOC_TYPES)) {
    const prefixMap = {
      PURCHASE_ORDER: "PO",
      GRN: "GRN",
      PURCHASE_INVOICE: "PINV",
      PURCHASE_RETURN: "PRT",
      QUOTATION: "QT",
      SALES_ORDER: "SO",
      SALES_INVOICE: "SINV",
      SALES_RETURN: "SRT",
      STOCK_ADJUSTMENT: "ADJ",
      STOCK_TRANSFER: "TRN",
      SUPPLIER_PAYMENT: "SPAY",
      CUSTOMER_PAYMENT: "RPAY",
    };
    await tx.documentSeries.create({
      data: {
        companyId,
        financialYearId: financialYear.id,
        docType,
        prefix: `${prefixMap[docType]}/${fy.code}`,
        nextNumber: 1,
      },
    });
  }
  return roles;
}

export async function register({
  organizationName,
  legalName,
  tradeName,
  gstin,
  pan,
  stateCode,
  email,
  password,
  name,
}) {
  await ensurePermissions();
  const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (existing) throw new AppError(409, "DUPLICATE", "Email already registered");
  const passwordHash = await bcrypt.hash(password, 10);
  const result = await prisma.$transaction(async (tx) => {
    const org = await tx.organization.create({ data: { name: organizationName || legalName } });
    const company = await tx.company.create({
      data: {
        organizationId: org.id,
        legalName,
        tradeName,
        gstin,
        pan,
        stateCode,
      },
    });
    const roles = await seedCompanyDefaults(tx, company.id, stateCode);
    const user = await tx.user.create({
      data: {
        email: email.toLowerCase(),
        passwordHash,
        name,
      },
    });
    await tx.companyMembership.create({
      data: {
        userId: user.id,
        companyId: company.id,
        roleId: roles[SYSTEM_ROLES.ADMIN].id,
      },
    });
    return { user, company };
  });
  await ensureLookups(result.company.id);
  return result;
}

export async function login(email, password) {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });
  return user;
}

export async function me(userId) {
  await ensurePermissions();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      memberships: {
        include: {
          company: true,
          role: { include: { permissions: { include: { permission: true } } } },
        },
      },
    },
  });
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    companies: user.memberships.map((m) => ({
      id: m.company.id,
      legalName: m.company.legalName,
      tradeName: m.company.tradeName,
      gstin: m.company.gstin,
      stateCode: m.company.stateCode,
      role: m.role.name,
      permissions: m.role.permissions.map((p) => p.permission.key),
    })),
  };
}

export { seedCompanyDefaults };
