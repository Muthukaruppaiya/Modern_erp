import { z } from "zod";
import { DOC_TYPES } from "@erp/shared";
import { documentModule } from "../documents/documents.service.js";
import { dateString } from "../../lib/guards.js";
import { lineSchema, mountDoc, mountPayments, taxHeaderFields, tcsOn } from "../documents/documents.routes.js";
import { assertOwned } from "../../lib/guards.js";

const headerSchema = z.object({
  partyId: z.string().uuid(),
  warehouseId: z.string().uuid().optional(),
  date: dateString,
  notes: z.string().optional(),
  extra: z.record(z.string(), z.any()).optional(),
  quotationId: z.string().uuid().optional(),
  salesOrderId: z.string().uuid().optional(),
  validUntil: dateString.optional(),
  ...taxHeaderFields,
  lines: z.array(lineSchema).min(1),
});

/** Sales invoice: TCS collected (e.g. s.206C(1) scrap) and cost centre. */
async function salesTaxHook(db, { req, body, totals }) {
  if (body.costCentreId) await assertOwned(db, "costCentre", body.costCentreId, req.companyId, "Cost centre");
  const tcsAmount = tcsOn(totals, body.tcsRate);
  totals.grandTotal = Math.round((Number(totals.grandTotal) + tcsAmount) * 100) / 100;
  return { grandTotal: totals.grandTotal, tcsRate: body.tcsRate || 0, tcsAmount, costCentreId: body.costCentreId || null };
}

export function salesRoutes(router) {
  const common = { permissionView: "sales.view", permissionManage: "sales.manage" };
  const qt = documentModule({ ...common, model: "quotation", docType: DOC_TYPES.QUOTATION, extraFields: ["validUntil"], include: { lines: true, party: true, orders: { select: { id: true, number: true, status: true } } } });
  const so = documentModule({ ...common, model: "salesOrder", docType: DOC_TYPES.SALES_ORDER, extraFields: ["warehouseId", "quotationId"] });
  const sinv = documentModule({
    ...common,
    model: "salesInvoice",
    docType: DOC_TYPES.SALES_INVOICE,
    extraFields: ["warehouseId", "salesOrderId"],
    lineExtras: ["batchNo", "serialNos"],
    headerHook: salesTaxHook,
    stockOnConfirm: { sign: -1, txnType: "SALE" },
    paymentModel: { model: "customerPayment", invoiceModel: "salesInvoice", docType: DOC_TYPES.CUSTOMER_PAYMENT },
  });
  const sret = documentModule({
    ...common,
    model: "salesReturn",
    docType: DOC_TYPES.SALES_RETURN,
    extraFields: ["warehouseId"],
    lineExtras: ["batchNo", "serialNos"],
    // Goods coming back are valued at current stock cost (not the selling price).
    stockOnConfirm: { sign: 1, txnType: "SALE_RETURN", options: { costFromStock: true } },
  });

  mountDoc(router, "/sales/quotations", qt, headerSchema);
  mountDoc(router, "/sales/orders", so, headerSchema);
  mountDoc(router, "/sales/invoices", sinv, headerSchema);
  mountDoc(router, "/sales/returns", sret, headerSchema);
  mountPayments(router, "/sales/payments", "customerPayment", sinv, "sales");
}
