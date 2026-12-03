import { localToday } from "@erp/shared";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Button, Card, ErrorText, Field, PageHeader, Status, Table, idate, inr } from "../../components/ui.jsx";
import { toast } from "../../components/Feedback.jsx";
import { PageLoader } from "../../components/Loading.jsx";
import { useBundle } from "../../hooks/useBundle.js";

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

/** Bins of a warehouse, for location pickers. */
export function useBins(warehouseId) {
  const [bins, setBins] = useState([]);
  useEffect(() => {
    if (!warehouseId) return setBins([]);
    api(`/inventory/bins?warehouseId=${warehouseId}`, { silent: true }).then((r) => setBins(r.data.filter((b) => b.isActive))).catch(() => setBins([]));
  }, [warehouseId]);
  return bins;
}
export function BinSelect({ bins, value, onChange, label = "Bin / rack" }) {
  return (
    <Field label={label}>
      <select value={value || ""} onChange={(e) => onChange(e.target.value)}>
        <option value="">{bins.length ? "No bin" : "No bins in this warehouse"}</option>
        {bins.map((b) => <option key={b.id} value={b.id}>{b.code}{b.name ? ` — ${b.name}` : ""}</option>)}
      </select>
    </Field>
  );
}

const blankLine = () => ({ productId: "", qty: "", unitCost: "", batchNo: "", mfgDate: "", expiryDate: "", serialText: "", binId: "" });
function lineBody(l, sign = 1) {
  const serials = serialList(l.serialText);
  return {
    productId: l.productId, batchNo: l.batchNo || undefined, mfgDate: l.mfgDate || undefined, expiryDate: l.expiryDate || undefined,
    serialNos: serials.length ? serials : undefined, binId: l.binId || undefined,
    ...(sign ? { qtyDelta: Number(l.qty) * sign, ...(l.unitCost !== "" && sign > 0 ? { unitCost: Number(l.unitCost) } : {}) } : { qty: Number(l.qty) }),
  };
}

/** One editable stock line: item, qty, batch / expiry / serials, bin. */
function StockLine({ l, set, remove, products, bins, inbound, showCost }) {
  const p = products.find((x) => x.id === l.productId);
  const serial = p?.trackingMode === "SERIAL";
  const tracked = p && (p.trackingMode !== "NONE" || p.hasExpiry);
  return (
    <div className="stock-line">
      <Field label="Item" className="sl-item">
        <select required value={l.productId} onChange={(e) => set({ productId: e.target.value })}>
          <option value="">Choose…</option>
          {products.filter((x) => x.type !== "SERVICE").map((x) => <option key={x.id} value={x.id}>{x.sku} — {x.name}</option>)}
        </select>
      </Field>
      <Field label="Qty"><input required type="number" min="0.001" step="0.001" value={l.qty} onChange={(e) => set({ qty: e.target.value })} /></Field>
      {showCost && inbound && <Field label="Cost / unit (blank = average)"><input type="number" min="0" step="0.01" value={l.unitCost} onChange={(e) => set({ unitCost: e.target.value })} /></Field>}
      {tracked && !serial && <Field label={inbound ? "Batch (blank = auto)" : "Batch (blank = FEFO/FIFO)"}><input value={l.batchNo} onChange={(e) => set({ batchNo: e.target.value })} /></Field>}
      {tracked && inbound && !serial && <Field label="Mfg date"><input type="date" value={l.mfgDate} onChange={(e) => set({ mfgDate: e.target.value })} /></Field>}
      {tracked && inbound && p.hasExpiry && <Field label="Expiry"><input type="date" value={l.expiryDate} onChange={(e) => set({ expiryDate: e.target.value })} /></Field>}
      {(inbound || !showCost) && <BinSelect bins={bins} value={l.binId} onChange={(v) => set({ binId: v })} label={showCost ? "Bin / rack" : "To bin / rack"} />}
      <button type="button" className="text-red-600 px-2 self-end pb-2" onClick={remove}>×</button>
      {serial && <Field label={inbound ? `Serial numbers (${serialList(l.serialText).length} of ${Number(l.qty) || 0})` : "Serials to take (blank = oldest)"} className="sl-wide"><textarea rows={2} value={l.serialText} onChange={(e) => set({ serialText: e.target.value })} /></Field>}
    </div>
  );
}

// ------------------------------------------------------------------ adjustments

