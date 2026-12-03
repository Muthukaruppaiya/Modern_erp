import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ATTENDANCE_CODES, localToday } from "@erp/shared";
import { api } from "../../services/api/client.js";
import { confirmDialog, promptDialog, toast } from "../../components/Feedback.jsx";
import { PageLoader } from "../../components/Loading.jsx";
import { Button, ErrorText, Field, PageHeader, Status, Table, Toolbar, idate } from "../../components/ui.jsx";
import { ATT_TONE, DAYS, MONTHS, useEmployees, useHr } from "./HrPages.jsx";

const MARKABLE = ["P", "A", "HD", "OD", "WO", "H"];

// ------------------------------------------------------------------ Daily attendance

export function AttendancePage() {
  const [date, setDate] = useState(localToday());
  const { data, error, setError, reload } = useHr(`/hr/attendance?date=${date}`);
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (data) setRows(data.rows.map((r) => ({ ...r, dirty: !r.saved }))); }, [data]);
  const setRow = (id, patch) => setRows((list) => list.map((r) => (r.employeeId === id ? { ...r, ...patch, dirty: true } : r)));
  const shown = rows.filter((r) => !search || `${r.name} ${r.code} ${r.department || ""}`.toLowerCase().includes(search.toLowerCase()));
  const counts = rows.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {});

  function markAll(status) {
    setRows((list) => list.map((r) => (r.onLeave || ["WO", "H"].includes(r.status) && status === "P" ? r : { ...r, status, dirty: true })));
  }

  async function save() {
    const entries = rows.filter((r) => r.dirty && !r.onLeave).map((r) => ({
      employeeId: r.employeeId, status: r.status, inTime: r.inTime || null, outTime: r.outTime || null, otHours: Number(r.otHours || 0), remarks: r.remarks || null,
    }));
    if (!entries.length) return toast.info("Nothing to save");
    setSaving(true);
    try {
      const r = await api("/hr/attendance", { method: "POST", body: { date, entries }, silent: true });
      toast.success(`Attendance saved for ${r.data.saved} employee(s)${r.data.skipped ? ` · ${r.data.skipped} on leave unchanged` : ""}`);
      reload();
    } catch (e) { setError(e.message); toast.error(e.message); } finally { setSaving(false); }
  }

  const unsaved = rows.filter((r) => r.dirty && !r.onLeave).length;
  return (
    <div>
      <PageHeader
        title="Attendance"
        subtitle="Mark the day for everyone at once. Weekly offs and holidays are pre-filled; approved leave is filled from leave requests."
        actions={<>
          <Link to="/hr/attendance/register" className="pill">Monthly register</Link>
          <Link to="/hr/leaves" className="pill">Leave requests</Link>
        </>}
      />
      <ErrorText error={error} />
      <div className="glass-card p-4 mb-4 flex flex-wrap items-end gap-3">
        <Field label="Date"><input type="date" value={date} max={localToday()} onChange={(e) => setDate(e.target.value)} /></Field>
        <div className="flex gap-2 pb-0.5">
          <Button type="button" variant="glass" className="!text-[var(--card-ink)] !bg-white/60" onClick={() => setDate((d) => localToday(new Date(new Date(d).getTime() - 86400000)))}>◀ Prev day</Button>
          <Button type="button" variant="glass" className="!text-[var(--card-ink)] !bg-white/60" disabled={date >= localToday()} onClick={() => setDate((d) => localToday(new Date(new Date(d).getTime() + 86400000)))}>Next day ▶</Button>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs font-bold ml-auto">
          {Object.entries(counts).map(([k, v]) => <span key={k} className={`px-2 py-1 rounded-lg ${ATT_TONE[k]}`}>{k} {v}</span>)}
        </div>
      </div>
      {data?.holiday && <div className="glass-card p-3 mb-3 text-sm text-[var(--card-ink)]">🎉 Holiday: <b>{data.holiday}</b></div>}
      {data?.locked && <div className="glass-card p-3 mb-3 text-sm text-red-700">Payroll for this month is finalised — attendance is locked. Reopen the payroll to change it.</div>}
      <Toolbar search={search} onSearch={setSearch}>
        <Button type="button" variant="glass" className="!text-[var(--card-ink)] !bg-white/60" disabled={data?.locked} onClick={() => markAll("P")}>Mark all present</Button>
        <Button type="button" disabled={saving || data?.locked || !unsaved} onClick={save}>{saving ? "Saving…" : `Save${unsaved ? ` (${unsaved})` : ""}`}</Button>
      </Toolbar>
      {!data ? <PageLoader label="Loading attendance…" /> : (
        <Table
          rows={shown.map((r) => ({ ...r, id: r.employeeId }))}
          columns={[
            { key: "code", label: "Code" },
            { key: "name", label: "Employee", render: (r) => <Link to={`/hr/employees/${r.employeeId}`} className="font-semibold">{r.name}</Link> },
            { key: "department", label: "Dept", render: (r) => r.department || "—" },
            {
              key: "status", label: "Status", render: (r) => r.onLeave
                ? <span className={`px-2.5 py-1 rounded-lg text-xs font-bold ${ATT_TONE[r.status]}`}>{ATTENDANCE_CODES[r.status].label} (approved)</span>
                : (
                  <div className="flex gap-1">
                    {MARKABLE.map((c) => (
                      <button key={c} type="button" title={ATTENDANCE_CODES[c].label} disabled={data.locked}
                        onClick={() => setRow(r.employeeId, { status: c })}
                        className={`w-9 py-1 rounded-lg text-xs font-bold border transition ${r.status === c ? `${ATT_TONE[c]} border-current ring-1 ring-current` : "bg-white/60 text-slate-400 border-slate-200 hover:text-slate-700"}`}>{c}</button>
                    ))}
                  </div>
                ),
            },
            { key: "in", label: "In", render: (r) => <input type="time" className="!w-28 !py-1" disabled={r.onLeave || data.locked} value={r.inTime} onChange={(e) => setRow(r.employeeId, { inTime: e.target.value })} /> },
            { key: "out", label: "Out", render: (r) => <input type="time" className="!w-28 !py-1" disabled={r.onLeave || data.locked} value={r.outTime} onChange={(e) => setRow(r.employeeId, { outTime: e.target.value })} /> },
            { key: "ot", label: "OT hrs", render: (r) => <input type="number" min="0" max="16" step="0.5" className="!w-20 !py-1" disabled={r.onLeave || data.locked} value={r.otHours} onChange={(e) => setRow(r.employeeId, { otHours: e.target.value })} /> },
            { key: "state", label: "", render: (r) => (r.onLeave ? "" : r.dirty ? <span className="text-xs text-amber-600 font-semibold">unsaved</span> : <span className="text-xs text-emerald-700">saved</span>) },
          ]}
        />
      )}
      <div className="text-xs text-[var(--card-muted)] mt-3">
        {MARKABLE.map((c) => `${c} = ${ATTENDANCE_CODES[c].label}`).join(" · ")}. Leave is applied through <Link to="/hr/leaves" className="underline">leave requests</Link>.
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Monthly register

export function monthOptions(count = 18) {
  const out = [];
  const d = new Date();
  for (let i = 0; i < count; i++) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push({ year: x.getFullYear(), month: x.getMonth() + 1, label: `${MONTHS[x.getMonth()]} ${x.getFullYear()}` });
  }
  return out;
}

