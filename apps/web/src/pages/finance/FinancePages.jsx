import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { localToday } from "@erp/shared";
import { api } from "../../services/api/client.js";
import { confirmDialog } from "../../components/Feedback.jsx";
import { Button, Card, ErrorText, Field, PageHeader, Table, Toolbar, idate, inr } from "../../components/ui.jsx";
import { Icon } from "../../components/Icons.jsx";
import { FormWorkspace, SectionCard } from "../../forms/FormLayout.jsx";
import { useBundle } from "../../hooks/useBundle.js";
import { PageLoader } from "../../components/Loading.jsx";

// ------------------------------------------------------------------ helpers

const VOUCHER_LABEL = {
  JOURNAL: "Journal", CONTRA: "Contra", PAYMENT: "Payment", RECEIPT: "Receipt", EXPENSE: "Expense",
  OPENING: "Opening", SALES: "Sales", SALES_RETURN: "Credit note", PURCHASE: "Purchase", PURCHASE_RETURN: "Debit note",
};
const SOURCE_PATH = {
  SALES_INVOICE: "/sales/invoices", SALES_RETURN: "/sales/returns", PURCHASE_INVOICE: "/purchase/invoices",
  PURCHASE_RETURN: "/purchase/returns", CUSTOMER_PAYMENT: "/sales/payments", SUPPLIER_PAYMENT: "/purchase/payments",
  PAYROLL: "/hr/payroll", PAYROLL_PAYMENT: "/hr/payroll",
};

/** Dr-positive balance → "₹1,200.00 Dr". */
export function drcr(v) {
  const n = Number(v || 0);
  if (Math.abs(n) < 0.005) return "—";
  return `${inr(Math.abs(n))} ${n > 0 ? "Dr" : "Cr"}`;
}
const amt = (v) => (Number(v) ? inr(v) : "—");

