import { gstSplit } from "@erp/shared";

export function computeLines(lines, fromState, toState) {
  let subtotal = 0;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  const computed = lines.map((line) => {
    const qty = Number(line.qty);
    const rate = Number(line.rate);
    const taxRate = Number(line.taxRate);
    const taxable = Math.round(qty * rate * 100) / 100;
    const split = gstSplit(fromState, toState, taxable, taxRate);
    const lineTotal = Math.round((taxable + split.cgst + split.sgst + split.igst) * 100) / 100;
    subtotal += taxable;
    cgst += split.cgst;
    sgst += split.sgst;
    igst += split.igst;
    return {
      productId: line.productId,
      hsnSac: line.hsnSac || null,
      qty,
      rate,
      taxRate,
      taxable,
      cgst: split.cgst,
      sgst: split.sgst,
      igst: split.igst,
      lineTotal,
    };
  });
  // Round each component first so grandTotal always equals the sum of the printed columns.
  const totals = {
    subtotal: r2(subtotal),
    cgst: r2(cgst),
    sgst: r2(sgst),
    igst: r2(igst),
  };
  totals.grandTotal = r2(totals.subtotal + totals.cgst + totals.sgst + totals.igst);
  return { lines: computed, totals };
}

function r2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
