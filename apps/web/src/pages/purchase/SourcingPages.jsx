import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { localToday } from "@erp/shared";
import { api } from "../../services/api/client.js";
import { Button, Card, ErrorText, Field, Modal, PageHeader, Status, Table, idate, inr } from "../../components/ui.jsx";
import { PageLoader } from "../../components/Loading.jsx";
import { confirmDialog, promptDialog, toast } from "../../components/Feedback.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { useBundle } from "../../hooks/useBundle.js";

const PR_STATUS = { DRAFT: "DRAFT", PENDING_APPROVAL: "AWAITING APPROVAL", APPROVED: "APPROVED", SOURCING: "ON RFQ", ORDERED: "ORDERED", REJECTED: "REJECTED", CANCELLED: "CANCELLED" };
const PRIORITY = { LOW: "Low", NORMAL: "Normal", URGENT: "Urgent" };

function useData(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setError("");
    api(path).then((r) => live && setData(r.data)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [path, tick]);
  return { data, error, reload: () => setTick((t) => t + 1) };
}

// ================================================================== Purchase requests

export function PurchaseRequestsPage() {
  const { has } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") || "mine";
  const { data, error } = useData(`/purchase/requests?view=${view}`);
  const [picked, setPicked] = useState([]);
  const buyer = has("purchase.manage");
  useEffect(() => setPicked([]), [view]);
  const tabs = [["mine", "My requests"], ["approve", "Awaiting my approval"], ["approved", "Approved — to source"], ["all", "All requests"]];
  return (
    <div>
      <PageHeader title="Purchase requests" subtitle="Departments ask for material here. Each request is approved level by level before the purchase team buys it." actions={<Link className="pill pill-dark" to="/purchase/requests/new">+ New request</Link>} />
      <div className="seg mb-3 flex-wrap">
        {tabs.map(([k, l]) => <button key={k} type="button" className={view === k ? "is-active" : ""} onClick={() => setParams({ view: k })}>{l}</button>)}
      </div>
      <ErrorText error={error} />
      {view === "approved" && buyer && (
        <div className="glass-card p-3 mb-3 flex flex-wrap items-center gap-3 text-sm text-[var(--card-ink)]">
          <span>{picked.length ? `${picked.length} request(s) selected` : "Tick approved requests to combine them into one RFQ."}</span>
          <span className="flex-1" />
          <Button disabled={!picked.length} onClick={() => navigate(`/purchase/rfqs/new?pr=${picked.join(",")}`)}>Create RFQ from selected</Button>
        </div>
      )}
      {!data ? <PageLoader /> : (
        <Table exportName={`Purchase requests ${view}`} rows={data} onRowClick={(r) => navigate(`/purchase/requests/${r.id}`)} columns={[
          ...(view === "approved" && buyer ? [{ key: "pick", label: "✓", render: (r) => r.status === "APPROVED" && (
            <input type="checkbox" className="!w-auto" checked={picked.includes(r.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => setPicked(e.target.checked ? [...picked, r.id] : picked.filter((x) => x !== r.id))} />
          ) }] : []),
          { key: "number", label: "PR no.", render: (r) => <b>{r.number}</b> },
          { key: "date", label: "Date", render: (r) => idate(r.date) },
          { key: "requestedBy", label: "Requested by" },
          { key: "department", label: "Department", render: (r) => r.department || "—" },
          { key: "priority", label: "Priority", render: (r) => <span className={r.priority === "URGENT" ? "text-red-700 font-bold" : ""}>{PRIORITY[r.priority]}</span> },
          { key: "requiredBy", label: "Needed by", render: (r) => (r.requiredBy ? idate(r.requiredBy) : "—") },
          { key: "estimatedTotal", label: "Est. value", render: (r) => inr(r.estimatedTotal) },
          { key: "approval", label: "Approval", render: (r) => (r.levelsRequired ? `${r.levelsDone}/${r.levelsRequired}${r.nextLevel ? ` · ${r.nextLevel}` : ""}` : "—") },
          { key: "status", label: "Status", render: (r) => <Status value={PR_STATUS[r.status]} /> },
        ]} />
      )}
    </div>
  );
}

export function PrFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { bundle } = useBundle();
  const [levels, setLevels] = useState([]);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api("/company/settings").then((r) => setLevels(r.data.approval.prLevels || [])).catch(() => {});
    if (id) {
      api(`/purchase/requests/${id}`).then((r) => {
        const p = r.data;
        setForm({
          date: p.date.slice(0, 10), requiredBy: p.requiredBy?.slice(0, 10) || "", department: p.department || "", warehouseId: p.warehouseId || "",
          costCentreId: p.costCentreId || "", priority: p.priority, purpose: p.purpose || "",
          lines: p.lines.map((l) => ({ productId: l.productId, qty: Number(l.qty), estRate: Number(l.estRate), remarks: l.remarks || "" })),
        });
      }).catch((e) => toast.error(e.message));
    } else {
      setForm({ date: localToday(), requiredBy: "", department: "", warehouseId: "", costCentreId: "", priority: "NORMAL", purpose: "", lines: [{ productId: "", qty: 1, estRate: "", remarks: "" }] });
    }
  }, [id]);

  const products = (bundle.products || []).filter((p) => p.type !== "SERVICE" || true);
  useEffect(() => {
    if (!form || !bundle.warehouses?.length) return;
    if (!form.warehouseId) setForm((f) => ({ ...f, warehouseId: bundle.warehouses.find((w) => w.isDefault)?.id || bundle.warehouses[0].id }));
  }, [bundle.warehouses?.length, form === null]);

  if (!form) return <PageLoader />;
  const total = form.lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.estRate || 0), 0);
  const applies = [...levels].sort((a, b) => a.level - b.level).filter((l) => total >= Number(l.minAmount || 0));
  const setLine = (i, patch) => setForm({ ...form, lines: form.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  async function save(submit) {
    setSaving(true);
    try {
      const body = {
        ...form, requiredBy: form.requiredBy || null, warehouseId: form.warehouseId || null, costCentreId: form.costCentreId || null, submit,
        lines: form.lines.filter((l) => l.productId).map((l) => ({ productId: l.productId, qty: Number(l.qty), ...(l.estRate !== "" ? { estRate: Number(l.estRate) } : {}), remarks: l.remarks || null })),
      };
      const r = await api(id ? `/purchase/requests/${id}` : "/purchase/requests", { method: id ? "PUT" : "POST", body, silent: true });
      toast.success(submit ? (applies.length ? "Sent for approval" : "Approved — no approval needed at this value") : "Draft saved");
      navigate(`/purchase/requests/${r.data.id}`);
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  }

  return (
    <div>
      <PageHeader title={id ? "Edit purchase request" : "New purchase request"} subtitle="Say what is needed, how much and by when. Purchase decides the supplier and price." actions={<>
        <Button variant="glass" disabled={saving} onClick={() => save(false)}>Save draft</Button>
        <Button disabled={saving} onClick={() => save(true)}>Submit for approval</Button>
      </>} />
      <div className="glass-card p-4 mb-4 grid md:grid-cols-4 gap-3">
        <Field label="Date"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
        <Field label="Needed by"><input type="date" value={form.requiredBy} onChange={(e) => setForm({ ...form, requiredBy: e.target.value })} /></Field>
        <Field label="Department"><input list="pr-depts" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} placeholder="Production, Stores, Maintenance…" />
          <datalist id="pr-depts">{["Production", "Stores", "Maintenance", "Admin", "Sales", "Quality", "Logistics"].map((d) => <option key={d} value={d} />)}</datalist></Field>
        <Field label="Priority"><select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Deliver to (warehouse)"><select value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}>{(bundle.warehouses || []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
        <Field label="Cost centre"><select value={form.costCentreId} onChange={(e) => setForm({ ...form, costCentreId: e.target.value })}><option value="">None</option>{(bundle.costCentres || []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></Field>
        <Field label="Purpose / justification" className="md:col-span-2"><input value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} placeholder="Why is this needed?" /></Field>
      </div>
      <div className="glass-card p-4 space-y-2">
        {form.lines.map((l, i) => {
          const p = products.find((x) => x.id === l.productId);
          return (
            <div key={i} className="grid md:grid-cols-12 gap-2 items-end">
              <Field label="Item" className="md:col-span-5">
                <select value={l.productId} onChange={(e) => { const np = products.find((x) => x.id === e.target.value); setLine(i, { productId: e.target.value, estRate: np ? Number(np.purchasePrice) : "" }); }}>
                  <option value="">Choose…</option>
                  {products.map((x) => <option key={x.id} value={x.id}>{x.sku} — {x.name}</option>)}
                </select>
              </Field>
              <Field label="Qty" className="md:col-span-2"><input type="number" min="0.001" step="0.001" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
              <Field label="Est. rate ₹" className="md:col-span-2"><input type="number" min="0" step="0.01" value={l.estRate} placeholder={p ? String(p.purchasePrice) : ""} onChange={(e) => setLine(i, { estRate: e.target.value })} /></Field>
              <Field label="Remarks / spec" className="md:col-span-2"><input value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
              <div className="md:col-span-1 pb-1"><button type="button" className="text-red-600 px-2" onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>×</button></div>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Button type="button" variant="glass" onClick={() => setForm({ ...form, lines: [...form.lines, { productId: "", qty: 1, estRate: "", remarks: "" }] })}>Add item</Button>
          <span className="flex-1" />
          <span className="crumb-chip">Estimated value <b className="ml-1">{inr(total)}</b></span>
          <span className="crumb-chip">{applies.length ? `Needs ${applies.length} approval${applies.length > 1 ? "s" : ""}: ${applies.map((a) => a.name).join(" → ")}` : "No approval needed"}</span>
        </div>
      </div>
    </div>
  );
}

function ApprovalSteps({ pr }) {
  const levels = pr.levels || [];
  const since = pr.submittedAt ? new Date(pr.submittedAt) : null;
  const current = (pr.approvals || []).filter((a) => !since || new Date(a.createdAt) >= since);
  return (
    <div className="approval-steps">
      <div className="ap-step is-done"><i>✓</i><div><b>Raised</b><small>{pr.requestedBy} · {idate(pr.date)}</small></div></div>
      {levels.map((l, idx) => {
        const act = current.find((a) => a.level === l.level);
        const state = act ? (act.action === "APPROVED" ? "is-done" : "is-rejected") : pr.status === "PENDING_APPROVAL" && idx === pr.levelsDone ? "is-now" : "";
        return (
          <div key={l.level} className={`ap-step ${state}`}>
            <i>{act ? (act.action === "APPROVED" ? "✓" : "✕") : idx + 1}</i>
            <div><b>{l.name}</b><small>{act ? `${act.action === "APPROVED" ? "Approved" : "Rejected"} by ${act.userName} · ${idate(act.createdAt)}` : state === "is-now" ? "Waiting" : pr.status === "DRAFT" ? "After submit" : "—"}</small>{act?.note && <em>“{act.note}”</em>}</div>
          </div>
        );
      })}
      {levels.length === 0 && <div className="ap-step"><i>–</i><div><b>No approval needed</b><small>Below every approval limit</small></div></div>}
    </div>
  );
}

export function PrViewPage() {
  const { id } = useParams();
  const { has } = useAuth();
  const navigate = useNavigate();
  const { data: pr, error, reload } = useData(`/purchase/requests/${id}`);
  if (error) return <div className="text-red-600">{error}</div>;
  if (!pr) return <PageLoader />;
  const act = async (path, body, msg) => {
    try { await api(`/purchase/requests/${id}/${path}`, { method: "POST", body: body || {}, silent: true }); toast.success(msg); reload(); } catch (e) { toast.error(e.message); }
  };
  const old = (pr.approvals || []).filter((a) => pr.submittedAt && new Date(a.createdAt) < new Date(pr.submittedAt));
  return (
    <div>
      <PageHeader
        title={`${pr.number}${pr.department ? ` · ${pr.department}` : ""}`}
        subtitle={`Raised by ${pr.requestedBy} on ${idate(pr.date)}${pr.requiredBy ? ` · needed by ${idate(pr.requiredBy)}` : ""}${pr.purpose ? ` · ${pr.purpose}` : ""}`}
        actions={<>
          {pr.canEdit && <Link className="pill" to={`/purchase/requests/${id}/edit`}>Edit</Link>}
          {pr.canEdit && <Button onClick={() => act("submit", null, "Sent for approval")}>Submit for approval</Button>}
          {pr.canApprove && <>
            <Button onClick={async () => { const note = await promptDialog({ title: `Approve as ${pr.nextLevel.name}?`, message: "Optional comment", placeholder: "Comment", confirmText: "Approve", minLength: 0 }); if (note !== null) act("approve", { note: note || undefined }, "Approved"); }}>Approve</Button>
            <Button variant="danger" onClick={async () => { const note = await promptDialog({ title: "Reject this request?", message: "The requester sees the reason and can edit and resubmit.", placeholder: "Reason", confirmText: "Reject" }); if (note) act("reject", { note }, "Rejected"); }}>Reject</Button>
          </>}
          {pr.status === "APPROVED" && has("purchase.manage") && <>
            <Button onClick={() => navigate(`/purchase/rfqs/new?pr=${id}`)}>Create RFQ</Button>
            <Button variant="glass" onClick={() => navigate(`/purchase/requests/${id}/po`)}>Create PO directly</Button>
          </>}
          {["DRAFT", "PENDING_APPROVAL", "REJECTED", "APPROVED"].includes(pr.status) && (pr.canEdit || has("purchase.manage")) && (
            <Button variant="ghost" onClick={async () => { if (await confirmDialog({ title: `Cancel ${pr.number}?`, tone: "danger", confirmText: "Cancel request", cancelText: "Keep" })) act("cancel", null, "Cancelled"); }}>Cancel request</Button>
          )}
          <Link className="pill" to="/purchase/requests">All requests</Link>
        </>}
      />
      <div className="flex flex-wrap gap-2 mb-4">
        <Status value={PR_STATUS[pr.status]} />
        <span className="crumb-chip">Est. {inr(pr.estimatedTotal)}</span>
        <span className="crumb-chip">Priority {PRIORITY[pr.priority]}</span>
        {pr.approveBlockedReason && <span className="crumb-chip !text-amber-800">{pr.approveBlockedReason}</span>}
        {pr.rfqs.map((r) => <Link key={r.id} className="crumb-chip" to={`/purchase/rfqs/${r.id}`}>{r.number} · {r.status.toLowerCase()}</Link>)}
        {pr.purchaseOrders.map((p) => <Link key={p.id} className="crumb-chip" to={`/purchase/orders/${p.id}`}>{p.number} · {p.party?.name} · {inr(p.grandTotal)}</Link>)}
      </div>
      <div className="grid lg:grid-cols-[1fr_1.4fr] gap-4">
        <Card>
          <h2 className="font-bold mb-3">Approvals</h2>
          <ApprovalSteps pr={pr} />
          {old.length > 0 && <div className="text-xs text-[var(--card-muted)] mt-3">Earlier round: {old.map((a) => `${a.levelName} ${a.action.toLowerCase()} by ${a.userName}${a.note ? ` (“${a.note}”)` : ""}`).join("; ")}</div>}
        </Card>
        <Card>
          <h2 className="font-bold mb-3">Items</h2>
          <Table exportable={false} rows={pr.lines} columns={[
            { key: "product", label: "Item", render: (l) => <b>{l.product?.name}</b> },
            { key: "qty", label: "Qty", render: (l) => `${Number(l.qty)} ${l.product?.uom?.code || ""}` },
            { key: "estRate", label: "Est. rate", render: (l) => inr(l.estRate) },
            { key: "value", label: "Est. value", render: (l) => inr(Number(l.qty) * Number(l.estRate)) },
            { key: "ordered", label: "Ordered", render: (l) => Number(l.orderedQty) || "—" },
            { key: "remarks", label: "Remarks", render: (l) => l.remarks || "—" },
          ]} />
        </Card>
      </div>
    </div>
  );
}

// ================================================================== RFQ

export function RfqListPage() {
  const navigate = useNavigate();
  const { data, error } = useData("/purchase/rfqs");
  return (
    <div>
      <PageHeader title="RFQs & quotations" subtitle="Requests for quotation sent to suppliers, their quotes, comparison and award." actions={<><Link className="pill" to="/purchase/requests?view=approved">Approved requests</Link><Link className="pill pill-dark" to="/purchase/rfqs/new">+ New RFQ</Link></>} />
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (
        <Table exportName="RFQs" rows={data} onRowClick={(r) => navigate(`/purchase/rfqs/${r.id}`)} columns={[
          { key: "number", label: "RFQ no.", render: (r) => <b>{r.number}</b> },
          { key: "date", label: "Date", render: (r) => idate(r.date) },
          { key: "dueDate", label: "Quotes by", render: (r) => (r.dueDate ? idate(r.dueDate) : "—") },
          { key: "lines", label: "Items" },
          { key: "quotes", label: "Quotes", render: (r) => `${r.quoted} of ${r.suppliers}` },
          { key: "status", label: "Status", render: (r) => <Status value={r.status === "AWARDED" ? "ORDERED" : r.status} /> },
        ]} />
      )}
    </div>
  );
}

export function RfqNewPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const prIds = (params.get("pr") || "").split(",").filter(Boolean);
  const { bundle } = useBundle();
  const [prs, setPrs] = useState([]);
  const [extra, setExtra] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [q, setQ] = useState("");
  const [form, setForm] = useState({ dueDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10), terms: "Rates to be inclusive of loading; GST extra as applicable.\nDelivery at our warehouse.\nQuote validity: 15 days.", notes: "" });
  const [saving, setSaving] = useState(false);
  useEffect(() => { Promise.all(prIds.map((p) => api(`/purchase/requests/${p}`).then((r) => r.data))).then(setPrs).catch((e) => toast.error(e.message)); }, [params.get("pr")]);
  const list = (bundle.suppliers || []).filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase()));
  async function create() {
    setSaving(true);
    try {
      const r = await api("/purchase/rfqs", { method: "POST", silent: true, body: { prIds, lines: extra.filter((l) => l.productId).map((l) => ({ productId: l.productId, qty: Number(l.qty) })), supplierIds: suppliers, dueDate: form.dueDate || null, terms: form.terms, notes: form.notes } });
      toast.success("RFQ created — send it to the suppliers");
      navigate(`/purchase/rfqs/${r.data.id}`);
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  }
  return (
    <div>
      <PageHeader title="New RFQ" subtitle="Ask several suppliers to quote for the same items." actions={<Button disabled={saving || !suppliers.length} onClick={create}>{saving ? "Creating…" : `Create RFQ for ${suppliers.length} supplier(s)`}</Button>} />
      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-4">
        <div className="flex flex-col gap-4">
          <Card>
            <h2 className="font-bold mb-2">Items</h2>
            {prs.length === 0 && <p className="text-sm text-[var(--card-muted)] mb-2">No purchase request chosen — add items directly, or pick approved requests from <Link to="/purchase/requests?view=approved" className="underline">Approved requests</Link>.</p>}
            {prs.map((p) => (
              <div key={p.id} className="mb-2">
                <div className="text-xs font-bold uppercase text-[var(--card-muted)]">{p.number} · {p.department || "—"} · {p.requestedBy}</div>
                {p.lines.filter((l) => Number(l.qty) > Number(l.orderedQty)).map((l) => <div key={l.id} className="flex justify-between text-sm py-1 border-b border-slate-900/8"><span>{l.product?.name}{l.remarks ? <small className="opacity-60"> · {l.remarks}</small> : null}</span><b>{Number(l.qty) - Number(l.orderedQty)} {l.product?.uom?.code}</b></div>)}
              </div>
            ))}
            {extra.map((l, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 items-end mt-2">
                <Field label="Item" className="col-span-7"><select value={l.productId} onChange={(e) => setExtra(extra.map((x, j) => (j === i ? { ...x, productId: e.target.value } : x)))}><option value="">Choose…</option>{(bundle.products || []).map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}</select></Field>
                <Field label="Qty" className="col-span-4"><input type="number" min="0.001" value={l.qty} onChange={(e) => setExtra(extra.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} /></Field>
                <button type="button" className="text-red-600 col-span-1 pb-2" onClick={() => setExtra(extra.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
            <Button type="button" variant="glass" className="mt-3" onClick={() => setExtra([...extra, { productId: "", qty: 1 }])}>Add item</Button>
          </Card>
          <Card>
            <div className="grid md:grid-cols-2 gap-3">
              <Field label="Last date for quotes"><input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
              <Field label="Note to suppliers"><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
            </div>
            <Field label="Terms & conditions" className="mt-3"><textarea rows={4} value={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.value })} /></Field>
          </Card>
        </div>
        <Card>
          <h2 className="font-bold mb-2">Suppliers to invite ({suppliers.length})</h2>
          <input placeholder="Search suppliers…" value={q} onChange={(e) => setQ(e.target.value)} className="mb-2" />
          <div className="max-h-[420px] overflow-auto">
            {list.map((s) => (
              <label key={s.id} className={`supplier-pick ${suppliers.includes(s.id) ? "is-on" : ""}`}>
                <input type="checkbox" className="!w-auto" checked={suppliers.includes(s.id)} onChange={(e) => setSuppliers(e.target.checked ? [...suppliers, s.id] : suppliers.filter((x) => x !== s.id))} />
                <span><b>{s.name}</b><small>{s.gstin || "Unregistered"}</small></span>
              </label>
            ))}
          </div>
          <p className="text-xs text-[var(--card-muted)] mt-2">Tip: invite at least 3 suppliers for a fair comparison.</p>
        </Card>
      </div>
    </div>
  );
}

function QuoteModal({ rfq, sup, onClose, onSaved }) {
  const existing = Object.fromEntries((sup.lines || []).map((l) => [l.rfqLineId, l]));
  const [f, setF] = useState({
    quoteRef: sup.quoteRef || "", validUntil: sup.validUntil?.slice(0, 10) || "", deliveryDays: sup.deliveryDays ?? "", paymentTermsDays: sup.paymentTermsDays ?? "", freight: Number(sup.freight) || "", remarks: sup.remarks || "",
    lines: rfq.lines.map((l) => ({ rfqLineId: l.id, rate: existing[l.id] ? Number(existing[l.id].rate) : "", discountPct: existing[l.id] ? Number(existing[l.id].discountPct) : "", taxRate: existing[l.id] ? Number(existing[l.id].taxRate) : 18 })),
  });
  async function save() {
    try {
      await api(`/purchase/rfqs/${rfq.id}/quotes/${sup.id}`, {
        method: "PUT", silent: true,
        body: {
          quoteRef: f.quoteRef || null, validUntil: f.validUntil || null, deliveryDays: f.deliveryDays === "" ? null : Number(f.deliveryDays), paymentTermsDays: f.paymentTermsDays === "" ? null : Number(f.paymentTermsDays),
          freight: Number(f.freight || 0), remarks: f.remarks || null,
          lines: f.lines.filter((l) => Number(l.rate) > 0).map((l) => ({ rfqLineId: l.rfqLineId, rate: Number(l.rate), discountPct: Number(l.discountPct || 0), taxRate: Number(l.taxRate) })),
        },
      });
      toast.success("Quote saved"); onSaved();
    } catch (e) { toast.error(e.message); }
  }
  return (
    <Modal title={`Quote from ${sup.party?.name}`} onClose={onClose} wide>
      <div className="grid md:grid-cols-5 gap-3 mb-3">
        <Field label="Their quote no."><input value={f.quoteRef} onChange={(e) => setF({ ...f, quoteRef: e.target.value })} /></Field>
        <Field label="Valid until"><input type="date" value={f.validUntil} onChange={(e) => setF({ ...f, validUntil: e.target.value })} /></Field>
        <Field label="Delivery (days)"><input type="number" min="0" value={f.deliveryDays} onChange={(e) => setF({ ...f, deliveryDays: e.target.value })} /></Field>
        <Field label="Credit (days)"><input type="number" min="0" value={f.paymentTermsDays} onChange={(e) => setF({ ...f, paymentTermsDays: e.target.value })} /></Field>
        <Field label="Freight ₹ (total)"><input type="number" min="0" value={f.freight} onChange={(e) => setF({ ...f, freight: e.target.value })} /></Field>
      </div>
      <table className="data-table min-w-full text-sm">
        <thead><tr><th className="text-left">Item</th><th>Qty</th><th>Rate ₹</th><th>Disc %</th><th>GST %</th></tr></thead>
        <tbody>
          {rfq.lines.map((l, i) => (
            <tr key={l.id}>
              <td><b>{l.product}</b></td><td>{l.qty} {l.uom}</td>
              <td><input type="number" min="0" step="0.01" className="!w-28" value={f.lines[i].rate} onChange={(e) => setF({ ...f, lines: f.lines.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)) })} placeholder="not quoted" /></td>
              <td><input type="number" min="0" max="100" className="!w-20" value={f.lines[i].discountPct} onChange={(e) => setF({ ...f, lines: f.lines.map((x, j) => (j === i ? { ...x, discountPct: e.target.value } : x)) })} /></td>
              <td><select className="!w-24" value={f.lines[i].taxRate} onChange={(e) => setF({ ...f, lines: f.lines.map((x, j) => (j === i ? { ...x, taxRate: e.target.value } : x)) })}>{[0, 5, 12, 18, 28].map((t) => <option key={t} value={t}>{t}%</option>)}</select></td>
            </tr>
          ))}
        </tbody>
      </table>
      <Field label="Remarks" className="mt-3"><input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
      <div className="flex justify-end gap-2 mt-4"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save}>Save quote</Button></div>
    </Modal>
  );
}

export function RfqViewPage() {
  const { id } = useParams();
  const { has } = useAuth();
  const { bundle } = useBundle();
  const { data: rfq, error, reload } = useData(`/purchase/rfqs/${id}`);
  const [quoteFor, setQuoteFor] = useState(null);
  const [award, setAward] = useState({});
  const [note, setNote] = useState("");
  const [addSup, setAddSup] = useState("");
  const buyer = has("purchase.manage");
  const cmp = rfq?.comparison;
  useEffect(() => {
    if (!cmp) return;
    setAward(Object.fromEntries(cmp.lines.map((l) => [l.id, l.awardedTo || l.offers[0]?.rfqSupplierId || ""])));
  }, [rfq?.id, rfq?.status, cmp?.lines?.length]);
  if (error) return <div className="text-red-600">{error}</div>;
  if (!rfq) return <PageLoader label="Loading RFQ…" />;

  const link = (s) => `${window.location.origin}/quote/${s.token}`;
  const open = ["SENT", "QUOTED"].includes(rfq.status);
  const notL1 = cmp.lines.some((l) => award[l.id] && l.offers[0] && award[l.id] !== l.offers[0].rfqSupplierId);
  const awardTotal = cmp.lines.reduce((t, l) => t + (l.offers.find((o) => o.rfqSupplierId === award[l.id])?.landed || 0), 0);
  const post = async (path, body, msg) => { try { await api(`/purchase/rfqs/${id}/${path}`, { method: "POST", body: body || {}, silent: true }); toast.success(msg); reload(); } catch (e) { toast.error(e.message); } };
  const quoted = cmp.suppliers.filter((s) => s.status === "QUOTED");

  async function doAward() {
    const awards = Object.entries(award).filter(([, v]) => v).map(([rfqLineId, rfqSupplierId]) => ({ rfqLineId, rfqSupplierId }));
    const n = new Set(awards.map((a) => a.rfqSupplierId)).size;
    if (!(await confirmDialog({ title: `Create ${n} purchase order${n > 1 ? "s" : ""}?`, message: `Awarding ${awards.length} item(s) · landed value ${inr(awardTotal)} (before GST). The POs open as drafts and follow the normal approval / confirm flow.`, confirmText: "Award & create PO" }))) return;
    try {
      const r = await api(`/purchase/rfqs/${id}/award`, { method: "POST", silent: true, body: { awards, note: note || null } });
      toast.success(`Created ${r.data.purchaseOrders.map((p) => p.number).join(", ")}`);
      reload();
    } catch (e) { toast.error(e.message); }
  }

  return (
    <div>
      <PageHeader
        title={rfq.number}
        subtitle={`Raised ${idate(rfq.date)}${rfq.dueDate ? ` · quotes by ${idate(rfq.dueDate)}` : ""}${rfq.purchaseRequests.length ? ` · for ${rfq.purchaseRequests.map((p) => p.number).join(", ")}` : ""}`}
        actions={<>
          {rfq.status === "DRAFT" && buyer && <Button onClick={() => post("send", null, "RFQ marked as sent — share the links with suppliers")}>Send to suppliers</Button>}
          {["DRAFT", "SENT", "QUOTED"].includes(rfq.status) && buyer && <Button variant="ghost" onClick={async () => { if (await confirmDialog({ title: `Cancel ${rfq.number}?`, message: "Linked purchase requests go back to “approved”.", tone: "danger", confirmText: "Cancel RFQ", cancelText: "Keep" })) post("cancel", null, "RFQ cancelled"); }}>Cancel RFQ</Button>}
          <Link className="pill" to="/purchase/rfqs">All RFQs</Link>
        </>}
      />
      <div className="flex flex-wrap gap-2 mb-4">
        <Status value={rfq.status === "AWARDED" ? "ORDERED" : rfq.status} />
        {rfq.purchaseRequests.map((p) => <Link key={p.id} to={`/purchase/requests/${p.id}`} className="crumb-chip">{p.number}{p.department ? ` · ${p.department}` : ""}</Link>)}
        {rfq.purchaseOrders.map((p) => <Link key={p.id} to={`/purchase/orders/${p.id}`} className="crumb-chip">{p.number} · {p.party?.name} · {inr(p.grandTotal)} · {p.status.toLowerCase()}{p.approvalStatus === "PENDING" ? " (awaiting approval)" : ""}</Link>)}
        {rfq.awardNote && <span className="crumb-chip">Award note: “{rfq.awardNote}”</span>}
      </div>

      <h2 className="font-bold mb-2">Suppliers</h2>
      <div className="supplier-cards mb-5">
        {rfq.suppliers.map((s) => {
          const t = cmp.suppliers.find((x) => x.rfqSupplierId === s.id);
          const msg = encodeURIComponent(`Dear ${s.party?.name},\nPlease quote for our ${rfq.number}${rfq.dueDate ? ` by ${idate(rfq.dueDate)}` : ""}:\n${link(s)}\n\nThank you.`);
          return (
            <Card key={s.id} className="!p-4">
              <div className="flex justify-between gap-2"><b>{s.party?.name}</b><Status value={s.status === "QUOTED" ? "QUOTED" : s.status === "DECLINED" ? "DECLINED" : "WAITING"} /></div>
              <div className="text-xs text-[var(--card-muted)] mb-2">{s.party?.phone || "no phone"} · {s.party?.email || "no email"}</div>
              {t?.linesQuoted ? <div className="text-sm mb-2">Quoted {t.linesQuoted}/{rfq.lines.length} items · <b>{inr(t.total)}</b> incl. GST{t.deliveryDays != null ? ` · ${t.deliveryDays}d delivery` : ""}{t.paymentTermsDays != null ? ` · ${t.paymentTermsDays}d credit` : ""}<div className="text-xs opacity-70">{s.enteredBy ? `Entered by ${s.enteredBy}` : ""}{s.quoteRef ? ` · ref ${s.quoteRef}` : ""}</div></div> : <div className="text-sm mb-2 opacity-70">{s.status === "DECLINED" ? "Declined to quote" : rfq.status === "DRAFT" ? "Not sent yet" : "Waiting for quote"}</div>}
              {rfq.status !== "DRAFT" && rfq.status !== "CANCELLED" && (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className="pill !py-1 !text-xs" onClick={() => { navigator.clipboard?.writeText(link(s)); toast.success("Quote link copied"); }}>Copy link</button>
                  <a className="pill !py-1 !text-xs" target="_blank" rel="noreferrer" href={`https://wa.me/${(s.party?.phone || "").replace(/\D/g, "").replace(/^0/, "")}?text=${msg}`}>WhatsApp</a>
                  {s.party?.email && <a className="pill !py-1 !text-xs" href={`mailto:${s.party.email}?subject=${encodeURIComponent(`Request for quotation ${rfq.number}`)}&body=${msg}`}>Email</a>}
                  <Link className="pill !py-1 !text-xs" to={`/rfq-print/${rfq.id}/${s.id}`}>Print / PDF</Link>
                  {open && buyer && <button type="button" className="pill !py-1 !text-xs pill-dark" onClick={() => setQuoteFor(s)}>{s.status === "QUOTED" ? "Edit quote" : "Enter quote"}</button>}
                  {open && buyer && s.status === "INVITED" && <button type="button" className="pill !py-1 !text-xs" onClick={() => post(`suppliers/${s.id}/decline`, null, "Marked as declined")}>Declined</button>}
                </div>
              )}
            </Card>
          );
        })}
        {buyer && !["AWARDED", "CANCELLED"].includes(rfq.status) && (
          <Card className="!p-4">
            <b>Invite another supplier</b>
            <select className="mt-2" value={addSup} onChange={(e) => setAddSup(e.target.value)}><option value="">Choose…</option>{(bundle.suppliers || []).filter((x) => !rfq.suppliers.some((s) => s.partyId === x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            <Button className="mt-2" disabled={!addSup} onClick={async () => { await post("suppliers", { partyId: addSup }, "Supplier added"); setAddSup(""); }}>Add</Button>
          </Card>
        )}
      </div>

      <h2 className="font-bold mb-1">Quote comparison</h2>
      <p className="text-xs text-[var(--card-muted)] mb-2">Ranked on landed cost = rate − discount + share of freight (GST shown separately: it is input credit). L1 = lowest. Pick the supplier for each item, then create the purchase orders.</p>
      {quoted.length === 0 ? <Card><p className="text-sm">No quotes yet. {rfq.status === "DRAFT" ? "Send the RFQ first." : "Share the links or enter quotes received by email / WhatsApp."}</p></Card> : (
        <div className="glass-card overflow-auto">
          <table className="data-table min-w-full text-sm cmp-table">
            <thead>
              <tr>
                <th className="text-left">Item</th>
                {quoted.map((s) => <th key={s.rfqSupplierId} className="text-left">{s.supplier}<div className="font-normal normal-case tracking-normal text-[11px] opacity-70">{s.deliveryDays != null ? `${s.deliveryDays}d delivery` : ""}{s.paymentTermsDays != null ? ` · ${s.paymentTermsDays}d credit` : ""}{s.freight ? ` · freight ${inr(s.freight)}` : ""}</div></th>)}
              </tr>
            </thead>
            <tbody>
              {cmp.lines.map((l) => (
                <tr key={l.id}>
                  <td><b>{l.product}</b><div className="text-xs opacity-70">{l.qty} {l.uom} · last bought {inr(l.lastPurchasePrice)}</div></td>
                  {quoted.map((s) => {
                    const o = l.offers.find((x) => x.rfqSupplierId === s.rfqSupplierId);
                    if (!o) return <td key={s.rfqSupplierId} className="opacity-50">not quoted</td>;
                    const chosen = award[l.id] === s.rfqSupplierId;
                    return (
                      <td key={s.rfqSupplierId} className={`cmp-cell ${o.rank === "L1" ? "is-l1" : ""} ${chosen ? "is-chosen" : ""}`}>
                        <div className={`flex items-start gap-2 ${open && buyer ? "cursor-pointer" : ""}`} onClick={() => open && buyer && setAward({ ...award, [l.id]: s.rfqSupplierId })}>
                          {open && buyer && <input type="radio" className="!w-auto mt-1" name={`aw-${l.id}`} checked={chosen} readOnly />}
                          <span>
                            <span className={`rank rank-${o.rank}`}>{o.rank}</span> <b>{inr(o.netRate)}</b>{o.discountPct ? <small> ({inr(o.rate)} − {o.discountPct}%)</small> : null}
                            <div className="text-xs">Landed {inr(o.landed)} · GST {o.taxRate}%</div>
                            {l.awardedTo === s.rfqSupplierId && <div className="text-xs font-bold text-emerald-700">Awarded</div>}
                          </span>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="font-bold">
                <td>Total if all from one supplier</td>
                {quoted.map((s) => <td key={s.rfqSupplierId}>{s.allLines ? `${inr(s.value + s.freight)} + GST ${inr(s.gst)}` : <span className="font-normal opacity-60">part quote</span>}<div className="text-xs font-normal">L1 on {s.l1Lines} of {cmp.lines.length} item(s)</div></td>)}
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {quoted.length > 0 && open && buyer && (
        <Card className="mt-4">
          <div className="flex flex-wrap items-end gap-3">
            <button type="button" className="pill" onClick={() => setAward(Object.fromEntries(cmp.lines.map((l) => [l.id, l.offers[0]?.rfqSupplierId || ""])))}>Pick L1 for every item ({inr(cmp.recommendation.lineWiseTotal)})</button>
            {cmp.recommendation.singleSupplier && <button type="button" className="pill" onClick={() => setAward(Object.fromEntries(cmp.lines.map((l) => [l.id, cmp.recommendation.singleSupplier.rfqSupplierId])))}>All to {cmp.recommendation.singleSupplier.supplier} ({inr(cmp.recommendation.singleSupplier.landed)})</button>}
            <span className="flex-1" />
            <span className="crumb-chip">Award value {inr(awardTotal)} + GST</span>
          </div>
          {notL1 && <Field label="Reason for not choosing L1 (required)" className="mt-3"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Faster delivery, better quality record, longer credit…" /></Field>}
          <Button className="mt-3" disabled={notL1 && !note.trim()} onClick={doAward}>Award & create purchase order(s)</Button>
        </Card>
      )}
      {quoteFor && <QuoteModal rfq={{ ...rfq, lines: cmp.lines }} sup={quoteFor} onClose={() => setQuoteFor(null)} onSaved={() => { setQuoteFor(null); reload(); }} />}
    </div>
  );
}

/** Printable RFQ for one supplier (A4). */
export function RfqPrintPage() {
  const { id, sid } = useParams();
  const { company } = useAuth();
  const [rfq, setRfq] = useState(null);
  useEffect(() => { api(`/purchase/rfqs/${id}`).then((r) => setRfq(r.data)).catch((e) => toast.error(e.message)); }, [id]);
  if (!rfq) return <PageLoader />;
  const s = rfq.suppliers.find((x) => x.id === sid);
  return (
    <div className="print-shell">
      <div className="print-toolbar"><Link className="pill" to={`/purchase/rfqs/${id}`}>← Back</Link><span className="flex-1" /><button className="pill pill-dark" onClick={() => window.print()}>Print / Save PDF</button></div>
      <article className="a4">
        <header className="a4-head"><div><h1 className="text-xl font-extrabold">{company?.tradeName || company?.legalName}</h1><div className="a4-sub">GSTIN {company?.gstin || "—"}</div></div><div className="a4-title"><div className="a4-doc">Request for quotation</div></div></header>
        <section className="a4-meta">
          <div className="a4-party"><div className="a4-label">To</div><div className="a4-name">{s?.party?.name}</div><div>{s?.party?.gstin || ""}</div></div>
          <table className="a4-kv"><tbody><tr><th>RFQ no.</th><td><b>{rfq.number}</b></td></tr><tr><th>Date</th><td>{idate(rfq.date)}</td></tr>{rfq.dueDate && <tr><th>Quote by</th><td><b>{idate(rfq.dueDate)}</b></td></tr>}</tbody></table>
        </section>
        <p className="my-3">Please quote your best rates for the items below.{rfq.notes ? ` ${rfq.notes}` : ""}</p>
        <table className="a4-lines"><thead><tr><th>#</th><th className="l">Item</th><th>Qty</th><th>Rate ₹</th><th>GST %</th><th>Delivery days</th></tr></thead>
          <tbody>{rfq.comparison.lines.map((l, i) => <tr key={l.id}><td>{i + 1}</td><td className="l"><b>{l.product}</b>{l.sku && <div className="a4-muted">{l.sku}</div>}</td><td>{l.qty} {l.uom}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>)}</tbody></table>
        {rfq.terms && <div className="mt-4"><div className="a4-label">Terms</div><div className="whitespace-pre-line text-[11px]">{rfq.terms}</div></div>}
        {s && <div className="mt-4 text-[11px]">Quote online: <b>{`${window.location.origin}/quote/${s.token}`}</b></div>}
        <footer className="a4-foot"><div /><div className="a4-sign"><div>For <b>{company?.tradeName || company?.legalName}</b></div><div className="a4-sign-space" /><div>Purchase department</div></div></footer>
      </article>
    </div>
  );
}

/** Public page a supplier opens from the RFQ link (no login). */
export function SupplierQuotePage() {
  const { token } = useParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [f, setF] = useState(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    document.getElementById("boot-loader")?.remove();
    fetch(`/api/v1/public/rfq/${token}`).then((r) => r.json().then((j) => ({ ok: r.ok, j }))).then(({ ok, j }) => {
      if (!ok) throw new Error(j.error?.message || "Link not valid");
      setD(j.data);
      setF({
        quoteRef: j.data.quote.quoteRef || "", validUntil: j.data.quote.validUntil?.slice(0, 10) || "", deliveryDays: j.data.quote.deliveryDays ?? "", paymentTermsDays: j.data.quote.paymentTermsDays ?? "",
        freight: Number(j.data.quote.freight) || "", remarks: j.data.quote.remarks || "",
        lines: j.data.lines.map((l) => ({ rfqLineId: l.id, rate: l.quote ? Number(l.quote.rate) : "", discountPct: l.quote ? Number(l.quote.discountPct) : "", taxRate: l.quote ? Number(l.quote.taxRate) : l.gst })),
      });
    }).catch((e) => setError(e.message));
  }, [token]);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = {
        quoteRef: f.quoteRef || null, validUntil: f.validUntil || null, deliveryDays: f.deliveryDays === "" ? null : Number(f.deliveryDays), paymentTermsDays: f.paymentTermsDays === "" ? null : Number(f.paymentTermsDays),
        freight: Number(f.freight || 0), remarks: f.remarks || null,
        lines: f.lines.filter((l) => Number(l.rate) > 0).map((l) => ({ rfqLineId: l.rfqLineId, rate: Number(l.rate), discountPct: Number(l.discountPct || 0), taxRate: Number(l.taxRate) })),
      };
      if (!body.lines.length) throw new Error("Enter a rate for at least one item");
      const r = await fetch(`/api/v1/public/rfq/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error?.message || "Could not submit");
      setSent(true);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const value = f ? f.lines.reduce((t, l, i) => t + Number(l.rate || 0) * (1 - Number(l.discountPct || 0) / 100) * (d?.lines[i]?.qty || 0), 0) : 0;
  return (
    <div className="quote-shell">
      <div className="quote-card">
        {!d && !error && <p>Loading…</p>}
        {error && !d && <><h1>Link not available</h1><p>{error}</p></>}
        {d && (
          <>
            <div className="quote-head">
              <div><div className="quote-co">{d.company?.tradeName || d.company?.legalName}</div><div className="quote-sub">{[d.company?.city, d.company?.gstin && `GSTIN ${d.company.gstin}`].filter(Boolean).join(" · ")}</div></div>
              <div className="text-right"><div className="quote-doc">Request for quotation</div><div className="quote-sub">{d.number} · {idate(d.date)}{d.dueDate ? ` · quote by ${idate(d.dueDate)}` : ""}</div></div>
            </div>
            <p className="mb-3">Dear <b>{d.supplier}</b>, please quote your rates below.{d.notes ? ` ${d.notes}` : ""}</p>
            {sent ? (
              <div className="quote-done"><b>Thank you — your quotation has been received.</b><div>You can open this link again to revise it until the order is placed.</div></div>
            ) : !d.open ? (
              <div className="quote-done">This RFQ is closed for quotations.</div>
            ) : (
              <form onSubmit={submit}>
                {error && <div className="text-red-700 mb-2">{error}</div>}
                <div className="overflow-auto">
                  <table className="quote-table">
                    <thead><tr><th>Item</th><th>Qty</th><th>Rate ₹ / unit</th><th>Discount %</th><th>GST %</th></tr></thead>
                    <tbody>
                      {d.lines.map((l, i) => (
                        <tr key={l.id}>
                          <td><b>{l.product}</b><div className="quote-sub">{l.hsnSac ? `HSN ${l.hsnSac}` : ""}{l.description ? ` · ${l.description}` : ""}</div></td>
                          <td>{l.qty} {l.uom}</td>
                          <td><input type="number" min="0" step="0.01" value={f.lines[i].rate} placeholder="Leave blank if not supplying" onChange={(e) => setF({ ...f, lines: f.lines.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)) })} /></td>
                          <td><input type="number" min="0" max="100" step="0.01" value={f.lines[i].discountPct} onChange={(e) => setF({ ...f, lines: f.lines.map((x, j) => (j === i ? { ...x, discountPct: e.target.value } : x)) })} /></td>
                          <td><select value={f.lines[i].taxRate} onChange={(e) => setF({ ...f, lines: f.lines.map((x, j) => (j === i ? { ...x, taxRate: e.target.value } : x)) })}>{[0, 5, 12, 18, 28].map((t) => <option key={t} value={t}>{t}%</option>)}</select></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="quote-grid">
                  <label>Your quote no.<input value={f.quoteRef} onChange={(e) => setF({ ...f, quoteRef: e.target.value })} /></label>
                  <label>Valid until<input type="date" value={f.validUntil} onChange={(e) => setF({ ...f, validUntil: e.target.value })} /></label>
                  <label>Delivery in (days)<input type="number" min="0" value={f.deliveryDays} onChange={(e) => setF({ ...f, deliveryDays: e.target.value })} /></label>
                  <label>Credit period (days)<input type="number" min="0" value={f.paymentTermsDays} onChange={(e) => setF({ ...f, paymentTermsDays: e.target.value })} /></label>
                  <label>Freight ₹ (total, if extra)<input type="number" min="0" value={f.freight} onChange={(e) => setF({ ...f, freight: e.target.value })} /></label>
                  <label className="quote-wide">Remarks<input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></label>
                </div>
                {d.terms && <div className="quote-terms"><b>Terms</b><div className="whitespace-pre-line">{d.terms}</div></div>}
                <div className="quote-foot"><span>Value before GST: <b>{inr(value + Number(f.freight || 0))}</b></span><button type="submit" disabled={busy}>{busy ? "Submitting…" : d.status === "QUOTED" ? "Update quotation" : "Submit quotation"}</button></div>
              </form>
            )}
          </>
        )}
      </div>
      <div className="quote-powered">Sent via Gypsy ERP</div>
    </div>
  );
}

// ================================================================== settings card

export function PrLevelsEditor({ value, onChange, disabled }) {
  const levels = [...(value || [])].sort((a, b) => a.level - b.level);
  const set = (i, patch) => onChange(levels.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div className="flex flex-col gap-2">
      {levels.map((l, i) => (
        <div key={l.level} className="grid grid-cols-[40px_1fr_150px_32px] gap-2 items-end">
          <div className="text-center font-bold pb-2">L{l.level}</div>
          <Field label="Approver (title)"><input disabled={disabled} value={l.name} onChange={(e) => set(i, { name: e.target.value })} /></Field>
          <Field label="When value ≥ ₹"><input disabled={disabled} type="number" min="0" value={l.minAmount} onChange={(e) => set(i, { minAmount: Number(e.target.value || 0) })} /></Field>
          <button type="button" disabled={disabled || levels.length <= 1} className="text-red-600 pb-2" onClick={() => onChange(levels.filter((_, j) => j !== i).map((x, k) => ({ ...x, level: k + 1 })))}>×</button>
        </div>
      ))}
      {levels.length < 3 && !disabled && <button type="button" className="pill self-start !text-xs" onClick={() => onChange([...levels, { level: levels.length + 1, name: "Director", minAmount: 100000 }])}>+ Add level</button>}
      <p className="text-xs text-[var(--card-muted)]">Give users the matching permission in Roles: <b>pr.approve.1</b>, <b>pr.approve.2</b>, <b>pr.approve.3</b>. The requester can never approve their own request, and one person approves only one level (Admin excepted).</p>
    </div>
  );
}


/** Approved PR → PO without an RFQ (regular supplier / rate contract). */
export function DirectPoPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { bundle } = useBundle();
  const [pr, setPr] = useState(null);
  const [f, setF] = useState({ partyId: "", warehouseId: "", note: "" });
  const [lines, setLines] = useState([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api(`/purchase/requests/${id}`).then((r) => {
      setPr(r.data);
      setF((x) => ({ ...x, warehouseId: r.data.warehouseId || "" }));
      setLines(r.data.lines.filter((l) => Number(l.qty) > Number(l.orderedQty)).map((l) => ({
        prLineId: l.id, product: l.product, open: Number(l.qty) - Number(l.orderedQty), qty: Number(l.qty) - Number(l.orderedQty),
        rate: Number(l.estRate) || Number(l.product?.purchasePrice || 0), taxRate: Number(l.product?.taxRate?.rate ?? 18), on: true,
      })));
    }).catch((e) => toast.error(e.message));
  }, [id]);
  if (!pr) return <PageLoader />;
  const total = lines.filter((l) => l.on).reduce((s, l) => s + Number(l.qty || 0) * Number(l.rate || 0), 0);
  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api(`/purchase/requests/${id}/direct-po`, { method: "POST", silent: true, body: {
        partyId: f.partyId, warehouseId: f.warehouseId || null, note: f.note || null,
        lines: lines.filter((l) => l.on && Number(l.qty) > 0).map((l) => ({ prLineId: l.prLineId, qty: Number(l.qty), rate: Number(l.rate), taxRate: Number(l.taxRate) })),
      } });
      toast.success(`Purchase order ${r.data.number} created (draft)`);
      navigate(`/purchase/orders/${r.data.id}`);
    } catch (err) { toast.error(err.message); } finally { setSaving(false); }
  }
  return (
    <form onSubmit={save}>
      <PageHeader title={`Direct PO from ${pr.number}`} subtitle="Skip the RFQ when you already know the supplier and rate (regular vendor, rate contract, urgent buy). The PO opens as a draft and follows the normal approval / confirm flow." actions={<><Link className="pill" to={`/purchase/requests/${id}`}>Back to request</Link><Button type="submit" disabled={saving || !f.partyId}>{saving ? "Creating…" : "Create purchase order"}</Button></>} />
      <div className="glass-card p-4 mb-4 grid md:grid-cols-3 gap-3">
        <Field label="Supplier"><select required value={f.partyId} onChange={(e) => setF({ ...f, partyId: e.target.value })}><option value="">Choose supplier…</option>{(bundle.suppliers || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Deliver to"><select value={f.warehouseId} onChange={(e) => setF({ ...f, warehouseId: e.target.value })}><option value="">—</option>{(bundle.warehouses || []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
        <Field label="Why no RFQ? (optional)"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Rate contract RC-2026/04" /></Field>
      </div>
      <div className="glass-card overflow-auto">
        <table className="data-table min-w-full text-sm">
          <thead><tr><th>Order</th><th className="text-left">Item</th><th>Still to order</th><th>Qty</th><th>Rate ₹</th><th>GST %</th><th>Amount</th></tr></thead>
          <tbody>
            {lines.map((l, i) => {
              const set = (patch) => setLines(lines.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <tr key={l.prLineId} className={l.on ? "" : "opacity-50"}>
                  <td className="text-center"><input type="checkbox" className="!w-auto" checked={l.on} onChange={(e) => set({ on: e.target.checked })} /></td>
                  <td><b>{l.product?.name}</b></td>
                  <td>{l.open} {l.product?.uom?.code}</td>
                  <td><input type="number" className="!w-28" min="0.001" max={l.open} step="0.001" value={l.qty} onChange={(e) => set({ qty: e.target.value })} /></td>
                  <td><input type="number" className="!w-28" min="0" step="0.01" value={l.rate} onChange={(e) => set({ rate: e.target.value })} /></td>
                  <td><select className="!w-24" value={l.taxRate} onChange={(e) => set({ taxRate: e.target.value })}>{[0, 5, 12, 18, 28].map((t) => <option key={t} value={t}>{t}%</option>)}</select></td>
                  <td>{inr(Number(l.qty || 0) * Number(l.rate || 0))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="text-right mt-3"><span className="crumb-chip">Value before GST <b className="ml-1">{inr(total)}</b></span></div>
    </form>
  );
}
