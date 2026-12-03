import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { localToday } from "@erp/shared";
import { api } from "../../services/api/client.js";
import { Button, Card, ErrorText, Field, PageHeader, Status, Table, idate, inr } from "../../components/ui.jsx";
import { PageLoader } from "../../components/Loading.jsx";
import { confirmDialog, promptDialog, toast } from "../../components/Feedback.jsx";
import { useAuth } from "../../context/AuthContext.jsx";

const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
function currentFy() {
  const d = new Date();
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return { code: `${y}-${String(y + 1).slice(2)}`, start: `${y}-04-01`, y };
}
const fyOptions = () => { const { y } = currentFy(); return [y - 1, y, y + 1].map((x) => `${x}-${String(x + 1).slice(2)}`); };

function useData(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setData(null); setError("");
    api(path).then((r) => live && setData(r.data)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [path, tick]);
  return { data, error, reload: () => setTick((t) => t + 1) };
}

function Period({ value, onChange, children }) {
  return (
    <div className="glass-card p-4 mb-4 flex flex-wrap items-end gap-3 print:hidden">
      <Field label="From"><input type="date" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} /></Field>
      <Field label="To"><input type="date" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} /></Field>
      {children}
    </div>
  );
}
const usePeriod = () => useState({ from: currentFy().start, to: localToday() });

// ------------------------------------------------------------------ Cost centres

export function CostCentresPage() {
  const { has } = useAuth();
  const { data, error, reload } = useData("/finance/cost-centres");
  return (
    <div>
      <PageHeader title="Cost centres" subtitle="Departments, projects, sites or vehicles you want to see cost and profit for. Tag them on expenses, journals and invoices." actions={<>
        <Link className="pill" to="/finance/reports/cost-centres">Cost-centre P&L</Link>
        {has("finance.manage") && <Link className="pill pill-dark" to="/finance/cost-centres/new">+ New cost centre</Link>}
      </>} />
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (
        <Table rows={data} exportName="Cost centres" columns={[
          { key: "code", label: "Code", render: (r) => <b>{r.code}</b> },
          { key: "name", label: "Name" },
          { key: "isActive", label: "Status", render: (r) => <Status value={r.isActive ? "ACTIVE" : "INACTIVE"} /> },
          { key: "act", label: "", render: (r) => has("finance.manage") && (
            <button type="button" className="pill !py-1 !text-xs" onClick={async (e) => {
              e.stopPropagation();
              await api(`/finance/cost-centres/${r.id}`, { method: "PUT", body: { name: r.name, isActive: !r.isActive } });
              reload();
            }}>{r.isActive ? "Deactivate" : "Activate"}</button>
          ) },
        ]} />
      )}
    </div>
  );
}

export function CostCentreFormPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ code: "", name: "", notes: "" });
  async function add(e) {
    e.preventDefault();
    try { await api("/finance/cost-centres", { method: "POST", body: form }); navigate("/finance/cost-centres"); } catch { /* toast shown */ }
  }
  return (
    <form onSubmit={add}>
      <PageHeader title="New cost centre" subtitle="Short code + name, e.g. MKT — Marketing, YARD — Yard operations." actions={<><Link className="pill" to="/finance/cost-centres">Back to list</Link><Button type="submit">Create</Button></>} />
      <div className="glass-card p-4 grid md:grid-cols-3 gap-3">
        <Field label="Code"><input required maxLength={20} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="MKT" /></Field>
        <Field label="Name"><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Marketing" /></Field>
        <Field label="Notes"><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      </div>
    </form>
  );
}

