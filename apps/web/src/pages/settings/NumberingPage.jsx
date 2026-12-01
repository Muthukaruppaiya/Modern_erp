import { useEffect, useState } from "react";
import { api } from "../../services/api/client.js";
import { Button, ErrorText, Field, PageHeader } from "../../components/ui.jsx";
import { MagneticCard } from "../../components/Interactive.jsx";
import { PageLoader } from "../../components/Loading.jsx";

export default function NumberingPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState("");

  async function load() {
    const r = await api("/settings/numbering");
    setData(r.data);
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  async function saveMaster(row) {
    setSaving(row.seriesKey);
    try {
      await api(`/settings/numbering/masters/${row.seriesKey}`, {
        method: "PUT",
        body: { prefix: row.prefix, padding: Number(row.padding), nextNumber: Number(row.nextNumber) },
      });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving("");
    }
  }

  async function saveDoc(row) {
    setSaving(row.id);
    try {
      await api(`/settings/numbering/documents/${row.id}`, {
        method: "PUT",
        body: { prefix: row.prefix, padding: Number(row.padding), nextNumber: Number(row.nextNumber) },
      });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving("");
    }
  }

  function patchMaster(key, field, value) {
    setData((d) => ({ ...d, masters: d.masters.map((r) => (r.seriesKey === key ? { ...r, [field]: value } : r)) }));
  }
  function patchDoc(id, field, value) {
    setData((d) => ({ ...d, documents: d.documents.map((r) => (r.id === id ? { ...r, [field]: value } : r)) }));
  }

  if (!data) return <PageLoader label="Loading numbering…" />;

  return (
    <div>
      <PageHeader
        title="Numbering & prefixes"
        subtitle="SKU, customer, supplier, CRM and GST documents get the next number from these prefixes."
      />
      <ErrorText error={error} />
      <MagneticCard className="p-5 mb-4">
        <h2 className="font-bold mb-3">Masters & CRM</h2>
        <div className="space-y-3">
          {(data.masters || []).map((row) => (
            <div key={row.seriesKey} className="grid md:grid-cols-5 gap-2 items-end">
              <Field label="Series"><div className="py-2 font-semibold">{row.label || row.seriesKey}</div></Field>
              <Field label="Prefix"><input value={row.prefix} onChange={(e) => patchMaster(row.seriesKey, "prefix", e.target.value)} /></Field>
              <Field label="Padding"><input type="number" value={row.padding} onChange={(e) => patchMaster(row.seriesKey, "padding", e.target.value)} /></Field>
              <Field label="Next no."><input type="number" value={row.nextNumber} onChange={(e) => patchMaster(row.seriesKey, "nextNumber", e.target.value)} /></Field>
              <Button type="button" onClick={() => saveMaster(row)} disabled={saving === row.seriesKey}>Save</Button>
            </div>
          ))}
        </div>
      </MagneticCard>
      <MagneticCard className="p-5">
        <h2 className="font-bold mb-1">Documents (current FY)</h2>
        <p className="text-xs text-[var(--card-muted)] mb-3">{data.financialYear ? data.financialYear.code : "Set a financial year first"}</p>
        <div className="space-y-3">
          {(data.documents || []).map((row) => (
            <div key={row.id} className="grid md:grid-cols-5 gap-2 items-end">
              <Field label="Type"><div className="py-2 font-semibold text-sm">{row.docType}</div></Field>
              <Field label="Prefix"><input value={row.prefix} onChange={(e) => patchDoc(row.id, "prefix", e.target.value)} /></Field>
              <Field label="Padding"><input type="number" value={row.padding} onChange={(e) => patchDoc(row.id, "padding", e.target.value)} /></Field>
              <Field label="Next no."><input type="number" value={row.nextNumber} onChange={(e) => patchDoc(row.id, "nextNumber", e.target.value)} /></Field>
              <Button type="button" onClick={() => saveDoc(row)} disabled={saving === row.id}>Save</Button>
            </div>
          ))}
        </div>
      </MagneticCard>
    </div>
  );
}
