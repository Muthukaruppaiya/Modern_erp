import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { downloadXlsx, readXlsx } from "../../services/xlsx.js";
import { Button, Card, PageHeader } from "../../components/ui.jsx";
import { Icon } from "../../components/Icons.jsx";
import { confirmDialog, toast } from "../../components/Feedback.jsx";

const KINDS = [
  {
    id: "products", label: "Products", hint: "Item master: name, SKU, unit, GST %, prices.",
    sample: [["Mild steel rod 12mm", "MS-ROD-12", "Goods", "7214", "Steel", "KG", 18, 52, 61, 500, ""], ["Installation charges", "", "Service", "9987", "", "NOS", 18, 0, 1500, 0, ""]],
    notes: ["UOM must match a unit code or name (Settings › Units).", "GST % must match a tax rate (0, 5, 12, 18, 28 …).", "New categories are created automatically.", "Leave SKU blank to auto-number."],
  },
  {
    id: "parties", label: "Customers & suppliers", hint: "Party master: GSTIN, state, contact, credit days.",
    sample: [["Sri Balaji Traders", "Customer", "", "33ABCDE1234F1Z5", "", "33", "12 Anna Salai", "Chennai", "600002", "9840012345", "accounts@balaji.example", 30], ["Kaveri Steels Pvt Ltd", "Supplier", "", "29AAACK1234M1Z2", "", "", "Peenya", "Bengaluru", "560058", "", "", 45]],
    notes: ["Type: Customer, Supplier or Both.", "State code is taken from the GSTIN when blank.", "Rows matching an existing code or GSTIN are rejected unless you tick “update existing”."],
  },
  {
    id: "opening-stock", label: "Opening stock", hint: "Quantities on hand when you start using the ERP.",
    sample: [["MS-ROD-12", "", "", 1200], ["", "Binding wire", "Main", 85]],
    notes: ["Find the product by SKU, or by exact product name when SKU is blank.", "Warehouse code or name; blank = default warehouse.", "Posts one confirmed stock adjustment per warehouse, valued at purchase price."],
  },
];

