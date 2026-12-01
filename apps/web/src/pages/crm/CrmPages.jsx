import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Button, ErrorText, Field, PageHeader, Table, Toolbar, inr } from "../../components/ui.jsx";
import { Icon } from "../../components/Icons.jsx";
import { FormWorkspace, SectionCard } from "../../forms/FormLayout.jsx";
import { MagneticCard } from "../../components/Interactive.jsx";
import { useBundle } from "../../hooks/useBundle.js";
import { PageLoader } from "../../components/Loading.jsx";

function ListSelect({ listKey, value, onChange, allowEmpty }) {
  const { bundle } = useBundle();
  const opts = bundle.lists?.[listKey] || [];
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {allowEmpty && <option value="">None</option>}
      {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function LeadsPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => { api("/crm/leads").then((r) => setRows(r.data)).catch((e) => setError(e.message)); }, []);
  const filtered = rows.filter((r) => !search || r.name.toLowerCase().includes(search.toLowerCase()) || r.number.toLowerCase().includes(search.toLowerCase()));
  return (
    <div>
      <PageHeader title="Leads" subtitle="Prospects before they become customers. Numbers auto from Settings." actions={<Link to="/crm/leads/new" className="pill pill-dark"><Icon name="plus" size={16} /> Add lead</Link>} />
      <ErrorText error={error} />
      <Toolbar search={search} onSearch={setSearch} />
      <Table
        onRowClick={(r) => navigate(`/crm/leads/${r.id}`)}
        columns={[
          { key: "number", label: "Lead no." },
          { key: "name", label: "Name" },
          { key: "companyName", label: "Company" },
          { key: "phone", label: "Phone" },
          { key: "source", label: "Source" },
          { key: "status", label: "Status" },
          { key: "value", label: "Value", render: (r) => inr(r.value) },
        ]}
        rows={filtered}
      />
    </div>
  );
}

export function LeadFormPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", companyName: "", phone: "", email: "", source: "Website", status: "NEW", value: 0, notes: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/crm/leads", { method: "POST", body: { ...form, value: Number(form.value || 0) } });
      navigate("/crm/leads");
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }
  return (
    <FormWorkspace title="New lead" subtitle="Lead number is generated from the LD prefix in Settings." backTo="/crm/leads" onSubmit={submit} saving={saving} error={error}>
      <SectionCard title="Lead">
        <Field label="Name"><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Company"><input value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} /></Field>
        <Field label="Phone"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <Field label="Email"><input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Source">
          <ListSelect listKey="LEAD_SOURCE" value={form.source} onChange={(v) => setForm({ ...form, source: v })} />
        </Field>
        <Field label="Status">
          <ListSelect listKey="LEAD_STATUS" value={form.status} onChange={(v) => setForm({ ...form, status: v })} />
        </Field>
        <Field label="Est. value ₹"><input type="number" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></Field>
        <Field label="Notes" className="span-all"><textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      </SectionCard>
    </FormWorkspace>
  );
}

export function LeadHistoryPage() {
  const { id } = useParams();
  const [row, setRow] = useState(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  async function load() {
    const r = await api(`/crm/leads/${id}`);
    setRow(r.data);
  }
  useEffect(() => { load().catch((e) => setError(e.message)); }, [id]);
  if (!row) return <PageLoader label="Loading lead…" />;
  return (
    <div>
      <PageHeader title={`${row.number} · ${row.name}`} subtitle={row.companyName || row.source} actions={<Link to="/crm/leads" className="pill">All leads</Link>} />
      <ErrorText error={error} />
      <div className="grid lg:grid-cols-2 gap-4">
        <MagneticCard className="p-5">
          <h2 className="font-bold mb-3">History</h2>
          <div className="history-rail">
            <div className="history-item"><span className="history-dot" /><div><div className="font-semibold">Opened</div><div className="text-xs text-[var(--card-muted)]">{row.status} · {inr(row.value)}</div></div></div>
            {(row.activities || []).map((a) => (
              <div key={a.id} className="history-item"><span className="history-dot" /><div><div className="font-semibold">{a.type} · {a.subject}</div><div className="text-xs text-[var(--card-muted)]">{a.notes}</div></div></div>
            ))}
          </div>
          <form className="mt-4 flex gap-2" onSubmit={async (e) => {
            e.preventDefault();
            await api(`/crm/leads/${id}/activities`, { method: "POST", body: { type: "NOTE", subject: note } });
            setNote("");
            await load();
          }}>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add follow-up note" />
            <Button type="submit">Log</Button>
          </form>
        </MagneticCard>
        <MagneticCard className="p-5">
          <h2 className="font-bold mb-3">Linked</h2>
          <p className="text-sm mb-2">{(row.opportunities || []).length} opportunities · {(row.tickets || []).length} tickets</p>
          <Link to="/crm/opportunities/new" className="pill !text-[var(--card-ink)] !bg-white/50">New opportunity</Link>
        </MagneticCard>
      </div>
    </div>
  );
}

export function OpportunitiesPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => { api("/crm/opportunities").then((r) => setRows(r.data)).catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="Opportunities" subtitle="Pipeline after a lead is qualified." actions={<Link to="/crm/opportunities/new" className="pill pill-dark"><Icon name="plus" size={16} /> Add</Link>} />
      <ErrorText error={error} />
      <Table
        onRowClick={(r) => navigate(`/crm/opportunities/${r.id}`)}
        columns={[
          { key: "number", label: "Opp no." },
          { key: "title", label: "Title" },
          { key: "lead", label: "Lead", render: (r) => r.lead?.name },
          { key: "stage", label: "Stage" },
          { key: "amount", label: "Amount", render: (r) => inr(r.amount) },
        ]}
        rows={rows}
      />
    </div>
  );
}

