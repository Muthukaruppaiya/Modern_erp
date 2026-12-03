import bcrypt from "bcryptjs";
import { PERMISSIONS, SYSTEM_ROLES, currentIndianFy, DOC_TYPES } from "@erp/shared";
import { ensureLookups } from "../../lib/lookups.js";
import { ensureAccounts } from "../../lib/accounting.js";
import { defaultPrefix } from "../../lib/numbering.js";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";
import { assertLoginAllowed, clearLoginFailures, passwordProblem, recordLoginFailure } from "../../lib/rateLimit.js";

const DUMMY_HASH = bcrypt.hashSync("timing-equaliser-not-a-password", 10);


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
      ? ["dashboard.view", "inventory.view", "purchase.view", "sales.view", "sales.manage", "production.view", "gate.view", "gate.manage", "weighbridge.view", "weighbridge.manage"]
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
  const headOffice = await tx.branch.create({
    data: {
      companyId,
      name: "Head office",
      stateCode,
      isHeadOffice: true,
    },
  });
  await tx.warehouse.create({
    data: { companyId, code: "MAIN", name: "Main warehouse", isDefault: true, branchId: headOffice.id },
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
        "purchase.request",
        "sales.view",
        "sales.manage",
        "gate.view",
        "gate.manage",
        "weighbridge.view",
        "weighbridge.manage",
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
      // GST Unique Quantity Codes (UQC) — the codes GSTR-1 expects
      { companyId, code: "NOS", name: "Numbers" },
      { companyId, code: "KGS", name: "Kilograms" },
      { companyId, code: "MTR", name: "Meters" },
      { companyId, code: "MTS", name: "Metric ton" },
      { companyId, code: "QTL", name: "Quintal" },
      { companyId, code: "BAG", name: "Bags" },
      { companyId, code: "BOX", name: "Box" },
      { companyId, code: "PCS", name: "Pieces" },
      { companyId, code: "SET", name: "Sets" },
      { companyId, code: "LTR", name: "Litres" },
      { companyId, code: "SQM", name: "Square meters" },
      { companyId, code: "OTH", name: "Others" },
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
    await tx.documentSeries.create({
      data: {
        companyId,
        financialYearId: financialYear.id,
        docType,
        prefix: defaultPrefix(docType, fy.code),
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
  const weak = passwordProblem(password, { email, name });
  if (weak) throw new AppError(400, "WEAK_PASSWORD", weak);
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
  await ensureAccounts(prisma, result.company.id);
  return result;
}

export async function login(email, password, ip = "unknown") {
  assertLoginAllowed(email, ip);
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  // Compare against a dummy hash when the user is unknown so timing does not reveal which emails exist.
  const ok = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
  if (!user || !ok) {
    const left = recordLoginFailure(email, ip);
    throw new AppError(401, "INVALID_CREDENTIALS", left > 0 && left <= 2
      ? `Invalid email or password (${left} attempt${left === 1 ? "" : "s"} left before a 15-minute lock)`
      : "Invalid email or password");
  }
  if (user.status !== "ACTIVE") throw new AppError(403, "DISABLED", "This user account is disabled. Contact your administrator.");
  clearLoginFailures(email);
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

export async function changePassword(user, currentPassword, newPassword) {
  const ok = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!ok) throw new AppError(400, "INVALID", "Current password is incorrect");
  if (currentPassword === newPassword) throw new AppError(400, "INVALID", "New password must be different from the current one");
  const weak = passwordProblem(newPassword, { email: user.email, name: user.name });
  if (weak) throw new AppError(400, "WEAK_PASSWORD", weak);
  // Tokens issued before this moment stop working (other devices are signed out).
  const changedAt = new Date(Math.floor(Date.now() / 1000) * 1000);
  return prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(newPassword, 10), passwordChangedAt: changedAt },
  });
}
