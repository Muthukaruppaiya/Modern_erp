import { z } from "zod";
import { asyncHandler } from "../../lib/errors.js";
import { requireAuth, setAuthCookie, clearAuthCookie, signToken } from "../../middleware/auth.js";
import * as service from "./auth.service.js";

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
      const user = await service.login(body.email, body.password);
      const token = signToken({ sub: user.id });
      setAuthCookie(res, token);
      res.json({ data: { userId: user.id } });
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
