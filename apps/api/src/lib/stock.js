import { AppError } from "./errors.js";

export async function applyStockMove(tx, {
  companyId,
  warehouseId,
  productId,
  qtyDelta,
  txnType,
  refType,
  refId,
  unitCost = 0,
  note,
}) {
  const delta = Number(qtyDelta);
  const stock = await tx.warehouseStock.findUnique({
    where: { warehouseId_productId: { warehouseId, productId } },
  });
  const current = stock ? Number(stock.qtyOnHand) : 0;
  const next = Math.round((current + delta) * 1000) / 1000;
  if (next < 0) {
    throw new AppError(400, "INSUFFICIENT_STOCK", "Insufficient stock for this transaction");
  }
  if (stock) {
    await tx.warehouseStock.update({
      where: { id: stock.id },
      data: { qtyOnHand: next },
    });
  } else {
    await tx.warehouseStock.create({
      data: { warehouseId, productId, qtyOnHand: next },
    });
  }
  await tx.stockLedger.create({
    data: {
      companyId,
      warehouseId,
      productId,
      txnType,
      qtyDelta: delta,
      unitCost,
      refType,
      refId,
      note,
    },
  });
}
