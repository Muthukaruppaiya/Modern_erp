import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Card, PageHeader, Table, inr } from "../../components/ui.jsx";
import { PageLoader } from "../../components/Loading.jsx";

/* Reference categorical slots 1 & 2 (validated palette); text always uses ink tokens. */
const C1 = "#257de0";
const C2 = "#f47230";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const mLabel = (m) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`;

/** Compact Indian money: ₹12.4L, ₹3.1Cr, ₹45.2K */
export function short(v) {
  const n = Math.abs(Number(v || 0));
  const sign = Number(v) < 0 ? "−" : "";
  if (n >= 1e7) return `${sign}₹${(n / 1e7).toFixed(n >= 1e8 ? 0 : 1)}Cr`;
  if (n >= 1e5) return `${sign}₹${(n / 1e5).toFixed(n >= 1e6 ? 0 : 1)}L`;
  if (n >= 1e3) return `${sign}₹${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K`;
  return `${sign}₹${Math.round(n)}`;
}

/** Round axis: 4–5 ticks on a 1/2/2.5/5 × 10ⁿ step, so labels read cleanly (₹1L, ₹2L…). */
function niceScale(v) {
  if (!(v > 0)) return { max: 1, ticks: [0, 1] };
  const raw = v / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * p).find((s) => s >= raw);
  const max = Math.ceil(v / step) * step;
  const ticks = [];
  for (let t = 0; t <= max + step / 2; t += step) ticks.push(t);
  return { max, ticks };
}

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(640);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function Legend({ items }) {
  return (
    <div className="chart-legend">
      {items.map((i) => <span key={i.label}><i style={{ background: i.color }} className={i.line ? "is-line" : ""} />{i.label}</span>)}
    </div>
  );
}

/** Grouped monthly columns (two series) with hover tooltip per month. */
function MonthlyBars({ rows, series, height = 240 }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { l: 52, r: 8, t: 12, b: 26 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const { max, ticks } = niceScale(Math.max(...rows.flatMap((r) => series.map((s) => r[s.key]))));
  const band = iw / rows.length;
  const gap = 2;
  const bw = Math.max(3, Math.min(22, (band * 0.7 - gap) / series.length));
  const y = (v) => pad.t + ih - (Math.max(0, v) / max) * ih;
  const r = 4;
  const bar = (x, v) => {
    const top = y(v), h = pad.t + ih - top;
    if (h <= 0) return null;
    const rr = Math.min(r, h, bw / 2);
    return `M${x},${pad.t + ih} V${top + rr} Q${x},${top} ${x + rr},${top} H${x + bw - rr} Q${x + bw},${top} ${x + bw},${top + rr} V${pad.t + ih} Z`;
  };
  const showEvery = Math.ceil(rows.length / Math.max(1, Math.floor(iw / 44)));
  return (
    <div ref={ref} className="chart-box" onMouseLeave={() => setHover(null)}>
      <svg width={width} height={height} role="img" aria-label={series.map((s) => s.label).join(" and ") + " by month"}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="chart-tick">{short(t)}</text>
          </g>
        ))}
        {rows.map((row, i) => {
          const x0 = pad.l + i * band + (band - (bw * series.length + gap * (series.length - 1))) / 2;
          return (
            <g key={row.month}>
              {hover === i && <rect x={pad.l + i * band} y={pad.t} width={band} height={ih} className="chart-hoverband" />}
              {series.map((s, si) => <path key={s.key} d={bar(x0 + si * (bw + gap), row[s.key]) || ""} fill={s.color} />)}
              {i % showEvery === 0 && <text x={pad.l + i * band + band / 2} y={height - 8} textAnchor="middle" className="chart-tick">{mLabel(row.month)}</text>}
              <rect x={pad.l + i * band} y={pad.t} width={band} height={ih + pad.b} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
        <line x1={pad.l} x2={width - pad.r} y1={pad.t + ih} y2={pad.t + ih} className="chart-axis" />
      </svg>
      {hover != null && (
        <div className="chart-tip" style={{ left: Math.min(width - 170, Math.max(0, pad.l + hover * band + band / 2 - 80)), top: 4 }}>
          <b>{mLabel(rows[hover].month)}</b>
          {series.map((s) => <div key={s.key}><i style={{ background: s.color }} />{s.label}<span>{inr(rows[hover][s.key])}</span></div>)}
        </div>
      )}
    </div>
  );
}

/** Two-series line chart with crosshair tooltip. */
function MonthlyLines({ rows, series, height = 220 }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { l: 52, r: 12, t: 12, b: 26 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const { max, ticks } = niceScale(Math.max(...rows.flatMap((r) => series.map((s) => r[s.key]))));
  const x = (i) => pad.l + (rows.length === 1 ? iw / 2 : (i / (rows.length - 1)) * iw);
  const y = (v) => pad.t + ih - (v / max) * ih;
  const showEvery = Math.ceil(rows.length / Math.max(1, Math.floor(iw / 44)));
  function move(e) {
    const bx = e.currentTarget.getBoundingClientRect().left;
    const i = Math.round(((e.clientX - bx - pad.l) / iw) * (rows.length - 1));
    setHover(Math.max(0, Math.min(rows.length - 1, i)));
  }
  return (
    <div ref={ref} className="chart-box" onMouseLeave={() => setHover(null)}>
      <svg width={width} height={height} onMouseMove={move} role="img" aria-label={series.map((s) => s.label).join(" and ") + " by month"}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="chart-tick">{short(t)}</text>
          </g>
        ))}
        {rows.map((row, i) => i % showEvery === 0 && <text key={row.month} x={x(i)} y={height - 8} textAnchor="middle" className="chart-tick">{mLabel(row.month)}</text>)}
        <line x1={pad.l} x2={width - pad.r} y1={pad.t + ih} y2={pad.t + ih} className="chart-axis" />
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} className="chart-cross" />}
        {series.map((s) => (
          <g key={s.key}>
            <polyline fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" points={rows.map((r, i) => `${x(i)},${y(r[s.key])}`).join(" ")} />
            {hover != null && <circle cx={x(hover)} cy={y(rows[hover][s.key])} r="4.5" fill={s.color} stroke="#fff" strokeWidth="2" />}
          </g>
        ))}
      </svg>
      {hover != null && (
        <div className="chart-tip" style={{ left: Math.min(width - 170, Math.max(0, x(hover) - 80)), top: 4 }}>
          <b>{mLabel(rows[hover].month)}</b>
          {series.map((s) => <div key={s.key}><i style={{ background: s.color }} />{s.label}<span>{inr(rows[hover][s.key])}</span></div>)}
          <div className="chart-tip-net">Net<span>{inr(rows[hover][series[0].key] - rows[hover][series[1].key])}</span></div>
        </div>
      )}
    </div>
  );
}

/** Ranked horizontal bars, single series, values labelled at the bar end. */
function RankBars({ items, link, unit }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <div className="chart-empty">No confirmed sales in this period yet.</div>;
  return (
    <div className="rank-list">
      {items.map((it) => {
        const label = link ? <Link to={link(it)} className="hover:underline">{it.name}</Link> : it.name;
        return (
          <div key={it.id || it.name} className="rank-row" title={`${it.name}: ${inr(it.value)}`}>
            <div className="rank-name">{label}{unit && it.qty != null && <span className="rank-sub">{Number(it.qty).toLocaleString("en-IN")} {it.uom || ""}</span>}</div>
            <div className="rank-track"><i style={{ width: `${Math.max(2, (it.value / max) * 100)}%`, background: C1 }} /></div>
            <div className="rank-val">{short(it.value)}</div>
          </div>
        );
      })}
    </div>
  );
}

function Tile({ label, value, sub, tone }) {
  return (
    <div className="kpi-tile">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className={`kpi-sub ${tone || ""}`}>{sub}</div>}
    </div>
  );
}

export default function AnalyticsPage() {
  const [months, setMonths] = useState(12);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    setData(null);
    api(`/analytics?months=${months}`).then((r) => setData(r.data)).catch((e) => setError(e.message));
  }, [months]);

  const t = data?.totals;
  const growth = useMemo(() => {
    if (!t || t.growth == null) return null;
    const up = t.growth >= 0;
    return { text: `${up ? "▲" : "▼"} ${Math.abs(t.growth)}% vs last month`, tone: up ? "is-good" : "is-bad" };
  }, [t]);

  if (error) return <div className="text-red-600">{error}</div>;

  return (
    <div>
      <PageHeader
        title="Analytics"
        subtitle="Sales, purchases and cash over time, from confirmed documents (taxable value, net of returns)."
        actions={
          <div className="seg">
            {[6, 12, 24].map((m) => <button key={m} type="button" className={months === m ? "is-active" : ""} onClick={() => setMonths(m)}>{m} months</button>)}
          </div>
        }
      />
      {!data ? <PageLoader label="Crunching numbers…" /> : (
        <>
          <div className="kpi-grid mb-4">
            <Tile label={`Sales · ${months} months`} value={short(t.sales)} sub={`${t.invoices} invoices · avg ${short(t.avgInvoice)}`} />
            <Tile label="Sales this month" value={short(t.thisMonth)} sub={growth?.text || "No sales last month"} tone={growth?.tone} />
            <Tile label={`Purchases · ${months} months`} value={short(t.purchases)} sub={t.sales ? `${Math.round((t.purchases / t.sales) * 100)}% of sales` : ""} />
            <Tile label="Receivable" value={short(data.dues.receivable)} sub={data.dues.overdue30 > 0 ? `${short(data.dues.overdue30)} older than 30 days` : "Nothing older than 30 days"} tone={data.dues.overdue30 > 0 ? "is-bad" : "is-good"} />
            <Tile label="Payable" value={short(data.dues.payable)} sub={<Link to="/finance/aging/payable" className="underline">Payables aging</Link>} />
          </div>

          <div className="grid xl:grid-cols-2 gap-4 mb-4">
            <Card>
              <div className="chart-head"><h2>Sales vs purchases</h2><Legend items={[{ label: "Sales", color: C1 }, { label: "Purchases", color: C2 }]} /></div>
              <MonthlyBars rows={data.months} series={[{ key: "sales", label: "Sales", color: C1 }, { key: "purchases", label: "Purchases", color: C2 }]} />
            </Card>
            <Card>
              <div className="chart-head"><h2>Cash in vs cash out</h2><Legend items={[{ label: "Customer receipts", color: C1, line: true }, { label: "Supplier payments", color: C2, line: true }]} /></div>
              <MonthlyLines rows={data.months} series={[{ key: "receipts", label: "Receipts", color: C1 }, { key: "payments", label: "Payments", color: C2 }]} />
            </Card>
          </div>

          <div className="grid lg:grid-cols-3 gap-4 mb-4">
            <Card><h2 className="font-bold mb-3">Top customers</h2><RankBars items={data.topCustomers} link={(c) => `/sales/customers/${c.id}`} /></Card>
            <Card><h2 className="font-bold mb-3">Top products</h2><RankBars items={data.topProducts} unit link={(p) => `/inventory/products/${p.id}`} /></Card>
            <Card><h2 className="font-bold mb-3">Sales by category</h2><RankBars items={data.byCategory} /></Card>
          </div>

          <button type="button" className="pill mb-3" onClick={() => setShowTable((v) => !v)}>{showTable ? "Hide" : "Show"} month-wise table</button>
          {showTable && (
            <Table
              exportName={`Analytics ${months} months`}
              rows={data.months.map((m) => ({ ...m, id: m.month }))}
              columns={[
                { key: "month", label: "Month", render: (r) => mLabel(r.month) },
                { key: "invoices", label: "Invoices" },
                { key: "sales", label: "Sales", render: (r) => inr(r.sales) },
                { key: "purchases", label: "Purchases", render: (r) => inr(r.purchases) },
                { key: "receipts", label: "Receipts", render: (r) => inr(r.receipts) },
                { key: "payments", label: "Payments", render: (r) => inr(r.payments) },
                { key: "net", label: "Net cash", render: (r) => inr(r.receipts - r.payments) },
              ]}
            />
          )}
        </>
      )}
    </div>
  );
}
