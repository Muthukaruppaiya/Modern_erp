import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { localToday } from "@erp/shared";
import { api } from "../../services/api/client.js";
import { Button, ErrorText, Field, PageHeader, Table, Toolbar } from "../../components/ui.jsx";
import { useBundle } from "../../hooks/useBundle.js";
import { WeighRow, dt, kg } from "../gate/GateWorkflowPages.jsx";

const isSale = (e) => e.purpose === "SALES_DISPATCH";
const qty = (v, u) => (v == null ? "—" : `${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 3 })} ${u || ""}`);
const tonnes = (v) => `${(Number(v || 0) / 1000).toLocaleString("en-IN", { maximumFractionDigits: 3 })} t`;

function Stat({ label, value, tone, to }) {
  const body = (
    <div className={`stat-card ${tone} glass-card p-5`}>
      <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-[26px] font-bold tracking-tight mt-2 text-slate-900">{value}</div>
    </div>
  );
  return to ? <Link to={to} className="no-underline">{body}</Link> : body;
}

function Direction({ row }) {
  return row.direction === "IN"
    ? <span className="status-pill bg-sky-500/12 text-sky-800"><i />Inward</span>
    : <span className="status-pill bg-amber-500/12 text-amber-800"><i />Outward</span>;
}

function SlipBanner({ entry }) {
  if (!entry) return null;
  const done = entry.stage === "READY_FOR_EXIT";
  return (
    <div className="glass-card p-4 mb-4 flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--card-ink)]">
      <span>
        <b>{entry.vehicleNo}</b>: {done
          ? <>net <b>{kg(entry.netWeight)}</b> → <b>{entry.resultNumber}</b> created. Vehicle cleared for gate out.</>
          : <>first weight <b>{kg(entry.firstWeight)}</b> saved · slip <b>{entry.weighSlipNo}</b>. Send the vehicle for {isSale(entry) ? "loading" : "unloading"}.</>}
      </span>
      <Link to={`/weighment/slip/${entry.id}`} className="pill pill-dark">Print slip</Link>
    </div>
  );
}

function useQueue(path) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const load = () => api(path).then((r) => setRows(r.data)).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [path]);
  return { rows, error, load };
}

