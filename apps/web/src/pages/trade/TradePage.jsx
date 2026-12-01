import { localToday } from "@erp/shared";
import { useEffect, useState } from "react";
import { api } from "../../services/api/client.js";
import { Button, Field, Modal, PageHeader, Status, Table, ErrorText, inr, idate } from "../../components/ui.jsx";

export default function TradePage({ kind }) {
  const isPurchase = kind === "purchase";
  const docs = isPurchase
    ? [
        { key: "orders", path: "/purchase/orders", label: "Purchase orders" },
        { key: "grns", path: "/purchase/grns", label: "GRN" },
        { key: "invoices", path: "/purchase/invoices", label: "Purchase invoices" },
        { key: "returns", path: "/purchase/returns", label: "Purchase returns" },
        { key: "payments", path: "/purchase/payments", label: "Supplier payments" },
      ]
    : [
        { key: "quotations", path: "/sales/quotations", label: "Quotations" },
        { key: "orders", path: "/sales/orders", label: "Sales orders" },
        { key: "invoices", path: "/sales/invoices", label: "Sales invoices" },
        { key: "returns", path: "/sales/returns", label: "Sales returns" },
        { key: "payments", path: "/sales/payments", label: "Customer receipts" },
      ];

  const [tab, setTab] = useState(docs[0].key);
  const [rows, setRows] = useState([]);
  const [parties, setParties] = useState([]);
  const [products, setProducts] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    partyId: "",
    warehouseId: "",
    date: localToday(),
    productId: "",
    qty: 1,
    rate: 0,
    method: "UPI",
    amount: 0,
  });

  const current = docs.find((d) => d.key === tab);

  async function load() {
    const type = isPurchase ? "supplier" : "customer";
    const [list, p, pr, w] = await Promise.all([
      api(current.path),
      api(`/parties?type=${type}&pageSize=100`),
      api("/inventory/products?pageSize=100"),
      api("/inventory/warehouses"),
    ]);
    setRows(list.data);
    setParties(p.data);
    setProducts(pr.data);
    setWarehouses(w.data);
    setForm((f) => ({
      ...f,
      partyId: f.partyId || p.data[0]?.id || "",
      warehouseId: f.warehouseId || w.data[0]?.id || "",
      productId: f.productId || pr.data[0]?.id || "",
      rate: pr.data[0] ? Number(isPurchase ? pr.data[0].purchasePrice : pr.data[0].salePrice) : 0,
    }));
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [tab, kind]);

  async function createDoc(e) {
    e.preventDefault();
    try {
      if (tab === "payments") {
        await api(current.path, {
          method: "POST",
          body: {
            partyId: form.partyId,
            date: form.date,
            method: form.method,
            amount: Number(form.amount),
            reference: form.reference,
          },
        });
      } else if (tab === "grns") {
        await api(current.path, {
          method: "POST",
          body: {
            partyId: form.partyId,
            warehouseId: form.warehouseId,
            date: form.date,
            lines: [{ productId: form.productId, qty: Number(form.qty), unitCost: Number(form.rate) }],
          },
        });
      } else {
        await api(current.path, {
          method: "POST",
          body: {
            partyId: form.partyId,
            warehouseId: form.warehouseId,
            date: form.date,
            lines: [{ productId: form.productId, qty: Number(form.qty), rate: Number(form.rate) }],
          },
        });
      }
      setOpen(false);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function addParty(e) {
    e.preventDefault();
    const name = e.target.name.value;
    await api("/parties", {
      method: "POST",
      body: { name, isSupplier: isPurchase, isCustomer: !isPurchase, stateCode: e.target.stateCode.value },
    });
    e.target.reset();
    await load();
  }

  return (
    <div>
      <PageHeader
        title={isPurchase ? "Purchase" : "Sales"}
        subtitle="CGST/SGST for same state, IGST for inter-state. Confirm posts stock where applicable."
        actions={<Button onClick={() => setOpen(true)}>New {current.label}</Button>}
      />
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2 mb-4">
        {docs.map((d) => (
          <button
            key={d.key}
            className={`px-3 py-1.5 rounded text-sm ${tab === d.key ? "bg-slate-900 text-white" : "bg-white border"}`}
            onClick={() => setTab(d.key)}
          >
            {d.label}
          </button>
        ))}
      </div>
      <Table
        columns={[
          { key: "number", label: "Number" },
          { key: "party", label: "Party", render: (r) => r.party?.name },
          { key: "date", label: "Date", render: (r) => idate(r.date) },
          { key: "grandTotal", label: "Amount", render: (r) => (r.grandTotal != null ? inr(r.grandTotal) : inr(r.amount)) },
          { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
          {
            key: "actions",
            label: "",
            render: (r) =>
              r.status === "DRAFT" ? (
                <Button
                  onClick={async (e) => {
                    e.stopPropagation();
                    try {
                      await api(`${current.path}/${r.id}/confirm`, { method: "POST" });
                      await load();
                    } catch (err) {
                      setError(err.message);
                    }
                  }}
                >
                  Confirm
                </Button>
              ) : null,
          },
        ]}
        rows={rows}
      />
      <form className="mt-6 flex gap-2 max-w-xl" onSubmit={addParty}>
        <input name="name" required placeholder={isPurchase ? "New supplier" : "New customer"} />
        <input name="stateCode" placeholder="State code" className="w-28" defaultValue="33" />
        <Button type="submit" variant="secondary">Add party</Button>
      </form>
      {open && (
        <Modal title={`New ${current.label}`} onClose={() => setOpen(false)}>
          <form className="space-y-3" onSubmit={createDoc}>
            <Field label="Party">
              <select value={form.partyId} onChange={(e) => setForm({ ...form, partyId: e.target.value })}>
                {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            {tab !== "payments" && tab !== "quotations" && (
              <Field label="Warehouse">
                <select value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}>
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </Field>
            )}
            <Field label="Date">
              <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            {tab === "payments" ? (
              <>
                <Field label="Method">
                  <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                    {["UPI", "BANK", "CASH", "CHEQUE", "CARD"].map((m) => <option key={m}>{m}</option>)}
                  </select>
                </Field>
                <Field label="Amount"><input type="number" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
                <Field label="UPI/Bank reference"><input value={form.reference || ""} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
              </>
            ) : (
              <>
                <Field label="Product">
                  <select
                    value={form.productId}
                    onChange={(e) => {
                      const p = products.find((x) => x.id === e.target.value);
                      setForm({
                        ...form,
                        productId: e.target.value,
                        rate: p ? Number(isPurchase ? p.purchasePrice : p.salePrice) : 0,
                      });
                    }}
                  >
                    {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </Field>
                <Field label="Qty"><input type="number" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} /></Field>
                <Field label="Rate"><input type="number" value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} /></Field>
              </>
            )}
            <Button type="submit">Save draft</Button>
          </form>
        </Modal>
      )}
    </div>
  );
}
