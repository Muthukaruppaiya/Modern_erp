import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Status, Table, idate, inr } from "../../components/ui.jsx";
import { MagneticCard, MagneticLink } from "../../components/Interactive.jsx";
import { Icon } from "../../components/Icons.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { PageLoader } from "../../components/Loading.jsx";

function useCount(n) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const target = Number(n) || 0;
    const start = performance.now();
    const from = 0;
    const dur = 700;
    let raf;
    const tick = (t) => {
      const p = Math.min(1, (t - start) / dur);
      const eased = 1 - (1 - p) ** 3;
      setV(from + (target - from) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  return v;
}

function BarChart({ series }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...series.map((s) => s.value));
  const w = 560;
  const h = 220;
  const gap = 18;
  const barW = (w - gap * (series.length + 1)) / series.length;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[220px]" role="img" aria-label="Sales by month">
        <defs>
          <linearGradient id="barGlow" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7dd3fc" />
            <stop offset="100%" stopColor="#2563eb" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((p) => (
          <line key={p} x1="8" x2={w - 8} y1={170 - 150 * p} y2={170 - 150 * p} stroke="#d7e4ef" strokeWidth="1" />
        ))}
        {series.map((s, i) => {
          const bh = (s.value / max) * 150;
          const x = gap + i * (barW + gap);
          const y = 170 - Math.max(4, bh);
          return (
            <g key={s.label} onMouseEnter={() => setHover({ ...s, i, x: x + barW / 2 })} onMouseLeave={() => setHover(null)}>
              <rect className="bar" style={{ animationDelay: `${i * 60}ms`, opacity: hover && hover.i !== i ? 0.35 : 1 }} x={x} y={y} width={barW} height={Math.max(4, bh)} rx="10" fill="url(#barGlow)" />
              <text x={x + barW / 2} y={192} textAnchor="middle" fontSize="11" fill="#5b6b94" fontFamily="Plus Jakarta Sans">{s.label}</text>
            </g>
          );
        })}
      </svg>
      {hover && (
        <div className="chart-tip" style={{ left: `${(hover.x / w) * 100}%`, top: "18%" }}>
          {hover.label}: {inr(hover.value)}
        </div>
      )}
    </div>
  );
}

function Donut({ sales, purchases }) {
  const total = Math.max(1, sales + purchases);
  const salesPct = sales / total;
  const r = 54;
  const c = 2 * Math.PI * r;
  const dash = salesPct * c;
  return (
    <div className="flex items-center gap-5">
      <svg width="140" height="140" viewBox="0 0 140 140" aria-label="Sales vs purchase mix">
        <circle cx="70" cy="70" r={r} fill="none" stroke="#e2ebf3" strokeWidth="16" />
        <circle
          cx="70" cy="70" r={r} fill="none" stroke="#38bdf8" strokeWidth="16"
          strokeDasharray={`${dash} ${c - dash}`}
          strokeLinecap="round"
          transform="rotate(-90 70 70)"
          style={{ filter: "drop-shadow(0 4px 8px rgba(56,189,248,0.35))" }}
        />
        <text x="70" y="66" textAnchor="middle" fontSize="18" fontWeight="700" fill="#122044">{Math.round(salesPct * 100)}%</text>
        <text x="70" y="84" textAnchor="middle" fontSize="10" fill="#5b6b94">sales mix</text>
      </svg>
      <div className="text-sm space-y-2 font-medium">
        <div><span className="inline-block w-2.5 h-2.5 rounded-full bg-[#38bdf8] mr-2" />Sales {inr(sales)}</div>
        <div><span className="inline-block w-2.5 h-2.5 rounded-full bg-[#d9e4ff] mr-2" />Purchases {inr(purchases)}</div>
      </div>
    </div>
  );
}

