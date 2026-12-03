import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { localToday } from "@erp/shared";
import { api } from "../../services/api/client.js";
import { Button, Card, ErrorText, Field, PageHeader, Status, Table, idate, inr } from "../../components/ui.jsx";
import { PageLoader } from "../../components/Loading.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { useBundle } from "../../hooks/useBundle.js";
import { Icon } from "../../components/Icons.jsx";

// ------------------------------------------------------------------ Reports centre

const GROUPS = [
  { title: "Financial statements", icon: "ledger", perm: "finance.view", items: [
    ["Trial balance", "/finance/trial-balance", "Debit / credit balance of every account"],
    ["Profit & loss", "/finance/profit-loss", "Trading + P&L, by branch or cost centre"],
    ["Balance sheet", "/finance/balance-sheet", "Assets, liabilities and capital on a date"],
    ["Cash flow statement", "/reports/cash-flow", "Operating, investing, financing cash", true],
    ["Branch-wise P&L", "/finance/reports/branch-pl", "Every branch side by side"],
    ["Cost-centre P&L", "/finance/reports/cost-centres", "Income and expense per cost centre"],
  ] },
  { title: "Books & registers", icon: "ledger", perm: "finance.view", items: [
    ["Day book", "/finance/day-book", "All vouchers of a period"],
    ["General ledger", "/finance/ledger", "Any account with running balance"],
    ["Cash & bank book", "/finance/cash-bank", "Cash and bank accounts"],
    ["Party ledger", "/finance/party-ledger", "Customer / supplier statement"],
    ["Journal vouchers", "/finance/journals", "Voucher register"],
    ["Sales register", "/reports/register/sales", "Invoice-wise with GST, B2B / B2C", true, "sales.view"],
    ["Purchase register", "/reports/register/purchase", "Bill-wise with GST and TDS", true, "purchase.view"],
    ["Expense analysis", "/reports/expense-analysis", "Expense heads month by month", true],
  ] },
  { title: "Receivables & payables", icon: "trend", perm: "finance.view", items: [
    ["Receivables aging", "/finance/aging/receivable", "Who owes you, by age"],
    ["Payables aging", "/finance/aging/payable", "What you owe, by age"],
    ["Bank reconciliation", "/finance/bank-reconciliation", "Book vs bank"],
  ] },
  { title: "GST, TDS & TCS", icon: "shield", perm: "finance.view", items: [
    ["GST summary (GSTR-3B)", "/finance/gst-summary", "Output tax, input credit, set-off"],
    ["HSN summary (GSTR-1)", "/reports/hsn-summary", "HSN-wise quantity, value and tax", true],
    ["TDS register", "/finance/tds-register", "Deducted, deposited, PAN (26Q)"],
    ["TCS register", "/finance/tcs-register", "Collected and paid"],
  ] },
  { title: "Profit & planning", icon: "chart", perm: "finance.view", items: [
    ["Item-wise gross profit", "/reports/item-profit", "Sales vs FIFO / average cost per item", true],
    ["Budget vs actual", "/finance/budgets", "Budgets by head, branch, cost centre"],
    ["Analytics", "/analytics", "Trends, top customers and items", false, "dashboard.view"],
  ] },
  { title: "Stock & inventory", icon: "box", perm: "inventory.view", items: [
    ["Stock summary", "/reports/stock-summary", "Opening · in · out · closing with value", true],
    ["Item stock ledger", "/reports/stock-ledger", "Every movement of an item, running balance", true],
    ["Stock valuation", "/inventory/valuation", "Value on any date (FIFO / average)"],
    ["Warehouse-wise stock", "/reports/stock-by-warehouse", "Items across godowns", true],
    ["Stock ageing", "/reports/stock-ageing", "How long stock has been lying", true],
    ["Slow & non-moving", "/reports/non-moving", "Stock with no sale for N days", true],
    ["Stock on hand", "/inventory/stock", "Live balances"],
    ["Reorder / low stock", "/inventory/low-stock", "At or below reorder level"],
    ["Batches & expiry", "/inventory/batches", "Expired, expiring, QC hold"],
    ["Batch / serial trace", "/inventory/trace", "Where a batch went"],
  ] },
  { title: "Operations", icon: "gate", perm: null, items: [
    ["Quality scorecard", "/qc/report", "Pass rate by supplier and item", false, "qc.view"],
    ["Weighment reports", "/weighment/reports", "Register, material, party, day-wise", false, "weighbridge.view"],
    ["Gate register", "/gate/entries", "Vehicles in and out", false, "gate.view"],
    ["HR & payroll reports", "/hr/reports", "PF, ESI, PT, TDS, headcount", false, "hr.view"],
    ["Attendance register", "/hr/attendance/register", "Month grid", false, "hr.view"],
  ] },
];

