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
  const [name, setName] = useState("");
  const [stateCode, setState] = useState("");
  async function load() {
    const { data } = await api("/company/branches");
    setRows(data);
  }
  useEffect(() => { load().catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="Branches" subtitle="Head office and additional GST locations." />
      <ErrorText error={error} />
      <form className="glass rounded-2xl p-4 mb-5 flex flex-wrap gap-3" onSubmit={async (e) => {
        e.preventDefault();
        await api("/company/branches", { method: "POST", body: { name, stateCode: stateCode || "33" } });
        setName(""); await load();
      }}>
        <Field label="Branch name"><input value={name} onChange={(e) => setName(e.target.value)} required /></Field>
        <Field label="State code"><input value={stateCode} onChange={(e) => setState(e.target.value)} /></Field>
        <div className="flex items-end"><Button type="submit">Add branch</Button></div>
      </form>
      <Table columns={[
        { key: "name", label: "Name" },
        { key: "stateCode", label: "State" },
        { key: "gstin", label: "GSTIN" },
        { key: "isHeadOffice", label: "HO", render: (r) => (r.isHeadOffice ? "Yes" : "") },
      ]} rows={rows} />
    </div>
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
