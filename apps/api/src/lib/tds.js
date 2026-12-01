import { AppError } from "./errors.js";

/**
 * TDS sections seeded per company. Rates and limits follow the Income-tax Act as amended by Finance Act 2025
 * (FY 2025-26). They are editable under Finance › TDS sections — verify with your tax adviser before filing.
 *   rateIndividual: individuals / HUF (PAN 4th letter P or H); rateOther: firms, companies, others;
 *   rateNoPan: section 206AA; thresholdSingle / thresholdAnnual: per bill and per FY per party;
 *   onExcess: deduct only on the part above the annual limit (194Q).
 */
export const DEFAULT_TDS_SECTIONS = [
  { code: "194C", name: "Payment to contractors / job work", rateIndividual: 1, rateOther: 2, rateNoPan: 20, thresholdSingle: 30000, thresholdAnnual: 100000 },
  { code: "194J(a)", name: "Fees for technical services", rateIndividual: 2, rateOther: 2, rateNoPan: 20, thresholdSingle: 0, thresholdAnnual: 50000 },
  { code: "194J(b)", name: "Professional fees", rateIndividual: 10, rateOther: 10, rateNoPan: 20, thresholdSingle: 0, thresholdAnnual: 50000 },
  { code: "194H", name: "Commission or brokerage", rateIndividual: 2, rateOther: 2, rateNoPan: 20, thresholdSingle: 0, thresholdAnnual: 20000 },
  { code: "194I(a)", name: "Rent — plant & machinery", rateIndividual: 2, rateOther: 2, rateNoPan: 20, thresholdSingle: 50000, thresholdAnnual: 0 },
  { code: "194I(b)", name: "Rent — land, building, furniture", rateIndividual: 10, rateOther: 10, rateNoPan: 20, thresholdSingle: 50000, thresholdAnnual: 0 },
  { code: "194A", name: "Interest (other than securities)", rateIndividual: 10, rateOther: 10, rateNoPan: 20, thresholdSingle: 0, thresholdAnnual: 10000 },
  { code: "194Q", name: "Purchase of goods (buyer turnover > ₹10 Cr)", rateIndividual: 0.1, rateOther: 0.1, rateNoPan: 5, thresholdSingle: 0, thresholdAnnual: 5000000, onExcess: true },
];

export async function ensureTdsSections(db, companyId) {
  const have = await db.tdsSection.count({ where: { companyId } });
  if (have) return;
  await db.tdsSection.createMany({ data: DEFAULT_TDS_SECTIONS.map((s) => ({ ...s, companyId })), skipDuplicates: true });
}

/** Indian FY (Apr–Mar) containing a date. */
export function fyBounds(date) {
  const d = new Date(date);
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return { start: new Date(Date.UTC(y, 3, 1)), end: new Date(Date.UTC(y + 1, 2, 31)), code: `${y}-${String(y + 1).slice(2)}` };
}

const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;

/**
 * TDS on a purchase bill. Base = taxable value (GST excluded, per CBDT circular 23/2017).
 * Thresholds: deduct when this bill crosses the single-bill limit, or when the party's FY total for the
 * section (confirmed bills + this one) crosses the annual limit. 194Q deducts only on the excess.
 */
export async function computeTds(db, { companyId, party, sectionId, taxable, date, excludeId }) {
  if (!sectionId) return { tdsSectionId: null, tdsRate: 0, tdsAmount: 0 };
  const sec = await db.tdsSection.findFirst({ where: { id: sectionId, companyId, isActive: true } });
  if (!sec) throw new AppError(400, "INVALID", "TDS section not found");
  const pan = (party.pan || (party.gstin ? party.gstin.slice(2, 12) : "")).toUpperCase();
  const validPan = PAN_RE.test(pan);
  const individual = validPan && ["P", "H"].includes(pan[3]);
  const rate = !validPan ? Number(sec.rateNoPan) : individual ? Number(sec.rateIndividual) : Number(sec.rateOther);

  const { start, end } = fyBounds(date);
  const prior = await db.purchaseInvoice.aggregate({
    where: { companyId, partyId: party.id, tdsSectionId: sec.id, status: "CONFIRMED", date: { gte: start, lte: end }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    _sum: { subtotal: true },
  });
  const before = Number(prior._sum.subtotal || 0);
  const after = before + Number(taxable);
  const single = Number(sec.thresholdSingle);
  const annual = Number(sec.thresholdAnnual);

  let base = 0;
  if (sec.onExcess) {
    base = annual > 0 ? Math.max(0, after - Math.max(annual, before)) : Number(taxable);
  } else if ((single > 0 && Number(taxable) > single) || (annual > 0 && after > annual) || (!single && !annual)) {
    base = Number(taxable);
  }
  const tdsAmount = Math.round((base * rate) / 100); // TDS is rounded to the rupee (s. 288B)
  return { tdsSectionId: sec.id, tdsRate: rate, tdsAmount, base: Math.round(base * 100) / 100, pan: validPan ? pan : null, section: sec.code };
}