export function ReportsHomePage() {
  const { has } = useAuth();
  const [q, setQ] = useState("");
  const groups = GROUPS.map((g) => ({
    ...g,
    items: g.items.filter(([label, , desc, , perm]) => has(perm || g.perm) && (!q || `${label} ${desc}`.toLowerCase().includes(q.toLowerCase()))),
  })).filter((g) => g.items.length);
  return (
    <div>
      <PageHeader title="Reports" subtitle="Every accounts, tax, stock and operations report in one place. Each opens with a date filter, prints, and exports to Excel." />
      <input className="mb-5 max-w-md" placeholder="Search reports…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="report-groups">
        {groups.map((g) => (
          <Card key={g.title} className="!p-4">
            <h2 className="font-bold mb-2 flex items-center gap-2"><Icon name={g.icon} size={16} />{g.title}</h2>
            <div className="flex flex-col">
              {g.items.map(([label, to, desc, isNew]) => (
                <Link key={to} to={to} className="report-link">
                  <span><b>{label}</b>{isNew && <em>new</em>}<small>{desc}</small></span>
                  <span aria-hidden>›</span>
                </Link>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ shared bits

function fyStart() { const d = new Date(); const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return `${y}-04-01`; }
function useReport(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!path) return;
    let live = true;
    setData(null); setError("");
    api(path).then((r) => live && setData(r.data)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [path]);
  return { data, error };
}
function usePeriodParams() {
  const [sp, setSp] = useSearchParams();
  const p = { from: sp.get("from") || fyStart(), to: sp.get("to") || localToday() };
  const set = (patch) => { const n = new URLSearchParams(sp); Object.entries(patch).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k))); setSp(n, { replace: true }); };
  return [p, set, sp];
}
function Bar({ p, set, children, noPeriod }) {
  return (
    <div className="glass-card p-4 mb-4 flex flex-wrap items-end gap-3 print:hidden">
      {!noPeriod && <>
        <Field label="From"><input type="date" value={p.from} onChange={(e) => set({ from: e.target.value })} /></Field>
        <Field label="To"><input type="date" value={p.to} onChange={(e) => set({ to: e.target.value })} /></Field>
      </>}
      {children}
      <div className="ml-auto flex gap-2"><Link className="pill" to="/reports">All reports</Link><Button variant="glass" onClick={() => window.print()}>Print</Button></div>
    </div>
  );
}
function WarehouseSelect({ value, onChange }) {
  const { bundle } = useBundle();
  return <Field label="Warehouse"><select value={value || ""} onChange={(e) => onChange(e.target.value)}><option value="">All warehouses</option>{(bundle.warehouses || []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>;
}
const Kpis = ({ items }) => <div className="kpi-grid mb-4">{items.map(([l, v, sub]) => <div key={l} className="kpi-tile"><div className="kpi-label">{l}</div><div className="kpi-value">{v}</div>{sub && <div className="kpi-sub">{sub}</div>}</div>)}</div>;
const q = (v) => Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 3 });

// ------------------------------------------------------------------ stock reports

export function StockSummaryPage() {
  const [p, set, sp] = usePeriodParams();
  const w = sp.get("warehouseId") || "";
  const [byCat, setByCat] = useState(false);
  const { data, error } = useReport(`/reports/stock-summary?from=${p.from}&to=${p.to}${w ? `&warehouseId=${w}` : ""}`);
  const rows = useMemo(() => {
    if (!data || !byCat) return data?.rows || [];
    const m = {};
    for (const r of data.rows) {
      m[r.category] ||= { productId: r.category, name: r.category, uom: "", openingValue: 0, inwardValue: 0, outwardValue: 0, closingValue: 0, items: 0 };
      for (const k of ["openingValue", "inwardValue", "outwardValue", "closingValue"]) m[r.category][k] += r[k];
      m[r.category].items++;
    }
    return Object.values(m);
  }, [data, byCat]);
  return (
    <div>
      <PageHeader title="Stock summary" subtitle="Opening, inward, outward and closing quantity and value per item for the period (values at FIFO / average cost — same as the balance sheet)." />
      <Bar p={p} set={set}><WarehouseSelect value={w} onChange={(v) => set({ warehouseId: v })} />
        <label className="flex items-center gap-2 text-sm normal-case tracking-normal pb-2"><input type="checkbox" className="!w-auto" checked={byCat} onChange={(e) => setByCat(e.target.checked)} /> Group by category</label>
      </Bar>
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (<>
        <Kpis items={[["Opening value", inr(data.totals.openingValue)], ["Inward", inr(data.totals.inwardValue)], ["Outward (cost)", inr(data.totals.outwardValue)], ["Closing value", inr(data.totals.closingValue)]]} />
        <Table exportName={`Stock summary ${p.from} to ${p.to}`} rows={rows.map((r) => ({ ...r, id: r.productId }))} columns={byCat ? [
          { key: "name", label: "Category", render: (r) => <b>{r.name}</b> }, { key: "items", label: "Items" },
          { key: "openingValue", label: "Opening", render: (r) => inr(r.openingValue) }, { key: "inwardValue", label: "Inward", render: (r) => inr(r.inwardValue) },
          { key: "outwardValue", label: "Outward", render: (r) => inr(r.outwardValue) }, { key: "closingValue", label: "Closing", render: (r) => <b>{inr(r.closingValue)}</b> },
        ] : [
          { key: "sku", label: "SKU" },
          { key: "name", label: "Item", render: (r) => <Link to={`/reports/stock-ledger?productId=${r.productId}&from=${p.from}&to=${p.to}`} className="font-semibold hover:underline">{r.name}</Link> },
          { key: "category", label: "Category" },
          { key: "openingQty", label: "Opening qty", render: (r) => q(r.openingQty) }, { key: "openingValue", label: "Opening ₹", render: (r) => inr(r.openingValue) },
          { key: "inwardQty", label: "In qty", render: (r) => q(r.inwardQty) }, { key: "inwardValue", label: "In ₹", render: (r) => inr(r.inwardValue) },
          { key: "outwardQty", label: "Out qty", render: (r) => q(r.outwardQty) }, { key: "outwardValue", label: "Out ₹", render: (r) => inr(r.outwardValue) },
          { key: "closingQty", label: "Closing qty", render: (r) => <b>{q(r.closingQty)} {r.uom}</b> }, { key: "rate", label: "Rate", render: (r) => inr(r.rate) },
          { key: "closingValue", label: "Closing ₹", render: (r) => <b>{inr(r.closingValue)}</b> },
        ]} />
      </>)}
    </div>
  );
}

export function StockLedgerReportPage() {
  const [p, set, sp] = usePeriodParams();
  const { bundle } = useBundle();
  const productId = sp.get("productId") || "";
  const w = sp.get("warehouseId") || "";
  const { data, error } = useReport(productId ? `/reports/stock-ledger?productId=${productId}&from=${p.from}&to=${p.to}${w ? `&warehouseId=${w}` : ""}` : null);
  return (
    <div>
      <PageHeader title={`Item stock ledger${data?.product ? ` · ${data.product.name}` : ""}`} subtitle="Every receipt and issue of an item with the running quantity and value." />
      <Bar p={p} set={set}>
        <Field label="Item"><select value={productId} onChange={(e) => set({ productId: e.target.value })}><option value="">Choose an item…</option>{(bundle.products || []).filter((x) => x.type !== "SERVICE").map((x) => <option key={x.id} value={x.id}>{x.sku} — {x.name}</option>)}</select></Field>
        <WarehouseSelect value={w} onChange={(v) => set({ warehouseId: v })} />
      </Bar>
      <ErrorText error={error} />
      {!productId ? <Card><p className="text-sm">Choose an item to see its movements.</p></Card> : !data ? <PageLoader /> : (<>
        <Kpis items={[["Opening", `${q(data.opening.qty)} ${data.product?.uom?.code || ""}`, inr(data.opening.value)], ["Movements", data.rows.length], ["Closing", `${q(data.closing.qty)} ${data.product?.uom?.code || ""}`, inr(data.closing.value)]]} />
        <Table exportName={`Stock ledger ${data.product?.name}`} rows={data.rows} columns={[
          { key: "at", label: "Date", render: (r) => idate(r.at) },
          { key: "type", label: "Movement", render: (r) => r.type.replaceAll("_", " ").toLowerCase() + (r.refType.endsWith("_CANCEL") ? " (cancel)" : "") },
          { key: "number", label: "Document", render: (r) => (r.path ? <Link to={r.path} className="font-semibold hover:underline">{r.number}</Link> : r.number || "—") },
          { key: "party", label: "Party", render: (r) => r.party || "—" },
          { key: "warehouse", label: "Warehouse" },
          { key: "inQty", label: "In", render: (r) => (r.inQty ? q(r.inQty) : "") },
          { key: "outQty", label: "Out", render: (r) => (r.outQty ? q(r.outQty) : "") },
          { key: "rate", label: "Rate", render: (r) => inr(r.rate) },
          { key: "balanceQty", label: "Balance qty", render: (r) => <b>{q(r.balanceQty)}</b> },
          { key: "balanceValue", label: "Balance ₹", render: (r) => inr(r.balanceValue) },
        ]} />
      </>)}
    </div>
  );
}

export function StockByWarehousePage() {
  const [p, set, sp] = usePeriodParams();
  const asOf = sp.get("asOf") || localToday();
  const [show, setShow] = useState("qty");
  const { data, error } = useReport(`/reports/stock-by-warehouse?asOf=${asOf}`);
  return (
    <div>
      <PageHeader title="Warehouse-wise stock" subtitle="Each item's quantity or value in every warehouse / godown." />
      <Bar p={p} set={set} noPeriod>
        <Field label="As on"><input type="date" value={asOf} onChange={(e) => set({ asOf: e.target.value })} /></Field>
        <Field label="Show"><select value={show} onChange={(e) => setShow(e.target.value)}><option value="qty">Quantity</option><option value="value">Value ₹</option></select></Field>
      </Bar>
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (<>
        <Kpis items={[["Total stock value", inr(data.total)], ...data.warehouses.slice(0, 4).map((w) => [w.name, inr(w.value), w.branch || ""])]} />
        <Table exportName={`Warehouse stock ${asOf}`} rows={data.rows.map((r) => ({ ...r, id: r.productId }))} columns={[
          { key: "sku", label: "SKU" }, { key: "name", label: "Item", render: (r) => <b>{r.name}</b> }, { key: "category", label: "Category" },
          ...data.warehouses.map((w) => ({ key: w.id, label: w.name, render: (r) => (show === "qty" ? (r.qty[w.id] ? q(r.qty[w.id]) : "—") : r.value[w.id] ? inr(r.value[w.id]) : "—") })),
          { key: "total", label: "Total", render: (r) => <b>{show === "qty" ? `${q(r.totalQty)} ${r.uom || ""}` : inr(r.totalValue)}</b> },
        ]} />
      </>)}
    </div>
  );
}

export function StockAgeingPage() {
  const [p, set, sp] = usePeriodParams();
  const w = sp.get("warehouseId") || "";
  const { data, error } = useReport(`/reports/stock-ageing${w ? `?warehouseId=${w}` : ""}`);
  return (
    <div>
      <PageHeader title="Stock ageing" subtitle="Value of stock by how long ago it was received — old stock ties up cash and risks damage or expiry." />
      <Bar p={p} set={set} noPeriod><WarehouseSelect value={w} onChange={(v) => set({ warehouseId: v })} /></Bar>
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (<>
        <Kpis items={data.buckets.map((b, i) => [b === "0–30 days" ? b : `${b} days`, inr(data.totals[i]), data.total ? `${Math.round((data.totals[i] / data.total) * 100)}%` : ""])} />
        <Table exportName="Stock ageing" rows={data.rows.map((r) => ({ ...r, id: r.productId }))} columns={[
          { key: "sku", label: "SKU" }, { key: "name", label: "Item", render: (r) => <b>{r.name}</b> },
          ...data.buckets.map((b, i) => ({ key: `b${i}`, label: b, render: (r) => (r.value[i] ? <span title={`${q(r.qty[i])} ${r.uom || ""}`}>{inr(r.value[i])}</span> : "—") })),
          { key: "totalValue", label: "Total", render: (r) => <b>{inr(r.totalValue)}</b> },
          { key: "oldest", label: "Oldest (days)", render: (r) => <span className={r.oldest > 180 ? "text-red-700 font-bold" : r.oldest > 90 ? "text-amber-700 font-bold" : ""}>{r.oldest}</span> },
        ]} />
      </>)}
    </div>
  );
}

export function NonMovingPage() {
  const [p, set, sp] = usePeriodParams();
  const days = sp.get("days") || "90";
  const { data, error } = useReport(`/reports/non-moving?days=${days}`);
  return (
    <div>
      <PageHeader title="Slow & non-moving stock" subtitle="Items in stock that have not been sold or issued to production for the chosen number of days." />
      <Bar p={p} set={set} noPeriod>
        <Field label="No movement for"><select value={days} onChange={(e) => set({ days: e.target.value })}>{["30", "60", "90", "180", "365"].map((d) => <option key={d} value={d}>{d} days</option>)}</select></Field>
      </Bar>
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (<>
        <Kpis items={[["Items", data.rows.length], ["Value blocked", inr(data.total)], ["Never sold", data.rows.filter((r) => r.status === "NEVER SOLD").length]]} />
        <Table exportName={`Non-moving ${days} days`} rows={data.rows.map((r) => ({ ...r, id: r.productId }))} columns={[
          { key: "sku", label: "SKU" }, { key: "name", label: "Item", render: (r) => <Link to={`/reports/stock-ledger?productId=${r.productId}`} className="font-semibold hover:underline">{r.name}</Link> },
          { key: "category", label: "Category" }, { key: "qty", label: "Qty", render: (r) => `${q(r.qty)} ${r.uom || ""}` }, { key: "value", label: "Value", render: (r) => <b>{inr(r.value)}</b> },
          { key: "lastIn", label: "Last received", render: (r) => (r.lastIn ? idate(r.lastIn) : "—") },
          { key: "lastOut", label: "Last sold / used", render: (r) => (r.lastOut ? idate(r.lastOut) : "—") },
          { key: "idleDays", label: "Idle days", render: (r) => r.idleDays ?? "—" },
          { key: "status", label: "Status", render: (r) => <Status value={r.status === "NEVER SOLD" ? "EXPIRED" : "NEAR"} /> },
        ]} />
      </>)}
    </div>
  );
}

