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