export function OpportunityFormPage() {
  const navigate = useNavigate();
  const [leads, setLeads] = useState([]);
  const [form, setForm] = useState({ title: "", leadId: "", stage: "QUALIFY", amount: 0, closeDate: "", notes: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { api("/crm/leads").then((r) => setLeads(r.data)).catch((e) => setError(e.message)); }, []);
  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/crm/opportunities", { method: "POST", body: { ...form, amount: Number(form.amount || 0), leadId: form.leadId || undefined, closeDate: form.closeDate || undefined } });
      navigate("/crm/opportunities");
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }
  return (
    <FormWorkspace title="New opportunity" subtitle="Number uses the OPP prefix from Settings." backTo="/crm/opportunities" onSubmit={submit} saving={saving} error={error}>
      <SectionCard title="Deal">
        <Field label="Title"><input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
        <Field label="Lead">
          <select value={form.leadId} onChange={(e) => setForm({ ...form, leadId: e.target.value })}>
            <option value="">None</option>
            {leads.map((l) => <option key={l.id} value={l.id}>{l.number} · {l.name}</option>)}
          </select>
        </Field>
        <Field label="Stage">
          <ListSelect listKey="OPP_STAGE" value={form.stage} onChange={(v) => setForm({ ...form, stage: v })} />
        </Field>
        <Field label="Amount ₹"><input type="number" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
        <Field label="Close date"><input type="date" value={form.closeDate} onChange={(e) => setForm({ ...form, closeDate: e.target.value })} /></Field>
        <Field label="Notes" className="span-all"><textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      </SectionCard>
    </FormWorkspace>
  );
}

export function OpportunityHistoryPage() {
  const { id } = useParams();
  const [row, setRow] = useState(null);
  useEffect(() => { api(`/crm/opportunities/${id}`).then((r) => setRow(r.data)); }, [id]);
  if (!row) return <PageLoader label="Loading…" />;
  return (
    <div>
      <PageHeader title={`${row.number} · ${row.title}`} subtitle={row.stage} actions={<Link to="/crm/opportunities" className="pill">Back</Link>} />
      <MagneticCard className="p-5">
        <div className="history-rail">
          <div className="history-item"><span className="history-dot" /><div><div className="font-semibold">{inr(row.amount)}</div><div className="text-xs text-[var(--card-muted)]">{row.lead?.name || "No lead"}</div></div></div>
        </div>
      </MagneticCard>
    </div>
  );
}

export function TicketsPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => { api("/crm/tickets").then((r) => setRows(r.data)).catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="Tickets" subtitle="Support and follow-ups." actions={<Link to="/crm/tickets/new" className="pill pill-dark"><Icon name="plus" size={16} /> Add</Link>} />
      <ErrorText error={error} />
      <Table
        onRowClick={(r) => navigate(`/crm/tickets/${r.id}`)}
        columns={[
          { key: "number", label: "Ticket no." },
          { key: "subject", label: "Subject" },
          { key: "priority", label: "Priority" },
          { key: "status", label: "Status" },
          { key: "lead", label: "Lead", render: (r) => r.lead?.name },
        ]}
        rows={rows}
      />
    </div>
  );
}

export function TicketFormPage() {
  const navigate = useNavigate();
  const [leads, setLeads] = useState([]);
  const [form, setForm] = useState({ subject: "", leadId: "", priority: "MEDIUM", status: "OPEN", notes: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { api("/crm/leads").then((r) => setLeads(r.data)).catch((e) => setError(e.message)); }, []);
  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/crm/tickets", { method: "POST", body: { ...form, leadId: form.leadId || undefined } });
      navigate("/crm/tickets");
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }
  return (
    <FormWorkspace title="New ticket" subtitle="Number uses the TKT prefix from Settings." backTo="/crm/tickets" onSubmit={submit} saving={saving} error={error}>
      <SectionCard title="Ticket">
        <Field label="Subject" className="span-all"><input required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></Field>
        <Field label="Lead">
          <select value={form.leadId} onChange={(e) => setForm({ ...form, leadId: e.target.value })}>
            <option value="">None</option>
            {leads.map((l) => <option key={l.id} value={l.id}>{l.number} · {l.name}</option>)}
          </select>
        </Field>
        <Field label="Priority">
          <ListSelect listKey="TICKET_PRIORITY" value={form.priority} onChange={(v) => setForm({ ...form, priority: v })} />
        </Field>
        <Field label="Status">
          <ListSelect listKey="TICKET_STATUS" value={form.status} onChange={(v) => setForm({ ...form, status: v })} />
        </Field>
        <Field label="Notes" className="span-all"><textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      </SectionCard>
    </FormWorkspace>
  );
}

export function TicketHistoryPage() {
  const { id } = useParams();
  const [row, setRow] = useState(null);
  useEffect(() => { api(`/crm/tickets/${id}`).then((r) => setRow(r.data)); }, [id]);
  if (!row) return <PageLoader label="Loading…" />;
  return (
    <div>
      <PageHeader title={`${row.number} · ${row.subject}`} subtitle={`${row.priority} · ${row.status}`} actions={<Link to="/crm/tickets" className="pill">Back</Link>} />
      <MagneticCard className="p-5"><p className="text-sm">{row.notes || "No notes"}</p></MagneticCard>
    </div>
  );
}
