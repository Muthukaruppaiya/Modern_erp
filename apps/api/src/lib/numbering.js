import { DOC_TYPES, MASTER_SERIES } from "@erp/shared";
import { prisma } from "./prisma.js";
import { AppError } from "./errors.js";

export async function nextDocumentNumber(tx, { companyId, docType, prefix }) {
  const fy = await tx.financialYear.findFirst({
    where: { companyId, isCurrent: true },
  });
  if (!fy) {
    throw new AppError(400, "NO_FY", "Set a current financial year before creating documents");
  }
  // Atomic: upsert + increment takes a row lock, so concurrent saves never get the same number.
  const where = {
    companyId_financialYearId_docType: { companyId, financialYearId: fy.id, docType },
  };
  const series = await tx.documentSeries.upsert({
    where,
    create: {
      companyId,
      financialYearId: fy.id,
      docType,
      prefix: prefix || defaultPrefix(docType, fy.code),
      nextNumber: 2,
      padding: 4,
    },
    update: { nextNumber: { increment: 1 } },
  });
  const n = series.nextNumber - 1;
  const num = String(n).padStart(series.padding, "0");
  return `${series.prefix}-${num}`;
}

export async function nextMasterNumber(tx, { companyId, seriesKey }) {
  const def = MASTER_SERIES[seriesKey] || { prefix: seriesKey, padding: 4 };
  const series = await tx.masterSeries.upsert({
    where: { companyId_seriesKey: { companyId, seriesKey } },
    create: { companyId, seriesKey, prefix: def.prefix, nextNumber: 2, padding: def.padding },
    update: { nextNumber: { increment: 1 } },
  });
  const n = series.nextNumber - 1;
  return `${series.prefix}-${String(n).padStart(series.padding, "0")}`;
}

export async function ensureNumbering(companyId) {
  const fy = await prisma.financialYear.findFirst({ where: { companyId, isCurrent: true } });
  const masters = [];
  for (const def of Object.values(MASTER_SERIES)) {
    let row = await prisma.masterSeries.findUnique({
      where: { companyId_seriesKey: { companyId, seriesKey: def.key } },
    });
    if (!row) {
      row = await prisma.masterSeries.create({
        data: { companyId, seriesKey: def.key, prefix: def.prefix, padding: def.padding, nextNumber: 1 },
      });
    }
    masters.push({ ...row, label: def.label });
  }
  const documents = [];
  if (fy) {
    for (const docType of Object.values(DOC_TYPES)) {
      let row = await prisma.documentSeries.findUnique({
        where: { companyId_financialYearId_docType: { companyId, financialYearId: fy.id, docType } },
      });
      if (!row) {
        row = await prisma.documentSeries.create({
          data: {
            companyId,
            financialYearId: fy.id,
            docType,
            prefix: defaultPrefix(docType, fy.code),
            padding: 4,
            nextNumber: 1,
          },
        });
      }
      documents.push(row);
    }
  }
  return { masters, documents, financialYear: fy };
}

export function defaultPrefix(docType, fyCode) {
  const map = {
    PURCHASE_ORDER: "PO",
    GRN: "GRN",
    PURCHASE_INVOICE: "PINV",
    PURCHASE_RETURN: "PRT",
    QUOTATION: "QT",
    SALES_ORDER: "SO",
    SALES_INVOICE: "SINV",
    SALES_RETURN: "SRT",
    STOCK_ADJUSTMENT: "ADJ",
    STOCK_TRANSFER: "TRN",
    SUPPLIER_PAYMENT: "SPAY",
    CUSTOMER_PAYMENT: "RPAY",
    JOURNAL: "JV",
    GATE_ENTRY: "GE",
    WEIGH_SLIP: "WB",
    QC_INSPECTION: "QC",
    PURCHASE_REQUEST: "PR",
    RFQ: "RFQ",
  };
  return `${map[docType] || "DOC"}/${fyCode}`;
}