function Kpi({ label, value, hint, to, icon, tone }) {
  const n = useCount(value);
  return (
    <MagneticLink to={to} className={`stat-card ${tone} p-6 block group`}>
      <div className="flex items-start justify-between gap-3 relative z-[1]">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</div>
          <div className="text-[26px] font-bold tracking-tight mt-3 text-slate-900">{typeof value === "number" ? inr(n) : value}</div>
        </div>
        <div className="h-10 w-10 rounded-2xl bg-white/40 text-sky-700 grid place-items-center backdrop-blur-sm">
          <Icon name={icon || "trend"} size={18} />
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between relative z-[1]">
        <div className="text-xs font-medium text-slate-500 inline-flex items-center gap-1">
          <Icon name="trendUp" size={14} /> Live
        </div>
      </div>
      <div className="text-xs text-slate-500 mt-2 relative z-[1]">{hint}</div>
    </MagneticLink>
  );
}

export default function DashboardPage() {
  const { user, company } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    api("/dashboard/summary").then((r) => setData(r.data)).catch((e) => setError(e.message));
  }, [tick]);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 20000);
    return () => clearInterval(id);
  }, []);

  if (error) return <div className="text-rose-600">{error}</div>;
  if (!data) return <PageLoader label="Loading finance workspace…" />;

  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const kpis = [
    { label: "Total sales", value: data.totalSales, hint: "Confirmed invoices this FY", to: "/sales/invoices", icon: "trend", tone: "stat-1" },
    { label: "Receivable", value: data.receivable, hint: "Unpaid customer invoices", to: "/sales/payments", icon: "cart", tone: "stat-2" },
    { label: "Total purchases", value: data.totalPurchases, hint: "Confirmed vendor bills", to: "/purchase/invoices", icon: "box", tone: "stat-3" },
    { label: "Inventory value", value: data.inventoryValue, hint: `${data.lowStockCount} SKUs on low stock`, to: "/inventory/stock", icon: "grid", tone: "stat-4" },
  ];

  return (
    <div>
      <div className="home-head mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-sky-900/70 tracking-wide">{hello}, {user?.name?.split(" ")[0] || "there"}</p>
          <h1 className="page-title !text-[30px] mt-1">{company?.tradeName || company?.legalName || "Dashboard"}</h1>
          <p className="page-sub max-w-2xl !text-slate-600">Live GST-ready sales, purchases and stock — from the gate to the books.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="pill" onClick={() => setTick((t) => t + 1)}>Refresh</button>
          <Link to="/sales/invoices/new" className="pill">New invoice</Link>
          <Link to="/sales/payments" className="pill pill-dark">Record receipt</Link>
        </div>
      </div>
      <div className="stagger grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
        {kpis.map((k) => <Kpi key={k.label} {...k} />)}
      </div>
      <div className="grid lg:grid-cols-3 gap-4 mb-5">
        <MagneticCard className="lg:col-span-2 p-5">
          <h2 className="font-bold tracking-tight">Sales by month</h2>
          <p className="text-xs text-[var(--card-muted)] mb-2 font-medium">Hover a bar · last 8 months</p>
          <BarChart series={data.monthlySales || []} />
        </MagneticCard>
        <MagneticCard className="p-5">
          <h2 className="font-bold">Sales vs purchases</h2>
          <p className="text-xs text-[var(--card-muted)] mb-3 font-medium">This financial year</p>
          <Donut sales={data.totalSales} purchases={data.totalPurchases} />
        </MagneticCard>
      </div>
      <MagneticCard className="p-5">
        <div className="flex items-center justify-between mb-2 px-1">
          <div>
            <h2 className="font-bold">Recent transactions</h2>
            <p className="text-xs text-[var(--card-muted)] font-medium">Updates as you confirm documents</p>
          </div>
          <Link to="/sales/invoices" className="pill !text-[var(--card-ink)] !bg-white/40 !border-slate-900/10">View invoices</Link>
        </div>
        <Table
          className=""
          columns={[
            { key: "type", label: "Type" },
            { key: "number", label: "Number" },
            { key: "party", label: "Party" },
            { key: "amount", label: "Amount", render: (r) => inr(r.amount) },
            { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
            { key: "date", label: "Date", render: (r) => idate(r.date) },
          ]}
          rows={data.recent}
        />
      </MagneticCard>
    </div>
  );
}
