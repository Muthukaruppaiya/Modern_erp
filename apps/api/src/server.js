import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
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

const app = express();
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
app.use("/api/v1", api);

app.use(errorHandler);

const port = Number(process.env.PORT || 4000);
app.listen(port, () => {
  console.log(`ERP API listening on ${port}`);
});