// ------------------------------------------------------------------ accounts reports

export function TradeRegisterPage() {
  const { kind } = useParams();
  const [p, set] = usePeriodParams();
  const { data, error } = useReport(`/reports/register/${kind}?from=${p.from}&to=${p.to}`);
  const sales = kind === "sales";
  return (
    <div>
      <PageHeader title={sales ? "Sales register" : "Purchase register"} subtitle={`${sales ? "Invoices and credit notes" : "Bills and debit notes"} with GST break-up${sales ? ", B2B / B2C" : " and TDS"}.`} />
      <Bar p={p} set={set} />
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (<>
        <Kpis items={[["Taxable value", inr(data.totals.taxable)], ["GST", inr(data.totals.cgst + data.totals.sgst + data.totals.igst), `CGST ${inr(data.totals.cgst)} · SGST ${inr(data.totals.sgst)} · IGST ${inr(data.totals.igst)}`], ["Invoice value", inr(data.totals.total)], [sales ? "B2B / B2C" : "Registered / unregistered", `${inr(data.split.b2b)} / ${inr(data.split.other)}`]]} />
        <Table exportName={`${sales ? "Sales" : "Purchase"} register ${p.from} to ${p.to}`} rows={data.rows} columns={[
          { key: "date", label: "Date", render: (r) => idate(r.date) },
          { key: "number", label: "Number", render: (r) => <Link to={r.path} className="font-semibold hover:underline">{r.number}</Link> },
          { key: "type", label: "Type" }, { key: "party", label: "Party" }, { key: "gstin", label: "GSTIN", render: (r) => r.gstin || "—" },
          { key: "b2b", label: sales ? "B2B/B2C" : "Reg." }, { key: "state", label: "State" },
          { key: "taxable", label: "Taxable", render: (r) => inr(r.taxable) }, { key: "cgst", label: "CGST", render: (r) => inr(r.cgst) },
          { key: "sgst", label: "SGST", render: (r) => inr(r.sgst) }, { key: "igst", label: "IGST", render: (r) => inr(r.igst) },
          ...(sales ? [{ key: "tcs", label: "TCS", render: (r) => (r.tcs ? inr(r.tcs) : "—") }] : [{ key: "tds", label: "TDS", render: (r) => (r.tds ? inr(r.tds) : "—") }]),
          { key: "total", label: "Total", render: (r) => <b>{inr(r.total)}</b> },
          { key: "balance", label: "Unpaid", render: (r) => (r.balance ? inr(r.balance) : "—") },
        ]} />
      </>)}
    </div>
  );
}

