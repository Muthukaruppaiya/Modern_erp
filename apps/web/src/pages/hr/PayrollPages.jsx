import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { localToday } from "@erp/shared";
import { api } from "../../services/api/client.js";
import { confirmDialog, toast } from "../../components/Feedback.jsx";
import { PageLoader } from "../../components/Loading.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { Button, Card, ErrorText, Field, PageHeader, Status, Table, inr } from "../../components/ui.jsx";
import { MONTHS, useHr } from "./HrPages.jsx";
import { RegisterGrid, monthOptions, registerCsv } from "./HrTimePages.jsx";

const n = (v) => Number(v || 0);
const label = (r) => `${MONTHS[r.month - 1]} ${r.year}`;

function downloadCsv(name, head, rows) {
  const lines = rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" }));
  a.download = name;
  a.click();
}

/** 123456.5 → "One Lakh Twenty Three Thousand Four Hundred Fifty Six Rupees and Fifty Paise Only" */
export function rupeesInWords(amount) {
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (x) => (x < 20 ? ones[x] : `${tens[Math.floor(x / 10)]}${x % 10 ? ` ${ones[x % 10]}` : ""}`);
  const three = (x) => [x >= 100 ? `${ones[Math.floor(x / 100)]} Hundred` : "", two(x % 100)].filter(Boolean).join(" ");
  const words = (x) => {
    if (!x) return "Zero";
    const parts = [];
    const crore = Math.floor(x / 10000000); x %= 10000000;
    const lakh = Math.floor(x / 100000); x %= 100000;
    const thousand = Math.floor(x / 1000); x %= 1000;
    if (crore) parts.push(`${words(crore)} Crore`);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (x) parts.push(three(x));
    return parts.join(" ");
  };
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  return `${words(rupees)} Rupees${paise ? ` and ${two(paise)} Paise` : ""} Only`;
}

// ------------------------------------------------------------------ Runs list

