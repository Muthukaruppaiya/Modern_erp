import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ATTENDANCE_CODES, localToday } from "@erp/shared";
import { api } from "../../services/api/client.js";
import { confirmDialog } from "../../components/Feedback.jsx";
import { PageLoader } from "../../components/Loading.jsx";
import { Button, Card, ErrorText, Field, PageHeader, Status, Table, Toolbar, idate, inr } from "../../components/ui.jsx";
import { Icon } from "../../components/Icons.jsx";
import { FormWorkspace, SectionCard } from "../../forms/FormLayout.jsx";
import { useBundle } from "../../hooks/useBundle.js";

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const ATT_TONE = {
  P: "bg-emerald-500/15 text-emerald-800", A: "bg-red-500/15 text-red-700", HD: "bg-amber-500/20 text-amber-800",
  L: "bg-violet-500/15 text-violet-800", HL: "bg-violet-500/10 text-violet-700", OD: "bg-sky-500/15 text-sky-800",
  WO: "bg-slate-400/15 text-slate-600", H: "bg-indigo-500/15 text-indigo-700", "·": "bg-amber-50 text-amber-500",
};

export function useHr(path, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setLoaded(false);
    api(path)
      .then((r) => live && (setData(r.data), setError("")))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoaded(true));
    return () => { live = false; };
  }, [path, tick, ...deps]);
  return { data, error, loaded, setError, reload: () => setTick((t) => t + 1) };
}

function Stat({ label, value, tone = "stat-1", to, sub }) {
  const body = (
    <div className={`stat-card ${tone} glass-card p-5`}>
      <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-[26px] font-bold tracking-tight mt-2 text-slate-900">{value}</div>
      {sub && <div className="text-xs text-slate-500 mt-1">{sub}</div>}
    </div>
  );
  return to ? <Link to={to} className="no-underline">{body}</Link> : body;
}

// ------------------------------------------------------------------ HR home