export function HsnSummaryPage() {
  const [p, set, sp] = usePeriodParams();
  const kind = sp.get("kind") || "sales";
  const { data, error } = useReport(`/reports/hsn-summary?kind=${kind}&from=${p.from}&to=${p.to}`);
  return (
    <div>
      <PageHeader title="HSN-wise summary" subtitle="Quantity (UQC), taxable value and tax per HSN code and rate — as needed for GSTR-1 table 12. Returns are netted off." />
      <Bar p={p} set={set}><Field label="For"><select value={kind} onChange={(e) => set({ kind: e.target.value })}><option value="sales">Outward supplies (sales)</option><option value="purchase">Inward supplies (purchases)</option></select></Field></Bar>
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (<>
        <Kpis items={[["Taxable value", inr(data.totals.taxable)], ["Total tax", inr(data.totals.tax)], ["HSN codes", new Set(data.rows.map((r) => r.hsn)).size]]} />
        <Table exportName={`HSN summary ${kind} ${p.from} to ${p.to}`} rows={data.rows.map((r, i) => ({ ...r, id: i }))} columns={[
          { key: "hsn", label: "HSN / SAC", render: (r) => <b>{r.hsn}</b> }, { key: "description", label: "Description (sample item)" },
          { key: "uqc", label: "UQC" }, { key: "qty", label: "Total qty", render: (r) => q(r.qty) }, { key: "rate", label: "Rate", render: (r) => `${r.rate}%` },
          { key: "taxable", label: "Taxable", render: (r) => inr(r.taxable) }, { key: "igst", label: "IGST", render: (r) => inr(r.igst) },
          { key: "cgst", label: "CGST", render: (r) => inr(r.cgst) }, { key: "sgst", label: "SGST", render: (r) => inr(r.sgst) },
          { key: "total", label: "Total value", render: (r) => <b>{inr(r.total)}</b> },
        ]} />
      </>)}
    </div>
  );
}

