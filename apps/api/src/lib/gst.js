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
  const grandTotal = Math.round((subtotal + cgst + sgst + igst) * 100) / 100;
  return {
    lines: computed,
    totals: {
      subtotal: Math.round(subtotal * 100) / 100,
      cgst: Math.round(cgst * 100) / 100,
      sgst: Math.round(sgst * 100) / 100,
      igst: Math.round(igst * 100) / 100,
      grandTotal,
    },
  };
}
