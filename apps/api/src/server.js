import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { rateLimit } from "./lib/rateLimit.js";
import { errorHandler } from "./lib/errors.js";
import { authRoutes } from "./modules/auth/auth.controller.js";
import { companyRoutes } from "./modules/company/company.controller.js";
import { userRoutes } from "./modules/users/users.controller.js";
import { inventoryRoutes } from "./modules/inventory/inventory.controller.js";
import { partyRoutes } from "./modules/parties/parties.controller.js";
import { purchaseRoutes } from "./modules/purchase/purchase.controller.js";
import { salesRoutes } from "./modules/sales/sales.controller.js";
import { dashboardRoutes } from "./modules/dashboard/dashboard.controller.js";
import { settingsRoutes } from "./modules/settings/settings.controller.js";
import { crmRoutes } from "./modules/crm/crm.controller.js";
import { productionRoutes } from "./modules/production/production.controller.js";
import { financeRoutes } from "./modules/finance/finance.controller.js";
import { gateRoutes } from "./modules/gate/gate.controller.js";
import { gateWorkflowRoutes } from "./modules/gate/gate.workflow.js";
import { weighmentRoutes } from "./modules/weighment/weighment.controller.js";
import { hrRoutes } from "./modules/hr/hr.controller.js";
import { payrollRoutes } from "./modules/hr/payroll.controller.js";
import { importRoutes } from "./modules/imports/import.controller.js";
import { printRoutes } from "./modules/print/print.controller.js";
import { analyticsRoutes } from "./modules/dashboard/analytics.controller.js";
import { lotRoutes } from "./modules/inventory/lots.controller.js";
import { qcRoutes } from "./modules/qc/qc.controller.js";
import { planningRoutes } from "./modules/finance/planning.controller.js";
import { sourcingRoutes } from "./modules/purchase/sourcing.controller.js";
import { quotationRoutes } from "./modules/sales/quotation.controller.js";
import { reportRoutes } from "./modules/reports/reports.controller.js";

const app = express();
app.disable("x-powered-by");
if (process.env.TRUST_PROXY) app.set("trust proxy", process.env.TRUST_PROXY);
app.use(helmet());
app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
    credentials: true,
  })
);
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

app.get("/health", (_req, res) => res.json({ ok: true }));

const api = express.Router();
authRoutes(api);
companyRoutes(api);
userRoutes(api);
inventoryRoutes(api);
partyRoutes(api);
purchaseRoutes(api);
salesRoutes(api);
dashboardRoutes(api);
settingsRoutes(api);
crmRoutes(api);
productionRoutes(api);
financeRoutes(api);
gateRoutes(api);
gateWorkflowRoutes(api);
weighmentRoutes(api);
hrRoutes(api);
payrollRoutes(api);
importRoutes(api);
printRoutes(api);
analyticsRoutes(api);
lotRoutes(api);
qcRoutes(api);
planningRoutes(api);
sourcingRoutes(api);
quotationRoutes(api);
reportRoutes(api);
app.use("/api/v1/auth/login", rateLimit({ windowMs: 60_000, max: 20, message: "Too many sign-in attempts — wait a minute" }));
app.use("/api/v1/auth/register", rateLimit({ windowMs: 60 * 60_000, max: Number(process.env.REGISTER_LIMIT_PER_HOUR || (process.env.NODE_ENV === "production" ? 10 : 100)), message: "Too many sign-ups from this network — try later" }));
app.use("/api/v1", rateLimit({ windowMs: 60_000, max: Number(process.env.RATE_LIMIT_PER_MIN || 900) }), api);

app.use(errorHandler);

const port = Number(process.env.PORT || 4000);
app.listen(port, () => {
  console.log(`ERP API listening on ${port}`);
});