export function AdjustmentsPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api("/inventory/adjustments").then((r) => setRows(r.data)).catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="Stock adjustments" subtitle="History of stock added or written off. Open one to see its items, batches, bins and value." actions={<Link className="pill pill-dark" to="/inventory/adjustments/new">+ New adjustment</Link>} />
      <ErrorText error={error} />
      {!rows ? <PageLoader /> : (
        <Table exportName="Stock adjustments" rows={rows} onRowClick={(r) => navigate(`/inventory/adjustments/${r.id}`)} columns={[
          { key: "number", label: "Number", render: (r) => <b>{r.number}</b> },
          { key: "date", label: "Date", render: (r) => idate(r.date) },
          { key: "reason", label: "Reason", render: (r) => r.reason || "—" },
          { key: "lines", label: "Items", render: (r) => r.lines.length },
          { key: "in", label: "Added", render: (r) => r.lines.filter((l) => Number(l.qtyDelta) > 0).length || "—" },
          { key: "out", label: "Removed", render: (r) => r.lines.filter((l) => Number(l.qtyDelta) < 0).length || "—" },
          { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
        ]} />
      )}
    </div>
  );
}

export function AdjustmentFormPage() {
  const navigate = useNavigate();
  const { bundle } = useBundle();
  const [head, setHead] = useState({ warehouseId: "", date: localToday(), reason: "", direction: "in" });
  const [lines, setLines] = useState([blankLine()]);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (!head.warehouseId && bundle.warehouses?.length) setHead((h) => ({ ...h, warehouseId: (bundle.warehouses.find((w) => w.isDefault) || bundle.warehouses[0]).id })); }, [bundle.warehouses?.length]);
  const bins = useBins(head.warehouseId);
  const inbound = head.direction === "in";
  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api("/inventory/adjustments", { method: "POST", silent: true, body: { warehouseId: head.warehouseId, date: head.date, reason: head.reason, lines: lines.filter((l) => l.productId).map((l) => lineBody(l, inbound ? 1 : -1)) } });
      toast.success(`Adjustment ${r.data.number} posted`);
      navigate(`/inventory/adjustments/${r.data.id}`);
    } catch (err) { toast.error(err.message); } finally { setSaving(false); }
  }
  return (
    <form onSubmit={save}>
      <PageHeader title="New stock adjustment" subtitle="Add stock found / opening stock, or write off damaged, expired, lost or QC-rejected stock." actions={<><Link className="pill" to="/inventory/adjustments">Back to list</Link><Button type="submit" disabled={saving}>{saving ? "Posting…" : "Post adjustment"}</Button></>} />
      <div className="glass-card p-4 mb-4 grid md:grid-cols-4 gap-3">
        <Field label="Type"><select value={head.direction} onChange={(e) => setHead({ ...head, direction: e.target.value })}><option value="in">Add stock (+)</option><option value="out">Remove / write off (−)</option></select></Field>
        <Field label="Warehouse"><select value={head.warehouseId} onChange={(e) => setHead({ ...head, warehouseId: e.target.value })}>{(bundle.warehouses || []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
        <Field label="Date"><input type="date" value={head.date} onChange={(e) => setHead({ ...head, date: e.target.value })} /></Field>
        <Field label="Reason"><input required value={head.reason} onChange={(e) => setHead({ ...head, reason: e.target.value })} placeholder={inbound ? "Opening stock, found in count…" : "Damaged, expired, lost, QC reject…"} /></Field>
      </div>
      <div className="glass-card p-4 space-y-3">
        {lines.map((l, i) => (
          <StockLine key={i} l={l} products={bundle.products || []} bins={bins} inbound={inbound} showCost
            set={(patch) => setLines(lines.map((x, j) => (j === i ? { ...x, ...patch } : x)))} remove={() => setLines(lines.filter((_, j) => j !== i))} />
        ))}
        <Button type="button" variant="glass" onClick={() => setLines([...lines, blankLine()])}>+ Add item</Button>
      </div>
    </form>
  );
}

export function AdjustmentViewPage() {
  const { id } = useParams();
  const [a, setA] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api(`/inventory/adjustments/${id}`).then((r) => setA(r.data)).catch((e) => setError(e.message)); }, [id]);
  if (error) return <ErrorText error={error} />;
  if (!a) return <PageLoader />;
  return (
    <div>
      <PageHeader title={a.number} subtitle={`${idate(a.date)} · ${a.warehouse} · ${a.reason || ""}`} actions={<><Link className="pill" to="/inventory/adjustments">All adjustments</Link><Link className="pill pill-dark" to="/inventory/adjustments/new">+ New adjustment</Link></>} />
      <div className="flex gap-2 mb-4"><Status value={a.status} /><span className="crumb-chip">Value {inr(a.lines.reduce((s, l) => s + l.value, 0))}</span></div>
      <Table exportName={a.number} rows={a.lines} columns={[
        { key: "item", label: "Item", render: (l) => <b>{l.product?.name}</b> },
        { key: "qty", label: "Qty", render: (l) => <span className={Number(l.qtyDelta) < 0 ? "text-red-700 font-bold" : "text-emerald-700 font-bold"}>{Number(l.qtyDelta) > 0 ? "+" : ""}{Number(l.qtyDelta)} {l.product?.uom?.code}</span> },
        { key: "batch", label: "Batches / serials", render: (l) => (l.lots.length ? l.lots.map((x) => x.serialNo || x.batchNo || "—").join(", ") : "—") },
        { key: "bin", label: "Bin", render: (l) => l.bin?.code || "—" },
        { key: "value", label: "Value", render: (l) => inr(l.value) },
      ]} />
    </div>
  );
}

