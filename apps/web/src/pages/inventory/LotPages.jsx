import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { localToday } from "@erp/shared";
import { api } from "../../services/api/client.js";
import { Button, Card, ErrorText, Field, PageHeader, Status, Table, Toolbar, idate, inr } from "../../components/ui.jsx";
import { PageLoader } from "../../components/Loading.jsx";
import { promptDialog, toast } from "../../components/Feedback.jsx";

const FILTERS = [
  { id: "tracked", label: "All batches & serials" },
  { id: "expiring", label: "Expiring soon" },
  { id: "expired", label: "Expired" },
  { id: "qc", label: "Under QC" },
  { id: "rejected", label: "QC rejected" },
  { id: "all", label: "Every stock lot" },
];

function AlertTiles({ a }) {
  if (!a) return null;
  const tile = (label, v, tone, to) => (
    <Link to={to} className="kpi-tile block hover:shadow-md transition">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{v.qty}</div>
      <div className={`kpi-sub ${tone}`}>{v.lots} lot{v.lots === 1 ? "" : "s"} · {inr(v.value)}</div>
    </Link>
  );
  return (
    <div className="kpi-grid mb-4">
      {tile("Expired — cannot be sold", a.expired, a.expired.qty ? "is-bad" : "", "/inventory/batches?filter=expired")}
      {tile(`Expiring in ${a.warnDays} days`, a.expiring, a.expiring.qty ? "is-bad" : "", "/inventory/batches?filter=expiring")}
      {tile("In QC hold", a.qc, "", "/inventory/batches?filter=qc")}
      {tile("QC rejected (return / scrap)", a.rejected, a.rejected.qty ? "is-bad" : "", "/inventory/batches?filter=rejected")}
    </div>
  );
}