function QueuePage({ second }) {
  const { rows, error, load } = useQueue(`/weighment/queue/${second ? "second" : "first"}`);
  const [search, setSearch] = useState("");
  const [flash, setFlash] = useState(null);
  const list = (rows || []).filter((r) => {
    const q = search.toUpperCase().replace(/[^A-Z0-9]/g, "");
    return !q || (r.vehicleNo || "").includes(q) || (r.weighSlipNo || "").toUpperCase().replace(/[^A-Z0-9]/g, "").includes(q);
  });
  return (
    <div>
      <PageHeader
        title={second ? "Second weight" : "First weight"}
        subtitle={second
          ? "After unloading (purchase) the empty weight, after loading (sales) the loaded weight. Net weight creates the GRN / sales invoice."
          : "Purchase vehicles: weigh loaded (gross). Sales vehicles: weigh empty (tare). Vehicles appear here once the office sends them for weighment."}
        actions={<>
          <Link to={second ? "/weighment/first" : "/weighment/second"} className="pill">{second ? "First weight" : "Second weight"} queue</Link>
          <Link to="/weighment/reports" className="pill">Reports</Link>
        </>}
      />
      <ErrorText error={error} />
      <SlipBanner entry={flash} />
      <Toolbar search={search} onSearch={setSearch} />
      {rows && list.length === 0 && <div className="page-sub">{search ? "No vehicle matches." : `No vehicles waiting for ${second ? "second" : "first"} weight.`}</div>}
      <div className="space-y-3">
        {list.map((e) => (
          <div key={e.id}>
            <div className="text-xs mb-1 ml-1 text-[var(--card-muted)]">
              {isSale(e) ? (second ? "SALES · weigh LOADED" : "SALES · weigh EMPTY") : (second ? "PURCHASE · weigh EMPTY" : "PURCHASE · weigh LOADED")}
              {" · "}waiting since {dt(second ? e.firstWeightAt : e.officeAt)}
            </div>
            <WeighRow entry={e} second={second} onDone={(x) => { setFlash(x); load(); }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export const FirstWeightPage = () => <QueuePage />;
export const SecondWeightPage = () => <QueuePage second />;

// ------------------------------------------------------------------ Home

export function WeighmentHomePage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = () => api("/weighment/summary").then((r) => setData(r.data)).catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);
  return (
    <div>
      <PageHeader
        title="Weighment"
        subtitle="Weighbridge desk: first weight, second weight and weighment reports."
        actions={<>
          <Link to="/weighment/first" className="pill pill-dark">First weight</Link>
          <Link to="/weighment/second" className="pill pill-dark">Second weight</Link>
          <Link to="/weighment/reports" className="pill">Reports</Link>
        </>}
      />
      <ErrorText error={error} />
      {data && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6 stagger">
          <Stat label="Waiting for first weight" value={data.waitingFirst} tone="stat-1" to="/weighment/first" />
          <Stat label="Waiting for second weight" value={data.waitingSecond} tone="stat-2" to="/weighment/second" />
          <Stat label="Completed today" value={data.today.completed} tone="stat-3" to="/weighment/reports" />
          <Stat label="Today inward / outward" value={`${tonnes(data.today.inwardKg)} / ${tonnes(data.today.outwardKg)}`} tone="stat-4" to="/weighment/reports" />
        </div>
      )}
      <h2 className="font-bold mb-3">Completed today</h2>
      <RegisterTable rows={data?.recent || []} compact />
    </div>
  );
}

// ------------------------------------------------------------------ Reports

function RegisterTable({ rows, compact }) {
  return (
    <Table
      rows={rows}
      columns={[
        { key: "slipNo", label: "Slip", render: (r) => <Link to={`/weighment/slip/${r.id}`}>{r.slipNo}</Link> },
        { key: "date", label: "1st weight at", render: (r) => dt(r.firstWeightAt) },
        { key: "vehicleNo", label: "Vehicle" },
        { key: "dir", label: "Type", render: (r) => <Direction row={r} /> },
        { key: "party", label: "Party", render: (r) => r.party?.name || "—" },
        ...(compact ? [] : [{ key: "refNumber", label: "Order", render: (r) => r.refNumber || "—" }]),
        { key: "material", label: "Material", render: (r) => r.product?.name || "—" },
        { key: "gross", label: "Gross", render: (r) => kg(r.grossWeight) },
        { key: "tare", label: "Tare", render: (r) => kg(r.tareWeight) },
        ...(compact ? [] : [{ key: "ded", label: "Deduction", render: (r) => (r.deductionKg ? kg(r.deductionKg) : "—") }]),
        { key: "net", label: "Net", render: (r) => <b>{kg(r.netWeight)}</b> },
        ...(compact ? [] : [
          { key: "qty", label: "Qty", render: (r) => qty(r.qty, r.uomCode) },
          { key: "var", label: "vs order", render: (r) => (r.variancePct == null ? "—" : <span className={Math.abs(r.variancePct) >= 2 ? "text-red-600 font-bold" : ""}>{r.variancePct > 0 ? "+" : ""}{r.variancePct}%</span>) },
          { key: "by", label: "Operator", render: (r) => [r.firstWeighBy, r.secondWeighBy].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" / ") || "—" },
        ]),
        { key: "doc", label: "Document", render: (r) => r.resultNumber
          ? <Link to={`${r.resultType === "GRN" ? "/purchase/grns" : "/sales/invoices"}/${r.resultId}`}>{r.resultNumber}</Link>
          : r.status === "PENDING_SECOND" ? <span className="text-xs opacity-60">awaiting 2nd weight</span> : "—" },
      ]}
    />
  );
}

function GroupTable({ rows, label }) {
  return (
    <Table
      rows={rows.map((g) => ({ ...g, id: g.key }))}
      columns={[
        { key: "label", label },
        { key: "count", label: "Weighments" },
        { key: "inKg", label: "Inward", render: (g) => (g.inKg ? kg(g.inKg) : "—") },
        { key: "outKg", label: "Outward", render: (g) => (g.outKg ? kg(g.outKg) : "—") },
        { key: "netKg", label: "Total net", render: (g) => <b>{kg(g.netKg)}</b> },
        { key: "t", label: "Tonnes", render: (g) => tonnes(g.netKg) },
        { key: "qty", label: "Qty (item unit)", render: (g) => (g.uomCode ? qty(g.qty, g.uomCode) : "—") },
      ]}
    />
  );
}

export function WeighmentReportsPage() {
  const { bundle } = useBundle();
  const [f, setF] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return { from: localToday(d), to: localToday(), purpose: "", partyId: "", productId: "", vehicle: "", status: "" };
  });
  const [tab, setTab] = useState("register");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const t = setTimeout(() => {
      const qs = new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v)));
      api(`/weighment/report?${qs}`).then((r) => { setData(r.data); setError(""); }).catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [f]);
  const parties = useMemo(() => {
    const m = new Map();
    [...(bundle.suppliers || []), ...(bundle.customers || [])].forEach((p) => m.set(p.id, p));
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [bundle]);

  function exportCsv() {
    if (!data) return;
    const head = ["Slip", "Gate pass", "Type", "Status", "Vehicle", "Driver", "Party", "Order", "Party doc", "Material", "1st weight", "1st at", "2nd weight", "2nd at", "Gross kg", "Tare kg", "Deduction kg", "Net kg", "Qty", "Unit", "Expected", "Variance %", "Document", "1st operator", "2nd operator"];
    const lines = data.rows.map((r) => [
      r.slipNo, r.gatePass, r.direction === "IN" ? "Inward" : "Outward", r.status, r.vehicleNo, r.driverName, r.party?.name, r.refNumber, r.partyDocNo,
      r.product?.name, r.firstWeight, dt(r.firstWeightAt), r.secondWeight, r.secondWeightAt ? dt(r.secondWeightAt) : "", r.grossWeight, r.tareWeight,
      r.deductionKg, r.netWeight, r.qty, r.uomCode, r.expectedQty, r.variancePct, r.resultNumber, r.firstWeighBy, r.secondWeighBy,
    ].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","));
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `weighment-register-${f.from}-to-${f.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const tabs = [["register", "Weighment register"], ["material", "By material"], ["party", "By party"], ["vehicle", "By vehicle"], ["day", "Day-wise"]];
  const t = data?.totals;
  return (
    <div>
      <PageHeader
        title="Weighment reports"
        subtitle="Register of every weighment with gross, tare, deduction and net, plus material-, party-, vehicle- and day-wise totals."
        actions={<>
          <Button variant="glass" onClick={exportCsv}>Export CSV</Button>
          <Button variant="glass" onClick={() => window.print()}>Print</Button>
        </>}
      />
      <ErrorText error={error} />
      <div className="glass-card p-4 mb-4 flex flex-wrap items-end gap-3 print:hidden">
        <Field label="From"><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To"><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <Field label="Type">
          <select value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>
            <option value="">All</option><option value="PURCHASE_RECEIPT">Inward (purchase)</option><option value="SALES_DISPATCH">Outward (sales)</option>
          </select>
        </Field>
        <Field label="Status">
          <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="">All</option><option value="COMPLETED">Completed</option><option value="PENDING_SECOND">Waiting 2nd weight</option>
          </select>
        </Field>
        <Field label="Party">
          <select value={f.partyId} onChange={(e) => setF({ ...f, partyId: e.target.value })}>
            <option value="">All</option>
            {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Material">
          <select value={f.productId} onChange={(e) => setF({ ...f, productId: e.target.value })}>
            <option value="">All</option>
            {(bundle.products || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Vehicle"><input placeholder="TN01…" value={f.vehicle} onChange={(e) => setF({ ...f, vehicle: e.target.value })} /></Field>
      </div>

      {t && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-3 mb-5">
          <Stat label="Weighments" value={t.weighments} tone="stat-1" />
          <Stat label="Completed" value={t.completed} tone="stat-2" />
          <Stat label="Inward net" value={tonnes(t.inwardKg)} tone="stat-3" />
          <Stat label="Outward net" value={tonnes(t.outwardKg)} tone="stat-4" />
          <Stat label="Avg 1st→2nd" value={`${t.avgMinutes} min`} tone="stat-1" />
          <Stat label="Variance ≥ 2%" value={t.bigVariance} tone="stat-2" />
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-4 print:hidden">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`pill ${tab === k ? "pill-dark" : "!bg-white/50 !text-[var(--card-ink)]"}`}>{label}</button>
        ))}
      </div>

      {data && tab === "register" && <RegisterTable rows={data.rows} />}
      {data && tab === "material" && <GroupTable rows={data.byMaterial} label="Material" />}
      {data && tab === "party" && <GroupTable rows={data.byParty} label="Party" />}
      {data && tab === "vehicle" && <GroupTable rows={data.byVehicle} label="Vehicle" />}
      {data && tab === "day" && <GroupTable rows={data.byDay} label="Date" />}
    </div>
  );
}