// ------------------------------------------------------------------ transfers

export function TransfersPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api("/inventory/transfers").then((r) => setRows(r.data)).catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="Stock transfers" subtitle="History of stock moved between warehouses. Batches, expiry, serials and cost move with the goods." actions={<Link className="pill pill-dark" to="/inventory/transfers/new">+ New transfer</Link>} />
      <ErrorText error={error} />
      {!rows ? <PageLoader /> : (
        <Table exportName="Stock transfers" rows={rows} onRowClick={(r) => navigate(`/inventory/transfers/${r.id}`)} columns={[
          { key: "number", label: "Number", render: (r) => <b>{r.number}</b> },
          { key: "date", label: "Date", render: (r) => idate(r.date) },
          { key: "from", label: "From", render: (r) => r.fromWarehouse?.name },
          { key: "to", label: "To", render: (r) => r.toWarehouse?.name },
          { key: "lines", label: "Items", render: (r) => r.lines.length },
          { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
        ]} />
      )}
    </div>
  );
}

export function TransferFormPage() {
  const navigate = useNavigate();
  const { bundle } = useBundle();
  const whs = bundle.warehouses || [];
  const [head, setHead] = useState({ fromWarehouseId: "", toWarehouseId: "", date: localToday() });
  const [lines, setLines] = useState([blankLine()]);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (!head.fromWarehouseId && whs.length) setHead((h) => ({ ...h, fromWarehouseId: whs[0].id, toWarehouseId: (whs[1] || whs[0]).id })); }, [whs.length]);
  const bins = useBins(head.toWarehouseId);
  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api("/inventory/transfers", { method: "POST", silent: true, body: { ...head, lines: lines.filter((l) => l.productId).map((l) => lineBody(l, 0)) } });
      toast.success(`Transfer ${r.data.number} done`);
      navigate(`/inventory/transfers/${r.data.id}`);
    } catch (err) { toast.error(err.message); } finally { setSaving(false); }
  }
  return (
    <form onSubmit={save}>
      <PageHeader title="New stock transfer" subtitle="Move stock to another warehouse and, optionally, straight into a bin there." actions={<><Link className="pill" to="/inventory/transfers">Back to list</Link><Button type="submit" disabled={saving}>{saving ? "Moving…" : "Transfer stock"}</Button></>} />
      <div className="glass-card p-4 mb-4 grid md:grid-cols-3 gap-3">
        <Field label="From warehouse"><select value={head.fromWarehouseId} onChange={(e) => setHead({ ...head, fromWarehouseId: e.target.value })}>{whs.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
        <Field label="To warehouse"><select value={head.toWarehouseId} onChange={(e) => setHead({ ...head, toWarehouseId: e.target.value })}>{whs.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
        <Field label="Date"><input type="date" value={head.date} onChange={(e) => setHead({ ...head, date: e.target.value })} /></Field>
      </div>
      <div className="glass-card p-4 space-y-3">
        {lines.map((l, i) => (
          <StockLine key={i} l={l} products={bundle.products || []} bins={bins} inbound={false}
            set={(patch) => setLines(lines.map((x, j) => (j === i ? { ...x, ...patch } : x)))} remove={() => setLines(lines.filter((_, j) => j !== i))} />
        ))}
        <Button type="button" variant="glass" onClick={() => setLines([...lines, blankLine()])}>+ Add item</Button>
      </div>
    </form>
  );
}

export function TransferViewPage() {
  const { id } = useParams();
  const [t, setT] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api(`/inventory/transfers/${id}`).then((r) => setT(r.data)).catch((e) => setError(e.message)); }, [id]);
  if (error) return <ErrorText error={error} />;
  if (!t) return <PageLoader />;
  return (
    <div>
      <PageHeader title={t.number} subtitle={`${idate(t.date)} · ${t.fromWarehouse?.name} → ${t.toWarehouse?.name}`} actions={<><Link className="pill" to="/inventory/transfers">All transfers</Link><Link className="pill pill-dark" to="/inventory/transfers/new">+ New transfer</Link></>} />
      <div className="flex gap-2 mb-4"><Status value={t.status} /></div>
      <Table exportName={t.number} rows={t.lines} columns={[
        { key: "item", label: "Item", render: (l) => <b>{l.product?.name}</b> },
        { key: "qty", label: "Qty", render: (l) => `${Number(l.qty)} ${l.product?.uom?.code || ""}` },
        { key: "batch", label: "Batches / serials moved", render: (l) => [...new Set(l.lots.map((x) => x.serialNo || x.batchNo).filter(Boolean))].join(", ") || "—" },
        { key: "bin", label: "Into bin", render: (l) => l.bin?.code || "—" },
      ]} />
    </div>
  );
}