export function HrHomePage() {
  const { data, error } = useHr("/hr/summary");
  if (error) return <ErrorText error={error} />;
  if (!data) return <PageLoader label="Loading HR dashboard…" />;
  const t = data.today;
  return (
    <div>
      <PageHeader
        title="HR & Payroll"
        subtitle="Employees, attendance, leave, holidays and monthly payroll with PF, ESI, PT and TDS."
        actions={<>
          <Link to="/hr/attendance" className="pill pill-dark">Mark attendance</Link>
          <Link to="/hr/employees/new" className="pill">Add employee</Link>
          <Link to="/hr/payroll" className="pill">Payroll</Link>
        </>}
      />
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5 stagger">
        <Stat label="Active employees" value={data.headcount} sub={`Monthly salary ${inr(data.monthlyCost)}`} to="/hr/employees" />
        <Stat label="Present today" value={t.holiday ? "Holiday" : t.present} sub={t.holiday || `${t.absent} absent · ${t.onLeave} on leave`} tone="stat-2" to="/hr/attendance" />
        <Stat label="Attendance not marked" value={t.unmarked} sub="for today" tone="stat-3" to="/hr/attendance" />
        <Stat label="Leave requests pending" value={data.pendingLeaves} sub="awaiting approval" tone="stat-4" to="/hr/leaves" />
      </div>
      <div className="grid lg:grid-cols-3 gap-4">
        <Card>
          <h2 className="font-bold mb-3 text-[var(--card-ink)]">Departments</h2>
          {data.departments.length === 0 && <div className="text-sm text-[var(--card-muted)]">No employees yet.</div>}
          {data.departments.map((d) => (
            <div key={d.name} className="mb-2">
              <div className="flex justify-between text-sm text-[var(--card-ink)]"><span>{d.name}</span><b>{d.count}</b></div>
              <div className="h-2 rounded-full bg-slate-200/70 mt-1"><div className="h-2 rounded-full bg-gradient-to-r from-sky-400 to-blue-600" style={{ width: `${(d.count / Math.max(1, data.headcount)) * 100}%` }} /></div>
            </div>
          ))}
        </Card>
        <Card>
          <h2 className="font-bold mb-3 text-[var(--card-ink)]">Celebrations this month</h2>
          {data.birthdays.length + data.anniversaries.length === 0 && <div className="text-sm text-[var(--card-muted)]">None this month.</div>}
          {data.birthdays.map((b) => (
            <Link key={`b${b.id}`} to={`/hr/employees/${b.id}`} className="flex justify-between text-sm py-1.5 border-b border-slate-900/8 text-[var(--card-ink)]">
              <span>🎂 {b.name}</span><span>{new Date(b.date).getUTCDate()} {MONTHS[new Date(b.date).getUTCMonth()].slice(0, 3)}</span>
            </Link>
          ))}
          {data.anniversaries.map((b) => (
            <Link key={`a${b.id}`} to={`/hr/employees/${b.id}`} className="flex justify-between text-sm py-1.5 border-b border-slate-900/8 text-[var(--card-ink)]">
              <span>🎉 {b.name} · {b.years} yr</span><span>{new Date(b.date).getUTCDate()} {MONTHS[new Date(b.date).getUTCMonth()].slice(0, 3)}</span>
            </Link>
          ))}
        </Card>
        <Card>
          <h2 className="font-bold mb-3 text-[var(--card-ink)]">Latest payroll</h2>
          {data.lastRun ? (
            <Link to={`/hr/payroll/${data.lastRun.id}`} className="block text-[var(--card-ink)]">
              <div className="flex justify-between items-center"><b>{MONTHS[data.lastRun.month - 1]} {data.lastRun.year}</b><Status value={data.lastRun.status} /></div>
              <div className="text-sm mt-2">Gross {inr(data.lastRun.gross)}</div>
              <div className="text-sm">Net pay {inr(data.lastRun.net)}</div>
              <div className="text-xs text-[var(--card-muted)] mt-1">Cost to company {inr(data.lastRun.employerCost)}</div>
            </Link>
          ) : <div className="text-sm text-[var(--card-muted)]">No payroll run yet. <Link to="/hr/payroll" className="underline">Run payroll</Link></div>}
          <div className="flex flex-wrap gap-2 mt-4">
            <Link to="/hr/leaves" className="pill">Leave</Link>
            <Link to="/hr/holidays" className="pill">Holidays</Link>
            <Link to="/hr/reports" className="pill">Reports</Link>
          </div>
        </Card>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Employees list

export function EmployeesPage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState("ACTIVE");
  const [search, setSearch] = useState("");
  const { data, error } = useHr(`/hr/employees?${new URLSearchParams(status ? { status } : {})}`);
  const rows = (data || []).filter((e) => {
    const q = search.toLowerCase();
    return !q || [e.name, e.code, e.phone, e.department, e.designation].some((v) => String(v || "").toLowerCase().includes(q));
  });
  function exportCsv() {
    const head = ["Code", "Name", "Department", "Designation", "Type", "Status", "Joined", "Phone", "Email", "PAN", "UAN", "ESIC", "Bank account", "IFSC", "Monthly gross"];
    const lines = rows.map((e) => [e.code, e.name, e.department, e.designation, e.employmentType, e.status, idate(e.joinDate), e.phone, e.email, e.pan, e.uan, e.esicNo, e.bankAccount, e.ifsc, e.monthlyGross]
      .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" }));
    a.download = "employees.csv";
    a.click();
  }
  return (
    <div>
      <PageHeader
        title="Employees"
        subtitle="Employee master with statutory IDs, bank details and salary structure."
        actions={<>
          <Link to="/hr/employees/new" className="pill pill-dark"><Icon name="plus" size={16} /> Add employee</Link>
          <Button variant="glass" onClick={exportCsv}>Export CSV</Button>
        </>}
      />
      <ErrorText error={error} />
      <Toolbar search={search} onSearch={setSearch}>
        <select className="!w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="ACTIVE">Active</option><option value="RESIGNED">Resigned</option><option value="TERMINATED">Terminated</option>
          <option value="RETIRED">Retired</option><option value="">All</option>
        </select>
      </Toolbar>
      {!data ? <PageLoader label="Loading employees…" /> : (
        <Table
          rows={rows}
          onRowClick={(r) => navigate(`/hr/employees/${r.id}`)}
          columns={[
            { key: "code", label: "Code" },
            { key: "name", label: "Name", render: (r) => <b>{r.name}</b> },
            { key: "department", label: "Department", render: (r) => r.department || "—" },
            { key: "designation", label: "Designation", render: (r) => r.designation || "—" },
            { key: "employmentType", label: "Type" },
            { key: "joinDate", label: "Joined", render: (r) => idate(r.joinDate) },
            { key: "phone", label: "Phone", render: (r) => r.phone || "—" },
            { key: "monthlyGross", label: "Monthly gross", render: (r) => inr(r.monthlyGross) },
            { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
          ]}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Employee form

const EMPTY = {
  code: "", name: "", gender: "", dob: "", phone: "", email: "", address: "", department: "", designation: "", employmentType: "Permanent",
  joinDate: "", reportingToId: "", weeklyOff: "0", pan: "", aadhaarLast4: "", uan: "", esicNo: "", paymentMode: "BANK", bankName: "",
  bankAccount: "", ifsc: "", basic: "", hra: "", conveyance: "", special: "", otherAllowance: "", pfApplicable: true, esiApplicable: true,
  ptAmount: "200", tdsMonthly: "0", emergencyContact: "", notes: "",
};

export function EmployeeFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { bundle } = useBundle();
  const [form, setForm] = useState(() => ({ ...EMPTY, joinDate: localToday() }));
  const [managers, setManagers] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    api("/hr/employees?status=ACTIVE").then((r) => setManagers(r.data.filter((e) => e.id !== id))).catch(() => {});
    if (!id) return;
    api(`/hr/employees/${id}`).then((r) => {
      const e = r.data;
      const next = { ...EMPTY };
      for (const k of Object.keys(EMPTY)) if (e[k] != null) next[k] = typeof EMPTY[k] === "boolean" ? e[k] : String(e[k]);
      next.dob = e.dob ? e.dob.slice(0, 10) : "";
      next.joinDate = e.joinDate.slice(0, 10);
      setForm(next);
    }).catch((e) => setError(e.message));
  }, [id]);

  const gross = ["basic", "hra", "conveyance", "special", "otherAllowance"].reduce((s, k) => s + Number(form[k] || 0), 0);
  const offDays = form.weeklyOff === "" ? [] : form.weeklyOff.split(",").map(Number);
  function toggleOff(d) {
    const next = offDays.includes(d) ? offDays.filter((x) => x !== d) : [...offDays, d].sort();
    set({ weeklyOff: next.join(",") });
  }

  async function submit(e) {
    e.preventDefault();
    setSaving(true); setError("");
    const num = (k) => Number(form[k] || 0);
    const body = {
      ...form,
      dob: form.dob || null,
      reportingToId: form.reportingToId || null,
      basic: num("basic"), hra: num("hra"), conveyance: num("conveyance"), special: num("special"), otherAllowance: num("otherAllowance"),
      ptAmount: num("ptAmount"), tdsMonthly: num("tdsMonthly"),
    };
    for (const k of ["gender", "phone", "email", "address", "department", "designation", "pan", "aadhaarLast4", "uan", "esicNo", "bankName", "bankAccount", "ifsc", "emergencyContact", "notes", "code"]) {
      if (body[k] === "") body[k] = null;
    }
    try {
      const r = await api(id ? `/hr/employees/${id}` : "/hr/employees", { method: id ? "PUT" : "POST", body });
      navigate(`/hr/employees/${r.data.id}`);
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }

  const list = (key, fallback) => (bundle.lists?.[key]?.length ? bundle.lists[key] : fallback.map((v) => ({ value: v, label: v })));

  return (
    <FormWorkspace title={id ? "Edit employee" : "Add employee"} subtitle="Personal, job, statutory, bank and salary details." backTo={id ? `/hr/employees/${id}` : "/hr/employees"} onSubmit={submit} saving={saving} error={error}>
      <SectionCard title="Personal">
        <Field label="Full name *"><input required value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Employee code (blank = auto)"><input value={form.code} onChange={(e) => set({ code: e.target.value })} /></Field>
        <Field label="Gender">
          <select value={form.gender} onChange={(e) => set({ gender: e.target.value })}>
            <option value="">—</option>{list("GENDER", ["Male", "Female", "Other"]).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Date of birth"><input type="date" value={form.dob} max={localToday()} onChange={(e) => set({ dob: e.target.value })} /></Field>
        <Field label="Mobile"><input inputMode="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="Email"><input type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} /></Field>
        <Field label="Emergency contact"><input value={form.emergencyContact} onChange={(e) => set({ emergencyContact: e.target.value })} /></Field>
        <Field label="Address" className="span-all"><textarea rows={2} value={form.address} onChange={(e) => set({ address: e.target.value })} /></Field>
      </SectionCard>

      <SectionCard title="Job">
        <Field label="Department">
          <input list="hr-depts" value={form.department} onChange={(e) => set({ department: e.target.value })} />
          <datalist id="hr-depts">{list("DEPARTMENT", []).map((o) => <option key={o.value} value={o.value} />)}</datalist>
        </Field>
        <Field label="Designation">
          <input list="hr-desig" value={form.designation} onChange={(e) => set({ designation: e.target.value })} />
          <datalist id="hr-desig">{list("DESIGNATION", []).map((o) => <option key={o.value} value={o.value} />)}</datalist>
        </Field>
        <Field label="Employment type">
          <select value={form.employmentType} onChange={(e) => set({ employmentType: e.target.value })}>
            {["Permanent", "Probation", "Contract", "Trainee", "Intern"].map((t) => <option key={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Date of joining *"><input type="date" required value={form.joinDate} onChange={(e) => set({ joinDate: e.target.value })} /></Field>
        <Field label="Reporting manager">
          <select value={form.reportingToId} onChange={(e) => set({ reportingToId: e.target.value })}>
            <option value="">—</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.code})</option>)}
          </select>
        </Field>
        <Field label="Weekly off">
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((d, i) => (
              <button key={d} type="button" onClick={() => toggleOff(i)} className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${offDays.includes(i) ? "bg-blue-600 text-white border-blue-600" : "bg-white/70 text-slate-600 border-slate-300"}`}>{d}</button>
            ))}
          </div>
        </Field>
      </SectionCard>

      <SectionCard title="Statutory & IDs">
        <Field label="PAN"><input value={form.pan} maxLength={10} onChange={(e) => set({ pan: e.target.value.toUpperCase() })} placeholder="ABCDE1234F" /></Field>
        <Field label="Aadhaar (last 4 digits only)"><input value={form.aadhaarLast4} maxLength={4} inputMode="numeric" onChange={(e) => set({ aadhaarLast4: e.target.value.replace(/\D/g, "") })} /></Field>
        <Field label="UAN (PF)"><input value={form.uan} maxLength={12} inputMode="numeric" onChange={(e) => set({ uan: e.target.value.replace(/\D/g, "") })} /></Field>
        <Field label="ESIC IP number"><input value={form.esicNo} maxLength={17} inputMode="numeric" onChange={(e) => set({ esicNo: e.target.value.replace(/\D/g, "") })} /></Field>
      </SectionCard>

      <SectionCard title="Bank & payment">
        <Field label="Salary paid by">
          <select value={form.paymentMode} onChange={(e) => set({ paymentMode: e.target.value })}><option value="BANK">Bank transfer</option><option value="CASH">Cash</option><option value="CHEQUE">Cheque</option></select>
        </Field>
        <Field label="Bank name"><input value={form.bankName} onChange={(e) => set({ bankName: e.target.value })} /></Field>
        <Field label="Account number"><input value={form.bankAccount} inputMode="numeric" onChange={(e) => set({ bankAccount: e.target.value.replace(/\D/g, "") })} /></Field>
        <Field label="IFSC"><input value={form.ifsc} maxLength={11} onChange={(e) => set({ ifsc: e.target.value.toUpperCase() })} placeholder="SBIN0001234" /></Field>
      </SectionCard>

      <SectionCard title={`Monthly salary — gross ${inr(gross)}`}>
        <Field label="Basic + DA ₹ *"><input type="number" min="0" step="0.01" required value={form.basic} onChange={(e) => set({ basic: e.target.value })} /></Field>
        <Field label="HRA ₹"><input type="number" min="0" step="0.01" value={form.hra} onChange={(e) => set({ hra: e.target.value })} /></Field>
        <Field label="Conveyance ₹"><input type="number" min="0" step="0.01" value={form.conveyance} onChange={(e) => set({ conveyance: e.target.value })} /></Field>
        <Field label="Special allowance ₹"><input type="number" min="0" step="0.01" value={form.special} onChange={(e) => set({ special: e.target.value })} /></Field>
        <Field label="Other allowance ₹"><input type="number" min="0" step="0.01" value={form.otherAllowance} onChange={(e) => set({ otherAllowance: e.target.value })} /></Field>
        <Field label="Provident fund">
          <select value={form.pfApplicable ? "1" : "0"} onChange={(e) => set({ pfApplicable: e.target.value === "1" })}><option value="1">Applicable (12% of basic, max ₹15,000)</option><option value="0">Not applicable</option></select>
        </Field>
        <Field label="ESI">
          <select value={form.esiApplicable ? "1" : "0"} onChange={(e) => set({ esiApplicable: e.target.value === "1" })}><option value="1">Applicable (if gross ≤ ₹21,000)</option><option value="0">Not applicable</option></select>
        </Field>
        <Field label="Professional tax / month ₹"><input type="number" min="0" max="2500" step="1" value={form.ptAmount} onChange={(e) => set({ ptAmount: e.target.value })} /></Field>
        <Field label="TDS / month ₹"><input type="number" min="0" step="1" value={form.tdsMonthly} onChange={(e) => set({ tdsMonthly: e.target.value })} /></Field>
        <div className="span-all text-xs text-[var(--card-muted)]">
          Estimated deductions: PF {inr(form.pfApplicable ? Math.round(Math.min(Number(form.basic || 0), 15000) * 0.12) : 0)}
          {" · "}ESI {inr(form.esiApplicable && gross <= 21000 ? Math.ceil(gross * 0.0075) : 0)}
          {" · "}PT {inr(form.ptAmount || 0)} · TDS {inr(form.tdsMonthly || 0)}
          {" · "}<b>Take-home about {inr(gross - (form.pfApplicable ? Math.round(Math.min(Number(form.basic || 0), 15000) * 0.12) : 0) - (form.esiApplicable && gross <= 21000 ? Math.ceil(gross * 0.0075) : 0) - Number(form.ptAmount || 0) - Number(form.tdsMonthly || 0))}</b>
        </div>
      </SectionCard>

      <SectionCard title="Notes">
        <Field label="Notes" className="span-all"><textarea rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
      </SectionCard>
    </FormWorkspace>
  );
}

// ------------------------------------------------------------------ Employee profile

function Info({ label, value }) {
  if (value == null || value === "") return null;
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-[var(--card-muted)] font-bold">{label}</div>
      <div className="font-medium text-[var(--card-ink)]">{value}</div>
    </div>
  );
}

export function EmployeeProfilePage() {
  const { id } = useParams();
  const { data: e, error, setError, reload } = useHr(`/hr/employees/${id}`);
  const [exit, setExit] = useState(null);
  if (error && !e) return <ErrorText error={error} />;
  if (!e) return <PageLoader label="Loading employee…" />;
  const mask = (v) => (v ? `•••• ${String(v).slice(-4)}` : null);

  async function doExit(ev) {
    ev.preventDefault();
    if (!(await confirmDialog({ title: `Record exit for ${e.name}?`, message: `Status becomes ${exit.status.toLowerCase()} from ${exit.leaveDate}. They stay in payroll up to that day.`, tone: "danger", confirmText: "Record exit" }))) return;
    try { await api(`/hr/employees/${id}/exit`, { method: "POST", body: exit }); setExit(null); reload(); } catch (err) { setError(err.message); }
  }

  return (
    <div>
      <PageHeader
        title={e.name}
        subtitle={`${e.code} · ${[e.designation, e.department].filter(Boolean).join(", ") || "—"} · joined ${idate(e.joinDate)}`}
        actions={<>
          <Link to={`/hr/employees/${id}/edit`} className="pill pill-dark">Edit</Link>
          {e.status === "ACTIVE"
            ? <Button variant="danger" onClick={() => setExit({ leaveDate: localToday(), status: "RESIGNED", reason: "" })}>Record exit</Button>
            : <Button variant="glass" onClick={async () => {
              if (await confirmDialog({ title: `Rejoin ${e.name}?`, message: "The employee becomes active again." })) {
                try { await api(`/hr/employees/${id}/rejoin`, { method: "POST" }); reload(); } catch (err) { setError(err.message); }
              }
            }}>Rejoin</Button>}
          <Link to="/hr/employees" className="pill">All employees</Link>
        </>}
      />
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2 mb-4">
        <Status value={e.status} />
        <span className="crumb-chip">Monthly gross {inr(e.monthlyGross)}</span>
        <span className="crumb-chip">Weekly off: {e.weeklyOff.split(",").filter(Boolean).map((d) => DAYS[d]).join(", ") || "none"}</span>
        {e.leaveDate && <span className="crumb-chip">Last day {idate(e.leaveDate)}</span>}
      </div>

      {exit && (
        <form onSubmit={doExit} className="glass-card p-4 mb-4 flex flex-wrap items-end gap-3">
          <Field label="Last working day"><input type="date" required value={exit.leaveDate} onChange={(ev) => setExit({ ...exit, leaveDate: ev.target.value })} /></Field>
          <Field label="Exit type">
            <select value={exit.status} onChange={(ev) => setExit({ ...exit, status: ev.target.value })}>
              <option value="RESIGNED">Resigned</option><option value="TERMINATED">Terminated</option><option value="RETIRED">Retired</option><option value="ABSCONDED">Absconded</option>
            </select>
          </Field>
          <Field label="Reason" className="flex-1"><input value={exit.reason} onChange={(ev) => setExit({ ...exit, reason: ev.target.value })} /></Field>
          <Button type="submit" variant="danger">Save exit</Button>
          <Button type="button" variant="glass" onClick={() => setExit(null)}>Cancel</Button>
        </form>
      )}

      <div className="grid lg:grid-cols-3 gap-4 mb-4">
        <Card className="lg:col-span-2">
          <h2 className="font-bold mb-3 text-[var(--card-ink)]">Details</h2>
          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4 text-sm">
            <Info label="Mobile" value={e.phone} /><Info label="Email" value={e.email} /><Info label="Gender" value={e.gender} />
            <Info label="Date of birth" value={e.dob ? idate(e.dob) : null} /><Info label="Employment type" value={e.employmentType} />
            <Info label="Reports to" value={e.reportingTo ? <Link to={`/hr/employees/${e.reportingTo.id}`}>{e.reportingTo.name}</Link> : null} />
            <Info label="PAN" value={e.pan} /><Info label="Aadhaar" value={e.aadhaarLast4 ? `XXXX XXXX ${e.aadhaarLast4}` : null} />
            <Info label="UAN" value={e.uan} /><Info label="ESIC" value={e.esicNo} />
            <Info label="Bank" value={[e.bankName, mask(e.bankAccount), e.ifsc].filter(Boolean).join(" · ") || null} />
            <Info label="Paid by" value={e.paymentMode} /><Info label="Emergency contact" value={e.emergencyContact} />
            <Info label="Address" value={e.address} />
          </div>
          {e.reportees?.length > 0 && (
            <div className="mt-4 text-sm text-[var(--card-ink)]">Team: {e.reportees.map((r) => <Link key={r.id} to={`/hr/employees/${r.id}`} className="crumb-chip mr-1">{r.name}</Link>)}</div>
          )}
        </Card>
        <Card>
          <h2 className="font-bold mb-3 text-[var(--card-ink)]">Salary structure</h2>
          {[["Basic + DA", e.basic], ["HRA", e.hra], ["Conveyance", e.conveyance], ["Special allowance", e.special], ["Other allowance", e.otherAllowance]].map(([k, v]) => (
            <div key={k} className="flex justify-between text-sm py-1 text-[var(--card-ink)]"><span>{k}</span><span>{inr(v)}</span></div>
          ))}
          <div className="flex justify-between text-sm py-1.5 border-t border-slate-900/10 font-bold text-[var(--card-ink)]"><span>Gross</span><span>{inr(e.monthlyGross)}</span></div>
          <div className="text-xs text-[var(--card-muted)] mt-2">PF {e.pfApplicable ? "yes" : "no"} · ESI {e.esiApplicable ? "yes" : "no"} · PT {inr(e.ptAmount)} · TDS {inr(e.tdsMonthly)}</div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card>
          <h2 className="font-bold mb-3 text-[var(--card-ink)]">Leave balance ({new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1}-{String((new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1) + 1).slice(-2)})</h2>
          {e.balances.map((b) => (
            <div key={b.code} className="flex justify-between text-sm py-1.5 border-b border-slate-900/8 text-[var(--card-ink)]">
              <span>{b.name}</span>
              <span>{b.balance == null ? `${b.taken} taken` : <><b>{b.balance}</b> / {b.quota}{b.pending ? ` · ${b.pending} pending` : ""}</>}</span>
            </div>
          ))}
          <Link to={`/hr/leaves/apply?employeeId=${id}`} className="pill mt-3 inline-flex">Apply leave</Link>
        </Card>
        <Card>
          <h2 className="font-bold mb-3 text-[var(--card-ink)]">Recent attendance</h2>
          <div className="flex flex-wrap gap-1">
            {e.attendance.slice(0, 31).reverse().map((a) => (
              <span key={a.id} title={`${idate(a.date)} · ${ATTENDANCE_CODES[a.status]?.label}`} className={`w-9 text-center text-[11px] font-bold rounded-md py-1 ${ATT_TONE[a.status]}`}>
                {new Date(a.date).getUTCDate()}<br />{a.status}
              </span>
            ))}
            {e.attendance.length === 0 && <span className="text-sm text-[var(--card-muted)]">Nothing marked in the last 45 days.</span>}
          </div>
        </Card>
        <Card>
          <h2 className="font-bold mb-3 text-[var(--card-ink)]">Payslips</h2>
          {e.payslips.length === 0 && <div className="text-sm text-[var(--card-muted)]">No payroll yet.</div>}
          {e.payslips.map((p) => (
            <Link key={p.id} to={`/hr/payroll/${p.runId}/payslip/${id}`} className="flex justify-between text-sm py-1.5 border-b border-slate-900/8 text-[var(--card-ink)]">
              <span>{MONTHS[p.run.month - 1]} {p.run.year} <span className="text-xs opacity-60">{p.run.status.toLowerCase()}</span></span>
              <b>{inr(p.net)}</b>
            </Link>
          ))}
        </Card>
      </div>
    </div>
  );
}

export function useEmployees() {
  const { data } = useHr("/hr/employees?status=ACTIVE");
  return useMemo(() => data || [], [data]);
}
