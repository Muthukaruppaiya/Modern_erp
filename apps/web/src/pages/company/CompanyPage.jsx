import { useEffect, useState } from "react";
import { api } from "../../services/api/client.js";
import { Button, Card, Field, PageHeader, Table, ErrorText, idate } from "../../components/ui.jsx";
import { PageLoader } from "../../components/Loading.jsx";

export default function CompanyPage() {
  const [company, setCompany] = useState(null);
  const [form, setForm] = useState({});
  const [error, setError] = useState("");
  const [branchName, setBranchName] = useState("");
  const [branchState, setBranchState] = useState("");

  async function load() {
    const { data } = await api("/company");
    setCompany(data);
    setForm(data);
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  if (!company) return <PageLoader label="Loading…" />;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <div>
      <PageHeader title="Company" subtitle="GSTIN, PAN and financial year (April–March)" />
      <ErrorText error={error} />
      <Card className="mb-6">
        <form
          className="grid grid-cols-2 gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api("/company", { method: "PUT", body: {
                legalName: form.legalName,
                tradeName: form.tradeName,
                gstin: form.gstin,
                pan: form.pan,
                stateCode: form.stateCode,
                address: form.address,
                city: form.city,
                pincode: form.pincode,
                phone: form.phone,
                email: form.email,
              }});
              await load();
            } catch (err) { setError(err.message); }
          }}
        >
          <Field label="Legal name"><input value={form.legalName || ""} onChange={set("legalName")} /></Field>
          <Field label="Trade name"><input value={form.tradeName || ""} onChange={set("tradeName")} /></Field>
          <Field label="GSTIN"><input value={form.gstin || ""} onChange={set("gstin")} /></Field>
          <Field label="PAN"><input value={form.pan || ""} onChange={set("pan")} /></Field>
          <Field label="State code"><input value={form.stateCode || ""} onChange={set("stateCode")} /></Field>
          <Field label="City"><input value={form.city || ""} onChange={set("city")} /></Field>
          <Field label="Address" className="col-span-2"><input value={form.address || ""} onChange={set("address")} /></Field>
          <div className="col-span-2"><Button type="submit">Save profile</Button></div>
        </form>
      </Card>
      <div className="grid grid-cols-2 gap-6">
        <div>
          <h2 className="font-medium mb-2">Branches</h2>
          <Table
            columns={[
              { key: "name", label: "Name" },
              { key: "stateCode", label: "State" },
              { key: "gstin", label: "GSTIN" },
            ]}
            rows={company.branches || []}
          />
          <form
            className="mt-3 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              await api("/company/branches", { method: "POST", body: { name: branchName, stateCode: branchState || company.stateCode } });
              setBranchName("");
              await load();
            }}
          >
            <input placeholder="Branch name" value={branchName} onChange={(e) => setBranchName(e.target.value)} />
            <input placeholder="State" className="w-24" value={branchState} onChange={(e) => setBranchState(e.target.value)} />
            <Button type="submit">Add</Button>
          </form>
        </div>
        <div>
          <h2 className="font-medium mb-2">Financial years</h2>
          <Table
            columns={[
              { key: "code", label: "FY" },
              { key: "startDate", label: "Start", render: (r) => idate(r.startDate) },
              { key: "endDate", label: "End", render: (r) => idate(r.endDate) },
              { key: "isCurrent", label: "Current", render: (r) => (r.isCurrent ? "Yes" : "") },
            ]}
            rows={company.financialYears || []}
          />
        </div>
      </div>
    </div>
  );
}
