import jwt from "jsonwebtoken";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";

const COOKIE = process.env.COOKIE_NAME || "erp_session";

export function signToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "7d" });
}

export function setAuthCookie(res, token) {
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/",
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE, { path: "/" });
}

export async function requireAuth(req, _res, next) {
  try {
    const token = req.cookies?.[COOKIE];
    if (!token) throw new AppError(401, "UNAUTHENTICATED", "Please sign in");
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.status !== "ACTIVE") {
      throw new AppError(401, "UNAUTHENTICATED", "Please sign in");
    }
    if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime()) {
      throw new AppError(401, "UNAUTHENTICATED", "Your password was changed — please sign in again");
    }
    req.user = user;
    next();
  } catch (err) {
    next(err instanceof AppError ? err : new AppError(401, "UNAUTHENTICATED", "Please sign in"));
  }
}

export async function companyScope(req, _res, next) {
  try {
    const companyId = req.header("x-company-id") || req.query.companyId;
    if (!companyId) {
      throw new AppError(400, "COMPANY_REQUIRED", "Select a company");
    }
    const membership = await prisma.companyMembership.findUnique({
      where: { userId_companyId: { userId: req.user.id, companyId } },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
        company: true,
      },
    });
    if (!membership || membership.status !== "ACTIVE") {
      throw new AppError(403, "FORBIDDEN", "No access to this company");
    }
    req.companyId = companyId;
    req.company = membership.company;
    req.permissions = membership.role.permissions.map((p) => p.permission.key);
    req.roleName = membership.role.name;
    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(key) {
  return (req, _res, next) => {
    if (!req.permissions?.includes(key) && req.roleName !== "Admin") {
      return next(new AppError(403, "FORBIDDEN", "You do not have permission for this action"));
    }
    next();
  };
}

/** Passes when the user holds any one of the given permissions. */
export function requireAnyPermission(...keys) {
  return (req, _res, next) => {
    if (req.roleName === "Admin" || keys.some((k) => req.permissions?.includes(k))) return next();
    next(new AppError(403, "FORBIDDEN", "You do not have permission for this action"));
  };
}