export default function ImportPage() {
  const [params, setParams] = useSearchParams();
  const kind = KINDS.find((k) => k.id === params.get("type")) || KINDS[0];
  const [templates, setTemplates] = useState({});
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState([]);
  const [result, setResult] = useState(null);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const input = useRef(null);

  useEffect(() => { api("/import/templates").then((r) => setTemplates(r.data)).catch(() => {}); }, []);
  useEffect(() => { reset(); }, [kind.id]);

  function reset() { setFile(null); setRows([]); setResult(null); if (input.current) input.current.value = ""; }

  async function pickFile(f) {
    if (!f) return;
    reset();
    try {
      const grid = await readXlsx(f);
      if (grid.length < 2) throw new Error("The sheet needs a header row and at least one data row");
      const [head, ...body] = grid;
      const objs = body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
      setFile(f);
      setRows(objs);
      await validate(objs);
    } catch (e) {
      toast.error(e.message || "Could not read the file");
    }
  }

  async function validate(list = rows) {
    setBusy(true);
    try {
      const r = await api(`/import/${kind.id}`, { method: "POST", body: { rows: list, dryRun: true, updateExisting }, silent: true });
      setResult(r.data);
    } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  }

  async function run() {
    if (!(await confirmDialog({ title: `Import ${rows.length} rows?`, message: `${kind.label} will be written to this company. Check the preview first.`, confirmText: "Import now" }))) return;
    setBusy(true);
    try {
      const r = await api(`/import/${kind.id}`, { method: "POST", body: { rows, updateExisting }, silent: true });
      setResult(r.data);
      if (r.data.dryRun) toast.error("Some rows have errors — nothing was imported");
      else toast.success(`Imported: ${r.data.created ?? 0} created${r.data.updated ? `, ${r.data.updated} updated` : ""}`);
    } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  }

  const head = templates[kind.id] || [];
  const done = result && !result.dryRun;

  return (
    <div>
      <PageHeader title="Import from Excel" subtitle="Bring masters and opening balances in bulk. Every file is checked row by row before anything is saved." />
      <div className="import-tabs mb-4">
        {KINDS.map((k) => (
          <button key={k.id} type="button" className={`import-tab ${k.id === kind.id ? "is-active" : ""}`} onClick={() => setParams({ type: k.id })}>
            <b>{k.label}</b><span>{k.hint}</span>
          </button>
        ))}
      </div>

      <div className="grid lg:grid-cols-[1fr_320px] gap-4">
        <Card>
          <div
            className={`dropzone ${drag ? "is-drag" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); pickFile(e.dataTransfer.files[0]); }}
            onClick={() => input.current?.click()}
          >
            <Icon name="upload" size={28} />
            <div className="font-semibold mt-2">{file ? file.name : "Drop your Excel file here, or click to choose"}</div>
            <div className="text-xs text-[var(--card-muted)] mt-1">{file ? `${rows.length} data rows read` : ".xlsx or .csv · first sheet · first row = column names"}</div>
            <input ref={input} type="file" accept=".xlsx,.csv" hidden onChange={(e) => pickFile(e.target.files[0])} />
          </div>

          {result && (
            <div className="mt-4">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                {done ? (
                  <span className="status-pill bg-emerald-500/12 text-emerald-800"><i />Imported · {result.created ?? 0} created{result.updated ? ` · ${result.updated} updated` : ""}</span>
                ) : (
                  <>
                    <span className="status-pill bg-emerald-500/12 text-emerald-800"><i />{result.valid} ready</span>
                    {result.errors > 0 && <span className="status-pill bg-red-500/12 text-red-700"><i />{result.errors} with errors</span>}
                  </>
                )}
                {result.adjustments?.length > 0 && <span className="crumb-chip">Adjustment {result.adjustments.join(", ")}</span>}
                <span className="flex-1" />
                {!done && (
                  <>
                    <label className="flex items-center gap-2 text-sm !mb-0 normal-case tracking-normal">
                      <input type="checkbox" className="!w-auto" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)} /> Update existing
                    </label>
                    <Button variant="glass" disabled={busy} onClick={() => validate()}>Re-check</Button>
                    <Button disabled={busy || result.errors > 0} onClick={run}>{busy ? "Working…" : `Import ${result.valid} rows`}</Button>
                  </>
                )}
                {done && <Button variant="glass" onClick={reset}>Import another file</Button>}
              </div>
              <div className="overflow-auto max-h-[52vh] glass-card">
                <table className="data-table min-w-full text-sm">
                  <thead><tr><th className="text-left">Row</th><th className="text-left">Record</th><th className="text-left">Result</th></tr></thead>
                  <tbody>
                    {[...result.rows].sort((a, b) => Number(a.ok) - Number(b.ok)).map((r) => (
                      <tr key={r.row}>
                        <td className="w-16">{r.row}</td>
                        <td>{r.label || "—"}</td>
                        <td>{r.ok ? <span className="text-emerald-700 font-medium">✓ {done ? "done" : r.action}</span> : <span className="text-red-700">{r.error}</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>

        <Card>
          <h2 className="font-bold mb-1">1. Get the template</h2>
          <p className="text-sm text-[var(--card-muted)] mb-3">Columns in this order; extra columns are ignored.</p>
          <div className="flex flex-wrap gap-1 mb-3">{head.map((h) => <span key={h} className="crumb-chip !text-[11px]">{h}</span>)}</div>
          <Button variant="glass" disabled={!head.length} onClick={() => downloadXlsx(`${kind.label} import template`, [{ name: kind.label, rows: [head, ...kind.sample] }])}>
            <Icon name="download" size={15} /> Download template
          </Button>
          <h2 className="font-bold mt-5 mb-2">2. Rules</h2>
          <ul className="text-sm space-y-1.5 list-disc pl-4 text-[var(--card-ink)]">{kind.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          <h2 className="font-bold mt-5 mb-1">3. Upload &amp; check</h2>
          <p className="text-sm text-[var(--card-muted)]">Nothing is saved until every row passes and you press Import. If any row fails, the whole file is held back.</p>
        </Card>
      </div>
    </div>
  );
}