export function ItemProfitPage() {
  const [p, set] = usePeriodParams();
  const { data, error } = useReport(`/reports/item-profit?from=${p.from}&to=${p.to}`);
  return (
    <div>
      <PageHeader title="Item-wise gross profit" subtitle="Net sales (after returns) against the actual cost of the stock sold (FIFO / average) — which items earn and which do not." />
      <Bar p={p} set={set} />
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (<>
        <Kpis items={[["Net sales", inr(data.totals.sales)], ["Cost of goods sold", inr(data.totals.cost)], ["Gross profit", inr(data.totals.profit)], ["Margin", data.totals.margin == null ? "—" : `${data.totals.margin}%`]]} />
        <Table exportName={`Item profit ${p.from} to ${p.to}`} rows={data.rows.map((r) => ({ ...r, id: r.productId }))} columns={[
          { key: "sku", label: "SKU" }, { key: "name", label: "Item", render: (r) => <b>{r.name}</b> }, { key: "category", label: "Category" },
          { key: "qty", label: "Qty sold", render: (r) => `${q(r.qty)} ${r.uom || ""}` }, { key: "avgRate", label: "Avg rate", render: (r) => inr(r.avgRate) },
          { key: "sales", label: "Sales", render: (r) => inr(r.sales) }, { key: "cost", label: "Cost", render: (r) => inr(r.cost) },
          { key: "profit", label: "Gross profit", render: (r) => <b className={r.profit < 0 ? "text-red-700" : ""}>{inr(r.profit)}</b> },
          { key: "margin", label: "Margin", render: (r) => (r.margin == null ? "—" : <span className={r.margin < 10 ? "text-red-700 font-bold" : r.margin < 20 ? "text-amber-700 font-bold" : "text-emerald-700 font-bold"}>{r.margin}%</span>) },
        ]} />
      </>)}
    </div>
  );
}

