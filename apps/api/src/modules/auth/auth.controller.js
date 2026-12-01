import { z } from "zod";
import { asyncHandler } from "../../lib/errors.js";
import { requireAuth, setAuthCookie, clearAuthCookie, signToken } from "../../middleware/auth.js";
import * as service from "./auth.service.js";
import { normalizeIndianFields } from "../../lib/indian.js";

const registerSchema = z.object({
  organizationName: z.string().min(2).optional(),
  legalName: z.string().min(2),
  tradeName: z.string().optional(),
  gstin: z.string().optional(),
  pan: z.string().optional(),
  stateCode: z.string().min(2).max(2),
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(2),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export function authRoutes(router) {
  router.post(
    "/auth/register",
    asyncHandler(async (req, res) => {
      const body = registerSchema.parse(req.body);
      normalizeIndianFields({ gstin: body.gstin, pan: body.pan, stateCode: body.stateCode }, { label: "Company" });
      if (body.gstin) { body.gstin = body.gstin.trim().toUpperCase(); body.stateCode = body.gstin.slice(0, 2); body.pan = body.gstin.slice(2, 12); }
      const { user, company } = await service.register(body);
      const token = signToken({ sub: user.id });
      setAuthCookie(res, token);
      res.status(201).json({ data: { userId: user.id, companyId: company.id } });
    })
  );

  router.post(
    "/auth/login",
    asyncHandler(async (req, res) => {
      const body = loginSchema.parse(req.body);
      const user = await service.login(body.email, body.password, req.ip);
      const token = signToken({ sub: user.id });
      setAuthCookie(res, token);
      res.json({ data: { userId: user.id } });
    })
  );

  router.post(
    "/auth/password",
    requireAuth,
    asyncHandler(async (req, res) => {
      const body = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(1) }).parse(req.body);
      const user = await service.changePassword(req.user, body.currentPassword, body.newPassword);
      // Re-issue this device's session so it survives the sign-out of older tokens.
      setAuthCookie(res, signToken({ sub: user.id }));
      res.json({ data: true });
    })
  );

  router.post("/auth/logout", (_req, res) => {
    clearAuthCookie(res);
    res.json({ data: true });
  });

  router.get(
    "/auth/me",
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json({ data: await service.me(req.user.id) });
    })
  );
}