export function RegisterGrid({ data }) {
  const dows = Array.from({ length: data.days }, (_, i) => new Date(Date.UTC(data.year, data.month - 1, i + 1)).getUTCDay());
  return (
    <div className="glass-card overflow-auto">
      <table className="data-table text-xs min-w-full">
        <thead>
          <tr>
            <th className="text-left sticky left-0 bg-white/90 z-[1]">Employee</th>
            {dows.map((dw, i) => <th key={i} className={`text-center !px-1 ${dw === 0 ? "text-red-500" : ""}`}>{i + 1}<br /><span className="font-normal opacity-60">{DAYS[dw][0]}</span></th>)}
            {["P", "A", "HD", "L", "WO", "H", "OT"].map((k) => <th key={k} className="text-center">{k}</th>)}
          </tr>
        </thead>
        <tbody>
          {data.rows.length === 0 && <tr><td colSpan={data.days + 8} className="text-center py-10 opacity-60">No employees in this month.</td></tr>}
          {data.rows.map((r) => (
            <tr key={r.employeeId}>
              <td className="sticky left-0 bg-white/90 z-[1] whitespace-nowrap"><Link to={`/hr/employees/${r.employeeId}`} className="font-semibold">{r.name}</Link><div className="opacity-60">{r.code}</div></td>
              {r.cells.map((c, i) => <td key={i} className="!px-0.5 text-center"><span className={`inline-block w-7 py-0.5 rounded font-bold ${ATT_TONE[c] || ""}`}>{c}</span></td>)}
              <td className="text-center font-bold">{r.count.P + (r.count.OD || 0)}</td>
              <td className="text-center font-bold text-red-600">{r.count.A}</td>
              <td className="text-center">{r.count.HD}</td>
              <td className="text-center">{(r.count.L || 0) + (r.count.HL || 0)}</td>
              <td className="text-center">{r.count.WO}</td>
              <td className="text-center">{r.count.H}</td>
              <td className="text-center">{r.otHours || ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function registerCsv(data) {
  const head = ["Code", "Name", ...Array.from({ length: data.days }, (_, i) => String(i + 1)), "Present", "Absent", "Half day", "Leave", "Weekly off", "Holiday", "OT hours", "Unmarked"];
  const lines = data.rows.map((r) => [r.code, r.name, ...r.cells, r.count.P + (r.count.OD || 0), r.count.A, r.count.HD, (r.count.L || 0) + (r.count.HL || 0), r.count.WO, r.count.H, r.otHours, r.count.unmarked]
    .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" }));
  a.download = `attendance-${data.year}-${String(data.month).padStart(2, "0")}.csv`;
  a.click();
}

export function AttendanceRegisterPage() {
  const opts = monthOptions();
  const [sel, setSel] = useState(0);
  const { year, month } = opts[sel];
  const { data, error } = useHr(`/hr/attendance/register?year=${year}&month=${month}`);
  const unmarked = data?.rows.reduce((s, r) => s + r.count.unmarked, 0) || 0;
  return (
    <div>
      <PageHeader
        title="Attendance register"
        subtitle="Month view for every employee. Amber dots are working days not yet marked (payroll counts them as present)."
        actions={<>
          <Button variant="glass" disabled={!data} onClick={() => registerCsv(data)}>Export CSV</Button>
          <Button variant="glass" onClick={() => window.print()}>Print</Button>
        </>}
      />
      <ErrorText error={error} />
      <div className="glass-card p-4 mb-4 flex flex-wrap items-end gap-3 print:hidden">
        <Field label="Month">
          <select value={sel} onChange={(e) => setSel(Number(e.target.value))}>{opts.map((o, i) => <option key={o.label} value={i}>{o.label}</option>)}</select>
        </Field>
        {data?.holidays?.length > 0 && <div className="text-xs text-[var(--card-ink)] pb-2">Holidays: {data.holidays.map((h) => `${h.date.slice(8)} ${h.name}`).join(" · ")}</div>}
        {unmarked > 0 && <div className="text-xs font-bold text-amber-700 pb-2 ml-auto">{unmarked} working day(s) not marked</div>}
      </div>
      {!data ? <PageLoader label="Loading register…" /> : <RegisterGrid data={data} />}
    </div>
  );
}

// ------------------------------------------------------------------ Leave

function ApplyLeave({ types, onDone, initialEmployee }) {
  const employees = useEmployees();
  const [form, setForm] = useState({ employeeId: initialEmployee || "", leaveTypeId: "", fromDate: localToday(), toDate: localToday(), halfDay: false, reason: "" });
  const [balances, setBalances] = useState([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (!form.leaveTypeId && types.length) setForm((f) => ({ ...f, leaveTypeId: types.find((t) => t.isActive)?.id })); }, [types]);
  useEffect(() => {
    if (!form.employeeId) return setBalances([]);
    api(`/hr/leave-balances/${form.employeeId}`).then((r) => setBalances(r.data)).catch(() => setBalances([]));
  }, [form.employeeId]);
  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api("/hr/leaves", { method: "POST", body: { ...form, toDate: form.halfDay ? form.fromDate : form.toDate }, silent: true });
      toast.success(`Leave request for ${r.data.days} day(s) submitted`);
      if (r.warning) toast.warning(r.warning);
      setForm((f) => ({ ...f, reason: "" }));
      onDone();
    } catch (err) { toast.error(err.message); } finally { setSaving(false); }
  }
  return (
    <form onSubmit={submit} className="glass-card p-5 mb-5">
      <h2 className="font-bold mb-3 text-[var(--card-ink)]">Apply leave</h2>
      <div className="form-grid">
        <Field label="Employee">
          <select required value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })}>
            <option value="">— choose —</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.code})</option>)}
          </select>
        </Field>
        <Field label="Leave type">
          <select required value={form.leaveTypeId} onChange={(e) => setForm({ ...form, leaveTypeId: e.target.value })}>
            {types.filter((t) => t.isActive).map((t) => <option key={t.id} value={t.id}>{t.code} — {t.name}{t.paid ? "" : " (unpaid)"}</option>)}
          </select>
        </Field>
        <Field label="From"><input type="date" required value={form.fromDate} onChange={(e) => setForm({ ...form, fromDate: e.target.value, toDate: e.target.value > form.toDate ? e.target.value : form.toDate })} /></Field>
        {!form.halfDay && <Field label="To"><input type="date" required min={form.fromDate} value={form.toDate} onChange={(e) => setForm({ ...form, toDate: e.target.value })} /></Field>}
        <Field label="Duration">
          <select value={form.halfDay ? "half" : "full"} onChange={(e) => setForm({ ...form, halfDay: e.target.value === "half" })}><option value="full">Full day(s)</option><option value="half">Half day</option></select>
        </Field>
        <Field label="Reason" className="span-all"><input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
      </div>
      {balances.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-3 text-xs font-semibold text-[var(--card-ink)]">
          {balances.map((b) => <span key={b.code} className="crumb-chip">{b.code}: {b.balance == null ? `${b.taken} taken` : `${b.balance} left of ${b.quota}`}{b.pending ? ` · ${b.pending} pending` : ""}</span>)}
        </div>
      )}
      <div className="flex justify-end mt-3"><Button type="submit" disabled={saving}>{saving ? "Submitting…" : "Submit request"}</Button></div>
    </form>
  );
}

