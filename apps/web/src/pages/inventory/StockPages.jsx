import { localToday } from "@erp/shared";
import { useEffect, useState } from "react";
import { api } from "../../services/api/client.js";
import { Button, ErrorText, Field, PageHeader, Table } from "../../components/ui.jsx";

export function StockOnHandPage() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => { api("/inventory/stock").then((r) => setRows(r.data)).catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="Stock on hand" subtitle="Live warehouse balances. Ledger is append-only." />
      <ErrorText error={error} />
      <Table columns={[
        { key: "warehouse", label: "Warehouse", render: (r) => r.warehouse?.name },
        { key: "sku", label: "SKU", render: (r) => r.product?.sku },
        { key: "product", label: "Product", render: (r) => r.product?.name },
        { key: "qtyOnHand", label: "Qty" },
      ]} rows={rows} />
    </div>
  );
}

export function LowStockPage() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => { api("/inventory/stock/low").then((r) => setRows(r.data)).catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="Low stock" subtitle="Products at or below reorder level across warehouses." />
      <ErrorText error={error} />
      <Table columns={[
        { key: "sku", label: "SKU" },
        { key: "name", label: "Name" },
        { key: "qtyOnHand", label: "Qty on hand" },
        { key: "reorderLevel", label: "Reorder" },
      ]} rows={rows} />
    </div>
  );
}

const serialList = (t) => String(t || "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

/** Batch / expiry / serial inputs for a stock form, shown only for tracked products. */
function TrackFields({ product, inbound, form, setForm }) {
  if (!product || (product.trackingMode === "NONE" && !product.hasExpiry)) return null;
  const serial = product.trackingMode === "SERIAL";
  return (
    <div className="md:col-span-5 lot-box grid md:grid-cols-4 gap-3">
      {!serial && <Field label={inbound ? "Batch no. (blank = auto)" : "Batch to take (blank = FEFO/FIFO)"}><input value={form.batchNo || ""} onChange={(e) => setForm({ ...form, batchNo: e.target.value })} /></Field>}
      {inbound && !serial && <Field label="Mfg date"><input type="date" value={form.mfgDate || ""} onChange={(e) => setForm({ ...form, mfgDate: e.target.value })} /></Field>}
      {inbound && product.hasExpiry && <Field label="Expiry date"><input type="date" value={form.expiryDate || ""} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} /></Field>}
      {serial && <Field label={inbound ? "Serial numbers (one per line)" : "Serials to take (blank = oldest)"} className="md:col-span-4"><textarea rows={2} value={form.serialText || ""} onChange={(e) => setForm({ ...form, serialText: e.target.value })} /></Field>}
    </div>
  );
}
const trackBody = (f) => ({
  batchNo: f.batchNo || undefined, mfgDate: f.mfgDate || undefined, expiryDate: f.expiryDate || undefined,
  serialNos: serialList(f.serialText).length ? serialList(f.serialText) : undefined,
});

export function AdjustmentsPage() {
  const [rows, setRows] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [products, setProducts] = useState([]);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ warehouseId: "", productId: "", qtyDelta: 0, date: localToday(), reason: "" });
  async function load() {
    const [a, w, p] = await Promise.all([api("/inventory/adjustments"), api("/inventory/warehouses"), api("/inventory/products?pageSize=200")]);
    setRows(a.data); setWarehouses(w.data); setProducts(p.data);
    setForm((f) => ({ ...f, warehouseId: f.warehouseId || w.data[0]?.id, productId: f.productId || p.data[0]?.id }));
  }
  useEffect(() => { load().catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="Stock adjustments" subtitle="Positive quantity adds stock (valued at current average cost); negative removes it — expired and QC-rejected batches can be written off here." />
      <ErrorText error={error} />
      <form className="glass rounded-2xl p-4 mb-6 grid md:grid-cols-5 gap-3" onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api("/inventory/adjustments", { method: "POST", body: { warehouseId: form.warehouseId, date: form.date, reason: form.reason, lines: [{ productId: form.productId, qtyDelta: Number(form.qtyDelta), ...trackBody(form) }] } });
          setForm((f) => ({ ...f, batchNo: "", mfgDate: "", expiryDate: "", serialText: "" }));
          await load();
        } catch (err) { setError(err.message); }
      }}>
        <Field label="Warehouse"><select value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
        <Field label="Product"><select value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Qty delta"><input type="number" step="0.001" value={form.qtyDelta} onChange={(e) => setForm({ ...form, qtyDelta: e.target.value })} /></Field>
        <Field label="Reason"><input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Damage, expiry write-off, count difference…" /></Field>
        <div className="flex items-end"><Button type="submit">Post</Button></div>
        <TrackFields product={products.find((p) => p.id === form.productId)} inbound={Number(form.qtyDelta) > 0} form={form} setForm={setForm} />
      </form>
      <Table columns={[{ key: "number", label: "Number" }, { key: "reason", label: "Reason" }, { key: "status", label: "Status" }]} rows={rows} />
    </div>
  );
}

export function TransfersPage() {
  const [rows, setRows] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [products, setProducts] = useState([]);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ fromWarehouseId: "", toWarehouseId: "", productId: "", qty: 1, date: localToday() });
  async function load() {
    const [t, w, p] = await Promise.all([api("/inventory/transfers"), api("/inventory/warehouses"), api("/inventory/products?pageSize=200")]);
    setRows(t.data); setWarehouses(w.data); setProducts(p.data);
    setForm((f) => ({ ...f, fromWarehouseId: f.fromWarehouseId || w.data[0]?.id, toWarehouseId: f.toWarehouseId || w.data[1]?.id || w.data[0]?.id, productId: f.productId || p.data[0]?.id }));
  }
  useEffect(() => { load().catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="Stock transfers" subtitle="Moves stock between warehouses; batches, expiry dates, serials and cost travel with it." />
      <ErrorText error={error} />
      <form className="glass rounded-2xl p-4 mb-6 grid md:grid-cols-5 gap-3" onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api("/inventory/transfers", { method: "POST", body: { fromWarehouseId: form.fromWarehouseId, toWarehouseId: form.toWarehouseId, date: form.date, lines: [{ productId: form.productId, qty: Number(form.qty), batchNo: form.batchNo || undefined, serialNos: trackBody(form).serialNos }] } });
          await load();
        } catch (err) { setError(err.message); }
      }}>
        <Field label="From"><select value={form.fromWarehouseId} onChange={(e) => setForm({ ...form, fromWarehouseId: e.target.value })}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
        <Field label="To"><select value={form.toWarehouseId} onChange={(e) => setForm({ ...form, toWarehouseId: e.target.value })}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
        <Field label="Product"><select value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Qty"><input type="number" min="0.001" step="0.001" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} /></Field>
        <div className="flex items-end"><Button type="submit">Transfer</Button></div>
        <TrackFields product={products.find((p) => p.id === form.productId)} inbound={false} form={form} setForm={setForm} />
      </form>
      <Table columns={[
        { key: "number", label: "Number" },
        { key: "from", label: "From", render: (r) => r.fromWarehouse?.name },
        { key: "to", label: "To", render: (r) => r.toWarehouse?.name },
        { key: "status", label: "Status" },
      ]} rows={rows} />
    </div>
  );
}
