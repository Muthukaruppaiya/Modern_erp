import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Button, ErrorText, Field, PageHeader, Status, Table, Toolbar, idate } from "../../components/ui.jsx";
import { Icon } from "../../components/Icons.jsx";
import { FormWorkspace, SectionCard } from "../../forms/FormLayout.jsx";
import { MagneticCard, MagneticLink } from "../../components/Interactive.jsx";
import { PageLoader } from "../../components/Loading.jsx";

const FLOW = [
  { key: "bom", label: "1. BOM", hint: "Define recipe", to: "/production/boms" },
  { key: "wo", label: "2. Work order", hint: "Plan the job", to: "/production/work-orders" },
  { key: "release", label: "3. Release", hint: "Lock materials" },
  { key: "make", label: "4. Produce", hint: "Issue & receipt" },
];

const WO_STEPS = ["DRAFT", "RELEASED", "IN_PROGRESS", "DONE"];

function FlowStrip({ active }) {
  return (
    <div className="grid sm:grid-cols-4 gap-2 mb-5">
      {FLOW.map((s) => {
        const inner = (
          <div className={`glass-card p-3 h-full ${active === s.key ? "ring-1 ring-sky-300/70" : ""}`}>
            <div className="text-[11px] font-bold uppercase tracking-wider text-sky-700/80">{s.label}</div>
            <div className="text-sm font-semibold text-slate-800 mt-1">{s.hint}</div>
          </div>
        );
        return s.to ? <Link key={s.key} to={s.to} className="no-underline">{inner}</Link> : <div key={s.key}>{inner}</div>;
      })}
    </div>
  );
}

function Stepper({ status }) {
  const idx = Math.max(0, WO_STEPS.indexOf(status));
  return (
    <div className="flex flex-wrap gap-2 mb-5">
      {WO_STEPS.map((s, i) => (
        <div key={s} className={`crumb-chip ${i <= idx && status !== "CANCELLED" ? "!bg-sky-500/15 !border-sky-300/50" : ""}`}>
          {i + 1}. {s.replace("_", " ")}
        </div>
      ))}
      {status === "CANCELLED" && <Status value="CANCELLED" />}
    </div>
  );
}

export function ProductionHomePage() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api("/production/summary").then((r) => setData(r.data)).catch((e) => setError(e.message)); }, []);
  const tiles = [
    { label: "BOMs", value: data?.boms ?? "—", to: "/production/boms", hint: "Recipes on file" },
    { label: "Draft jobs", value: data?.draft ?? "—", to: "/production/work-orders?status=DRAFT", hint: "Waiting to release" },
    { label: "On floor", value: (data?.released || 0) + (data?.inProgress || 0), to: "/production/work-orders?status=IN_PROGRESS", hint: "Released or in progress" },
    { label: "Completed", value: data?.done ?? "—", to: "/production/work-orders?status=DONE", hint: "Stock already posted" },
  ];
  return (
    <div>
      <PageHeader
        title="Production"
        subtitle="BOM → work order → release → produce. Completing a job issues components and receipts the finished item."
        actions={
          <div className="flex gap-2">
            <Link to="/production/boms/new" className="pill">New BOM</Link>
            <Link to="/production/work-orders/new" className="pill pill-dark">New work order</Link>
          </div>
        }
      />
      <ErrorText error={error} />
      <FlowStrip active="bom" />
      <div className="stagger grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
        {tiles.map((t) => (
          <MagneticLink key={t.label} to={t.to} className="p-5 block">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">{t.label}</div>
            <div className="text-[28px] font-bold mt-2">{t.value}</div>
            <p className="text-xs text-slate-500 mt-2">{t.hint}</p>
          </MagneticLink>
        ))}
      </div>
      <MagneticCard className="p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold">Recent jobs</h2>
          <Link to="/production/work-orders" className="pill">All work orders</Link>
        </div>
        <Table
          columns={[
            { key: "number", label: "WO" },
            { key: "product", label: "Item", render: (r) => r.product?.name },
            { key: "qty", label: "Qty" },
            { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
          ]}
          rows={data?.recent || []}
          onRowClick={(r) => navigate(`/production/work-orders/${r.id}`)}
        />
      </MagneticCard>
    </div>
  );
}