function LeaveTypesEditor({ types, reload }) {
  const [draft, setDraft] = useState({ code: "", name: "", annualQuota: 0, paid: true });
  async function save(t, patch) {
    try { await api(`/hr/leave-types/${t.id}`, { method: "PUT", body: { code: t.code, name: t.name, annualQuota: Number(t.annualQuota), paid: t.paid, isActive: t.isActive, ...patch } }); reload(); } catch { /* toast shown by api */ }
  }
  async function add(e) {
    e.preventDefault();
    try { await api("/hr/leave-types", { method: "POST", body: { ...draft, annualQuota: Number(draft.annualQuota) } }); setDraft({ code: "", name: "", annualQuota: 0, paid: true }); reload(); } catch { /* toast */ }
  }
  return (
    <div>
      <Table
        rows={types}
        columns={[
          { key: "code", label: "Code", render: (t) => <b>{t.code}</b> },
          { key: "name", label: "Name" },
          { key: "annualQuota", label: "Days / year", render: (t) => <input type="number" min="0" max="365" className="!w-24 !py-1" defaultValue={Number(t.annualQuota)} onBlur={(e) => Number(e.target.value) !== Number(t.annualQuota) && save(t, { annualQuota: Number(e.target.value) })} /> },
          { key: "paid", label: "Paid", render: (t) => <select className="!w-auto !py-1" value={t.paid ? "1" : "0"} onChange={(e) => save(t, { paid: e.target.value === "1" })}><option value="1">Paid</option><option value="0">Unpaid (LOP)</option></select> },
          { key: "isActive", label: "Active", render: (t) => <select className="!w-auto !py-1" value={t.isActive ? "1" : "0"} onChange={(e) => save(t, { isActive: e.target.value === "1" })}><option value="1">Active</option><option value="0">Inactive</option></select> },
        ]}
      />
      <form onSubmit={add} className="glass-card p-4 mt-4 flex flex-wrap items-end gap-3">
        <Field label="Code"><input required maxLength={8} className="!w-24" value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })} /></Field>
        <Field label="Name"><input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
        <Field label="Days / year"><input type="number" min="0" className="!w-24" value={draft.annualQuota} onChange={(e) => setDraft({ ...draft, annualQuota: e.target.value })} /></Field>
        <Field label="Paid"><select value={draft.paid ? "1" : "0"} onChange={(e) => setDraft({ ...draft, paid: e.target.value === "1" })}><option value="1">Paid</option><option value="0">Unpaid</option></select></Field>
        <Button type="submit">Add leave type</Button>
      </form>
      <div className="text-xs text-[var(--card-muted)] mt-2">Days / year = 0 on a paid type means no limit. Balances run April to March.</div>
    </div>
  );
}

