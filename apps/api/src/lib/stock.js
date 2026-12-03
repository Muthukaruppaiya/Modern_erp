import { DOC_TYPES } from "@erp/shared";
import { AppError } from "./errors.js";
import { nextDocumentNumber } from "./numbering.js";

/**
 * Stock engine.
 *
 * Every receipt creates one or more LOTS (a FIFO layer; carries batch / serial / expiry / QC status and its cost).
 * Every issue consumes lots: chosen batch/serial first, then earliest-expiry-first (products with expiry) or
 * first-in-first-out. Each movement writes:
 *   - warehouse_stock  (balance, atomic increment)        - stock_ledger (qty AND value of the movement)
 *   - stock_lot_moves  (which lots moved, for exact reversal and batch traceability)
 *
 * Valuation (company setting inventory.valuation): FIFO → issue value = Σ consumed lot costs;
 * AVERAGE → issue value = qty × weighted-average cost of the warehouse. Either way the ledger value column
 * sums to the stock value at any date.
 *
 * Reversals: a refType ending in "_CANCEL" undoes the lots of the original refType/refId exactly
 * (same batches back in, or the same received lots taken out).
 */

const r3 = (n) => Math.round(Number(n) * 1000) / 1000;
const r2 = (n) => Math.round(Number(n) * 100) / 100;
const r4 = (n) => Math.round(Number(n) * 10000) / 10000;
const ymd = (d) => new Date(d).toISOString().slice(0, 10);
const asDate = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(`${String(v).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new AppError(400, "INVALID", `Invalid date ${v}`);
  return new Date(`${d.toISOString().slice(0, 10)}T00:00:00Z`);
};

export function valuationMethod(company) {
  const v = company?.settings?.inventory?.valuation;
  return v === "AVERAGE" ? "AVERAGE" : "FIFO";
}

async function companyMethod(tx, companyId) {
  const c = await tx.company.findUnique({ where: { id: companyId }, select: { settings: true } });
  return valuationMethod(c);
}

function autoSerials(product, qty, refNo) {
  const n = Math.round(qty);
  if (Math.abs(n - qty) > 0.0005) throw new AppError(400, "INVALID", `${product.name} is serial-tracked — quantity must be a whole number`);
  const stamp = `${Date.now().toString(36).toUpperCase()}`;
  return Array.from({ length: n }, (_, i) => `${product.sku}-${refNo || stamp}-${String(i + 1).padStart(3, "0")}`);
}

/** Current weighted-average cost of a product in a warehouse (falls back to purchase price). */
async function currentCost(tx, { productId, warehouseId, fallback }) {
  const ws = await tx.warehouseStock.findUnique({ where: { warehouseId_productId: { warehouseId, productId } } });
  if (ws && Number(ws.avgCost) > 0) return Number(ws.avgCost);
  return Number(fallback || 0);
}

async function refreshAvgCost(tx, { warehouseId, productId, method, inboundValue, inboundQty, before }) {
  let avg;
  if (method === "FIFO") {
    const [row] = await tx.$queryRaw`
      SELECT COALESCE(SUM(qty_on_hand * unit_cost), 0)::float AS v, COALESCE(SUM(qty_on_hand), 0)::float AS q
      FROM stock_lots WHERE warehouse_id = ${warehouseId} AND product_id = ${productId} AND qty_on_hand > 0`;
    avg = row.q > 0 ? row.v / row.q : null;
  } else if (inboundQty) {
    const oldQ = Math.max(0, Number(before.qty));
    const q = oldQ + inboundQty;
    avg = q > 0 ? (oldQ * Number(before.avg) + inboundValue) / q : null;
  }
  if (avg != null) {
    await tx.warehouseStock.update({ where: { warehouseId_productId: { warehouseId, productId } }, data: { avgCost: r4(avg) } });
  }
}

/** Explains why an issue could not be covered (QC hold, expiry, rejection) instead of a bare "insufficient". */
async function shortfallError(tx, { product, warehouseId, need, got, date }) {
  const lots = await tx.stockLot.findMany({ where: { productId: product.id, warehouseId, qtyOnHand: { gt: 0 } } });
  const sum = (f) => r3(lots.filter(f).reduce((s, l) => s + Number(l.qtyOnHand), 0));
  const pending = sum((l) => l.qcStatus === "PENDING");
  const rejected = sum((l) => l.qcStatus === "REJECTED");
  const expired = sum((l) => l.qcStatus === "ACCEPTED" && l.expiryDate && l.expiryDate < date);
  const why = [pending && `${pending} under QC`, rejected && `${rejected} QC-rejected`, expired && `${expired} expired`].filter(Boolean).join(", ");
  return new AppError(400, "INSUFFICIENT_STOCK",
    `Insufficient stock for ${product.name}: need ${r3(need)}, usable ${r3(got)}${why ? ` (${why})` : ""}`);
}

/**
 * Posts one stock movement. Options:
 *  inbound  (qtyDelta > 0): unitCost, batchNo, mfgDate, expiryDate, serialNos, costFromStock, strict (GRN: demand
 *           expiry / serials), qc: { sourceType, sourceId, sourceNumber, partyId } → QC hold + inspection when the
 *           product needs QC.
 *  outbound (qtyDelta < 0): batchNo / serialNos / lotId to pick, allowRejected (returns / scrap first use
 *           rejected stock), allowExpired, allowPending, date (expiry check; default today).
 * Returns { value, unitCost, lots: [{ lotId, batchNo, serialNo, expiryDate, qty, unitCost }] } (value is unsigned).
 */
export async function applyStockMove(tx, opts) {
  const {
    companyId, warehouseId, productId, txnType, refType, refId, note,
  } = opts;
  const delta = r3(opts.qtyDelta);
  if (!delta) return null;
  const product = await tx.product.findFirst({
    where: { id: productId, companyId },
    select: { id: true, type: true, name: true, sku: true, trackingMode: true, hasExpiry: true, shelfLifeDays: true, qcRequired: true, qcParams: true, qcTemplateId: true, purchasePrice: true },
  });
  if (!product) throw new AppError(400, "INVALID", "Product not found");
  if (product.type === "SERVICE") return null;

  const method = await companyMethod(tx, companyId);
  const before = await tx.warehouseStock.findUnique({ where: { warehouseId_productId: { warehouseId, productId } } });
  const beforeState = { qty: before ? Number(before.qtyOnHand) : 0, avg: before ? Number(before.avgCost) : 0 };
  const isReversal = refType.endsWith("_CANCEL");
  const baseRef = isReversal ? refType.slice(0, -"_CANCEL".length) : null;
  const touched = [];
  let value = 0;

  if (delta > 0) {
    // ------------------------------------------------------------- inbound
    if (isReversal) {
      // Undo an issue: put the same quantities back into the same lots, at the original value.
      const moves = await tx.stockLotMove.findMany({
        where: { companyId, refType: baseRef, refId, qtyDelta: { lt: 0 }, lot: { productId, warehouseId } },
        include: { lot: true },
        orderBy: { createdAt: "asc" },
      });
      let left = delta;
      for (const m of moves) {
        if (left <= 0) break;
        const take = Math.min(left, -Number(m.qtyDelta));
        await tx.stockLot.update({ where: { id: m.lotId }, data: { qtyOnHand: { increment: take } } });
        await tx.stockLotMove.create({ data: { companyId, lotId: m.lotId, qtyDelta: take, unitCost: m.unitCost, refType, refId } });
        value += take * Number(m.unitCost);
        touched.push({ lotId: m.lotId, batchNo: m.lot.batchNo, serialNo: m.lot.serialNo, expiryDate: m.lot.expiryDate, qty: take, unitCost: Number(m.unitCost) });
        left = r3(left - take);
      }
      if (left > 0) {
        // Older movements (before lots existed): put the rest back as a plain lot at current cost.
        const cost = await currentCost(tx, { productId, warehouseId, fallback: product.purchasePrice });
        const lot = await tx.stockLot.create({ data: { companyId, productId, warehouseId, unitCost: cost, qtyIn: left, qtyOnHand: left, sourceType: refType, sourceId: refId } });
        await tx.stockLotMove.create({ data: { companyId, lotId: lot.id, qtyDelta: left, unitCost: cost, refType, refId } });
        value += left * cost;
        touched.push({ lotId: lot.id, qty: left, unitCost: cost });
      }
    } else {
      const cost = opts.costFromStock
        ? await currentCost(tx, { productId, warehouseId, fallback: product.purchasePrice })
        : Number(opts.unitCost || 0);
      const mode = product.trackingMode;
      let batchNo = opts.batchNo ? String(opts.batchNo).trim() : null;
      let mfgDate = asDate(opts.mfgDate);
      let expiryDate = asDate(opts.expiryDate);
      if (mode === "BATCH" && !batchNo) batchNo = `AUTO-${ymd(new Date()).replace(/-/g, "").slice(2)}`;
      if (batchNo && (!expiryDate || !mfgDate)) {
        // A batch seen before (e.g. a sales return) keeps its dates.
        const known = await tx.stockLot.findFirst({ where: { companyId, productId, batchNo }, orderBy: { receivedAt: "desc" } });
        if (known) { expiryDate ||= known.expiryDate; mfgDate ||= known.mfgDate; }
      }
      if (!expiryDate && product.hasExpiry && product.shelfLifeDays) {
        const base = mfgDate || asDate(ymd(new Date()));
        expiryDate = new Date(base.getTime() + product.shelfLifeDays * 86400000);
      }
      if (opts.strict && product.hasExpiry && !expiryDate) {
        throw new AppError(400, "INVALID", `${product.name} needs an expiry date (or set its shelf life)`);
      }
      // QC hold when the product needs QC or a QC form is mapped (on the PO line or the product).
      const qcTemplateId = opts.qc ? (opts.qc.templateId || product.qcTemplateId || null) : null;
      const qcHold = Boolean(opts.qc && (product.qcRequired || qcTemplateId));
      const qcStatus = qcHold ? "PENDING" : "ACCEPTED";

      const specs = [];
      if (mode === "SERIAL") {
        let serials = (opts.serialNos || []).map((x) => String(x).trim()).filter(Boolean);
        if (!serials.length) {
          if (opts.strict) throw new AppError(400, "INVALID", `Enter ${delta} serial number(s) for ${product.name}`);
          serials = autoSerials(product, delta, opts.refNumber);
        }
        if (serials.length !== Math.round(delta) || Math.abs(Math.round(delta) - delta) > 0.0005) {
          throw new AppError(400, "INVALID", `${product.name}: ${serials.length} serial number(s) given for quantity ${delta}`);
        }
        if (new Set(serials).size !== serials.length) throw new AppError(400, "INVALID", `${product.name}: duplicate serial numbers`);
        for (const sn of serials) specs.push({ serialNo: sn, qty: 1 });
      } else {
        specs.push({ serialNo: null, qty: delta });
      }

      for (const sp of specs) {
        let lot;
        if (sp.serialNo) {
          const existing = await tx.stockLot.findFirst({ where: { companyId, productId, serialNo: sp.serialNo } });
          if (existing && Number(existing.qtyOnHand) > 0) {
            throw new AppError(400, "DUPLICATE", `Serial ${sp.serialNo} of ${product.name} is already in stock`);
          }
          if (existing) {
            lot = await tx.stockLot.update({
              where: { id: existing.id },
              data: { warehouseId, binId: opts.binId || null, qtyOnHand: 1, qtyIn: { increment: 1 }, unitCost: cost, qcStatus, batchNo: batchNo || existing.batchNo, sourceType: refType, sourceId: refId, receivedAt: new Date() },
            });
          }
        }
        if (!lot) {
          lot = await tx.stockLot.create({
            data: { companyId, productId, warehouseId, binId: opts.binId || null, batchNo, serialNo: sp.serialNo, mfgDate, expiryDate, unitCost: cost, qtyIn: sp.qty, qtyOnHand: sp.qty, qcStatus, sourceType: refType, sourceId: refId },
          });
        }
        await tx.stockLotMove.create({ data: { companyId, lotId: lot.id, qtyDelta: sp.qty, unitCost: cost, refType, refId } });
        value += sp.qty * cost;
        touched.push({ lotId: lot.id, batchNo: lot.batchNo, serialNo: lot.serialNo, expiryDate: lot.expiryDate, mfgDate: lot.mfgDate, binId: lot.binId, qty: sp.qty, unitCost: cost });
      }

      if (qcHold) {
        // One inspection per receipt line (serials of the line share it).
        const number = await nextDocumentNumber(tx, { companyId, docType: DOC_TYPES.QC_INSPECTION });
        let params = Array.isArray(product.qcParams) ? product.qcParams.map((p) => ({ name: p.name, spec: p.spec || "", result: "", pass: null })) : [];
        let template = null;
        if (qcTemplateId) {
          template = await tx.qcTemplate.findFirst({ where: { id: qcTemplateId, companyId }, include: { params: { orderBy: { seq: "asc" } } } });
          // Snapshot the form's rules so later edits to the template do not change this inspection.
          if (template) params = template.params.map((p) => ({
            id: p.id, name: p.name, unit: p.unit, kind: p.kind, spec: p.spec, mandatory: p.mandatory,
            minValue: p.minValue == null ? null : Number(p.minValue), maxValue: p.maxValue == null ? null : Number(p.maxValue),
            rejectBelow: p.rejectBelow == null ? null : Number(p.rejectBelow), rejectAbove: p.rejectAbove == null ? null : Number(p.rejectAbove),
            deductMethod: p.deductMethod, deductFactor: Number(p.deductFactor),
          }));
        }
        await tx.qcInspection.create({
          data: {
            companyId, number, sourceType: opts.qc.sourceType, sourceId: opts.qc.sourceId, sourceNumber: opts.qc.sourceNumber || null,
            partyId: opts.qc.partyId || null, productId, warehouseId,
            lotId: touched.length === 1 ? touched[0].lotId : null, batchNo, qty: delta, params,
            templateId: template?.id || null, templateName: template?.name || null, unitRate: Number(opts.qc.unitRate ?? cost) || 0,
          },
        });
      }
    }
  } else {
    // ------------------------------------------------------------- outbound
    const need = -delta;
    const date = asDate(opts.date) || asDate(ymd(new Date()));
    const takes = [];
    let left = need;
    const taken = new Map(); // lotId → qty already taken in this movement (a lot can be reached twice)
    const takeFrom = (lot, qty) => {
      const q = r3(Math.min(qty, Number(lot.qtyOnHand) - (taken.get(lot.id) || 0)));
      if (q <= 0) return 0;
      taken.set(lot.id, r3((taken.get(lot.id) || 0) + q));
      const ex = takes.find((t) => t.lot.id === lot.id);
      if (ex) ex.qty = r3(ex.qty + q);
      else takes.push({ lot, qty: q });
      return q;
    };

    if (isReversal) {
      // Undo a receipt: take the same lots back out first.
      const moves = await tx.stockLotMove.findMany({
        where: { companyId, refType: baseRef, refId, qtyDelta: { gt: 0 }, lot: { productId, warehouseId } },
        include: { lot: true },
        orderBy: { createdAt: "asc" },
      });
      for (const m of moves) {
        if (left <= 0) break;
        left = r3(left - takeFrom(m.lot, Math.min(left, Number(m.qtyDelta))));
      }
    }

    if (left > 0) {
      const statuses = ["ACCEPTED", ...(opts.allowRejected ? ["REJECTED"] : []), ...(opts.allowPending ? ["PENDING"] : [])];
      const candidates = await tx.stockLot.findMany({
        where: { companyId, productId, warehouseId, qtyOnHand: { gt: 0 }, qcStatus: { in: statuses } },
        orderBy: [{ receivedAt: "asc" }],
      });
      const usable = candidates.filter((l) => opts.allowExpired || !l.expiryDate || l.expiryDate >= date);
      const pickSerials = (opts.serialNos || []).map((x) => String(x).trim()).filter(Boolean);
      if (pickSerials.length) {
        for (const sn of pickSerials) {
          const lot = usable.find((l) => l.serialNo === sn);
          if (!lot) throw new AppError(400, "INVALID", `Serial ${sn} of ${product.name} is not available in this warehouse`);
          left = r3(left - takeFrom(lot, 1));
        }
      }
      if (opts.lotId && left > 0) {
        const lot = candidates.find((l) => l.id === opts.lotId);
        if (!lot) throw new AppError(400, "INVALID", `Chosen lot of ${product.name} is not available`);
        left = r3(left - takeFrom(lot, left));
      }
      if (opts.batchNo && left > 0) {
        // Within the batch, rejected units leave first on returns / scrap.
        const inBatch = usable.filter((l) => l.batchNo === opts.batchNo)
          .sort((x, y) => (opts.allowRejected ? (y.qcStatus === "REJECTED") - (x.qcStatus === "REJECTED") : 0));
        if (!inBatch.length) throw new AppError(400, "INVALID", `Batch ${opts.batchNo} of ${product.name} is not available (missing, expired or under QC)`);
        for (const l of inBatch) { if (left <= 0) break; left = r3(left - takeFrom(l, left)); }
        if (left > 0) throw new AppError(400, "INSUFFICIENT_STOCK", `Batch ${opts.batchNo} of ${product.name} has only ${r3(need - left)} available`);
      }
      if (left > 0) {
        // Rejected stock goes out first on returns / scrap, then the chosen bin, then FEFO (expiry products) or FIFO.
        const order = [...usable].sort((a, b) => {
          if (opts.binId && (a.binId === opts.binId) !== (b.binId === opts.binId)) return a.binId === opts.binId ? -1 : 1;
          if (opts.allowRejected && (a.qcStatus === "REJECTED") !== (b.qcStatus === "REJECTED")) return a.qcStatus === "REJECTED" ? -1 : 1;
          if (product.hasExpiry) {
            const ea = a.expiryDate ? a.expiryDate.getTime() : Infinity;
            const eb = b.expiryDate ? b.expiryDate.getTime() : Infinity;
            if (ea !== eb) return ea - eb;
          }
          return a.receivedAt - b.receivedAt;
        });
        for (const l of order) { if (left <= 0) break; left = r3(left - takeFrom(l, left)); }
      }
    }
    if (left > 0.0005) throw await shortfallError(tx, { product, warehouseId, need, got: need - left, date });

    const avg = method === "AVERAGE" ? await currentCost(tx, { productId, warehouseId, fallback: product.purchasePrice }) : null;
    let reversalUnit = null;
    if (isReversal) {
      // Value a receipt reversal at what the receipt added.
      const orig = await tx.stockLedger.aggregate({ where: { companyId, refType: baseRef, refId, productId, warehouseId }, _sum: { value: true, qtyDelta: true } });
      if (Number(orig._sum.qtyDelta) > 0) reversalUnit = Number(orig._sum.value) / Number(orig._sum.qtyDelta);
    }
    for (const t of takes) {
      const unit = reversalUnit ?? (method === "AVERAGE" ? avg : Number(t.lot.unitCost));
      await tx.stockLot.update({ where: { id: t.lot.id }, data: { qtyOnHand: { decrement: t.qty } } });
      await tx.stockLotMove.create({ data: { companyId, lotId: t.lot.id, qtyDelta: -t.qty, unitCost: unit, refType, refId } });
      value += t.qty * unit;
      touched.push({ lotId: t.lot.id, batchNo: t.lot.batchNo, serialNo: t.lot.serialNo, expiryDate: t.lot.expiryDate, mfgDate: t.lot.mfgDate, binId: t.lot.binId, qty: t.qty, unitCost: unit, qcStatus: t.lot.qcStatus });
    }
  }

  value = r2(value);
  const stock = await tx.warehouseStock.upsert({
    where: { warehouseId_productId: { warehouseId, productId } },
    create: { warehouseId, productId, qtyOnHand: delta, avgCost: delta > 0 && delta ? r4(value / delta) : 0 },
    update: { qtyOnHand: { increment: delta } },
  });
  if (Number(stock.qtyOnHand) < -0.0005) {
    throw new AppError(400, "INSUFFICIENT_STOCK", `Insufficient stock for ${product.name} (short by ${Math.abs(Number(stock.qtyOnHand))})`);
  }
  await refreshAvgCost(tx, { warehouseId, productId, method, inboundValue: delta > 0 ? value : 0, inboundQty: delta > 0 ? delta : 0, before: beforeState });

  const unitCost = Math.abs(delta) ? r2(value / Math.abs(delta)) : 0;
  await tx.stockLedger.create({
    data: { companyId, warehouseId, productId, txnType, qtyDelta: delta, unitCost, value: delta > 0 ? value : -value, refType, refId, note },
  });
  return { value, unitCost, lots: touched, stock };
}

/** Batch / serial summary of what a document moved, keyed by productId (for printing and detail pages). */
export async function lotsForRef(db, { companyId, refType, refId }) {
  const moves = await db.stockLotMove.findMany({ where: { companyId, refType, refId }, include: { lot: true }, orderBy: { createdAt: "asc" } });
  const out = {};
  for (const m of moves) {
    const k = m.lot.productId;
    (out[k] ||= []);
    const key = m.lot.serialNo || m.lot.batchNo || "";
    const ex = out[k].find((x) => (x.serialNo || x.batchNo || "") === key && !m.lot.serialNo);
    if (ex) ex.qty = r3(ex.qty + Math.abs(Number(m.qtyDelta)));
    else out[k].push({ batchNo: m.lot.batchNo, serialNo: m.lot.serialNo, expiryDate: m.lot.expiryDate, mfgDate: m.lot.mfgDate, qty: Math.abs(Number(m.qtyDelta)) });
  }
  return out;
}
