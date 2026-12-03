import { z } from "zod";
import { AppError } from "./errors.js";

/** Throws 400 unless every id exists in `model` and belongs to the company. */
export async function assertOwned(db, model, ids, companyId, label) {
  const list = [...new Set((Array.isArray(ids) ? ids : [ids]).filter(Boolean))];
  if (!list.length) return [];
  const rows = await db[model].findMany({ where: { id: { in: list }, companyId } });
  if (rows.length !== list.length) {
    throw new AppError(400, "INVALID", `${label} not found in this company`);
  }
  return rows;
}

export const dateString = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Invalid date");

/** Bins (storage locations) must exist, be active and belong to the given warehouse. */
export async function assertBins(db, binIds, warehouseId, companyId) {
  const ids = [...new Set((binIds || []).filter(Boolean))];
  if (!ids.length) return;
  const bins = await db.storageBin.findMany({ where: { id: { in: ids }, companyId, warehouseId, isActive: true } });
  if (bins.length !== ids.length) throw new AppError(400, "INVALID", "Bin / rack location not found in this warehouse");
}
