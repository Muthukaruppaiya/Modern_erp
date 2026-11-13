import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Button, Field } from "../../components/ui.jsx";
import { FormWorkspace, SectionCard, renderField } from "../../forms/FormLayout.jsx";
import { DOC_SECTIONS, flattenSections } from "../../forms/catalog.js";
import { useBundle } from "../../hooks/useBundle.js";

export default function DocumentFormPage({
  title,
  path,
  listPath,
  partyType,
  warehouse,
  payment,
  grn,
  skipWarehouse,
}) {
  const navigate = useNavigate();
  const isBuy = partyType === "supplier";
  const { bundle, error: bundleError } = useBundle();
  const parties = isBuy ? bundle.suppliers : bundle.customers;
  const products = bundle.products;
  const warehouses = bundle.warehouses;
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(() => ({
    ...flattenSections(DOC_SECTIONS),
    partyId: "",
    warehouseId: "",
    date: new Date().toISOString().slice(0, 10),
    method: "UPI",
    amount: 0,
    reference: "",
    notes: "",
    lines: [{ productId: "", qty: 1, rate: 0 }],
  }));

  useEffect(() => {
    const firstP = products[0];
    setForm((f) => ({
      ...f,
      partyId: f.partyId || parties[0]?.id || "",
      warehouseId: f.warehouseId || warehouses[0]?.id || "",
      lines: f.lines[0]?.productId
        ? f.lines
        : [{ productId: firstP?.id || "", qty: 1, rate: firstP ? Number(isBuy ? firstP.purchasePrice : firstP.salePrice) : 0 }],
    }));
  }, [partyType, isBuy, parties, products, warehouses]);

  function setLine(i, patch) {
    setForm((f) => ({ ...f, lines: f.lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)) }));
  }

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    const extra = {};
    DOC_SECTIONS.forEach((s) => s.fields.forEach((fld) => { extra[fld.key] = form[fld.key]; }));
    try {
      if (payment) {
        await api(path, {
          method: "POST",
          body: {
            partyId: form.partyId,
            date: form.date,
            method: form.method,
            amount: Number(form.amount),
            reference: form.reference,
            notes: form.notes,
            extra,
          },
        });
      } else if (grn) {
        await api(path, {
          method: "POST",
          body: {
            partyId: form.partyId,
            warehouseId: form.warehouseId,
            date: form.date,
            notes: form.notes,
            extra,
            lines: form.lines.map((l) => ({ productId: l.productId, qty: Number(l.qty), unitCost: Number(l.rate) })),
          },
        });
      } else {
        await api(path, {
          method: "POST",
          body: {
            partyId: form.partyId,
            warehouseId: skipWarehouse ? undefined : form.warehouseId,
            date: form.date,
            notes: form.notes,
            extra,
            lines: form.lines.map((l) => ({ productId: l.productId, qty: Number(l.qty), rate: Number(l.rate) })),
          },
        });
      }
      navigate(listPath);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormWorkspace
      title={`New ${title}`}
      subtitle="Header, GST extras, e-way and lines on one create page — not a popup."
      backTo={listPath}
      onSubmit={submit}
      saving={saving}
      error={error || bundleError}
    >
      <SectionCard title="Party & date">
        <Field label={isBuy ? "Supplier" : "Customer"}>
          <select value={form.partyId} onChange={(e) => setForm({ ...form, partyId: e.target.value })}>
            {parties.map((p) => <option key={p.id} value={p.id}>{p.name} {p.gstin ? `· ${p.gstin}` : ""}</option>)}
          </select>
        </Field>
        {!skipWarehouse && !payment && (
          <Field label="Warehouse">
            <select value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Date">
          <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </Field>
      </SectionCard>

      {payment ? (
        <SectionCard title="Payment">
          <Field label="Method">
            <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
              {(bundle.lists?.PAYMENT_METHOD || [{ value: "UPI", label: "UPI" }]).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </Field>
          <Field label="Amount ₹"><input type="number" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="UPI / UTR / cheque"><input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
        </SectionCard>
      ) : (
        <section className="form-section">
          <h3>Line items</h3>
          <div className="glass-card p-5 space-y-3">
            {form.lines.map((line, i) => (
              <div key={i} className="grid md:grid-cols-12 gap-2 items-end">
                <div className="md:col-span-6">
                  <Field label="Product">
                    <select
                      value={line.productId}
                      onChange={(e) => {
                        const p = products.find((x) => x.id === e.target.value);
                        setLine(i, { productId: e.target.value, rate: p ? Number(isBuy ? p.purchasePrice : p.salePrice) : 0 });
                      }}
                    >
                      {products.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
                    </select>
                  </Field>
                </div>
                <div className="md:col-span-2">
                  <Field label="Qty"><input type="number" min="0.001" step="0.001" value={line.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                </div>
                <div className="md:col-span-3">
                  <Field label="Rate ₹"><input type="number" step="0.01" value={line.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></Field>
                </div>
                <div className="md:col-span-1 pb-1">
                  <Button type="button" variant="ghost" className="!text-[var(--card-ink)]" onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, idx) => idx !== i) }))}>×</Button>
                </div>
              </div>
            ))}
            <Button type="button" variant="glass" className="!text-[var(--card-ink)] !bg-white/50" onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, { productId: products[0]?.id || "", qty: 1, rate: 0 }] }))}>
              Add line
            </Button>
          </div>
        </section>
      )}

      {DOC_SECTIONS.map((s) => (
        <SectionCard key={s.title} title={s.title}>
          {s.fields.map((f) => renderField(f, form, setForm, bundle))}
        </SectionCard>
      ))}

      <SectionCard title="Memo">
        <Field label="Notes" className="span-all">
          <textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </Field>
      </SectionCard>
    </FormWorkspace>
  );
}
