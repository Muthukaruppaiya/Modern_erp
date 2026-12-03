import { Link, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { api } from "../../services/api/client.js";
import { Button, Card, ErrorText, Field, PageHeader, Table, idate } from "../../components/ui.jsx";
import { PageLoader } from "../../components/Loading.jsx";

export function CompanyProfilePage() {
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  async function load() {
    const { data } = await api("/company");
    setForm(data);
  }
  useEffect(() => { load().catch((e) => setError(e.message)); }, []);
  if (!form) return <PageLoader label="Loading profile…" />;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <div>
      <PageHeader title="Company profile" subtitle="Legal entity, GSTIN, PAN and place of supply state." />
      <ErrorText error={error} />
      <Card>
        <form className="grid md:grid-cols-2 gap-4" onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api("/company", { method: "PUT", body: {
              legalName: form.legalName, tradeName: form.tradeName, gstin: form.gstin, pan: form.pan,
              stateCode: form.stateCode, address: form.address, city: form.city, pincode: form.pincode,
              phone: form.phone, email: form.email,
            }});
            await load();
          } catch (err) { setError(err.message); }
        }}>
          <Field label="Legal name"><input value={form.legalName || ""} onChange={set("legalName")} /></Field>
          <Field label="Trade name"><input value={form.tradeName || ""} onChange={set("tradeName")} /></Field>
          <Field label="GSTIN"><input value={form.gstin || ""} onChange={set("gstin")} /></Field>
          <Field label="PAN"><input value={form.pan || ""} onChange={set("pan")} /></Field>
          <Field label="State code"><input value={form.stateCode || ""} onChange={set("stateCode")} /></Field>
          <Field label="City"><input value={form.city || ""} onChange={set("city")} /></Field>
          <Field label="Phone"><input value={form.phone || ""} onChange={set("phone")} /></Field>
          <Field label="Email"><input value={form.email || ""} onChange={set("email")} /></Field>
          <Field label="Address" className="md:col-span-2"><input value={form.address || ""} onChange={set("address")} /></Field>
          <div className="md:col-span-2"><Button type="submit">Save profile</Button></div>
        </form>
      </Card>
    </div>
  );
}

export function BranchesPage() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => { api("/company/branches").then((r) => setRows(r.data)).catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="Branches" subtitle="Head office and additional GST locations." actions={<Link className="pill pill-dark" to="/company/branches/new">+ New branch</Link>} />
      <ErrorText error={error} />
      <Table exportName="Branches" columns={[
        { key: "name", label: "Name", render: (r) => <b>{r.name}</b> },
        { key: "stateCode", label: "State" },
        { key: "gstin", label: "GSTIN", render: (r) => r.gstin || "—" },
        { key: "address", label: "Address", render: (r) => r.address || "—" },
        { key: "isHeadOffice", label: "Head office", render: (r) => (r.isHeadOffice ? "Yes" : "") },
      ]} rows={rows} />
    </div>
  );
}

export function BranchFormPage() {
  const navigate = useNavigate();
  const [f, setF] = useState({ name: "", stateCode: "33", gstin: "", address: "" });
  const [saving, setSaving] = useState(false);
  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/company/branches", { method: "POST", body: { name: f.name, stateCode: f.stateCode, gstin: f.gstin || undefined, address: f.address || undefined } });
      navigate("/company/branches");
    } catch { /* toast shown */ } finally { setSaving(false); }
  }
  return (
    <form onSubmit={save}>
      <PageHeader title="New branch" subtitle="A branch is a place of business. Its GSTIN (if separately registered) fixes its state." actions={<><Link className="pill" to="/company/branches">Back to list</Link><Button type="submit" disabled={saving}>{saving ? "Saving…" : "Create branch"}</Button></>} />
      <div className="glass-card p-4 grid md:grid-cols-2 gap-3">
        <Field label="Branch name"><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Madurai branch" /></Field>
        <Field label="GSTIN (if registered separately)"><input value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase(), stateCode: e.target.value.length >= 2 ? e.target.value.slice(0, 2) : f.stateCode })} /></Field>
        <Field label="State code"><input required maxLength={2} value={f.stateCode} onChange={(e) => setF({ ...f, stateCode: e.target.value })} /></Field>
        <Field label="Address"><input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
      </div>
    </form>
  );
}

export function FinancialYearsPage() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  async function load() {
    const { data } = await api("/company/financial-years");
    setRows(data);
  }
  useEffect(() => { load().catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="Financial years" subtitle="Indian FY runs 1 April to 31 March. Document series are per FY." />
      <ErrorText error={error} />
      <Button className="mb-4" onClick={async () => { await api("/company/financial-years", { method: "POST", body: {} }); await load(); }}>
        Open next FY
      </Button>
      <Table columns={[
        { key: "code", label: "FY" },
        { key: "startDate", label: "Start", render: (r) => idate(r.startDate) },
        { key: "endDate", label: "End", render: (r) => idate(r.endDate) },
        { key: "isCurrent", label: "Current", render: (r) => (r.isCurrent ? "Active" : "") },
        { key: "a", label: "", render: (r) => !r.isCurrent ? (
          <Button variant="glass" onClick={async () => { await api(`/company/financial-years/${r.id}/activate`, { method: "POST" }); await load(); }}>Activate</Button>
        ) : null },
      ]} rows={rows} />
    </div>
  );
}