// ------------------------------------------------------------------ storage bins

export function BinsPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const load = () => api("/inventory/bins").then((r) => setRows(r.data)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  return (
    <div>
      <PageHeader title="Storage bins & racks" subtitle="Locations inside each warehouse (rack / shelf / bin) — for spares and any item you want to find quickly. Open a bin to see what is in it." actions={<Link className="pill pill-dark" to="/inventory/bins/new">+ New bin</Link>} />
      <ErrorText error={error} />
      {!rows ? <PageLoader /> : (
        <Table exportName="Storage bins" rows={rows} onRowClick={(b) => navigate(`/inventory/batches?filter=all&binId=${b.id}`)} columns={[
          { key: "warehouse", label: "Warehouse" },
          { key: "code", label: "Bin", render: (b) => <b>{b.code}</b> },
          { key: "name", label: "Description", render: (b) => b.name || "—" },
          { key: "lots", label: "Lots stored" },
          { key: "isActive", label: "Status", render: (b) => <Status value={b.isActive ? "ACTIVE" : "INACTIVE"} /> },
          { key: "act", label: "", render: (b) => <button type="button" className="pill !py-1 !text-xs" onClick={async (e) => { e.stopPropagation(); await api(`/inventory/bins/${b.id}`, { method: "PUT", body: { isActive: !b.isActive } }); load(); }}>{b.isActive ? "Deactivate" : "Activate"}</button> },
        ]} />
      )}
    </div>
  );
}

export function BinFormPage() {
  const navigate = useNavigate();
  const { bundle } = useBundle();
  const [f, setF] = useState({ warehouseId: "", code: "", name: "", more: "" });
  useEffect(() => { if (!f.warehouseId && bundle.warehouses?.length) setF((x) => ({ ...x, warehouseId: bundle.warehouses[0].id })); }, [bundle.warehouses?.length]);
  async function save(e) {
    e.preventDefault();
    // Several codes at once: "R1-B1, R1-B2" or one per line.
    const codes = [f.code, ...serialList(f.more)].map((c) => c.trim()).filter(Boolean);
    let ok = 0;
    for (const code of codes) {
      try { await api("/inventory/bins", { method: "POST", silent: true, body: { warehouseId: f.warehouseId, code, name: codes.length === 1 ? f.name || null : null } }); ok++; }
      catch (err) { toast.error(`${code}: ${err.message}`); }
    }
    if (ok) { toast.success(`${ok} bin(s) created`); navigate("/inventory/bins"); }
  }
  return (
    <form onSubmit={save}>
      <PageHeader title="New storage bin" subtitle="Name bins the way the store is laid out, e.g. R1-B05 = rack 1, bin 5." actions={<><Link className="pill" to="/inventory/bins">Back to list</Link><Button type="submit">Create</Button></>} />
      <div className="glass-card p-4 grid md:grid-cols-3 gap-3">
        <Field label="Warehouse"><select value={f.warehouseId} onChange={(e) => setF({ ...f, warehouseId: e.target.value })}>{(bundle.warehouses || []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
        <Field label="Bin code"><input required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="R1-B05" /></Field>
        <Field label="Description"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Bearings & seals" /></Field>
        <Field label="More bin codes (optional — create many at once)" className="md:col-span-3"><textarea rows={2} value={f.more} onChange={(e) => setF({ ...f, more: e.target.value.toUpperCase() })} placeholder="R1-B06, R1-B07, R2-B01" /></Field>
      </div>
    </form>
  );
}