export function BomsPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => { api("/production/boms").then((r) => setRows(r.data)).catch((e) => setError(e.message)); }, []);
  const filtered = rows.filter((r) => !search || r.name.toLowerCase().includes(search.toLowerCase()) || r.number.toLowerCase().includes(search.toLowerCase()) || r.product?.name?.toLowerCase().includes(search.toLowerCase()));
  return (
    <div>
      <PageHeader title="Bill of materials" subtitle="Each finished item needs a recipe before you can raise a work order." actions={<Link to="/production/boms/new" className="pill pill-dark"><Icon name="plus" size={16} /> New BOM</Link>} />
      <FlowStrip active="bom" />
      <ErrorText error={error} />
      <Toolbar search={search} onSearch={setSearch} />
      <Table
        onRowClick={(r) => navigate(`/production/boms/${r.id}`)}
        columns={[
          { key: "number", label: "BOM no." },
          { key: "name", label: "Name" },
          { key: "product", label: "Finished item", render: (r) => r.product?.name },
          { key: "outputQty", label: "Output qty" },
          { key: "lines", label: "Components", render: (r) => r.lines?.length || 0 },
          { key: "next", label: "", render: (r) => <Link className="pill !py-1" to={`/production/work-orders/new?bomId=${r.id}`} onClick={(e) => e.stopPropagation()}>Make</Link> },
        ]}
        rows={filtered}
      />
    </div>
  );
}

export function BomFormPage() {
  const navigate = useNavigate();
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState({ name: "", productId: "", outputQty: 1, notes: "", lines: [{ productId: "", qty: 1, scrapPct: 0 }] });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { api("/inventory/products?pageSize=200").then((r) => setProducts(r.data)).catch((e) => setError(e.message)); }, []);
  function setLine(i, patch) {
    setForm((f) => ({ ...f, lines: f.lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)) }));
  }
  function pickProduct(id) {
    const p = products.find((x) => x.id === id);
    setForm((f) => ({ ...f, productId: id, name: f.name || (p ? `${p.name} BOM` : "") }));
  }
  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await api("/production/boms", {
        method: "POST",
        body: {
          ...form,
          outputQty: Number(form.outputQty || 1),
          lines: form.lines.filter((l) => l.productId).map((l) => ({ productId: l.productId, qty: Number(l.qty), scrapPct: Number(l.scrapPct || 0) })),
        },
      });
      navigate(`/production/boms/${created.data.id}`);
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }
  const components = products.filter((p) => p.id !== form.productId);
  return (
    <FormWorkspace title="New BOM" subtitle="Save the recipe, then raise a work order from the BOM page." backTo="/production/boms" onSubmit={submit} saving={saving} error={error}>
      <FlowStrip active="bom" />
      <SectionCard title="Finished good">
        <Field label="Product">
          <select required value={form.productId} onChange={(e) => pickProduct(e.target.value)}>
            <option value="">Select finished item</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}
          </select>
        </Field>
        <Field label="BOM name"><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Output qty of this recipe"><input type="number" min="0.001" step="0.001" value={form.outputQty} onChange={(e) => setForm({ ...form, outputQty: e.target.value })} /></Field>
        <Field label="Notes" className="span-all"><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      </SectionCard>
      <SectionCard title="Components to consume">
        <div className="span-all space-y-3">
          {form.lines.map((line, i) => (
            <div key={i} className="grid sm:grid-cols-[1fr_120px_120px_auto] gap-3 items-end">
              <Field label={i === 0 ? "Component" : ""}>
                <select value={line.productId} onChange={(e) => setLine(i, { productId: e.target.value })}>
                  <option value="">Select</option>
                  {components.map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}
                </select>
              </Field>
              <Field label={i === 0 ? "Qty" : ""}>
                <input type="number" min="0.001" step="0.001" value={line.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
              </Field>
              <Field label={i === 0 ? "Scrap %" : ""}>
                <input type="number" min="0" step="0.1" value={line.scrapPct} onChange={(e) => setLine(i, { scrapPct: e.target.value })} />
              </Field>
              <button type="button" className="pill !mb-0" onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, idx) => idx !== i) }))}>Remove</button>
            </div>
          ))}
          <button type="button" className="pill" onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, { productId: "", qty: 1, scrapPct: 0 }] }))}>Add component</button>
        </div>
      </SectionCard>
    </FormWorkspace>
  );
}

