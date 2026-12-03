import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { QC_DEDUCT_METHODS, QC_PARAM_KINDS, evaluateQcForm, evaluateQcReading } from "@erp/shared";
import { Button, Card, ErrorText, Field, PageHeader, Status, Table, idate, inr } from "../../components/ui.jsx";
import { PageLoader } from "../../components/Loading.jsx";
import { confirmDialog, toast } from "../../components/Feedback.jsx";
import { useAuth } from "../../context/AuthContext.jsx";

const SOURCE = { GRN: { label: "Goods receipt", path: "/purchase/grns" }, WORK_ORDER: { label: "Production", path: "/production/work-orders" } };
const qcLabel = (s) => (s === "PENDING" ? "UNDER QC" : s);
const fmt = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
/** "5 – 10 %", "≤ 2 %", "≥ 18 %" */
export function bandText(p) {
  const u = p.unit ? ` ${p.unit}` : "";
  const min = fmt(p.minValue), max = fmt(p.maxValue);
  if (p.kind === "PASS_FAIL") return "Pass";
  if (p.kind === "TEXT") return "—";
  if (min !== null && max !== null) return `${min} – ${max}${u}`;
  if (max !== null) return `≤ ${max}${u}`;
  if (min !== null) return `≥ ${min}${u}`;
  return "—";
}
export function rejectText(p) {
  const u = p.unit ? ` ${p.unit}` : "";
  if (p.kind === "PASS_FAIL") return "Fail";
  const parts = [fmt(p.rejectAbove) !== null && `> ${fmt(p.rejectAbove)}${u}`, fmt(p.rejectBelow) !== null && `< ${fmt(p.rejectBelow)}${u}`].filter(Boolean);
  return parts.join(" or ") || "—";
}
const RESULT = { OK: ["OK", "is-ok"], DEDUCT: ["Deduct", "is-deduct"], REJECT: ["Reject", "is-reject"], OUT: ["Out of range", "is-deduct"], MISSING: ["Enter value", "is-missing"] };
function ResultChip({ r, uom }) {
  const [label, cls] = RESULT[r.result] || ["—", ""];
  return (
    <span className={`qc-res ${cls}`}>
      {label}
      {r.dedQty ? ` · ${r.dedQty} ${uom || ""}` : ""}{r.dedAmt ? ` · ${inr(r.dedAmt)}` : ""}
    </span>
  );
}

