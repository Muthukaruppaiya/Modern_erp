import { localToday } from "@erp/shared";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Button, Field, idate, inr } from "../../components/ui.jsx";
import { FormWorkspace, SectionCard, renderField } from "../../forms/FormLayout.jsx";
import { DOC_SECTIONS, flattenSections } from "../../forms/catalog.js";
import { useBundle } from "../../hooks/useBundle.js";
import { BinSelect, useBins } from "../inventory/StockPages.jsx";

const splitSerials = (t) => String(t || "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

/** Batch / expiry / serial inputs for one line. mode: "in" (receipt), "pick" (issue from stock), "return". */
function LineTracking({ line, product, mode, warehouseId, onChange }) {
  const [avail, setAvail] = useState(null);
  const tracked = product && (product.trackingMode !== "NONE" || product.hasExpiry);
  useEffect(() => {
    if (mode !== "pick" || !tracked || !warehouseId) { setAvail(null); return; }
    let live = true;
    api(`/inventory/lots/available?productId=${product.id}&warehouseId=${warehouseId}`, { silent: true })
      .then((r) => live && setAvail(r))
      .catch(() => live && setAvail(null));
    return () => { live = false; };
  }, [mode, tracked, product?.id, warehouseId]);
  if (!tracked) return null;
  const serial = product.trackingMode === "SERIAL";
  const serials = Array.isArray(line.serialNos) ? line.serialNos : splitSerials(line.serialText);

  if (mode === "pick") {
    const batches = avail?.data || [];
    const allSerials = batches.flatMap((b) => b.serials.map((sn) => ({ sn, batch: b.batchNo, exp: b.expiryDate })));
    return (
      <div className="md:col-span-12 lot-box">
        <div className="lot-head">
          <span className="lot-tag">{serial ? "Serial" : "Batch"}</span>
          {avail ? <>Usable <b>{avail.total}</b>{avail.expired > 0 && <span className="lot-warn"> · {avail.expired} expired (blocked)</span>}{avail.held > 0 && <span className="lot-warn"> · {avail.held} under QC / rejected</span>}</> : "Checking stock…"}
        </div>
        {serial ? (
          <div className="lot-serials">
            {allSerials.length === 0 && <span className="text-xs opacity-70">No serials in stock here.</span>}
            {allSerials.map(({ sn, batch, exp }) => (
              <label key={sn} className={`serial-chip ${serials.includes(sn) ? "is-on" : ""}`}>
                <input type="checkbox" checked={serials.includes(sn)} onChange={(e) => {
                  const next = e.target.checked ? [...serials, sn] : serials.filter((x) => x !== sn);
                  onChange({ serialNos: next, qty: next.length || line.qty });
                }} />
                {sn}{batch ? <small> · {batch}</small> : null}{exp ? <small> · exp {idate(exp)}</small> : null}
              </label>
            ))}
            <span className="text-xs opacity-70 w-full">{serials.length ? `${serials.length} chosen — quantity follows the selection` : "None chosen: the oldest units go out automatically."}</span>
          </div>
        ) : (
          <select value={line.batchNo || ""} onChange={(e) => onChange({ batchNo: e.target.value || null })}>
            <option value="">Auto — {product.hasExpiry ? "earliest expiry first (FEFO)" : "oldest first (FIFO)"}</option>
            {batches.map((b) => (
              <option key={b.batchNo || "-"} value={b.batchNo || ""} disabled={!b.batchNo}>
                {b.batchNo || "(no batch)"} · {b.qty} available{b.expiryDate ? ` · exp ${idate(b.expiryDate)}` : ""}
              </option>
            ))}
          </select>
        )}
      </div>
    );
  }

  return (
    <div className="md:col-span-12 lot-box">
      <div className="lot-head"><span className="lot-tag">{serial ? "Serials" : "Batch"}</span>{mode === "in" ? "Recorded on the receipt and printed on invoices" : "Batch being returned (optional)"}{product.qcRequired && mode === "in" ? <span className="lot-warn"> · goes to QC hold until inspected</span> : null}</div>
      <div className="grid md:grid-cols-3 gap-2">
        {product.trackingMode !== "SERIAL" && (
          <Field label="Batch / lot no."><input value={line.batchNo || ""} onChange={(e) => onChange({ batchNo: e.target.value })} placeholder={mode === "in" ? "e.g. B2412-07 (blank = auto)" : ""} /></Field>
        )}
        {mode === "in" && product.trackingMode !== "SERIAL" && (
          <Field label="Mfg date"><input type="date" value={line.mfgDate || ""} onChange={(e) => onChange({ mfgDate: e.target.value })} /></Field>
        )}
        {mode === "in" && product.hasExpiry && (
          <Field label={`Expiry date${product.shelfLifeDays ? ` (blank = mfg + ${product.shelfLifeDays} days)` : " *"}`}>
            <input type="date" value={line.expiryDate || ""} required={!product.shelfLifeDays} onChange={(e) => onChange({ expiryDate: e.target.value })} />
          </Field>
        )}
        {serial && (
          <Field label={`Serial numbers — ${serials.length} of ${Number(line.qty) || 0}`} className="md:col-span-3">
            <textarea rows={2} value={line.serialText ?? (line.serialNos || []).join("\n")} placeholder="One per line, or separated by commas" onChange={(e) => onChange({ serialText: e.target.value, serialNos: splitSerials(e.target.value) })} />
            {mode === "in" && serials.length !== Number(line.qty) && <div className="text-xs text-amber-700 mt-1">Enter exactly {Number(line.qty) || 0} serial number(s).</div>}
          </Field>
        )}
      </div>
    </div>
  );
}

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
  const isSalesInvoice = path === "/sales/invoices";
  const isPurchaseInvoice = path === "/purchase/invoices";
  const isReturn = path === "/sales/returns" || path === "/purchase/returns";
  const isQuote = path === "/sales/quotations";
  const isPo = path === "/purchase/orders";
  const lotMode = grn ? "in" : isSalesInvoice ? "pick" : isReturn ? "return" : null;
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
    date: localToday(),
    method: "UPI",
    amount: 0,
    reference: "",
    notes: "",
    tdsSectionId: "",
    tcsRate: "",
    validUntil: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
    costCentreId: "",
    lines: [{ productId: "", qty: 1, rate: 0 }],
  }));
  const supplier = (bundle.suppliers || []).find((p) => p.id === form.partyId);
  const grnBins = useBins(grn ? form.warehouseId : null);
  useEffect(() => {
    // The supplier's default TDS section pre-fills the bill.
    if (isPurchaseInvoice && supplier) setForm((f) => ({ ...f, tdsSectionId: supplier.tdsSectionId || "" }));
  }, [isPurchaseInvoice, supplier?.id]);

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

  // ---- Payments: cash/bank account + allocation against open invoices
  const [cashBank, setCashBank] = useState([]);
  const [openInvoices, setOpenInvoices] = useState([]);
  const [alloc, setAlloc] = useState({});
  const [manualAlloc, setManualAlloc] = useState(false);
  const invoicesPath = path.replace("/payments", "/invoices");

  useEffect(() => {
    if (!payment) return;
    // Needs finance.view; without it the server picks Cash/Bank from the method.
    api("/finance/accounts?kind=cashbank&active=1").then((r) => setCashBank(r.data)).catch(() => setCashBank([]));
  }, [payment]);

  useEffect(() => {
    if (!payment || !form.partyId) return;
    setManualAlloc(false);
    api(`${invoicesPath}/open?partyId=${form.partyId}`).then((r) => setOpenInvoices(r.data)).catch(() => setOpenInvoices([]));
  }, [payment, form.partyId, invoicesPath]);

  useEffect(() => {
    if (!payment || manualAlloc) return;
    let left = Number(form.amount || 0);
    const next = {};
    for (const inv of openInvoices) {
      const take = Math.min(inv.outstanding, Math.max(0, left));
      next[inv.id] = take > 0 ? String(Math.round(take * 100) / 100) : "";
      left -= take;
    }
    setAlloc(next);
  }, [payment, form.amount, openInvoices, manualAlloc]);

  useEffect(() => {
    if (!payment || !cashBank.length) return;
    const wanted = form.method === "CASH" ? cashBank.find((a) => a.isCash) : cashBank.find((a) => a.isBank);
    const current = cashBank.find((a) => a.id === form.accountId);
    if (wanted && (!current || current.isCash !== wanted.isCash)) setForm((f) => ({ ...f, accountId: wanted.id }));
  }, [payment, form.method, cashBank]);

  const allocated = Object.values(alloc).reduce((s, v) => s + Number(v || 0), 0);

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
            accountId: form.accountId || null,
            reference: form.reference,
            notes: form.notes,
            extra,
            allocations: Object.entries(alloc)
              .filter(([, v]) => Number(v) > 0)
              .map(([invoiceId, v]) => ({ invoiceId, amount: Number(v) })),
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
            lines: form.lines.map((l) => ({
              productId: l.productId, qty: Number(l.qty), unitCost: Number(l.rate),
              batchNo: l.batchNo || undefined, mfgDate: l.mfgDate || undefined, expiryDate: l.expiryDate || undefined,
              serialNos: l.serialNos?.length ? l.serialNos : undefined, binId: l.binId || undefined,
            })),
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
            ...(isQuote && form.validUntil ? { validUntil: form.validUntil } : {}),
            ...(isPurchaseInvoice ? { tdsSectionId: form.tdsSectionId || null } : {}),
            ...(isPurchaseInvoice || isSalesInvoice ? { tcsRate: Number(form.tcsRate || 0), costCentreId: form.costCentreId || null } : {}),
            lines: form.lines.map((l) => ({
              productId: l.productId, qty: Number(l.qty), rate: Number(l.rate),
              ...(lotMode ? { batchNo: l.batchNo || undefined, serialNos: l.serialNos?.length ? l.serialNos : undefined } : {}),
              ...(isPo ? { qcTemplateId: (l.qcTemplateId ?? products.find((p) => p.id === l.productId)?.qcTemplateId) || null } : {}),
            })),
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
        {isQuote && (
          <Field label="Valid until">
            <input type="date" value={form.validUntil} min={form.date} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} />
          </Field>
        )}
      </SectionCard>

      {payment ? (
        <SectionCard title="Payment">
          <Field label="Method">
            <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
              {(bundle.lists?.PAYMENT_METHOD || [{ value: "UPI", label: "UPI" }]).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </Field>
          <Field label="Amount ₹"><input type="number" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          {cashBank.length > 0 && (
            <Field label={partyType === "customer" ? "Received into" : "Paid from"}>
              <select value={form.accountId || ""} onChange={(e) => setForm({ ...form, accountId: e.target.value })}>
                {cashBank.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="UPI / UTR / cheque"><input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
        </SectionCard>
      ) : null}

      {(isPurchaseInvoice || isSalesInvoice) && (
        <SectionCard title="Tax deduction & cost centre">
          {isPurchaseInvoice && (
            <Field label="TDS section">
              <select value={form.tdsSectionId} onChange={(e) => setForm({ ...form, tdsSectionId: e.target.value })}>
                <option value="">No TDS</option>
                {(bundle.tdsSections || []).map((t) => <option key={t.id} value={t.id}>{t.code} — {t.name}</option>)}
              </select>
              <div className="text-[11px] mt-1 text-[var(--card-muted)]">Worked out on save from the supplier's PAN and this year's bills (thresholds apply).{supplier && !supplier.pan && !supplier.gstin ? " No PAN on file — higher rate applies." : ""}</div>
            </Field>
          )}
          <Field label={isPurchaseInvoice ? "TCS charged by supplier %" : "TCS to collect %"}>
            <input type="number" min="0" max="10" step="0.001" value={form.tcsRate} placeholder="0" onChange={(e) => setForm({ ...form, tcsRate: e.target.value })} />
          </Field>
          <Field label="Cost centre">
            <select value={form.costCentreId} onChange={(e) => setForm({ ...form, costCentreId: e.target.value })}>
              <option value="">None</option>
              {(bundle.costCentres || []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
            </select>
          </Field>
        </SectionCard>
      )}

      {payment ? (
        <section className="form-section">
          <h3>Settle invoices</h3>
          <div className="glass-card p-5 text-[var(--card-ink)]">
            {openInvoices.length === 0 ? (
              <div className="text-sm text-[var(--card-muted)]">No open invoices for this party. The amount is kept as an advance (on account).</div>
            ) : (
              <>
                <table className="data-table min-w-full text-sm">
                  <thead><tr><th className="text-left">Invoice</th><th className="text-left">Date</th><th className="text-left">Amount</th><th className="text-left">Outstanding</th><th className="text-left">Allocate ₹</th></tr></thead>
                  <tbody>
                    {openInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td>{inv.number}</td>
                        <td>{idate(inv.date)}</td>
                        <td>{inr(inv.grandTotal)}</td>
                        <td>{inr(inv.outstanding)}</td>
                        <td>
                          <input type="number" min="0" max={inv.outstanding} step="0.01" className="!w-36" value={alloc[inv.id] ?? ""}
                            onChange={(e) => { setManualAlloc(true); setAlloc({ ...alloc, [inv.id]: e.target.value }); }} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="flex flex-wrap justify-between items-center gap-3 mt-3 text-sm">
                  <Button type="button" variant="glass" className="!text-[var(--card-ink)] !bg-white/50" onClick={() => setManualAlloc(false)}>Auto-allocate oldest first</Button>
                  <span>
                    Allocated <b>{inr(allocated)}</b> of {inr(form.amount || 0)}
                    {allocated > Number(form.amount || 0) + 0.005
                      ? <b className="text-red-600 ml-2">exceeds payment</b>
                      : Number(form.amount || 0) - allocated > 0.005 ? <span className="ml-2 opacity-70">· {inr(Number(form.amount) - allocated)} on account</span> : null}
                  </span>
                </div>
              </>
            )}
          </div>
        </section>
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
                        setLine(i, { productId: e.target.value, rate: p ? Number(isBuy ? p.purchasePrice : p.salePrice) : 0, batchNo: null, serialNos: [], serialText: "", mfgDate: "", expiryDate: "", qcTemplateId: p?.qcTemplateId || "" });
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
                {isPo && (
                  <div className="md:col-span-12">
                    <Field label="QC form at receipt">
                      <select value={line.qcTemplateId ?? products.find((p) => p.id === line.productId)?.qcTemplateId ?? ""} onChange={(e) => setLine(i, { qcTemplateId: e.target.value })}>
                        <option value="">No QC form{products.find((p) => p.id === line.productId)?.qcRequired ? " (item checklist only)" : ""}</option>
                        {(bundle.qcTemplates || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                    </Field>
                  </div>
                )}
                {grn && grnBins.length > 0 && (
                  <div className="md:col-span-4">
                    <BinSelect bins={grnBins} value={line.binId} onChange={(v) => setLine(i, { binId: v })} label="Put away in bin / rack" />
                  </div>
                )}
                {lotMode && (
                  <LineTracking
                    line={line}
                    mode={lotMode}
                    warehouseId={form.warehouseId}
                    product={products.find((p) => p.id === line.productId)}
                    onChange={(patch) => setLine(i, patch)}
                  />
                )}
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