export function BomHistoryPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [row, setRow] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api(`/production/boms/${id}`).then((r) => setRow(r.data)).catch((e) => setError(e.message)); }, [id]);
  if (!row) return <PageLoader label="Loading BOM…" />;
  return (
    <div>
      <PageHeader
        title={`${row.number} · ${row.name}`}
        subtitle={`Finished item: ${row.product?.name || "—"} · output ${row.outputQty}`}
        actions={
          <div className="flex gap-2">
            <Link to={`/production/work-orders/new?bomId=${row.id}`} className="pill pill-dark">Raise work order</Link>
            <Link to="/production/boms" className="pill">All BOMs</Link>
          </div>
        }
      />
      <FlowStrip active="wo" />
      <ErrorText error={error} />
      <div className="grid lg:grid-cols-3 gap-4">
        <MagneticCard className="lg:col-span-2 p-5">
          <h2 className="font-semibold mb-3">Recipe</h2>
          <Table
            columns={[
              { key: "sku", label: "SKU", render: (r) => r.product?.sku },
              { key: "name", label: "Item", render: (r) => r.product?.name },
              { key: "qty", label: "Qty / output" },
              { key: "scrapPct", label: "Scrap %" },
            ]}
            rows={row.lines}
          />
        </MagneticCard>
        <MagneticCard className="p-5">
          <h2 className="font-semibold mb-3">Jobs from this BOM</h2>
          {(row.workOrders || []).length === 0 && <p className="text-sm text-slate-500">No work orders yet.</p>}
          <div className="space-y-2">
            {(row.workOrders || []).map((w) => (
              <button key={w.id} type="button" className="w-full text-left pill !justify-between" onClick={() => navigate(`/production/work-orders/${w.id}`)}>
                <span>{w.number}</span>
                <Status value={w.status} />
              </button>
            ))}
          </div>
        </MagneticCard>
      </div>
    </div>
  );
}

export function WorkOrdersPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filter = params.get("status") || "ALL";
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => { api("/production/work-orders").then((r) => setRows(r.data)).catch((e) => setError(e.message)); }, []);
  const shown = filter === "ALL" ? rows : rows.filter((r) => r.status === filter);
  const counts = useMemo(() => ({
    ALL: rows.length,
    DRAFT: rows.filter((r) => r.status === "DRAFT").length,
    RELEASED: rows.filter((r) => r.status === "RELEASED").length,
    IN_PROGRESS: rows.filter((r) => r.status === "IN_PROGRESS").length,
    DONE: rows.filter((r) => r.status === "DONE").length,
  }), [rows]);
  const tabs = ["ALL", "DRAFT", "RELEASED", "IN_PROGRESS", "DONE"];
  return (
    <div>
      <PageHeader title="Work orders" subtitle="Release a draft before you can post production stock." actions={<Link to="/production/work-orders/new" className="pill pill-dark"><Icon name="plus" size={16} /> New work order</Link>} />
      <FlowStrip active="wo" />
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2 mb-4">
        {tabs.map((t) => (
          <button key={t} type="button" className={`pill ${filter === t ? "pill-dark" : ""}`} onClick={() => setParams(t === "ALL" ? {} : { status: t })}>
            {t.replace("_", " ")} · {counts[t] || 0}
          </button>
        ))}
      </div>
      <Table
        onRowClick={(r) => navigate(`/production/work-orders/${r.id}`)}
        columns={[
          { key: "number", label: "WO no." },
          { key: "product", label: "Item", render: (r) => r.product?.name },
          { key: "bom", label: "BOM", render: (r) => r.bom?.number },
          { key: "qty", label: "Qty" },
          { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
          { key: "dueDate", label: "Due", render: (r) => idate(r.dueDate) },
        ]}
        rows={shown}
      />
    </div>
  );
}

export function WorkOrderFormPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [boms, setBoms] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [form, setForm] = useState({ bomId: params.get("bomId") || "", warehouseId: "", qty: 1, dueDate: "", notes: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api("/production/boms").then((r) => {
      setBoms(r.data);
      if (!form.warehouseId) { /* keep */ }
    }).catch((e) => setError(e.message));
    api("/inventory/warehouses").then((r) => {
      setWarehouses(r.data);
      const def = r.data.find((w) => w.isDefault) || r.data[0];
      if (def) setForm((f) => ({ ...f, warehouseId: f.warehouseId || def.id }));
    }).catch((e) => setError(e.message));
  }, []);
  const bom = boms.find((b) => b.id === form.bomId);
  const preview = useMemo(() => {
    if (!bom) return [];
    const factor = Number(form.qty || 0) / Number(bom.outputQty || 1);
    return (bom.lines || []).map((l) => ({
      id: l.id,
      name: l.product?.name,
      need: (Number(l.qty) * factor * (1 + Number(l.scrapPct || 0) / 100)).toFixed(3),
    }));
  }, [bom, form.qty]);
  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await api("/production/work-orders", { method: "POST", body: { ...form, qty: Number(form.qty), dueDate: form.dueDate || undefined } });
      navigate(`/production/work-orders/${created.data.id}`);
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }
  return (
    <FormWorkspace title="New work order" subtitle="Saved as Draft. Release it, then start production and post stock." backTo="/production/work-orders" onSubmit={submit} saving={saving} error={error}>
      <FlowStrip active="wo" />
      <SectionCard title="Job">
        <Field label="BOM">
          <select required value={form.bomId} onChange={(e) => setForm({ ...form, bomId: e.target.value })}>
            <option value="">Select recipe</option>
            {boms.map((b) => <option key={b.id} value={b.id}>{b.number} · {b.name}</option>)}
          </select>
        </Field>
        <Field label="Warehouse">
          <select required value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}>
            <option value="">Select</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
          </select>
        </Field>
        <Field label="Qty to make"><input type="number" min="0.001" step="0.001" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} /></Field>
        <Field label="Due date"><input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
        <Field label="Notes" className="span-all"><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      </SectionCard>
      {preview.length > 0 && (
        <SectionCard title="Materials that will be issued">
          <div className="span-all">
            <Table
              columns={[
                { key: "name", label: "Component" },
                { key: "need", label: "Required qty" },
              ]}
              rows={preview}
            />
          </div>
        </SectionCard>
      )}
    </FormWorkspace>
  );
}

