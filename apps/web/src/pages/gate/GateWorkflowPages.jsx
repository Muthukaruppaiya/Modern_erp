import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { GATE_PURPOSES, WEIGHT_UOMS, gateStageLabel } from "@erp/shared";
import { api } from "../../services/api/client.js";
import { alertDialog, promptDialog } from "../../components/Feedback.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { Button, Card, ErrorText, Field, PageHeader, Table, idate, inr } from "../../components/ui.jsx";
import { useBundle } from "../../hooks/useBundle.js";
import { PageLoader } from "../../components/Loading.jsx";
import { readStableWeight, serialSupported, forgetPort } from "../../services/weighbridge.js";

let scaleSettings = null;
const loadScaleSettings = () => (scaleSettings ||= api("/company/settings").then((r) => r.data.weighbridge).catch(() => ({ baudRate: 9600, pattern: "" })));

// ------------------------------------------------------------------ shared bits

export function dt(v) {
  if (!v) return "—";
  const d = new Date(v);
  return `${idate(d)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
export const kg = (v) => (v == null || v === "" ? "—" : `${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 3 })} kg`);
const qty = (v) => Number(v).toLocaleString("en-IN", { maximumFractionDigits: 3 });
const isSale = (e) => e.purpose === "SALES_DISPATCH";

export function StagePill({ entry }) {
  const tone = {
    AT_OFFICE: "bg-amber-500/12 text-amber-800",
    FIRST_WEIGH: "bg-indigo-500/12 text-indigo-800",
    PROCESS: "bg-sky-500/12 text-sky-800",
    READY_FOR_EXIT: "bg-emerald-500/12 text-emerald-800",
  }[entry.stage] || (entry.status === "OUT" ? "bg-slate-500/12 text-slate-700" : "bg-sky-500/12 text-sky-800");
  return <span className={`status-pill ${tone}`}><i />{entry.stageLabel || gateStageLabel(entry)}</span>;
}

/** Step-by-step progress for purchase / sales vehicles. */
export function WorkflowSteps({ entry }) {
  const sale = isSale(entry);
  const weighed = entry.weighmentRequired;
  const steps = [
    { label: "Gate in", at: entry.inAt },
    { label: "Office mapped", at: entry.officeAt },
    ...(weighed ? [
      { label: sale ? "Empty weight" : "Loaded weight", at: entry.firstWeightAt, info: kg(entry.firstWeight) },
      { label: sale ? "Loading" : "Unloading", at: entry.secondWeightAt },
      { label: sale ? "Loaded weight" : "Empty weight", at: entry.secondWeightAt, info: kg(entry.secondWeight) },
    ] : [{ label: sale ? "Loading" : "Unloading", at: entry.resultId ? entry.updatedAt : null }]),
    { label: entry.releaseReason ? "Released" : sale ? "Invoice" : "GRN", at: entry.resultId || entry.releaseReason ? entry.updatedAt : null, info: entry.resultNumber || entry.releaseReason },
    { label: "Gate out", at: entry.outAt },
  ];
  const current = steps.findIndex((s) => !s.at);
  return (
    <div className="glass-card p-4 mb-4 overflow-x-auto">
      <div className="flex min-w-max gap-2 items-start">
        {steps.map((s, i) => {
          const done = Boolean(s.at);
          const now = i === current && entry.status === "IN";
          return (
            <div key={i} className="flex items-start gap-2">
              <div className="flex flex-col items-center w-28 text-center">
                <span className={`h-7 w-7 rounded-full grid place-items-center text-xs font-bold ${done ? "bg-emerald-600 text-white" : now ? "bg-sky-600 text-white animate-pulse" : "bg-slate-300 text-slate-600"}`}>{done ? "✓" : i + 1}</span>
                <span className={`text-xs mt-1 font-semibold ${done || now ? "text-[var(--card-ink)]" : "text-[var(--card-muted)]"}`}>{s.label}</span>
                {done && <span className="text-[10px] text-[var(--card-muted)]">{dt(s.at).slice(-5)}</span>}
                {done && s.info && <span className="text-[10px] font-semibold text-[var(--card-ink)]">{s.info}</span>}
              </div>
              {i < steps.length - 1 && <span className={`mt-3 h-0.5 w-6 ${done ? "bg-emerald-600" : "bg-slate-300"}`} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Office desk

export function OfficeDeskPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = () => api("/gate/office/queue").then((r) => setRows(r.data)).catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);
  const toMap = rows.filter((r) => r.stage === "AT_OFFICE" || r.stage === "FIRST_WEIGH");
  const toComplete = rows.filter((r) => r.stage === "PROCESS");
  const cols = (action) => [
    { key: "number", label: "Gate pass" },
    { key: "purpose", label: "Type", render: (r) => (isSale(r) ? "Sales dispatch" : "Purchase receipt") },
    { key: "vehicleNo", label: "Vehicle", render: (r) => r.vehicleNo || "—" },
    { key: "driver", label: "Driver", render: (r) => r.driverName || "—" },
    { key: "party", label: "Party / order", render: (r) => [r.party?.name, r.refNumber].filter(Boolean).join(" · ") || "—" },
    { key: "inAt", label: "In at", render: (r) => dt(r.inAt) },
    { key: "stage", label: "Stage", render: (r) => <StagePill entry={r} /> },
    { key: "go", label: "", render: (r) => <Button onClick={(e) => { e.stopPropagation(); navigate(`/gate/entries/${r.id}/office`); }}>{action(r)}</Button> },
  ];
  return (
    <div>
      <PageHeader title="Office desk" subtitle="Map arriving vehicles to their PO / sales order, decide on weighment, and enter quantities when no weighment is needed." />
      <ErrorText error={error} />
      <h2 className="font-bold mb-3">Waiting for mapping ({toMap.length})</h2>
      <Table rows={toMap} onRowClick={(r) => navigate(`/gate/entries/${r.id}`)} columns={cols((r) => (r.stage === "AT_OFFICE" ? "Map order" : "Change mapping"))} />
      <h2 className="font-bold mb-3 mt-6">Unloading / loading without weighment — enter quantities ({toComplete.length})</h2>
      <Table rows={toComplete} onRowClick={(r) => navigate(`/gate/entries/${r.id}`)} columns={cols((r) => (isSale(r) ? "Make invoice" : "Enter GRN"))} />
    </div>
  );
}

// ------------------------------------------------------------------ Office: map / complete

export function OfficeMapPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { bundle } = useBundle();
  const [entry, setEntry] = useState(null);
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState({ partyId: "", refId: "", warehouseId: "", weighmentRequired: true, partyDocNo: "", ewayBillNo: "", lrNo: "", officeRemarks: "", lines: [] });
  const [actual, setActual] = useState({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api(`/gate/entries/${id}`).then((r) => {
      const e = r.data;
      setEntry(e);
      setForm((f) => ({
        ...f,
        partyId: e.partyId || "",
        refId: e.refType === "PURCHASE_ORDER" || e.refType === "SALES_ORDER" ? e.refId : "",
        warehouseId: e.warehouseId || "",
        weighmentRequired: e.officeAt ? e.weighmentRequired : true,
        partyDocNo: e.partyDocNo || "", ewayBillNo: e.ewayBillNo || "", lrNo: e.lrNo || "", officeRemarks: e.officeRemarks || "",
        lines: (e.lines || []).map((l) => ({ productId: l.productId, orderLineId: l.orderLineId, expectedQty: Number(l.expectedQty), rate: Number(l.rate), byWeight: l.byWeight, uomCode: l.uomCode, name: l.product?.name })),
      }));
      setActual(Object.fromEntries((e.lines || []).map((l) => [l.id, String(Number(l.expectedQty))])));
    }).catch((e) => setError(e.message));
    api("/inventory/products?pageSize=100").then((r) => setProducts(r.data)).catch(() => {});
  }, [id]);

  const sale = entry && isSale(entry);
  const parties = sale ? bundle.customers || [] : bundle.suppliers || [];
  useEffect(() => {
    if (!form.warehouseId && bundle.warehouses?.length) setForm((f) => ({ ...f, warehouseId: bundle.warehouses.find((w) => w.isDefault)?.id || bundle.warehouses[0].id }));
  }, [bundle.warehouses]);
  useEffect(() => {
    if (!entry) return;
    const qs = new URLSearchParams({ purpose: entry.purpose, ...(form.partyId ? { partyId: form.partyId } : {}) });
    api(`/gate/orders?${qs}`).then((r) => setOrders(r.data)).catch(() => setOrders([]));
  }, [entry?.purpose, form.partyId]);

  const productById = useMemo(() => Object.fromEntries(products.map((p) => [p.id, p])), [products]);
  const isWeightUnit = (code) => Boolean(WEIGHT_UOMS[String(code || "").toUpperCase()]);

  function pickOrder(orderId) {
    const o = orders.find((x) => x.id === orderId);
    if (!o) return setForm((f) => ({ ...f, refId: "" }));
    const lines = o.lines.map((l) => ({
      productId: l.productId, orderLineId: l.id, expectedQty: Number(l.qty), rate: Number(l.rate),
      uomCode: l.product?.uom?.code, name: l.product?.name, byWeight: false,
    }));
    // Pre-select the first weight-unit item as the weighed one.
    const w = lines.find((l) => isWeightUnit(l.uomCode));
    if (w) w.byWeight = true;
    setForm((f) => ({ ...f, refId: o.id, partyId: o.partyId, warehouseId: o.warehouseId || f.warehouseId, lines }));
  }
  const setLine = (i, patch) => setForm((f) => ({ ...f, lines: f.lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)) }));
  function setWeighed(i) {
    setForm((f) => ({ ...f, lines: f.lines.map((l, idx) => ({ ...l, byWeight: idx === i })) }));
  }
  function addProduct(pid) {
    const p = productById[pid];
    if (!p) return;
    setForm((f) => ({
      ...f,
      lines: [...f.lines, { productId: p.id, orderLineId: null, expectedQty: 1, rate: Number(sale ? p.salePrice : p.purchasePrice), uomCode: p.uom?.code, name: p.name, byWeight: false }],
    }));
  }

  async function saveMapping(e) {
    e.preventDefault();
    setSaving(true); setError("");
    try {
      await api(`/gate/entries/${id}/office`, {
        method: "POST",
        body: {
          partyId: form.partyId, refId: form.refId || null, warehouseId: form.warehouseId, weighmentRequired: form.weighmentRequired,
          partyDocNo: form.partyDocNo, ewayBillNo: form.ewayBillNo, lrNo: form.lrNo, officeRemarks: form.officeRemarks,
          lines: form.lines.map((l) => ({ productId: l.productId, orderLineId: l.orderLineId || null, expectedQty: Number(l.expectedQty), rate: Number(l.rate), byWeight: Boolean(l.byWeight) })),
        },
      });
      navigate(`/gate/entries/${id}`);
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }

  async function complete(e) {
    e.preventDefault();
    setSaving(true); setError("");
    try {
      const r = await api(`/gate/entries/${id}/complete`, {
        method: "POST",
        body: { lines: entry.lines.map((l) => ({ lineId: l.id, actualQty: Number(actual[l.id] || 0) })) },
      });
      navigate(`/gate/entries/${r.data.id}`);
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }

  async function release() {
    const reason = await promptDialog({ title: "Release without document?", message: "The vehicle will be cleared for gate out without a GRN or invoice.", label: "Reason", placeholder: "e.g. material rejected — wrong grade", required: true, minLength: 3, tone: "warning", confirmText: "Release vehicle" });
    if (!reason) return;
    try { await api(`/gate/entries/${id}/release`, { method: "POST", body: { reason } }); navigate(`/gate/entries/${id}`); } catch (err) { setError(err.message); }
  }

  if (!entry) return error ? <ErrorText error={error} /> : <PageLoader label="Loading…" />;
  const header = (
    <PageHeader
      title={`${entry.number} · ${entry.vehicleNo || entry.driverName || ""}`}
      subtitle={`${GATE_PURPOSES[entry.purpose]?.label} · in at ${dt(entry.inAt)}${entry.driverName ? ` · driver ${entry.driverName}` : ""}`}
      actions={<>
        {entry.status === "IN" && ["AT_OFFICE", "FIRST_WEIGH", "PROCESS"].includes(entry.stage) && <Button variant="danger" onClick={release}>Release without document</Button>}
        <Link to="/gate/office" className="pill">Office desk</Link>
      </>}
    />
  );

  // ---- Completion (no weighment): enter what was actually unloaded / loaded
  if (entry.stage === "PROCESS" && !entry.weighmentRequired) {
    return (
      <form onSubmit={complete}>
        {header}
        <WorkflowSteps entry={entry} />
        <ErrorText error={error} />
        <section className="form-section">
          <h3>{sale ? "Quantities loaded" : "Quantities received"} — {entry.party?.name}{entry.refNumber ? ` · ${entry.refNumber}` : ""}</h3>
          <div className="glass-card p-5">
            <table className="data-table min-w-full text-sm text-[var(--card-ink)]">
              <thead><tr><th className="text-left">Item</th><th className="text-left">Expected</th><th className="text-left">Rate</th><th className="text-left">{sale ? "Loaded" : "Received"}</th></tr></thead>
              <tbody>
                {entry.lines.map((l) => (
                  <tr key={l.id}>
                    <td>{l.product?.name}</td>
                    <td>{qty(l.expectedQty)} {l.uomCode}</td>
                    <td>{inr(l.rate)}</td>
                    <td><input type="number" min="0" step="0.001" className="!w-36" value={actual[l.id] ?? ""} onChange={(e) => setActual({ ...actual, [l.id]: e.target.value })} /> {l.uomCode}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 flex justify-end">
              <button type="submit" className="pill pill-dark" disabled={saving}>{saving ? "Saving…" : sale ? "Create sales invoice & clear for exit" : "Create GRN & clear for exit"}</button>
            </div>
          </div>
        </section>
      </form>
    );
  }

  if (!["AT_OFFICE", "FIRST_WEIGH"].includes(entry.stage)) {
    return (
      <div>
        {header}
        <WorkflowSteps entry={entry} />
        <Card>
          <div className="text-sm text-[var(--card-ink)]">This vehicle is at: <b>{gateStageLabel(entry)}</b>. The office mapping can no longer be changed.</div>
          <Link to={`/gate/entries/${id}`} className="pill mt-3 inline-flex">Open gate pass</Link>
        </Card>
      </div>
    );
  }

  // ---- Mapping
  const weighedLine = form.lines.find((l) => l.byWeight);
  return (
    <form onSubmit={saveMapping} className="pb-8">
      {header}
      <WorkflowSteps entry={entry} />
      <ErrorText error={error} />
      <section className="form-section">
        <h3>{sale ? "Customer & sales order" : "Supplier & purchase order"}</h3>
        <div className="glass-card p-5"><div className="form-grid">
          <Field label={sale ? "Customer" : "Supplier"}>
            <select required value={form.partyId} onChange={(e) => setForm({ ...form, partyId: e.target.value, refId: "", lines: [] })}>
              <option value="">— choose —</option>
              {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label={sale ? "Sales order" : "Purchase order"}>
            <select value={form.refId || ""} onChange={(e) => pickOrder(e.target.value)}>
              <option value="">— without order (add items below) —</option>
              {orders.map((o) => <option key={o.id} value={o.id}>{o.number} · {o.party?.name} · {idate(o.date)} · {o.status}</option>)}
            </select>
          </Field>
          <Field label="Warehouse">
            <select required value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}>
              {(bundle.warehouses || []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="Party's invoice / DC no."><input value={form.partyDocNo} onChange={(e) => setForm({ ...form, partyDocNo: e.target.value })} /></Field>
          <Field label="E-way bill no."><input value={form.ewayBillNo} onChange={(e) => setForm({ ...form, ewayBillNo: e.target.value })} /></Field>
          <Field label="LR / docket no."><input value={form.lrNo} onChange={(e) => setForm({ ...form, lrNo: e.target.value })} /></Field>
        </div></div>
      </section>

      <section className="form-section">
        <h3>Weighment</h3>
        <div className="glass-card p-5 flex flex-wrap gap-3 items-center text-sm text-[var(--card-ink)]">
          <button type="button" className={`pill ${form.weighmentRequired ? "pill-dark" : "!bg-white/50"}`} onClick={() => setForm({ ...form, weighmentRequired: true })}>Weighment required → send to weighbridge</button>
          <button type="button" className={`pill ${!form.weighmentRequired ? "pill-dark" : "!bg-white/50"}`} onClick={() => setForm({ ...form, weighmentRequired: false })}>No weighment → direct to warehouse</button>
          <span className="opacity-70">
            {form.weighmentRequired
              ? sale ? "Empty weight → load → loaded weight. Net weight becomes the invoice quantity of the weighed item." : "Loaded weight → unload → empty weight. Net weight becomes the GRN quantity of the weighed item."
              : sale ? "After loading, the office enters the loaded quantities and the invoice is created." : "After unloading, the office enters the received quantities and the GRN is created."}
          </span>
        </div>
      </section>

      <section className="form-section">
        <h3>Items</h3>
        <div className="glass-card p-5 text-[var(--card-ink)]">
          {form.lines.length === 0 && <div className="text-sm opacity-70 mb-3">Choose an order above, or add items manually.</div>}
          {form.lines.length > 0 && (
            <table className="data-table min-w-full text-sm">
              <thead><tr>
                <th className="text-left">Item</th><th className="text-left">Unit</th><th className="text-left">Expected qty</th><th className="text-left">Rate ₹</th>
                {form.weighmentRequired && <th className="text-left">Weighed item</th>}
                <th />
              </tr></thead>
              <tbody>
                {form.lines.map((l, i) => (
                  <tr key={i}>
                    <td>{l.name}</td>
                    <td>{l.uomCode || "—"}</td>
                    <td><input type="number" min="0.001" step="0.001" className="!w-32" value={l.expectedQty} onChange={(e) => setLine(i, { expectedQty: e.target.value })} /></td>
                    <td><input type="number" min="0" step="0.01" className="!w-32" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></td>
                    {form.weighmentRequired && (
                      <td>
                        {isWeightUnit(l.uomCode)
                          ? <label className="inline-flex items-center gap-2"><input type="radio" name="weighed" className="!w-auto" checked={Boolean(l.byWeight)} onChange={() => setWeighed(i)} /> by weight</label>
                          : <span className="text-xs opacity-60">counted (qty as entered)</span>}
                      </td>
                    )}
                    <td><Button type="button" variant="ghost" className="!text-[var(--card-ink)]" onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, idx) => idx !== i) }))}>×</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <Field label="Add item">
              <select value="" onChange={(e) => addProduct(e.target.value)}>
                <option value="">— product —</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name} ({p.uom?.code})</option>)}
              </select>
            </Field>
            {form.weighmentRequired && (
              <span className="text-sm">{weighedLine ? <>Weighbridge net weight → quantity of <b>{weighedLine.name}</b> ({weighedLine.uomCode})</> : <b className="text-red-600">Mark one item (KG / QTL / MT) as weighed</b>}</span>
            )}
          </div>
        </div>
      </section>

      <section className="form-section">
        <h3>Remarks</h3>
        <div className="glass-card p-5"><textarea rows={2} value={form.officeRemarks} onChange={(e) => setForm({ ...form, officeRemarks: e.target.value })} /></div>
      </section>

      <div className="form-dock">
        <Link to="/gate/office" className="pill">Back</Link>
        <button type="submit" className="pill pill-dark" disabled={saving || !form.lines.length}>
          {saving ? "Saving…" : form.weighmentRequired ? "Save & send to weighbridge" : sale ? "Save & send for loading" : "Save & send for unloading"}
        </button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ Weighbridge

export function WeighRow({ entry, second, onDone }) {
  const [weight, setWeight] = useState("");
  const [deduction, setDeduction] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [live, setLive] = useState(null); // { value, stable } while reading the scale
  const [fromScale, setFromScale] = useState(false);
  const sale = isSale(entry);

  async function readScale() {
    setErr("");
    setLive({ value: null, stable: 0 });
    try {
      const cfg = await loadScaleSettings();
      const v = await readStableWeight({ ...cfg, onReading: (value, stable) => setLive({ value, stable }) });
      setWeight(String(Math.round(v)));
      setFromScale(true);
    } catch (e) {
      if (/No port selected|cancel/i.test(e.message)) forgetPort();
      else setErr(e.message);
    } finally { setLive(null); }
  }
  const first = Number(entry.firstWeight || 0);
  const w = Number(weight || 0);
  const gross = sale ? w : first;
  const tare = sale ? first : w;
  const net = second && w ? gross - tare - Number(deduction || 0) : null;
  const weighed = entry.lines?.find((l) => l.byWeight);
  const factor = weighed ? WEIGHT_UOMS[String(weighed.uomCode || "").toUpperCase()] || 1 : 1;
  const label = second ? (sale ? "Loaded weight (kg)" : "Empty weight (kg)") : (sale ? "Empty weight (kg)" : "Loaded weight (kg)");

  async function save() {
    setBusy(true); setErr("");
    try {
      const r = await api(`/weighment/${entry.id}/${second ? "second" : "first"}`, { method: "POST", body: { weight: w, ...(second && deduction ? { deductionKg: Number(deduction) } : {}) } });
      if (second && r.variancePct != null && Math.abs(r.variancePct) >= 2) {
        alertDialog({ title: `Net weight differs by ${r.variancePct > 0 ? "+" : ""}${r.variancePct}%`, message: `${r.data.resultNumber} was created from the weighbridge net weight. Please check it before confirming.`, tone: "warning" });
      }
      onDone(r.data);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <Card className="!p-4">
      <div className="flex flex-wrap justify-between gap-2 mb-2 text-[var(--card-ink)]">
        <div>
          <span className="font-bold text-lg">{entry.vehicleNo || "—"}</span>
          <span className="ml-2 text-sm opacity-70">{entry.number}{entry.weighSlipNo ? ` · ${entry.weighSlipNo}` : ""}</span>
        </div>
        <span className="text-sm">{sale ? "Sales dispatch" : "Purchase receipt"} · {entry.party?.name} {entry.refNumber ? `· ${entry.refNumber}` : ""}</span>
      </div>
      <div className="text-xs text-[var(--card-muted)] mb-3">
        {weighed ? <>Weighed item: <b>{weighed.product?.name}</b> · expected {qty(weighed.expectedQty)} {weighed.uomCode}</> : null}
        {second && <> · 1st weight ({sale ? "empty" : "loaded"}) <b>{kg(entry.firstWeight)}</b> at {dt(entry.firstWeightAt)}</>}
      </div>
      {err && <div className="text-sm text-red-600 mb-2">{err}</div>}
      <div className="flex flex-wrap items-end gap-3">
        <Field label={<>{label}{fromScale && <span className="scale-badge">from scale</span>}</>}><input type="number" min="1" step="1" className="!w-40 !text-lg !font-bold" value={weight} onChange={(e) => { setWeight(e.target.value); setFromScale(false); }} /></Field>
        {serialSupported() && (
          <Button variant="glass" type="button" disabled={Boolean(live) || busy} onClick={readScale} title="Read the weight from the weighbridge indicator">
            {live ? (live.value == null ? "Waiting for scale…" : <span className="tabular-nums">{Math.round(live.value)} kg · {live.stable >= 2 ? "settling" : "moving"}</span>) : "⚖ Read from scale"}
          </Button>
        )}
        {second && <Field label="Deduction kg (bags, moisture…)"><input type="number" min="0" step="1" className="!w-40" value={deduction} onChange={(e) => setDeduction(e.target.value)} /></Field>}
        {second && net != null && (
          <div className="text-sm text-[var(--card-ink)] pb-2">
            Gross {kg(gross)} − Tare {kg(tare)}{Number(deduction) ? ` − ${kg(deduction)}` : ""} = <b className={net > 0 ? "" : "text-red-600"}>Net {kg(net)}</b>
            {weighed && net > 0 && factor !== 1 ? <> = <b>{qty(net / factor)} {weighed.uomCode}</b></> : null}
          </div>
        )}
        <Button disabled={busy || !w} onClick={save}>{busy ? "Saving…" : second ? (sale ? "Save & create invoice" : "Save & create GRN") : "Save 1st weight"}</Button>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ Printable weighment slip

export function WeighSlipPage() {
  const { id } = useParams();
  const { company } = useAuth();
  const [e, setE] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api(`/gate/entries/${id}`).then((r) => setE(r.data)).catch((x) => setError(x.message)); }, [id]);
  if (error) return <ErrorText error={error} />;
  if (!e) return <PageLoader label="Loading…" />;
  const sale = isSale(e);
  const Row = ({ k, v }) => (
    <tr><td className="py-1.5 pr-6 text-slate-500 whitespace-nowrap">{k}</td><td className="py-1.5 font-semibold">{v || "—"}</td></tr>
  );
  return (
    <div>
      <div className="flex gap-2 mb-4 print:hidden">
        <Button onClick={() => window.print()}>Print</Button>
        <Button variant="glass" onClick={() => window.history.back()}>Back</Button>
      </div>
      <div className="bg-white text-slate-900 rounded-2xl p-8 max-w-2xl mx-auto shadow print:shadow-none print:p-0">
        <div className="text-center border-b pb-3 mb-4">
          <div className="text-xl font-bold">{company?.tradeName || company?.legalName || company?.name || ""}</div>
          <div className="text-sm uppercase tracking-widest mt-1">Weighment slip</div>
        </div>
        <table className="w-full text-sm">
          <tbody>
            <Row k="Slip no." v={e.weighSlipNo} />
            <Row k="Gate pass" v={e.number} />
            <Row k="Vehicle no." v={e.vehicleNo} />
            <Row k="Driver" v={[e.driverName, e.driverPhone].filter(Boolean).join(" · ")} />
            <Row k={sale ? "Customer" : "Supplier"} v={e.party?.name} />
            <Row k={sale ? "Sales order" : "Purchase order"} v={e.refNumber} />
            <Row k="Material" v={e.lines?.find((l) => l.byWeight)?.product?.name || e.material} />
            <Row k="Party invoice / DC" v={e.partyDocNo} />
          </tbody>
        </table>
        <table className="w-full text-sm mt-5 border">
          <thead className="bg-slate-100"><tr><th className="text-left p-2">Weighment</th><th className="text-left p-2">Date & time</th><th className="text-right p-2">Weight</th></tr></thead>
          <tbody>
            <tr className="border-t"><td className="p-2">1st — {sale ? "empty (tare)" : "loaded (gross)"}</td><td className="p-2">{dt(e.firstWeightAt)}</td><td className="p-2 text-right font-semibold">{kg(e.firstWeight)}</td></tr>
            <tr className="border-t"><td className="p-2">2nd — {sale ? "loaded (gross)" : "empty (tare)"}</td><td className="p-2">{dt(e.secondWeightAt)}</td><td className="p-2 text-right font-semibold">{kg(e.secondWeight)}</td></tr>
            <tr className="border-t"><td className="p-2" colSpan={2}>Gross weight</td><td className="p-2 text-right">{kg(e.grossWeight)}</td></tr>
            <tr className="border-t"><td className="p-2" colSpan={2}>Tare weight</td><td className="p-2 text-right">{kg(e.tareWeight)}</td></tr>
            {Number(e.deductionKg) > 0 && <tr className="border-t"><td className="p-2" colSpan={2}>Deduction</td><td className="p-2 text-right">{kg(e.deductionKg)}</td></tr>}
            <tr className="border-t bg-slate-50"><td className="p-2 font-bold" colSpan={2}>NET WEIGHT</td><td className="p-2 text-right text-lg font-bold">{kg(e.netWeight)}</td></tr>
          </tbody>
        </table>
        {e.resultNumber && <div className="text-sm mt-3">{sale ? "Sales invoice" : "GRN"}: <b>{e.resultNumber}</b></div>}
        <div className="grid grid-cols-3 gap-6 mt-14 text-xs text-center">
          <div className="border-t pt-1">Weighbridge operator</div>
          <div className="border-t pt-1">Driver</div>
          <div className="border-t pt-1">Authorised signatory</div>
        </div>
      </div>
    </div>
  );
}