function fyStart() {
  const d = new Date();
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-04-01`;
}

function useLoad(path, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setError("");
    api(path).then((r) => live && setData(r.data)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [path, tick, ...deps]);
  return { data, error, reload: () => setTick((t) => t + 1), setError };
}

function useAccounts(query = "active=1") {
  const { data } = useLoad(`/finance/accounts?${query}`);
  return data || [];
}

function Range({ from, to, onChange, asOf, children }) {
  return (
    <div className="glass-card p-4 mb-4 flex flex-wrap items-end gap-3 print:hidden">
      {asOf !== undefined ? (
        <Field label="As on"><input type="date" value={asOf} onChange={(e) => onChange({ asOf: e.target.value })} /></Field>
      ) : (
        <>
          <Field label="From"><input type="date" value={from} onChange={(e) => onChange({ from: e.target.value, to })} /></Field>
          <Field label="To"><input type="date" value={to} onChange={(e) => onChange({ from, to: e.target.value })} /></Field>
        </>
      )}
      {children}
      <div className="ml-auto flex gap-2">
        <Button type="button" variant="glass" className="!text-[var(--card-ink)] !bg-white/50" onClick={() => window.print()}>Print</Button>
      </div>
    </div>
  );
}

function usePeriod() {
  const [p, setP] = useState({ from: fyStart(), to: localToday() });
  return [p, (next) => setP((cur) => ({ ...cur, ...next }))];
}

function Stat({ label, value, tone = "stat-1", to, raw }) {
  const body = (
    <div className={`stat-card ${tone} glass-card p-5 block`}>
      <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-[22px] font-bold tracking-tight mt-2 text-slate-900">{raw ?? inr(value)}</div>
    </div>
  );
  return to ? <Link to={to} className="no-underline">{body}</Link> : body;
}

function SumRow({ label, value, strong }) {
  return (
    <div className={`flex justify-between py-2 border-b border-slate-900/8 text-sm ${strong ? "font-bold" : ""}`}>
      <span>{label}</span><span>{value}</span>
    </div>
  );
}

// ------------------------------------------------------------------ Home

export function FinanceHomePage() {
  const { data, error, reload, setError } = useLoad("/finance/summary");
  const [syncing, setSyncing] = useState(false);
  const links = [
    ["Chart of accounts", "/finance/accounts"], ["Journal vouchers", "/finance/journals"], ["New journal", "/finance/journals/new"],
    ["Expenses", "/finance/expenses"], ["Cash & bank book", "/finance/cash-bank"], ["General ledger", "/finance/ledger"],
    ["Party ledger", "/finance/party-ledger"], ["Day book", "/finance/day-book"], ["Trial balance", "/finance/trial-balance"],
    ["Profit & loss", "/finance/profit-loss"], ["Balance sheet", "/finance/balance-sheet"], ["Receivables aging", "/finance/aging/receivable"],
    ["Payables aging", "/finance/aging/payable"], ["GST summary", "/finance/gst-summary"], ["Bank reconciliation", "/finance/bank-reconciliation"],
  ];
  return (
    <div>
      <PageHeader
        title="Finance"
        subtitle="Double-entry books. Invoices, returns and payments post automatically when confirmed."
        actions={<>
          <Link to="/finance/journals/new" className="pill pill-dark"><Icon name="plus" size={16} /> Journal</Link>
          <Link to="/finance/expenses/new" className="pill">Expense</Link>
        </>}
      />
      <ErrorText error={error} />
      {data?.unposted > 0 && (
        <div className="glass-card p-4 mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-[var(--card-ink)]">
            <b>{data.unposted}</b> confirmed document(s) from before the finance module have no ledger entries yet.
          </div>
          <Button disabled={syncing} onClick={async () => {
            setSyncing(true);
            try { await api("/finance/sync", { method: "POST" }); reload(); } catch (e) { setError(e.message); } finally { setSyncing(false); }
          }}>{syncing ? "Posting…" : "Post missing entries"}</Button>
        </div>
      )}
      {data && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6 stagger">
          <Stat label="Cash in hand" value={data.cash} tone="stat-1" to="/finance/cash-bank" />
          <Stat label="Bank balance" value={data.bank} tone="stat-2" to="/finance/cash-bank" />
          <Stat label="Receivables" value={data.receivables} tone="stat-3" to="/finance/aging/receivable" />
          <Stat label="Payables" value={data.payables} tone="stat-4" to="/finance/aging/payable" />
          <Stat label="GST payable (net of input)" value={data.gstPayable} tone="stat-1" to="/finance/gst-summary" />
          <Stat label="This month: income − expense" value={data.monthIncome - data.monthExpense} tone="stat-2" to="/finance/profit-loss" />
        </div>
      )}
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-1">
          <h2 className="font-bold mb-3 text-[var(--card-ink)]">Books & reports</h2>
          <div className="grid grid-cols-1 gap-1">
            {links.map(([label, to]) => (
              <Link key={to} to={to} className="text-sm py-1.5 px-2 rounded-lg hover:bg-white/60 text-[var(--card-ink)] no-underline">{label}</Link>
            ))}
          </div>
        </Card>
        <div className="lg:col-span-2">
          <h2 className="font-bold mb-3">Recent vouchers</h2>
          <JournalTable rows={data?.recent || []} />
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Chart of accounts

export function AccountsPage() {
  const navigate = useNavigate();
  const { data, error } = useLoad("/finance/accounts");
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const rows = useMemo(() => {
    const q = search.toLowerCase();
    return (data || []).filter((a) =>
      (!type || a.type === type) &&
      (!q || a.name.toLowerCase().includes(q) || a.code.toLowerCase().includes(q) || a.group.toLowerCase().includes(q)));
  }, [data, search, type]);
  return (
    <div>
      <PageHeader
        title="Chart of accounts"
        subtitle="Ledgers grouped Tally-style. System accounts (marked ⚙) are used by automatic postings."
        actions={<Link to="/finance/accounts/new" className="pill pill-dark"><Icon name="plus" size={16} /> Account</Link>}
      />
      <ErrorText error={error} />
      <Toolbar search={search} onSearch={setSearch}>
        <select className="!w-auto" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All types</option>
          {["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"].map((t) => <option key={t}>{t}</option>)}
        </select>
      </Toolbar>
      <Table
        rows={rows}
        onRowClick={(r) => navigate(`/finance/ledger?accountId=${r.id}`)}
        columns={[
          { key: "code", label: "Code" },
          { key: "name", label: "Account", render: (r) => <span>{r.systemKey ? "⚙ " : ""}{r.name}{!r.isActive && <em className="ml-2 text-xs opacity-60">inactive</em>}</span> },
          { key: "group", label: "Group" },
          { key: "type", label: "Type" },
          { key: "balance", label: "Balance", render: (r) => drcr(r.balance) },
          { key: "edit", label: "", render: (r) => <Link to={`/finance/accounts/${r.id}/edit`} onClick={(e) => e.stopPropagation()} className="text-xs underline">Edit</Link> },
        ]}
      />
    </div>
  );
}

export function AccountFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: meta } = useLoad("/finance/meta");
  const accounts = useAccounts("");
  const [form, setForm] = useState({ code: "", name: "", type: "EXPENSE", group: "Indirect Expenses", parentId: "", isBank: false, isCash: false, isActive: true, bankName: "", accountNo: "", ifsc: "", notes: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const existing = accounts.find((a) => a.id === id);

  useEffect(() => {
    if (existing) setForm({ ...existing, parentId: existing.parentId || "", bankName: existing.bankName || "", accountNo: existing.accountNo || "", ifsc: existing.ifsc || "", notes: existing.notes || "" });
  }, [existing?.id]);

  const groups = meta?.groups?.[form.type] || [];
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  async function submit(e) {
    e.preventDefault();
    setSaving(true); setError("");
    const body = {
      code: form.code, name: form.name, type: form.type, group: form.group, parentId: form.parentId || null,
      isBank: form.isBank, isCash: form.isCash, isActive: form.isActive,
      bankName: form.bankName || null, accountNo: form.accountNo || null, ifsc: form.ifsc || null, notes: form.notes || null,
    };
    try {
      await api(id ? `/finance/accounts/${id}` : "/finance/accounts", { method: id ? "PUT" : "POST", body });
      navigate("/finance/accounts");
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }

  return (
    <FormWorkspace title={id ? `Edit ${existing?.name || "account"}` : "New account"} subtitle="Ledger account under a group. Bank accounts appear in payments, cash book and reconciliation." backTo="/finance/accounts" onSubmit={submit} saving={saving} error={error}>
      <SectionCard title="Account">
        <Field label="Code"><input required value={form.code} onChange={(e) => set({ code: e.target.value })} /></Field>
        <Field label="Name"><input required value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Type">
          <select value={form.type} disabled={Boolean(existing?.systemKey)} onChange={(e) => set({ type: e.target.value, group: meta?.groups?.[e.target.value]?.[0] || "" })}>
            {(meta?.types || ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]).map((t) => <option key={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Group">
          <input list="acc-groups" required value={form.group} onChange={(e) => set({ group: e.target.value })} />
          <datalist id="acc-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
        </Field>
        <Field label="Parent account (optional)">
          <select value={form.parentId} onChange={(e) => set({ parentId: e.target.value })}>
            <option value="">— none —</option>
            {accounts.filter((a) => a.id !== id && a.type === form.type).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
          </select>
        </Field>
        {form.type === "ASSET" && !existing?.systemKey && (
          <Field label="Cash / bank">
            <select value={form.isBank ? "bank" : form.isCash ? "cash" : ""} onChange={(e) => set({ isBank: e.target.value === "bank", isCash: e.target.value === "cash", group: e.target.value === "bank" ? "Bank Accounts" : e.target.value === "cash" ? "Cash-in-hand" : form.group })}>
              <option value="">Neither</option><option value="bank">Bank account</option><option value="cash">Cash account</option>
            </select>
          </Field>
        )}
        {!existing?.systemKey && (
          <Field label="Status">
            <select value={form.isActive ? "1" : "0"} onChange={(e) => set({ isActive: e.target.value === "1" })}><option value="1">Active</option><option value="0">Inactive</option></select>
          </Field>
        )}
      </SectionCard>
      {form.isBank && (
        <SectionCard title="Bank details">
          <Field label="Bank name"><input value={form.bankName} onChange={(e) => set({ bankName: e.target.value })} /></Field>
          <Field label="Account number"><input value={form.accountNo} onChange={(e) => set({ accountNo: e.target.value })} /></Field>
          <Field label="IFSC"><input value={form.ifsc} onChange={(e) => set({ ifsc: e.target.value.toUpperCase() })} /></Field>
        </SectionCard>
      )}
      <SectionCard title="Notes">
        <Field label="Notes" className="span-all"><textarea rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
        {id && !existing?.systemKey && (
          <div className="span-all">
            <Button type="button" variant="danger" onClick={async () => {
              if (!(await confirmDialog({ title: "Delete this account?", message: "Accounts that already have entries are deactivated instead of deleted.", tone: "danger", confirmText: "Delete" }))) return;
              try { await api(`/finance/accounts/${id}`, { method: "DELETE" }); navigate("/finance/accounts"); } catch (err) { setError(err.message); }
            }}>Delete account</Button>
          </div>
        )}
      </SectionCard>
    </FormWorkspace>
  );
}

// ------------------------------------------------------------------ Vouchers

function JournalTable({ rows }) {
  const navigate = useNavigate();
  return (
    <Table
      rows={rows}
      onRowClick={(r) => navigate(`/finance/journals/${r.id}`)}
      columns={[
        { key: "number", label: "Voucher" },
        { key: "date", label: "Date", render: (r) => idate(r.date) },
        { key: "voucherType", label: "Type", render: (r) => VOUCHER_LABEL[r.voucherType] || r.voucherType },
        { key: "narration", label: "Narration", render: (r) => <span className="inline-block max-w-[320px] truncate align-middle">{r.narration || "—"}</span> },
        { key: "ref", label: "Source", render: (r) => r.refNumber || "Manual" },
        { key: "totalDebit", label: "Amount", render: (r) => inr(r.totalDebit) },
        { key: "state", label: "", render: (r) => r.isReversal ? <span className="status-pill bg-amber-500/12 text-amber-800"><i />Reversal</span> : r.reversedBy ? <span className="status-pill bg-red-500/12 text-red-700"><i />Reversed</span> : null },
      ]}
    />
  );
}

export function JournalsPage({ fixedType, title = "Journal vouchers", subtitle = "Every posting in the books: manual vouchers and entries from invoices and payments.", createPath = "/finance/journals/new" }) {
  const [p, setP] = usePeriod();
  const [type, setType] = useState(fixedType || "");
  const [search, setSearch] = useState("");
  const qs = new URLSearchParams({ from: p.from, to: p.to, ...(type ? { voucherType: type } : {}) }).toString();
  const { data, error } = useLoad(`/finance/journals?${qs}`);
  const rows = (data || []).filter((r) => {
    const q = search.toLowerCase();
    return !q || r.number.toLowerCase().includes(q) || (r.narration || "").toLowerCase().includes(q) || (r.refNumber || "").toLowerCase().includes(q);
  });
  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} actions={<Link to={createPath} className="pill pill-dark"><Icon name="plus" size={16} /> Add</Link>} />
      <ErrorText error={error} />
      <Range from={p.from} to={p.to} onChange={setP}>
        {!fixedType && (
          <Field label="Type">
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All</option>
              {Object.entries(VOUCHER_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        )}
      </Range>
      <Toolbar search={search} onSearch={setSearch} />
      <JournalTable rows={rows} />
    </div>
  );
}

export const ExpensesPage = () => (
  <JournalsPage fixedType="EXPENSE" title="Expenses" subtitle="Rent, salaries, utilities and other spends, with GST input credit." createPath="/finance/expenses/new" />
);

function partyOptions(bundle) {
  const map = new Map();
  [...(bundle.customers || []), ...(bundle.suppliers || [])].forEach((p) => map.set(p.id, p));
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function JournalFormPage() {
  const navigate = useNavigate();
  const accounts = useAccounts();
  const { bundle } = useBundle();
  const parties = partyOptions(bundle);
  const blank = { accountId: "", partyId: "", debit: "", credit: "", narration: "", costCentreId: "" };
  const [form, setForm] = useState({ date: localToday(), voucherType: "JOURNAL", narration: "", branchId: "", lines: [{ ...blank }, { ...blank }] });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const byId = Object.fromEntries(accounts.map((a) => [a.id, a]));
  const pool = form.voucherType === "CONTRA" ? accounts.filter((a) => a.isCash || a.isBank) : accounts;
  const dr = form.lines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const cr = form.lines.reduce((s, l) => s + Number(l.credit || 0), 0);
  const diff = Math.round((dr - cr) * 100) / 100;
  const setLine = (i, patch) => setForm((f) => ({ ...f, lines: f.lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)) }));

  async function submit(e) {
    e.preventDefault();
    if (diff !== 0) return setError("Debits and credits must be equal");
    setSaving(true); setError("");
    try {
      const r = await api("/finance/journals", {
        method: "POST",
        body: {
          date: form.date, voucherType: form.voucherType, narration: form.narration, branchId: form.branchId || null,
          lines: form.lines.filter((l) => l.accountId && (Number(l.debit) || Number(l.credit))).map((l) => ({
            accountId: l.accountId, partyId: l.partyId || null, debit: Number(l.debit || 0), credit: Number(l.credit || 0), narration: l.narration || undefined,
            costCentreId: l.costCentreId || null,
          })),
        },
      });
      navigate(`/finance/journals/${r.data.id}`);
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }

  return (
    <FormWorkspace title="New voucher" subtitle="Journal, contra (cash ⇄ bank), opening balances and adjustments. Debits must equal credits." backTo="/finance/journals" onSubmit={submit} saving={saving} error={error}>
      <SectionCard title="Voucher">
        <Field label="Date"><input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
        <Field label="Type">
          <select value={form.voucherType} onChange={(e) => setForm({ ...form, voucherType: e.target.value })}>
            {["JOURNAL", "CONTRA", "PAYMENT", "RECEIPT", "OPENING"].map((t) => <option key={t} value={t}>{VOUCHER_LABEL[t]}</option>)}
          </select>
        </Field>
        <Field label="Branch">
          <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
            <option value="">Not branch-specific</option>
            {(bundle.branches || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>
        <Field label="Narration" className="span-all"><input value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></Field>
      </SectionCard>
      <section className="form-section">
        <h3>Entries</h3>
        <div className="glass-card p-5 space-y-3">
          {form.lines.map((l, i) => {
            const acc = byId[l.accountId];
            const needsParty = acc && (acc.systemKey === "AR" || acc.systemKey === "AP");
            return (
              <div key={i} className="grid md:grid-cols-12 gap-2 items-end">
                <div className="md:col-span-4">
                  <Field label="Account">
                    <select value={l.accountId} onChange={(e) => setLine(i, { accountId: e.target.value })}>
                      <option value="">— choose —</option>
                      {pool.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                    </select>
                  </Field>
                </div>
                <div className="md:col-span-3">
                  {acc && (acc.type === "INCOME" || acc.type === "EXPENSE") && (bundle.costCentres || []).length > 0 ? (
                    <Field label="Cost centre">
                      <select value={l.costCentreId} onChange={(e) => setLine(i, { costCentreId: e.target.value })}>
                        <option value="">—</option>
                        {bundle.costCentres.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
                      </select>
                    </Field>
                  ) : null}
                  <Field label={needsParty ? "Party (required)" : "Party"}>
                    <select value={l.partyId} required={needsParty} onChange={(e) => setLine(i, { partyId: e.target.value })}>
                      <option value="">—</option>
                      {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </Field>
                </div>
                <div className="md:col-span-2"><Field label="Debit ₹"><input type="number" min="0" step="0.01" value={l.debit} onChange={(e) => setLine(i, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} /></Field></div>
                <div className="md:col-span-2"><Field label="Credit ₹"><input type="number" min="0" step="0.01" value={l.credit} onChange={(e) => setLine(i, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} /></Field></div>
                <div className="md:col-span-1 pb-1">
                  <Button type="button" variant="ghost" className="!text-[var(--card-ink)]" disabled={form.lines.length <= 2} onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, idx) => idx !== i) }))}>×</Button>
                </div>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <Button type="button" variant="glass" className="!text-[var(--card-ink)] !bg-white/50" onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, { ...blank, debit: diff < 0 ? String(-diff) : "", credit: diff > 0 ? String(diff) : "" }] }))}>Add line</Button>
            <div className="text-sm text-[var(--card-ink)] flex gap-4">
              <span>Dr <b>{inr(dr)}</b></span><span>Cr <b>{inr(cr)}</b></span>
              <span className={diff ? "text-red-600 font-bold" : "text-emerald-700 font-bold"}>{diff ? `Difference ${inr(Math.abs(diff))}` : "Balanced"}</span>
            </div>
          </div>
        </div>
      </section>
    </FormWorkspace>
  );
}

export function JournalViewPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: row, error, reload, setError } = useLoad(`/finance/journals/${id}`);
  if (error && !row) return <ErrorText error={error} />;
  if (!row) return <PageLoader label="Loading…" />;
  const src = row.refType && SOURCE_PATH[row.refType];
  return (
    <div>
      <PageHeader
        title={row.number}
        subtitle={`${VOUCHER_LABEL[row.voucherType] || row.voucherType} · ${idate(row.date)}`}
        actions={<>
          {!row.refType && !row.isReversal && !row.reversedBy && (
            <Button variant="danger" onClick={async () => {
              if (!(await confirmDialog({ title: `Reverse ${row.number}?`, message: "A new voucher with debits and credits swapped will be posted. The original stays in the books.", tone: "warning", confirmText: "Post reversal" }))) return;
              try { const r = await api(`/finance/journals/${id}/reverse`, { method: "POST" }); navigate(`/finance/journals/${r.data.id}`); } catch (e) { setError(e.message); reload(); }
            }}>Reverse</Button>
          )}
          {src && <Link to={`${src}/${row.refId}`} className="pill">Open {row.refNumber}</Link>}
          <Button variant="glass" onClick={() => window.print()}>Print</Button>
          <Link to="/finance/journals" className="pill">Back to list</Link>
        </>}
      />
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2 mb-4">
        {row.narration && <span className="crumb-chip">{row.narration}</span>}
        {row.reversedBy && <Link to={`/finance/journals/${row.reversedBy.id}`} className="crumb-chip">Reversed by {row.reversedBy.number}</Link>}
        {row.reversalOf && <Link to={`/finance/journals/${row.reversalOf.id}`} className="crumb-chip">Reversal of {row.reversalOf.number}</Link>}
      </div>
      <Table
        rows={[...row.lines, { id: "total", total: true }]}
        columns={[
          { key: "account", label: "Account", render: (l) => l.total ? <b>Total</b> : <Link to={`/finance/ledger?accountId=${l.accountId}`}>{l.account.code} · {l.account.name}</Link> },
          { key: "party", label: "Party", render: (l) => l.party?.name || "" },
          { key: "narration", label: "Note", render: (l) => l.narration || "" },
          { key: "debit", label: "Debit", render: (l) => l.total ? <b>{inr(row.totalDebit)}</b> : amt(l.debit) },
          { key: "credit", label: "Credit", render: (l) => l.total ? <b>{inr(row.totalCredit)}</b> : amt(l.credit) },
        ]}
      />
    </div>
  );
}

export function ExpenseFormPage() {
  const navigate = useNavigate();
  const accounts = useAccounts();
  const { bundle } = useBundle();
  const expenseAccounts = accounts.filter((a) => a.type === "EXPENSE" && !a.systemKey);
  const payFrom = accounts.filter((a) => a.isCash || a.isBank || a.systemKey === "AP");
  const [form, setForm] = useState({ date: localToday(), expenseAccountId: "", paidFromAccountId: "", partyId: "", amount: "", gstRate: "0", interState: false, reference: "", narration: "", branchId: "", costCentreId: "", tdsSectionId: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setForm((f) => ({
      ...f,
      expenseAccountId: f.expenseAccountId || expenseAccounts[0]?.id || "",
      paidFromAccountId: f.paidFromAccountId || payFrom.find((a) => a.isCash)?.id || payFrom[0]?.id || "",
    }));
  }, [accounts.length]);
  const from = accounts.find((a) => a.id === form.paidFromAccountId);
  const net = Number(form.amount || 0);
  const tax = Math.round(net * Number(form.gstRate) ) / 100;
  async function submit(e) {
    e.preventDefault();
    setSaving(true); setError("");
    try {
      await api("/finance/expenses", {
        method: "POST",
        body: {
          ...form, amount: net, gstRate: Number(form.gstRate), partyId: form.partyId || null, reference: form.reference || undefined, narration: form.narration || undefined,
          branchId: form.branchId || null, costCentreId: form.costCentreId || null, tdsSectionId: form.tdsSectionId || null,
        },
      });
      navigate("/finance/expenses");
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }
  return (
    <FormWorkspace title="New expense" subtitle="Posts Dr expense (+ input GST), Cr cash/bank — or Cr supplier for a credit bill." backTo="/finance/expenses" onSubmit={submit} saving={saving} error={error}>
      <SectionCard title="Expense">
        <Field label="Date"><input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
        <Field label="Expense head">
          <select value={form.expenseAccountId} onChange={(e) => setForm({ ...form, expenseAccountId: e.target.value })}>
            {expenseAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
        <Field label="Paid from">
          <select value={form.paidFromAccountId} onChange={(e) => setForm({ ...form, paidFromAccountId: e.target.value })}>
            {payFrom.map((a) => <option key={a.id} value={a.id}>{a.systemKey === "AP" ? "On credit (supplier)" : a.name}</option>)}
          </select>
        </Field>
        <Field label={from?.systemKey === "AP" ? "Supplier (required)" : "Vendor (optional)"}>
          <select value={form.partyId} required={from?.systemKey === "AP"} onChange={(e) => setForm({ ...form, partyId: e.target.value })}>
            <option value="">—</option>
            {(bundle.suppliers || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Amount before GST ₹"><input type="number" min="0.01" step="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
        <Field label="GST rate">
          <select value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: e.target.value })}>
            {["0", "5", "12", "18", "28"].map((r) => <option key={r} value={r}>{r}%</option>)}
          </select>
        </Field>
        <Field label="Supply">
          <select value={form.interState ? "1" : "0"} onChange={(e) => setForm({ ...form, interState: e.target.value === "1" })}>
            <option value="0">Same state (CGST + SGST)</option><option value="1">Other state (IGST)</option>
          </select>
        </Field>
        <Field label="Bill / reference no."><input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
        <Field label="Narration" className="span-all"><input value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></Field>
      </SectionCard>
      <SectionCard title="Branch, cost centre & TDS">
        <Field label="Branch">
          <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
            <option value="">Not branch-specific</option>
            {(bundle.branches || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>
        <Field label="Cost centre">
          <select value={form.costCentreId} onChange={(e) => setForm({ ...form, costCentreId: e.target.value })}>
            <option value="">None</option>
            {(bundle.costCentres || []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
          </select>
        </Field>
        <Field label="Deduct TDS">
          <select value={form.tdsSectionId} onChange={(e) => setForm({ ...form, tdsSectionId: e.target.value })}>
            <option value="">No TDS</option>
            {(bundle.tdsSections || []).map((t) => <option key={t.id} value={t.id}>{t.code} — {t.name}</option>)}
          </select>
          {form.tdsSectionId && !form.partyId && <div className="text-xs text-amber-700 mt-1">Choose the vendor above — TDS needs a deductee.</div>}
        </Field>
      </SectionCard>
      <SectionCard title="Total">
        <div className="span-all text-sm text-[var(--card-ink)]">
          <SumRow label="Expense" value={inr(net)} />
          <SumRow label={form.interState ? "IGST input" : "CGST + SGST input"} value={inr(tax)} />
          <SumRow label={form.tdsSectionId ? "Total (before TDS — TDS worked out on save)" : "Total paid"} value={inr(net + tax)} strong />
        </div>
      </SectionCard>
    </FormWorkspace>
  );
}

// ------------------------------------------------------------------ Ledgers

function LedgerTable({ data }) {
  const navigate = useNavigate();
  const rows = [
    { id: "open", opening: true },
    ...data.rows,
    { id: "close", closing: true },
  ];
  return (
    <Table
      rows={rows}
      onRowClick={(r) => r.entryId && navigate(`/finance/journals/${r.entryId}`)}
      columns={[
        { key: "date", label: "Date", render: (r) => (r.opening ? idate(data.from) : r.closing ? idate(data.to) : idate(r.date)) },
        { key: "number", label: "Voucher", render: (r) => (r.opening ? <b>Opening balance</b> : r.closing ? <b>Closing balance</b> : r.number) },
        { key: "type", label: "Type", render: (r) => VOUCHER_LABEL[r.voucherType] || "" },
        { key: "ref", label: "Ref", render: (r) => r.refNumber || "" },
        { key: "particulars", label: "Particulars", render: (r) => <span className="inline-block max-w-[300px] truncate align-middle">{r.opening || r.closing ? "" : [data.account ? r.party?.name : r.account?.name, r.narration].filter(Boolean).join(" · ")}</span> },
        { key: "debit", label: "Debit", render: (r) => (r.closing ? <b>{inr(data.totals.debit)}</b> : r.opening ? "" : amt(r.debit)) },
        { key: "credit", label: "Credit", render: (r) => (r.closing ? <b>{inr(data.totals.credit)}</b> : r.opening ? "" : amt(r.credit)) },
        { key: "balance", label: "Balance", render: (r) => <b>{drcr(r.opening ? data.opening : r.closing ? data.closing : r.balance)}</b> },
      ]}
    />
  );
}

export function LedgerPage({ mode = "account" }) {
  const [params, setParams] = useSearchParams();
  const accounts = useAccounts(mode === "cashbank" ? "kind=cashbank" : "");
  const { bundle } = useBundle();
  const parties = partyOptions(bundle);
  const [p, setP] = usePeriod();
  const key = mode === "party" ? "partyId" : "accountId";
  const options = mode === "party" ? parties : accounts;
  const selected = params.get(key) || options[0]?.id || "";
  const qs = selected ? new URLSearchParams({ [key]: selected, from: p.from, to: p.to }).toString() : null;
  const { data, error } = useLoad(qs ? `/finance/ledger?${qs}` : null);
  const titles = {
    account: ["General ledger", "Running balance of any account."],
    cashbank: ["Cash & bank book", "Receipts and payments through each cash and bank account."],
    party: ["Party ledger", "Statement of account for a customer or supplier."],
  };
  return (
    <div>
      <PageHeader title={titles[mode][0]} subtitle={titles[mode][1]} />
      <ErrorText error={error} />
      <Range from={p.from} to={p.to} onChange={setP}>
        <Field label={mode === "party" ? "Party" : "Account"}>
          <select value={selected} onChange={(e) => setParams({ [key]: e.target.value })}>
            {options.map((o) => <option key={o.id} value={o.id}>{o.code ? `${o.code} · ` : ""}{o.name}</option>)}
          </select>
        </Field>
      </Range>
      {data && (
        <>
          <div className="flex flex-wrap gap-2 mb-3">
            <span className="crumb-chip">Opening {drcr(data.opening)}</span>
            <span className="crumb-chip">Debits {inr(data.totals.debit)}</span>
            <span className="crumb-chip">Credits {inr(data.totals.credit)}</span>
            <span className="crumb-chip font-bold">Closing {drcr(data.closing)}</span>
          </div>
          <LedgerTable data={data} />
        </>
      )}
    </div>
  );
}

export const CashBankBookPage = () => <LedgerPage mode="cashbank" />;
export const PartyLedgerPage = () => <LedgerPage mode="party" />;

export function DayBookPage() {
  const [p, setP] = useState({ from: localToday(), to: localToday() });
  const { data, error } = useLoad(`/finance/day-book?from=${p.from}&to=${p.to}`);
  return (
    <div>
      <PageHeader title="Day book" subtitle="Every voucher in date order with its debit and credit lines." />
      <ErrorText error={error} />
      <Range from={p.from} to={p.to} onChange={(n) => setP((c) => ({ ...c, ...n }))} />
      {data?.entries?.length === 0 && <div className="page-sub">No vouchers in this period.</div>}
      <div className="space-y-3">
        {(data?.entries || []).map((e) => (
          <Card key={e.id} className="!p-4">
            <div className="flex flex-wrap justify-between gap-2 mb-2 text-[var(--card-ink)]">
              <Link to={`/finance/journals/${e.id}`} className="font-bold">{e.number}</Link>
              <span className="text-sm">{idate(e.date)} · {VOUCHER_LABEL[e.voucherType] || e.voucherType}{e.refNumber ? ` · ${e.refNumber}` : ""}</span>
            </div>
            {e.narration && <div className="text-xs mb-2 text-[var(--card-muted)]">{e.narration}</div>}
            {e.lines.map((l) => (
              <div key={l.id} className="grid grid-cols-12 text-sm py-1 border-t border-slate-900/8 text-[var(--card-ink)]">
                <span className={`col-span-6 ${Number(l.credit) ? "pl-6" : ""}`}>{Number(l.credit) ? "To " : ""}{l.account.name}{l.party ? ` · ${l.party.name}` : ""}</span>
                <span className="col-span-3 text-right">{amt(l.debit)}</span>
                <span className="col-span-3 text-right">{amt(l.credit)}</span>
              </div>
            ))}
          </Card>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Statements

export function TrialBalancePage() {
  const navigate = useNavigate();
  const [p, setP] = usePeriod();
  const { data, error } = useLoad(`/finance/trial-balance?from=${p.from}&to=${p.to}`);
  return (
    <div>
      <PageHeader title="Trial balance" subtitle="Opening, period movement and closing balance of every account." />
      <ErrorText error={error} />
      <Range from={p.from} to={p.to} onChange={setP} />
      {data && (
        <>
          <div className="mb-3">
            <span className={`status-pill ${data.balanced ? "bg-emerald-500/12 text-emerald-800" : "bg-red-500/12 text-red-700"}`}><i />{data.balanced ? "Balanced" : "Out of balance"}</span>
          </div>
          <Table
            rows={[...data.rows, { id: "t", total: true }]}
            onRowClick={(r) => !r.total && navigate(`/finance/ledger?accountId=${r.id}`)}
            columns={[
              { key: "code", label: "Code", render: (r) => r.total ? "" : r.code },
              { key: "name", label: "Account", render: (r) => r.total ? <b>Total</b> : r.name },
              { key: "group", label: "Group", render: (r) => r.total ? "" : r.group },
              { key: "opening", label: "Opening", render: (r) => r.total ? "" : drcr(r.opening) },
              { key: "debit", label: "Debit", render: (r) => r.total ? <b>{inr(data.totals.debit)}</b> : amt(r.debit) },
              { key: "credit", label: "Credit", render: (r) => r.total ? <b>{inr(data.totals.credit)}</b> : amt(r.credit) },
              { key: "cd", label: "Closing Dr", render: (r) => r.total ? <b>{inr(data.totals.closingDebit)}</b> : amt(r.closingDebit) },
              { key: "cc", label: "Closing Cr", render: (r) => r.total ? <b>{inr(data.totals.closingCredit)}</b> : amt(r.closingCredit) },
            ]}
          />
        </>
      )}
    </div>
  );
}

function GroupBlock({ groups }) {
  return groups.map((g) => (
    <div key={g.group} className="mb-2">
      <div className="flex justify-between text-sm font-semibold py-1.5 text-[var(--card-ink)]"><span>{g.group}</span><span>{inr(g.total)}</span></div>
      {g.accounts.map((a) => (
        <Link key={a.id} to={`/finance/ledger?accountId=${a.id}`} className="flex justify-between text-xs py-1 pl-4 text-[var(--card-muted)] hover:underline">
          <span>{a.name}</span><span>{inr(a.amount)}</span>
        </Link>
      ))}
    </div>
  ));
}

export function ProfitLossPage() {
  const [p, setP] = usePeriod();
  const [sp, setSp] = useSearchParams();
  const { bundle } = useBundle();
  const branchId = sp.get("branchId") || "";
  const costCentreId = sp.get("costCentreId") || "";
  const dim = (k, v) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n); };
  const { data, error } = useLoad(`/finance/profit-loss?from=${p.from}&to=${p.to}${branchId ? `&branchId=${branchId}` : ""}${costCentreId ? `&costCentreId=${costCentreId}` : ""}`);
  return (
    <div>
      <PageHeader title={`Profit & loss${data?.filter ? ` · ${data.filter}` : ""}`} subtitle="Trading account (gross profit) followed by indirect incomes and expenses (net profit)." actions={<Link className="pill" to="/finance/reports/branch-pl">Compare branches</Link>} />
      <ErrorText error={error} />
      <Range from={p.from} to={p.to} onChange={setP}>
        <Field label="Branch">
          <select value={branchId} onChange={(e) => dim("branchId", e.target.value)}>
            <option value="">All branches</option>
            {(bundle.branches || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            <option value="none">Not assigned</option>
          </select>
        </Field>
        <Field label="Cost centre">
          <select value={costCentreId} onChange={(e) => dim("costCentreId", e.target.value)}>
            <option value="">All</option>
            {(bundle.costCentres || []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
            <option value="none">Untagged</option>
          </select>
        </Field>
      </Range>
      {data && !data.stockIncluded && <div className="crumb-chip mb-3">Cost-centre view: stock is held by warehouse, so opening / closing stock is not included.</div>}
      {data && (
        <div className="grid lg:grid-cols-2 gap-4">
          <Card>
            <h2 className="font-bold mb-3 text-[var(--card-ink)]">Trading account</h2>
            <SumRow label="Opening stock" value={inr(data.trading.openingStock)} />
            <GroupBlock groups={data.trading.expense} />
            <div className="h-3" />
            <GroupBlock groups={data.trading.income} />
            <SumRow label="Closing stock (at FIFO / average cost)" value={inr(data.trading.closingStock)} />
            <SumRow label={data.totals.grossProfit >= 0 ? "Gross profit" : "Gross loss"} value={inr(Math.abs(data.totals.grossProfit))} strong />
          </Card>
          <Card>
            <h2 className="font-bold mb-3 text-[var(--card-ink)]">Profit & loss account</h2>
            <SumRow label="Gross profit b/f" value={inr(data.totals.grossProfit)} />
            <div className="text-xs uppercase tracking-wide font-bold mt-3 mb-1 text-[var(--card-muted)]">Indirect incomes</div>
            <GroupBlock groups={data.indirect.income} />
            <div className="text-xs uppercase tracking-wide font-bold mt-3 mb-1 text-[var(--card-muted)]">Indirect expenses</div>
            <GroupBlock groups={data.indirect.expense} />
            <SumRow label={data.totals.netProfit >= 0 ? "Net profit" : "Net loss"} value={inr(Math.abs(data.totals.netProfit))} strong />
          </Card>
        </div>
      )}
    </div>
  );
}

export function BalanceSheetPage() {
  const [asOf, setAsOf] = useState(localToday());
  const { data, error } = useLoad(`/finance/balance-sheet?asOf=${asOf}`);
  return (
    <div>
      <PageHeader title="Balance sheet" subtitle="Assets against liabilities and capital. Profit to date is carried into capital." />
      <ErrorText error={error} />
      <Range asOf={asOf} onChange={(n) => setAsOf(n.asOf)} />
      {data && (
        <>
          {Math.abs(data.totals.difference) >= 0.01 && <ErrorText error={`Difference of ${inr(data.totals.difference)} — check opening balances.`} />}
          <div className="grid lg:grid-cols-2 gap-4">
            <Card>
              <h2 className="font-bold mb-3 text-[var(--card-ink)]">Liabilities & capital</h2>
              <GroupBlock groups={data.equity} />
              <SumRow label="Profit & loss account" value={inr(data.profit)} />
              <div className="h-3" />
              <GroupBlock groups={data.liabilities} />
              <SumRow label="Total" value={inr(data.totals.liabilitiesAndEquity)} strong />
            </Card>
            <Card>
              <h2 className="font-bold mb-3 text-[var(--card-ink)]">Assets</h2>
              <GroupBlock groups={data.assets} />
              <SumRow label="Closing stock" value={inr(data.closingStock)} />
              <SumRow label="Total" value={inr(data.totals.assets)} strong />
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

export function AgingPage() {
  const { kind = "receivable" } = useParams();
  const [asOf, setAsOf] = useState(localToday());
  const [detail, setDetail] = useState(false);
  const { data, error } = useLoad(`/finance/aging/${kind}?asOf=${asOf}`);
  const isRec = kind === "receivable";
  const buckets = [["notDue", "Not due"], ["d0_30", "1–30 days"], ["d31_60", "31–60"], ["d61_90", "61–90"], ["d90plus", "90+"]];
  return (
    <div>
      <PageHeader
        title={isRec ? "Receivables aging" : "Payables aging"}
        subtitle="Outstanding invoices by days past due (due date = invoice date + party credit days)."
        actions={<>
          <Link to="/finance/aging/receivable" className={`pill ${isRec ? "pill-dark" : ""}`}>Receivables</Link>
          <Link to="/finance/aging/payable" className={`pill ${!isRec ? "pill-dark" : ""}`}>Payables</Link>
        </>}
      />
      <ErrorText error={error} />
      <Range asOf={asOf} onChange={(n) => setAsOf(n.asOf)}>
        <Field label="View">
          <select value={detail ? "1" : "0"} onChange={(e) => setDetail(e.target.value === "1")}><option value="0">By party</option><option value="1">By invoice</option></select>
        </Field>
      </Range>
      {data && !detail && (
        <Table
          rows={[...data.parties.map((p) => ({ ...p, id: p.party.id })), { id: "t", total: true, ...data.totals }]}
          columns={[
            { key: "party", label: isRec ? "Customer" : "Supplier", render: (r) => r.total ? <b>Total</b> : <Link to={`/finance/party-ledger?partyId=${r.party.id}`}>{r.party.name}</Link> },
            { key: "invoices", label: "Invoices", render: (r) => r.total ? "" : r.invoices },
            ...buckets.map(([k, label]) => ({ key: k, label, render: (r) => r.total ? <b>{amt(r[k])}</b> : amt(r[k]) })),
            { key: "total", label: "Total", render: (r) => <b>{inr(r.total)}</b> },
          ]}
        />
      )}
      {data && detail && (
        <Table
          rows={data.invoices}
          columns={[
            { key: "number", label: "Invoice", render: (r) => <Link to={`${isRec ? "/sales" : "/purchase"}/invoices/${r.id}`}>{r.number}</Link> },
            { key: "party", label: "Party", render: (r) => r.party.name },
            { key: "date", label: "Date", render: (r) => idate(r.date) },
            { key: "due", label: "Due", render: (r) => idate(r.dueDate) },
            { key: "grandTotal", label: "Amount", render: (r) => inr(r.grandTotal) },
            { key: "paid", label: "Paid", render: (r) => amt(r.paid) },
            { key: "outstanding", label: "Outstanding", render: (r) => <b>{inr(r.outstanding)}</b> },
            { key: "overdueDays", label: "Overdue", render: (r) => (r.overdueDays ? `${r.overdueDays} d` : "—") },
          ]}
        />
      )}
    </div>
  );
}

export function GstSummaryPage() {
  const [p, setP] = useState(() => {
    const d = new Date();
    return { from: localToday(new Date(d.getFullYear(), d.getMonth(), 1)), to: localToday() };
  });
  const { data, error } = useLoad(`/finance/gst-summary?from=${p.from}&to=${p.to}`);
  const rateCols = [
    { key: "rate", label: "Rate", render: (r) => (r.rate === "Total" ? <b>Total</b> : `${r.rate}%`) },
    { key: "taxable", label: "Taxable value", render: (r) => inr(r.taxable) },
    { key: "igst", label: "IGST", render: (r) => amt(r.igst) },
    { key: "cgst", label: "CGST", render: (r) => amt(r.cgst) },
    { key: "sgst", label: "SGST", render: (r) => amt(r.sgst) },
    { key: "tax", label: "Total tax", render: (r) => <b>{inr(r.tax)}</b> },
  ];
  const withTotal = (s) => [...s.rows.map((r) => ({ ...r, id: r.rate })), { id: "t", rate: "Total", ...s.total }];
  return (
    <div>
      <PageHeader title="GST summary" subtitle="GSTR-3B style: outward tax, input tax credit, statutory set-off and net cash payable. Returns are netted. Not a filing." />
      <ErrorText error={error} />
      <Range from={p.from} to={p.to} onChange={(n) => setP((c) => ({ ...c, ...n }))} />
      {data && (
        <div className="space-y-5">
          <div><h2 className="font-bold mb-2">Outward supplies (sales − credit notes)</h2><Table rows={withTotal(data.outward)} columns={rateCols} /></div>
          <div><h2 className="font-bold mb-2">Inward supplies — ITC (purchases − debit notes)</h2><Table rows={withTotal(data.inward)} columns={rateCols} /></div>
          <div className="grid lg:grid-cols-2 gap-4">
            <Card>
              <h2 className="font-bold mb-3 text-[var(--card-ink)]">ITC set-off</h2>
              {data.setoff.length === 0 && <div className="text-sm text-[var(--card-muted)]">No credit used.</div>}
              {data.setoff.map((s, i) => <SumRow key={i} label={`${s.credit} credit → ${s.against} liability`} value={inr(s.amount)} />)}
            </Card>
            <Card>
              <h2 className="font-bold mb-3 text-[var(--card-ink)]">Net position</h2>
              <SumRow label="IGST payable in cash" value={inr(data.payable.igst)} />
              <SumRow label="CGST payable in cash" value={inr(data.payable.cgst)} />
              <SumRow label="SGST payable in cash" value={inr(data.payable.sgst)} />
              <SumRow label="Total payable" value={inr(data.payable.total)} strong />
              <SumRow label="ITC carried forward" value={inr(data.carryForward.total)} />
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Bank reconciliation

export function BankReconciliationPage() {
  const accounts = useAccounts("kind=cashbank").filter((a) => a.isBank);
  const [accountId, setAccountId] = useState("");
  const [asOf, setAsOf] = useState(localToday());
  const selected = accountId || accounts[0]?.id;
  const { data, error, reload, setError } = useLoad(selected ? `/finance/bank-reconciliation/${selected}?asOf=${asOf}` : null);
  const [dates, setDates] = useState({});
  async function clear(lineId, date) {
    try {
      await api(`/finance/bank-reconciliation/lines/${lineId}`, { method: "POST", body: { clearedDate: date } });
      reload();
    } catch (e) { setError(e.message); }
  }
  return (
    <div>
      <PageHeader title="Bank reconciliation" subtitle="Tick entries as they appear on the bank statement. The remaining items explain the gap between books and bank." />
      <ErrorText error={error} />
      <Range asOf={asOf} onChange={(n) => setAsOf(n.asOf)}>
        <Field label="Bank account">
          <select value={selected || ""} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
      </Range>
      {data && (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
            <Stat label="Balance as per books" raw={drcr(data.bookBalance)} tone="stat-1" />
            <Stat label="Deposits not yet in bank" value={data.unclearedDeposits} tone="stat-2" />
            <Stat label="Payments not yet cleared" value={data.unclearedPayments} tone="stat-3" />
            <Stat label="Expected bank statement balance" raw={drcr(data.bankBalance)} tone="stat-4" />
          </div>
          <Table
            rows={data.lines}
            columns={[
              { key: "date", label: "Date", render: (r) => idate(r.date) },
              { key: "number", label: "Voucher", render: (r) => r.number },
              { key: "ref", label: "Ref", render: (r) => r.refNumber || "" },
              { key: "narration", label: "Particulars", render: (r) => <span className="inline-block max-w-[280px] truncate align-middle">{[r.party, r.narration].filter(Boolean).join(" · ")}</span> },
              { key: "debit", label: "Deposit", render: (r) => amt(r.debit) },
              { key: "credit", label: "Withdrawal", render: (r) => amt(r.credit) },
              {
                key: "clear", label: "Bank date", render: (r) => (
                  <div className="flex gap-2 items-center">
                    <input type="date" className="!w-auto !py-1" value={dates[r.id] || asOf} onChange={(e) => setDates({ ...dates, [r.id]: e.target.value })} />
                    <Button className="!py-1" onClick={() => clear(r.id, dates[r.id] || asOf)}>Clear</Button>
                  </div>
                ),
              },
            ]}
          />
        </>
      )}
    </div>
  );
}
