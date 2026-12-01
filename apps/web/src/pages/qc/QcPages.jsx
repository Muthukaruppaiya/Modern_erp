import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Button, Card, ErrorText, Field, PageHeader, Status, Table, idate } from "../../components/ui.jsx";
import { PageLoader } from "../../components/Loading.jsx";
import { confirmDialog, toast } from "../../components/Feedback.jsx";
import { useAuth } from "../../context/AuthContext.jsx";

const SOURCE = { GRN: { label: "Goods receipt", path: "/purchase/grns" }, WORK_ORDER: { label: "Production", path: "/production/work-orders" } };
const qcLabel = (s) => (s === "PENDING" ? "UNDER QC" : s);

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

  async function load() {
    const r = await api(`/qc/inspections/${id}`);
    setRow(r.data);
    const qty = Number(r.data.qty);
    setForm({
      acceptedQty: qty, rejectedQty: 0, remarks: r.data.remarks || "", returnToSupplier: r.data.sourceType === "GRN",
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
      </div>
      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-4">
        <Card>
          <h2 className="font-bold mb-3">Checklist</h2>
          {form.params.length === 0 && <p className="text-sm text-[var(--card-muted)]">No checklist set for this item — add one on the product page. You can still record the result.</p>}
          <div className="flex flex-col gap-2">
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
          </div>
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
