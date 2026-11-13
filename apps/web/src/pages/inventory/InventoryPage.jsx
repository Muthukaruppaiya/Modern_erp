import { useEffect, useState } from "react";
import { api } from "../../services/api/client.js";
import { Button, Field, Modal, PageHeader, Table, ErrorText, inr } from "../../components/ui.jsx";

export default function InventoryPage() {
  const [tab, setTab] = useState("products");
  const [products, setProducts] = useState([]);
  const [uoms, setUoms] = useState([]);
  const [taxes, setTaxes] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [stock, setStock] = useState([]);
  const [low, setLow] = useState([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ sku: "", name: "", hsnSac: "", purchasePrice: 0, salePrice: 0, reorderLevel: 0 });
  const [adj, setAdj] = useState({ warehouseId: "", productId: "", qtyDelta: 0, date: new Date().toISOString().slice(0, 10) });
  const [tr, setTr] = useState({ fromWarehouseId: "", toWarehouseId: "", productId: "", qty: 1, date: new Date().toISOString().slice(0, 10) });

  async function load() {
    const [p, u, t, w, s, l] = await Promise.all([
      api("/inventory/products"),
      api("/inventory/uoms"),
      api("/inventory/tax-rates"),
      api("/inventory/warehouses"),
      api("/inventory/stock"),
      api("/inventory/stock/low"),
    ]);
    setProducts(p.data);
    setUoms(u.data);
    setTaxes(t.data);
    setWarehouses(w.data);
    setStock(s.data);
    setLow(l.data);
    setForm((f) => ({
      ...f,
      uomId: f.uomId || u.data[0]?.id,
      taxRateId: f.taxRateId || t.data.find((x) => Number(x.rate) === 18)?.id || t.data[0]?.id,
    }));
    setAdj((a) => ({ ...a, warehouseId: a.warehouseId || w.data[0]?.id, productId: a.productId || p.data[0]?.id }));
    setTr((t) => ({
      ...t,
      fromWarehouseId: t.fromWarehouseId || w.data[0]?.id,
      toWarehouseId: t.toWarehouseId || w.data[1]?.id || w.data[0]?.id,
      productId: t.productId || p.data[0]?.id,
    }));
  }

  useEffect(() => { load().catch((e) => setError(e.message)); }, []);

  const tabs = ["products", "stock", "low stock", "adjust", "transfer"];

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle="Products, warehouses, SKU/barcode, HSN and stock ledger"
        actions={<Button onClick={() => setOpen(true)}>Add product</Button>}
      />
      <ErrorText error={error} />
      <div className="flex gap-2 mb-4">
        {tabs.map((t) => (
          <button
            key={t}
            className={`px-3 py-1.5 rounded text-sm ${tab === t ? "bg-slate-900 text-white" : "bg-white border"}`}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "products" && (
        <Table
          columns={[
            { key: "sku", label: "SKU" },
            { key: "name", label: "Name" },
            { key: "hsnSac", label: "HSN/SAC" },
            { key: "salePrice", label: "Sale", render: (r) => inr(r.salePrice) },
            { key: "reorderLevel", label: "Reorder" },
          ]}
          rows={products}
        />
      )}
      {tab === "stock" && (
        <Table
          columns={[
            { key: "warehouse", label: "Warehouse", render: (r) => r.warehouse?.name },
            { key: "product", label: "Product", render: (r) => r.product?.name },
            { key: "qtyOnHand", label: "Qty" },
          ]}
          rows={stock}
        />
      )}
      {tab === "low stock" && (
        <Table
          columns={[
            { key: "sku", label: "SKU" },
            { key: "name", label: "Name" },
            { key: "qtyOnHand", label: "Qty" },
            { key: "reorderLevel", label: "Reorder" },
          ]}
          rows={low}
        />
      )}
      {tab === "adjust" && (
        <form
          className="max-w-md space-y-3 bg-white border rounded-lg p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api("/inventory/adjustments", {
                method: "POST",
                body: {
                  warehouseId: adj.warehouseId,
                  date: adj.date,
                  reason: "Manual adjustment",
                  lines: [{ productId: adj.productId, qtyDelta: Number(adj.qtyDelta) }],
                },
              });
              await load();
            } catch (err) { setError(err.message); }
          }}
        >
          <Field label="Warehouse">
            <select value={adj.warehouseId} onChange={(e) => setAdj({ ...adj, warehouseId: e.target.value })}>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="Product">
            <select value={adj.productId} onChange={(e) => setAdj({ ...adj, productId: e.target.value })}>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Qty delta (+ in / − out)">
            <input type="number" step="0.001" value={adj.qtyDelta} onChange={(e) => setAdj({ ...adj, qtyDelta: e.target.value })} />
          </Field>
          <Button type="submit">Post adjustment</Button>
        </form>
      )}
      {tab === "transfer" && (
        <form
          className="max-w-md space-y-3 bg-white border rounded-lg p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api("/inventory/transfers", {
                method: "POST",
                body: {
                  fromWarehouseId: tr.fromWarehouseId,
                  toWarehouseId: tr.toWarehouseId,
                  date: tr.date,
                  lines: [{ productId: tr.productId, qty: Number(tr.qty) }],
                },
              });
              await load();
            } catch (err) { setError(err.message); }
          }}
        >
          <Field label="From warehouse">
            <select value={tr.fromWarehouseId} onChange={(e) => setTr({ ...tr, fromWarehouseId: e.target.value })}>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="To warehouse">
            <select value={tr.toWarehouseId} onChange={(e) => setTr({ ...tr, toWarehouseId: e.target.value })}>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="Product">
            <select value={tr.productId} onChange={(e) => setTr({ ...tr, productId: e.target.value })}>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Qty">
            <input type="number" min="0.001" step="0.001" value={tr.qty} onChange={(e) => setTr({ ...tr, qty: e.target.value })} />
          </Field>
          <Button type="submit">Transfer stock</Button>
        </form>
      )}
      {open && (
        <Modal title="New product" onClose={() => setOpen(false)}>
          <form
            className="grid grid-cols-2 gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api("/inventory/products", {
                  method: "POST",
                  body: {
                    ...form,
                    purchasePrice: Number(form.purchasePrice),
                    salePrice: Number(form.salePrice),
                    reorderLevel: Number(form.reorderLevel),
                  },
                });
                setOpen(false);
                await load();
              } catch (err) { setError(err.message); }
            }}
          >
            <Field label="SKU"><input required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></Field>
            <Field label="Name"><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Barcode"><input value={form.barcode || ""} onChange={(e) => setForm({ ...form, barcode: e.target.value })} /></Field>
            <Field label="HSN/SAC"><input value={form.hsnSac} onChange={(e) => setForm({ ...form, hsnSac: e.target.value })} /></Field>
            <Field label="UOM">
              <select value={form.uomId} onChange={(e) => setForm({ ...form, uomId: e.target.value })}>
                {uoms.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}
              </select>
            </Field>
            <Field label="GST rate">
              <select value={form.taxRateId} onChange={(e) => setForm({ ...form, taxRateId: e.target.value })}>
                {taxes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Purchase price"><input type="number" value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} /></Field>
            <Field label="Sale price"><input type="number" value={form.salePrice} onChange={(e) => setForm({ ...form, salePrice: e.target.value })} /></Field>
            <Field label="Reorder level"><input type="number" value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })} /></Field>
            <div className="col-span-2"><Button type="submit">Save</Button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}
