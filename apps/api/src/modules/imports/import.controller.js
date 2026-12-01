import { z } from "zod";
import { DOC_TYPES, gstinProblem } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { nextDocumentNumber, nextMasterNumber } from "../../lib/numbering.js";
import { applyStockMove } from "../../lib/stock.js";
import { normalizeIndianFields } from "../../lib/indian.js";

/**
 * Bulk import from Excel. The browser reads the sheet and posts rows as objects keyed by column header.
 * Every import first validates all rows; with dryRun (or any row error) nothing is written.
 */
const scoped = [requireAuth, companyScope];
const TX = { timeout: 120000, maxWait: 10000 };
const MAX_ROWS = 2000;

const bodySchema = z.object({
  rows: z.array(z.record(z.string(), z.any())).min(1).max(MAX_ROWS),
  dryRun: z.boolean().optional(),
  updateExisting: z.boolean().optional(),
});

const str = (v) => (v === undefined || v === null ? "" : String(v).trim());
const low = (v) => str(v).toLowerCase();
function num(v, { required = false, label } = {}) {
  const s = str(v).replace(/[₹,\s]/g, "");
  if (!s) {
    if (required) throw new Error(`${label} is required`);
    return null;
  }
  const n = Number(s);
  if (!Number.isFinite(n)) throw new Error(`${label} "${v}" is not a number`);
  return n;
}
/** Case/space-insensitive column lookup: pick(row, "GST %", "GST", "Tax rate"). */
function pick(row, ...names) {
  const keys = Object.keys(row);
  for (const n of names) {
    const want = n.toLowerCase().replace(/[^a-z0-9%]/g, "");
    const k = keys.find((x) => x.toLowerCase().replace(/[^a-z0-9%]/g, "") === want);
    if (k !== undefined && str(row[k]) !== "") return row[k];
  }
  return undefined;
}

export const IMPORT_TEMPLATES = {
  products: ["Name", "SKU", "Type", "HSN/SAC", "Category", "UOM", "GST %", "Purchase price", "Sale price", "Reorder level", "Barcode"],
  parties: ["Name", "Type", "Code", "GSTIN", "PAN", "State code", "Address", "City", "Pincode", "Phone", "Email", "Payment terms days"],
  "opening-stock": ["SKU", "Product name", "Warehouse", "Quantity"],
};

async function productRows(req, rows) {
  const cid = req.companyId;
  const [uoms, taxes, existing] = await Promise.all([
    prisma.uom.findMany({ where: { companyId: cid } }),
    prisma.taxRate.findMany({ where: { companyId: cid } }),
    prisma.product.findMany({ where: { companyId: cid, deletedAt: null }, select: { id: true, sku: true } }),
  ]);
  const skuSeen = new Set();
  return rows.map((row, i) => {
    try {
      const name = str(pick(row, "Name", "Product name", "Item name"));
      if (!name) throw new Error("Name is required");
      const sku = str(pick(row, "SKU", "Item code", "Code"));
      if (sku) {
        if (skuSeen.has(sku.toLowerCase())) throw new Error(`SKU ${sku} appears twice in the file`);
        skuSeen.add(sku.toLowerCase());
      }
      const typeRaw = low(pick(row, "Type"));
      const type = !typeRaw || typeRaw.startsWith("g") ? "GOODS" : typeRaw.startsWith("s") ? "SERVICE" : null;
      if (!type) throw new Error(`Type must be Goods or Service`);
      const uomRaw = low(pick(row, "UOM", "Unit"));
      const uom = uomRaw ? uoms.find((u) => u.code.toLowerCase() === uomRaw || u.name.toLowerCase() === uomRaw) : uoms.find((u) => u.code === "NOS") || uoms[0];
      if (!uom) throw new Error(`Unit "${pick(row, "UOM", "Unit")}" not found — add it under Settings › Units first`);
      const gst = num(pick(row, "GST %", "GST", "Tax rate", "Tax %"), { label: "GST %" }) ?? 0;
      const tax = taxes.find((t) => Number(t.rate) === gst);
      if (!tax) throw new Error(`GST rate ${gst}% not set up — add it under Settings › GST tax rates`);
      const catName = str(pick(row, "Category"));
      const match = sku ? existing.find((p) => p.sku.toLowerCase() === sku.toLowerCase()) : null;
      if (match && !req.body.updateExisting) throw new Error(`SKU ${sku} already exists (tick "update existing" to overwrite)`);
      return {
        row: i + 2,
        ok: true,
        action: match ? "update" : "create",
        existingId: match?.id,
        catName,
        data: {
          name,
          sku,
          type,
          hsnSac: str(pick(row, "HSN/SAC", "HSN", "SAC")) || null,
          uomId: uom.id,
          taxRateId: tax.id,
          purchasePrice: num(pick(row, "Purchase price", "Cost", "Purchase rate"), { label: "Purchase price" }) ?? 0,
          salePrice: num(pick(row, "Sale price", "MRP", "Selling price", "Sale rate"), { label: "Sale price" }) ?? 0,
          reorderLevel: num(pick(row, "Reorder level", "Min stock"), { label: "Reorder level" }) ?? 0,
          barcode: str(pick(row, "Barcode")) || null,
        },
        label: name,
      };
    } catch (e) {
      return { row: i + 2, ok: false, error: e.message, label: str(pick(row, "Name")) };
    }
  });
}