export function CostCentrePlPage() {
  const [p, setP] = usePeriod();
  const { data, error } = useData(`/finance/reports/cost-centres?from=${p.from}&to=${p.to}`);
  const [open, setOpen] = useState(null);
  return (
    <div>
      <PageHeader title="Cost-centre P&L" subtitle="Income and expense booked against each cost centre. Untagged postings are shown separately." />
      <Period value={p} onChange={setP} />
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (
        <>
          <Table exportName="Cost centre P&L" rows={data.rows} onRowClick={(r) => setOpen(open === r.id ? null : r.id)} columns={[
            { key: "code", label: "Code", render: (r) => <b>{r.code}</b> },
            { key: "name", label: "Cost centre" },
            { key: "income", label: "Income", render: (r) => inr(r.income) },
            { key: "expense", label: "Expense", render: (r) => inr(r.expense) },
            { key: "net", label: "Net", render: (r) => <b className={r.net < 0 ? "text-red-700" : "text-emerald-700"}>{inr(r.net)}</b> },
          ]} />
          {open && (() => {
            const r = data.rows.find((x) => x.id === open);
            return (
              <Card className="mt-4">
                <h2 className="font-bold mb-2">{r.name} — by account</h2>
                {r.accounts.map((a) => <div key={a.id} className="flex justify-between text-sm py-1.5 border-b border-slate-900/8"><span>{a.name} <span className="opacity-60 text-xs">{a.type.toLowerCase()}</span></span><b>{inr(a.amount)}</b></div>)}
              </Card>
            );
          })()}
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Branch P&L

const BRANCH_ROWS = [
  ["sales", "Sales"], ["otherDirectIncome", "Other direct income"], ["openingStock", "Opening stock", true], ["purchases", "Purchases", true],
  ["directExpenses", "Direct expenses", true], ["closingStock", "Closing stock"], ["grossProfit", "Gross profit", false, true],
  ["indirectIncome", "Indirect income"], ["indirectExpense", "Indirect expenses", true], ["netProfit", "Net profit", false, true],
];

export function BranchPlPage() {
  const [p, setP] = usePeriod();
  const { data, error } = useData(`/finance/reports/branch-pl?from=${p.from}&to=${p.to}`);
  return (
    <div>
      <PageHeader title="Branch-wise P&L" subtitle="Each branch's trading and profit side by side. Documents belong to the branch of their warehouse; expenses and journals to the branch chosen on them." />
      <Period value={p} onChange={setP} />
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (
        <div className="glass-card overflow-auto">
          <table className="data-table min-w-full text-sm">
            <thead><tr><th className="text-left">₹</th>{data.columns.map((c) => <th key={c.id} className="text-right">{c.id !== "total" && c.id !== "none" ? <Link to={`/finance/profit-loss?branchId=${c.id}`} className="hover:underline">{c.name}</Link> : c.name}</th>)}</tr></thead>
            <tbody>
              {BRANCH_ROWS.map(([k, label, minus, strong]) => (
                <tr key={k} className={strong ? "font-bold" : ""}>
                  <td>{minus ? <span className="opacity-60">less </span> : null}{label}</td>
                  {data.columns.map((c) => <td key={c.id} className={`text-right tabular-nums ${strong && c[k] < 0 ? "text-red-700" : ""} ${c.id === "total" ? "bg-slate-900/[.03]" : ""}`}>{inr(c[k])}</td>)}
                </tr>
              ))}
              <tr><td className="text-[var(--card-muted)]">Net margin</td>{data.columns.map((c) => <td key={c.id} className="text-right text-[var(--card-muted)]">{c.sales ? `${Math.round((c.netProfit / c.sales) * 1000) / 10}%` : "—"}</td>)}</tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Budgets

export function BudgetsPage() {
  const navigate = useNavigate();
  const { data, error } = useData("/finance/budgets");
  return (
    <div>
      <PageHeader title="Budgets" subtitle="Plan income and expense month by month for the year — for the company, a branch or a cost centre — and track actuals against it." actions={<Link className="pill pill-dark" to="/finance/budgets/new">+ New budget</Link>} />
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (
        <Table exportName="Budgets" rows={data} onRowClick={(b) => navigate(`/finance/budgets/${b.id}`)} columns={[
          { key: "name", label: "Budget", render: (b) => <b>{b.name}</b> },
          { key: "fyCode", label: "Year" },
          { key: "scope", label: "For", render: (b) => [b.branch, b.costCentre].filter(Boolean).join(" · ") || "Whole company" },
          { key: "accounts", label: "Accounts" },
          { key: "total", label: "Annual total", render: (b) => inr(b.total) },
          { key: "edit", label: "", render: (b) => <Link onClick={(e) => e.stopPropagation()} to={`/finance/budgets/${b.id}/edit`} className="pill !py-1 !text-xs">Edit</Link> },
        ]} />
      )}
    </div>
  );
}

export function BudgetFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState([]);
  const [bundle, setBundle] = useState({ branches: [], costCentres: [] });
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [addId, setAddId] = useState("");

  useEffect(() => {
    Promise.all([api("/finance/accounts?active=1"), api("/lookups/bundle"), id ? api(`/finance/budgets/${id}`) : null]).then(([a, b, existing]) => {
      setAccounts(a.data.filter((x) => x.type === "INCOME" || x.type === "EXPENSE"));
      setBundle(b.data);
      if (existing) {
        const e = existing.data;
        setForm({ name: e.name, fyCode: e.fyCode, branchId: e.branchId || "", costCentreId: e.costCentreId || "", notes: e.notes || "", lines: e.lines.map((l) => ({ accountId: l.accountId, months: l.months.map(Number) })) });
      } else {
        setForm({ name: "", fyCode: currentFy().code, branchId: "", costCentreId: "", notes: "", lines: [] });
      }
    }).catch((e) => toast.error(e.message));
  }, [id]);

  const byId = useMemo(() => Object.fromEntries(accounts.map((a) => [a.id, a])), [accounts]);
  if (!form) return <PageLoader label="Loading budget…" />;

  const used = new Set(form.lines.map((l) => l.accountId));
  const setLine = (i, months) => setForm({ ...form, lines: form.lines.map((l, j) => (j === i ? { ...l, months } : l)) });
  const total = (type) => form.lines.filter((l) => byId[l.accountId]?.type === type).reduce((s, l) => s + l.months.reduce((a, b) => a + Number(b || 0), 0), 0);

  async function suggest() {
    const g = await promptDialog({ title: "Fill from last year's actuals", message: "Uses last financial year's monthly actuals for the same branch / cost centre. Growth % (e.g. 10, or -5):", defaultValue: "10", confirmText: "Fill" });
    if (g === null) return;
    const q = new URLSearchParams({ fyCode: form.fyCode, growth: String(Number(g) || 0), ...(form.branchId ? { branchId: form.branchId } : {}), ...(form.costCentreId ? { costCentreId: form.costCentreId } : {}) });
    const r = await api(`/finance/budgets-suggest?${q}`);
    if (!r.data.length) return toast.info("No actuals last year for this scope");
    const map = Object.fromEntries(form.lines.map((l) => [l.accountId, l]));
    for (const s of r.data) map[s.accountId] = { accountId: s.accountId, months: s.months };
    setForm({ ...form, lines: Object.values(map) });
    toast.success(`Filled ${r.data.length} account(s)`);
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const body = { ...form, branchId: form.branchId || null, costCentreId: form.costCentreId || null, lines: form.lines.map((l) => ({ accountId: l.accountId, months: l.months.map((v) => Number(v || 0)) })) };
      const r = await api(id ? `/finance/budgets/${id}` : "/finance/budgets", { method: id ? "PUT" : "POST", body });
      navigate(`/finance/budgets/${r.data.id}`);
    } catch { /* toast */ } finally { setSaving(false); }
  }

  return (
    <form onSubmit={save}>
      <PageHeader title={id ? "Edit budget" : "New budget"} subtitle="Enter an annual amount to spread evenly, or type each month." actions={<>
        <Button type="button" variant="glass" onClick={suggest}>Fill from last year</Button>
        {id && <Button type="button" variant="danger" onClick={async () => { if (await confirmDialog({ title: "Delete this budget?", tone: "danger", confirmText: "Delete" })) { await api(`/finance/budgets/${id}`, { method: "DELETE" }); navigate("/finance/budgets"); } }}>Delete</Button>}
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save budget"}</Button>
      </>} />
      <div className="glass-card p-4 mb-4 grid md:grid-cols-4 gap-3">
        <Field label="Name"><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Operating budget" /></Field>
        <Field label="Financial year"><select value={form.fyCode} onChange={(e) => setForm({ ...form, fyCode: e.target.value })}>{fyOptions().map((f) => <option key={f}>{f}</option>)}</select></Field>
        <Field label="Branch"><select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}><option value="">All branches</option>{(bundle.branches || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
        <Field label="Cost centre"><select value={form.costCentreId} onChange={(e) => setForm({ ...form, costCentreId: e.target.value })}><option value="">All cost centres</option>{(bundle.costCentres || []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></Field>
      </div>
      <div className="glass-card overflow-auto">
        <table className="data-table min-w-full text-sm budget-grid">
          <thead><tr><th className="text-left sticky-col">Account</th><th>Annual</th>{MONTHS.map((m) => <th key={m}>{m}</th>)}<th /></tr></thead>
          <tbody>
            {form.lines.length === 0 && <tr><td colSpan={15} className="text-center py-8 text-[var(--card-muted)]">Add the income and expense accounts you want to plan.</td></tr>}
            {form.lines.map((l, i) => {
              const a = byId[l.accountId];
              const annual = l.months.reduce((s, v) => s + Number(v || 0), 0);
              return (
                <tr key={l.accountId}>
                  <td className="sticky-col"><b>{a?.name || "…"}</b><div className="text-[11px] opacity-60">{a?.type === "INCOME" ? "Income" : "Expense"} · {a?.group}</div></td>
                  <td><input type="number" min="0" className="!w-28" value={Math.round(annual * 100) / 100} onChange={(e) => { const v = Number(e.target.value || 0); const each = Math.floor((v / 12) * 100) / 100; setLine(i, MONTHS.map((_, k) => (k === 11 ? Math.round((v - each * 11) * 100) / 100 : each))); }} title="Type an annual figure to spread it evenly" /></td>
                  {l.months.map((v, k) => <td key={k}><input type="number" min="0" className="!w-24" value={v} onChange={(e) => setLine(i, l.months.map((x, j) => (j === k ? e.target.value : x)))} /></td>)}
                  <td><button type="button" className="text-red-600 px-2" onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>×</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-3 mt-3">
        <Field label="Add account">
          <select value={addId} onChange={(e) => setAddId(e.target.value)}>
            <option value="">Choose…</option>
            {["INCOME", "EXPENSE"].map((t) => <optgroup key={t} label={t === "INCOME" ? "Income" : "Expenses"}>{accounts.filter((a) => a.type === t && !used.has(a.id)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>)}
          </select>
        </Field>
        <Button type="button" variant="glass" disabled={!addId} onClick={() => { setForm({ ...form, lines: [...form.lines, { accountId: addId, months: Array(12).fill(0) }] }); setAddId(""); }}>Add</Button>
        <span className="flex-1" />
        <span className="crumb-chip">Income {inr(total("INCOME"))}</span>
        <span className="crumb-chip">Expense {inr(total("EXPENSE"))}</span>
        <span className="crumb-chip">Planned surplus {inr(total("INCOME") - total("EXPENSE"))}</span>
      </div>
    </form>
  );
}

export function BudgetReportPage() {
  const { id } = useParams();
  const [upto, setUpto] = useState(localToday());
  const { data, error } = useData(`/finance/budgets/${id}/report?upto=${upto}`);
  const [chart, setChart] = useState(null);
  if (error) return <div className="text-red-600">{error}</div>;
  if (!data) return <PageLoader label="Comparing budget and actuals…" />;
  const t = data.totals;
  const pct = (a, b) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "—");
  const sel = data.rows.find((r) => r.accountId === chart) || data.rows[0];
  const max = sel ? Math.max(1, ...sel.months.map((m) => Math.max(m.budget, m.actual || 0))) : 1;
  return (
    <div>
      <PageHeader title={data.budget.name} subtitle={`Budget vs actual · FY ${data.budget.fyCode} · up to ${idate(data.upto)}`} actions={<>
        <Field label=""><input type="date" value={upto} onChange={(e) => setUpto(e.target.value)} /></Field>
        <Link className="pill" to={`/finance/budgets/${id}/edit`}>Edit budget</Link>
      </>} />
      <div className="kpi-grid mb-4">
        <div className="kpi-tile"><div className="kpi-label">Expense spent to date</div><div className="kpi-value">{inr(t.expense.actualToDate)}</div><div className={`kpi-sub ${t.expense.actualToDate > t.expense.budgetToDate ? "is-bad" : "is-good"}`}>{pct(t.expense.actualToDate, t.expense.budgetToDate)} of {inr(t.expense.budgetToDate)} budgeted so far</div></div>
        <div className="kpi-tile"><div className="kpi-label">Expense budget — full year</div><div className="kpi-value">{inr(t.expense.annual)}</div><div className="kpi-sub">{inr(t.expense.annual - t.expense.actualToDate)} left</div></div>
        <div className="kpi-tile"><div className="kpi-label">Income to date</div><div className="kpi-value">{inr(t.income.actualToDate)}</div><div className={`kpi-sub ${t.income.actualToDate < t.income.budgetToDate ? "is-bad" : "is-good"}`}>{pct(t.income.actualToDate, t.income.budgetToDate)} of target to date</div></div>
        <div className="kpi-tile"><div className="kpi-label">Over-budget heads</div><div className="kpi-value">{data.rows.filter((r) => r.status === "OVER").length}</div><div className="kpi-sub">{data.unbudgeted.length} unbudgeted expense head(s)</div></div>
      </div>
      <Table exportName={`${data.budget.name} vs actual`} rows={data.rows.map((r) => ({ ...r, id: r.accountId }))} onRowClick={(r) => setChart(r.accountId)} columns={[
        { key: "name", label: "Account", render: (r) => <b>{r.name}</b> },
        { key: "type", label: "Type", render: (r) => (r.type === "INCOME" ? "Income" : "Expense") },
        { key: "annual", label: "Annual budget", render: (r) => inr(r.annual) },
        { key: "budgetToDate", label: "Budget to date", render: (r) => inr(r.budgetToDate) },
        { key: "actualToDate", label: "Actual to date", render: (r) => <b>{inr(r.actualToDate)}</b> },
        { key: "variance", label: "Variance", render: (r) => <span className={r.variance < 0 ? "text-red-700 font-semibold" : "text-emerald-700 font-semibold"}>{inr(r.variance)}</span> },
        { key: "used", label: "Used", render: (r) => (r.used == null ? "—" : <span className="budget-bar"><span className="budget-track"><i style={{ width: `${Math.min(100, r.used)}%` }} className={r.used > 100 ? "is-over" : r.used >= 90 ? "is-near" : ""} /></span><em>{r.used}%</em></span>) },
        { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
      ]} />
      {sel && (
        <Card className="mt-4">
          <div className="chart-head"><h2>{sel.name} — month by month</h2><div className="chart-legend"><span><i style={{ background: "#cfd8e3" }} />Budget</span><span><i style={{ background: "#257de0" }} />Actual</span></div></div>
          <div className="budget-chart">
            {sel.months.map((m) => (
              <div key={m.month} className="budget-col" title={`${m.month}: budget ${inr(m.budget)}${m.actual != null ? `, actual ${inr(m.actual)}` : ""}`}>
                <div className="budget-bars">
                  <i style={{ height: `${(m.budget / max) * 100}%`, background: "#cfd8e3" }} />
                  <i style={{ height: `${((m.actual || 0) / max) * 100}%`, background: m.actual > m.budget && sel.type === "EXPENSE" ? "#dc3c3d" : "#257de0" }} />
                </div>
                <span>{m.month}</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-[var(--card-muted)] mt-2">Click a row above to chart another account. Red = month over budget.</p>
        </Card>
      )}
      {data.unbudgeted.length > 0 && (
        <Card className="mt-4">
          <h2 className="font-bold mb-2">Spending with no budget line</h2>
          {data.unbudgeted.map((u) => <div key={u.accountId} className="flex justify-between text-sm py-1.5 border-b border-slate-900/8"><span>{u.name}</span><b>{inr(u.actualToDate)}</b></div>)}
        </Card>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ TDS / TCS

export function TdsSectionsPage() {
  const { has } = useAuth();
  const { data, error, reload } = useData("/finance/tds-sections");
  const [edit, setEdit] = useState(null);
  async function save(e) {
    e.preventDefault();
    const body = { ...edit, rateIndividual: Number(edit.rateIndividual), rateOther: Number(edit.rateOther), rateNoPan: Number(edit.rateNoPan), thresholdSingle: Number(edit.thresholdSingle), thresholdAnnual: Number(edit.thresholdAnnual) };
    delete body.id; delete body.companyId; delete body.createdAt; delete body.updatedAt;
    try {
      await api(edit.id ? `/finance/tds-sections/${edit.id}` : "/finance/tds-sections", { method: edit.id ? "PUT" : "POST", body });
      setEdit(null); reload();
    } catch { /* toast */ }
  }
  return (
    <div>
      <PageHeader title="TDS sections" subtitle="Rates and limits used to deduct TDS on supplier bills and expenses. Pre-filled per the Income-tax Act (Finance Act 2025) — check with your tax adviser and edit if rates change." actions={has("finance.manage") && <Button onClick={() => setEdit({ code: "", name: "", rateIndividual: 0, rateOther: 0, rateNoPan: 20, thresholdSingle: 0, thresholdAnnual: 0, onExcess: false, isActive: true })}>+ Add section</Button>} />
      <ErrorText error={error} />
      {edit && (
        <form onSubmit={save} className="glass-card p-4 mb-4 grid md:grid-cols-4 gap-3">
          <Field label="Section"><input required value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value })} /></Field>
          <Field label="Description" className="md:col-span-3"><input required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Rate — individual / HUF %"><input type="number" step="0.001" value={edit.rateIndividual} onChange={(e) => setEdit({ ...edit, rateIndividual: e.target.value })} /></Field>
          <Field label="Rate — others %"><input type="number" step="0.001" value={edit.rateOther} onChange={(e) => setEdit({ ...edit, rateOther: e.target.value })} /></Field>
          <Field label="Rate — no PAN %"><input type="number" step="0.001" value={edit.rateNoPan} onChange={(e) => setEdit({ ...edit, rateNoPan: e.target.value })} /></Field>
          <Field label="Active"><select value={edit.isActive ? "1" : "0"} onChange={(e) => setEdit({ ...edit, isActive: e.target.value === "1" })}><option value="1">Yes</option><option value="0">No</option></select></Field>
          <Field label="Single bill limit ₹"><input type="number" value={edit.thresholdSingle} onChange={(e) => setEdit({ ...edit, thresholdSingle: e.target.value })} /></Field>
          <Field label="Yearly limit per party ₹"><input type="number" value={edit.thresholdAnnual} onChange={(e) => setEdit({ ...edit, thresholdAnnual: e.target.value })} /></Field>
          <Field label="Deduct on"><select value={edit.onExcess ? "1" : "0"} onChange={(e) => setEdit({ ...edit, onExcess: e.target.value === "1" })}><option value="0">Whole bill once limit crossed</option><option value="1">Only amount above yearly limit (194Q)</option></select></Field>
          <div className="flex items-end gap-2"><Button type="submit">Save</Button><Button type="button" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button></div>
        </form>
      )}
      {!data ? <PageLoader /> : (
        <Table exportName="TDS sections" rows={data} onRowClick={(r) => has("finance.manage") && setEdit({ ...r })} columns={[
          { key: "code", label: "Section", render: (r) => <b>{r.code}</b> },
          { key: "name", label: "Nature of payment" },
          { key: "rateIndividual", label: "Individual/HUF", render: (r) => `${Number(r.rateIndividual)}%` },
          { key: "rateOther", label: "Others", render: (r) => `${Number(r.rateOther)}%` },
          { key: "rateNoPan", label: "No PAN", render: (r) => `${Number(r.rateNoPan)}%` },
          { key: "thresholdSingle", label: "Per bill", render: (r) => (Number(r.thresholdSingle) ? inr(r.thresholdSingle) : "—") },
          { key: "thresholdAnnual", label: "Per year", render: (r) => (Number(r.thresholdAnnual) ? inr(r.thresholdAnnual) : "—") },
          { key: "isActive", label: "Status", render: (r) => <Status value={r.isActive ? "ACTIVE" : "INACTIVE"} /> },
        ]} />
      )}
    </div>
  );
}

export function TdsRegisterPage() {
  const [p, setP] = usePeriod();
  const { data, error } = useData(`/finance/tds-register?from=${p.from}&to=${p.to}`);
  return (
    <div>
      <PageHeader title="TDS register" subtitle="Tax deducted on bills and expenses, with deductee PAN — the data for your 26Q return — and month-wise deposit status." actions={<><Link className="pill" to="/finance/tds-sections">Sections & rates</Link><Link className="pill" to="/finance/journals/new">Record challan payment</Link></>} />
      <Period value={p} onChange={setP} />
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (
        <>
          <div className="kpi-grid mb-4">
            <div className="kpi-tile"><div className="kpi-label">TDS deducted (period)</div><div className="kpi-value">{inr(data.total)}</div></div>
            <div className="kpi-tile"><div className="kpi-label">TDS payable balance</div><div className="kpi-value">{inr(data.payable)}</div><div className="kpi-sub">to deposit with the government</div></div>
            <div className="kpi-tile"><div className="kpi-label">Deductees without PAN</div><div className="kpi-value">{data.missingPan}</div><div className={`kpi-sub ${data.missingPan ? "is-bad" : "is-good"}`}>{data.missingPan ? "20% rate applied — collect PAN" : "All have PAN"}</div></div>
          </div>
          <div className="grid xl:grid-cols-2 gap-4 mb-4">
            <div>
              <h2 className="font-bold mb-2">Month-wise deposit</h2>
              <Table exportName="TDS months" rows={data.months.map((m) => ({ ...m, id: m.month }))} columns={[
                { key: "month", label: "Month" },
                { key: "deducted", label: "Deducted", render: (m) => inr(m.deducted) },
                { key: "deposited", label: "Deposited", render: (m) => inr(m.deposited) },
                { key: "pending", label: "Pending", render: (m) => <b className={m.pending > 0 ? "text-red-700" : ""}>{inr(m.pending)}</b> },
                { key: "due", label: "Due by", render: (m) => idate(m.due) },
              ]} />
            </div>
            <div>
              <h2 className="font-bold mb-2">Section-wise</h2>
              <Table exportName="TDS sections summary" rows={data.sections.map((s) => ({ ...s, id: s.section }))} columns={[
                { key: "section", label: "Section", render: (s) => <b>{s.section}</b> },
                { key: "name", label: "Nature" },
                { key: "deductees", label: "Deductees" },
                { key: "base", label: "Amount paid/credited", render: (s) => inr(s.base) },
                { key: "tds", label: "TDS", render: (s) => inr(s.tds) },
              ]} />
            </div>
          </div>
          <h2 className="font-bold mb-2">Deductee-wise detail</h2>
          <Table exportName={`TDS register ${p.from} to ${p.to}`} rows={data.rows.map((r, i) => ({ ...r, id: i }))} columns={[
            { key: "date", label: "Date", render: (r) => idate(r.date) },
            { key: "number", label: "Document", render: (r) => <Link to={r.path} className="font-semibold hover:underline">{r.number}</Link> },
            { key: "source", label: "Type" },
            { key: "party", label: "Deductee" },
            { key: "pan", label: "PAN", render: (r) => r.pan || <span className="text-red-700 text-xs font-bold">missing</span> },
            { key: "section", label: "Section" },
            { key: "base", label: "Amount", render: (r) => inr(r.base) },
            { key: "rate", label: "Rate", render: (r) => `${r.rate}%` },
            { key: "tds", label: "TDS", render: (r) => <b>{inr(r.tds)}</b> },
          ]} />
        </>
      )}
    </div>
  );
}

export function TcsRegisterPage() {
  const [p, setP] = usePeriod();
  const { data, error } = useData(`/finance/tcs-register?from=${p.from}&to=${p.to}`);
  return (
    <div>
      <PageHeader title="TCS register" subtitle="TCS you collected on sales (payable to the government) and TCS suppliers charged you (claimable against your income tax)." />
      <Period value={p} onChange={setP} />
      <ErrorText error={error} />
      {!data ? <PageLoader /> : (
        <>
          <div className="kpi-grid mb-4">
            <div className="kpi-tile"><div className="kpi-label">Collected on sales</div><div className="kpi-value">{inr(data.collected)}</div><div className="kpi-sub">deposit by 7th of next month</div></div>
            <div className="kpi-tile"><div className="kpi-label">Paid to suppliers</div><div className="kpi-value">{inr(data.paid)}</div><div className="kpi-sub">claim as credit (Form 26AS)</div></div>
          </div>
          <Table exportName={`TCS register ${p.from} to ${p.to}`} rows={data.rows.map((r, i) => ({ ...r, id: i }))} columns={[
            { key: "date", label: "Date", render: (r) => idate(r.date) },
            { key: "kind", label: "Type", render: (r) => <Status value={r.kind === "Collected" ? "OUT" : "IN"} /> },
            { key: "number", label: "Invoice", render: (r) => <Link to={r.path} className="font-semibold hover:underline">{r.number}</Link> },
            { key: "party", label: "Party" },
            { key: "pan", label: "PAN", render: (r) => r.pan || "—" },
            { key: "base", label: "Invoice value", render: (r) => inr(r.base) },
            { key: "rate", label: "Rate", render: (r) => `${r.rate}%` },
            { key: "tcs", label: "TCS", render: (r) => <b>{inr(r.tcs)}</b> },
          ]} />
        </>
      )}
    </div>
  );
}