/** Readings grid for a form-based inspection (live while pending, read-only after). */
function FormReadings({ row, readings, setReadings, pending, accepted }) {
  const params = Array.isArray(row.params) ? row.params : [];
  const uom = row.product?.uom?.code;
  const evaln = evaluateQcForm(params, readings, { qty: accepted, rate: Number(row.unitRate) });
  return (
    <>
      <div className="overflow-auto">
        <table className="data-table min-w-full text-sm qc-grid">
          <thead><tr><th className="text-left">Parameter</th><th className="text-left">Acceptable</th><th className="text-left">Reject if</th><th className="text-left">Deduction rule</th><th className="text-left">Reading</th><th className="text-left">Result</th></tr></thead>
          <tbody>
            {evaln.rows.map(({ param: p, ...r }) => (
              <tr key={p.id}>
                <td><b>{p.name}</b>{p.spec ? <div className="text-xs opacity-70">{p.spec}</div> : null}</td>
                <td>{bandText(p)}</td>
                <td>{rejectText(p)}</td>
                <td className="text-xs">{p.kind === "NUMBER" && p.deductMethod !== "NONE" ? `${{ WEIGHT: "Weight cut", VALUE_PCT: "Price cut", RATE: "₹ claim" }[p.deductMethod]} ${p.deductMethod === "RATE" ? `₹${p.deductFactor}/unit` : `${p.deductFactor}:1`}` : "—"}</td>
                <td>
                  {p.kind === "PASS_FAIL" ? (
                    <div className="qc-pf">
                      {["PASS", "FAIL"].map((v) => <button key={v} type="button" disabled={!pending} className={readings[p.id] === v ? (v === "PASS" ? "is-pass" : "is-fail") : ""} onClick={() => setReadings({ ...readings, [p.id]: v })}>{v === "PASS" ? "Pass" : "Fail"}</button>)}
                    </div>
                  ) : (
                    <span className="flex items-center gap-1">
                      <input className="!w-28" disabled={!pending} type={p.kind === "NUMBER" ? "number" : "text"} step="any" value={readings[p.id] ?? ""} onChange={(e) => setReadings({ ...readings, [p.id]: e.target.value })} placeholder={p.mandatory === false ? "optional" : ""} />
                      {p.unit && <small>{p.unit}</small>}
                    </span>
                  )}
                </td>
                <td>{p.kind === "TEXT" ? "" : <ResultChip r={r} uom={uom} />}{r.message && r.result !== "OK" ? <div className="text-[11px] opacity-70">{r.message}</div> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="qc-summary">
        <div><span>Weight cut</span><b>{evaln.dedQty} {uom}</b><small>{inr(evaln.weightValue)} at {inr(row.unitRate)}/{uom}</small></div>
        <div><span>Price cut</span><b>{inr(evaln.dedAmt)}</b></div>
        <div><span>Total deduction</span><b>{inr(evaln.totalDeduction)}</b><small>+ GST on the note</small></div>
        <div><span>Net accepted</span><b>{Math.round((accepted - evaln.dedQty) * 1000) / 1000} {uom}</b></div>
      </div>
      {evaln.reject && <div className="qc-reject-banner">✕ A parameter is beyond its rejection limit. Reject the lot (Reject all), or accept it and write the reason in Remarks.</div>}
    </>
  );
}

export function QcQueuePage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "PENDING";
  const [rows, setRows] = useState(null);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  useEffect(() => { api("/qc/summary").then((r) => setSummary(r.data)).catch(() => {}); }, []);
  useEffect(() => {
    setRows(null);
    api(`/qc/inspections${tab === "ALL" ? "" : `?status=${tab}`}`).then((r) => setRows(r.data)).catch((e) => setError(e.message));
  }, [tab]);
  return (
    <div>
      <PageHeader title="Quality control" subtitle="Goods of QC-controlled items wait here after a GRN or production. Until passed they cannot be sold, issued or transferred." actions={<Link className="pill" to="/qc/report">Quality scorecard</Link>} />
      {summary && (
        <div className="kpi-grid mb-4">
          <div className="kpi-tile"><div className="kpi-label">Waiting for inspection</div><div className="kpi-value">{summary.pending}</div></div>
          <div className="kpi-tile"><div className="kpi-label">Inspected (12 months)</div><div className="kpi-value">{summary.inspected}</div></div>
          <div className="kpi-tile"><div className="kpi-label">Accepted quantity</div><div className="kpi-value">{summary.passRate == null ? "—" : `${summary.passRate}%`}</div><div className={`kpi-sub ${summary.passRate != null && summary.passRate < 95 ? "is-bad" : "is-good"}`}>of everything inspected</div></div>
        </div>
      )}
      <div className="seg mb-3">
        {[["PENDING", "Waiting"], ["PASSED", "Passed"], ["PARTIAL", "Partly rejected"], ["FAILED", "Failed"], ["ALL", "All"]].map(([k, l]) => (
          <button key={k} type="button" className={tab === k ? "is-active" : ""} onClick={() => setParams({ tab: k })}>{l}</button>
        ))}
      </div>
      <ErrorText error={error} />
      {!rows ? <PageLoader label="Loading inspections…" /> : (
        <Table
          exportName={`QC ${tab}`}
          rows={rows}
          onRowClick={(r) => navigate(`/qc/${r.id}`)}
          columns={[
            { key: "number", label: "QC no." },
            { key: "createdAt", label: "Received", render: (r) => idate(r.createdAt) },
            { key: "source", label: "From", render: (r) => `${SOURCE[r.sourceType]?.label || r.sourceType} ${r.sourceNumber || ""}` },
            { key: "party", label: "Supplier", render: (r) => r.party || "—" },
            { key: "product", label: "Item", render: (r) => <b>{r.product?.name}</b> },
            { key: "batchNo", label: "Batch", render: (r) => r.batchNo || "—" },
            { key: "qty", label: "Qty", render: (r) => `${Number(r.qty)} ${r.product?.uom?.code || ""}` },
            { key: "result", label: "Accepted / rejected", render: (r) => (r.status === "PENDING" ? "—" : `${Number(r.acceptedQty)} / ${Number(r.rejectedQty)}`) },
            { key: "status", label: "Status", render: (r) => <Status value={qcLabel(r.status)} /> },
          ]}
        />
      )}
    </div>
  );
}

export function QcInspectionPage() {
  const { id } = useParams();
  const { has } = useAuth();
  const navigate = useNavigate();
  const [row, setRow] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [readings, setReadings] = useState({});

  async function load() {
    const r = await api(`/qc/inspections/${id}`);
    setRow(r.data);
    setReadings(Object.fromEntries((Array.isArray(r.data.readings) ? r.data.readings : []).map((x) => [x.paramId, x.value])));
    const qty = Number(r.data.qty);
    setForm({
      acceptedQty: qty, rejectedQty: 0, remarks: r.data.remarks || "", returnToSupplier: r.data.sourceType === "GRN", createDebitNote: r.data.sourceType === "GRN",
      params: (Array.isArray(r.data.params) ? r.data.params : []).map((p) => ({ ...p, result: p.result || "", pass: p.pass ?? null })),
      rejectedSerials: [],
    });
  }
  useEffect(() => { load().catch((e) => setError(e.message)); }, [id]);
  if (error && !row) return <div className="text-red-600">{error}</div>;
  if (!row || !form) return <PageLoader label="Loading inspection…" />;

  const qty = Number(row.qty);
  const pending = row.status === "PENDING";
  const serial = row.product?.trackingMode === "SERIAL";
  const setQty = (acc) => {
    const a = Math.max(0, Math.min(qty, Number(acc)));
    setForm({ ...form, acceptedQty: a, rejectedQty: Math.round((qty - a) * 1000) / 1000 });
  };
  const anyFail = form.params.some((p) => p.pass === false);

  async function submit() {
    if (Number(form.rejectedQty) > 0 && !(await confirmDialog({ title: `Reject ${form.rejectedQty} ${row.product?.uom?.code || ""}?`, message: form.returnToSupplier ? "Rejected stock is set aside and a draft purchase return is created for the supplier." : "Rejected stock is set aside (not sellable). Scrap it later with a stock adjustment.", confirmText: "Record result" }))) return;
    setBusy(true);
    try {
      await api(`/qc/inspections/${id}/record`, {
        method: "POST", silent: true,
        body: {
          acceptedQty: Number(form.acceptedQty), rejectedQty: Number(form.rejectedQty), remarks: form.remarks || undefined,
          params: form.params, returnToSupplier: form.returnToSupplier && Number(form.rejectedQty) > 0,
          ...(row.templateId ? { readings, createDebitNote: form.createDebitNote } : {}),
          ...(serial && form.rejectedSerials.length ? { rejectedSerials: form.rejectedSerials } : {}),
        },
      });
      toast.success("Inspection recorded — accepted stock is now available");
      await load();
    } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader
        title={`${row.number} · ${row.product?.name}`}
        subtitle={`${SOURCE[row.sourceType]?.label || row.sourceType} ${row.sourceNumber || ""}${row.party ? ` from ${row.party}` : ""} · ${qty} ${row.product?.uom?.code || ""} in ${row.warehouse}${row.batchNo ? ` · batch ${row.batchNo}` : ""}`}
        actions={<>
          {SOURCE[row.sourceType] && <Link className="pill" to={`${SOURCE[row.sourceType].path}/${row.sourceId}`}>Open {row.sourceNumber}</Link>}
          <Button variant="glass" onClick={() => navigate("/qc")}>QC queue</Button>
        </>}
      />
      <div className="flex flex-wrap gap-2 mb-4">
        <Status value={qcLabel(row.status)} />
        {!pending && <span className="crumb-chip">Accepted {Number(row.acceptedQty)} · Rejected {Number(row.rejectedQty)}</span>}
        {row.inspectedBy && <span className="crumb-chip">By {row.inspectedBy} · {idate(row.inspectedAt)}</span>}
        {row.purchaseReturn && <Link className="crumb-chip" to={`/purchase/returns/${row.purchaseReturn.id}`}>Return {row.purchaseReturn.number} · {row.purchaseReturn.status}</Link>}
        {row.templateName && <span className="crumb-chip">QC form: {row.templateName}</span>}
        {Number(row.deductionAmount) > 0 && <span className="crumb-chip">Deduction {Number(row.deductionQty) ? `${Number(row.deductionQty)} ${row.product?.uom?.code} · ` : ""}{inr(row.deductionAmount)}</span>}
        {row.debitNote && <Link className="crumb-chip" to={`/purchase/returns/${row.debitNote.id}`}>Deduction note {row.debitNote.number} · {inr(row.debitNote.grandTotal)} · {row.debitNote.status.toLowerCase()}</Link>}
      </div>
      {row.templateId && (
        <Card className="mb-4">
          <h2 className="font-bold mb-3">Test results · {row.templateName}</h2>
          <FormReadings row={row} readings={readings} setReadings={setReadings} pending={pending} accepted={pending ? Number(form.acceptedQty) : Number(row.acceptedQty)} />
        </Card>
      )}
      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-4">
        <Card>
          <h2 className="font-bold mb-3">{row.templateId ? "Remarks" : "Checklist"}</h2>
          {!row.templateId && form.params.length === 0 && <p className="text-sm text-[var(--card-muted)]">No checklist set for this item — map a QC form on the PO line or the product. You can still record the result.</p>}
          {!row.templateId && <div className="flex flex-col gap-2">
            {form.params.map((p, i) => (
              <div key={i} className="qc-param">
                <div className="min-w-0"><b>{p.name}</b>{p.spec && <div className="text-xs text-[var(--card-muted)]">Spec: {p.spec}</div>}</div>
                <input disabled={!pending} value={p.result} placeholder="Observed" onChange={(e) => setForm({ ...form, params: form.params.map((x, j) => (j === i ? { ...x, result: e.target.value } : x)) })} />
                <div className="qc-pf">
                  {[[true, "Pass"], [false, "Fail"]].map(([v, l]) => (
                    <button key={l} type="button" disabled={!pending} className={p.pass === v ? (v ? "is-pass" : "is-fail") : ""} onClick={() => setForm({ ...form, params: form.params.map((x, j) => (j === i ? { ...x, pass: v } : x)) })}>{l}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>}
          <Field label="Remarks" className="mt-3"><textarea rows={2} disabled={!pending} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
        </Card>
        <Card>
          <h2 className="font-bold mb-3">Result</h2>
          {anyFail && pending && Number(form.rejectedQty) === 0 && <div className="text-sm text-amber-700 mb-2">A parameter failed — reject some or all of the quantity?</div>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Accepted"><input type="number" min="0" max={qty} step={serial ? 1 : 0.001} disabled={!pending} value={form.acceptedQty} onChange={(e) => setQty(e.target.value)} /></Field>
            <Field label="Rejected"><input type="number" min="0" max={qty} step={serial ? 1 : 0.001} disabled={!pending} value={form.rejectedQty} onChange={(e) => setQty(qty - Number(e.target.value))} /></Field>
          </div>
          {pending && (
            <div className="flex gap-2 mt-2">
              <button type="button" className="pill !py-1 !text-xs" onClick={() => setQty(qty)}>Accept all</button>
              <button type="button" className="pill !py-1 !text-xs" onClick={() => setQty(0)}>Reject all</button>
            </div>
          )}
          {serial && pending && Number(form.rejectedQty) > 0 && (
            <div className="mt-3">
              <div className="text-xs font-bold uppercase text-[var(--card-muted)] mb-1">Which units are rejected? ({form.rejectedSerials.length}/{form.rejectedQty})</div>
              <div className="lot-serials">
                {row.lots.filter((l) => l.serialNo).map((l) => (
                  <label key={l.id} className={`serial-chip ${form.rejectedSerials.includes(l.serialNo) ? "is-on" : ""}`}>
                    <input type="checkbox" checked={form.rejectedSerials.includes(l.serialNo)} onChange={(e) => setForm({ ...form, rejectedSerials: e.target.checked ? [...form.rejectedSerials, l.serialNo] : form.rejectedSerials.filter((x) => x !== l.serialNo) })} />
                    {l.serialNo}
                  </label>
                ))}
              </div>
            </div>
          )}
          {row.sourceType === "GRN" && pending && (
            <label className="flex items-center gap-2 mt-3 text-sm normal-case tracking-normal">
              <input type="checkbox" className="!w-auto" checked={form.returnToSupplier} onChange={(e) => setForm({ ...form, returnToSupplier: e.target.checked })} />
              Create a draft purchase return for rejected quantity
            </label>
          )}
          {row.templateId && row.sourceType === "GRN" && pending && (
            <label className="flex items-center gap-2 mt-2 text-sm normal-case tracking-normal">
              <input type="checkbox" className="!w-auto" checked={form.createDebitNote} onChange={(e) => setForm({ ...form, createDebitNote: e.target.checked })} />
              Raise a deduction note to the supplier for the quality deduction
            </label>
          )}
          {pending && has("qc.manage") && <Button className="mt-4" disabled={busy} onClick={submit}>{busy ? "Saving…" : "Record inspection"}</Button>}
          {!pending && <p className="text-sm text-[var(--card-muted)] mt-3">Accepted stock is available for sale. Rejected stock is held separately — returns to the supplier and scrap adjustments use it first.</p>}
        </Card>
      </div>
    </div>
  );
}

export function QcReportPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api("/qc/summary").then((r) => setData(r.data)).catch((e) => setError(e.message)); }, []);
  const cols = [
    { key: "name", label: "Name", render: (r) => <b>{r.name}</b> },
    { key: "inspections", label: "Inspections" },
    { key: "qty", label: "Inspected qty" },
    { key: "accepted", label: "Accepted" },
    { key: "rejected", label: "Rejected" },
    { key: "passRate", label: "Accepted %", render: (r) => <span className={r.passRate < 95 ? "text-red-700 font-bold" : "text-emerald-700 font-bold"}>{r.passRate}%</span> },
  ];
  return (
    <div>
      <PageHeader title="Quality scorecard" subtitle="Acceptance rate of inspected goods over the last 12 months — worst first." />
      <ErrorText error={error} />
      {!data ? <PageLoader label="Loading…" /> : (
        <div className="grid xl:grid-cols-2 gap-4">
          <div><h2 className="font-bold mb-2">By supplier</h2><Table exportName="QC by supplier" rows={data.bySupplier.map((r, i) => ({ ...r, id: i }))} columns={cols} /></div>
          <div><h2 className="font-bold mb-2">By item</h2><Table exportName="QC by item" rows={data.byProduct.map((r, i) => ({ ...r, id: i }))} columns={cols} /></div>
        </div>
      )}
    </div>
  );
}


// ================================================================== QC forms (templates)

const blankParam = () => ({ name: "", unit: "%", kind: "NUMBER", spec: "", minValue: "", maxValue: "", rejectBelow: "", rejectAbove: "", deductMethod: "NONE", deductFactor: 1, mandatory: true });

export function QcFormsPage() {
  const navigate = useNavigate();
  const { has } = useAuth();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api("/qc/templates").then((r) => setRows(r.data)).catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="QC forms" subtitle="Build the test sheet for each kind of material — parameters, acceptable range, deduction rule and rejection limit. Map a form on the PO line (or as the item's default) and the GRN's inspection uses it." actions={has("qc.manage") && <Link className="pill pill-dark" to="/qc/forms/new">+ New QC form</Link>} />
      <ErrorText error={error} />
      {!rows ? <PageLoader /> : (
        <Table exportName="QC forms" rows={rows} onRowClick={(r) => navigate(`/qc/forms/${r.id}`)} columns={[
          { key: "name", label: "Form", render: (r) => <b>{r.name}</b> },
          { key: "params", label: "Parameters", render: (r) => <span className="text-xs">{r.params.map((p) => p.name).join(" · ")}</span> },
          { key: "deduct", label: "With deductions", render: (r) => r.params.filter((p) => p.deductMethod !== "NONE").length },
          { key: "products", label: "Items using it", render: (r) => r.products },
          { key: "poLines", label: "PO lines", render: (r) => r.poLines },
          { key: "isActive", label: "Status", render: (r) => <Status value={r.isActive ? "ACTIVE" : "INACTIVE"} /> },
        ]} />
      )}
    </div>
  );
}

export function QcFormEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { has } = useAuth();
  const [t, setT] = useState(null);
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState({ qty: 10000, rate: 45, values: {} });
  useEffect(() => {
    if (!id) { setT({ name: "", description: "", isActive: true, params: [blankParam()] }); return; }
    api(`/qc/templates/${id}`).then((r) => setT({ ...r.data, params: r.data.params.map((p) => ({ ...p, unit: p.unit || "", spec: p.spec || "", minValue: p.minValue ?? "", maxValue: p.maxValue ?? "", rejectBelow: p.rejectBelow ?? "", rejectAbove: p.rejectAbove ?? "", deductFactor: Number(p.deductFactor) })) }))
      .catch((e) => toast.error(e.message));
  }, [id]);
  if (!t) return <PageLoader />;
  const canEdit = has("qc.manage");
  const setP = (i, patch) => setT({ ...t, params: t.params.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const move = (i, d) => { const ps = [...t.params]; const [x] = ps.splice(i, 1); ps.splice(i + d, 0, x); setT({ ...t, params: ps }); };
  const n = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

  async function save() {
    setSaving(true);
    try {
      const body = {
        name: t.name, description: t.description || null, isActive: t.isActive,
        params: t.params.filter((p) => p.name.trim()).map((p) => ({
          name: p.name.trim(), unit: p.unit || null, kind: p.kind, spec: p.spec || null,
          minValue: n(p.minValue), maxValue: n(p.maxValue), rejectBelow: n(p.rejectBelow), rejectAbove: n(p.rejectAbove),
          deductMethod: p.kind === "NUMBER" ? p.deductMethod : "NONE", deductFactor: Number(p.deductFactor || 0), mandatory: p.mandatory !== false,
        })),
      };
      const r = await api(id ? `/qc/templates/${id}` : "/qc/templates", { method: id ? "PUT" : "POST", body, silent: true });
      toast.success("QC form saved");
      if (!id) navigate(`/qc/forms/${r.data.id}`, { replace: true });
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  }

  const tester = t.params.map((p, i) => ({ ...p, id: `p${i}`, minValue: n(p.minValue), maxValue: n(p.maxValue), rejectBelow: n(p.rejectBelow), rejectAbove: n(p.rejectAbove) }));
  const evaln = evaluateQcForm(tester, test.values, { qty: Number(test.qty), rate: Number(test.rate) });

  return (
    <div>
      <PageHeader title={id ? t.name || "QC form" : "New QC form"} subtitle="One row per test. Inside the acceptable range = no deduction; outside it = deduction by the rule; beyond the rejection limit = reject." actions={<>
        <Link className="pill" to="/qc/forms">All forms</Link>
        {canEdit && <Button disabled={saving} onClick={save}>{saving ? "Saving…" : "Save form"}</Button>}
      </>} />
      <div className="glass-card p-4 mb-4 grid md:grid-cols-[1fr_2fr_auto] gap-3 items-end">
        <Field label="Form name"><input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} placeholder="Soybean seed (FAQ)" /></Field>
        <Field label="Description"><input value={t.description || ""} onChange={(e) => setT({ ...t, description: e.target.value })} placeholder="Incoming seed quality as per contract" /></Field>
        <Field label="Status"><select value={t.isActive ? "1" : "0"} onChange={(e) => setT({ ...t, isActive: e.target.value === "1" })}><option value="1">Active</option><option value="0">Inactive</option></select></Field>
      </div>
      <div className="glass-card overflow-auto mb-3">
        <table className="data-table min-w-full text-sm qc-builder">
          <thead><tr><th>#</th><th className="text-left">Parameter</th><th>Type</th><th>Unit</th><th>Accept min</th><th>Accept max</th><th>Reject below</th><th>Reject above</th><th>Deduction</th><th>Factor</th><th>Must fill</th><th /></tr></thead>
          <tbody>
            {t.params.map((p, i) => {
              const num = p.kind === "NUMBER";
              return (
                <tr key={i}>
                  <td className="text-center">
                    <div className="flex flex-col">
                      <button type="button" disabled={i === 0} onClick={() => move(i, -1)}>▲</button>
                      <button type="button" disabled={i === t.params.length - 1} onClick={() => move(i, 1)}>▼</button>
                    </div>
                  </td>
                  <td><input value={p.name} onChange={(e) => setP(i, { name: e.target.value })} placeholder="Moisture" /><input className="mt-1 !text-xs" value={p.spec} onChange={(e) => setP(i, { spec: e.target.value })} placeholder="Method / note (optional)" /></td>
                  <td><select value={p.kind} onChange={(e) => setP(i, { kind: e.target.value })}>{Object.entries(QC_PARAM_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                  <td><input className="!w-16" disabled={!num} value={p.unit} onChange={(e) => setP(i, { unit: e.target.value })} /></td>
                  {["minValue", "maxValue", "rejectBelow", "rejectAbove"].map((k) => <td key={k}><input className="!w-20" type="number" step="any" disabled={!num} value={p[k]} onChange={(e) => setP(i, { [k]: e.target.value })} /></td>)}
                  <td><select disabled={!num} value={p.deductMethod} onChange={(e) => setP(i, { deductMethod: e.target.value })} title={QC_DEDUCT_METHODS[p.deductMethod]}>{Object.entries({ NONE: "None", WEIGHT: "Weight cut", VALUE_PCT: "Price cut %", RATE: "₹ claim" }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                  <td><input className="!w-20" type="number" step="any" min="0" disabled={!num || p.deductMethod === "NONE"} value={p.deductFactor} onChange={(e) => setP(i, { deductFactor: e.target.value })} title={p.deductMethod === "RATE" ? "₹ per unit of quantity, per 1 unit of excess" : "1 = 1:1 (1% excess → 1% cut)"} /></td>
                  <td className="text-center"><input type="checkbox" className="!w-auto" checked={p.mandatory !== false} onChange={(e) => setP(i, { mandatory: e.target.checked })} /></td>
                  <td><button type="button" className="text-red-600 px-2" onClick={() => setT({ ...t, params: t.params.filter((_, j) => j !== i) })}>×</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Button variant="glass" onClick={() => setT({ ...t, params: [...t.params, blankParam()] })}>+ Add parameter</Button>
      <p className="text-xs text-[var(--card-muted)] mt-2">
        Factor: <b>Weight cut</b> 1 = every 1% above the limit cuts 1% of the quantity · <b>Price cut</b> 0.5 = every 1% above cuts 0.5% of the value · <b>Flat claim</b> = ₹ per unit of quantity for each 1 unit of excess (e.g. ₹0.20 per kg per 1%).
      </p>

      <Card className="mt-5">
        <h2 className="font-bold mb-1">Try it</h2>
        <p className="text-sm text-[var(--card-muted)] mb-3">Enter sample readings to see what the inspector will see.</p>
        <div className="flex flex-wrap gap-3 mb-3">
          <Field label="Quantity received"><input type="number" value={test.qty} onChange={(e) => setTest({ ...test, qty: e.target.value })} /></Field>
          <Field label="Rate ₹ per unit"><input type="number" value={test.rate} onChange={(e) => setTest({ ...test, rate: e.target.value })} /></Field>
        </div>
        <div className="flex flex-wrap gap-3 mb-3">
          {tester.filter((p) => p.kind !== "TEXT" && p.name).map((p) => (
            <Field key={p.id} label={`${p.name} (${bandText(p)})`}>
              {p.kind === "PASS_FAIL"
                ? <select value={test.values[p.id] || ""} onChange={(e) => setTest({ ...test, values: { ...test.values, [p.id]: e.target.value } })}><option value="">—</option><option value="PASS">Pass</option><option value="FAIL">Fail</option></select>
                : <input type="number" step="any" className="!w-32" value={test.values[p.id] ?? ""} onChange={(e) => setTest({ ...test, values: { ...test.values, [p.id]: e.target.value } })} />}
              {test.values[p.id] !== undefined && test.values[p.id] !== "" && <div className="mt-1"><ResultChip r={evaluateQcReading(p, test.values[p.id], { qty: Number(test.qty), rate: Number(test.rate) })} /></div>}
            </Field>
          ))}
        </div>
        <div className="qc-summary">
          <div><span>Weight cut</span><b>{evaln.dedQty}</b><small>{inr(evaln.weightValue)}</small></div>
          <div><span>Price cut</span><b>{inr(evaln.dedAmt)}</b></div>
          <div><span>Total deduction</span><b>{inr(evaln.totalDeduction)}</b></div>
          <div><span>Verdict</span><b className={evaln.reject ? "text-red-700" : ""}>{evaln.reject ? "Reject" : evaln.totalDeduction ? "Accept with deduction" : "Accept"}</b></div>
        </div>
      </Card>
    </div>
  );
}