async function writeProducts(req, checked) {
  const cid = req.companyId;
  return prisma.$transaction(async (tx) => {
    const cats = new Map((await tx.productCategory.findMany({ where: { companyId: cid } })).map((c) => [c.name.toLowerCase(), c.id]));
    let created = 0, updated = 0;
    for (const r of checked) {
      let categoryId = null;
      if (r.catName) {
        categoryId = cats.get(r.catName.toLowerCase());
        if (!categoryId) {
          categoryId = (await tx.productCategory.create({ data: { companyId: cid, name: r.catName } })).id;
          cats.set(r.catName.toLowerCase(), categoryId);
        }
      }
      if (r.existingId) {
        const { sku: _sku, ...rest } = r.data;
        await tx.product.update({ where: { id: r.existingId }, data: { ...rest, ...(categoryId ? { categoryId } : {}) } });
        updated++;
      } else {
        const sku = r.data.sku || await nextMasterNumber(tx, { companyId: cid, seriesKey: "SKU" });
        await tx.product.create({ data: { ...r.data, sku, categoryId, companyId: cid } });
        created++;
      }
    }
    return { created, updated };
  }, TX);
}

async function partyRows(req, rows) {
  const cid = req.companyId;
  const existing = await prisma.party.findMany({ where: { companyId: cid, deletedAt: null }, select: { id: true, code: true, gstin: true, name: true } });
  return rows.map((row, i) => {
    try {
      const name = str(pick(row, "Name", "Party name", "Customer name", "Supplier name"));
      if (!name) throw new Error("Name is required");
      const t = low(pick(row, "Type", "Party type"));
      const isCustomer = !t || t.includes("cust") || t.includes("both");
      const isSupplier = t.includes("supp") || t.includes("vend") || t.includes("both");
      if (!isCustomer && !isSupplier) throw new Error("Type must be Customer, Supplier or Both");
      const gstin = str(pick(row, "GSTIN", "GST no", "GST number")).toUpperCase();
      if (gstin && gstinProblem(gstin)) throw new Error(`GSTIN ${gstin}: ${gstinProblem(gstin)}`);
      let stateCode = str(pick(row, "State code", "State"));
      if (/^\d$/.test(stateCode)) stateCode = `0${stateCode}`;
      if (!/^\d{2}$/.test(stateCode)) stateCode = gstin ? gstin.slice(0, 2) : "";
      const email = str(pick(row, "Email"));
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error(`Email ${email} is not valid`);
      const code = str(pick(row, "Code", "Party code"));
      const match = (code && existing.find((p) => (p.code || "").toLowerCase() === code.toLowerCase())) || (gstin && existing.find((p) => p.gstin === gstin));
      if (match && !req.body.updateExisting) throw new Error(`${match.name} already exists (code/GSTIN match)`);
      const terms = num(pick(row, "Payment terms days", "Credit days", "Payment terms"), { label: "Payment terms" });
      const data = normalizeIndianFields({
        name, isCustomer, isSupplier, code, gstin: gstin || null, pan: str(pick(row, "PAN")).toUpperCase() || null,
        stateCode: stateCode || null, address: str(pick(row, "Address")) || null, city: str(pick(row, "City")) || null,
        pincode: str(pick(row, "Pincode", "PIN")) || null, phone: str(pick(row, "Phone", "Mobile")) || null, email: email || null,
        paymentTermsDays: terms != null ? Math.max(0, Math.round(terms)) : 0,
      });
      return { row: i + 2, ok: true, action: match ? "update" : "create", existingId: match?.id, label: name, data };
    } catch (e) {
      return { row: i + 2, ok: false, error: e.message, label: str(pick(row, "Name")) };
    }
  });
}

async function writeParties(req, checked) {
  const cid = req.companyId;
  return prisma.$transaction(async (tx) => {
    let created = 0, updated = 0;
    for (const r of checked) {
      if (r.existingId) {
        const { code: _c, ...rest } = r.data;
        await tx.party.update({ where: { id: r.existingId }, data: rest });
        updated++;
      } else {
        const seriesKey = r.data.isSupplier && !r.data.isCustomer ? "SUPPLIER" : "CUSTOMER";
        const code = r.data.code || await nextMasterNumber(tx, { companyId: cid, seriesKey });
        await tx.party.create({ data: { ...r.data, code, companyId: cid } });
        created++;
      }
    }
    return { created, updated };
  }, TX);
}