export function PayrollRunsPage() {
  const navigate = useNavigate();
  const { data, error } = useHr("/hr/payroll");
  const opts = monthOptions(12);
  const [sel, setSel] = useState(1); // previous month by default
  const [busy, setBusy] = useState(false);
  async function create() {
    const { year, month } = opts[sel];
    setBusy(true);
    try {
      const r = await api("/hr/payroll", { method: "POST", body: { year, month }, silent: true });
      navigate(`/hr/payroll/${r.data.id}`);
    } catch (e) {
      toast.error(e.message);
    } finally { setBusy(false); }
  }
  return (
    <div>
      <PageHeader title="Payroll" subtitle="Monthly salary from attendance: paid days, loss of pay, overtime, PF, ESI, professional tax and TDS." />
      <ErrorText error={error} />
      <div className="glass-card p-4 mb-5 flex flex-wrap items-end gap-3">
        <Field label="Run payroll for">
          <select value={sel} onChange={(e) => setSel(Number(e.target.value))}>{opts.map((o, i) => <option key={o.label} value={i}>{o.label}</option>)}</select>
        </Field>
        <Button disabled={busy} onClick={create}>{busy ? "Calculating…" : "Calculate payroll"}</Button>
        <span className="text-xs text-[var(--card-muted)] pb-2">Mark attendance and approve leave for the month first. Working days not marked are paid as present.</span>
      </div>
      {!data ? <PageLoader /> : (
        <Table
          rows={data}
          onRowClick={(r) => navigate(`/hr/payroll/${r.id}`)}
          columns={[
            { key: "month", label: "Month", render: (r) => <b>{label(r)}</b> },
            { key: "emps", label: "Employees", render: (r) => r._count.lines },
            { key: "gross", label: "Gross", render: (r) => inr(r.gross) },
            { key: "deductions", label: "Deductions", render: (r) => inr(r.deductions) },
            { key: "net", label: "Net pay", render: (r) => <b>{inr(r.net)}</b> },
            { key: "employerCost", label: "Cost to company", render: (r) => inr(r.employerCost) },
            { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
          ]}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Run detail

function MoneyInput({ value, disabled, onSave }) {
  const [v, setV] = useState(String(n(value)));
  useEffect(() => setV(String(n(value))), [value]);
  return (
    <input type="number" min="0" step="1" className="!w-[76px] !py-1 !px-2 !text-right" disabled={disabled} value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => Number(v) !== n(value) && onSave(Number(v || 0))}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
  );
}

export function PayrollRunPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: run, error, setError, reload } = useHr(`/hr/payroll/${id}`);
  const [pay, setPay] = useState(null);
  const [banks, setBanks] = useState([]);
  useEffect(() => { api("/finance/accounts?kind=cashbank&active=1").then((r) => setBanks(r.data)).catch(() => setBanks([])); }, []);
  if (error && !run) return <ErrorText error={error} />;
  if (!run) return <PageLoader label="Loading payroll…" />;
  const draft = run.status === "DRAFT";
  const unmarked = run.lines.reduce((s, l) => s + l.unmarkedDays, 0);
  const sum = (k) => run.lines.reduce((s, l) => s + n(l[k]), 0);

  async function step(path, opts) {
    if (opts && !(await confirmDialog(opts))) return;
    try { await api(`/hr/payroll/${id}/${path}`, { method: "POST" }); reload(); } catch (e) { setError(e.message); }
  }
  async function editLine(line, patch) {
    try { await api(`/hr/payroll/${id}/lines/${line.id}`, { method: "PUT", body: patch, silent: true }); reload(); } catch (e) { setError(e.message); }
  }
  async function doPay(e) {
    e.preventDefault();
    if (!(await confirmDialog({ title: `Pay ${inr(run.net)} net salary for ${label(run)}?`, message: "A payment voucher is posted from the selected account.", confirmText: "Record payment" }))) return;
    try { await api(`/hr/payroll/${id}/pay`, { method: "POST", body: pay }); setPay(null); reload(); } catch (err) { setError(err.message); }
  }
  function bankFile() {
    downloadCsv(`salary-transfer-${run.year}-${String(run.month).padStart(2, "0")}.csv`,
      ["Employee code", "Name", "Payment mode", "Account number", "IFSC", "Net pay"],
      run.lines.map((l) => [l.employee.code, l.employee.name, l.employee.paymentMode, l.employee.bankAccount, l.employee.ifsc, n(l.net).toFixed(2)]));
  }
  function registerFile() {
    downloadCsv(`payroll-register-${run.year}-${String(run.month).padStart(2, "0")}.csv`,
      ["Code", "Name", "Department", "Paid days", "LOP", "Basic", "HRA", "Conveyance", "Special", "Other", "OT", "Bonus", "Gross", "PF", "ESI", "PT", "TDS", "Advance", "Other ded.", "Total ded.", "Net", "PF employer", "ESI employer"],
      run.lines.map((l) => [l.employee.code, l.employee.name, l.employee.department, n(l.paidDays), n(l.lopDays), n(l.basic), n(l.hra), n(l.conveyance), n(l.special), n(l.otherAllowance), n(l.overtime), n(l.bonus), n(l.gross), n(l.pfEmployee), n(l.esiEmployee), n(l.pt), n(l.tds), n(l.advance), n(l.otherDeduction), n(l.totalDeductions), n(l.net), n(l.pfEmployer), n(l.esiEmployer)]));
  }

  return (
    <div>
      <PageHeader
        title={`Payroll — ${label(run)}`}
        subtitle={`${run.lines.length} employee(s)`}
        actions={<>
          {draft && <Button variant="glass" onClick={() => step("recalculate")}>Recalculate</Button>}
          {draft && <Button onClick={() => step("finalize", { title: `Finalise payroll for ${label(run)}?`, message: "Attendance for the month is locked and the salary journal (salaries, PF, ESI, PT, TDS payable) is posted to the books.", confirmText: "Finalise" })}>Finalise</Button>}
          {run.status === "FINALIZED" && <Button onClick={() => setPay({ date: localToday(), accountId: banks.find((b) => b.isBank)?.id || banks[0]?.id || null })}>Pay salaries</Button>}
          {run.status !== "DRAFT" && <Button variant="glass" onClick={() => step("reopen", { title: run.status === "PAID" ? "Undo the salary payment?" : "Reopen payroll as draft?", message: run.status === "PAID" ? "The payment voucher is reversed; the payroll goes back to finalised." : "The salary journal is reversed and attendance is unlocked.", tone: "warning", confirmText: "Reopen" })}>{run.status === "PAID" ? "Undo payment" : "Reopen"}</Button>}
          {draft && <Button variant="danger" onClick={async () => {
            if (!(await confirmDialog({ title: `Delete draft payroll for ${label(run)}?`, tone: "danger", confirmText: "Delete" }))) return;
            try { await api(`/hr/payroll/${id}`, { method: "DELETE" }); navigate("/hr/payroll"); } catch (e) { setError(e.message); }
          }}>Delete</Button>}
          <Button variant="glass" onClick={registerFile}>Register CSV</Button>
          <Button variant="glass" onClick={bankFile}>Bank transfer file</Button>
        </>}
      />
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2 mb-4">
        <Status value={run.status} />
        <span className="crumb-chip">Gross {inr(run.gross)}</span>
        <span className="crumb-chip">Deductions {inr(run.deductions)}</span>
        <span className="crumb-chip font-bold">Net pay {inr(run.net)}</span>
        <span className="crumb-chip">Cost to company {inr(run.employerCost)}</span>
        {run.journalId && <Link to={`/finance/journals/${run.journalId}`} className="crumb-chip">Salary journal</Link>}
        {run.paymentJournalId && <Link to={`/finance/journals/${run.paymentJournalId}`} className="crumb-chip">Payment voucher</Link>}
      </div>
      {draft && unmarked > 0 && (
        <div className="glass-card p-3 mb-4 text-sm text-amber-800">
          {unmarked} working day(s) have no attendance and are paid as present. <Link to="/hr/attendance/register" className="underline">Check the register</Link>, then Recalculate.
        </div>
      )}
      {pay && (
        <form onSubmit={doPay} className="glass-card p-4 mb-4 flex flex-wrap items-end gap-3">
          <Field label="Payment date"><input type="date" required value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></Field>
          <Field label="Paid from">
            <select value={pay.accountId || ""} onChange={(e) => setPay({ ...pay, accountId: e.target.value || null })}>
              {banks.length === 0 && <option value="">Default bank account</option>}
              {banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
          <Button type="submit">Record payment of {inr(run.net)}</Button>
          <Button type="button" variant="glass" onClick={() => setPay(null)}>Cancel</Button>
        </form>
      )}
      <div className="glass-card overflow-auto">
        <table className="data-table payroll-table text-[13px] min-w-full">
          <thead>
            <tr>
              <th className="text-left sticky-left">Employee</th><th>Paid days</th><th>LOP</th><th className="text-right">Earned</th><th className="text-right">OT</th>
              <th className="text-right">Bonus</th><th className="text-right">Gross</th><th className="text-right">PF</th><th className="text-right">ESI</th>
              <th className="text-right">PT</th><th className="text-right">TDS</th><th className="text-right">Advance</th><th className="text-right">Other ded.</th>
              <th className="text-right sticky-right">Net pay</th><th />
            </tr>
          </thead>
          <tbody>
            {run.lines.map((l) => (
              <tr key={l.id}>
                <td className="whitespace-nowrap sticky-left">
                  <Link to={`/hr/employees/${l.employeeId}`} className="font-semibold">{l.employee.name}</Link>
                  <div className="text-xs opacity-60">{l.employee.code}{l.unmarkedDays ? <span className="text-amber-600"> · {l.unmarkedDays} unmarked</span> : ""}</div>
                </td>
                <td className="text-center">{n(l.paidDays)}/{l.daysInMonth}</td>
                <td className={`text-center ${n(l.lopDays) ? "text-red-600 font-bold" : ""}`}>{n(l.lopDays)}</td>
                <td className="text-right">{inr(n(l.basic) + n(l.hra) + n(l.conveyance) + n(l.special) + n(l.otherAllowance))}</td>
                <td className="text-right">{n(l.overtime) ? inr(l.overtime) : "—"}</td>
                <td className="text-right"><MoneyInput value={l.bonus} disabled={!draft} onSave={(v) => editLine(l, { bonus: v })} /></td>
                <td className="text-right font-semibold">{inr(l.gross)}</td>
                <td className="text-right">{inr(l.pfEmployee)}</td>
                <td className="text-right">{inr(l.esiEmployee)}</td>
                <td className="text-right">{inr(l.pt)}</td>
                <td className="text-right"><MoneyInput value={l.tds} disabled={!draft} onSave={(v) => editLine(l, { tds: v })} /></td>
                <td className="text-right"><MoneyInput value={l.advance} disabled={!draft} onSave={(v) => editLine(l, { advance: v })} /></td>
                <td className="text-right"><MoneyInput value={l.otherDeduction} disabled={!draft} onSave={(v) => editLine(l, { otherDeduction: v })} /></td>
                <td className={`text-right font-bold sticky-right ${n(l.net) < 0 ? "text-red-600" : ""}`}>{inr(l.net)}</td>
                <td><Link to={`/hr/payroll/${id}/payslip/${l.employeeId}`} className="text-xs underline">Payslip</Link></td>
              </tr>
            ))}
            <tr className="font-bold">
              <td className="sticky-left">Total</td><td /><td className="text-center">{sum("lopDays")}</td>
              <td className="text-right">{inr(sum("basic") + sum("hra") + sum("conveyance") + sum("special") + sum("otherAllowance"))}</td>
              <td className="text-right">{inr(sum("overtime"))}</td><td className="text-right">{inr(sum("bonus"))}</td><td className="text-right">{inr(sum("gross"))}</td>
              <td className="text-right">{inr(sum("pfEmployee"))}</td><td className="text-right">{inr(sum("esiEmployee"))}</td><td className="text-right">{inr(sum("pt"))}</td>
              <td className="text-right">{inr(sum("tds"))}</td><td className="text-right">{inr(sum("advance"))}</td><td className="text-right">{inr(sum("otherDeduction"))}</td>
              <td className="text-right sticky-right">{inr(sum("net"))}</td><td />
            </tr>
          </tbody>
        </table>
      </div>
      <div className="text-xs text-[var(--card-muted)] mt-3">
        Bonus, TDS, advance recovery and other deductions can be edited while the payroll is a draft. Employer cost adds PF {inr(sum("pfEmployer"))} and ESI {inr(sum("esiEmployer"))}.
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Payslip

export function PayslipPage() {
  const { id, employeeId } = useParams();
  const { data, error } = useHr(`/hr/payroll/${id}/payslip/${employeeId}`);
  const { company: authCompany } = useAuth();
  if (error) return <ErrorText error={error} />;
  if (!data) return <PageLoader label="Loading payslip…" />;
  const { run, line: l, company, balances } = data;
  const e = l.employee;
  const earnings = [["Basic + DA", l.basic], ["HRA", l.hra], ["Conveyance", l.conveyance], ["Special allowance", l.special], ["Other allowance", l.otherAllowance], ["Overtime", l.overtime], ["Bonus", l.bonus]].filter(([, v]) => n(v));
  const deductions = [["Provident fund", l.pfEmployee], ["ESI", l.esiEmployee], ["Professional tax", l.pt], ["TDS", l.tds], ["Advance recovery", l.advance], ["Other deductions", l.otherDeduction]].filter(([, v]) => n(v));
  const rows = Math.max(earnings.length, deductions.length);
  const Row = ({ k, v }) => <tr><td className="py-1 pr-4 text-slate-500 whitespace-nowrap">{k}</td><td className="py-1 font-semibold">{v || "—"}</td></tr>;
  return (
    <div>
      <div className="flex gap-2 mb-4 print:hidden">
        <Button onClick={() => window.print()}>Print / Save as PDF</Button>
        <Link to={`/hr/payroll/${id}`} className="pill">Back to payroll</Link>
      </div>
      <div className="bg-white text-slate-900 rounded-2xl p-8 max-w-3xl mx-auto shadow print:shadow-none print:p-0">
        <div className="flex justify-between border-b pb-3 mb-4">
          <div>
            <div className="text-xl font-bold">{company.tradeName || company.legalName || authCompany?.legalName}</div>
            <div className="text-xs text-slate-500">{[company.address, company.city, company.pincode].filter(Boolean).join(", ")}</div>
          </div>
          <div className="text-right">
            <div className="text-sm uppercase tracking-widest font-bold">Payslip</div>
            <div className="text-sm">{label(run)}</div>
            {run.status === "DRAFT" && <div className="text-xs text-amber-600 font-bold">DRAFT</div>}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-6 text-sm">
          <table><tbody>
            <Row k="Employee" v={e.name} /><Row k="Code" v={e.code} /><Row k="Designation" v={e.designation} /><Row k="Department" v={e.department} />
          </tbody></table>
          <table><tbody>
            <Row k="PAN" v={e.pan} /><Row k="UAN" v={e.uan} /><Row k="ESIC" v={e.esicNo} />
            <Row k="Bank A/c" v={e.bankAccount ? `•••• ${e.bankAccount.slice(-4)}` : e.paymentMode} />
          </tbody></table>
        </div>
        <div className="grid grid-cols-4 gap-2 text-center text-xs my-4">
          {[["Days in month", l.daysInMonth], ["Paid days", n(l.paidDays)], ["Loss of pay", n(l.lopDays)], ["Overtime hours", n(l.otHours)]].map(([k, v]) => (
            <div key={k} className="border rounded-lg py-2"><div className="text-slate-500">{k}</div><div className="font-bold text-base">{v}</div></div>
          ))}
        </div>
        <table className="w-full text-sm border">
          <thead className="bg-slate-100"><tr><th className="text-left p-2">Earnings</th><th className="text-right p-2">₹</th><th className="text-left p-2 border-l">Deductions</th><th className="text-right p-2">₹</th></tr></thead>
          <tbody>
            {Array.from({ length: rows }, (_, i) => (
              <tr key={i} className="border-t">
                <td className="p-2">{earnings[i]?.[0] || ""}</td><td className="p-2 text-right">{earnings[i] ? inr(earnings[i][1]) : ""}</td>
                <td className="p-2 border-l">{deductions[i]?.[0] || ""}</td><td className="p-2 text-right">{deductions[i] ? inr(deductions[i][1]) : ""}</td>
              </tr>
            ))}
            <tr className="border-t font-bold bg-slate-50">
              <td className="p-2">Gross earnings</td><td className="p-2 text-right">{inr(l.gross)}</td>
              <td className="p-2 border-l">Total deductions</td><td className="p-2 text-right">{inr(l.totalDeductions)}</td>
            </tr>
          </tbody>
        </table>
        <div className="mt-4 p-3 rounded-lg bg-slate-50 border flex justify-between items-center">
          <span className="font-bold">Net pay</span><span className="text-xl font-bold">{inr(l.net)}</span>
        </div>
        <div className="text-xs mt-1 text-slate-600">{rupeesInWords(n(l.net))}</div>
        {balances?.some((b) => b.balance != null) && (
          <div className="text-xs mt-4 text-slate-600">Leave balance: {balances.filter((b) => b.balance != null).map((b) => `${b.code} ${b.balance}`).join(" · ")}</div>
        )}
        {l.remarks && <div className="text-xs mt-1 text-slate-600">Note: {l.remarks}</div>}
        <div className="text-[10px] mt-10 text-slate-400 text-center">This is a computer-generated payslip and does not need a signature.</div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ HR reports

export function HrReportsPage() {
  const [tab, setTab] = useState("attendance");
  const opts = monthOptions(18);
  const [sel, setSel] = useState(1);
  const { year, month } = opts[sel];
  const att = useHr(tab === "attendance" ? `/hr/reports/attendance?year=${year}&month=${month}` : null, [tab]);
  const stat = useHr(tab === "statutory" ? `/hr/reports/statutory?year=${year}&month=${month}` : null, [tab]);
  const lb = useHr(tab === "leave" ? "/hr/reports/leave-balances" : null, [tab]);
  const hc = useHr(tab === "headcount" ? "/hr/reports/headcount" : null, [tab]);
  const tabs = [["attendance", "Attendance register"], ["statutory", "PF / ESI / PT / TDS"], ["leave", "Leave balances"], ["headcount", "Headcount"]];
  const s = stat.data;
  return (
    <div>
      <PageHeader title="HR reports" subtitle="Attendance register, statutory statements, leave balances and headcount." actions={<Button variant="glass" onClick={() => window.print()}>Print</Button>} />
      <div className="flex flex-wrap gap-2 mb-4 print:hidden">
        {tabs.map(([k, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={`pill ${tab === k ? "pill-dark" : "!bg-white/50 !text-[var(--card-ink)]"}`}>{l}</button>)}
        {["attendance", "statutory"].includes(tab) && (
          <select className="!w-auto ml-auto" value={sel} onChange={(e) => setSel(Number(e.target.value))}>{opts.map((o, i) => <option key={o.label} value={i}>{o.label}</option>)}</select>
        )}
      </div>

      {tab === "attendance" && (att.data ? <><div className="flex justify-end mb-2"><Button variant="glass" onClick={() => registerCsv(att.data)}>Export CSV</Button></div><RegisterGrid data={att.data} /></> : <PageLoader />)}

      {tab === "statutory" && (!stat.loaded ? <PageLoader /> : !s ? (
        <Card><div className="text-sm text-[var(--card-ink)]">No payroll for {opts[sel].label}. <Link to="/hr/payroll" className="underline">Run payroll</Link> first.</div></Card>
      ) : (
        <div className="space-y-5">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Card><div className="text-xs uppercase font-bold text-slate-500">PF to deposit</div><div className="text-xl font-bold">{inr(s.totals.pfTotal)}</div><div className="text-xs text-slate-500">EE {inr(s.totals.pfEmployee)} · EPS {inr(s.totals.eps)} · EPF ER {inr(s.totals.epfEmployer)}</div></Card>
            <Card><div className="text-xs uppercase font-bold text-slate-500">ESI to deposit</div><div className="text-xl font-bold">{inr(s.totals.esiTotal)}</div><div className="text-xs text-slate-500">EE {inr(s.totals.esiEmployee)} · ER {inr(s.totals.esiEmployer)}</div></Card>
            <Card><div className="text-xs uppercase font-bold text-slate-500">Professional tax</div><div className="text-xl font-bold">{inr(s.totals.pt)}</div></Card>
            <Card><div className="text-xs uppercase font-bold text-slate-500">TDS on salary</div><div className="text-xl font-bold">{inr(s.totals.tds)}</div></Card>
          </div>
          <div>
            <div className="flex justify-between items-center mb-2"><h2 className="font-bold">PF (ECR format)</h2>
              <Button variant="glass" onClick={() => downloadCsv(`pf-ecr-${year}-${month}.csv`, ["UAN", "Name", "Gross wages", "EPF wages", "EPS wages", "EDLI wages", "EE share", "EPS share", "ER EPF share", "NCP days", "Refund"], s.pf.map((r) => [r.uan, r.name, r.grossWages, r.epfWages, r.epsWages, r.epsWages, r.employeeShare, r.epsShare, r.epfEmployerShare, r.ncpDays, 0]))}>Export ECR CSV</Button></div>
            <Table rows={s.pf.map((r) => ({ ...r, id: r.employeeId }))} columns={[
              { key: "uan", label: "UAN", render: (r) => r.uan || <span className="text-red-600 text-xs">missing</span> }, { key: "name", label: "Name" },
              { key: "grossWages", label: "Gross", render: (r) => inr(r.grossWages) }, { key: "epfWages", label: "EPF wages", render: (r) => inr(r.epfWages) },
              { key: "employeeShare", label: "EE 12%", render: (r) => inr(r.employeeShare) }, { key: "epsShare", label: "EPS 8.33%", render: (r) => inr(r.epsShare) },
              { key: "epfEmployerShare", label: "EPF ER 3.67%", render: (r) => inr(r.epfEmployerShare) }, { key: "ncpDays", label: "NCP days" },
            ]} />
          </div>
          <div>
            <div className="flex justify-between items-center mb-2"><h2 className="font-bold">ESI</h2>
              <Button variant="glass" onClick={() => downloadCsv(`esi-${year}-${month}.csv`, ["IP number", "Name", "Days", "Wages", "EE 0.75%", "ER 3.25%"], s.esi.map((r) => [r.esicNo, r.name, r.days, r.wages, r.employeeShare, r.employerShare]))}>Export CSV</Button></div>
            <Table rows={s.esi.map((r) => ({ ...r, id: r.employeeId }))} columns={[
              { key: "esicNo", label: "IP number", render: (r) => r.esicNo || <span className="text-red-600 text-xs">missing</span> }, { key: "name", label: "Name" },
              { key: "days", label: "Days" }, { key: "wages", label: "Wages", render: (r) => inr(r.wages) },
              { key: "employeeShare", label: "EE 0.75%", render: (r) => inr(r.employeeShare) }, { key: "employerShare", label: "ER 3.25%", render: (r) => inr(r.employerShare) },
            ]} />
          </div>
          <div className="grid lg:grid-cols-2 gap-4">
            <div><h2 className="font-bold mb-2">Professional tax</h2><Table rows={s.pt.map((r) => ({ ...r, id: r.employeeId }))} columns={[{ key: "name", label: "Name" }, { key: "gross", label: "Gross", render: (r) => inr(r.gross) }, { key: "pt", label: "PT", render: (r) => inr(r.pt) }]} /></div>
            <div><h2 className="font-bold mb-2">TDS on salary (24Q)</h2><Table rows={s.tds.map((r) => ({ ...r, id: r.employeeId }))} columns={[{ key: "name", label: "Name" }, { key: "pan", label: "PAN", render: (r) => r.pan || <span className="text-red-600 text-xs">missing</span> }, { key: "gross", label: "Gross", render: (r) => inr(r.gross) }, { key: "tds", label: "TDS", render: (r) => inr(r.tds) }]} /></div>
          </div>
        </div>
      ))}

      {tab === "leave" && (!lb.data ? <PageLoader /> : (
        <>
          <div className="text-sm mb-2 text-[var(--card-ink)]">Financial year {lb.data.fy}</div>
          <Table
            rows={lb.data.rows.map((r) => ({ ...r, id: r.employeeId }))}
            columns={[
              { key: "name", label: "Employee", render: (r) => <Link to={`/hr/employees/${r.employeeId}`} className="font-semibold">{r.name}</Link> },
              { key: "department", label: "Dept", render: (r) => r.department || "—" },
              ...(lb.data.rows[0]?.balances || []).map((b, i) => ({
                key: b.code, label: b.code,
                render: (r) => { const x = r.balances[i]; return x.balance == null ? `${x.taken} taken` : <span><b>{x.balance}</b><span className="opacity-60"> / {x.quota}</span>{x.pending ? <span className="text-amber-600"> ({x.pending})</span> : ""}</span>; },
              })),
            ]}
          />
        </>
      ))}

      {tab === "headcount" && (!hc.data ? <PageLoader /> : (
        <div className="grid lg:grid-cols-3 gap-4">
          {[["By department", hc.data.byDepartment], ["By designation", hc.data.byDesignation], ["By employment type", hc.data.byType]].map(([t, list]) => (
            <Card key={t}>
              <h2 className="font-bold mb-3 text-[var(--card-ink)]">{t}</h2>
              {list.map((d) => <div key={d.name} className="flex justify-between text-sm py-1 text-[var(--card-ink)]"><span>{d.name}</span><b>{d.count}</b></div>)}
            </Card>
          ))}
          <Card className="lg:col-span-3">
            <h2 className="font-bold mb-3 text-[var(--card-ink)]">Joiners and leavers — last 12 months · {hc.data.active} active, {hc.data.exited} exited</h2>
            <div className="flex items-end gap-2 h-40">
              {hc.data.months.map((m) => {
                const max = Math.max(1, ...hc.data.months.map((x) => Math.max(x.joined, x.left)));
                return (
                  <div key={m.label} className="flex-1 flex flex-col items-center gap-1">
                    <div className="flex items-end gap-0.5 h-28">
                      <div title={`${m.joined} joined`} className="w-3 rounded-t bg-emerald-500" style={{ height: `${(m.joined / max) * 100}%` }} />
                      <div title={`${m.left} left`} className="w-3 rounded-t bg-red-400" style={{ height: `${(m.left / max) * 100}%` }} />
                    </div>
                    <span className="text-[10px] text-[var(--card-muted)]">{m.label}</span>
                  </div>
                );
              })}
            </div>
            <div className="text-xs mt-2 text-[var(--card-muted)]"><span className="inline-block w-2.5 h-2.5 bg-emerald-500 rounded-sm mr-1" />Joined <span className="inline-block w-2.5 h-2.5 bg-red-400 rounded-sm ml-3 mr-1" />Left</div>
          </Card>
        </div>
      ))}
    </div>
  );
}