export function WorkOrderHistoryPage() {
  const { id } = useParams();
  const [row, setRow] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  async function load() {
    const r = await api(`/production/work-orders/${id}`);
    setRow(r.data);
  }
  useEffect(() => { load().catch((e) => setError(e.message)); }, [id]);
  async function act(path, body) {
    setBusy(path);
    setError("");
    try {
      await api(`/production/work-orders/${id}/${path}`, { method: "POST", body });
      await load();
    } catch (e) { setError(e.message); } finally { setBusy(""); }
  }
  if (!row) return <PageLoader label="Loading work order…" />;
  const short = (row.materials || []).some((m) => m.short > 0);
  const canRelease = row.status === "DRAFT";
  const canStart = row.status === "RELEASED";
  const canComplete = row.status === "RELEASED" || row.status === "IN_PROGRESS";
  return (
    <div>
      <PageHeader
        title={`${row.number} · ${row.product?.name || ""}`}
        subtitle={`${row.warehouse?.name || ""} · make ${row.qty} · BOM ${row.bom?.number || ""}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {canRelease && <Button disabled={!!busy} onClick={() => act("status", { status: "RELEASED" })}>{busy ? "…" : "Release"}</Button>}
            {canStart && <Button disabled={!!busy} onClick={() => act("status", { status: "IN_PROGRESS" })}>{busy ? "…" : "Start on floor"}</Button>}
            {canComplete && <Button disabled={!!busy || short} onClick={() => act("complete")}>{busy === "complete" ? "Posting…" : "Complete & post stock"}</Button>}
            {row.status !== "DONE" && row.status !== "CANCELLED" && (
              <button type="button" className="pill" disabled={!!busy} onClick={() => act("status", { status: "CANCELLED" })}>Cancel</button>
            )}
            <Link to="/production/work-orders" className="pill">All jobs</Link>
          </div>
        }
      />
      <Stepper status={row.status} />
      <ErrorText error={error} />
      {short && canComplete && (
        <div className="mb-4 text-sm rounded-xl px-3 py-2 bg-amber-400/15 border border-amber-300/40 text-amber-900">
          Short stock on one or more components. Receive material or reduce qty before posting.
        </div>
      )}
      {row.status === "DONE" && (
        <div className="mb-4 text-sm rounded-xl px-3 py-2 bg-emerald-400/15 border border-emerald-300/40 text-emerald-900">
          Posted {idate(row.completedAt)}. Components issued, finished qty {row.qty} received in {row.warehouse?.name}.
        </div>
      )}
      <div className="grid lg:grid-cols-3 gap-4">
        <MagneticCard className="lg:col-span-2 p-5">
          <h2 className="font-semibold mb-3">Material check</h2>
          <Table
            columns={[
              { key: "item", label: "Component", render: (r) => r.product?.name },
              { key: "required", label: "Required" },
              { key: "onHand", label: "On hand" },
              { key: "short", label: "Short", render: (r) => r.short > 0 ? <span className="text-rose-600 font-semibold">{r.short}</span> : "—" },
            ]}
            rows={row.materials || []}
          />
        </MagneticCard>
        <MagneticCard className="p-5">
          <h2 className="font-semibold mb-3">Next step</h2>
          <ol className="text-sm space-y-2 text-slate-600 list-decimal pl-4">
            <li className={row.status !== "DRAFT" ? "opacity-50" : ""}>Release the job when the floor is ready.</li>
            <li className={row.status !== "RELEASED" ? "opacity-50" : ""}>Start on floor while work is running.</li>
            <li className={!canComplete || row.status === "DONE" ? "opacity-50" : ""}>Complete to issue components and receipt the finished item.</li>
          </ol>
          <Link to={`/production/boms/${row.bomId}`} className="pill mt-4 inline-flex">Open BOM</Link>
        </MagneticCard>
      </div>
    </div>
  );
}