async function stockRows(req, rows) {
  const cid = req.companyId;
  const [products, warehouses] = await Promise.all([
    prisma.product.findMany({ where: { companyId: cid, deletedAt: null }, select: { id: true, sku: true, name: true, type: true, purchasePrice: true } }),
    prisma.warehouse.findMany({ where: { companyId: cid } }),
  ]);
  const def = warehouses.find((w) => w.isDefault) || warehouses[0];
  return rows.map((row, i) => {
    try {
      const sku = low(pick(row, "SKU", "Item code", "Code"));
      const pname = low(pick(row, "Product name", "Name", "Item name"));
      const product = (sku && products.find((p) => p.sku.toLowerCase() === sku)) || (!sku && pname && products.find((p) => p.name.toLowerCase() === pname));
      if (!product) throw new Error(`Product ${sku || pname || "(blank)"} not found`);
      if (product.type === "SERVICE") throw new Error(`${product.name} is a service — it carries no stock`);
      const wRaw = low(pick(row, "Warehouse", "Godown", "Location"));
      const wh = wRaw ? warehouses.find((w) => w.code.toLowerCase() === wRaw || w.name.toLowerCase() === wRaw) : def;
      if (!wh) throw new Error(`Warehouse "${pick(row, "Warehouse")}" not found`);
      const qty = num(pick(row, "Quantity", "Qty", "Opening qty", "Stock"), { required: true, label: "Quantity" });
      if (qty === 0) throw new Error("Quantity cannot be zero");
      return { row: i + 2, ok: true, action: "add stock", label: `${product.name} → ${wh.name}`, data: { productId: product.id, warehouseId: wh.id, qty, unitCost: Number(product.purchasePrice) } };
    } catch (e) {
      return { row: i + 2, ok: false, error: e.message, label: str(pick(row, "SKU", "Product name")) };
    }
  });
}

async function writeStock(req, checked) {
  const cid = req.companyId;
  const byWh = new Map();
  for (const r of checked) {
    if (!byWh.has(r.data.warehouseId)) byWh.set(r.data.warehouseId, []);
    byWh.get(r.data.warehouseId).push(r.data);
  }
  return prisma.$transaction(async (tx) => {
    const numbers = [];
    for (const [warehouseId, lines] of byWh) {
      const number = await nextDocumentNumber(tx, { companyId: cid, docType: DOC_TYPES.STOCK_ADJUSTMENT });
      const adj = await tx.stockAdjustment.create({
        data: {
          companyId: cid, warehouseId, number, date: new Date(new Date().toISOString().slice(0, 10)), status: "CONFIRMED",
          reason: "Opening stock (Excel import)",
          lines: { create: lines.map((l) => ({ productId: l.productId, qtyDelta: l.qty })) },
        },
      });
      for (const l of lines) {
        await applyStockMove(tx, { companyId: cid, warehouseId, productId: l.productId, qtyDelta: l.qty, txnType: "ADJUST", refType: "STOCK_ADJUSTMENT", refId: adj.id, unitCost: l.unitCost, note: "Opening stock import" });
      }
      numbers.push(number);
    }
    return { created: checked.length, adjustments: numbers };
  }, TX);
}

const KINDS = {
  products: { perm: "inventory.manage", check: productRows, write: writeProducts },
  parties: { perm: null, check: partyRows, write: writeParties },
  "opening-stock": { perm: "inventory.stock.adjust", check: stockRows, write: writeStock },
};

function partyPermission(req, _res, next) {
  const ok = req.roleName === "Admin" || ["sales.manage", "purchase.manage"].some((p) => req.permissions?.includes(p));
  next(ok ? undefined : new AppError(403, "FORBIDDEN", "You do not have permission for this action"));
}

export function importRoutes(router) {
  router.get("/import/templates", ...scoped, (_req, res) => res.json({ data: IMPORT_TEMPLATES }));

  for (const [kind, def] of Object.entries(KINDS)) {
    router.post(`/import/${kind}`, ...scoped, def.perm ? requirePermission(def.perm) : partyPermission, asyncHandler(async (req, res) => {
      req.body = bodySchema.parse(req.body);
      const checked = await def.check(req, req.body.rows);
      const errors = checked.filter((r) => !r.ok);
      const preview = checked.map((r) => ({ row: r.row, ok: r.ok, error: r.error, action: r.action, label: r.label }));
      if (req.body.dryRun || errors.length) {
        return res.json({ data: { dryRun: true, total: checked.length, valid: checked.length - errors.length, errors: errors.length, rows: preview } });
      }
      const result = await def.write(req, checked);
      res.json({ data: { dryRun: false, total: checked.length, ...result, rows: preview } });
    }));
  }
}