export function CashFlowPage() {
  const [p, set] = usePeriodParams();
  const { data, error } = useReport(`/reports/cash-flow?from=${p.from}&to=${p.to}`);
  return (
    <div>
      <PageHeader title="Cash flow statement" subtitle="Where cash and bank money came from and went (direct method). Cash ↔ bank transfers are left out." />
      <Bar p={p} set={set} />
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (<>
        <Kpis items={[["Opening cash & bank", inr(data.opening)], ["Net change", inr(data.net)], ["Closing cash & bank", inr(data.closing)]]} />
        <div className="grid lg:grid-cols-3 gap-4">
          {data.sections.map((s) => (
            <Card key={s.name}>
              <h2 className="font-bold mb-2">{s.name} activities</h2>
              {s.rows.length === 0 && <p className="text-sm text-[var(--card-muted)]">No cash movement.</p>}
              {s.rows.map((r) => (
                <div key={r.name} className="flex justify-between gap-3 text-sm py-1.5 border-b border-slate-900/8">
                  <span>{r.name}<small className="block opacity-60">{r.group}</small></span>
                  <span className="text-right tabular-nums">{r.inflow ? <span className="text-emerald-700">+{inr(r.inflow)}</span> : null}{r.outflow ? <span className="text-red-700 block">−{inr(r.outflow)}</span> : null}</span>
                </div>
              ))}
              <div className="flex justify-between font-bold pt-2"><span>Net {s.name.toLowerCase()}</span><span className={s.net < 0 ? "text-red-700" : "text-emerald-700"}>{inr(s.net)}</span></div>
            </Card>
          ))}
        </div>
      </>)}
    </div>
  );
}