export function BatchesPage() {
  const [params, setParams] = useSearchParams();
  const filter = params.get("filter") || "tracked";
  const binId = params.get("binId") || "";
  const [tick, setTick] = useState(0);
  const [q, setQ] = useState("");
  const [rows, setRows] = useState(null);
  const [alerts, setAlerts] = useState(null);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  useEffect(() => { api("/inventory/alerts").then((r) => setAlerts(r.data)).catch(() => {}); }, []);
  useEffect(() => {
    setRows(null);
    const t = setTimeout(() => {
      api(`/inventory/lots?filter=${filter}${binId ? `&binId=${binId}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`).then((r) => setRows(r.data)).catch((e) => setError(e.message));
    }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [filter, q, binId, tick]);

  async function moveBin(l) {
    const bins = (await api(`/inventory/bins?warehouseId=${l.warehouseId}`)).data.filter((b) => b.isActive && b.id !== l.binId);
    if (!bins.length) return toast.info("No other bins in this warehouse — add some under Storage bins");
    const code = await promptDialog({ title: `Move ${l.product?.name}${l.batchNo ? ` · ${l.batchNo}` : ""}`, message: `Bin codes: ${bins.map((b) => b.code).join(", ")}. Type the bin, optionally followed by a quantity (e.g. "${bins[0].code} 10"). Blank quantity moves all ${l.qtyOnHand}.`, placeholder: bins[0].code, confirmText: "Move" });
    if (!code) return;
    const [c, qtyText] = code.trim().toUpperCase().split(/\s+/);
    const bin = bins.find((b) => b.code === c);
    if (!bin) return toast.error(`Bin ${c} not found in this warehouse`);
    try {
      await api(`/inventory/lots/${l.id}/move-bin`, { method: "POST", silent: true, body: { binId: bin.id, ...(qtyText ? { qty: Number(qtyText) } : {}) } });
      toast.success(`Moved to ${bin.code}`);
      setTick((t) => t + 1);
    } catch (e) { toast.error(e.message); }
  }

  return (
    <div>
      {binId && <div className="crumb-chip mb-2">Showing one bin only · <Link to="/inventory/batches" className="underline ml-1">show all</Link></div>}
      <PageHeader title="Batches & expiry" subtitle="Every batch and serial in stock, with expiry and QC status. Sales pick the earliest expiry first and never ship expired or unchecked stock." />
      <AlertTiles a={alerts} />
      <div className="seg mb-3 flex-wrap">
        {FILTERS.map((f) => <button key={f.id} type="button" className={filter === f.id ? "is-active" : ""} onClick={() => setParams({ filter: f.id })}>{f.label}</button>)}
      </div>
      <Toolbar search={q} onSearch={setQ} />
      <ErrorText error={error} />
      {!rows ? <PageLoader label="Loading lots…" /> : (
        <Table
          exportName={`Batches ${filter}`}
          rows={rows}
          onRowClick={(l) => navigate(l.serialNo || l.batchNo
            ? `/inventory/trace?${l.serialNo ? `serialNo=${encodeURIComponent(l.serialNo)}` : `batchNo=${encodeURIComponent(l.batchNo)}`}&productId=${l.productId}`
            : `/inventory/products/${l.productId}`)}
          columns={[
            { key: "product", label: "Product", render: (l) => <b>{l.product?.name}</b> },
            { key: "batch", label: "Batch / serial", render: (l) => l.serialNo ? <span className="font-mono text-xs">{l.serialNo}</span> : (l.batchNo || <span className="opacity-60">—</span>) },
            { key: "warehouse", label: "Warehouse", render: (l) => l.warehouse?.name },
            { key: "bin", label: "Bin", render: (l) => (
              <span className="flex items-center gap-1.5">{l.bin?.code || <span className="opacity-50">—</span>}
                <button type="button" className="pill !py-0.5 !px-2 !text-[11px]" onClick={(e) => { e.stopPropagation(); moveBin(l); }}>Move</button>
              </span>
            ) },
            { key: "qty", label: "Qty", render: (l) => `${l.qtyOnHand} ${l.product?.uom?.code || ""}` },
            { key: "mfg", label: "Mfg", render: (l) => (l.mfgDate ? idate(l.mfgDate) : "—") },
            { key: "exp", label: "Expiry", render: (l) => (l.expiryDate ? <span className={`exp-${l.expiry}`}>{idate(l.expiryDate)}{l.daysLeft != null && <small className="ml-1 opacity-80">({l.daysLeft < 0 ? `${-l.daysLeft}d ago` : `${l.daysLeft}d`})</small>}</span> : "—") },
            { key: "qc", label: "QC", render: (l) => <Status value={l.qcStatus === "PENDING" ? "UNDER QC" : l.qcStatus} /> },
            { key: "cost", label: "Unit cost", render: (l) => inr(l.unitCost) },
            { key: "value", label: "Value", render: (l) => inr(l.value) },
            { key: "received", label: "Received", render: (l) => idate(l.receivedAt) },
          ]}
        />
      )}
    </div>
  );
}

export function ValuationPage() {
  const [asOf, setAsOf] = useState(localToday());
  const [wh, setWh] = useState("");
  const [warehouses, setWarehouses] = useState([]);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api("/inventory/warehouses").then((r) => setWarehouses(r.data)).catch(() => {}); }, []);
  useEffect(() => {
    setData(null);
    api(`/inventory/valuation?asOf=${asOf}${wh ? `&warehouseId=${wh}` : ""}`).then(setData).catch((e) => setError(e.message));
  }, [asOf, wh]);
  return (
    <div>
      <PageHeader
        title="Stock valuation"
        subtitle="Quantity and value of stock on any date, from the stock ledger — the same figure the P&L and balance sheet use."
        actions={data && <Link to="/settings/preferences" className="crumb-chip !no-underline">Method: <b className="ml-1">{data.method === "AVERAGE" ? "Weighted average" : "FIFO"}</b></Link>}
      />
      <div className="glass-card p-4 mb-4 flex flex-wrap items-end gap-3">
        <Field label="As on"><input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></Field>
        <Field label="Warehouse">
          <select value={wh} onChange={(e) => setWh(e.target.value)}><option value="">All warehouses</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        </Field>
        {data && <div className="ml-auto text-right"><div className="text-xs text-[var(--card-muted)]">Total stock value</div><div className="text-2xl font-extrabold text-[var(--card-ink)]">{inr(data.total)}</div></div>}
      </div>
      <ErrorText error={error} />
      {!data ? <PageLoader label="Valuing stock…" /> : (
        <Table
          exportName={`Stock valuation ${asOf}`}
          rows={data.data.map((r) => ({ ...r, id: r.productId }))}
          columns={[
            { key: "sku", label: "SKU" },
            { key: "name", label: "Product", render: (r) => <Link to={`/inventory/products/${r.productId}`} className="font-semibold hover:underline">{r.name}</Link> },
            { key: "category", label: "Category" },
            { key: "qty", label: "Qty", render: (r) => `${r.qty} ${r.uom || ""}` },
            { key: "avgCost", label: "Cost / unit", render: (r) => inr(r.avgCost) },
            { key: "purchasePrice", label: "Last purchase price", render: (r) => inr(r.purchasePrice) },
            { key: "value", label: "Value", render: (r) => <b>{inr(r.value)}</b> },
          ]}
        />
      )}
    </div>
  );
}

export function TracePage() {
  const [params, setParams] = useSearchParams();
  const [kind, setKind] = useState(params.get("serialNo") ? "serial" : "batch");
  const [code, setCode] = useState(params.get("serialNo") || params.get("batchNo") || "");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const query = params.get("serialNo") || params.get("batchNo");
  const [tree, setTree] = useState(null);

  useEffect(() => {
    if (!query) return;
    setError(""); setData(null); setTree(null);
    api(`/inventory/trace?${params.toString()}`).then((r) => setData(r.data)).catch((e) => setError(e.message));
    api(`/inventory/genealogy?${params.toString()}`, { silent: true }).then((r) => setTree(r.data)).catch(() => setTree([]));
  }, [params.toString()]);

  return (
    <div>
      <PageHeader title="Batch & serial traceability" subtitle="Where a batch or serial came from, where it is now, and which customers received it — for recalls and warranty." />
      <form className="glass-card p-4 mb-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (code.trim()) setParams({ [kind === "serial" ? "serialNo" : "batchNo"]: code.trim() }); }}>
        <Field label="Look up"><select value={kind} onChange={(e) => setKind(e.target.value)}><option value="batch">Batch / lot no.</option><option value="serial">Serial no.</option></select></Field>
        <Field label={kind === "serial" ? "Serial number" : "Batch number"}><input value={code} onChange={(e) => setCode(e.target.value)} placeholder={kind === "serial" ? "IND-001" : "B2412-07"} /></Field>
        <Button type="submit">Trace</Button>
      </form>
      <ErrorText error={error} />
      {query && !data && !error && <PageLoader label="Tracing…" />}
      {data && (
        data.lots.length === 0 ? <Card><p className="text-sm">Nothing found for “{query}”.</p></Card> : (
          <>
            <div className="kpi-grid mb-4">
              <div className="kpi-tile"><div className="kpi-label">Product</div><div className="kpi-value !text-lg">{[...new Set(data.lots.map((l) => l.product.name))].join(", ")}</div></div>
              <div className="kpi-tile"><div className="kpi-label">Received</div><div className="kpi-value">{data.lots.filter((l) => !["QC", "STOCK_TRANSFER"].includes(l.sourceType)).reduce((s, l) => s + l.qtyIn, 0)}</div></div>
              <div className="kpi-tile"><div className="kpi-label">In stock now</div><div className="kpi-value">{data.lots.reduce((s, l) => s + l.qtyOnHand, 0)}</div><div className="kpi-sub">{[...new Set(data.lots.filter((l) => l.qtyOnHand > 0).map((l) => l.warehouse.name))].join(", ") || "—"}</div></div>
              <div className="kpi-tile"><div className="kpi-label">Sold to</div><div className="kpi-value !text-base">{data.soldTo.join(", ") || "—"}</div></div>
            </div>
            {tree?.map((g) => <Genealogy key={g.lotId} g={g} />)}
            <h2 className="font-bold mb-2">Movements</h2>
            <Table
              exportName={`Trace ${query}`}
              rows={data.moves.map((m, i) => ({ ...m, id: i }))}
              columns={[
                { key: "at", label: "Date", render: (m) => idate(m.at) },
                { key: "refType", label: "Movement", render: (m) => (m.refType === "QC" ? (m.qty > 0 ? "QC: rejected set aside" : "QC: moved to rejected") : m.refType.replaceAll("_", " ").toLowerCase()) },
                { key: "number", label: "Document", render: (m) => (m.path ? <Link to={m.path} className="font-semibold hover:underline">{m.number}</Link> : m.number || "—") },
                { key: "party", label: "Party", render: (m) => m.party || "—" },
                { key: "warehouse", label: "Warehouse" },
                { key: "batch", label: "Batch / serial", render: (m) => m.serialNo || m.batchNo || "—" },
                { key: "qty", label: "Qty", render: (m) => <b className={m.qty < 0 ? "text-red-700" : "text-emerald-700"}>{m.qty > 0 ? `+${m.qty}` : m.qty}</b> },
              ]}
            />
          </>
        )
      )}
    </div>
  );
}


// ------------------------------------------------------------------ genealogy (raw material ⇄ finished goods ⇄ customers)

const SRC = { GRN: "Purchased", WORK_ORDER: "Produced", STOCK_ADJUSTMENT: "Stock adjustment", OPENING: "Opening stock", SALES_RETURN: "Customer return", STOCK_TRANSFER: "Transferred", QC: "QC split" };
const EVT = { SALES_INVOICE: "Sold", WORK_ORDER: "Used in production", STOCK_TRANSFER: "Transferred", PURCHASE_RETURN: "Returned to supplier", STOCK_ADJUSTMENT: "Adjusted / written off", QC: "QC rejected", QC_DEDUCTION: "QC weight cut", BIN_MOVE: "Moved to another bin" };

function LotCard({ n, qty }) {
  return (
    <div className={`gn-card gn-${(n.sourceType || "").toLowerCase()}`}>
      <div className="gn-title"><b>{n.product}</b>{n.batchNo && <span className="gn-batch">{n.batchNo}</span>}{n.serialNo && <span className="gn-batch">S/N {n.serialNo}</span>}</div>
      <div className="gn-meta">
        {SRC[n.sourceType] || n.sourceType}{n.source?.number ? <> · {n.source.path ? <Link to={n.source.path} className="underline">{n.source.number}</Link> : n.source.number}</> : null}
        {n.source?.party ? ` · ${n.source.party}` : ""} · {idate(n.receivedAt)}
      </div>
      <div className="gn-meta">{qty != null ? `Used ${qty} ${n.uom || ""} · ` : ""}received {n.qtyIn} · in stock {n.qtyOnHand} {n.uom || ""} · {n.warehouse}</div>
    </div>
  );
}

function BackTree({ n, qty }) {
  return (
    <div className="gn-node">
      <LotCard n={n} qty={qty} />
      {n.inputs?.length > 0 && <div className="gn-children">{n.inputs.map((c) => <BackTree key={c.lotId} n={c} qty={c.usedQty} />)}</div>}
    </div>
  );
}

function ForwardTree({ n }) {
  return (
    <div className="gn-node">
      <LotCard n={n} />
      {(n.events?.length > 0 || n.outputs?.length > 0) && (
        <div className="gn-children">
          {n.events.filter((e) => !["WORK_ORDER", "STOCK_TRANSFER", "BIN_MOVE"].includes(e.type) || !n.outputs.some((o) => o.viaNumber === e.number)).map((e, i) => (
            <div key={i} className={`gn-event gn-${e.type.toLowerCase()}`}>
              <b>{EVT[e.type.replace(/_CANCEL$/, "")] || e.type}</b> {e.qty} {n.uom || ""}
              {e.number && <> · {e.path ? <Link to={e.path} className="underline">{e.number}</Link> : e.number}</>}{e.party ? ` · ${e.party}` : ""} · {idate(e.at)}
            </div>
          ))}
          {n.outputs.map((o) => (
            <div key={o.lotId} className="gn-via">
              <div className="gn-via-label">{o.via === "WORK_ORDER" ? `Made into → (${o.viaNumber || "production"})` : o.via === "STOCK_TRANSFER" ? `Transferred → ${o.viaNumber || ""}` : o.via === "BIN_MOVE" ? "Part moved to another bin →" : "→"}</div>
              <ForwardTree n={o} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Genealogy({ g }) {
  if (!g.backward && !g.forward) return null;
  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <h2 className="font-bold">Genealogy</h2>
        {g.suppliers.length > 0 && <span className="crumb-chip">Raw material from: {g.suppliers.join(", ")}</span>}
        {g.customers.length > 0 && <span className="crumb-chip">Reached customers: {g.customers.join(", ")}</span>}
      </div>
      <div className="grid xl:grid-cols-2 gap-5">
        <div>
          <div className="gn-head">◀ Made from (back to purchase)</div>
          {g.backward ? <BackTree n={g.backward} /> : null}
          {g.backward && !g.backward.inputs?.length && <div className="text-xs text-[var(--card-muted)] mt-1">This batch was {SRC[g.backward.sourceType]?.toLowerCase() || "received"} directly — no earlier materials.</div>}
        </div>
        <div>
          <div className="gn-head">Where it went (forward to customers) ▶</div>
          {g.forward ? <ForwardTree n={g.forward} /> : null}
        </div>
      </div>
    </Card>
  );
}