export function LeavesPage() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState("requests");
  const [status, setStatus] = useState("PENDING");
  const { data: rows, error, reload } = useHr(`/hr/leaves?${new URLSearchParams(status ? { status } : {})}`);
  const { data: types, reload: reloadTypes } = useHr("/hr/leave-types");

  async function act(r, action) {
    if (action === "approve") {
      if (!(await confirmDialog({ title: `Approve ${r.days} day(s) of ${r.leaveType.code} for ${r.employee.name}?`, message: `${idate(r.fromDate)} to ${idate(r.toDate)}. Attendance for these days will be marked as leave.`, confirmText: "Approve", tone: "success" }))) return;
      await api(`/hr/leaves/${r.id}/approve`, { method: "POST", body: {} }).catch(() => {});
    } else if (action === "reject") {
      const note = await promptDialog({ title: `Reject leave for ${r.employee.name}?`, label: "Reason", required: true, minLength: 3, tone: "danger", confirmText: "Reject" });
      if (!note) return;
      await api(`/hr/leaves/${r.id}/reject`, { method: "POST", body: { note } }).catch(() => {});
    } else {
      if (!(await confirmDialog({ title: `Cancel this leave for ${r.employee.name}?`, message: r.status === "APPROVED" ? "The leave days will be removed from attendance." : undefined, tone: "danger", confirmText: "Cancel leave", cancelText: "Keep" }))) return;
      await api(`/hr/leaves/${r.id}/cancel`, { method: "POST" }).catch(() => {});
    }
    reload();
  }

  const tabs = [["requests", "Requests"], ["types", "Leave types"]];
  return (
    <div>
      <PageHeader title="Leave" subtitle="Approve and track leave. Balances follow the financial year (April–March)." actions={<Link className="pill pill-dark" to="/hr/leaves/apply">+ Apply leave</Link>} />
      <ErrorText error={error} />
      <div className="flex gap-2 mb-4">
        {tabs.map(([k, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={`pill ${tab === k ? "pill-dark" : "!bg-white/50 !text-[var(--card-ink)]"}`}>{l}</button>)}
      </div>
      {tab === "types" && (types ? <LeaveTypesEditor types={types} reload={reloadTypes} /> : <PageLoader />)}
      {tab === "requests" && (
        <>
          <div className="flex gap-2 mb-3">
            {["PENDING", "APPROVED", "REJECTED", "CANCELLED", ""].map((s) => (
              <button key={s || "all"} type="button" onClick={() => setStatus(s)} className={`pill ${status === s ? "pill-dark" : "!bg-white/50 !text-[var(--card-ink)]"}`}>{s ? s[0] + s.slice(1).toLowerCase() : "All"}</button>
            ))}
          </div>
          {!rows ? <PageLoader label="Loading leave…" /> : (
            <Table
              rows={rows}
              columns={[
                { key: "employee", label: "Employee", render: (r) => <Link to={`/hr/employees/${r.employee.id}`} className="font-semibold">{r.employee.name}</Link> },
                { key: "type", label: "Type", render: (r) => `${r.leaveType.code}${r.leaveType.paid ? "" : " (unpaid)"}` },
                { key: "from", label: "From", render: (r) => idate(r.fromDate) },
                { key: "to", label: "To", render: (r) => idate(r.toDate) },
                { key: "days", label: "Days", render: (r) => Number(r.days) },
                { key: "reason", label: "Reason", render: (r) => <span className="inline-block max-w-[220px] truncate align-middle">{r.reason || r.decisionNote || "—"}</span> },
                { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
                {
                  key: "act", label: "", render: (r) => (
                    <div className="flex gap-1">
                      {r.status === "PENDING" && <Button className="!py-1" onClick={() => act(r, "approve")}>Approve</Button>}
                      {r.status === "PENDING" && <Button variant="glass" className="!py-1 !text-[var(--card-ink)]" onClick={() => act(r, "reject")}>Reject</Button>}
                      {["PENDING", "APPROVED"].includes(r.status) && <Button variant="ghost" className="!py-1 !text-[var(--card-ink)]" onClick={() => act(r, "cancel")}>Cancel</Button>}
                    </div>
                  ),
                },
              ]}
            />
          )}
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Holidays

export function HolidaysPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const { data, error, reload } = useHr(`/hr/holidays?year=${year}`);
  async function remove(h) {
    if (!(await confirmDialog({ title: `Delete ${h.name}?`, message: idate(h.date), tone: "danger", confirmText: "Delete" }))) return;
    await api(`/hr/holidays/${h.id}`, { method: "DELETE" }).catch(() => {});
    reload();
  }
  const upcoming = useMemo(() => (data || []).filter((h) => h.date.slice(0, 10) >= localToday()), [data]);
  return (
    <div>
      <PageHeader title="Holiday calendar" subtitle="Paid holidays for everyone. They are pre-filled in attendance and paid in payroll." actions={<Link className="pill pill-dark" to="/hr/holidays/new">+ Add holidays</Link>} />
      <ErrorText error={error} />
      <div className="flex gap-2 mb-3">{[year - 1, year, year + 1].map((y) => <button key={y} type="button" onClick={() => setYear(y)} className={`pill ${y === year ? "pill-dark" : ""}`}>{y}</button>)}</div>
      {!data ? <PageLoader /> : (
        <Table
          exportName={`Holidays ${year}`}
          rows={data}
          columns={[
            { key: "date", label: "Date", render: (h) => idate(h.date) },
            { key: "day", label: "Day", render: (h) => DAYS[new Date(h.date).getUTCDay()] },
            { key: "name", label: "Holiday", render: (h) => <b>{h.name}</b> },
            { key: "when", label: "", render: (h) => (upcoming.includes(h) ? <span className="status-pill bg-sky-500/12 text-sky-800"><i />Upcoming</span> : "") },
            { key: "del", label: "", render: (h) => <Button variant="ghost" className="!py-1 !text-red-600" onClick={() => remove(h)}>Delete</Button> },
          ]}
        />
      )}
    </div>
  );
}

export function HolidayFormPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([{ date: "", name: "" }]);
  const [saving, setSaving] = useState(false);
  async function save(e) {
    e.preventDefault();
    setSaving(true);
    let ok = 0;
    for (const r of rows.filter((x) => x.date && x.name)) {
      try { await api("/hr/holidays", { method: "POST", body: r, silent: true }); ok++; } catch (err) { toast.error(`${r.name}: ${err.message}`); }
    }
    setSaving(false);
    if (ok) { toast.success(`${ok} holiday(s) added`); navigate("/hr/holidays"); }
  }
  return (
    <form onSubmit={save}>
      <PageHeader title="Add holidays" subtitle="Add one or many holidays at once." actions={<><Link className="pill" to="/hr/holidays">Back to calendar</Link><Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save holidays"}</Button></>} />
      <div className="glass-card p-4 space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-end gap-3">
            <Field label="Date"><input type="date" required value={r.date} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} /></Field>
            <Field label="Holiday" className="flex-1"><input required placeholder="e.g. Pongal" value={r.name} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /></Field>
            <button type="button" className="text-red-600 pb-2 px-2" onClick={() => setRows(rows.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <Button type="button" variant="glass" onClick={() => setRows([...rows, { date: "", name: "" }])}>+ Another holiday</Button>
      </div>
    </form>
  );
}

export function LeaveApplyPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { data: types } = useHr("/hr/leave-types");
  return (
    <div>
      <PageHeader title="Apply leave" subtitle="The request goes to HR for approval; approved days are marked in attendance." actions={<Link className="pill" to="/hr/leaves">Back to leave</Link>} />
      {!types ? <PageLoader /> : <ApplyLeave types={types} initialEmployee={params.get("employeeId")} onDone={() => navigate("/hr/leaves")} />}
    </div>
  );
}