export function ExpenseAnalysisPage() {
  const [p, set] = usePeriodParams();
  const { data, error } = useReport(`/reports/expense-analysis?from=${p.from}&to=${p.to}`);
  const mLabel = (m) => new Date(`${m}-01`).toLocaleString("en-IN", { month: "short", year: "2-digit" });
  return (
    <div>
      <PageHeader title="Expense analysis" subtitle="Every expense head month by month, with its share of total spend." />
      <Bar p={p} set={set} />
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (<>
        <Kpis items={[["Total expenses", inr(data.total)], ["Heads", data.rows.length], ["Largest", data.rows[0]?.name || "—", data.rows[0] ? `${data.rows[0].share}%` : ""]]} />
        <Table exportName={`Expense analysis ${p.from} to ${p.to}`} rows={data.rows.map((r) => ({ ...r, id: r.accountId }))} columns={[
          { key: "name", label: "Expense head", render: (r) => <Link to={`/finance/ledger?accountId=${r.accountId}`} className="font-semibold hover:underline">{r.name}</Link> },
          { key: "group", label: "Group" },
          ...data.months.map((m) => ({ key: m, label: mLabel(m), render: (r) => (r.months[m] ? inr(r.months[m]) : "—") })),
          { key: "total", label: "Total", render: (r) => <b>{inr(r.total)}</b> },
          { key: "share", label: "Share", render: (r) => `${r.share}%` },
        ]} />
      </>)}
    </div>
  );
}
